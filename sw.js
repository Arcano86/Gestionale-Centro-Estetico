// Mette in memoria i file dell'app, così si apre anche senza rete. I dati di Turso NON passano di qui.
// Si memorizzano SOLO risposte riuscite: una pagina di errore (404, 5xx) non deve mai finire al posto di un file.
const VERSIONE = "agenda-v11";
const FILE = ["./", "index.html", "style.css", "core.js", "voce.js", "app.js", "ripara.js", "manifest.json", "icon-192.png", "icon-512.png"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSIONE).then((c) => Promise.all(FILE.map((f) =>
    fetch(f, { cache: "reload" }).then((r) => { if (!r.ok) throw new Error(f); return c.put(f, r); })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== VERSIONE).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSIONE);
    try {
      const r = await fetch(e.request, { cache: "no-cache" });        // prima la rete (versione nuova)
      if (r.ok) { cache.put(e.request, r.clone()); return r; }
    } catch (err) { /* offline */ }
    const c = await cache.match(e.request, { ignoreSearch: true });
    if (c) return c;
    if (e.request.mode === "navigate") { const i = await cache.match("index.html"); if (i) return i; }
    return Response.error();
  })());
});
