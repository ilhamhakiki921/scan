const $ = id => document.getElementById(id);
const kanvas = $('kanvas'), ctx = kanvas.getContext('2d');
let antrean = [], sumber = null, sudut = [], aktif = -1, halaman = [];

$('pilih').onchange = $('kamera').onchange = e => {
    antrean.push(...e.target.files);
    e.target.value = '';
    if (!sumber) berikutnya();
};

function berikutnya() {
    const file = antrean.shift();
    if (!file) { sumber = null; $('editor').hidden = true; $('kosong').hidden = false; return; }
    const img = new Image();
    img.onload = () => {
        const skala = Math.min(1, 3000 / Math.max(img.width, img.height));
        sumber = document.createElement('canvas');
        sumber.width = Math.round(img.width * skala);
        sumber.height = Math.round(img.height * skala);
        sumber.getContext('2d').drawImage(img, 0, 0, sumber.width, sumber.height);
        URL.revokeObjectURL(img.src);
        siapkan();
    };
    img.onerror = () => { alert('Foto tidak bisa dibuka: ' + file.name); berikutnya(); };
    img.src = URL.createObjectURL(file);
}

// Cari 4 sudut kertas: area terang terbesar di foto
function deteksiSudut() {
    const skala = 400 / Math.max(sumber.width, sumber.height);
    const w = Math.round(sumber.width * skala), h = Math.round(sumber.height * skala);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.filter = 'blur(2px)';
    x.drawImage(sumber, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;

    // Kertas putih punya nilai R, G, B yang sama-sama tinggi
    const nilai = new Uint8Array(w * h), hist = new Array(256).fill(0);
    let total = 0;
    for (let i = 0; i < w*h; i++) {
        nilai[i] = Math.min(d[i*4], d[i*4+1], d[i*4+2]);
        hist[nilai[i]]++; total += nilai[i];
    }

    // Batas terang/gelap otomatis (metode Otsu)
    let n = 0, jml = 0, terbaik = 0, batas = 127;
    for (let t = 0; t < 256; t++) {
        n += hist[t]; jml += t * hist[t];
        if (!n || n === w*h) continue;
        const beda = n * (w*h - n) * (jml/n - (total - jml)/(w*h - n)) ** 2;
        if (beda > terbaik) { terbaik = beda; batas = t; }
    }

    // Ambil gumpalan terang yang paling besar, catat titik paling ujungnya
    const dilihat = new Uint8Array(w * h);
    let luas = 0, hasil = null;
    for (let awal = 0; awal < w*h; awal++) {
        if (dilihat[awal] || nilai[awal] <= batas) continue;
        const tumpuk = [awal];
        dilihat[awal] = 1;
        let jumlah = 0;
        const ujung = [[Infinity], [-Infinity], [-Infinity], [Infinity]];
        while (tumpuk.length) {
            const p = tumpuk.pop(), px = p % w, py = (p - px) / w;
            jumlah++;
            const t = px + py, s = px - py;
            if (t < ujung[0][0]) ujung[0] = [t, px, py];   // kiri atas
            if (s > ujung[1][0]) ujung[1] = [s, px, py];   // kanan atas
            if (t > ujung[2][0]) ujung[2] = [t, px, py];   // kanan bawah
            if (s < ujung[3][0]) ujung[3] = [s, px, py];   // kiri bawah
            for (const q of [px > 0 ? p-1 : -1, px < w-1 ? p+1 : -1, p-w, p+w]) {
                if (q >= 0 && q < w*h && !dilihat[q] && nilai[q] > batas) { dilihat[q] = 1; tumpuk.push(q); }
            }
        }
        if (jumlah > luas) { luas = jumlah; hasil = ujung.map(([, px, py]) => [px / skala, py / skala]); }
    }
    return luas > w * h * 0.15 ? hasil : null;
}

// Cari sudut dengan AI (DocAligner, Apache 2.0). Foto tetap diproses di perangkat.
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const MODEL = 'https://huggingface.co/pauldubois98/musicocr-models/resolve/main/docaligner-lcnet100.onnx';
let modelSudut = null;

function muatModel() {
    return modelSudut ||= (async () => {
        if (!window.ort) await new Promise((ok, gagal) => {
            const s = document.createElement('script');
            s.src = ORT + 'ort.min.js'; s.onload = ok; s.onerror = gagal;
            document.head.append(s);
        });
        ort.env.wasm.wasmPaths = ORT;
        ort.env.wasm.numThreads = 1;
        return ort.InferenceSession.create(MODEL);
    })().catch(e => { modelSudut = null; throw e; });   // boleh dicoba lagi
}

async function deteksiAI() {
    const N = 256, c = document.createElement('canvas');
    c.width = c.height = N;
    const x = c.getContext('2d');
    x.drawImage(sumber, 0, 0, N, N);
    const d = x.getImageData(0, 0, N, N).data;
    const isi = new Float32Array(3 * N * N);
    for (let i = 0; i < N*N; i++) {
        isi[i] = d[i*4+2] / 255;            // urutan BGR, sesuai model
        isi[N*N + i] = d[i*4+1] / 255;
        isi[2*N*N + i] = d[i*4] / 255;
    }
    const model = await muatModel();
    const keluar = await model.run({ [model.inputNames[0]]: new ort.Tensor('float32', isi, [1, 3, N, N]) });
    const peta = keluar[model.outputNames[0]];
    const [, , h, w] = peta.dims;

    // Tiap peta berisi satu sudut: ambil pusat gumpalan terbesar di atas 0,3
    const titik = [];
    for (let k = 0; k < 4; k++) {
        const v = peta.data.subarray(k*w*h, (k+1)*w*h);
        const dilihat = new Uint8Array(w * h);
        let terbaik = null, luas = 0;
        for (let awal = 0; awal < w*h; awal++) {
            if (dilihat[awal] || v[awal] < 0.3) continue;
            const tumpuk = [awal];
            dilihat[awal] = 1;
            let n = 0, jx = 0, jy = 0;
            while (tumpuk.length) {
                const p = tumpuk.pop(), px = p % w, py = (p - px) / w;
                n++; jx += px + 0.5; jy += py + 0.5;
                for (const q of [px > 0 ? p-1 : -1, px < w-1 ? p+1 : -1, p-w, p+w]) {
                    if (q >= 0 && q < w*h && !dilihat[q] && v[q] >= 0.3) { dilihat[q] = 1; tumpuk.push(q); }
                }
            }
            if (n > luas) { luas = n; terbaik = [jx/n * sumber.width/w, jy/n * sumber.height/h]; }
        }
        if (!terbaik) return null;
        titik.push(terbaik);
    }
    return titik;
}

// Dokumen digital (ekspor Word, tangkapan layar): keempat tepinya putih polos
function dokumenPenuh() {
    const N = 200, c = document.createElement('canvas');
    c.width = c.height = N;
    const x = c.getContext('2d');
    x.drawImage(sumber, 0, 0, N, N);
    const d = x.getImageData(0, 0, N, N).data;
    let putih = 0, total = 0;
    for (let y = 0; y < N; y++) {
        for (let i = 0; i < N; i++) {
            if (y > 2 && y < N-3 && i > 2 && i < N-3) continue;   // hanya bingkai luar
            const p = (y*N + i) * 4;
            total++;
            if (Math.min(d[p], d[p+1], d[p+2]) > 240) putih++;
        }
    }
    return putih / total > 0.95;
}

// Tampilkan foto dengan 4 titik sudut
async function siapkan() {
    const w = sumber.width, h = sumber.height, m = 0.06;
    kanvas.width = w; kanvas.height = h;
    $('editor').hidden = false; $('kosong').hidden = true;
    sudut = [];
    ctx.drawImage(sumber, 0, 0);
    $('tambah').disabled = $('putar').disabled = true;
    $('info').textContent = 'Mencari sudut kertas...';

    let hasil = null, pakaiAI = false;
    const penuh = dokumenPenuh();
    if (!penuh) {
        try { hasil = await deteksiAI(); pakaiAI = !!hasil; }
        catch (e) { console.error(e); }
    }
    sudut = penuh ? [[0, 0], [w, 0], [w, h], [0, h]] : hasil || deteksiSudut() || [[w*m, h*m], [w*(1-m), h*m], [w*(1-m), h*(1-m)], [w*m, h*(1-m)]];
    // Geser sudut sedikit ke dalam supaya tepi meja/lantai tidak ikut
    const tx = sudut.reduce((a, p) => a + p[0], 0) / 4, ty = sudut.reduce((a, p) => a + p[1], 0) / 4;
    if (!penuh) sudut = sudut.map(([x, y]) => [x + (tx - x) * 0.008, y + (ty - y) * 0.008]);
    $('tambah').disabled = $('putar').disabled = false;
    $('info').textContent = (penuh ? 'Dokumen sudah penuh, tidak dipotong' : (pakaiAI ? 'Sudut dicari AI' : 'Sudut dicari cara biasa') + ', geser kalau kurang pas')
        + (antrean.length ? ` (${antrean.length} foto lagi)` : '');
    gambar();
}

function radius() { return 14 * kanvas.width / kanvas.clientWidth; }

function gambar() {
    ctx.drawImage(sumber, 0, 0);
    ctx.strokeStyle = '#0ea5e9'; ctx.fillStyle = 'rgba(14,165,233,.6)';
    ctx.lineWidth = radius() / 4;
    ctx.beginPath();
    sudut.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath(); ctx.stroke();
    sudut.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, radius(), 0, 7); ctx.fill(); });
}

