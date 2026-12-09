// Mette in memoria i file dell'app, così si apre anche senza rete. I dati di Turso NON passano di qui.
const VERSIONE = "agenda-v2";
const FILE = ["./", "index.html", "style.css", "core.js", "voce.js", "app.js", "manifest.json", "icon-192.png", "icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSIONE).then((c) => c.addAll(FILE)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== VERSIONE).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {                       // prima la rete (versione nuova), poi la memoria
    const copia = r.clone(); caches.open(VERSIONE).then((c) => c.put(e.request, copia)); return r;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match("index.html"))));
});
