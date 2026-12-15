import { test } from "node:test";
import assert from "node:assert/strict";
import { apply } from "../index.js";

const BASE = "http://127.0.0.1:3080";

function harness({ entry, throwAfterPush } = {}) {
  const routes = new Map();
  const warnings = [];
  const ctx = {
    // routes.warnings mirrors ctx.logger.warn so tests can assert when the
    // plugin does (or does not) report an entry-url dispatch failure.
    logger: {
      warn: (...message) => {
        warnings.push(message);
      },
    },
    webServer: {
      register: (r) => {
        routes.set(r.path, r);
        return () => {};
      },
      tapIndex: () => () => {},
    },
    emit: (target, event, base, entries) => {
      if (event !== "webserver/entry-url") {
        throw new Error(`unexpected event ${event}`);
      }
      if (entry) entries.push(entry(base));
      if (throwAfterPush) {
        throw new AggregateError(
          [new Error("other listener")],
          "one or more listeners failed",
        );
      }
    },
  };
  apply(ctx, { mode: "confirm" });
  return Object.assign(routes, { warnings });
}

function fakeReq({
  method = "GET",
  url = "/",
  host = "127.0.0.1:3080",
  remoteAddress = "127.0.0.1",
  site,
  origin,
} = {}) {
  const headers = { host };
  if (site !== undefined) headers["sec-fetch-site"] = site;
  if (origin !== undefined) headers.origin = origin;
  return { method, url, headers, socket: { remoteAddress } };
}

function fakeRes() {
  const res = {
    statusCode: undefined,
    headers: undefined,
    body: undefined,
  };
  res.writeHead = (statusCode, headers) => {
    res.statusCode = statusCode;
    res.headers = headers;
  };
  res.end = (body) => {
    res.body = body;
  };
  return res;
}

test("three routes are registered with auth anonymous", () => {
  const routes = harness();
  for (const path of ["/__auth-refresh", "/auth", "/__dsh-auth/sw.js"]) {
    const route = routes.get(path);
    assert.ok(route, `route ${path} must be registered`);
    assert.equal(route.kind, "exact");
    assert.equal(route.auth, "anonymous", `route ${path} must be anonymous`);
    assert.equal(typeof route.handler, "function");
  }
});

test("GET /auth (unauthenticated equivalent) returns 200 confirm page with button", () => {
  const routes = harness();
  const req = fakeReq({ method: "GET", url: "/auth" });
  const res = fakeRes();
  routes.get("/auth").handler(req, res);
  assert.equal(res.statusCode, 200);
  assert.match(String(res.body), /<button/);
  assert.match(String(res.body), /Reconnect/);
});

test("POST /auth with matching entry-url redirects 302 to that URL", () => {
  const routes = harness({
    entry: (base) => ({ label: "dsh web", url: `${base}?token=abc`, open: true }),
  });
  const req = fakeReq({
    method: "POST",
    url: "/auth",
    host: "127.0.0.1:3080",
    remoteAddress: "127.0.0.1",
    site: "same-origin",
  });
  const res = fakeRes();
  routes.get("/auth").handler(req, res);
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, `${BASE}/?token=abc`);
});

test("POST /auth from a non-loopback peer is 403", () => {
  const routes = harness({
    entry: (base) => ({ label: "dsh web", url: `${base}?token=abc`, open: true }),
  });
  const req = fakeReq({
    method: "POST",
    url: "/auth",
    remoteAddress: "192.168.1.20",
    site: "same-origin",
  });
  const res = fakeRes();
  routes.get("/auth").handler(req, res);
  assert.equal(res.statusCode, 403);
});

test("POST /auth with a non-loopback Host header is 403", () => {
  const routes = harness({
    entry: (base) => ({ label: "dsh web", url: `${base}?token=abc`, open: true }),
  });
  const req = fakeReq({
    method: "POST",
    url: "/auth",
    host: "192.168.1.20:3080",
    remoteAddress: "127.0.0.1",
    site: "same-origin",
  });
  const res = fakeRes();
  routes.get("/auth").handler(req, res);
  assert.equal(res.statusCode, 403);
});

test("POST /auth with no entry-url contribution is 503 (not 500, not 302)", () => {
  const routes = harness({ entry: undefined });
  const req = fakeReq({ method: "POST", url: "/auth", site: "same-origin" });
  const res = fakeRes();
  routes.get("/auth").handler(req, res);
  assert.equal(res.statusCode, 503);
});

test("POST /auth rejects an entry whose origin differs from the request host (503)", () => {
  const routes = harness({
    entry: () => ({ label: "dsh web", url: "http://evil.example/?token=x", open: true }),
  });
  const req = fakeReq({ method: "POST", url: "/auth", site: "same-origin" });
  const res = fakeRes();
  routes.get("/auth").handler(req, res);
  assert.equal(res.statusCode, 503);
});

test("POST /auth still 302s when entry-url emit throws after the entry was pushed", () => {
  const routes = harness({
    entry: (base) => ({ label: "dsh web", url: `${base}?token=abc`, open: true }),
    throwAfterPush: true,
  });
  const req = fakeReq({ method: "POST", url: "/auth", site: "same-origin" });
  const res = fakeRes();
  routes.get("/auth").handler(req, res);
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, `${BASE}/?token=abc`);
  // the target was recovered, so the dispatch failure must stay silent
  assert.equal(routes.warnings.length, 0);
});

test("POST /auth with cross-site Sec-Fetch-Site is 403", () => {
  const routes = harness({
    entry: (base) => ({ label: "dsh web", url: `${base}?token=abc`, open: true }),
  });
  const req = fakeReq({
    method: "POST",
    url: "/auth",
    site: "cross-site",
  });
  const res = fakeRes();
  routes.get("/auth").handler(req, res);
  assert.equal(res.statusCode, 403);
});
