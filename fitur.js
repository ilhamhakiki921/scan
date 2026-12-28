// ===== Navigasi =====
const semua = s => document.querySelectorAll(s);
function buka(id, tab, dariKembali) {
    if (!dariKembali) catatLayar(id);
    semua('.layar').forEach(l => l.hidden = l.id !== id);
    document.querySelector('nav').hidden = id === 'splash';
    semua('nav button').forEach(b => b.classList.toggle('on', b.dataset.ke === id));
    if (tab) document.querySelector(`#${id} .tab [data-tab="${tab}"]`).click();
    document.querySelector('main').scrollTop = 0;
}
// Tombol "kembali" di HP: pindah ke layar sebelumnya, bukan keluar dari web
function catatLayar(id) {
    const kini = history.state?.layar;
    if (kini === id) return;
    if (kini === 'beranda') history.pushState({ layar: id }, '');
    else history.replaceState({ layar: id }, '');   // antar menu: "kembali" selalu ke beranda
}
history.replaceState({ layar: 'splash' }, '');
window.addEventListener('popstate', e => buka(e.state?.layar || 'beranda', null, true));
semua('[data-ke]').forEach(b => b.onclick = () => buka(b.dataset.ke, b.dataset.tab));
semua('.tab button').forEach(b => b.onclick = () => {
    [...b.parentNode.children].forEach(x => x.classList.toggle('on', x === b));
    const t = b.dataset.tab;
    if (b.closest('#pdf')) {
        $('opsiSplit').hidden = t !== 'split'; $('opsiHapus').hidden = t !== 'hapus';
        $('thumb').classList.toggle('hapus', t === 'hapus');
        terpilih.clear(); tandai();
    } else {
        $('opsiLatar').hidden = t !== 'latar'; $('opsiPosisi').hidden = $('garis').hidden = t !== 'posisi';
    }
});

pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
async function renderHalaman(dok, no, skala) {
    const hal = await dok.getPage(no), vp = hal.getViewport({ scale: skala });
    const c = document.createElement('canvas');
    c.width = vp.width; c.height = vp.height;
    await hal.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    return c;
}
const keBlob = (c, tipe) => new Promise(ok => c.toBlob(ok, tipe, 0.92));
// Cegah klik ganda selama proses dan tampilkan pesan kalau gagal
async function proses(tombol, teks, aksi) {
    const asli = tombol.textContent;
    tombol.disabled = true; tombol.textContent = teks;
    try { await aksi(); }
    catch (e) { console.error(e); alert('Gagal: ' + e.message); }
    tombol.disabled = false; tombol.textContent = asli;
    if (tombol.id === 'buang') tandai();
}

// ===== PDF manajer =====
let bytesPdf = null, jumlahHal = 0, namaPdf = '';
const terpilih = new Set();

$('filePdf').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
        const isi = await f.arrayBuffer();
        const dok = await pdfjsLib.getDocument({ data: isi.slice(0), isEvalSupported: false }).promise;
        bytesPdf = isi; jumlahHal = dok.numPages; namaPdf = f.name.replace(/\.pdf$/i, '');
        terpilih.clear();
        $('thumb').innerHTML = '';
        $('dari').innerHTML = $('sampai').innerHTML = Array.from({ length: jumlahHal }, (_, i) => `<option>${i + 1}</option>`).join('');
        $('sampai').value = jumlahHal;
        for (let i = 1; i <= jumlahHal; i++) {
            const kotak = document.createElement('div');
            kotak.className = 'lembar';
            kotak.append(await renderHalaman(dok, i, 0.3), 'Hal. ' + i);
            kotak.onclick = () => {
                terpilih.has(i) ? terpilih.delete(i) : terpilih.add(i);
                if ($('opsiHapus').hidden) $('cara').value = 'pilih';
                tandai();
            };
            $('thumb').append(kotak);
        }
        tandai();
    } catch (err) { alert('PDF tidak bisa dibuka (rusak atau berkata sandi).'); }
};

function tandai() {
    const cara = $('cara').value, split = !$('opsiSplit').hidden;
    $('rentang').hidden = cara !== 'rentang';
    [...$('thumb').children].forEach((k, i) => {
        const n = i + 1;
        const aktifkan = split && cara === 'rentang' ? n >= +$('dari').value && n <= +$('sampai').value
            : !(split && cara === 'semua') && terpilih.has(n);
        k.classList.toggle('pilih', aktifkan);
    });
    $('ringkas').textContent = bytesPdf ? `${terpilih.size} halaman dipilih, sisa ${jumlahHal - terpilih.size} halaman` : 'Pilih file PDF dulu';
    $('buang').textContent = `Hapus ${terpilih.size} halaman`;
    $('buang').disabled = !terpilih.size || terpilih.size >= jumlahHal;
}
$('cara').onchange = $('dari').onchange = $('sampai').onchange = tandai;
$('batal').onclick = () => { terpilih.clear(); tandai(); };

