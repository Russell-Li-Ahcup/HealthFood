const METHODS = new Set(["GET", "PUT", "PROPFIND", "MKCOL"]);
const HEADERS = new Set(["authorization", "content-type", "if-match", "if-none-match", "depth", "accept-encoding"]);

function requestWebDav(net, payload, requestSession) {
  const url = new URL(payload?.url);
  const method = String(payload?.method || "GET").toUpperCase();
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !METHODS.has(method)) {
    throw new Error("无效的 WebDAV 请求");
  }
  const headers = {};
  for (const [key, value] of Object.entries(payload.headers || {})) {
    if (!HEADERS.has(key.toLowerCase()) || typeof value !== "string" || /[\r\n]/.test(value)) {
      throw new Error("无效的 WebDAV 请求头");
    }
    headers[key.toLowerCase()] = value;
  }
  if (payload.body !== undefined && (typeof payload.body !== "string" || !["PUT", "PROPFIND"].includes(method))) {
    throw new Error("无效的 WebDAV 请求内容");
  }
  return new Promise((resolve, reject) => {
    let finished = false;
    const request = net.request({
      url: url.href,
      method,
      session: requestSession,
      redirect: "manual",
      credentials: "omit",
      useSessionCookies: false,
    });
    const finish = (error, result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    };
    const timer = setTimeout(() => {
      finish(Object.assign(new Error("云盘连接超时，请稍后重试"), { code: "TIMEOUT" }));
      request.abort();
    }, 15_000);
    request.on("error", () => finish(new Error("桌面版无法连接云盘，请检查网络、代理和 HTTPS 证书")));
    request.on("redirect", (status, _method, target) => {
      finish(null, { status, headers: { location: target }, body: "" });
      request.abort();
    });
    request.on("response", (response) => {
      const chunks = [];
      response.on("error", () => finish(new Error("云盘响应读取失败，请重试")));
      response.on("aborted", () => finish(new Error("云盘响应中断，请重试")));
      response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      response.on("end", () => {
        const responseHeaders = {};
        for (const [key, value] of Object.entries(response.headers)) {
          if (value !== undefined) responseHeaders[key] = Array.isArray(value) ? value.join(", ") : String(value);
        }
        finish(null, { status: response.statusCode, headers: responseHeaders, body: Buffer.concat(chunks).toString("utf8") });
      });
    });
    for (const [key, value] of Object.entries(headers)) request.setHeader(key, value);
    request.setHeader("Accept-Encoding", "identity");
    request.setHeader("Cache-Control", "no-cache");
    if (payload.body !== undefined) request.write(payload.body);
    request.end();
  });
}

module.exports = { requestWebDav };