function posisi(e) {
    const r = kanvas.getBoundingClientRect();
    return [(e.clientX - r.left) * kanvas.width / r.width, (e.clientY - r.top) * kanvas.height / r.height];
}
kanvas.onpointerdown = e => {
    if (!sudut.length) return;
    const [x, y] = posisi(e);
    const jarak = sudut.map(p => Math.hypot(p[0] - x, p[1] - y));
    aktif = jarak.indexOf(Math.min(...jarak));
    if (jarak[aktif] > radius() * 3) aktif = -1;
    else kanvas.setPointerCapture(e.pointerId);
};
kanvas.onpointermove = e => {
    if (aktif < 0) return;
    const [x, y] = posisi(e);
    sudut[aktif] = [Math.max(0, Math.min(kanvas.width, x)), Math.max(0, Math.min(kanvas.height, y))];
    gambar();
};
kanvas.onpointerup = kanvas.onpointercancel = () => aktif = -1;

$('putar').onclick = () => {
    const c = document.createElement('canvas');
    c.width = sumber.height; c.height = sumber.width;
    const x = c.getContext('2d');
    x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(sumber, 0, 0);
    sumber = c; siapkan();
};

// Luruskan area 4 sudut menjadi persegi panjang
function luruskan() {
    const [a, b, c, d] = sudut;
    const jarak = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    let W = Math.max(jarak(a, b), jarak(d, c)), H = Math.max(jarak(a, d), jarak(b, c));
    // Perbesar (maksimal 2x) kalau hasilnya kecil, supaya huruf tidak bergerigi
    const besar = Math.max(1, Math.min(2, 2400 / Math.max(W, H)));
    W = Math.max(1, Math.round(W * besar)); H = Math.max(1, Math.round(H * besar));

    // Koefisien transformasi perspektif
    const dx1 = b[0]-c[0], dx2 = d[0]-c[0], dx3 = a[0]-b[0]+c[0]-d[0];
    const dy1 = b[1]-c[1], dy2 = d[1]-c[1], dy3 = a[1]-b[1]+c[1]-d[1];
    const det = dx1*dy2 - dx2*dy1;
    const g = (dx3*dy2 - dx2*dy3) / det, h = (dx1*dy3 - dx3*dy1) / det;

    const sw = sumber.width, sh = sumber.height;
    const asal = sumber.getContext('2d').getImageData(0, 0, sw, sh).data;
    const hasil = new ImageData(W, H);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const u = x / W, v = y / H, z = g*u + h*v + 1;
            const sx = Math.max(0, Math.min(sw-1.001, ((b[0]-a[0]+g*b[0])*u + (d[0]-a[0]+h*d[0])*v + a[0]) / z));
            const sy = Math.max(0, Math.min(sh-1.001, ((b[1]-a[1]+g*b[1])*u + (d[1]-a[1]+h*d[1])*v + a[1]) / z));
            const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
            const s = (y0*sw + x0) * 4, t = (y*W + x) * 4, bawah = s + sw*4;
            for (let k = 0; k < 3; k++) {
                hasil.data[t+k] = (asal[s+k]*(1-fx) + asal[s+4+k]*fx) * (1-fy)
                                + (asal[bawah+k]*(1-fx) + asal[bawah+4+k]*fx) * fy;
            }
            hasil.data[t+3] = 255;
        }
    }
    return hasil;
}

