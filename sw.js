// 新海美學牙醫診所：手機推播通知（只處理推播，不快取網頁，避免看到舊版）
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  const show = self.registration.showNotification(d.title || '新海美學牙醫診所', {
    body: d.body || '',
    icon: '/icons/icon-512.png',
    badge: '/icons/badge-192.png', // Android 狀態列小圖示：透明背景的單色牙齒剪影（只看不透明的形狀）
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || '/', at: Date.now() },
  });
  // 測試通知：告訴開著的頁面「手機已經收到」，用來分辨是沒送到，還是手機設定不顯示
  const tell = d.tag === 'test' ? self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => l.forEach(c => c.postMessage({ pushTest: true }))).catch(() => {}) : null;
  e.waitUntil(Promise.all([show, tell]));
});
// 點通知：先把原通知的標題與內容存在這台裝置（Cache Storage），再打開系統；index.html 的 noticeTake() 讀出來用視窗顯示
// 不放在網址裡（內容可能有個人資料）；iPhone 從主畫面打開時也可能不理會網址，所以一律用存的
self.addEventListener('notificationclick', e => {
  const n = e.notification, data = n.data || {};
  n.close();
  const url = new URL(data.url || '/', self.location.origin).href, home = new URL('/', self.location.origin).href;
  const save = self.caches.open('notice').then(c => c.put('/__notice', new Response(JSON.stringify({ title: n.title || '', body: n.body || '', at: data.at || 0, clicked: Date.now() })))).catch(() => {});
  const go = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const w = list.find(c => new URL(c.url).origin === self.location.origin && new URL(c.url).pathname === '/');
    if (!w) return self.clients.openWindow(url);
    if (url !== home) w.navigate(url).catch(() => {}); // 系統已經開著：只切過去，不重新載入（資料本來就即時同步）
    w.postMessage({ notice: true });
    return w.focus();
  });
  e.waitUntil(save.then(go));
});
