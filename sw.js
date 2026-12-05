const CACHE_NAME = 'kesh-malek-client-v7';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './admin.html',
  './manifest.json',
  './admin-manifest.json',
  './storefront.jpg',
  './icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(PRECACHE_ASSETS);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (!req || req.method !== 'GET') {
    return;
  }

  const url = req.url || '';
  const isApiRequest =
    url.indexOf('script.google.com') !== -1 ||
    url.indexOf('script.googleusercontent.com') !== -1;

  if (isApiRequest) {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' })
    );
    return;
  }

  const acceptHeader = req.headers ? (req.headers.get('accept') || '') : '';
  const isSameOrigin = url.indexOf(self.location.origin) === 0;
  let pathname = '';
  try {
    pathname = new URL(url).pathname;
  } catch (e) {
    pathname = '';
  }

  const isHtmlOrNavigate =
    req.mode === 'navigate' ||
    req.destination === 'document' ||
    acceptHeader.indexOf('text/html') !== -1 ||
    (isSameOrigin && (
      pathname === '/' ||
      pathname.endsWith('/') ||
      pathname.endsWith('/index.html') ||
      pathname.endsWith('/admin.html')
    ));

  if (isHtmlOrNavigate) {
    event.respondWith(
      fetch(req)
        .then(function (networkRes) {
          if (networkRes && networkRes.status === 200 && isSameOrigin) {
            const copyReq = networkRes.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put(req, copyReq);
            });
          }
          return networkRes;
        })
        .catch(function () {
          return caches.match(req, { ignoreSearch: true }).then(function (cachedReq) {
            if (cachedReq) {
              return cachedReq;
            }
            if (url.indexOf('admin.html') !== -1) {
              return caches.match('./admin.html');
            }
            return caches.match('./index.html');
          });
        })
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (cachedRes) {
      if (cachedRes) {
        return cachedRes;
      }
      return fetch(req).then(function (networkRes) {
        if (networkRes && networkRes.status === 200 && isSameOrigin) {
          const copy = networkRes.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, copy);
          });
        }
        return networkRes;
      });
    })
  );
});