async function ambilHalaman(asal, nomor) {
    const baru = await PDFLib.PDFDocument.create();
    (await baru.copyPages(asal, nomor.map(n => n - 1))).forEach(h => baru.addPage(h));
    return new Blob([await baru.save()], { type: 'application/pdf' });
}
const semuaNomor = () => Array.from({ length: jumlahHal }, (_, i) => i + 1);

$('pisah').onclick = () => {
    if (!bytesPdf) return alert('Pilih file PDF dulu.');
    proses($('pisah'), 'Memisahkan...', async () => {
        const asal = await PDFLib.PDFDocument.load(bytesPdf), cara = $('cara').value;
        if (cara === 'semua') {
            const zip = new JSZip();
            for (const n of semuaNomor()) zip.file(`${namaPdf}_hal${n}.pdf`, await ambilHalaman(asal, [n]));
            return simpanHasil(await zip.generateAsync({ type: 'blob' }), namaPdf + '_split.zip', jumlahHal);
        }
        const nomor = cara === 'pilih' ? [...terpilih].sort((a, b) => a - b)
            : semuaNomor().filter(n => n >= +$('dari').value && n <= +$('sampai').value);
        if (!nomor.length) throw new Error('belum ada halaman yang dipilih (cek rentangnya)');
        simpanHasil(await ambilHalaman(asal, nomor), namaPdf + '_split.pdf', nomor.length);
    });
};
$('buang').onclick = () => proses($('buang'), 'Menghapus...', async () => {
    const asal = await PDFLib.PDFDocument.load(bytesPdf);
    const sisa = semuaNomor().filter(n => !terpilih.has(n));
    simpanHasil(await ambilHalaman(asal, sisa), namaPdf + '_diedit.pdf', sisa.length);
});

// ===== Konverter =====
let antreKonv = [];
function aturTujuan() {
    const a = $('asal').value;
    $('tujuan').innerHTML = (a === 'PDF' ? ['JPG', 'JPEG', 'PNG'] : ['PDF', 'JPG', 'JPEG', 'PNG'].filter(t => t !== a))
        .map(t => `<option>${t}</option>`).join('');
    $('fileKonv').accept = a === 'PDF' ? '.pdf' : a === 'PNG' ? '.png' : '.jpg,.jpeg';
    antreKonv = []; daftarKonv();
}
function daftarKonv() {
    $('antreKonv').innerHTML = '';
    antreKonv.forEach((f, i) => {
        const li = document.createElement('li'), nama = document.createElement('span');
        nama.textContent = f.name;
        const x = tombolRiwayat('Hapus', () => { antreKonv.splice(i, 1); daftarKonv(); });
        li.append(nama, x);
        $('antreKonv').append(li);
    });
}
$('asal').onchange = aturTujuan;
$('fileKonv').onchange = e => { antreKonv.push(...e.target.files); e.target.value = ''; daftarKonv(); };
aturTujuan();

async function gambarKeCanvas(file) {
    const img = await createImageBitmap(file);
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); // PNG transparan jadi putih
    x.drawImage(img, 0, 0);
    return c;
}
$('konversikan').onclick = () => {
    if (!antreKonv.length) return alert('Tambahkan file dulu.');
    proses($('konversikan'), 'Mengonversi...', async () => {
        const tujuan = $('tujuan').value, ext = tujuan.toLowerCase();
        const tipe = tujuan === 'PNG' ? 'image/png' : 'image/jpeg';
        const hasil = [], lembar = [];
        for (const f of antreKonv) {
            const dasar = f.name.replace(/\.[^.]+$/, '');
            if ($('asal').value === 'PDF') {
                const dok = await pdfjsLib.getDocument({ data: await f.arrayBuffer(), isEvalSupported: false }).promise;
                for (let n = 1; n <= dok.numPages; n++)
                    hasil.push([`${dasar}_hal${n}.${ext}`, await keBlob(await renderHalaman(dok, n, 2), tipe)]);
            } else {
                const c = await gambarKeCanvas(f);
                if (tujuan === 'PDF') lembar.push({ data: c.toDataURL('image/jpeg', 0.92), w: c.width, h: c.height });
                else hasil.push([`${dasar}.${ext}`, await keBlob(c, tipe)]);
            }
        }
        const selesai = () => { antreKonv = []; daftarKonv(); };
        if (lembar.length) { simpanHasil(buatPdf(lembar), antreKonv[0].name.replace(/\.[^.]+$/, '') + '.pdf', lembar.length); return selesai(); }
        if (hasil.length === 1) { simpanHasil(hasil[0][1], hasil[0][0], 1); return selesai(); }
        const zip = new JSZip();
        hasil.forEach(([n, b], i) => zip.file(zip.file(n) ? i + '_' + n : n, b));
        simpanHasil(await zip.generateAsync({ type: 'blob' }), 'hasil-konversi.zip', hasil.length);
        selesai();
    });
};

