import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261202010000_branch_stock_audit_and_alerts.sql", import.meta.url), "utf8");
const audio = readFileSync(new URL("../src/services/stockAlertSound.ts", import.meta.url), "utf8");
const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const appConfig = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));

assert.match(app, /Modal, KeyboardAvoidingView, Platform/, "stock adjustment UI must use a mobile-safe modal and keyboard avoidance");
assert.match(app, /label="− Stock out"/, "each General Business stock item must expose a Stock Out action");
assert.match(app, /supabase\.rpc\("adjust_branch_stock"/, "stock changes must go through the audited RPC");
assert.match(app, /p_shop_id:shopId[\s\S]*p_branch_id:activeBranchId[\s\S]*p_product_id:product\.id/, "RPC must be scoped to the active tenant, branch and product");
assert.match(app, /p_idempotency_key:key/, "RPC calls must retain an idempotency key");
assert.match(app, /stockOutSubmitLock\.current/, "rapid repeat taps must not issue parallel adjustment RPCs");
assert.match(app, /refreshProductsFromCloud\(\)[\s\S]*loadBranchStockPanel\(activeBranchId\)/, "successful adjustments must refresh catalogue, alerts and audit history");
assert.match(app, /from\("branch_stock_adjustments"\)/, "the UI must load the branch-scoped adjustment history");
assert.match(app, /rpc\("get_my_branch_stock_alerts"/, "the Stock screen must load alerts for the signed-in user");
assert.match(app, /receive_branch_stock[\s\S]*loadBranchStockPanel\(activeBranchId\)/, "receiving stock must refresh alerts so resolved warnings disappear");
assert.match(app, /alert\.branch_id===activeBranchId/, "low-stock alerts must be filtered to the currently selected branch");
assert.match(app, /rpc\("mark_branch_stock_alert_read"/, "users must be able to mark their own stock alert as read");
assert.match(app, /alert\.status==="active"/, "only active low-stock alerts should be displayed");
assert.match(app, /alert\.product_name/, "each alert must identify the affected product");
assert.match(app, /alert\.reorder_level/, "each alert must show the configured reorder threshold");
assert.match(app, /stockPanelRequest\.current/, "out-of-order branch requests must not restore stale stock history or alerts");
assert.match(app, /stockPanelBranchId===activeBranchId/, "history rows must never be displayed under a different selected branch");
assert.match(app, /stockOutType==="count"[\s\S]*stockOutType==="correction"/, "the UI must preview count and signed correction results");
assert.match(migration, /create or replace function public\.adjust_branch_stock/, "the server adjustment RPC must exist");
assert.match(migration, /public\.has_branch_access\(p_shop_id,p_branch_id\)/, "the RPC must verify branch access");
assert.match(migration, /Stock adjustment permission required/, "the RPC must enforce stock adjustment roles/permission");
assert.match(migration, /Adjustment would make branch stock negative/, "the RPC must reject negative branch stock");
assert.match(migration, /insert into public\.branch_stock_movements/, "the RPC must append the movement ledger");
assert.match(migration, /revoke all on function public\.adjust_branch_stock\([\s\S]*?from public,anon/, "the privileged RPC must not be executable by public or anon");

console.log("Branch stock-out client contract checks passed.");

assert.equal(packageJson.dependencies["expo-audio"], "~1.0.11", "short alert audio must use the SDK 54-compatible Expo Audio release");
assert.match(app, /stockAlertSoundEnabled/, "users must be able to mute stock alert sounds");
assert.match(app, /AsyncStorage\.setItem\(stockAlertSoundStorageKey/, "the mute preference must persist on this device");
assert.match(app, /playStockAlertSound\(\)/, "new branch low-stock alerts must play the short sound");
assert.match(app, /seenStockAlertIdsRef/, "existing alerts and branch changes must not replay sounds");
assert.match(app, /setInterval\(\(\)=>\{if\(AppState\.currentState==="active"\)void loadBranchStockAlerts\(activeBranchId\);\},45000\)/, "new alerts must be refreshed periodically while the app is active");
assert.match(app, /stockAlertsContextKey!==branchKey/, "sound monitoring must wait for the current user and branch alert query before establishing its baseline");
assert.match(app, /stockAlertSoundBranchRef\.current!==branchKey/, "existing alerts must not beep when changing branches or accounts");
assert.match(app, /previewStockAlertSound/, "users must be able to test the sound from Settings");
assert.match(audio, /createAudioPlayer/, "the alert sound must use Expo Audio");
assert.match(audio, /EncodingType\.Base64/, "the short alert tone must be created locally without network access");
assert.ok(appConfig.expo.plugins.some((plugin) => Array.isArray(plugin) && plugin[0] === "expo-audio" && plugin[1]?.recordAudioAndroid === false && plugin[1]?.enableBackgroundPlayback === false), "audio configuration must not request microphone or background playback");
