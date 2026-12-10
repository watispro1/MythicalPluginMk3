// Runs in <head> before the page paints, so a saved dark theme doesn't flash.
// Light is the default; the toggle saves the choice under "mpm3-theme".
(function () {
  var t = null;
  try { t = localStorage.getItem("mpm3-theme"); } catch { /* storage or copy blocked */ }
  document.documentElement.setAttribute("data-theme", t === "dark" ? "dark" : "light");
})();