// ===== Pengolahan foto =====
const pratinjau = $('pratinjau'), px = pratinjau.getContext('2d');
let foto = null, tanpaLatar = false, warnaLatar = '#d3322c', segmenter = null;

function gambarFoto(k) {
    // Ukuran keluaran 300 dpi
    const L = Math.min(30, Math.max(1, +$('lcm').value || 3)), T = Math.min(30, Math.max(1, +$('tcm').value || 4));
    k = k || Math.min(2, 3000 / (Math.max(L, T) / 2.54 * 300));   // 2x supaya tajam di layar
    pratinjau.width = Math.round(L / 2.54 * 300 * k); pratinjau.height = Math.round(T / 2.54 * 300 * k);
    const W = pratinjau.width, H = pratinjau.height;
    px.fillStyle = tanpaLatar ? warnaLatar : '#fff';
    px.fillRect(0, 0, W, H);
    if (!foto) return;
    px.imageSmoothingQuality = 'high';
    const s = Math.max(W / foto.width, H / foto.height) * $('zoom').value;
    const w = foto.width * s, h = foto.height * s;
    px.drawImage(foto, (W - w) / 2 + $('gx').value * W / 2, (H - h) / 2 + $('gy').value * H / 2, w, h);
}
$('fileFoto').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
        const c = await gambarKeCanvas(f);
        const s = Math.min(1, 2500 / Math.max(c.width, c.height));
        foto = document.createElement('canvas');
        foto.width = c.width * s; foto.height = c.height * s;
        foto.getContext('2d').drawImage(c, 0, 0, foto.width, foto.height);
        tanpaLatar = false;
        kepala = null;
        pilihKuas(null); $('kuas').hidden = true;
        $('zoom').value = 1; $('gx').value = $('gy').value = 0;
        gambarFoto();
    } catch (err) { alert('Foto tidak bisa dibuka.'); }
};
['zoom', 'gx', 'gy', 'lcm', 'tcm'].forEach(id => $(id).oninput = () => {
    if (id === 'lcm' || id === 'tcm') { $('ukuran').value = ''; rapikan(); }
    gambarFoto();
});
$('ukuran').onchange = e => {
    if (e.target.value) [$('lcm').value, $('tcm').value] = e.target.value.split(',');
    rapikan();
    gambarFoto();
};
function gantiWarna(w) {
    warnaLatar = w; gambarFoto();
    if (foto && !tanpaLatar) alert('Tekan "Hapus latar dengan AI" dulu supaya warnanya terlihat.');
}
semua('[data-w]').forEach(b => b.onclick = () => gantiWarna(b.dataset.w));
$('bebas').onchange = e => gantiWarna(e.target.value);

