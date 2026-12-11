// Lilyum – service worker (çevrimdışı açılış + kapalıyken bildirim)
const CACHE = 'dumanla-v21';
const ASSETS = ['./', './index.html', './manifest.json', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Yalnızca kendi dosyalarımız: önce ağ, olmazsa önbellek. Firebase/Cloudinary isteklerine dokunulmaz.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});
// Uygulama kapalıyken gelen mesaj bildirimi → karşı tarafta "iletildi" (gri çift tik)
const FB = { key:'AIzaSyBwlRsuR43k7OPmcQiF3Ou__2GZOaO3WRk', db:'https://dumanlahaberlesme-58b89-default-rtdb.europe-west1.firebasedatabase.app', room:'arda_yagmur_gizli_oda_749182' };
function authUser(){
  return new Promise(res => {
    let r; try { r = indexedDB.open('firebaseLocalStorageDb'); } catch (e) { return res(null); }
    r.onupgradeneeded = () => { try { r.transaction.abort(); } catch (e) {} res(null); };
    r.onerror = () => res(null);
    r.onsuccess = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('firebaseLocalStorage')) { db.close(); return res(null); }
      const g = db.transaction('firebaseLocalStorage', 'readonly').objectStore('firebaseLocalStorage').getAll();
      g.onsuccess = () => { const it = (g.result || []).find(x => x && String(x.fbase_key || '').startsWith('firebase:authUser:')); db.close(); res(it ? it.value : null); };
      g.onerror = () => { db.close(); res(null); };
    };
  });
}
async function idToken(u){
  const st = u.stsTokenManager || {};
  if (st.accessToken && st.expirationTime && st.expirationTime - Date.now() > 60000) return st.accessToken;
  if (!st.refreshToken) return null;
  const r = await fetch('https://securetoken.googleapis.com/v1/token?key=' + FB.key, { method:'POST', headers:{ 'Content-Type':'application/x-www-form-urlencoded' }, body:'grant_type=refresh_token&refresh_token=' + encodeURIComponent(st.refreshToken) });
  const j = await r.json(); return j.id_token || null;
}
async function markDeliveredSW(d){
  if (d.kind !== 'msg' || !d.to || !d.dts) return;
  const u = await authUser(); if (!u || !u.email) return;
  const me = String(u.email).split('@')[0].toLowerCase(); if (me !== d.to) return;
  const tok = await idToken(u); if (!tok) return;
  const url = `${FB.db}/${FB.room}/delivered/${me}.json?auth=${encodeURIComponent(tok)}`;
  const cur = await fetch(url).then(r => r.json()).catch(() => 0);
  if ((+cur || 0) < d.dts) await fetch(url, { method:'PUT', body:JSON.stringify(d.dts) });
}
// Sunucudan gelen bildirim (uygulama kapalıyken de çalışır)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  const tag = d.tag || 'dh';
  e.waitUntil(Promise.all([markDeliveredSW(d).catch(() => {}), self.registration.showNotification(d.title || 'Lilyum', {
    body: d.body || 'Yeni bir şey var 💌',
    tag,
    renotify: true,
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    vibrate: tag === 'call' ? [400, 200, 400, 200, 400] : [100, 50, 100],
    requireInteraction: tag === 'call',
    data: { url: d.url || './' }
  })]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) if ('focus' in c) return c.focus();
    return self.clients.openWindow(url);
  }));
});
