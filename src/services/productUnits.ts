import { supabase } from "../lib/supabase";

export interface ProductUnitOption {
  id: string;
  productId: string;
  unitName: string;
  conversionFactor: number;
  sellingPrice: number;
  active: boolean;
}

export interface ProductUnitOptionInput {
  shopId: string;
  productId: string;
  unitName: string;
  conversionFactor: number;
  sellingPrice: number;
  unitOptionId?: string | null;
  active?: boolean;
}

export interface UnitReceivingLineInput {
  product_id: string;
  quantity: number;
  unit_option_id?: string | null;
  unit_cost: number;
}

export async function loadProductUnitOptions(shopId: string): Promise<ProductUnitOption[]> {
  if (!supabase || !shopId) return [];
  const { data, error } = await supabase
    .from("product_unit_options")
    .select("id,product_id,unit_name,conversion_factor,selling_price,active")
    .eq("shop_id", shopId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row: any) => ({
    id: row.id,
    productId: row.product_id,
    unitName: row.unit_name,
    conversionFactor: Number(row.conversion_factor),
    sellingPrice: Number(row.selling_price),
    active: Boolean(row.active),
  }));
}

export async function saveProductUnitOption(input: ProductUnitOptionInput): Promise<string> {
  if (!supabase) throw new Error("Supabase haijaunganishwa.");
  if (!input.shopId || !input.productId) throw new Error("Biashara na bidhaa vinahitajika.");
  if (!input.unitName.trim() || !Number.isFinite(input.conversionFactor) || input.conversionFactor < 1 ||
      !Number.isFinite(input.sellingPrice) || input.sellingPrice < 0) {
    throw new Error("Jina la kipimo, conversion na bei si sahihi.");
  }
  const { data, error } = await supabase.rpc("save_product_unit_option", {
    p_shop_id: input.shopId,
    p_product_id: input.productId,
    p_unit_name: input.unitName.trim(),
    p_conversion_factor: input.conversionFactor,
    p_selling_price: input.sellingPrice,
    p_unit_option_id: input.unitOptionId ?? null,
    p_active: input.active ?? true,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Kipimo hakikuhifadhiwa.");
  return String(data);
}

export async function receiveBranchStockInUnit(input: {
  shopId: string;
  branchId: string;
  idempotencyKey: string;
  items: UnitReceivingLineInput[];
  note?: string;
}): Promise<string> {
  if (!supabase) throw new Error("Supabase haijaunganishwa.");
  if (!input.shopId || !input.branchId || !input.idempotencyKey || !input.items.length) {
    throw new Error("Biashara, tawi, bidhaa na idempotency key vinahitajika.");
  }
  const { data, error } = await supabase.rpc("receive_branch_stock_in_unit", {
    p_shop_id: input.shopId,
    p_branch_id: input.branchId,
    p_items: input.items,
    p_idempotency_key: input.idempotencyKey,
    p_note: input.note ?? null,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Stock haikupokelewa.");
  return String(data);
}