// Buang sisa warna latar lama di tepi (rambut, telinga, baju)
// d = piksel RGBA foto asli, m = transparansi dari AI (0-255)
function bersihkanTepi(d, m, W, H) {
    const R = Math.max(4, Math.round(Math.max(W, H) / 150));
    const N = W * H;
    // Warna latar lama = rata-rata area yang dibuang
    const lama = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < N; i++) if (m[i] < 10) { for (let k = 0; k < 3; k++) lama[k] += d[i*4+k]; n++; }
    if (!n) { for (let i = 0; i < N; i++) d[i*4+3] = m[i]; return; }
    for (let k = 0; k < 3; k++) lama[k] /= n;

    // Jarak tiap piksel ke area transparan
    const jarak = new Int32Array(N).fill(1e6);
    for (let i = 0; i < N; i++) if (m[i] < 20) jarak[i] = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y*W + x;
        if (x) jarak[i] = Math.min(jarak[i], jarak[i-1] + 1);
        if (y) jarak[i] = Math.min(jarak[i], jarak[i-W] + 1);
    }
    for (let y = H-1; y >= 0; y--) for (let x = W-1; x >= 0; x--) {
        const i = y*W + x;
        if (x < W-1) jarak[i] = Math.min(jarak[i], jarak[i+1] + 1);
        if (y < H-1) jarak[i] = Math.min(jarak[i], jarak[i+W] + 1);
    }

    // Sebarkan warna bagian dalam (yang bersih) ke arah tepi
    const inti = new Float32Array(N * 3), tahu = new Uint8Array(N);
    let tepi = [];
    for (let i = 0; i < N; i++) {
        if (m[i] > 240 && jarak[i] > R) { tahu[i] = 1; for (let k = 0; k < 3; k++) inti[i*3+k] = d[i*4+k]; }
        else if (jarak[i] > 0 && jarak[i] <= R) tepi.push(i);
    }
    for (let putaran = 0; putaran < R*2 && tepi.length; putaran++) {
        const baru = [], sisa = [];
        for (const i of tepi) {
            let j = 0, r = 0, g = 0, b = 0;
            for (const q of [i % W ? i-1 : -1, i % W < W-1 ? i+1 : -1, i-W, i+W]) {
                if (q >= 0 && q < N && tahu[q]) { j++; r += inti[q*3]; g += inti[q*3+1]; b += inti[q*3+2]; }
            }
            if (j) baru.push([i, r/j, g/j, b/j]); else sisa.push(i);
        }
        for (const [i, r, g, b] of baru) { inti[i*3] = r; inti[i*3+1] = g; inti[i*3+2] = b; tahu[i] = 1; }
        tepi = sisa;
    }

    for (let i = 0; i < N; i++) {
        const p = i * 4;
        if (tahu[i] && jarak[i] <= R) {
            // Seberapa besar piksel ini tercampur warna latar lama?
            let atas = 0, bawah = 0;
            for (let k = 0; k < 3; k++) {
                const arah = lama[k] - inti[i*3+k];
                atas += (d[p+k] - inti[i*3+k]) * arah; bawah += arah * arah;
            }
            const campur = bawah > 400 ? Math.max(0, Math.min(1, atas / bawah)) : 0;
            for (let k = 0; k < 3; k++) {
                d[p+k] = m[i] < 240 ? inti[i*3+k] : d[p+k] - campur * (lama[k] - inti[i*3+k]);
            }
        }
        // Rapatkan tepi supaya garis warna tipis ikut hilang
        const a = Math.max(0, Math.min(1, (m[i]/255 - 0.08) / 0.72));
        d[p+3] = jarak[i] <= 1 ? a * 128 : a * 255;
    }
}

// ===== Potong otomatis seperti pas foto =====
let kepala = null;

// Sisakan hanya bagian terbesar (orangnya)
function gumpalanTerbesar(m, W, H) {
    const label = new Int32Array(W * H), tumpuk = new Int32Array(W * H);
    let nomor = 0, juara = 0, luas = 0;
    for (let awal = 0; awal < W*H; awal++) {
        if (label[awal] || m[awal] <= 128) continue;
        let atas = 0, n = 0;
        label[awal] = ++nomor;
        tumpuk[atas++] = awal;
        while (atas) {
            const p = tumpuk[--atas], x = p % W;
            n++;
            for (const q of [x ? p-1 : -1, x < W-1 ? p+1 : -1, p-W, p+W]) {
                if (q >= 0 && q < W*H && !label[q] && m[q] > 128) { label[q] = nomor; tumpuk[atas++] = q; }
            }
        }
        if (n > luas) { luas = n; juara = nomor; }
    }
    return m.map((v, i) => label[i] === juara ? v : 0);
}

// Cari posisi dan lebar kepala dari hasil AI (m = transparansi 0-255)
function cariKepala(asli, W, H) {
    const m = gumpalanTerbesar(asli, W, H);   // buang bercak sisa latar
    let atas = -1, lebar = 0, tengah = W / 2;
    for (let y = 0; y < H; y++) {
        // Potongan orang terpanjang di baris ini
        let panjang = 0, akhir = 0, n = 0;
        for (let x = 0; x < W; x++) {
            n = m[y*W + x] > 128 ? n + 1 : 0;
            if (n > panjang) { panjang = n; akhir = x; }
        }
        if (atas < 0) {
            if (panjang < W * 0.02) continue;
            atas = y;
        }
        // Menyempit setelah bagian terlebar berarti sudah sampai dagu/leher
        const cukup = lebar > W * 0.08;       // abaikan jambul tipis di puncak rambut
        if (cukup && y - atas > lebar * 0.8 && panjang < lebar * 0.85)
            return { atas, lebar, tengah };
        // Terlalu panjang tanpa leher (misalnya berhijab): jangan dipaksakan
        if (cukup && y - atas > lebar * 2) return null;
        if (panjang > lebar) { lebar = panjang; tengah = akhir - panjang / 2; }
    }
    return null;   // leher tidak ditemukan, biarkan apa adanya
}

