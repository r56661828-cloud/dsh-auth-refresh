/*
 * Client half: the session badge lives in the real sidebar-footer action slot,
 * so dsh owns its placement, spacing, rail collapse and theme. No fixed
 * positioning, nothing painted over the sidebar's own controls.
 *
 * The badge only exists on an authenticated page — the 401 path stays the
 * Service Worker's job. Days are estimated from the last renewal recorded in
 * localStorage, not read from the HttpOnly cookie.
 */

(function () {
  var SLOT = "sidebar.footer.action";
  var NS = "dsh-auth-refresh";
  var RENEW = "/auth";
  var MAX_DAYS = 30;
  var KEY = "dsh-auth-refresh:renewed-at";
  var DAY = 864e5;

  var CSS = [
    ".dar-badge{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;",
    "border-radius:6px;border:1px solid var(--dsw-alias-border-l1);background:transparent;",
    "color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap;}",
    ".dar-badge:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}",
    ".dar-dot{width:6px;height:6px;border-radius:50%;flex:none;",
    "background:var(--dsw-alias-state-success-primary,#2f9e44);}",
    ".dar-warn{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#e8a33d) 55%,transparent);",
    "color:var(--dsw-alias-state-warn-primary,#b07500);}",
    ".dar-warn .dar-dot{background:var(--dsw-alias-state-warn-primary,#e8a33d);}",
    ".dar-compact{width:28px;min-width:28px;padding:0;justify-content:center;}",
  ].join("");

  var React = null;
  function provideReact(r) {
    React = r;
  }
  function getReact() {
    if (!React) throw new Error("react bridge not provided");
    return React;
  }

  function readAt() {
    try {
      var t = parseInt(localStorage.getItem(KEY) || "0", 10);
      return isFinite(t) && t > 0 ? t : 0;
    } catch (e) {
      return 0;
    }
  }

  function daysLeft() {
    var t = readAt();
    if (!t) return null;
    var left = MAX_DAYS - Math.floor((Date.now() - t) / DAY);
    return Math.max(0, Math.min(MAX_DAYS, left));
  }

  function provideLocale(ctx) {
    var zh = {
      label: "dsh 会话",
      renewing: "续期中…",
      renewed: "已续期",
      failed: "续期失败",
      renewIn: "续期 {days} 天",
      title: "dsh 会话可续期；点击立即续期（约 30 天）",
    };
    var en = {
      label: "dsh session",
      renewing: "Renewing…",
      renewed: "Renewed",
      failed: "Failed",
      renewIn: "Renew in {days}d",
      title: "Renew the dsh session; click to renew now (30 days)",
    };
    ctx.effect(function () {
      return ctx.locale.register(NS, { zh: zh, en: en });
    }, "label");
  }

  function Badge(props) {
    var R = getReact();
    var h = R.createElement;
    var wide = !props || props.wide !== false;
    var t = props.t;

    var leftState = R.useState(function () {
      // No baseline yet: treat this load as a fresh renewal so the badge stays
      // quiet for the full lifetime instead of appearing immediately.
      if (!readAt()) {
        try {
          localStorage.setItem(KEY, String(Date.now()));
        } catch (e) {}
      }
      return daysLeft();
    });
    var left = leftState[0];
    var setLeft = leftState[1];
    var phaseState = R.useState("idle");
    var phase = phaseState[0];
    var setPhase = phaseState[1];

    R.useEffect(function () {
      var id = setInterval(function () {
        setLeft(daysLeft());
      }, 3600000);
      return function () {
        clearInterval(id);
      };
    }, []);

    function renew() {
      if (phase === "busy") return;
      setPhase("busy");
      fetch(RENEW, {
        method: "POST",
        credentials: "same-origin",
        redirect: "follow",
        cache: "no-store",
      })
        .then(function (r) {
          if (!r.ok) throw new Error("renew failed");
          try {
            localStorage.setItem(KEY, String(Date.now()));
          } catch (e) {}
          setLeft(daysLeft());
          setPhase("done");
          setTimeout(function () {
            setPhase("idle");
          }, 1800);
        })
        .catch(function () {
          setPhase("fail");
          setTimeout(function () {
            setPhase("idle");
          }, 1800);
        });
    }

    // Quiet by default: render nothing unless the session is in its last three
    // days (or a renewal result is being reported). A shared footer row stays
    // untouched the rest of the time.
    var visible = phase !== "idle" || (left !== null && left <= 3);
    if (!visible) return null;

    var warn = left !== null && left <= 3;
    var text;
    if (phase === "busy") text = t("renewing");
    else if (phase === "done") text = t("renewed");
    else if (phase === "fail") text = t("failed");
    else text = t("renewIn", { days: String(left) });

    var cls = "dar-badge" + (warn ? " dar-warn" : "") + (wide ? "" : " dar-compact");
    var title = t("title");

    return h(
      "div",
      { className: "dar-root" },
      h("style", null, CSS),
      h(
        "button",
        {
          type: "button",
          className: cls,
          onClick: renew,
          title: title,
          "aria-label": title,
        },
        h("span", { className: "dar-dot" }),
        wide ? h("span", null, text) : null,
      ),
    );
  }

  window.__ModuleLoader__.load({
    id: "@you-renjun/dsh-auth-refresh",
    factory: function (require) {
      var R = require("react");
      provideReact(R);
      return {
        inject: ["slots", "locale"],
        apply: function (ctx) {
          provideLocale(ctx);
          var t = ctx.locale.bind(NS);
          ctx.slots.inject(SLOT, function () {
            return ctx.slots.register(
              {
                name: SLOT,
                id: "dsh-auth-refresh",
                order: 90,
                locale: NS,
                label: function () {
                  return t("label");
                },
              },
              function (props) {
                return getReact().createElement(Badge, props || {});
              },
            );
          });
        },
      };
    },
  });
})();