// Perkirakan warna kertas (termasuk bayangan) di setiap titik
function latarKertas(img) {
    const w = 200, h = Math.max(1, Math.round(img.height * w / img.width));
    const penuh = document.createElement('canvas');
    penuh.width = img.width; penuh.height = img.height;
    penuh.getContext('2d').putImageData(img, 0, 0);
    const kecil = document.createElement('canvas');
    kecil.width = w; kecil.height = h;
    const k = kecil.getContext('2d');
    k.drawImage(penuh, 0, 0, w, h);
    const d = k.getImageData(0, 0, w, h).data;

    const geser = (asal, r, pilih) => {
        const hasil = new Float32Array(w * h);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let v = asal[y*w + x];
                for (let j = Math.max(0, y-r); j <= Math.min(h-1, y+r); j++)
                    for (let i = Math.max(0, x-r); i <= Math.min(w-1, x+r); i++) v = pilih(v, asal[j*w + i]);
                hasil[y*w + x] = v;
            }
        }
        return hasil;
    };

    // Area berwarna (logo, stempel) bukan kertas
    const warna = new Float32Array(w * h);
    for (let i = 0; i < w*h; i++) {
        const maks = Math.max(d[i*4], d[i*4+1], d[i*4+2]), min = Math.min(d[i*4], d[i*4+1], d[i*4+2]);
        warna[i] = (maks - min) / (maks || 1) > 0.25 ? 1 : 0;
    }
    const tutup = geser(warna, 3, Math.max);

    return [0, 1, 2].map(c => {
        let p = new Float32Array(w * h);
        for (let i = 0; i < w*h; i++) p[i] = d[i*4 + c];
        p = geser(geser(p, 3, Math.max), 3, Math.min);   // hapus tulisan

        // Isi area berwarna memakai warna kertas di sekitarnya
        const kosong = Uint8Array.from(tutup);
        for (let putaran = 0; putaran < w; putaran++) {
            const isi = [];
            for (let i = 0; i < w*h; i++) {
                if (!kosong[i]) continue;
                let jml = 0, n = 0;
                for (const q of [i % w ? i-1 : -1, i % w < w-1 ? i+1 : -1, i-w, i+w])
                    if (q >= 0 && q < w*h && !kosong[q]) { jml += p[q]; n++; }
                if (n) isi.push([i, jml / n]);
            }
            if (!isi.length) break;
            for (const [i, v] of isi) { p[i] = v; kosong[i] = 0; }
        }
        p = geser(p, 2, Math.max);
        p = geser(p, 2, Math.min);
        return { p, w, h };
    });
}

