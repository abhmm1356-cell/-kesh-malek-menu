const CACHE_NAME = 'kesh-malek-subsecond-v10';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './admin.html',
  './manifest.json',
  './admin-manifest.json',
  './storefront.jpg',
  './icon.png'
];

function isCacheableResponse(res) {
  return Boolean(
    res &&
    res.status === 200 &&
    res.type !== 'opaque' &&
    res.type !== 'error'
  );
}

function trimImageCache(cache, maxItems = 60) {
  if (!cache || typeof cache.keys !== 'function') {
    return Promise.resolve(null);
  }
  return cache
    .keys()
    .then(function (keys) {
      const imageKeys = keys.filter(function (req) {
        let reqPathname = '';
        try {
          reqPathname = new URL(req.url).pathname.toLowerCase();
        } catch (e) {
          reqPathname = String(req && req.url ? req.url : '').split('?')[0].toLowerCase();
        }
        if (!/\.(png|jpg|jpeg|webp|gif|svg)$/i.test(reqPathname)) {
          return false;
        }
        const isProtectedCore =
          reqPathname === '/icon.png' ||
          reqPathname.endsWith('/icon.png') ||
          reqPathname === '/storefront.jpg' ||
          reqPathname.endsWith('/storefront.jpg');
        return !isProtectedCore;
      });

      if (imageKeys.length <= maxItems) {
        return null;
      }

      const oldestKeys = imageKeys.slice(0, imageKeys.length - maxItems);
      return Promise.allSettled(
        oldestKeys.map(function (oldReq) {
          return cache.delete(oldReq).catch(function () {
            return false;
          });
        })
      );
    })
    .catch(function () {
      return null;
    });
}

