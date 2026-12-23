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
    data: { url: d.url || '/' },
  });
  // 測試通知：告訴開著的頁面「手機已經收到」，用來分辨是沒送到，還是手機設定不顯示
  const tell = d.tag === 'test' ? self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => l.forEach(c => c.postMessage({ pushTest: true }))).catch(() => {}) : null;
  e.waitUntil(Promise.all([show, tell]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const w = list.find(c => new URL(c.url).origin === self.location.origin && new URL(c.url).pathname === '/');
    if (w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
