/* Numberblocks for Deniz — çevrimdışı önbellek */
const CACHE = "nb-deniz-v3";
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"];
const CHAR_COUNT = 121; // 0..120

/* Karakter PNG'leri değişince CACHE sürümünü artırın. */

function cacheable(res) {
  // Yönlendirme sonucu (ör. Access giriş sayfası) önbelleğe girmesin
  return (
    !!res &&
    res.status === 200 &&
    res.type === "basic" &&
    new URL(res.url).origin === self.location.origin
  );
}

async function warm(urls) {
  const cache = await caches.open(CACHE);
  await Promise.all(
    urls.map((url) =>
      fetch(url)
        .then((res) => (cacheable(res) ? cache.put(url, res) : undefined))
        .catch(() => undefined),
    ),
  );
}

async function warmBuildAssets() {
  // Hash'li derleme çıktılarının adları her build'de değişir;
  // index.html'den okuyup önbelleğe alıyoruz.
  try {
    const res = await fetch("/index.html", { cache: "no-cache" });
    const html = await res.text();
    const urls = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await warm([...new Set(urls)]);
  } catch {
    /* yoksay */
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(SHELL);
      await Promise.all([
        warm(Array.from({ length: CHAR_COUNT }, (_, n) => `/characters/${n}.png`)),
        warmBuildAssets(),
      ]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Hash'li derleme çıktıları ve değişmeyen görseller: önce önbellek
  const immutable =
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/characters/") ||
    /\.(?:png|webp|svg|woff2?)$/.test(url.pathname);

  if (immutable) {
    event.respondWith(
      (async () => {
        const hit = await caches.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (cacheable(res)) {
          const clone = res.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(req, clone)));
        }
        return res;
      })(),
    );
    return;
  }

  // Kabuk (HTML/manifest): ağ önceliği ama HTTP önbelleğini atlayarak
  // — güncellemeden sonra eski index.html dönmesin.
  event.respondWith(
    (async () => {
      try {
        const res = await fetch(req, { cache: "no-cache" });
        if (cacheable(res)) {
          const clone = res.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(req, clone)));
        }
        return res;
      } catch {
        const hit = await caches.match(req);
        if (hit) return hit;
        if (req.mode === "navigate") return caches.match("/index.html");
        return Response.error();
      }
    })(),
  );
});
