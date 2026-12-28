export interface ProductUnitDefinition {
  code: string;
  name: string;
  /** Number of base pieces represented by one selected unit. */
  conversionToBase: number;
  retailPrice: number | null;
  wholesalePrice: number | null;
}

export interface ConvertedQuantity {
  quantity: number;
  unitCode: string;
  quantityBase: number;
  conversionSnapshot: number;
}

/**
 * Convert a sale/receiving quantity to the product's smallest stock unit.
 * GUNX stores stock in whole pieces; a unit such as Box or Crate must therefore
 * resolve to a whole, positive base-piece count.
 */
export function convertToBaseQuantity(
  quantity: number,
  unit: Pick<ProductUnitDefinition, "code" | "conversionToBase">,
): ConvertedQuantity {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error("Quantity must be a positive number.");
  }
  if (!unit.code.trim()) {
    throw new Error("A unit code is required.");
  }
  if (!Number.isSafeInteger(unit.conversionToBase) || unit.conversionToBase <= 0) {
    throw new Error("Conversion factor must be a positive whole number.");
  }
  const quantityBase = quantity * unit.conversionToBase;
  if (!Number.isSafeInteger(quantityBase) || quantityBase <= 0) {
    throw new Error("The selected quantity must convert to a whole number of base pieces.");
  }
  return {
    quantity,
    unitCode: unit.code,
    quantityBase,
    conversionSnapshot: unit.conversionToBase,
  };
}

/** Check whether a cart line fits the available base-piece stock. */
export function hasSufficientBaseStock(
  availableBase: number,
  alreadyReservedBase: number,
  requestedBase: number,
): boolean {
  return Number.isSafeInteger(availableBase)
    && Number.isSafeInteger(alreadyReservedBase)
    && Number.isSafeInteger(requestedBase)
    && availableBase >= 0
    && alreadyReservedBase >= 0
    && requestedBase > 0
    && alreadyReservedBase + requestedBase <= availableBase;
}

/** Resolve retail/wholesale price without inventing a missing price. */
export function getUnitPrice(
  unit: ProductUnitDefinition,
  priceType: "retail" | "wholesale",
): number | null {
  const value = priceType === "retail" ? unit.retailPrice : unit.wholesalePrice;
  return value !== null && Number.isFinite(value) && value >= 0 ? value : null;
}
