import { FaceLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";

const $ = (id) => document.getElementById(id);
let photos = [], model = null, busy = false;

async function loadModel() {
  if (model) return model;
  const wasm = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
  model = await FaceLandmarker.createFromOptions(wasm, {
    baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task" },
    outputFaceBlendshapes: true, numFaces: 10, runningMode: "IMAGE",
  });
  return model;
}

function draw(src, w, h, sx = 0, sy = 0, sw = src.width, sh = src.height) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d", { willReadFrequently: true }).drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  return c;
}
function gray(c) {
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  const g = new Float32Array(c.width * c.height);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return g;
}
// Varians Laplacian: makin tinggi, makin tajam.
function laplacian(g, w, x0, y0, x1, y1) {
  let sum = 0, sq = 0, n = 0;
  for (let y = y0 + 1; y < y1 - 1; y++)
    for (let x = x0 + 1; x < x1 - 1; x++) {
      const i = y * w + x;
      const v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      sum += v; sq += v * v; n++;
    }
  return n ? sq / n - (sum / n) ** 2 : 0;
}
// Ambil bagian paling tajam, supaya latar bokeh tidak dianggap buram.
function sharpness(c) {
  const g = gray(c), w = c.width, h = c.height, tiles = [];
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++)
      tiles.push(laplacian(g, w, Math.floor(i * w / 8), Math.floor(j * h / 8), Math.floor((i + 1) * w / 8), Math.floor((j + 1) * h / 8)));
  return tiles.sort((a, b) => a - b)[57];
}
function hash(c) {
  const g = gray(draw(c, 9, 8));
  return Array.from({ length: 64 }, (_, i) => g[i + (i >> 3)] > g[i + (i >> 3) + 1]);
}
const distance = (a, b) => a.reduce((n, v, i) => n + (v !== b[i]), 0);

function eyes(c) {
  if (!model) return { closed: 0, sharp: null };
  const res = model.detect(c);
  let closed = 0, sharp = null;
  res.faceLandmarks.forEach((pts, f) => {
    const shapes = res.faceBlendshapes[f].categories;
    for (const name of ["eyeBlinkLeft", "eyeBlinkRight"])
      closed = Math.max(closed, shapes.find((s) => s.categoryName === name).score);
    for (const [a, b] of [[33, 133], [362, 263]]) {
      const size = Math.abs(pts[b].x - pts[a].x) * c.width * 1.4;
      if (size < 24) continue; // mata terlalu kecil untuk dinilai
      const cx = (pts[a].x + pts[b].x) / 2 * c.width, cy = (pts[a].y + pts[b].y) / 2 * c.height;
      const crop = draw(c, 64, 32, cx - size / 2, cy - size / 4, size, size / 2);
      const v = laplacian(gray(crop), 64, 0, 0, 64, 32);
      sharp = sharp === null ? v : Math.min(sharp, v);
    }
  });
  return { closed, sharp };
}

async function process(files) {
  if (busy) return;
  busy = true; photos = []; $("zip").disabled = true;
  $("status").textContent = "Memuat model AI…";
  let note = "";
  try { await loadModel(); } catch { note = " Pemeriksaan mata tidak aktif karena model AI gagal dimuat."; }
  let failed = 0;
  for (const [n, file] of files.entries()) {
    $("status").textContent = `Menganalisis ${n + 1} dari ${files.length}…`;
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
      const c = draw(bmp, Math.round(bmp.width * scale), Math.round(bmp.height * scale));
      bmp.close();
      const small = draw(c, Math.max(8, c.width >> 1), Math.max(8, c.height >> 1));
      photos.push({ file, sharp: sharpness(small), hash: hash(c), ...prefix(eyes(c)),
        thumb: draw(c, 240, Math.max(1, Math.round(240 * c.height / c.width))).toDataURL("image/jpeg", 0.7), manual: null });
    } catch { failed++; }
    await new Promise((r) => setTimeout(r));
  }
  busy = false;
  render();
  $("status").textContent += (failed ? ` ${failed} file gagal dibaca.` : "") + note;
}
const prefix = (e) => ({ closed: e.closed, eyeSharp: e.sharp });

