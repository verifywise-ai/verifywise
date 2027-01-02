// Applies saved dark mode before first paint. External file so CSP script-src
// does not need 'unsafe-inline'.
(function () {
  try {
    if (window.localStorage.getItem("vw_dark_mode") === "true") {
      document.documentElement.classList.add("dark-mode");
    }
  } catch {
    // Storage can be unavailable in hardened/private browser contexts.
  }
})();
