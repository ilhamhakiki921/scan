// ===== Navigasi =====
const semua = s => document.querySelectorAll(s);
function buka(id, tab) {
    semua('.layar').forEach(l => l.hidden = l.id !== id);
    document.querySelector('nav').hidden = id === 'splash';
    semua('nav button').forEach(b => b.classList.toggle('on', b.dataset.ke === id));
    if (tab) document.querySelector(`#${id} .tab [data-tab="${tab}"]`).click();
    document.querySelector('main').scrollTop = 0;
}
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
        const dok = await pdfjsLib.getDocument({ data: isi.slice(0) }).promise;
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
                const dok = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
                for (let n = 1; n <= dok.numPages; n++)
                    hasil.push([`${dasar}_hal${n}.${ext}`, await keBlob(await renderHalaman(dok, n, 2), tipe)]);
            } else {
                const c = await gambarKeCanvas(f);
                if (tujuan === 'PDF') lembar.push({ data: c.toDataURL('image/jpeg', 0.92), w: c.width, h: c.height });
                else hasil.push([`${dasar}.${ext}`, await keBlob(c, tipe)]);
            }
        }
        if (lembar.length) return simpanHasil(buatPdf(lembar), antreKonv[0].name.replace(/\.[^.]+$/, '') + '.pdf', lembar.length);
        if (hasil.length === 1) return simpanHasil(hasil[0][1], hasil[0][0], 1);
        const zip = new JSZip();
        hasil.forEach(([n, b], i) => zip.file(zip.file(n) ? i + '_' + n : n, b));
        simpanHasil(await zip.generateAsync({ type: 'blob' }), 'hasil-konversi.zip', hasil.length);
    });
};

// ===== Pengolahan foto =====
const pratinjau = $('pratinjau'), px = pratinjau.getContext('2d');
let foto = null, tanpaLatar = false, warnaLatar = '#d3322c', segmenter = null;

function gambarFoto() {
    // Ukuran keluaran 300 dpi
    const L = Math.min(30, Math.max(1, +$('lcm').value || 3)), T = Math.min(30, Math.max(1, +$('tcm').value || 4));
    pratinjau.width = Math.round(L / 2.54 * 300); pratinjau.height = Math.round(T / 2.54 * 300);
    const W = pratinjau.width, H = pratinjau.height;
    px.fillStyle = tanpaLatar ? warnaLatar : '#fff';
    px.fillRect(0, 0, W, H);
    if (!foto) return;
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
        const s = Math.min(1, 2000 / Math.max(c.width, c.height));
        foto = document.createElement('canvas');
        foto.width = c.width * s; foto.height = c.height * s;
        foto.getContext('2d').drawImage(c, 0, 0, foto.width, foto.height);
        tanpaLatar = false;
        $('zoom').value = 1; $('gx').value = $('gy').value = 0;
        gambarFoto();
    } catch (err) { alert('Foto tidak bisa dibuka.'); }
};
['zoom', 'gx', 'gy', 'lcm', 'tcm'].forEach(id => $(id).oninput = () => {
    if (id === 'lcm' || id === 'tcm') $('ukuran').value = '';
    gambarFoto();
});
$('ukuran').onchange = e => {
    if (e.target.value) [$('lcm').value, $('tcm').value] = e.target.value.split(',');
    gambarFoto();
};
function gantiWarna(w) {
    warnaLatar = w; gambarFoto();
    if (foto && !tanpaLatar) alert('Tekan "Hapus latar dengan AI" dulu supaya warnanya terlihat.');
}
semua('[data-w]').forEach(b => b.onclick = () => gantiWarna(b.dataset.w));
$('bebas').onchange = e => gantiWarna(e.target.value);

// AI MediaPipe berjalan di perangkat; foto tidak diunggah
$('hapusLatar').onclick = () => {
    if (!foto) return alert('Pilih foto dulu.');
    if (tanpaLatar) return alert('Latar sudah dihapus.');
    proses($('hapusLatar'), 'Memproses AI...', async () => {
        if (!segmenter) {
            const versi = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
            const { FilesetResolver, ImageSegmenter } = await import(versi + '/vision_bundle.mjs');
            segmenter = await ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks(versi + '/wasm'), {
                baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite' },
                runningMode: 'IMAGE', outputConfidenceMasks: true
            });
        }
        const sumberFoto = foto;
        const hasil = segmenter.segment(sumberFoto);
        const mask = hasil.confidenceMasks[hasil.confidenceMasks.length - 1];
        const nilai = mask.getAsFloat32Array();
        const m = document.createElement('canvas');
        m.width = mask.width; m.height = mask.height;
        const data = new ImageData(m.width, m.height);
        nilai.forEach((v, i) => data.data[i * 4 + 3] = Math.max(0, Math.min(1, (v - 0.3) / 0.4)) * 255);
        m.getContext('2d').putImageData(data, 0, 0);
        const x = sumberFoto.getContext('2d');
        x.globalCompositeOperation = 'destination-in';
        x.drawImage(m, 0, 0, sumberFoto.width, sumberFoto.height);
        x.globalCompositeOperation = 'source-over';
        hasil.close();
        tanpaLatar = true;
        gambarFoto();
    });
};
$('unduhFoto').onclick = async () => {
    if (!foto) return alert('Pilih foto dulu.');
    simpanHasil(await keBlob(pratinjau, 'image/png'), 'foto_formal.png', 1);
};
gambarFoto();