function classify() {
  const blur = +$("blur").value, eye = $("eye").value / 100, dup = +$("dup").value;
  for (const p of photos) {
    p.reasons = [];
    if (p.sharp < blur) p.reasons.push("Buram");
    if (p.closed > eye) p.reasons.push("Mata merem");
    if (p.eyeSharp !== null && p.eyeSharp < blur * 0.5) p.reasons.push("Mata buram");
  }
  // Urutkan dari yang terbaik; yang mirip dengan foto lebih baik dianggap kembar.
  const score = (p) => -p.reasons.length * 1e6 + p.sharp * (1 - p.closed * 0.5);
  const best = [];
  for (const p of [...photos].sort((a, b) => score(b) - score(a))) {
    if (best.some((q) => distance(p.hash, q.hash) <= dup)) p.reasons.push("Kembar");
    else best.push(p);
    p.keep = p.manual ?? p.reasons.length === 0;
  }
}

function render() {
  classify();
  $("keep").replaceChildren(); $("drop-list").replaceChildren();
  for (const p of photos) {
    const card = document.createElement("button");
    card.className = "card";
    card.title = "Klik untuk memindahkan";
    const img = new Image(); img.src = p.thumb; img.alt = "";
    const text = document.createElement("div");
    text.textContent = `${p.file.name}: ${p.reasons.join(", ") || "Bagus"}`;
    card.append(img, text);
    card.onclick = () => { p.manual = !p.keep; render(); };
    $(p.keep ? "keep" : "drop-list").append(card);
  }
  const n = photos.filter((p) => p.keep).length;
  $("status").textContent = `${n} terpilih, ${photos.length - n} disisihkan. Klik foto untuk memindahkannya.`;
  $("zip").disabled = !n;
}

$("files").onchange = (e) => process([...e.target.files]);
$("drop").ondragover = (e) => e.preventDefault();
$("drop").ondrop = (e) => { e.preventDefault(); process([...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"))); };
for (const id of ["blur", "eye", "dup"]) $(id).oninput = () => { if (!busy && photos.length) render(); };
$("zip").onclick = async () => {
  const zip = new JSZip();
  photos.filter((p) => p.keep).forEach((p, i) => zip.file(`${i + 1}-${p.file.name}`, p.file));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await zip.generateAsync({ type: "blob" }));
  a.download = "foto-terpilih.zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};

// ---- Google Drive ----
const API = "https://www.googleapis.com/drive/v3/files";
const TYPES = ["image/jpeg", "image/png", "image/webp"];

async function drive(path, params = {}) {
  const query = new URLSearchParams({ ...params, key: window.DRIVE_API_KEY });
  const res = await fetch(`${API}${path}?${query}`);
  if (!res.ok) throw new Error(res.status === 404 ? "Tidak ditemukan. Pastikan aksesnya 'Siapa saja yang memiliki link'." : `Google Drive menolak permintaan (kode ${res.status}). Cek API key dan pengaturan berbagi.`);
  return res;
}

async function listImages(id) {
  const info = await (await drive(`/${id}`, { fields: "id,name,mimeType" })).json();
  if (info.mimeType !== "application/vnd.google-apps.folder") return [info].filter((f) => TYPES.includes(f.mimeType));
  const all = [];
  let pageToken = "";
  do {
    const page = await (await drive("", { q: `'${id}' in parents and trashed = false`, fields: "nextPageToken,files(id,name,mimeType)", pageSize: "1000", pageToken })).json();
    all.push(...page.files);
    pageToken = page.nextPageToken || "";
  } while (pageToken);
  return all.filter((f) => TYPES.includes(f.mimeType));
}

$("load").onclick = async () => {
  if (busy) return;
  const id = $("link").value.match(/(?:folders\/|\/d\/|[?&]id=)([\w-]+)/)?.[1];
  if (!window.DRIVE_API_KEY) return ($("status").textContent = "API key belum diisi di config.js.");
  if (!id) return ($("status").textContent = "Link Google Drive tidak dikenali.");
  $("load").disabled = true;
  try {
    $("status").textContent = "Membaca Google Drive…";
    const list = await listImages(id);
    if (!list.length) throw new Error("Tidak ada foto JPG, PNG, atau WebP di link ini.");
    const files = [];
    let failed = 0;
    for (const [n, f] of list.entries()) {
      $("status").textContent = `Mengunduh ${n + 1} dari ${list.length}…`;
      try {
        const blob = await (await drive(`/${f.id}`, { alt: "media" })).blob();
        files.push(new File([blob], f.name.replace(/[\\/]/g, "_"), { type: f.mimeType }));
      } catch { failed++; }
    }
    if (!files.length) throw new Error("Semua foto gagal diunduh.");
    await process(files);
    if (failed) $("status").textContent += ` ${failed} foto gagal diunduh dari Drive.`;
  } catch (err) {
    $("status").textContent = err.message;
  } finally {
    $("load").disabled = false;
  }
};