function rapikan() {
    if (!kepala || !foto) return;
    const L = +$('lcm').value || 3, T = +$('tcm').value || 4;
    const W = L / 2.54 * 300, H = T / 2.54 * 300;
    // Rambut sampai dagu mengisi 60% tinggi foto, jarak atas 10%
    const tinggi = Math.max(kepala.lebar * 1.4 / 0.6, kepala.lebar * 1.6 * T / L);
    const s = H / tinggi;
    $('zoom').value = s / Math.max(W / foto.width, H / foto.height);
    const skala = Math.max(W / foto.width, H / foto.height) * $('zoom').value;
    $('gx').value = (foto.width / 2 - kepala.tengah) * skala * 2 / W;
    const y0 = kepala.atas - tinggi * 0.1;
    $('gy').value = (-y0 * skala - (H - foto.height * skala) / 2) * 2 / H;
}

// AI MODNet + RMBG-1.4 berjalan di perangkat; foto tidak diunggah
$('hapusLatar').onclick = () => {
    if (!foto) return alert('Pilih foto dulu.');
    if (tanpaLatar) return alert('Latar sudah dihapus.');
    proses($('hapusLatar'), 'Memproses AI...', async () => {
        if (!segmenter) {
            const { pipeline } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5');
            segmenter = await Promise.all([
                pipeline('background-removal', 'Xenova/modnet', { dtype: 'fp32' }),
                pipeline('background-removal', 'briaai/RMBG-1.4', { dtype: 'q8' })   // hanya untuk non-komersial
            ]);
        }
        const sumberFoto = foto, gambar = sumberFoto.toDataURL('image/png');
        const W = sumberFoto.width, H = sumberFoto.height;
        const mask = new Uint8Array(W * H);
        // Gabungkan dua model: ambil nilai tertinggi supaya bagian tubuh/baju tidak hilang
        for (const model of segmenter) {
            const keluaran = await model(gambar);
            const t = document.createElement('canvas');
            t.width = W; t.height = H;
            const tx = t.getContext('2d');
            tx.drawImage((Array.isArray(keluaran) ? keluaran[0] : keluaran).toCanvas(), 0, 0, W, H);
            const d = tx.getImageData(0, 0, W, H).data;
            for (let i = 0; i < W*H; i++) mask[i] = Math.max(mask[i], d[i*4+3]);
        }
        if (sumberFoto !== foto) return;                 // foto sudah diganti saat diproses
        const x = sumberFoto.getContext('2d');
        const asli = x.getImageData(0, 0, W, H);
        cadangan = document.createElement('canvas');
        cadangan.width = W; cadangan.height = H;
        cadangan.getContext('2d').drawImage(sumberFoto, 0, 0);
        bersihkanTepi(asli.data, mask, W, H);
        x.putImageData(asli, 0, 0);
        tanpaLatar = true;
        $('kuas').hidden = false;
        kepala = cariKepala(mask, W, H);
        rapikan();
        gambarFoto();
        if (!kepala) alert('Latar sudah dihapus, tetapi kepala tidak terdeteksi. Atur di tab "Ukuran dan posisi".');
    });
};
$('unduhFoto').onclick = async () => {
    if (!foto) return alert('Pilih foto dulu.');
    // Minimal 2x ukuran 300 dpi, atau setajam foto asli (maks. 3000 piksel)
    const L = Math.min(30, Math.max(1, +$('lcm').value || 3)), T = Math.min(30, Math.max(1, +$('tcm').value || 4));
    const W = L / 2.54 * 300, H = T / 2.54 * 300;
    const skala = Math.max(W / foto.width, H / foto.height) * $('zoom').value;
    gambarFoto(Math.min(Math.max(2, 1 / skala), 3000 / Math.max(W, H)));
    px.putImageData(tajamkan(px.getImageData(0, 0, pratinjau.width, pratinjau.height)), 0, 0);
    const hasil = keBlob(pratinjau, 'image/png');
    gambarFoto();
    simpanHasil(await hasil, 'foto_formal.png', 1);
};
gambarFoto();

