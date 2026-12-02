/**
 * Shared quantity conversion rules for General Business multi-unit inventory.
 * Stock is always stored in the product's base unit; package quantities are
 * converted at the boundary (receiving / POS), never stored as a second stock.
 */
export function toBaseQuantity(quantity, multiplier, options = {}) {
  const { allowFractional = false } = options;
  if (!Number.isFinite(quantity) || quantity <= 0) throw new RangeError("Quantity must be greater than zero");
  if (!Number.isFinite(multiplier) || multiplier <= 0) throw new RangeError("Unit conversion must be greater than zero");
  if (!allowFractional && (!Number.isInteger(quantity) || !Number.isInteger(multiplier))) {
    throw new RangeError("This product requires whole-number quantities and conversions");
  }
  const converted = quantity * multiplier;
  if (!Number.isFinite(converted) || converted <= 0) throw new RangeError("Converted quantity is invalid");
  return Number(converted.toFixed(6));
}

export function fromBaseQuantity(baseQuantity, multiplier) {
  if (!Number.isFinite(baseQuantity) || baseQuantity < 0) throw new RangeError("Stock cannot be negative");
  if (!Number.isFinite(multiplier) || multiplier <= 0) throw new RangeError("Unit conversion must be greater than zero");
  return Number((baseQuantity / multiplier).toFixed(6));
}

export function validateUnitDefinitions(baseUnit, definitions) {
  if (typeof baseUnit !== "string" || !baseUnit.trim()) return { valid: false, reason: "Base unit is required" };
  if (!Array.isArray(definitions)) return { valid: false, reason: "Unit definitions must be a list" };
  const seen = new Set([baseUnit.trim().toLocaleLowerCase()]);
  for (const definition of definitions) {
    const name = typeof definition?.name === "string" ? definition.name.trim() : "";
    const multiplier = Number(definition?.toBaseMultiplier);
    if (!name) return { valid: false, reason: "Package unit name is required" };
    if (seen.has(name.toLocaleLowerCase())) return { valid: false, reason: "Unit names must be unique" };
    if (!Number.isSafeInteger(multiplier) || multiplier <= 1) return { valid: false, reason: "Package conversion must be a whole number greater than one" };
    seen.add(name.toLocaleLowerCase());
  }
  return { valid: true, reason: null };
}

/**
 * Show stock as whole packages plus the remaining base units.
 * Example: 241 bottles with 24 bottles per crate => 10 crates + 1 bottle.
 */
export function splitBaseQuantity(baseQuantity, multiplier) {
  if (!Number.isFinite(baseQuantity) || baseQuantity < 0) throw new RangeError("Stock cannot be negative");
  if (!Number.isSafeInteger(multiplier) || multiplier <= 1) throw new RangeError("Package conversion must be a whole number greater than one");
  const packageCount = Math.floor(baseQuantity / multiplier);
  const remainder = Number((baseQuantity - packageCount * multiplier).toFixed(6));
  return { packageCount, remainder };
}

/** Calculate a package's own selling price without deriving it from the base-unit price. */
export function calculateUnitLineTotal(quantity, unitPrice) {
  if (!Number.isFinite(quantity) || quantity <= 0) throw new RangeError("Quantity must be greater than zero");
  if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new RangeError("Unit price cannot be negative");
  return Number((quantity * unitPrice).toFixed(2));
}

/**
 * Calculate one sale line in the selected selling unit while keeping stock and
 * cost accounting in base units. The caller must pass the price configured for
 * the selected unit (e.g. crate price, not the bottle price).
 */
export function calculateInventoryLine({
  quantity,
  multiplier = 1,
  unitName,
  unitPrice,
  baseUnitCost,
  allowFractional = false,
}) {
  if (typeof unitName !== "string" || !unitName.trim()) throw new TypeError("Selling unit is required");
  if (!Number.isFinite(baseUnitCost) || baseUnitCost < 0) throw new RangeError("Base-unit cost cannot be negative");
  const baseQuantity = toBaseQuantity(quantity, multiplier, { allowFractional });
  const lineTotal = calculateUnitLineTotal(quantity, unitPrice);
  const effectiveBaseUnitPrice = Number((lineTotal / baseQuantity).toFixed(6));
  const costTotal = Number((baseQuantity * baseUnitCost).toFixed(2));
  return {
    soldQuantity: quantity,
    soldUnit: unitName.trim(),
    conversionFactor: multiplier,
    baseQuantity,
    selectedUnitPrice: Number(unitPrice.toFixed(2)),
    effectiveBaseUnitPrice,
    lineTotal,
    costTotal,
    grossProfit: Number((lineTotal - costTotal).toFixed(2)),
  };
}

/** Combine stock deductions for a checkout payload while preserving each line calculation. */
export function aggregateBaseQuantities(lines) {
  if (!Array.isArray(lines)) throw new TypeError("Sale lines must be a list");
  const totals = new Map();
  for (const line of lines) {
    if (!line?.productId || !Number.isFinite(line.baseQuantity) || line.baseQuantity <= 0) {
      throw new RangeError("Each sale line needs a product and positive base quantity");
    }
    totals.set(line.productId, Number(((totals.get(line.productId) ?? 0) + line.baseQuantity).toFixed(6)));
  }
  return [...totals.entries()].map(([productId, quantity]) => ({ productId, quantity }));
}
