const SHOP_SW_PREFIX = "shop-dinh-truong-sw-";
const SHOP_SW_VERSION = "v5";
const SHOP_ASSETS = [
  "./shop.html",
  "./manifest.json",
  "./Bot/browser-id.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(`${SHOP_SW_PREFIX}${SHOP_SW_VERSION}`).then((cache) => cache.addAll(SHOP_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith(SHOP_SW_PREFIX) && !k.endsWith("-" + SHOP_SW_VERSION))
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const cacheName = `${SHOP_SW_PREFIX}${SHOP_SW_VERSION}`;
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