// ===== Kuas perbaikan: kembalikan atau hapus bagian foto =====
let cadangan = null, modeKuas = null, menggosok = false;
function pilihKuas(mode) {
    modeKuas = mode;
    semua('[data-kuas]').forEach(b => b.classList.toggle('utama', b.dataset.kuas === mode));
    pratinjau.style.touchAction = mode ? 'none' : '';
}
semua('[data-kuas]').forEach(b => b.onclick = () => pilihKuas(modeKuas === b.dataset.kuas ? null : b.dataset.kuas));
function gosok(e) {
    if (!menggosok || !foto || !tanpaLatar) return;
    const r = pratinjau.getBoundingClientRect(), W = pratinjau.width, H = pratinjau.height;
    // Ubah posisi sentuhan ke koordinat foto (kebalikan dari gambarFoto)
    const s = Math.max(W / foto.width, H / foto.height) * $('zoom').value;
    const kiri = (W - foto.width * s) / 2 + $('gx').value * W / 2;
    const atas = (H - foto.height * s) / 2 + $('gy').value * H / 2;
    const x = ((e.clientX - r.left) * W / r.width - kiri) / s;
    const y = ((e.clientY - r.top) * H / r.height - atas) / s;
    const c = foto.getContext('2d');
    c.save();
    c.beginPath(); c.arc(x, y, $('ukuranKuas').value * W / s, 0, Math.PI * 2); c.clip();
    c.clearRect(0, 0, foto.width, foto.height);
    if (modeKuas === 'pulih') c.drawImage(cadangan, 0, 0);
    c.restore();
    gambarFoto();
}
// ===== Geser dan perbesar langsung di gambar (tab Ukuran dan posisi) =====
const jari = new Map();   // jari atau mouse yang sedang menekan gambar
const bisaGeser = () => foto && !$('opsiPosisi').hidden;

function titik(e) {
    const r = pratinjau.getBoundingClientRect();
    return [(e.clientX - r.left) * pratinjau.width / r.width, (e.clientY - r.top) * pratinjau.height / r.height];
}

// Titik "lama" pada foto dipindah ke "baru", sambil diperbesar sebesar "faktor"
function ubahPosisi(faktor, lama, baru) {
    const W = pratinjau.width, H = pratinjau.height;
    const dasar = Math.max(W / foto.width, H / foto.height);
    const s = dasar * $('zoom').value;
    const kiri = (W - foto.width * s) / 2 + $('gx').value * W / 2;
    const atas = (H - foto.height * s) / 2 + $('gy').value * H / 2;
    $('zoom').value = $('zoom').value * faktor;      // otomatis dibatasi oleh slider
    const s2 = dasar * $('zoom').value;
    $('gx').value = (baru[0] - (lama[0] - kiri) * s2 / s - (W - foto.width * s2) / 2) * 2 / W;
    $('gy').value = (baru[1] - (lama[1] - atas) * s2 / s - (H - foto.height * s2) / 2) * 2 / H;
    gambarFoto();
}

// Titik tengah dan jarak antar jari
function ukurJari() {
    const [a, b = a] = [...jari.values()];
    return { tengah: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], jarak: Math.hypot(a[0] - b[0], a[1] - b[1]) };
}

pratinjau.onpointerdown = e => {
    if (bisaGeser()) {
        if (jari.size < 2) { jari.set(e.pointerId, titik(e)); pratinjau.setPointerCapture(e.pointerId); }
    } else if (modeKuas) {
        menggosok = true; pratinjau.setPointerCapture(e.pointerId); gosok(e);
    }
};
pratinjau.onpointermove = e => {
    if (!jari.has(e.pointerId)) return gosok(e);
    const awal = ukurJari();
    jari.set(e.pointerId, titik(e));
    const kini = ukurJari();
    ubahPosisi(awal.jarak && kini.jarak ? kini.jarak / awal.jarak : 1, awal.tengah, kini.tengah);
};
pratinjau.onpointerup = pratinjau.onpointercancel = e => { jari.delete(e.pointerId); menggosok = false; };

// Roda mouse di laptop untuk perbesar/perkecil
pratinjau.addEventListener('wheel', e => {
    if (!bisaGeser()) return;
    e.preventDefault();
    const p = titik(e);
    ubahPosisi(e.deltaY < 0 ? 1.08 : 1 / 1.08, p, p);
}, { passive: false });
