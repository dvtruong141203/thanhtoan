// Đường dẫn: Bot/sw.js
const SW_VERSION = "v8";
const CACHE_NAME = `dinh-truong-cache-system-${SW_VERSION}`;

const CORE_ASSETS = [
  "../index.html",
  "../home.html",
  "../login.html",
  "../register.html",
  "../password.html",
  "../thanhtoan.html",
  "../qr.html",
  "../admin.html",
  "../storage.html",
  "../localstorage.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./api.js",
  "./data.js",
  "./dongbo.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        CORE_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => {})
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("dinh-truong-cache-system-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigation (HTML): trả ngay từ cache để chuyển trang tức thì, cập nhật nền
  if (request.mode === "navigate") {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request, { ignoreSearch: true });
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === "basic") {
              cache.put(request, response.clone()).catch(() => {});
            }
            return response;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }

        const fresh = await networkPromise;
        return (
          fresh ||
          (await cache.match("../home.html", { ignoreSearch: true })) ||
          (await cache.match("../index.html", { ignoreSearch: true }))
        );
      })
    );
    return;
  }

  // Tài nguyên tĩnh (JS/CSS/ảnh): Stale-While-Revalidate
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      const networkPromise = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            cache.put(request, response.clone()).catch(() => {});
          }
          return response;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }

      return (await networkPromise) || Response.error();
    })
  );
});
