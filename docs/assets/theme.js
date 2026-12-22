/* Apply stored or system color scheme before first paint to prevent FOUC. */
(function () {
  "use strict";
  var KEY = "mpm3-color-scheme";
  var mq = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");

  function systemScheme() {
    return mq && mq.matches ? "dark" : "light";
  }

  function readStored() {
    try {
      var v = localStorage.getItem(KEY);
      return v === "light" || v === "dark" ? v : null;
    } catch (_) {
      return null;
    }
  }

  function apply(stored) {
    var effective = stored || systemScheme();
    var root = document.documentElement;
    root.setAttribute("data-theme", effective);
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute("content", stored || "light dark");
    var tc = document.querySelector('meta[name="theme-color"]');
    if (tc) tc.setAttribute("content", effective === "dark" ? "#0b0f14" : "#fafaf9");
  }

  apply(readStored());

  window.MPM3Theme = {
    get: function () { return readStored() || systemScheme(); },
    toggle: function () {
      var current = readStored() || systemScheme();
      var target = current === "dark" ? "light" : "dark";
      var nextStored = target === systemScheme() ? null : target;
      try {
        if (nextStored) localStorage.setItem(KEY, nextStored);
        else localStorage.removeItem(KEY);
      } catch (_) {
        // Storage may be blocked; still apply for this session.
      }
      document.documentElement.classList.add("theme-anim");
      apply(nextStored);
      window.setTimeout(function () { document.documentElement.classList.remove("theme-anim"); }, 260);
      return target;
    },
  };

  if (mq && mq.addEventListener) {
    mq.addEventListener("change", function () {
      if (!readStored()) apply(null);
    });
  }
  window.addEventListener("storage", function (e) {
    if (e.key === KEY) apply(readStored());
  });
})();
