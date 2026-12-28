// Kamera dengan kotak auto crop langsung (seperti CamScanner)
(() => {
    const layar = document.createElement('div');
    layar.id = 'kameraLangsung'; layar.hidden = true;
    layar.innerHTML = '<button id="kamTutup" type="button">&times;</button>'
        + '<div id="kamIsi"><video playsinline muted autoplay></video><canvas></canvas></div>'
        + '<p id="kamInfo"></p><button id="kamJepret" type="button" aria-label="Ambil foto"></button>';
    document.body.append(layar);
    const video = layar.querySelector('video'), lapis = layar.querySelector('canvas'), g = lapis.getContext('2d');
    const kecil = document.createElement('canvas'), info = $('kamInfo');
    let aliran = null, sesi = 0;

    function tutup() {
        sesi++;
        if (aliran) aliran.getTracks().forEach(t => t.stop());
        aliran = null; video.srcObject = null; layar.hidden = true;
    }

    function gambarKotak(titik) {
        g.clearRect(0, 0, lapis.width, lapis.height);
        if (!titik) return;
        g.beginPath();
        titik.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
        g.closePath();
        g.fillStyle = 'rgba(0,201,167,.18)'; g.fill();
        g.strokeStyle = '#00c9a7'; g.lineWidth = Math.max(4, lapis.width / 150); g.stroke();
    }

    // Luas kotak, untuk membuang deteksi yang terlalu kecil
    const luas = t => Math.abs(t.reduce((n, [x, y], i) => n + x * t[(i+1) % 4][1] - t[(i+1) % 4][0] * y, 0)) / 2;

    async function pantau(nomor) {
        let lama = null, kosong = 0, pakaiAI = true;
        while (nomor === sesi) {
            if (video.videoWidth) {
                const skala = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
                kecil.width = Math.round(video.videoWidth * skala);
                kecil.height = Math.round(video.videoHeight * skala);
                kecil.getContext('2d').drawImage(video, 0, 0, kecil.width, kecil.height);
                if (lapis.width !== video.videoWidth || lapis.height !== video.videoHeight) {
                    lapis.width = video.videoWidth; lapis.height = video.videoHeight;
                }
                let titik = null;
                if (pakaiAI) {
                    if (!modelSiap) info.textContent = 'Menyiapkan AI...';
                    try { await muatModel(); modelSiap = true; titik = await deteksiAI(kecil); }
                    catch (e) { console.error(e); pakaiAI = false; }
                }
                if (!pakaiAI) titik = deteksiSudut(kecil);
                if (nomor !== sesi) return;
                if (titik && luas(titik) < kecil.width * kecil.height * 0.1) titik = null;
                if (titik) {
                    titik = titik.map(([x, y]) => [x / skala, y / skala]);
                    // Haluskan gerakan kalau kertasnya hanya bergeser sedikit
                    if (lama && titik.every(([x, y], i) => Math.hypot(x - lama[i][0], y - lama[i][1]) < lapis.width * 0.06))
                        titik = titik.map(([x, y], i) => [(x + lama[i][0]) / 2, (y + lama[i][1]) / 2]);
                    lama = titik; kosong = 0;
                } else if (++kosong > 3) lama = null;
                gambarKotak(lama);
                info.textContent = lama ? 'Kertas terdeteksi' : 'Arahkan ke kertas';
            }
            await new Promise(ok => setTimeout(ok, 120));
        }
    }
    let modelSiap = false;

    async function buka() {
        tutup();
        const nomor = sesi;
        layar.hidden = false; info.textContent = 'Membuka kamera...'; gambarKotak(null);
        try {
            const s = await navigator.mediaDevices.getUserMedia({ audio: false,
                video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
            if (nomor !== sesi) return s.getTracks().forEach(t => t.stop());   // sudah ditutup
            aliran = s; video.srcObject = s;
            await video.play();
            pantau(nomor);
        } catch (e) {
            console.error(e); tutup();
            alert('Kamera tidak bisa dibuka (cek izin kamera). Tekan "Pindai" lagi untuk memakai kamera bawaan HP.');
            gagal = true;
        }
    }

    // Tombol "Pindai": pakai kamera langsung kalau browser mendukung (butuh https / localhost)
    let gagal = false;
    $('kamera').addEventListener('click', e => {
        if (gagal || !navigator.mediaDevices?.getUserMedia) return;   // kamera bawaan HP
        e.preventDefault();
        buka();
    });

    $('kamJepret').onclick = () => {
        if (!video.videoWidth) return;
        const c = document.createElement('canvas');
        c.width = video.videoWidth; c.height = video.videoHeight;
        c.getContext('2d').drawImage(video, 0, 0);
        tutup();
        c.toBlob(b => { antrean.push(new File([b], 'kamera.jpg', { type: 'image/jpeg' })); berikutnya(); }, 'image/jpeg', 0.95);
    };
    $('kamTutup').onclick = tutup;
    window.addEventListener('pagehide', tutup);
    document.addEventListener('visibilitychange', () => { if (document.hidden) tutup(); });
})();
