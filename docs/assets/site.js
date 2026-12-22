/* MythicalPluginMk3 docs client script: search palette, theme toggle, tabs, copy,
 * syntax highlighting, 3-column scroll-spy TOC, API entry/kind filter, live npm stats. */
(function () {
  "use strict";

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* ---------- Active nav ---------- */
  var page = document.body.getAttribute("data-page") || "";
  $$(".mainnav a[data-nav]").forEach(function (a) {
    if (a.getAttribute("data-nav") === page) a.setAttribute("aria-current", "page");
  });

  /* ---------- Mobile menu drawer ---------- */
  var menuBtn = $("#menu-btn");
  var mainNav = $("#mainnav");
  if (menuBtn && mainNav) {
    menuBtn.addEventListener("click", function () {
      var open = mainNav.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", String(open));
    });
  }

  /* ---------- Theme toggle ---------- */
  var themeBtn = $("#theme-btn");
  function syncThemeBtn() {
    if (!themeBtn || !window.MPM3Theme) return;
    var isDark = window.MPM3Theme.get() === "dark";
    themeBtn.setAttribute("aria-pressed", String(isDark));
    themeBtn.setAttribute("aria-label", isDark ? "Switch to light theme" : "Switch to dark theme");
  }
  if (themeBtn && window.MPM3Theme) {
    syncThemeBtn();
    themeBtn.addEventListener("click", function () {
      window.MPM3Theme.toggle();
      syncThemeBtn();
    });
  }

  /* ---------- Dialog light-dismiss fallback (Safari / older browsers) ---------- */
  if (typeof window.HTMLDialogElement !== "undefined" && !("closedBy" in window.HTMLDialogElement.prototype)) {
    var outside = function (e, dialog) {
      var r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    $$('dialog[closedby="any"]').forEach(function (dialog) {
      var pressedOutside = false;
      dialog.addEventListener("pointerdown", function (e) { pressedOutside = outside(e, dialog); });
      dialog.addEventListener("pointerup", function (e) { if (pressedOutside && outside(e, dialog)) dialog.close(); });
    });
  }

  /* ---------- Search command palette ---------- */
  var palette = $("#palette");
  var paletteInput = $("#palette-q");
  var paletteResults = $("#palette-results");
  var paletteStatus = $("#palette-status");
  var paletteClose = $("#palette-close");
  var searchLoaded = false;
  var activeIdx = -1;

  function loadSearchIndex(cb) {
    if (window.MPM3_SEARCH) return cb(window.MPM3_SEARCH);
    if (searchLoaded) return;
    searchLoaded = true;
    var s = document.createElement("script");
    s.src = "assets/search-index.js";
    s.onload = function () { cb(window.MPM3_SEARCH || []); };
    s.onerror = function () { cb([]); };
    document.head.appendChild(s);
  }

  function renderResults(query) {
    if (!paletteResults) return;
    loadSearchIndex(function (items) {
      var q = String(query || "").trim().toLowerCase();
      var matches = !q
        ? items.slice(0, 10)
        : items.filter(function (it) {
            return (it[0] + " " + it[1] + " " + (it[3] || "")).toLowerCase().indexOf(q) !== -1;
          }).slice(0, 18);
      paletteResults.textContent = "";
      activeIdx = matches.length ? 0 : -1;
      if (!matches.length) {
        var li = document.createElement("li");
        li.className = "palette-empty";
        li.textContent = "No matching pages, guides, or API symbols.";
        paletteResults.appendChild(li);
      } else {
        matches.forEach(function (it, idx) {
          var li = document.createElement("li");
          var a = document.createElement("a");
          a.href = it[2];
          a.setAttribute("role", "option");
          a.setAttribute("aria-selected", String(idx === 0));
          var t = document.createElement("span");
          t.className = "r-title";
          t.textContent = it[0];
          var w = document.createElement("span");
          w.className = "r-where";
          w.textContent = it[1];
          a.appendChild(t);
          a.appendChild(w);
          if (it[3]) {
            var p = document.createElement("p");
            p.className = "r-text";
            p.textContent = it[3];
            a.appendChild(p);
          }
          a.addEventListener("click", function () { if (palette && palette.open) palette.close(); });
          li.appendChild(a);
          paletteResults.appendChild(li);
        });
      }
      if (paletteStatus) paletteStatus.textContent = matches.length + " results";
    });
  }

  function openPalette() {
    if (!palette || palette.open) return;
    palette.showModal();
    if (paletteInput) {
      paletteInput.value = "";
      paletteInput.focus();
    }
    renderResults("");
  }

  $$("[data-open-search]").forEach(function (btn) { btn.addEventListener("click", openPalette); });
  if (paletteClose && palette) paletteClose.addEventListener("click", function () { palette.close(); });
  if (paletteInput) {
    paletteInput.addEventListener("input", function () { renderResults(paletteInput.value); });
    paletteInput.addEventListener("keydown", function (e) {
      var links = $$("a", paletteResults);
      if (!links.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        activeIdx = (activeIdx + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length;
        links.forEach(function (a, i) { a.setAttribute("aria-selected", String(i === activeIdx)); });
        links[activeIdx].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter" && activeIdx >= 0 && links[activeIdx]) {
        e.preventDefault();
        links[activeIdx].click();
      }
    });
  }
  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openPalette();
    } else if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var tag = (document.activeElement && document.activeElement.tagName) || "";
      if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        e.preventDefault();
        openPalette();
      }
    }
  });

  /* ---------- Tab groups ---------- */
  $$(".tabs").forEach(function (group) {
    var tabs = $$('[role="tab"]', group);
    tabs.forEach(function (tab) {
      tab.addEventListener("click", function () {
        var key = tab.getAttribute("data-key");
        var syncName = tab.closest(".tablist") && tab.closest(".tablist").getAttribute("data-tab-group");
        var scopes = syncName ? $$('.tablist[data-tab-group="' + syncName + '"]') : [tab.closest(".tablist")];
        scopes.forEach(function (tl) {
          if (!tl) return;
          var container = tl.closest(".tabs");
          $$('[role="tab"]', tl).forEach(function (t) {
            var active = t.getAttribute("data-key") === key;
            t.setAttribute("aria-selected", String(active));
            t.tabIndex = active ? 0 : -1;
            var panel = container && $("#" + t.getAttribute("aria-controls"), container);
            if (panel) panel.hidden = !active;
          });
        });
      });
    });
  });

  /* ---------- Copy buttons ---------- */
  function copyText(text, btn) {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(function () {
      var prev = btn.textContent;
      btn.textContent = "Copied";
      window.setTimeout(function () { btn.textContent = prev; }, 1400);
    });
  }
  $$("[data-copy-from]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var root = $(btn.getAttribute("data-copy-from"));
      var visible = root && $('[role="tabpanel"]:not([hidden]) code', root);
      if (visible) copyText(visible.textContent.trim(), btn);
    });
  });
  $$("pre:not([data-nocopy])").forEach(function (pre) {
    var code = $("code", pre);
    if (!code) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy-btn";
    btn.textContent = "Copy";
    btn.addEventListener("click", function () { copyText(code.textContent, btn); });
    pre.appendChild(btn);
  });

  /* ---------- Lightweight syntax highlighter ---------- */
  var KW = /\b(import|export|from|const|let|var|async|await|function|return|if|else|for|of|in|new|try|catch|throw|class|extends|implements|interface|type|readonly|true|false|null|undefined|void|typeof|as)\b/g;
  function escHtml(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  $$("pre code.language-ts, pre code.language-js, pre code.language-mjs, pre code.language-cjs").forEach(function (el) {
    var raw = el.textContent;
    var tokens = [];
    var hold = function (cls, text) {
      var id = "@@MPM3TOK_" + tokens.length + "@@";
      tokens.push('<span class="' + cls + '">' + escHtml(text) + "</span>");
      return id;
    };
    var out = raw
      .replace(/\/\/[^\n]*/g, function (m) { return hold("tok-com", m); })
      .replace(/\/\*[\s\S]*?\*\//g, function (m) { return hold("tok-com", m); })
      .replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, function (m) { return hold("tok-str", m); });
    out = escHtml(out)
      .replace(KW, '<span class="tok-kw">$1</span>')
      .replace(/\b(\d+(?:_\d+)*(?:\.\d+)?n?)\b/g, '<span class="tok-num">$1</span>')
      .replace(/@@MPM3TOK_(\d+)@@/g, function (_, i) { return tokens[Number(i)]; });
    el.innerHTML = out;
  });

  /* ---------- API page filter (entry point + kind + keyword) ---------- */
  var apiInput = $("#api-q");
  var apiCount = $("#api-count");
  if (apiInput && apiCount) {
    var activeEntry = "all";
    var activeKind = "all";
    var apiItems = $$(".api-item");
    var apiGroups = $$(".api-group");

    function applyApiFilter() {
      var q = apiInput.value.trim().toLowerCase();
      var shown = 0;
      apiItems.forEach(function (el) {
        var okEntry = activeEntry === "all" || el.getAttribute("data-entry") === activeEntry;
        var okKind = activeKind === "all" || el.getAttribute("data-kind") === activeKind;
        var okQ = !q || (el.getAttribute("data-search") || "").toLowerCase().indexOf(q) !== -1;
        var vis = okEntry && okKind && okQ;
        el.hidden = !vis;
        if (vis) shown++;
      });
      apiGroups.forEach(function (g) {
        g.hidden = $$(".api-item:not([hidden])", g).length === 0;
      });
      apiCount.textContent = shown + " of " + apiItems.length + " exports";
    }

    $$("[data-entry-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeEntry = btn.getAttribute("data-entry-filter") || "all";
        $$("[data-entry-filter]").forEach(function (b) { b.setAttribute("aria-pressed", String(b === btn)); });
        applyApiFilter();
      });
    });
    $$("[data-kind-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeKind = btn.getAttribute("data-kind-filter") || "all";
        $$("[data-kind-filter]").forEach(function (b) { b.setAttribute("aria-pressed", String(b === btn)); });
        applyApiFilter();
      });
    });
    apiInput.addEventListener("input", applyApiFilter);
    var urlQ = new URLSearchParams(location.search).get("q");
    if (urlQ) {
      apiInput.value = urlQ;
      applyApiFilter();
    }
  }

  /* ---------- 3-column Docs TOC & Scroll-Spy ---------- */
  var tocList = $("#docs-toc-list");
  if (tocList) {
    var headings = $$("main .doc-section > h2, main .guide-head > h3").filter(function (h) {
      return h.id || (h.closest("[id]") && h.closest("[id]").id);
    });
    headings.forEach(function (h) {
      var id = h.id || h.closest("[id]").id;
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.href = "#" + id;
      a.textContent = h.textContent.trim();
      li.appendChild(a);
      tocList.appendChild(li);
    });
    if ("IntersectionObserver" in window && headings.length) {
      var linkMap = new Map();
      $$(".docs-sidebar a, .docs-toc a").forEach(function (a) {
        var href = a.getAttribute("href") || "";
        if (href.charAt(0) === "#") {
          var list = linkMap.get(href.slice(1)) || [];
          list.push(a);
          linkMap.set(href.slice(1), list);
        }
      });
      var io = new window.IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var id = entry.target.id || (entry.target.closest("[id]") && entry.target.closest("[id]").id);
          if (!id || !linkMap.has(id)) return;
          $$(".docs-sidebar a.active, .docs-toc a.active").forEach(function (a) { a.classList.remove("active"); });
          linkMap.get(id).forEach(function (a) { a.classList.add("active"); });
        });
      }, { rootMargin: "-15% 0px -75% 0px" });
      headings.forEach(function (h) { io.observe(h); });
    }
  }

  /* ---------- Live npm stats (non-blocking) ---------- */
  var verEls = $$('[data-npm="version"]');
  var dlEls = $$('[data-npm="downloads"]');
  if (verEls.length || dlEls.length) {
    fetch("https://registry.npmjs.org/mythicalpluginmk3/latest")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d && d.version) verEls.forEach(function (e) { e.textContent = "v" + d.version; }); })
      .catch(function () {});
    fetch("https://api.npmjs.org/downloads/point/last-week/mythicalpluginmk3")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d && typeof d.downloads === "number") dlEls.forEach(function (e) { e.textContent = d.downloads.toLocaleString() + "/wk"; }); })
      .catch(function () {});
  }
})();
