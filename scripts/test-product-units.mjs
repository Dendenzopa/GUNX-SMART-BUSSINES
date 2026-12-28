import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url);
const source=readFileSync(new URL("../src/domain/productUnits.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const module={exports:{}};
vm.runInNewContext(compiled,{module,exports:module.exports,require});
const {convertToBaseQuantity,hasSufficientBaseStock,getUnitPrice}=module.exports;

assert.deepEqual(JSON.parse(JSON.stringify(convertToBaseQuantity(100,{code:"dozen",conversionToBase:6}))),{
  quantity:100,unitCode:"dozen",quantityBase:600,conversionSnapshot:6
});
assert.equal(convertToBaseQuantity(2,{code:"crate",conversionToBase:24}).quantityBase,48);
assert.equal(convertToBaseQuantity(0.5,{code:"crate",conversionToBase:24}).quantityBase,12);
assert.throws(()=>convertToBaseQuantity(0,{code:"box",conversionToBase:12}),/positive/);
assert.throws(()=>convertToBaseQuantity(1,{code:"box",conversionToBase:0}),/factor/);
assert.throws(()=>convertToBaseQuantity(0.1,{code:"crate",conversionToBase:24}),/whole number/);
assert.equal(hasSufficientBaseStock(48,24,24),true);
assert.equal(hasSufficientBaseStock(48,24,25),false);
assert.equal(hasSufficientBaseStock(48,0,49),false);
assert.equal(getUnitPrice({code:"box",name:"Box",conversionToBase:12,retailPrice:5000,wholesalePrice:null},"retail"),5000);
assert.equal(getUnitPrice({code:"box",name:"Box",conversionToBase:12,retailPrice:5000,wholesalePrice:null},"wholesale"),null);
console.log("Product unit tests passed: conversions, stock guards and optional prices.");
