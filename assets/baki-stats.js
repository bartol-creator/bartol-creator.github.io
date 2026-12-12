// Baki Games statistics: anonymous page views and play-time milestones, sent to GoatCounter.
// No cookies, no ids, nothing stored about the visitor. Empty CODE = switched off (nothing is sent).
// Paths seen in the dashboard: "/" and "/games/<slug>/" are page views; events are named "play/<slug>/<n>min"
// (a session reached n minutes of visible play) and "open/<slug>" (tapped Play on the home page).
(function () {
  var CODE = "";   // the GoatCounter site code, e.g. "bakigames" for bakigames.goatcounter.com
  var local = /^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname);
  function send(path, title, event) {
    if (!CODE || local || navigator.webdriver) return;
    var q = "p=" + encodeURIComponent(path) + "&t=" + encodeURIComponent(title || "") + (event ? "&e=true" : "") +
      "&r=" + encodeURIComponent(event ? "" : document.referrer) + "&s=" + screen.width + "&rnd=" + Math.random().toString(36).slice(2);
    var url = "https://" + CODE + ".goatcounter.com/count?" + q;
    try { if (navigator.sendBeacon && navigator.sendBeacon(url)) return; } catch (e) {}
    new Image().src = url;
  }
  window.BakiStats = {
    view: function () { send(location.pathname.replace(/index\.html$/, ""), document.title, false); },
    event: function (name, title) { send(name, title || name, true); },
    // counts visible play time and reports 1, 5, 15, 30, 60 and 120 minute marks once each
    playClock: function (slug) {
      var marks = [1, 5, 15, 30, 60, 120], next = 0, ms = 0, last = Date.now();
      setInterval(function () {
        var now = Date.now();
        if (!document.hidden) ms += Math.min(now - last, 5000);
        last = now;
        while (next < marks.length && ms >= marks[next] * 60000) { send("play/" + slug + "/" + marks[next] + "min", slug + " played " + marks[next] + " min", true); next++; }
      }, 2000);
    }
  };
})();
