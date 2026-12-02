/**
 * Mengubah link share Google Drive menjadi URL thumbnail berukuran 400px
 * agar lebih ringan dan cepat dimuat pada kartu katalog menu.
 */
function resolveDriveImageUrl(url) {
  const raw = (url || "").trim();
  if (!raw) return "";

  const byPath = raw.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  const byQuery = raw.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  const fileId = (byPath && byPath[1]) || (byQuery && byQuery[1]);

  if (fileId) {
    return `https://drive.google.com/thumbnail?id=${fileId}&sz=w400`;
  }
  return raw;
}

/**
 * Menghapus latar hitam/gelap dari tepi luar gambar (flood-fill) agar menjadi transparan.
 * Jika gagal karena CORS atau error load, mengembalikan URL asli agar gambar tetap tampil.
 */
function makeBlackBorderTransparent(imgUrl, threshold = 22) {
  return new Promise((resolve) => {
    const cleanUrl = (imgUrl || "").trim();
    if (!cleanUrl) return resolve("");

    const img = new Image();
    img.crossOrigin = "anonymous";

    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) return resolve(cleanUrl);

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, w, h);

        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;

        const isDarkEdge = (idx) => {
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          return r <= threshold && g <= threshold && b <= threshold;
        };

        const visited = new Uint8Array(w * h);
        const stack = [];

        const pushIfDark = (x, y) => {
          if (x < 0 || y < 0 || x >= w || y >= h) return;
          const pos = y * w + x;
          if (visited[pos]) return;
          visited[pos] = 1;
          if (isDarkEdge(pos * 4)) {
            stack.push(pos);
          }
        };

        for (let x = 0; x < w; x++) {
          pushIfDark(x, 0);
          pushIfDark(x, h - 1);
        }
        for (let y = 0; y < h; y++) {
          pushIfDark(0, y);
          pushIfDark(w - 1, y);
        }

        while (stack.length > 0) {
          const pos = stack.pop();
          data[pos * 4 + 3] = 0;

          const x = pos % w;
          const y = (pos - x) / w;
          pushIfDark(x + 1, y);
          pushIfDark(x - 1, y);
          pushIfDark(x, y + 1);
          pushIfDark(x, y - 1);
        }

        ctx.putImageData(imgData, 0, 0);
        resolve(canvas.toDataURL("image/png"));
      } catch (_) {
        resolve(cleanUrl);
      }
    };

    img.onerror = () => resolve(cleanUrl);
    img.src = cleanUrl;
  });
}

/**
 * Menerapkan pembersihan tepi gelap ke elemen <img> secara aman.
 */
async function applyTransparentBorderToImg(imgEl, rawUrl, threshold = 22) {
  if (!imgEl) return;
  const resolved = resolveDriveImageUrl(rawUrl);
  if (!resolved) return;

  imgEl.src = resolved;
  const transparentUrl = await makeBlackBorderTransparent(resolved, threshold);
  if (transparentUrl && imgEl.isConnected) {
    imgEl.src = transparentUrl;
  }
}