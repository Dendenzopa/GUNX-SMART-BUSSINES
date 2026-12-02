import assert from "node:assert/strict";
import {
  toBaseQuantity, fromBaseQuantity, splitBaseQuantity, calculateUnitLineTotal,
  calculateReceivingLine, calculateWeightedAverageBaseCost, calculateInventoryLine,
  aggregateBaseQuantities, validateUnitDefinitions,
} from "../src/domain/product-units.mjs";

assert.equal(toBaseQuantity(10, 24), 240, "10 soda crates must become 240 bottles");
assert.equal(toBaseQuantity(10, 40), 400, "10 sofa boxes must become 400 pieces");
assert.equal(toBaseQuantity(1, 24), 24, "one crate sale must deduct 24 bottles");
assert.equal(toBaseQuantity(1, 1), 1, "one base unit sale must deduct one");
assert.equal(fromBaseQuantity(240, 24), 10, "240 bottles must display as 10 crates");
assert.equal(fromBaseQuantity(241, 24), 10.041667, "fractional package equivalent remains available for calculations");
assert.deepEqual(splitBaseQuantity(241, 24), { packageCount: 10, remainder: 1 }, "display stock as 10 crates plus 1 bottle");
assert.deepEqual(splitBaseQuantity(400, 40), { packageCount: 10, remainder: 0 }, "400 pieces display as 10 sofa boxes");
assert.deepEqual(splitBaseQuantity(39, 40), { packageCount: 0, remainder: 39 }, "less than one box displays as base pieces");
assert.equal(calculateUnitLineTotal(2, 12000), 24000, "two packages use their configured package price");
assert.equal(calculateUnitLineTotal(3, 500), 1500, "base-unit price remains independent");

const cratePurchase = calculateReceivingLine({
  quantity: 10, multiplier: 24, unitName: "crate", unitPurchasePrice: 7200,
});
assert.deepEqual(cratePurchase, {
  receivedQuantity: 10, receivedUnit: "crate", conversionFactor: 24,
  baseQuantity: 240, selectedUnitPurchasePrice: 7200,
  purchaseTotal: 72000, effectiveBaseUnitCost: 300,
}, "receiving ten crates at TZS 7,200 each produces 240 bottles at TZS 300 cost each");
const sofaPurchase = calculateReceivingLine({
  quantity: 10, multiplier: 40, unitName: "box", unitPurchasePrice: 20000,
});
assert.equal(sofaPurchase.baseQuantity, 400, "ten sofa boxes produce 400 pieces");
assert.equal(sofaPurchase.effectiveBaseUnitCost, 500, "box purchase price converts to piece cost");
assert.equal(calculateWeightedAverageBaseCost({
  currentStock: 100, currentBaseUnitCost: 200,
  receivedBaseQuantity: 100, receivedBaseUnitCost: 300,
}), 250, "weighted average cost uses old and newly received stock values");
assert.equal(calculateWeightedAverageBaseCost({
  currentStock: 0, currentBaseUnitCost: 0,
  receivedBaseQuantity: 240, receivedBaseUnitCost: 300,
}), 300, "first receiving establishes the base-unit cost");

const crateSale = calculateInventoryLine({
  quantity: 2, multiplier: 24, unitName: "crate", unitPrice: 12000, baseUnitCost: 300,
});
assert.deepEqual(crateSale, {
  soldQuantity: 2, soldUnit: "crate", conversionFactor: 24, baseQuantity: 48,
  selectedUnitPrice: 12000, effectiveBaseUnitPrice: 500,
  lineTotal: 24000, costTotal: 14400, grossProfit: 9600,
}, "package price converts to a base-unit selling price for legacy sale reports");

const mixedCart = aggregateBaseQuantities([
  { productId: "soda", baseQuantity: 48 },
  { productId: "sofa", baseQuantity: 40 },
  { productId: "soda", baseQuantity: 3 },
]);
assert.deepEqual(mixedCart, [
  { productId: "soda", quantity: 51 },
  { productId: "sofa", quantity: 40 },
], "mixed package and base-unit lines aggregate stock deductions by product");

assert.deepEqual(validateUnitDefinitions("bottle", [{ name: "crate", toBaseMultiplier: 24 }]), { valid: true, reason: null });
assert.equal(validateUnitDefinitions("piece", [{ name: "box", toBaseMultiplier: 40 }]).valid, true);
assert.equal(validateUnitDefinitions("piece", [{ name: "piece", toBaseMultiplier: 10 }]).valid, false, "base unit cannot be duplicated");
assert.equal(validateUnitDefinitions("piece", [{ name: "box", toBaseMultiplier: 0 }]).valid, false);
assert.equal(validateUnitDefinitions("piece", [{ name: "box", toBaseMultiplier: 1.5 }]).valid, false);
assert.throws(() => toBaseQuantity(0, 24), RangeError);
assert.throws(() => toBaseQuantity(-1, 24), RangeError);
assert.throws(() => toBaseQuantity(2, 0), RangeError);
assert.throws(() => fromBaseQuantity(-1, 24), RangeError);
assert.throws(() => splitBaseQuantity(-1, 24), RangeError);
assert.throws(() => splitBaseQuantity(10, 1.5), RangeError);
assert.throws(() => calculateUnitLineTotal(0, 100), RangeError);
assert.throws(() => calculateUnitLineTotal(1, -1), RangeError);
assert.throws(() => calculateReceivingLine({
  quantity: 1, multiplier: 24, unitName: "crate", unitPurchasePrice: -1,
}), RangeError);
assert.throws(() => calculateReceivingLine({
  quantity: 1, multiplier: 24, unitName: "crate", unitPurchasePrice: 100,
}), TypeError);
assert.throws(() => calculateWeightedAverageBaseCost({
  currentStock: -1, currentBaseUnitCost: 10,
  receivedBaseQuantity: 1, receivedBaseUnitCost: 10,
}), RangeError);
assert.throws(() => calculateWeightedAverageBaseCost({
  currentStock: 0, currentBaseUnitCost: 0,
  receivedBaseQuantity: 0, receivedBaseUnitCost: 10,
}), RangeError);
assert.throws(() => calculateInventoryLine({
  quantity: 1, multiplier: 24, unitName: "crate", unitPrice: 100, baseUnitCost: -1,
}), RangeError);
assert.throws(() => aggregateBaseQuantities([{ productId: "soda", baseQuantity: 0 }]), RangeError);
assert.throws(() => aggregateBaseQuantities([
  { productId: "soda", baseQuantity: Number.MAX_VALUE },
  { productId: "soda", baseQuantity: Number.MAX_VALUE },
]), RangeError);
assert.throws(() => toBaseQuantity(1.5, 24), RangeError);
console.log("Multi-unit conversion tests passed.");
