export type ID = string;
export type PaymentMethod = "cash" | "mobile_money" | "bank" | "credit";
export type SaleStatus = "completed" | "partially_paid" | "refunded" | "voided" | "pending_sync";
export interface ProductUnitOption { id: ID; productId: ID; name: string; conversionFactor: number; purchaseEnabled: boolean; saleEnabled: boolean; purchasePrice?: number | null; sellingPrice?: number | null; }\nexport interface Product { id: ID; name: string; sku: string; imageUrl?: string | null; unit: string; costPrice: number; sellingPrice: number; stockQuantity: number; reorderLevel: number; active: boolean; unitOptions?: ProductUnitOption[]; }
export interface SaleLine { id?: ID; productId: ID; productName: string; quantity: number; unitPrice: number; unitCost: number; lineTotal: number; soldQuantity?: number; soldUnit?: string; conversionFactor?: number; selectedUnitPrice?: number; }
export interface Sale { id: ID; receiptNumber: string; createdAt: string; lines: SaleLine[]; subtotal: number; discount: number; total: number; amountPaid: number; balance: number; paymentMethod: PaymentMethod; status: SaleStatus; customerId?: ID; customerName?: string; }
export interface Expense { id: ID; description: string; category: string; amount: number; createdAt: string; expenseDate?: string; createdBy?: ID | null; voidedAt?: string | null; voidedBy?: ID | null; voidReason?: string | null; }
export interface Customer { id: ID; name: string; phone?: string; }
export interface DebtEntry { id: ID; customerId: ID; customerName: string; saleId: ID; originalAmount: number; amountPaid: number; balance: number; createdAt: string; }
export interface StockMovement { id: ID; productId: ID; type: "stock_in" | "sale" | "return" | "adjustment"; quantityChange: number; note: string; createdAt: string; }
