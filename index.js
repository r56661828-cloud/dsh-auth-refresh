/**
 * dsh-auth-refresh — secure one-click relogin for the dsh web UI.
 *
 * Adds these public routes on the web carrier:
 *
 *   GET  /__auth-refresh    confirm page: explains the expired session, one button.
 *   GET  /auth              short, guessable alias for the same page.
 *   POST /__auth-refresh    loopback + peer + Sec-Fetch-Site fence, then 302 to
 *   POST /auth              the current process token URL contributed by the
 *                           token provider through the public
 *                           `webserver/entry-url` event (emitted on demand).
 *                           Cookie minting itself stays inside dsh's own
 *                           authorizeIndex — this plugin never touches secrets
 *                           or signing.
 *   GET  /__dsh-auth/sw.js  the Service Worker (mode injected at serve time).
 *
 * Every authenticated index.html receives a probe via webServer.tapIndex: it
 * registers the worker (or unregisters a stale one when this plugin is gone)
 * The always-visible session badge is a Client plugin (client.js) registered in
 * the sidebar-footer action slot, so dsh owns its placement and styling.
 *
 * The worker only acts on top-level GET navigations that come back 401:
 *   mode=confirm → swap the 401 body for the confirm page (one click);
 *   mode=auto    → repair in the background and refetch, no interaction.
 * Everything else passes through untouched.
 */

import { readFile } from "node:fs/promises";

const REFRESH_PATH = "/__auth-refresh";
const RENEW_PATH = "/auth";
const SW_PATH = "/__dsh-auth/sw.js";

const COPY = {
  en: {
    lang: "en",
    title: "dsh session expired",
    lead: "Your dsh browser session ended. This is the normal 30-day renewal — reconnecting takes one click and stays entirely on this machine.",
    button: "Reconnect",
    working: "Reconnecting…",
    done: "Connected. Opening the workspace…",
    failed: "Reconnect failed. Is dsh web still running? Retry in a moment.",
    note: "The signed-cookie exchange runs in the background; the token is never displayed.",
  },
  zh: {
    lang: "zh",
    title: "dsh 会话已过期",
    lead: "浏览器与 dsh 的登录态已失效。这是每 30 天一次的正常续期，点一下即可重新连接，全程只发生在这台机器上。",
    button: "重新连接",
    working: "正在重新连接…",
    done: "已连接，正在打开工作区…",
    failed: "重新连接失败。请确认 dsh web 是否仍在运行，稍后重试。",
    note: "Cookie 续签在后台完成，令牌不会显示在地址栏。",
  },
};

const PROBE = [
  `(function(){`,
  `var sw=${JSON.stringify(SW_PATH)};`,
  `var root=location.origin+"/";`,
  `var KEY="dsh-auth-refresh:notice-v1";`,
  `function clean(){try{navigator.serviceWorker.getRegistrations().then(function(rs){rs.forEach(function(g){if(g.scope!==root)g.unregister();});}).catch(function(){});}catch(e){}}`,
  `function notice(ok){`,
  `  try{if(localStorage.getItem(KEY))return;localStorage.setItem(KEY,"1");}catch(e){}`,
  `  try{`,
  `    var dark=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches;`,
  `    var d=document.createElement("div");`,
  `    d.setAttribute("role","status");`,
  `    d.style.cssText="position:fixed;right:18px;bottom:18px;z-index:2147483000;max-width:min(90vw,420px);padding:13px 14px;border-radius:10px;font:13px/1.55 system-ui,-apple-system,'Segoe UI',sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.22);border:1px solid "+(dark?"rgba(255,255,255,.14)":"rgba(0,0,0,.08)")+";background:"+(dark?"#22252a":"#ffffff")+";color:"+(dark?"#e8eaed":"#1c1e21")+";display:flex;gap:10px;align-items:flex-start";`,
  `    var t=document.createElement("span");`,
  `    t.style.flex="1";`,
  `    var zh=/^zh/i.test(document.documentElement.lang||navigator.language||"");`,
  `    t.textContent=zh?(ok?"dsh-auth-refresh 已启用：自动续登就绪。若某天遇到 401 白页，打开 /auth 即可恢复；本地址此后会自动处理。":"dsh-auth-refresh：当前浏览器未启用 Service Worker，无法自动续登。遇到 401 时请手动打开 /auth。"):(ok?"dsh-auth-refresh is active: auto-relogin is ready. If you ever hit a 401 page, open /auth to recover; this address is handled automatically from now on.":"dsh-auth-refresh: Service Worker is unavailable in this browser, so auto-relogin is off. Open /auth manually when you hit a 401 page.");`,
  `    var b=document.createElement("button");`,
  `    b.type="button";b.textContent=zh?"知道了":"Got it";`,
  `    b.style.cssText="flex:none;padding:4px 9px;border-radius:6px;border:1px solid "+(dark?"rgba(255,255,255,.2)":"rgba(0,0,0,.15)")+";background:transparent;color:inherit;font:inherit;cursor:pointer";`,
  `    b.onclick=function(){if(d.parentNode)d.parentNode.removeChild(d);};`,
  `    d.appendChild(t);d.appendChild(b);`,
  `    document.body.appendChild(d);`,
  `  }catch(e){}`,
  `}`,
  `if(!("serviceWorker" in navigator)){notice(false);return;}`,
  `fetch(sw,{method:"HEAD",cache:"no-store"}).then(function(r){`,
  `if(!r.ok){notice(false);return;}`,
  `navigator.serviceWorker.register(sw,{scope:"/"}).then(function(){notice(true);clean();}).catch(function(){notice(false);});`,
  `}).catch(function(){});`,
  `})();`,
].join("");

