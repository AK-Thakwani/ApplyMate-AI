const defaultBackend = "http://localhost:8787";

export function parseBackendUrl(input) {
  const url = new URL(input || defaultBackend);
  const loopback = ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
      url.username || url.password || url.search || url.hash) {
    throw Error("Use HTTPS or a local HTTP backend address.");
  }
  return url;
}

export async function callBackend(path, body, timeout = 45000) {
  const { settings = {} } = await chrome.storage.local.get("settings");
  const base = parseBackendUrl(settings.backendUrl);
  const headers = {"X-ApplyMate-Client": "extension"};
  if (!(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  if (settings.backendToken) headers.Authorization = `Bearer ${settings.backendToken}`;
  const response = await fetch(base.href.replace(/\/$/, "") + path, {
    method: "POST", headers, body, signal: AbortSignal.timeout(timeout),
    redirect: "error", credentials: "omit", cache: "no-store"
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Error(data.error || `Backend returned HTTP ${response.status}`);
  }
  return response;
}