// Latar jadi putih, warna asli tetap
function warnaBersih(img) {
    const latar = latarKertas(img);
    const { width: W, height: H, data } = img;
    const { w, h } = latar[0];
    for (let y = 0; y < H; y++) {
        const gy = Math.min(h - 1.001, y * h / H), y0 = gy | 0, fy = gy - y0;
        for (let x = 0; x < W; x++) {
            const gx = Math.min(w - 1.001, x * w / W), x0 = gx | 0, fx = gx - x0;
            const i = (y*W + x) * 4, a = y0*w + x0;
            const v = latar.map(({ p }, c) => {
                const bg = (p[a]*(1-fx) + p[a+1]*fx) * (1-fy) + (p[a+w]*(1-fx) + p[a+w+1]*fx) * fy;
                const t = Math.max(0, Math.min(1, (data[i+c] / (bg || 1) - 0.12) / 0.76));
                return Math.pow(t, 1.3) * 255;
            });
            const abu = 0.299*v[0] + 0.587*v[1] + 0.114*v[2];
            for (let c = 0; c < 3; c++) data[i+c] = abu + (v[c] - abu) * 1.2;
        }
    }
    return img;
}

// Mode warna, abu-abu, dan hitam putih
function filter(img, mode) {
    if (mode === 'asli') return img;
    if (mode === 'warna') return warnaBersih(img);
    const { width: W, height: H, data } = img;
    const abu = new Float32Array(W * H);
    for (let i = 0; i < W*H; i++) abu[i] = 0.299*data[i*4] + 0.587*data[i*4+1] + 0.114*data[i*4+2];

    let jumlah;
    if (mode === 'dokumen') {
        jumlah = new Float64Array((W+1) * (H+1));
        for (let y = 0; y < H; y++) {
            let baris = 0;
            for (let x = 0; x < W; x++) {
                baris += abu[y*W + x];
                jumlah[(y+1)*(W+1) + x+1] = jumlah[y*(W+1) + x+1] + baris;
            }
        }
    }
    const r = Math.round(Math.max(W, H) / 30) + 1;
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            let v = abu[y*W + x];
            if (mode === 'dokumen') {
                const x1 = Math.max(0, x-r), x2 = Math.min(W, x+r+1), y1 = Math.max(0, y-r), y2 = Math.min(H, y+r+1);
                const total = jumlah[y2*(W+1)+x2] - jumlah[y1*(W+1)+x2] - jumlah[y2*(W+1)+x1] + jumlah[y1*(W+1)+x1];
                const rata = total / ((x2-x1) * (y2-y1));
                const t = Math.max(0, Math.min(1, (v / (rata || 1) - 0.55) / 0.37));
                v = t * t * 255;   // latar putih, garis tipis digelapkan
            }
            const i = (y*W + x) * 4;
            data[i] = data[i+1] = data[i+2] = Math.max(0, Math.min(255, v));
        }
    }
    return img;
}

