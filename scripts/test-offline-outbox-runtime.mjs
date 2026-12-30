import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Module, { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const sourcePath = resolve(dirname(fileURLToPath(import.meta.url)), "../src/services/offlineSales.ts");
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
}).outputText;

class MemoryStorage {
  values = new Map();
  failGetKey = null;
  failSetKey = null;
  failRemoveKey = null;

  constructor(seed = {}) {
    for (const [key, value] of Object.entries(seed)) this.values.set(key, value);
  }

  async getItem(key) {
    if (this.failGetKey === key) throw new Error("simulated storage read failure");
    return this.values.has(key) ? this.values.get(key) : null;
  }

  async setItem(key, value) {
    if (this.failSetKey === key) throw new Error("simulated storage write failure");
    this.values.set(key, value);
  }

  async removeItem(key) {
    if (this.failRemoveKey === key) throw new Error("simulated storage delete failure");
    this.values.delete(key);
  }
}

function loadService(storage) {
  const mod = new Module(sourcePath);
  mod.filename = sourcePath;
  mod.paths = Module._nodeModulePaths(dirname(sourcePath));
  const originalRequire = mod.require.bind(mod);
  mod.require = (specifier) => {
    if (specifier === "@react-native-async-storage/async-storage") {
      return { __esModule: true, default: storage };
    }
    return originalRequire(specifier);
  };
  mod._compile(compiled, sourcePath);
  return mod.exports;
}

const currentKey = "gunx:offline-sales:v3:shop-1:user-1:owner";
const legacyOwnerKey = "gunx:offline-sales:v1:shop-1";
const legacyStaffKey = "gunx:offline-sales:v2:shop-1:user-1";
const sampleSale = {
  shopId: "shop-1",
  idempotencyKey: "idem-1",
  items: [{ product_id: "product-1", quantity: 2 }],
  sale: {
    lines: [{ productId: "product-1", quantity: 2, unitCost: 450 }],
  },
  queuedAt: "2026-12-30T00:00:00.000Z",
};

{
  const storage = new MemoryStorage();
  const { readPendingSales } = loadService(storage);
  assert.deepEqual(await readPendingSales("shop-1", "user-1", "owner"), []);
}

{
  const storage = new MemoryStorage({ [legacyOwnerKey]: JSON.stringify([sampleSale]) });
  storage.failGetKey = currentKey;
  const { readPendingSales } = loadService(storage);
  await assert.rejects(readPendingSales("shop-1", "user-1", "owner"), /simulated storage read failure/);
  assert.equal(storage.values.has(legacyOwnerKey), true, "legacy outbox must remain after primary read failure");
}

{
  const storage = new MemoryStorage({ [currentKey]: "{" });
  const { readPendingSales } = loadService(storage);
  await assert.rejects(readPendingSales("shop-1", "user-1", "owner"), /imeharibika/);
  assert.equal(storage.values.get(currentKey), "{", "corrupt data must not be overwritten");
}

{
  const storage = new MemoryStorage({ [currentKey]: JSON.stringify({ not: "an array" }) });
  const { readPendingSales } = loadService(storage);
  await assert.rejects(readPendingSales("shop-1", "user-1", "owner"), /si sahihi/);
}

{
  const storage = new MemoryStorage({ [legacyOwnerKey]: JSON.stringify([sampleSale]) });
  storage.failSetKey = currentKey;
  const { readPendingSales } = loadService(storage);
  await assert.rejects(readPendingSales("shop-1", "user-1", "owner"), /simulated storage write failure/);
  assert.equal(storage.values.has(legacyOwnerKey), true, "legacy outbox must survive failed copy");
  assert.equal(storage.values.has(currentKey), false, "failed copy must not create a current outbox");
}

{
  const storage = new MemoryStorage({ [legacyOwnerKey]: JSON.stringify([sampleSale]) });
  const { readPendingSales } = loadService(storage);
  const result = await readPendingSales("shop-1", "user-1", "owner");
  assert.equal(result.length, 1);
  assert.equal(result[0].sale.lines[0].unitCost, 450, "owner should retain cost data");
  assert.equal(storage.values.has(legacyOwnerKey), false, "legacy key is removed after durable copy");
  assert.deepEqual(JSON.parse(storage.values.get(currentKey)), result);
}

{
  const staffCurrentKey = "gunx:offline-sales:v3:shop-1:user-1:cashier";
  const storage = new MemoryStorage({ [legacyStaffKey]: JSON.stringify([sampleSale]) });
  const { readPendingSales } = loadService(storage);
  const result = await readPendingSales("shop-1", "user-1", "cashier");
  assert.equal(result[0].sale.lines[0].unitCost, 0, "non-owner cached sale must not expose cost data");
  assert.equal(storage.values.has(legacyStaffKey), false);
  assert.deepEqual(JSON.parse(storage.values.get(staffCurrentKey)), result);
}

{
  const storage = new MemoryStorage({ [legacyOwnerKey]: JSON.stringify([sampleSale]) });
  storage.failRemoveKey = legacyOwnerKey;
  const { readPendingSales } = loadService(storage);
  await assert.rejects(readPendingSales("shop-1", "user-1", "owner"), /simulated storage delete failure/);
  assert.equal(storage.values.has(currentKey), true, "new copy must be durable before legacy deletion");
  assert.equal(storage.values.has(legacyOwnerKey), true, "failed deletion must leave the original copy intact");
  storage.failRemoveKey = null;
  const retry = await readPendingSales("shop-1", "user-1", "owner");
  assert.equal(retry.length, 1, "retry must read the durable current outbox");
}

{
  const storage = new MemoryStorage();
  const { writePendingSales } = loadService(storage);
  await assert.rejects(writePendingSales("", "user-1", "owner", []), /vinahitajika/);
  await assert.rejects(writePendingSales("shop-1", null, "owner", []), /vinahitajika/);
}

console.log("Offline outbox runtime storage-failure and legacy-migration tests passed.");
