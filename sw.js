const APP_CACHE_NAME = "dinh-truong-system-v2";
const APP_ASSETS = [
  "./",
  "./index.html",
  "./home.html",
  "./login.html",
  "./register.html",
  "./password.html",
  "./thanhtoan.html",
  "./qr.html",
  "./admin.html",
  "./shop.html",
  "./manifest.json",
  "./Bot/dongbo.js",
  "./Bot/thanhtoan.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(APP_CACHE_NAME).then((cache) => cache.addAll(APP_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith("dinh-truong-system-") && k !== APP_CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const clone = res.clone();
        caches.open(APP_CACHE_NAME).then((cache) => cache.put(event.request, clone).catch(() => {}));
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