function loopbackHost(host) {
  if (typeof host !== "string" || host.length === 0) return false;
  let hostname;
  try {
    hostname = new URL(`http://${host}`).hostname;
  } catch {
    return false;
  }
  return hostname === "localhost" || hostname === "::1" || hostname.startsWith("127.");
}

/** Normalize an IPv4-mapped IPv6 peer address and test it for loopback. */
function loopbackPeer(address) {
  if (typeof address !== "string") return false;
  const bare = address.startsWith("::ffff:") ? address.slice(7) : address;
  return bare === "::1" || bare === "0:0:0:0:0:0:0:1" || bare.startsWith("127.");
}

/**
 * The token must only ever reach a request that plausibly comes from the
 * machine's own user: a loopback peer socket, a loopback Host header, and
 * browser fetch-metadata that excludes cross-site drive-by navigations. A
 * missing Sec-Fetch-Site (old browsers, address-bar tools) falls back to
 * requiring a missing or same-origin Origin.
 *
 * The peer check is the second, independent fence: with it a listener bound to
 * a LAN address can no longer be reached by a remote client forging
 * `Host: 127.0.0.1`. Deployments whose legitimate browsers arrive through a
 * non-loopback hop (WSL NAT forwarding is the common case) must opt out with
 * `allowNonLoopback`, accepting that only the Host/Sec-Fetch checks remain.
 */
function fenced(req, allowNonLoopback) {
  if (!allowNonLoopback && !loopbackPeer(req.socket?.remoteAddress)) return false;
  if (!loopbackHost(req.headers.host)) return false;
  const site = req.headers["sec-fetch-site"];
  if (site === "same-origin" || site === "none") return true;
  if (site === undefined) {
    const origin = req.headers.origin;
    return origin === undefined || origin === `http://${req.headers.host}`;
  }
  return false;
}

/**
 * Resolve this process's authenticated entry URL. The token provider
 * contributes it through the public `webserver/entry-url` event, so emitting
 * the event on demand always yields the live process token, never a stale one.
 */
function authenticatedTarget(ctx, host) {
  let base;
  try {
    base = new URL(`http://${host}/`);
  } catch {
    return undefined;
  }
  const entries = [];
  let dispatchError;
  try {
    ctx.emit(ctx.webServer, "webserver/entry-url", base.href, entries);
  } catch (error) {
    // Cordis collects synchronous listener failures and rethrows as an
    // AggregateError only after every listener has run, so entries already
    // contributed by surviving listeners (the token provider) stay usable.
    // Keep them; only give up — and only then report — when nothing valid
    // was contributed.
    dispatchError = error;
  }
  if (Array.isArray(entries)) {
    const entry = entries.find(
      (item) => item && item.open === true && typeof item.url === "string",
    );
    if (entry) {
      try {
        const target = new URL(entry.url);
        if (target.origin === base.origin) return target.href;
      } catch {
        // invalid entry URL: fall through to the failure path below
      }
    }
  }
  if (dispatchError !== undefined) {
    ctx.logger?.warn?.(
      "dsh-auth-refresh: webserver/entry-url dispatch failed",
      dispatchError,
    );
  }
  return undefined;
}

function sendForbidden(res) {
  res.writeHead(403, {
    "cache-control": "no-store",
    "content-type": "text/plain; charset=utf-8",
    "x-content-type-options": "nosniff",
  });
  res.end("forbidden\n");
}

function pickCopy(req) {
  const accept = req.headers["accept-language"] ?? "";
  return /(^|[,;])\s*zh\b/i.test(accept) ? COPY.zh : COPY.en;
}

