// Simpan web dan pustakanya di perangkat supaya bisa dibuka tanpa internet
const GUDANG = 'fms-v1';
const LOKAL = ['./', 'index.html', 'style.css', 'script.js', 'fitur.js', 'kamera.js', 'logo.png',
    'manifest.json', 'icon-192.png', 'icon-512.png'];
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
const PUSTAKA = ['jspdf/2.5.1/jspdf.umd.min.js', 'pdf-lib/1.17.1/pdf-lib.min.js', 'pdf.js/3.11.174/pdf.min.js',
    'pdf.js/3.11.174/pdf.worker.min.js', 'jszip/3.10.1/jszip.min.js'].map(p => CDN + p);
const HOST_PUSTAKA = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
    e.waitUntil(caches.open(GUDANG).then(c => c.addAll([...LOKAL, ...PUSTAKA])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
    // Hanya hapus gudang lama milik web ini; gudang model AI dibiarkan
    e.waitUntil(caches.keys()
        .then(nama => Promise.all(nama.filter(n => n.startsWith('fms-') && n !== GUDANG).map(n => caches.delete(n))))
        .then(() => self.clients.claim()));
});

async function simpan(kunci, res) {
    if (res.ok) (await caches.open(GUDANG)).put(kunci, res.clone()).catch(() => {});
    return res;
}

self.addEventListener('fetch', e => {
    if (e.request.method !== 'GET') return;
    const url = new URL(e.request.url);
    if (url.origin === location.origin) {
        // File web sendiri: ambil versi terbaru, pakai simpanan kalau sedang offline
        const kunci = url.origin + url.pathname;   // abaikan ?v=
        e.respondWith(fetch(e.request).then(res => simpan(kunci, res))
            .catch(async () => (await caches.match(kunci)) || Response.error()));
    } else if (HOST_PUSTAKA.includes(url.hostname)) {
        // Pustaka bernomor versi: cukup diunduh sekali
        e.respondWith(caches.match(e.request.url).then(ada => ada
            || fetch(e.request.url, { mode: 'cors' }).then(res => simpan(e.request.url, res))));
    }
});
