import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/services/offlineSales.ts", import.meta.url), "utf8");
const start = source.indexOf("export async function readPendingSales");
const end = source.indexOf("\nexport async function writePendingSales", start);
assert.ok(start >= 0 && end > start, "readPendingSales must exist");
const reader = source.slice(start, end);

assert.match(reader, /await AsyncStorage\.getItem\(keyFor/);
assert.match(reader, /await AsyncStorage\.getItem\(legacyPendingKeyFor/);
assert.match(reader, /throw new Error\("Hifadhi ya mauzo yanayosubiri imeharibika/);
assert.match(reader, /throw new Error\("Muundo wa hifadhi ya mauzo yanayosubiri si sahihi/);
assert.match(reader, /await AsyncStorage\.setItem\(keyFor/);
assert.match(reader, /await AsyncStorage\.removeItem\(legacyPendingKeyFor/);
assert.ok(reader.indexOf("await AsyncStorage.setItem") < reader.indexOf("await AsyncStorage.removeItem"), "legacy data must only be removed after the new copy is written");
assert.equal(/catch\s*\{\s*return\s*\[\]\s*;?\s*\}/.test(reader), false, "storage/parse failures must never masquerade as an empty outbox");

console.log("Offline outbox read-safety contract passed.");
