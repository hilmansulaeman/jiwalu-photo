export const FRAME_PHOTO_WIDTH = 1200;
export const FRAME_PHOTO_HEIGHT = 1800;
export const FRAME_PHOTO_SIZE_TEXT = '1200 × 1800 px';
export const FRAME_PHOTO_UPLOAD_PATH = '/api/admin/frames/upload?purpose=photo-frame';
const MAX_FRAME_FILE_BYTES = 10 * 1024 * 1024;

export function requireFramePhotoSize(width, height) {
  if (width !== FRAME_PHOTO_WIDTH || height !== FRAME_PHOTO_HEIGHT) {
    throw new Error(`Ukuran file harus tepat ${FRAME_PHOTO_SIZE_TEXT} (lebar × tinggi). File ini ${width} × ${height} px. Gambar tidak diubah ukurannya.`);
  }
}

// Browser natural dimensions can reflect JPEG EXIF orientation. Require the
// original raster dimensions as well as the successfully decoded dimensions.
export function frameRasterSize(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 24 && b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71 &&
      b[4] === 13 && b[5] === 10 && b[6] === 26 && b[7] === 10 &&
      view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452) {
    return {width:view.getUint32(16),height:view.getUint32(20)};
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i < b.length - 2) {
    if (b[i++] !== 0xff) return null;
    while (b[i] === 0xff) i++;
    const marker = b[i++];
    if (marker === 0xda || marker === 0xd9 || !marker) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (i + 2 > b.length) return null;
    const size = view.getUint16(i);
    if (size < 2 || i + size > b.length) return null;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4,0xc8,0xcc].includes(marker)) {
      if (size < 8) return null;
      return { width: view.getUint16(i + 5), height: view.getUint16(i + 3) };
    }
    i += size;
  }
  return null;
}

export function readFrameFile(file, method) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('File PNG atau JPG tidak bisa dibaca.'));
    reader[method](file);
  });
}

export async function verifyFramePhotoFile(file) {
  if (!file?.size || file.size > MAX_FRAME_FILE_BYTES) throw new Error('Pilih file PNG atau JPG berukuran maksimal 10 MB.');
  const raw = frameRasterSize(await readFrameFile(file, 'readAsArrayBuffer'));
  if (!raw?.width || !raw?.height) throw new Error('File bukan gambar PNG atau JPG yang bisa dibaca.');
  requireFramePhotoSize(raw.width, raw.height);
  const src = await readFrameFile(file, 'readAsDataURL');
  const image = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('File PNG atau JPG rusak atau tidak bisa dibuka.'));
    img.src = src;
  });
  if (typeof image.decode === 'function') {
    try { await image.decode(); } catch { throw new Error('File PNG atau JPG rusak atau tidak bisa dibuka.'); }
  }
  requireFramePhotoSize(image.naturalWidth, image.naturalHeight);
  return image;
}

export function localFrameAssetURL(value, apiBase, pageOrigin) {
  try {
    const base = new URL(apiBase || pageOrigin, pageOrigin);
    const url = new URL(value, base.origin);
    if (!['http:','https:'].includes(base.protocol) || url.origin !== base.origin ||
      url.username || url.password || url.hash || url.search ||
      !/^\/files\/frames\/[a-zA-Z0-9_-]+\.(?:png|jpe?g)$/i.test(url.pathname)) return null;
    return url;
  } catch { return null; }
}

export async function uploadFramePhoto(file, fileName, apiBase, adminToken) {
  const formData = new FormData();
  formData.append('file', file, fileName);
  const response = await fetch(`${apiBase}${FRAME_PHOTO_UPLOAD_PATH}`, {
    method: 'POST', headers: { Authorization: `Bearer ${adminToken}` }, body: formData,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error('File frame belum terunggah. Coba lagi.'), { status: response.status });
  const saved = result?.data?.url || result?.url || result?.imageUrl;
  if (!saved) throw new Error('Alamat file frame belum tersedia.');
  return saved;
}

export async function createBlankFramePhoto() {
  const canvas = document.createElement('canvas');
  canvas.width = FRAME_PHOTO_WIDTH;
  canvas.height = FRAME_PHOTO_HEIGHT;
  const file = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!file) throw new Error('Bingkai kosong tidak bisa disiapkan.');
  return file;
}
