import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/components/LocalizedText.tsx", import.meta.url), "utf8");

function readDictionary(name, nextName) {
  const start = source.indexOf(`const ${name}:`);
  const endMarker = nextName === "function translate" ? "function translate(" : `const ${nextName}:`;
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Missing dictionary ${name}`);
  const block = source.slice(start, end);
  return [...block.matchAll(/\["((?:[^"\\]|\\.)*)",\s*"((?:[^"\\]|\\.)*)"\]/g)]
    .map(match => JSON.parse(`["${match[1]}","${match[2]}"]`));
}

const swToEn = readDictionary("SW_EN", "EN_SW");
const enToSw = readDictionary("EN_SW", "function translate");
assert.ok(swToEn.length >= 600, `Expected broad Swahili dictionary, got ${swToEn.length}`);
assert.ok(enToSw.length >= 600, `Expected broad English dictionary, got ${enToSw.length}`);

function assertUniqueKeys(pairs, label) {
  const keys = pairs.map(([key]) => key);
  assert.equal(new Set(keys).size, keys.length, `${label} contains duplicate keys`);
}
assertUniqueKeys(swToEn, "SW→EN");
assertUniqueKeys(enToSw, "EN→SW");

function translate(value, pairs) {
  const dictionary = new Map(pairs);
  const keys = [...dictionary.keys()].filter(Boolean).sort((a, b) => b.length - a.length);
  const escaped = keys.map(key => [...key].map(char => ".*+?^${}()|[]".includes(char) || char === String.fromCharCode(92) ? String.fromCharCode(92) + char : char).join(""));
  return value.replace(new RegExp(escaped.join("|"), "g"), match => dictionary.get(match) ?? match);
}

for (const [sw, en] of swToEn) assert.equal(translate(sw, swToEn), en, `SW→EN failed: ${sw}`);
for (const [en, sw] of enToSw) assert.equal(translate(en, enToSw), sw, `EN→SW failed: ${en}`);

assert.equal(translate("KARIBU TENA", swToEn), "WELCOME BACK");
assert.equal(translate("WELCOME BACK", enToSw), "KARIBU TENA");
assert.equal(translate("Business Manager", enToSw), "Meneja wa Biashara");
assert.equal(translate("Stock Kuu", swToEn), "Main Inventory");
assert.equal(translate("Change Language / Badilisha Lugha", swToEn), "Change Language");
assert.equal(translate("Change Language / Badilisha Lugha", enToSw), "Badilisha Lugha");
assert.equal(
  translate("Chagua lugha ya kiolesura cha GUNX SMART BUSINESS.", swToEn),
  "Choose the GUNX SMART BUSINESS interface language."
);
assert.equal(
  translate("Refund ya 2 aina ya bidhaa imehifadhiwa. Kiasi: 100", swToEn),
  "Refund for 2 product type(s) saved. Amount: 100"
);
assert.equal(
  translate("Refund for 2 product type(s) saved. Amount: 100", enToSw),
  "Refund ya 2 aina ya bidhaa imehifadhiwa. Kiasi: 100"
);

console.log(`Language dictionary checks passed: ${swToEn.length} SW→EN and ${enToSw.length} EN→SW entries.`);