// Menajamkan tepi huruf dan garis
function tajamkan(img) {
    const { width: W, height: H, data } = img;
    const asli = new Uint8ClampedArray(data);
    for (let y = 1; y < H-1; y++) {
        for (let x = 1; x < W-1; x++) {
            for (let k = 0; k < 3; k++) {
                const i = (y*W + x) * 4 + k;
                const sekitar = asli[i-4] + asli[i+4] + asli[i-W*4] + asli[i+W*4];
                data[i] = asli[i] + 0.3 * (4*asli[i] - sekitar);
            }
        }
    }
    return img;
}

$('tambah').onclick = () => {
    const img = filter(tajamkan(luruskan()), $('mode').value);
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d').putImageData(img, 0, 0);
    halaman.push({ data: c.toDataURL('image/jpeg', 0.92), w: c.width, h: c.height });
    daftar();
    berikutnya();
};

function daftar() {
    $('halaman').innerHTML = '';
    halaman.forEach((p, i) => {
        const div = document.createElement('div');
        div.className = 'lembar';
        const img = new Image();
        img.src = p.data;
        const hapus = document.createElement('button');
        hapus.textContent = '✕';
        hapus.onclick = () => { halaman.splice(i, 1); daftar(); };
        div.append(img, hapus);
        $('halaman').append(div);
    });
    // Kotak "+" untuk menambah halaman berikutnya (kamera atau galeri)
    if (halaman.length) {
        const plus = document.createElement('button');
        plus.className = 'tambah-hal';
        plus.textContent = '+';
        plus.setAttribute('aria-label', 'Tambah halaman');
        plus.onclick = () => $('pilih').click();
        $('halaman').append(plus);
    }
    $('unduh').hidden = !halaman.length;
    $('nama').hidden = !halaman.length;
}

