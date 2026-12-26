self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => e.waitUntil(self.registration.showNotification('Novo pedido na loja', { body: 'Toque para abrir o painel.', icon: '/icones/voxel-192.png', badge: '/icones/aviso.png', tag: 'pedido', renotify: true })));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => { const c = l.find(x => new URL(x.url).pathname.startsWith('/admin')); return c ? c.focus() : self.clients.openWindow('/admin/'); }));
});
