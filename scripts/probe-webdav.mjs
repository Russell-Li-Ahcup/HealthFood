import fs from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const cfg = JSON.parse(fs.readFileSync(new URL("../.tmp-sync-config.json", import.meta.url), "utf8"));
const dav = cfg.webdav;
const auth = "Basic " + Buffer.from(`${dav.username}:${dav.password}`).toString("base64");
const base = dav.endpoint.replace(/\/+$/, "");
const file = `${base}/${String(cfg.remotePath).replace(/^\/+/, "")}`;

async function probe(label, url, init) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    console.log(
      JSON.stringify({
        label,
        url: url.replace(dav.password, "***"),
        status: res.status,
        type: res.type,
        ms: Date.now() - started,
        etag: res.headers.get("etag"),
        contentType: res.headers.get("content-type"),
        location: res.headers.get("location"),
        bodyBytes: Buffer.byteLength(text),
        bodyHead: text.slice(0, 80).replace(/\s+/g, " "),
      }),
    );
    return res.status;
  } catch (error) {
    console.log(JSON.stringify({ label, error: error instanceof Error ? error.message : String(error), code: error?.cause?.code || error?.code }));
    return 0;
  }
}

const xml = `<?xml version="1.0"?><propfind xmlns="DAV:"><prop><displayname/></prop></propfind>`;
await probe("propfind-root", `${base}/`, { method: "PROPFIND", headers: { Authorization: auth, Depth: "0", "Content-Type": "text/xml" }, body: xml });
await probe("propfind-root-nobody", `${base}/`, { method: "PROPFIND", headers: { Authorization: auth, Depth: "0" } });
await probe("options-root", `${base}/`, { method: "OPTIONS", headers: { Authorization: auth } });
await probe("get-file", file, { method: "GET", headers: { Authorization: auth } });
await delay(200);