// Nama file aman, lalu unduh dan catat di "File terakhir"
function bersihkan(n, cadangan) { return n.replace(/[\\/:*?"<>|]/g, '').trim() || cadangan; }
function unduhBlob(blob, nama) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nama;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function simpanHasil(blob, nama, jumlah) {
    unduhBlob(blob, nama);
    simpanRiwayat({ nama, tanggal: Date.now(), jumlah, file: blob });
}
// Gabungkan beberapa gambar {data, w, h} menjadi satu PDF A4
function buatPdf(daftarGambar) {
    const { jsPDF } = window.jspdf;
    let pdf;
    daftarGambar.forEach((p, i) => {
        const arah = p.w > p.h ? 'l' : 'p';
        if (i) pdf.addPage('a4', arah);
        else pdf = new jsPDF({ orientation: arah, unit: 'mm', format: 'a4' });
        const lebar = pdf.internal.pageSize.getWidth(), tinggi = pdf.internal.pageSize.getHeight();
        const s = Math.min(lebar / p.w, tinggi / p.h);
        pdf.addImage(p.data, 'JPEG', (lebar - p.w*s) / 2, (tinggi - p.h*s) / 2, p.w*s, p.h*s);
    });
    return pdf.output('blob');
}

$('unduh').onclick = async () => {
    const nama = bersihkan($('nama').value, 'hasil-scan');
    if ($('format').value === 'pdf') return simpanHasil(buatPdf(halaman), nama + '.pdf', halaman.length);
    for (let i = 0; i < halaman.length; i++) {
        const blob = await (await fetch(halaman[i].data)).blob();
        simpanHasil(blob, nama + (halaman.length > 1 ? '_' + (i + 1) : '') + '.jpg', 1);
    }
};

// ===== Riwayat unduhan (disimpan di browser ini saja) =====
const db = new Promise((berhasil, gagal) => {
    const buka = indexedDB.open('scan-dokumen', 1);
    buka.onupgradeneeded = () => buka.result.createObjectStore('riwayat', { keyPath: 'id', autoIncrement: true });
    buka.onsuccess = () => berhasil(buka.result);
    buka.onerror = () => gagal(buka.error);
});

async function transaksi(mode, aksi) {
    const t = (await db).transaction('riwayat', mode);
    const permintaan = aksi(t.objectStore('riwayat'));
    return new Promise((berhasil, gagal) => {
        t.oncomplete = () => berhasil(permintaan.result);
        t.onerror = t.onabort = () => gagal(t.error);
    });
}

async function simpanRiwayat(data) {
    try {
        await transaksi('readwrite', toko => toko.add(data));
        tampilkanRiwayat();
    } catch (e) {
        alert('File sudah diunduh, tetapi tidak bisa disimpan di riwayat (penyimpanan penuh?).');
    }
}

function tombolRiwayat(teks, aksi) {
    const t = document.createElement('button');
    t.textContent = teks;
    t.onclick = aksi;
    return t;
}

async function tampilkanRiwayat() {
    const semua = await transaksi('readonly', toko => toko.getAll());
    $('riwayat').hidden = !semua.length;
    $('daftar-riwayat').innerHTML = '';
    semua.reverse().forEach(r => {
        const li = document.createElement('li');
        const ket = document.createElement('div');
        const judul = document.createElement('b');
        const detail = document.createElement('small');
        judul.textContent = r.nama;
        detail.textContent = new Date(r.tanggal).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
            + ', ' + r.jumlah + ' halaman';
        ket.append(judul, detail);

        const unduh = tombolRiwayat('Unduh', () => unduhBlob(r.file, r.nama));
        unduh.title = 'Unduh lagi';
        const hapus = tombolRiwayat('🗑', async () => {
            if (!confirm('Hapus "' + r.nama + '" dari riwayat?')) return;
            await transaksi('readwrite', toko => toko.delete(r.id));
            tampilkanRiwayat();
        });
        hapus.title = 'Hapus';

        li.append(ket, unduh, hapus);
        $('daftar-riwayat').append(li);
    });
}

tampilkanRiwayat();
