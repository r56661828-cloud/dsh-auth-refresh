/*
 * dsh-auth-refresh service worker — a navigation-401 sentinel.
 *
 * Discipline:
 *   - only top-level GET navigations are ever inspected;
 *   - every other request passes through with no respondWith (zero interference);
 *   - nothing is ever cached; the worker owns no business state.
 *
 * On a 401 navigation:
 *   confirm mode → the confirm page at /__auth-refresh is served in place of
 *                  the 401 body (address bar unchanged); its one button runs
 *                  the background token exchange and reloads into the UI.
 *   auto mode    → the exchange runs immediately; if it succeeds the navigation
 *                  is refetched and the user never sees anything.
 *
 * Uninstall path: once this plugin is removed, /__dsh-auth/sw.js answers 404
 * and the probe injected into index.html unregisters this worker.
 */

const REFRESH_PATH = "/__auth-refresh";
const MODE = "__DSH_AUTH_MODE__";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

async function repair() {
  try {
    const response = await fetch(REFRESH_PATH, {
      method: "POST",
      credentials: "same-origin",
      redirect: "follow",
      cache: "no-store",
    });
    return response.ok;
  } catch {
    return false;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  event.respondWith(
    (async () => {
      let upstream;
      try {
        upstream = await fetch(request, { cache: "reload" });
      } catch {
        return new Response("dsh web unreachable.\n", {
          status: 503,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
      if (upstream.status !== 401) return upstream;
      if (MODE === "auto") {
        if (await repair()) {
          try {
            return await fetch(request, { cache: "reload" });
          } catch {
            /* fall through to the original 401 */
          }
        }
        return upstream;
      }
      try {
        return await fetch(REFRESH_PATH, { cache: "reload" });
      } catch {
        return upstream;
      }
    })(),
  );
});
