// Offline Admin comparison only. Neither files nor decoded samples enter booth state.
export const ADMIN_FILTER_PREVIEW_WIDTH = 768;
export const ADMIN_FILTER_PREVIEW_HEIGHT = 576;
export const ADMIN_FILTER_SAMPLE_MAX_BYTES = 10_000_000;
export const ADMIN_FILTER_SAMPLE_ACCEPT = 'image/jpeg,image/png,.jpg,.jpeg,.png';
const MAX_EDGE = 8000;
const MAX_PIXELS = 24_000_000;
const PNG_SIGNATURE = [137,80,78,71,13,10,26,10];
const IHDR = 0x49484452, IDAT = 0x49444154, IEND = 0x49454e44;
const PNG_ANIMATION = new Set([0x6163544c,0x6663544c,0x66644154]); // acTL / fcTL / fdAT

const invalid = () => new Error('Foto tidak bisa dibaca. Coba file JPG atau PNG lain.');
const wrongType = () => new Error('Pilih foto JPG atau PNG.');
const tooLarge = () => new Error('Ukuran file melebihi 10 MB. Pilih foto yang lebih kecil.');
const aborted = () => new DOMException('Preview cancelled', 'AbortError');

function checkSize(width, height) {
  if (width < 1 || height < 1) throw invalid();
  if (width > MAX_EDGE || height > MAX_EDGE || width * height > MAX_PIXELS) {
    throw new Error('Resolusi foto terlalu besar (maksimal 24 MP dan 8.000 piksel per sisi).');
  }
}

function inspectPng(view) {
  let needsPixels = true;
  for (let offset = 8; offset + 12 <= view.byteLength;) {
    const length = view.getUint32(offset);
    const chunk = view.getUint32(offset + 4);
    const next = offset + 12 + length;
    if (next > view.byteLength) throw invalid();
    if (offset === 8) {
      if (chunk !== IHDR || length !== 13) throw invalid();
      checkSize(view.getUint32(offset + 8),view.getUint32(offset + 12));
    } else if (chunk === IHDR) throw invalid();
    if (PNG_ANIMATION.has(chunk)) throw new Error('PNG animasi tidak didukung. Pilih foto JPG atau PNG biasa.');
    if (chunk === IDAT && length) needsPixels = false;
    if (chunk === IEND) {
      if (!needsPixels && length === 0 && next === view.byteLength) return;
      throw invalid();
    }
    offset = next;
  }
  throw invalid();
}

function inspectJpeg(bytes, view) {
  const end = bytes.length - 2;
  if (bytes[end] !== 255 || bytes[end + 1] !== 217) throw invalid();
  let foundFrame = false;
  for (let offset = 2; offset + 4 < end;) {
    if (bytes[offset] !== 255) throw invalid();
    while (offset < end && bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > end || marker === 0 || marker === 216 || marker === 217) throw invalid();
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > end) throw invalid();
    if (marker >= 192 && marker <= 194) { // baseline, extended and progressive Huffman JPEG
      if (length < 8 || foundFrame) throw invalid();
      checkSize(view.getUint16(offset + 5),view.getUint16(offset + 3));
      foundFrame = true;
    }
    if (marker === 218) {
      if (foundFrame && length >= 6 && offset + length < end) return;
      throw invalid();
    }
    offset += length;
  }
  throw invalid();
}

/** Reject untrusted types and oversized rasters before the browser allocates a decoder. */
export function inspectAdminFilterSample(buffer, declaredMime = '') {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > ADMIN_FILTER_SAMPLE_MAX_BYTES) throw tooLarge();
  const type = PNG_SIGNATURE.every((value, index) => bytes[index] === value) ? 'image/png'
    : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg' : '';
  if (!type || (declaredMime && declaredMime !== type)) throw wrongType();
  const view = new DataView(buffer);
  if (type === 'image/png') inspectPng(view);
  else inspectJpeg(bytes,view);
  return type;
}

function readBlob(blob, method, signal) {
  if (signal?.aborted) return Promise.reject(aborted());
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    const cancel = () => reader.abort();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(invalid());
    reader.onabort = () => reject(aborted());
    reader.onloadend = () => signal?.removeEventListener('abort',cancel);
    signal?.addEventListener('abort',cancel,{once:true});
    try { reader[method](blob); }
    catch { signal?.removeEventListener('abort',cancel); reject(invalid()); }
  });
}

function crop(source, width, height) {
  checkSize(width,height);
  const canvas = document.createElement('canvas');
  canvas.width = ADMIN_FILTER_PREVIEW_WIDTH;
  canvas.height = ADMIN_FILTER_PREVIEW_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw invalid();
  const ratio = canvas.width / canvas.height;
  const cropWidth = Math.min(width,height * ratio);
  const cropHeight = Math.min(height,width / ratio);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source,(width - cropWidth) / 2,(height - cropHeight) / 2,cropWidth,cropHeight,
    0,0,canvas.width,canvas.height);
  return canvas;
}

// Works in native WebKit and under kiosk CSP img-src 'self' data:.
// The fallback's addresses are bounded in-memory data strings, never HTTP URLs.
export function rasterFromAdminFilterSource(src, signal) {
  if (signal?.aborted) return Promise.reject(aborted());
  return new Promise((resolve,reject) => {
    const image = new Image();
    const finish = (error, raster) => {
      image.onload = image.onerror = null;
      image.removeAttribute('src');
      signal?.removeEventListener('abort',cancel);
      if (error) reject(error);
      else resolve(raster);
    };
    const cancel = () => finish(aborted());
    image.onload = () => {
      try { finish(null,crop(image,image.naturalWidth,image.naturalHeight)); }
      catch (error) { finish(error); }
    };
    image.onerror = () => finish(invalid());
    signal?.addEventListener('abort',cancel,{once:true});
    image.src = src;
  });
}

export async function readAdminFilterSample(file, signal) {
  if (file.size > ADMIN_FILTER_SAMPLE_MAX_BYTES) throw tooLarge();
  if (!file.size) throw invalid();
  const buffer = await readBlob(file,'readAsArrayBuffer',signal);
  if (signal?.aborted) throw aborted();
  const type = inspectAdminFilterSample(buffer,file.type);
  const blob = new Blob([buffer],{type});
  if (typeof createImageBitmap === 'function') {
    let bitmap;
    try { bitmap = await createImageBitmap(blob); }
    catch { throw invalid(); }
    try {
      if (signal?.aborted) throw aborted();
      return crop(bitmap,bitmap.width,bitmap.height);
    } finally { bitmap.close(); }
  }
  const src = await readBlob(blob,'readAsDataURL',signal);
  return rasterFromAdminFilterSource(src,signal);
}
