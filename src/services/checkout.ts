import { supabase } from "../lib/supabase";
import type { PaymentMethod } from "../domain/types";

export interface CheckoutLineInput {
  product_id: string;
  quantity: number;
  unit?: string;
  unit_option_id?: string | null;
}

export interface CheckoutInput {
  shopId: string;
  branchId: string;
  idempotencyKey: string;
  items: CheckoutLineInput[];
  paymentMethod: PaymentMethod;
  amountPaid?: number;
  customerId?: string;
  expectedTotal?: number;
}

export type SplitPaymentMethod = "cash" | "mobile_money" | "bank";
export type SplitPaymentProvider = "mpesa" | "halopesa" | "mixx_by_yas" | "airtel_money" | "nmb" | "crdb" | "nbc";
export interface CheckoutPaymentSplit {
  method: SplitPaymentMethod;
  amount: number;
  provider?: SplitPaymentProvider;
  reference?: string;
}

export interface SplitCheckoutInput {
  shopId: string;
  branchId: string;
  idempotencyKey: string;
  items: CheckoutLineInput[];
  payments: CheckoutPaymentSplit[];
  customerId?: string;
  expectedTotal: number;
}

export interface CheckoutResult {
  saleId: string;
  receiptNumber: string;
  total: number;
}

function validateCheckoutBase(input: { shopId: string; branchId: string; idempotencyKey: string; items: CheckoutLineInput[] }) {
  if (!supabase) throw new Error("Supabase haijaunganishwa. Weka environment variables kwanza.");
  if (!input.shopId || !input.branchId || !input.idempotencyKey) throw new Error("Shop ID na idempotency key vinahitajika.");
  if (!input.items.length) throw new Error("Weka angalau bidhaa moja.");
  for (const item of input.items) {
    if (!item.product_id || !Number.isFinite(item.quantity) || item.quantity <= 0) {
      throw new Error("Bidhaa au kiasi si sahihi.");
    }
  }
}

function parseCheckoutResult(data: any): CheckoutResult {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.sale_id || !row?.receipt_number) {
    throw new Error("Server haikurudisha risiti ya mauzo iliyothibitishwa.");
  }
  return { saleId: row.sale_id, receiptNumber: row.receipt_number, total: Number(row.sale_total) };
}

/**
 * Calls the established server-side checkout transaction.
 * The server recalculates prices, locks branch stock, applies tenant/role checks,
 * and keeps the same idempotency key safe for retries.
 */
async function submitWithRpc(input: CheckoutInput, rpcName: "checkout_sale_multi_unit_in_branch" | "checkout_pharmacy_sale_in_branch"): Promise<CheckoutResult> {
  validateCheckoutBase(input);
  const { data, error } = await supabase!.rpc(rpcName, {
    p_shop_id: input.shopId,
    p_branch_id: input.branchId,
    p_idempotency_key: input.idempotencyKey,
    p_items: input.items,
    p_payment_method: input.paymentMethod,
    p_amount_paid: input.amountPaid ?? null,
    p_customer_id: input.customerId ?? null,
    p_expected_total: input.expectedTotal ?? null,
  });
  if (error) throw new Error(error.message);
  return parseCheckoutResult(data);
}

/**
 * Records multiple tender lines atomically with the branch sale. M-Pesa, bank and
 * other electronic entries remain unverified records until a separate verification flow exists.
 */
export async function submitCheckoutWithPaymentSplits(input: SplitCheckoutInput): Promise<CheckoutResult> {
  validateCheckoutBase(input);
  if (!Number.isFinite(input.expectedTotal) || input.expectedTotal <= 0) throw new Error("Jumla ya mauzo si sahihi.");
  if (!Array.isArray(input.payments) || input.payments.length > 8) throw new Error("Njia za malipo si sahihi.");
  let paid = 0;
  for (const payment of input.payments) {
    if (!Number.isFinite(payment.amount) || payment.amount <= 0 || Math.round(payment.amount * 100) !== payment.amount * 100) {
      throw new Error("Kiasi cha kila malipo lazima kiwe zaidi ya sifuri na kisizidi senti mbili.");
    }
    if (payment.method === "cash" && payment.provider) throw new Error("Cash haihitaji mtoa huduma.");
    if (payment.method === "mobile_money" && (!payment.provider || !["mpesa","halopesa","mixx_by_yas","airtel_money"].includes(payment.provider))) {
      throw new Error("Chagua mtandao sahihi wa simu.");
    }
    if (payment.method === "bank" && (!payment.provider || !["nmb","crdb","nbc"].includes(payment.provider))) {
      throw new Error("Chagua benki sahihi.");
    }
    if (payment.method !== "cash" && !payment.reference?.trim()) throw new Error("Weka namba ya kumbukumbu ya malipo ya kielektroniki.");
    paid += payment.amount;
  }
  if (paid - input.expectedTotal > 0.001) throw new Error("Jumla ya malipo imezidi jumla ya mauzo.");
  if (paid < input.expectedTotal && !input.customerId) throw new Error("Chagua mteja kabla ya kuweka salio kama deni.");
  const { data, error } = await supabase!.rpc("checkout_sale_multi_unit_with_payment_splits", {
    p_shop_id: input.shopId,
    p_branch_id: input.branchId,
    p_idempotency_key: input.idempotencyKey,
    p_items: input.items,
    p_payments: input.payments,
    p_customer_id: input.customerId ?? null,
    p_expected_total: input.expectedTotal,
  });
  if (error) throw new Error(error.message);
  return parseCheckoutResult(data);
}

export function submitCheckout(input: CheckoutInput): Promise<CheckoutResult> {
  return submitWithRpc(input, "checkout_sale_multi_unit_in_branch");
}

export function submitPharmacyCheckout(input: CheckoutInput): Promise<CheckoutResult> {
  return submitWithRpc(input, "checkout_pharmacy_sale_in_branch");
}
