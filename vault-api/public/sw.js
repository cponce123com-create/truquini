// Guarda la aplicación en el dispositivo para abrirla sin servidor.
// El servidor pone en CACHE la huella de los archivos publicados.
const CACHE = "truquini-__VERSION__";
const ARCHIVOS = ["/", "/estilos.css", "/d3.min.js", "/favicon.png", "/manifest.webmanifest",
  "/js/app.js", "/js/interfaz.js", "/js/fichas.js", "/js/vistas.js", "/js/mapa.js",
  "/js/cifrado.js", "/js/modelo.js", "/js/almacen.js", "/js/sincronizar.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS.map((u) => new Request(u, { cache: "no-cache" })))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("message", (e) => { if (e.data === "actualizar") self.skipWaiting(); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  const clave = e.request.mode === "navigate" && u.pathname === "/" ? "/" : u.pathname;
  if (!ARCHIVOS.includes(clave)) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(clave)).then((r) => r ?? fetch(e.request)));
});
