const CACHE_PREFIX = "dinh-truong-cache-";
const SW_VERSION = "v5";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./home.html",
  "./login.html",
  "./register.html",
  "./password.html",
  "./thanhtoan.html",
  "./qr.html",
  "./admin.html",
  "./manifest.json",
  "./Bot/browser-id.js",
  "./Bot/dongbo.js",
  "./Bot/thanhtoan.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(`${CACHE_PREFIX}system-${SW_VERSION}`).then((cache) => cache.addAll(CORE_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k.includes("-system-") && !k.endsWith("-" + SW_VERSION))
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.pathname.endsWith("/shop.html") || url.pathname.endsWith("/sw-shop.js")) return;

  const cacheName = `${CACHE_PREFIX}system-${SW_VERSION}`;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const clone = res.clone();
        caches.open(cacheName).then((cache) => cache.put(event.request, clone).catch(() => {}));
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
