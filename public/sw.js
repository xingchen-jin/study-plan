/**
 * 离线缓存策略：
 * - 导航请求：网络优先，失败回退缓存的 index.html（保证离线可开、更新及时）
 * - 构建产物（/assets/ 下带 hash 的文件、图标、manifest）：缓存优先
 * - 其余同源请求（开发服务器模块、接口等）：直接走网络，绝不缓存
 *   开发时缓存模块会造成模块图错乱（重复 React 实例），必须排除。
 */
const CACHE = 'study-plan-v2';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon.svg'];

const isStaticAsset = (url) =>
  url.pathname.includes('/assets/') ||
  url.pathname.includes('/icons/') ||
  url.pathname.endsWith('manifest.webmanifest');

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // 导航：网络优先，离线回退
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => undefined);
          return res;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  // 只缓存静态产物；其他请求不介入，避免缓存开发模块
  if (!isStaticAsset(url)) return;

  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => undefined);
            }
            return res;
          })
          .catch(() => hit)
    )
  );
});
