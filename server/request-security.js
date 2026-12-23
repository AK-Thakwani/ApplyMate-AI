import { timingSafeEqual } from "node:crypto";

export const clientHeader = "X-ApplyMate-Client";
export const isLoopbackHost = value => /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(value || "");

export function requestSecurity({ host, token = "", extensionId = "", limit = 60, concurrency = 4 }) {
  const local = isLoopbackHost(host) || host === "::1";
  if (extensionId && !/^[a-p]{32}$/.test(extensionId)) {
    throw Error("APPLYMATE_EXTENSION_ID must be a Chrome extension ID.");
  }
  if (!local && (!extensionId || Buffer.byteLength(token) < 32)) {
    throw Error("Network binding requires APPLYMATE_EXTENSION_ID and an APPLYMATE_API_TOKEN of at least 32 bytes.");
  }
  const expectedToken = Buffer.from(token);
  let windowStarted = Date.now();
  let used = 0;
  let active = 0;
  const allowedOrigin = origin => extensionId
    ? origin === `chrome-extension://${extensionId}`
    : /^chrome-extension:\/\/[a-p]{32}$/.test(origin || "");

  function protect(req, res, next) {
    if (local && !isLoopbackHost(req.get("Host"))) {
      return res.status(403).json({error: "Use the local ApplyMate backend address."});
    }
    const origin = req.get("Origin");
    if (origin && !allowedOrigin(origin)) return res.status(403).json({error: "Open ApplyMate to use this backend."});
    next();
  }
  function protectApi(req, res, next) {
    res.set("Cache-Control", "no-store");
    if (req.get(clientHeader) !== "extension") {
      return res.status(403).json({error: "Reload the ApplyMate extension before using this backend."});
    }
    if (expectedToken.length) {
      const supplied = Buffer.from(req.get("Authorization") || "");
      const expected = Buffer.concat([Buffer.from("Bearer "), expectedToken]);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        return res.status(401).json({error: "Check the backend access token in ApplyMate settings."});
      }
    }
    const now = Date.now();
    if (now - windowStarted >= 60000) {
      windowStarted = now;
      used = 0;
    }
    if (used >= limit || active >= concurrency) {
      res.set("Retry-After", String(used >= limit ? Math.max(1, Math.ceil((60000 - (now - windowStarted)) / 1000)) : 5));
      return res.status(429).json({error: "ApplyMate is busy. Wait briefly and try again."});
    }
    used++;
    active++;
    let released = false;
    const release = () => {
      if (!released) active--;
      released = true;
    };
    res.once("finish", release);
    res.once("close", release);
    next();
  }
  return {allowedOrigin, protect, protectApi};
}
