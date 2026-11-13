import fs from "node:fs";

const cfg = JSON.parse(fs.readFileSync(new URL("../.tmp-sync-config.json", import.meta.url), "utf8"));
const dav = cfg.webdav;
const origin = process.env.APP_ORIGIN || "http://localhost:3000";
const path = String(cfg.remotePath || "/HealthFood/data.json").replace(/^\/+/, "");
const headers = {
  "X-WebDAV-Endpoint": dav.endpoint,
  "X-WebDAV-Username": encodeURIComponent(dav.username),
  "X-WebDAV-Password": encodeURIComponent(dav.password),
  "X-WebDAV-Encoding": "uri",
  "X-WebDAV-Auth": "basic",
};

async function call(label, url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...headers, ...init.headers }, cache: "no-store" });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  console.log(
    JSON.stringify({
      label,
      status: res.status,
      etag: res.headers.get("etag"),
      ok: json?.ok,
      error: json?.error,
      bytes: Buffer.byteLength(text),
    }),
  );
  return { res, text, json };
}

const probe = await call("propfind", `${origin}/api/sync/webdav`, { method: "POST" });
if (probe.res.status !== 200 || !probe.json?.ok) {
  process.exitCode = 1;
  throw new Error("localhost WebDAV 代理 PROPFIND 失败");
}

const missing = await call("get-missing", `${origin}/api/sync/webdav?path=${encodeURIComponent(path)}`);
if (![200, 404].includes(missing.res.status)) {
  process.exitCode = 1;
  throw new Error("localhost GET 意外失败");
}

const payload = JSON.stringify({
  version: 1,
  meta: { updatedAt: new Date().toISOString() },
  profile: null,
  settings: {
    updatedAt: new Date().toISOString(),
    mealsPerDay: 3,
    mealSplit: { breakfast: 0.3, lunch: 0.4, dinner: 0.3 },
    mealSplitCustomized: false,
    dietTags: [],
    shopping: { mode: "fixed", fixedWeekdays: [6], randomTimesPerWeek: 1, seed: 1, manualDates: [], skippedTripDates: [] },
  },
  ingredients: [],
  recipes: [],
  products: [],
  mealEntries: [],
  shoppingTrips: [],
  inventory: [],
  weightLogs: [],
  tombstones: {
    ingredients: {},
    recipes: {},
    products: {},
    mealEntries: {},
    shoppingTrips: {},
    inventory: {},
    weightLogs: {},
  },
});

const put = await call("put", `${origin}/api/sync/webdav?path=${encodeURIComponent("HealthFood/localhost-probe.json")}`, {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: payload,
});
if (put.res.status !== 200) {
  process.exitCode = 1;
  throw new Error("localhost PUT 失败");
}

const got = await call("get-probe", `${origin}/api/sync/webdav?path=${encodeURIComponent("HealthFood/localhost-probe.json")}`);
if (got.res.status !== 200) {
  process.exitCode = 1;
  throw new Error("localhost GET 探针失败");
}

console.log("localhost WebDAV proxy ok");
