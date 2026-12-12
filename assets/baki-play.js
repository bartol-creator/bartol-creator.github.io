// Shared helper for every Unity game page on Baki Games. Include it before the game's own script:
//   <script src="../../assets/baki-stats.js"></script><script src="../../assets/baki-play.js"></script>
// It wraps createUnityInstance as soon as the loader script has loaded, so the pages need no other change:
//  1. Build files have content hashes in their names, so they never change: they are kept in Unity's IndexedDB
//     cache as "immutable" and the second visit starts without downloading anything (Unity's default only
//     keeps the .data file and re-downloads the code every time).
//  2. The loading line gains the size: "Loading… 40% · 12.3 of 31.0 MB", or "from this device" when cached.
//  3. Statistics: a page view and play-time milestones (see baki-stats.js).
(function () {
  var slug = (location.pathname.match(/\/games\/([^/]+)/) || [])[1] || "game";
  var hashed = /\/Build\/[0-9a-f]{32}\.[^/]*$/;

  function immutable(url) { return hashed.test(new URL(url, location.href).pathname) ? "immutable" : "no-store"; }

  function wrap(original) {
    return function (canvas, config, onProgress) {
      config = config || {};
      if (!config.cacheControl) config.cacheControl = immutable;
      var urls = [config.dataUrl, config.codeUrl, config.frameworkUrl].filter(Boolean);
      var total = 0, cached = null, started = Date.now(), status = document.getElementById("status");
      // the sizes from the server; a game already in this device's cache shows no MB at all
      Promise.all(urls.map(function (u) {
        return fetch(u, { method: "HEAD", cache: "no-store" }).then(function (r) { return +r.headers.get("content-length") || 0; }).catch(function () { return 0; });
      })).then(function (s) { total = s.reduce(function (a, b) { return a + b; }, 0); });
      function mb(b) { return (b / 1048576).toFixed(b < 10485760 ? 1 : 0); }
      var wrapped = function (p) {
        if (onProgress) onProgress(p);
        // within a second at 30% or more: the files came out of the cache
        if (cached === null && p > 0.3) cached = Date.now() - started < 1200;
        if (!status || p >= 0.9 || !/%\s*$/.test(status.textContent)) return;
        if (cached) status.textContent += " · from this device";
        else if (total > 0) status.textContent += " · " + mb(Math.min(total, p / 0.9 * total)) + " of " + mb(total) + " MB";
      };
      return original(canvas, config, wrapped).then(function (instance) {
        if (window.BakiStats) BakiStats.playClock(slug);
        return instance;
      });
    };
  }

  // The loader declares createUnityInstance as a global function, which replaces any property set up in advance.
  // So: catch the loader script's load event on the way down (capture runs before the page's own onload).
  document.addEventListener("load", function (e) {
    var t = e.target;
    if (!t || t.tagName !== "SCRIPT" || !/loader\.js/.test(t.src || "")) return;
    if (typeof window.createUnityInstance === "function" && !window.createUnityInstance.__baki) {
      window.createUnityInstance = wrap(window.createUnityInstance);
      window.createUnityInstance.__baki = true;
    }
  }, true);
  if (window.BakiStats) BakiStats.view();
})();