function broadcastMessage(payload) {
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then(function (clients) {
      clients.forEach(function (client) {
        try {
          client.postMessage(payload);
        } catch (e) {}
      });
    })
    .catch(function () {
      return null;
    });
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(function (cache) {
        return Promise.allSettled(
          PRECACHE_ASSETS.map(function (url) {
            return fetch(url, { cache: 'no-store' })
              .then(function (response) {
                if (isCacheableResponse(response)) {
                  return cache.put(url, response.clone()).catch(function () {
                    return null;
                  });
                }
                return null;
              })
              .catch(function () {
                return null;
              });
          })
        );
      })
      .catch(function () {
        return null;
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.allSettled(
          keys.map(function (key) {
            if (key !== CACHE_NAME) {
              return caches.delete(key).catch(function () {
                return false;
              });
            }
            return Promise.resolve(false);
          })
        );
      })
      .catch(function () {
        return null;
      })
      .then(function () {
        return self.clients.claim().catch(function () {
          return null;
        });
      })
      .then(function () {
        return broadcastMessage({ type: 'SW_ACTIVATED', cache: CACHE_NAME });
      })
  );
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (!req || req.method !== 'GET') {
    return;
  }

  const url = req.url || '';
  if (url.indexOf('http://') !== 0 && url.indexOf('https://') !== 0) {
    return;
  }

  let earlyPathname = '';
  try {
    earlyPathname = new URL(url).pathname.toLowerCase();
  } catch (e) {
    earlyPathname = '';
  }
  const hasRangeHeader = Boolean(req.headers && req.headers.has('range'));
  const isVideoOrAudioRequest =
    req.destination === 'video' ||
    req.destination === 'audio' ||
    /\.(mp4|webm|ogg|mov|m4v)$/i.test(earlyPathname);

  if (hasRangeHeader || isVideoOrAudioRequest) {
    return;
  }

  const isApiRequest =
    url.indexOf('script.google.com') !== -1 ||
    url.indexOf('script.googleusercontent.com') !== -1;

  if (isApiRequest) {
    event.respondWith(
      fetch(req, { cache: 'no-store' }).catch(function () {
        return new Response(
          JSON.stringify({
            status: 'error',
            message: 'تعذر الاتصال بالسيرفر حالياً'
          }),
          {
            status: 503,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store'
            }
          }
        );
      })
    );
    return;
  }

  const acceptHeader = req.headers ? req.headers.get('accept') || '' : '';
  const isSameOrigin = url.indexOf(self.location.origin) === 0;
  const pathname = earlyPathname;
  const lowerPath = earlyPathname;

  const isAdminManifest =
    isSameOrigin &&
    (lowerPath === '/admin-manifest.json' || lowerPath.endsWith('/admin-manifest.json'));
  const isClientManifest =
    isSameOrigin &&
    !isAdminManifest &&
    (lowerPath === '/manifest.json' || lowerPath.endsWith('/manifest.json'));
  const isManifestRequest = isAdminManifest || isClientManifest;

  const isImageExtension = /\.(png|jpg|jpeg|webp|gif|svg)$/i.test(lowerPath);
  const isImageRequest =
    isImageExtension || req.destination === 'image';

  if (isImageRequest || isManifestRequest) {
    let assetCacheKey = req;
    if (isAdminManifest) {
      assetCacheKey = './admin-manifest.json';
    } else if (isClientManifest) {
      assetCacheKey = './manifest.json';
    } else if (isSameOrigin && (lowerPath === '/storefront.jpg' || lowerPath.endsWith('/storefront.jpg'))) {
      assetCacheKey = './storefront.jpg';
    } else if (isSameOrigin && (lowerPath === '/icon.png' || lowerPath.endsWith('/icon.png'))) {
      assetCacheKey = './icon.png';
    }

    const assetFlow = caches
      .open(CACHE_NAME)
      .then(function (cache) {
        return cache.match(assetCacheKey, { ignoreSearch: true }).then(function (cachedAsset) {
          const cachedForHeaders = cachedAsset ? cachedAsset.clone() : null;
          let bgWork = null;

          const networkFetch = fetch(req, { cache: 'no-cache' })
            .then(function (networkRes) {
              if (!isCacheableResponse(networkRes)) {
                return networkRes;
              }

              const cachedEtag = cachedForHeaders ? cachedForHeaders.headers.get('etag') || '' : '';
              const cachedLastMod = cachedForHeaders ? cachedForHeaders.headers.get('last-modified') || '' : '';
              const cachedLen = cachedForHeaders ? cachedForHeaders.headers.get('content-length') || '' : '';

              const netEtag = networkRes.headers.get('etag') || '';
              const netLastMod = networkRes.headers.get('last-modified') || '';
              const netLen = networkRes.headers.get('content-length') || '';

              const headersChanged =
                netEtag !== cachedEtag ||
                netLastMod !== cachedLastMod ||
                netLen !== cachedLen;

              const shouldCacheAndNotify = !cachedForHeaders || headersChanged;

              if (shouldCacheAndNotify && isCacheableResponse(networkRes)) {
                const copyForCache = networkRes.clone();
                bgWork = cache
                  .put(assetCacheKey, copyForCache)
                  .then(function () {
                    if (isImageRequest) {
                      return Promise.allSettled([
                        trimImageCache(cache, 60),
                        broadcastMessage({ type: 'IMAGE_UPDATED', url: req.url })
                      ]);
                    }
                    return null;
                  })
                  .catch(function () {
                    return null;
                  });
              }

              return networkRes;
            })
            .catch(function () {
              return null;
            });

          if (cachedAsset) {
            return {
              response: cachedAsset,
              bg: networkFetch.then(function () {
                return bgWork;
              })
            };
          }

          return networkFetch.then(function (networkRes) {
            return {
              response: networkRes || Response.error(),
              bg: bgWork
            };
          });
        });
      })
      .catch(function () {
        return fetch(req, { cache: 'no-cache' })
          .then(function (res) {
            return { response: res, bg: null };
          })
          .catch(function () {
            return { response: Response.error(), bg: null };
          });
      });

    event.respondWith(
      assetFlow.then(function (result) {
        return result.response;
      })
    );
    event.waitUntil(
      assetFlow
        .then(function (result) {
          return result.bg;
        })
        .catch(function () {
          return null;
        })
    );
    return;
  }

  const isAdminPage =
    isSameOrigin &&
    (lowerPath === '/admin.html' || lowerPath.endsWith('/admin.html'));

  const isHtmlOrNavigate =
    req.mode === 'navigate' ||
    req.destination === 'document' ||
    acceptHeader.indexOf('text/html') !== -1 ||
    isAdminPage ||
    (isSameOrigin &&
      (lowerPath === '/' ||
        lowerPath.endsWith('/') ||
        lowerPath.endsWith('/index.html')));

  if (isHtmlOrNavigate) {
    const pageCacheKey = isAdminPage
      ? './admin.html'
      : lowerPath.endsWith('/index.html')
        ? './index.html'
        : './';

    const pageFlow = caches
      .open(CACHE_NAME)
      .then(function (cache) {
        return cache
          .match(pageCacheKey, { ignoreSearch: true })
          .then(function (matched) {
            if (matched || isAdminPage) {
              return matched;
            }
            const altKey = pageCacheKey === './' ? './index.html' : './';
            return cache.match(altKey, { ignoreSearch: true });
          })
          .then(function (cachedPage) {
            const cachedForCompare = cachedPage ? cachedPage.clone() : null;
            let bgWork = null;

            const networkFetch = fetch(req, { cache: 'no-store' })
              .then(function (networkRes) {
                if (!isCacheableResponse(networkRes)) {
                  return networkRes;
                }

                if (isSameOrigin && isCacheableResponse(networkRes)) {
                  const resForCache = networkRes.clone();
                  const resForText = networkRes.clone();

                  bgWork = Promise.all([
                    resForText.text(),
                    cachedForCompare ? cachedForCompare.text() : Promise.resolve(null)
                  ])
                    .then(function (texts) {
                      const newHtml = texts[0];
                      const oldHtml = texts[1];

                      if (oldHtml === null || newHtml !== oldHtml) {
                        const resForAlt = !isAdminPage ? resForCache.clone() : null;
                        return cache
                          .put(pageCacheKey, resForCache)
                          .then(function () {
                            if (!isAdminPage && resForAlt) {
                              const altKey = pageCacheKey === './' ? './index.html' : './';
                              return cache.put(altKey, resForAlt).catch(function () {
                                return null;
                              });
                            }
                            return null;
                          })
                          .then(function () {
                            if (oldHtml !== null && newHtml !== oldHtml) {
                              return broadcastMessage({
                                type: 'APP_CODE_UPDATED',
                                url: req.url
                              });
                            }
                            return null;
                          });
                      }
                      return null;
                    })
                    .catch(function () {
                      return null;
                    });
                }

                return networkRes;
              })
              .catch(function () {
                return null;
              });

            if (cachedPage) {
              return {
                response: cachedPage,
                bg: networkFetch.then(function () {
                  return bgWork;
                })
              };
            }

            return networkFetch.then(function (networkRes) {
              return {
                response: networkRes || Response.error(),
                bg: bgWork
              };
            });
          });
      })
      .catch(function () {
        return fetch(req, { cache: 'no-store' })
          .then(function (res) {
            return { response: res, bg: null };
          })
          .catch(function () {
            return { response: Response.error(), bg: null };
          });
      });

    event.respondWith(
      pageFlow.then(function (result) {
        return result.response;
      })
    );
    event.waitUntil(
      pageFlow
        .then(function (result) {
          return result.bg;
        })
        .catch(function () {
          return null;
        })
    );
    return;
  }

  const genericFlow = caches
    .open(CACHE_NAME)
    .then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (cachedRes) {
        const networkFetch = fetch(req)
          .then(function (networkRes) {
            if (isCacheableResponse(networkRes) && isSameOrigin) {
              const copy = networkRes.clone();
              return cache
                .put(req, copy)
                .catch(function () {
                  return null;
                })
                .then(function () {
                  return networkRes;
                });
            }
            return networkRes;
          })
          .catch(function () {
            return null;
          });

        if (cachedRes) {
          return {
            response: cachedRes,
            bg: networkFetch
          };
        }

        return networkFetch.then(function (networkRes) {
          return {
            response: networkRes || Response.error(),
            bg: null
          };
        });
      });
    })
    .catch(function () {
      return fetch(req)
        .then(function (res) {
          return { response: res, bg: null };
        })
        .catch(function () {
          return { response: Response.error(), bg: null };
        });
    });

  event.respondWith(
    genericFlow.then(function (result) {
      return result.response;
    })
  );
  event.waitUntil(
    genericFlow
      .then(function (result) {
        return result.bg;
      })
      .catch(function () {
        return null;
      })
  );
});
