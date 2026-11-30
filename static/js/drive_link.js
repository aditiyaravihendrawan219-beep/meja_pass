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