function renderPage(copy) {
  return `<!doctype html>
<html lang="${copy.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${copy.title}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
         font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;
         background:#f6f7f8; color:#1c1e21; }
  @media (prefers-color-scheme: dark) { body { background:#17191c; color:#e8eaed; } }
  main { max-width:26rem; padding:2.5rem 2.75rem; border-radius:14px;
         background:#fff; box-shadow:0 6px 24px rgba(0,0,0,.08); }
  @media (prefers-color-scheme: dark) { main { background:#22252a; box-shadow:none; } }
  h1 { font-size:1.15rem; margin:0 0 .6rem; }
  p { margin:.35rem 0; }
  .lead { opacity:.85; }
  button { margin-top:1.2rem; width:100%; padding:.65rem 1rem; font:inherit; font-weight:600;
           border:0; border-radius:8px; cursor:pointer; background:#2f6fde; color:#fff; }
  button:hover { filter:brightness(1.08); }
  button:disabled { opacity:.6; cursor:default; }
  .status { min-height:1.4em; margin-top:.8rem; font-size:.85rem; opacity:.75; }
  .note { margin-top:1rem; font-size:.8rem; opacity:.6; }
</style>
</head>
<body>
<main>
  <h1>${copy.title}</h1>
  <p class="lead">${copy.lead}</p>
  <button id="go" type="button">${copy.button}</button>
  <p class="status" id="status"></p>
  <p class="note">${copy.note}</p>
</main>
<script>
  var btn=document.getElementById("go"),st=document.getElementById("status");
  btn.addEventListener("click",function(){
    btn.disabled=true;st.textContent=${JSON.stringify(copy.working)};
    fetch(${JSON.stringify(REFRESH_PATH)},{method:"POST",credentials:"same-origin",redirect:"follow",cache:"no-store"})
      .then(function(r){
        if(r.ok){st.textContent=${JSON.stringify(copy.done)};location.replace("/");}
        else{st.textContent=${JSON.stringify(copy.failed)};btn.disabled=false;}
      })
      .catch(function(){st.textContent=${JSON.stringify(copy.failed)};btn.disabled=false;});
  });
</script>
</body>
</html>
`;
}

function sendPage(req, res) {
  const body = renderPage(pickCopy(req));
  res.writeHead(200, {
    "cache-control": "no-store",
    "content-type": "text/html; charset=utf-8",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

function injectProbe(html) {
  if (typeof html !== "string" || !html.includes("</body>")) return html;
  return html.replace("</body>", `<script>${PROBE}</script></body>`);
}

export const name = "dsh-auth-refresh";

export const inject = ["webServer"];

export function apply(ctx, config) {
  const mode = config?.mode === "auto" ? "auto" : "confirm";
  const allowNonLoopback = config?.allowNonLoopback === true;
  const workerTemplate = readWorker();

  const handlePost = (req, res) => {
    if (!fenced(req, allowNonLoopback)) {
      sendForbidden(res);
      return;
    }
    const target = authenticatedTarget(ctx, req.headers.host);
    if (target === undefined) {
      res.writeHead(503, {
        "cache-control": "no-store",
        "content-type": "text/plain; charset=utf-8",
      });
      res.end("no login token is available; reopen the URL printed by dsh web.\n");
      return;
    }
    res.writeHead(302, {
      "cache-control": "no-store",
      location: target,
      "referrer-policy": "no-referrer",
    });
    res.end();
  };

  const refreshHandler = (req, res) => {
    if (req.method === "POST") {
      handlePost(req, res);
      return;
    }
    if (req.method === "GET" || req.method === "HEAD") {
      sendPage(req, res);
      return;
    }
    res.writeHead(405, { allow: "GET, HEAD, POST", "cache-control": "no-store" });
    res.end();
  };

  const offRefresh = ctx.webServer.register({
    kind: "exact",
    path: REFRESH_PATH,
    auth: "anonymous",
    handler: refreshHandler,
  });

  const offRenew = ctx.webServer.register({
    kind: "exact",
    path: RENEW_PATH,
    auth: "anonymous",
    handler: refreshHandler,
  });

  const offWorker = ctx.webServer.register({
    kind: "exact",
    path: SW_PATH,
    auth: "anonymous",
    handler: async (req, res) => {
      let body;
      try {
        body = (await workerTemplate).replaceAll("__DSH_AUTH_MODE__", mode);
      } catch {
        res.writeHead(404, { "cache-control": "no-store" });
        res.end();
        return;
      }
      res.writeHead(200, {
        "cache-control": "no-cache",
        "content-type": "text/javascript; charset=utf-8",
        "x-content-type-options": "nosniff",
        "service-worker-allowed": "/",
      });
      res.end(req.method === "HEAD" ? undefined : body);
    },
  });

  const untap = ctx.webServer.tapIndex(injectProbe);

  return () => {
    offRefresh();
    offRenew();
    offWorker();
    untap();
  };
}

function readWorker() {
  return readFile(new URL("./lib/sw.js", import.meta.url), "utf8");
}
