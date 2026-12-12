/* MythicalPluginMk3 docs site: theme, navigation, search, tabs, copy buttons,
   syntax colours, live npm badges and the API filter. No dependencies. */
(function () {
  "use strict";
  var root = document.documentElement;
  var body = document.body;
  var page = body.getAttribute("data-page") || "";
  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch { /* storage or copy blocked */ } },
  };

  // ---- links that moved off the home page in the v2 site
  if (page === "home" && location.hash) {
    var id = decodeURIComponent(location.hash.slice(1));
    if (!document.getElementById(id)) {
      var to = /^api($|-)/.test(id) ? "api.html" : /^(install|whats-new|scheduler|lifecycle|ergonomics|ratelimit|diagnostics|helpers|guides|guide-|plugins-|storage-|changelog|v\d|examples)/.test(id) ? "docs.html" : "";
      if (to) { location.replace(to + location.hash); return; }
    }
  }

  // ---- theme
  var themeBtn = $("#theme-btn");
  var metaTheme = $('meta[name="theme-color"]');
  function showTheme(t) {
    root.setAttribute("data-theme", t);
    if (themeBtn) {
      themeBtn.setAttribute("aria-label", t === "dark" ? "Switch to light theme" : "Switch to dark theme");
      themeBtn.setAttribute("aria-pressed", t === "dark" ? "true" : "false");
    }
    if (metaTheme) metaTheme.setAttribute("content", t === "dark" ? "#0c0f13" : "#fbfaf7");
  }
  showTheme(root.getAttribute("data-theme") === "dark" ? "dark" : "light");
  if (themeBtn) themeBtn.addEventListener("click", function () {
    var t = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.classList.add("theme-anim");
    showTheme(t);
    store.set("mpm3-theme", t);
    setTimeout(function () { root.classList.remove("theme-anim"); }, 350);
  });

  // ---- main navigation
  $$(".mainnav a").forEach(function (a) {
    if (a.getAttribute("data-nav") === page) a.setAttribute("aria-current", "page");
  });
  var menuBtn = $("#menu-btn");
  var nav = $("#mainnav");
  function setMenu(open) {
    if (!nav || !menuBtn) return;
    nav.classList.toggle("open", open);
    menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    menuBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }
  if (menuBtn) menuBtn.addEventListener("click", function () { setMenu(!nav.classList.contains("open")); });
  if (nav) nav.addEventListener("click", function (e) { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("click", function (e) {
    if (nav && nav.classList.contains("open") && !e.target.closest("#mainnav, #menu-btn")) setMenu(false);
  });

  // ---- syntax colours for ts/js/json/bash/yaml blocks
  var KW = /^(import|from|export|const|let|var|async|await|function|return|if|else|new|throw|class|interface|type|extends|for|of|in|true|false|null|undefined|readonly|typeof|void|this|require|module|declare)$/;
  function esc(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function paint(code) {
    var lang = (code.className.match(/language-(\w+)/) || [])[1] || "";
    if (!/^(ts|js|json|bash|sh|yaml|yml)$/.test(lang)) return;
    var src = code.textContent, out = "", m, last = 0;
    var shell = lang === "bash" || lang === "sh";
    var re = shell
      ? /((?:^|\s)#[^\n]*)|("[^"]*"|'[^']*')|(\b(?:npm|pnpm|yarn|bun|npx|git|node|cd|cp|tsx)\b)/g
      : lang === "yaml" || lang === "yml"
        ? /(#[^\n]*)|("[^"]*"|'[^']*')|\b(\d+)\b|^(\s*-?\s*[\w-]+)(?=:)/gm
        : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(\d[\d_]*(?:\.\d+)?)\b|\b([A-Za-z_$][\w$]*)(?=\s*\()|\b([A-Za-z_$][\w$]*)\b/g;
    while ((m = re.exec(src))) {
      if (m[0] === "") { re.lastIndex++; continue; }
      out += esc(src.slice(last, m.index)); last = re.lastIndex;
      var cls = m[1] ? "com" : m[2] ? "str" : m[3] ? (shell ? "fn" : "num") : m[4] ? (lang === "yaml" || lang === "yml" ? "fn" : KW.test(m[4]) ? "kw" : "fn") : m[5] && KW.test(m[5]) ? "kw" : "";
      out += cls ? '<span class="tok-' + cls + '">' + esc(m[0]) + "</span>" : esc(m[0]);
    }
    code.innerHTML = out + esc(src.slice(last));
  }
  $$("pre > code").forEach(paint);

  // ---- copying
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var area = document.createElement("textarea");
      area.value = text; area.setAttribute("readonly", ""); area.className = "sr-only";
      document.body.appendChild(area); area.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch { /* storage or copy blocked */ }
      document.body.removeChild(area);
      if (ok) resolve(); else reject(new Error("copy failed"));
    });
  }
  var live = document.createElement("p");
  live.className = "sr-only"; live.setAttribute("aria-live", "polite");
  body.appendChild(live);
  function copy(text, btn) {
    var label = btn.getAttribute("data-label") || btn.textContent;
    btn.setAttribute("data-label", label);
    copyText(text).then(function () {
      btn.textContent = "Copied"; btn.classList.add("done"); live.textContent = "Copied to the clipboard";
    }, function () {
      btn.textContent = "Press Ctrl+C"; live.textContent = "Copy failed; select the text and press Ctrl+C";
    });
    setTimeout(function () { btn.textContent = label; btn.classList.remove("done"); }, 1600);
  }
  // A copy button on every code block, API signatures included.
  var wraps = [];
  $$("pre").forEach(function (pre) {
    if (pre.hasAttribute("data-nocopy")) return;
    var wrap = pre.parentNode.classList && pre.parentNode.classList.contains("code-wrap") ? pre.parentNode : null;
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "code-wrap";
      pre.parentNode.insertBefore(wrap, pre);
      wrap.appendChild(pre);
    }
    var b = document.createElement("button");
    b.type = "button"; b.className = "btn copy-btn"; b.textContent = "Copy";
    b.setAttribute("aria-label", "Copy code");
    b.addEventListener("click", function () { copy(pre.textContent.replace(/\n$/, ""), b); b.setAttribute("aria-label", "Copy code"); });
    wrap.appendChild(b);
    wraps.push(wrap);
  });
  // A block whose lines scroll sideways gets a strip above the code for its
  // copy button, so the button never sits on top of a long line.
  function markOverflow() {
    wraps.forEach(function (w) {
      var pre = w.querySelector("pre");
      if (!pre) return;
      w.classList.remove("code-overflow");
      if (pre.scrollWidth > pre.clientWidth + 1) w.classList.add("code-overflow");
    });
  }
  markOverflow();
  var resizeTimer = null;
  window.addEventListener("resize", function () { window.clearTimeout(resizeTimer); resizeTimer = setTimeout(markOverflow, 120); });
  $$("[data-copy-from]").forEach(function (b) {
    b.addEventListener("click", function () {
      var panel = $(b.getAttribute("data-copy-from"));
      var code = panel && $("[role=tabpanel]:not([hidden]) code", panel);
      if (code) copy(code.textContent, b);
    });
  });

  // ---- tabs (WAI-ARIA tabs; groups with the same data-tab-group stay in sync)
  function selectTab(tab, focus, sync) {
    var list = tab.closest("[role=tablist]");
    $$("[role=tab]", list).forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      var p = document.getElementById(t.getAttribute("aria-controls"));
      if (p) p.hidden = !on;
    });
    if (focus) tab.focus();
    var group = list.getAttribute("data-tab-group");
    if (group && sync !== false) {
      var key = tab.getAttribute("data-key");
      store.set("mpm3-tab-" + group, key);
      $$('[role=tablist][data-tab-group="' + group + '"]').forEach(function (other) {
        if (other === list) return;
        var match = $('[role=tab][data-key="' + key + '"]', other);
        if (match) selectTab(match, false, false);
      });
    }
  }
  $$("[role=tablist]").forEach(function (list) {
    var tabs = $$("[role=tab]", list);
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { selectTab(t, false); });
      t.addEventListener("keydown", function (e) {
        var j = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
        if (j === null) return;
        e.preventDefault();
        selectTab(tabs[(j + tabs.length) % tabs.length], true);
      });
    });
    var saved = list.getAttribute("data-tab-group") && store.get("mpm3-tab-" + list.getAttribute("data-tab-group"));
    var start = (saved && $('[role=tab][data-key="' + saved + '"]', list)) || tabs[0];
    if (start) selectTab(start, false, false);
  });

  // ---- heading anchors
  $$(".doc-section > h2[id], .doc-section h3[id], .doc-section h4[id], .band-head h2[id], .faq h2[id]").forEach(function (h) {
    if (h.closest(".api-item") || $("a.anchor", h)) return;
    var a = document.createElement("a");
    a.className = "anchor"; a.href = "#" + h.id; a.textContent = "#";
    a.setAttribute("aria-label", "Link to this section: " + h.textContent.trim());
    h.appendChild(a);
  });

  // ---- open a collapsed <details> that a link points into
  function openTarget() {
    if (!location.hash) return;
    var el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    for (var d = el && el.closest("details"); d; d = d.parentElement && d.parentElement.closest("details")) d.open = true;
    if (el && el.tagName === "DETAILS") el.open = true;
  }
  window.addEventListener("hashchange", openTarget);
  openTarget();

  // ---- active entry in the table of contents
  var tocLinks = $$(".toc a[href^='#']");
  if (tocLinks.length) {
    var targets = tocLinks.map(function (a) { return document.getElementById(a.getAttribute("href").slice(1)); });
    var ticking = false;
    var mark = function () {
      ticking = false;
      var current = 0;
      for (var i = 0; i < targets.length; i++) if (targets[i] && targets[i].getBoundingClientRect().top < 120) current = i;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = targets.length - 1;
      tocLinks.forEach(function (a, i) {
        a.classList.toggle("active", i === current);
        if (i === current) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current");
      });
    };
    window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(mark); } }, { passive: true });
    mark();
  }

  // ---- live npm badges (registry and downloads API; the static values stay if they fail)
  var vEl = $$("[data-npm=version]"), dEl = $$("[data-npm=downloads]");
  if ((vEl.length || dEl.length) && window.fetch) {
    var get = function (url) {
      var ctl = window.AbortController ? new AbortController() : null;
      if (ctl) setTimeout(function () { ctl.abort(); }, 6000);
      return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
    };
    if (vEl.length) get("https://registry.npmjs.org/mythicalpluginmk3/latest").then(function (j) {
      if (j && /^\d+\.\d+\.\d+$/.test(j.version)) vEl.forEach(function (e) { e.textContent = "v" + j.version; });
    }).catch(function () {});
    if (dEl.length) get("https://api.npmjs.org/downloads/point/last-week/mythicalpluginmk3").then(function (j) {
      if (j && typeof j.downloads === "number") {
        var n = j.downloads, s = n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n);
        dEl.forEach(function (e) { e.textContent = s + "/week"; });
      }
    }).catch(function () {});
  }

  // ---- search palette: "/" or Ctrl/Cmd+K anywhere, Esc to close
  var dialog = $("#palette");
  var input = $("#palette-q");
  var results = $("#palette-results");
  var status = $("#palette-status");
  var index = null, shown = [], sel = -1, loading = false;
  function loadIndex(done) {
    if (index) return done();
    if (window.MPM3_SEARCH) { index = prepare(window.MPM3_SEARCH); return done(); }
    if (loading) return;
    loading = true;
    var s = document.createElement("script");
    s.src = "assets/search-index.js";
    s.onload = function () { index = prepare(window.MPM3_SEARCH || []); done(); };
    s.onerror = function () { index = []; done(); };
    document.head.appendChild(s);
  }
  function prepare(list) {
    return list.map(function (e) { return { t: e[0], where: e[1], url: e[2], lt: e[0].toLowerCase(), hay: (e[0] + " " + e[1] + " " + (e[3] || "")).toLowerCase() }; });
  }
  function search() {
    var v = input.value.trim().toLowerCase();
    results.innerHTML = "";
    if (!index) { results.innerHTML = '<li class="empty">Loading…</li>'; return; }
    var words = v ? v.split(/\s+/) : [];
    shown = !words.length ? index.filter(function (e) { return e.where === "Page"; }) : index.map(function (e) {
      var s = 0;
      for (var i = 0; i < words.length; i++) {
        var w = words[i];
        if (e.lt === w) s += 100; else if (e.lt.indexOf(w) === 0) s += 40; else if (e.lt.indexOf(w) >= 0) s += 20; else if (e.hay.indexOf(w) >= 0) s += 4; else return null;
      }
      return { e: e, s: s - e.t.length / 100 };
    }).filter(Boolean).sort(function (a, b) { return b.s - a.s; }).slice(0, 14).map(function (r) { return r.e; });
    sel = shown.length ? 0 : -1;
    if (!shown.length) results.innerHTML = '<li class="empty">No matches. Try a function name like <code>createFramework</code>.</li>';
    shown.forEach(function (e, i) {
      var li = document.createElement("li");
      li.setAttribute("role", "presentation");
      var a = document.createElement("a");
      a.href = e.url; a.id = "pr-" + i; a.setAttribute("role", "option");
      a.textContent = e.t;
      var sm = document.createElement("small"); sm.textContent = e.where; a.appendChild(sm);
      li.appendChild(a); results.appendChild(li);
    });
    highlight();
    status.textContent = v ? shown.length + (shown.length === 1 ? " result" : " results") : "";
  }
  function highlight() {
    $$("a", results).forEach(function (a, i) { a.setAttribute("aria-selected", i === sel ? "true" : "false"); });
    if (sel >= 0) { input.setAttribute("aria-activedescendant", "pr-" + sel); var el = document.getElementById("pr-" + sel); if (el) el.scrollIntoView({ block: "nearest" }); }
    else input.removeAttribute("aria-activedescendant");
  }
  function openSearch() {
    if (!dialog || dialog.open) return;
    setMenu(false);
    if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
    input.value = "";
    input.focus();
    loadIndex(search);
    search();
  }
  function closeSearch() { if (dialog && dialog.open) { if (dialog.close) dialog.close(); else dialog.removeAttribute("open"); } }
  function go(url) {
    closeSearch();
    var here = location.pathname.replace(/[^/]*$/, "");
    var a = document.createElement("a"); a.href = url;
    if (a.pathname === location.pathname || (a.pathname === here && /(^|\/)(index\.html)?$/.test(location.pathname))) {
      location.hash = a.hash; openTarget();
      var t = a.hash && document.getElementById(decodeURIComponent(a.hash.slice(1)));
      if (t) { t.setAttribute("tabindex", "-1"); t.focus({ preventScroll: true }); }
    } else location.href = url;
  }
  if (dialog) {
    $$("[data-open-search]").forEach(function (b) { b.addEventListener("click", openSearch); });
    input.addEventListener("input", search);
    input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" && shown.length) { e.preventDefault(); sel = (sel + 1) % shown.length; highlight(); }
      else if (e.key === "ArrowUp" && shown.length) { e.preventDefault(); sel = (sel - 1 + shown.length) % shown.length; highlight(); }
      else if (e.key === "Enter" && sel >= 0) { e.preventDefault(); go(shown[sel].url); }
    });
    results.addEventListener("click", function (e) { var a = e.target.closest("a"); if (a) { e.preventDefault(); go(a.getAttribute("href")); } });
    dialog.addEventListener("click", function (e) { if (e.target === dialog) closeSearch(); });
    $("#palette-close").addEventListener("click", closeSearch);
  }
  document.addEventListener("keydown", function (e) {
    var tag = (e.target.tagName || "").toLowerCase();
    var typing = tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable;
    if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (dialog && dialog.open) closeSearch(); else openSearch(); return; }
    if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openSearch(); return; }
    if (e.key === "Escape" && nav && nav.classList.contains("open")) { setMenu(false); menuBtn.focus(); }
  });

  // ---- API reference filter
  var apiQ = $("#api-q");
  if (apiQ) {
    var items = $$(".api-item");
    var groups = $$(".api-group");
    var count = $("#api-count");
    var kind = "all";
    var hay = items.map(function (it) { return (it.getAttribute("data-search") + " " + it.textContent).toLowerCase(); });
    var names = items.map(function (it) { return it.getAttribute("data-name").toLowerCase(); });
    var filter = function () {
      var words = apiQ.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      var n = 0;
      items.forEach(function (it, i) {
        var ok = (kind === "all" || it.getAttribute("data-kind") === kind) && words.every(function (w) { return names[i].indexOf(w) >= 0 || hay[i].indexOf(w) >= 0; });
        it.hidden = !ok; if (ok) n++;
      });
      groups.forEach(function (g) { g.hidden = !$(".api-item:not([hidden])", g); });
      count.textContent = n === items.length ? items.length + " exports" : n + " of " + items.length + " exports";
    };
    apiQ.addEventListener("input", filter);
    apiQ.addEventListener("keydown", function (e) { if (e.key === "Escape" && apiQ.value) { e.stopPropagation(); apiQ.value = ""; filter(); } });
    $$("[data-kind-filter]").forEach(function (b) {
      b.addEventListener("click", function () {
        kind = b.getAttribute("data-kind-filter");
        $$("[data-kind-filter]").forEach(function (o) { o.setAttribute("aria-pressed", o === b ? "true" : "false"); });
        filter();
      });
    });
    var params = new URLSearchParams(location.search);
    if (params.get("q")) apiQ.value = params.get("q");
    filter();
  }

  window.MPM3Site = { paint: function (code) { paint(code); markOverflow(); }, copy: copy, markOverflow: markOverflow };
})();
