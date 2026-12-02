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
