/*
 * Runs the browser IIFE in client.js inside a fake module-loader sandbox
 * (node:vm, no DOM library) and asserts the 0.3.0-rc.2 alignment: locale
 * dictionaries registered under one namespace, slot registration declaring
 * that namespace, inject of both slots and locale, and props.t-driven text.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "..", "client.js"), "utf8");

// renewedAt: epoch ms handed back by the fake localStorage so daysLeft() can
// be driven (0 means "no renewal recorded yet").
function loadClient({ renewedAt = 0 } = {}) {
  let factory = null;
  let id = null;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(spec) {
          id = spec.id;
          factory = spec.factory;
        },
      },
    },
    navigator: {},
    localStorage: {
      getItem: (key) => (renewedAt && key === "dsh-auth-refresh:renewed-at" ? String(renewedAt) : null),
      setItem: () => {},
      removeItem: () => {},
    },
    setInterval: () => 0,
    clearInterval: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    fetch: () => Promise.reject(new Error("not used")),
    Date,
    isFinite,
    parseInt,
    String,
    Math,
    Promise,
    Error,
    Object,
    Array,
    JSON,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "client.js" });
  assert.equal(typeof factory, "function", "client.js must call ModuleLoader.load with a factory");
  return { id, factory };
}

function makeReact() {
  return {
    createElement(type, props, ...children) {
      if (children.length === 0) return { type, props };
      return {
        type,
        // Real React puts children into props.children; keep a top-level
        // field too so tests can read either shape.
        props: { ...(props || {}), children: children.length === 1 ? children[0] : children },
        children,
      };
    },
    useState(init) {
      return [typeof init === "function" ? init() : init, () => {}];
    },
    // Not invoked: the interval effect would need a real timer loop.
    useEffect: () => {},
  };
}

// The fake createElement stores children as a top-level field (real React
// would put them in props.children); read whichever exists.
function kids(el) {
  const c = el.children ?? (el.props && el.props.children);
  return Array.isArray(c) ? c : c == null ? [] : [c];
}

function runPlugin({ renewedAt = 0 } = {}) {
  const { id, factory } = loadClient({ renewedAt });
  const react = makeReact();
  const plugin = factory((name) => {
    if (name === "react") return react;
    throw new Error("unexpected require: " + name);
  });

  const recorded = {};
  let ns = null;
  let dicts = null;
  let slotOptions = null;
  let slotComponent = null;
  let slotName = null;

  // t() as the locale service would behave for the active language: here zh.
  const t = (key, params) => {
    const template = dicts?.zh?.[key] ?? dicts?.en?.[key];
    if (template == null) throw new Error("no translation for " + key);
    return String(template).replace(/\{(\w+)\}/g, (m, k) =>
      params && k in params ? String(params[k]) : m,
    );
  };

  const ctx = {
    effect(fn, label) {
      recorded["effect:" + label] = (recorded["effect:" + label] || 0) + 1;
      return fn();
    },
    locale: {
      register(calledNs, calledDicts) {
        ns = calledNs;
        dicts = calledDicts;
        return () => {};
      },
      bind(calledNs) {
        assert.equal(calledNs, ns, "locale.bind must use the registered namespace");
        return t;
      },
    },
    slots: {
      inject(calledSlot, fn) {
        slotName = calledSlot;
        return fn();
      },
      register(options, component) {
        slotOptions = options;
        slotComponent = component;
        return { dispose() {} };
      },
    },
  };

  plugin.apply(ctx);
  return { id, plugin, recorded, ns, dicts, slotOptions, slotComponent, slotName, t };
}

test("plugin factory injects both slots and locale", () => {
  const { plugin } = runPlugin();
  assert.ok(Array.isArray(plugin.inject));
  assert.ok(plugin.inject.includes("slots"), "inject must include slots");
  assert.ok(plugin.inject.includes("locale"), "inject must include locale");
});

test("apply registers zh/en dictionaries with identical key sets", () => {
  const { ns, dicts } = runPlugin();
  assert.equal(typeof ns, "string");
  assert.ok(ns.length > 0, "namespace must be non-empty");
  assert.ok(dicts.zh && dicts.en, "both zh and en dictionaries must be registered");
  const zhKeys = Object.keys(dicts.zh).sort();
  const enKeys = Object.keys(dicts.en).sort();
  assert.deepEqual(enKeys, zhKeys, "zh and en dictionaries must have the same keys");
  for (const key of ["renewing", "renewed", "failed", "renewIn", "title", "label"]) {
    assert.ok(zhKeys.includes(key), "dictionary must contain " + key);
  }
});

test("slot registration declares the locale namespace and dynamic label", () => {
  const { ns, slotOptions, slotComponent } = runPlugin();
  assert.ok(slotOptions, "ctx.slots.register must be called");
  assert.equal(slotOptions.locale, ns, "slot options must declare locale: NS");
  assert.equal(typeof slotOptions.label, "function", "label may be a function returning translated text");
  assert.equal(typeof slotComponent, "function");
});

test("badge renders text and title through props.t", () => {
  // ~28 days ago -> daysLeft() = 2 <= 3, so the badge is visible with no phase.
  const DAY = 86400000;
  const { slotComponent, t } = runPlugin({ renewedAt: Date.now() - 28 * DAY });

  const elem = slotComponent({ wide: true, t });
  assert.equal(typeof elem.type, "function", "slot component must wrap the Badge");
  const out = elem.type(elem.props);
  assert.ok(out, "Badge must render an element tree");
  const button = out.children.find((c) => c && c.type === "button");
  assert.ok(button, "badge must render a button");
  assert.equal(button.props.title, t("title"), "button title must come from props.t");
  const label = kids(button).find(
    (c) => c && c.type === "span" && c.props && typeof c.props.children === "string",
  );
  assert.ok(label, "wide badge must show a text label");
  assert.match(label.props.children, /\d/);
  assert.ok(t("renewIn", { days: 2 }).includes("2"), "renewIn interpolates {days}");
});
