// Prima Vista offline: the app shell is cached on install, piano samples and fonts as they are first used.
// Pages always try the network first so a new release arrives; everything else comes from the cache.
const VERSION = "pv-v16";
const SHELL = ["./", "index.html", "app.css?v=16", "stage.css?v=16", "manifest.webmanifest", "fonts/bravura-sub.woff2?v=16", "fonts/cormorant-italic.woff2",
  "fonts/cormorant.woff2", "fonts/inter.woff2", "../../assets/icons/prima-vista.png", "../../assets/baki-account.js?v=1",
  "js/accomp.js?v=16", "js/audio.js?v=16", "js/combo.js?v=16", "js/cosmetics.js?v=16", "js/curriculum.js?v=16", "js/drills.js?v=16", "js/exam.js?v=16", "js/fingering.js?v=16", "js/tour.js?v=16", "js/guide.js?v=16", "js/ear/ear.js?v=16", "js/ear/mel.js?v=16", "js/ear/tap.js?v=16", "js/ear/worker.js?v=16", "js/engrave.js?v=16", "js/fx.js?v=16", "js/generator.js?v=16", "js/hall.js?v=16", "js/input.js?v=16", "js/kb.js?v=16", "js/library.js?v=16", "js/mxl.js?v=16", "library/index.json?v=16", "js/materials.js?v=16", "js/main.js?v=16", "js/mic.js?v=16", "js/midi.js?v=16", "js/modes/flow.js?v=16", "js/modes/intervals.js?v=16", "js/modes/keysig.js?v=16", "js/modes/practice.js?v=16", "js/modes/rhythm.js?v=16", "js/modes/rush.js?v=16", "js/play.js?v=16", "js/sfx.js?v=16", "js/store.js?v=16", "js/theory.js?v=16",];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("pv-") && k !== VERSION && k !== "pv-samples" && k !== "pv-model").map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put("index.html", copy)); return r; })
      .catch(() => caches.match("index.html").then(r => r || caches.match("./"))));
    return;
  }
  // samples and the ear's model never change (a new model gets a new name): keep them in their own caches across releases
  const bucket = url.pathname.includes("/samples/") ? "pv-samples" : url.pathname.includes("/model/") ? "pv-model" : VERSION;
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(bucket).then(c => c.put(req, copy)); }
    return r;
  })));
});
