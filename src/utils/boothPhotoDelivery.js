import { getPublicGalleryBaseUrl } from './kioskConfig.js';
import { isSessionGifData } from './sessionGifSampler.js';

const MAX_GALLERY_ARTIFACT = 10_900_000; // JPEG data URL beneath the backend's 8 MiB decoded limit
const MAX_GALLERY_COPY = 2_600_000;
const COPY_SIDE = 1600;
const INLINE_IMAGE = /^data:image\/(?:jpeg|png);base64,/i;

function readPhoto(src, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const image = new Image();
    const clear = () => {
      signal.removeEventListener('abort', abort);
      image.onload = image.onerror = null;
    };
    const abort = () => {
      clear();
      image.removeAttribute('src');
      reject(signal.reason);
    };
    image.onload = () => { clear(); resolve(image); };
    image.onerror = () => { clear(); reject(new Error('Salah satu pose tidak dapat dibaca.')); };
    signal.addEventListener('abort', abort, { once: true });
    image.src = src;
  });
}

async function makeGalleryCopy(src, signal) {
  if (typeof src !== 'string' || !src) throw new Error('Salah satu pose belum tersedia.');
  if (INLINE_IMAGE.test(src) && src.length <= MAX_GALLERY_COPY) return src;
  if (!INLINE_IMAGE.test(src)) {
    const url = new URL(src, window.location.href);
    if (url.origin !== window.location.origin || !['http:', 'https:'].includes(url.protocol)) {
      throw new Error('Salah satu pose tidak tersedia sebagai file booth lokal. Unduh hasil di perangkat ini.');
    }
  }
  const image = await readPhoto(src, signal);
  signal.throwIfAborted();
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('Ukuran salah satu pose tidak valid.');
  const scale = Math.min(1, COPY_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  try {
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Browser belum bisa membuat salinan pose.');
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [.88, .74, .58]) {
      const copy = canvas.toDataURL('image/jpeg', quality);
      if (INLINE_IMAGE.test(copy) && copy.length <= MAX_GALLERY_COPY) return copy;
    }
    throw new Error('Salinan salah satu pose terlalu besar untuk galeri.');
  } finally {
    canvas.width = canvas.height = 1;
  }
}

export function boothResultLink(id) {
  const configured = getPublicGalleryBaseUrl();
  let base = new URL(window.location.href);
  base.pathname = '/';
  if (!['http:', 'https:'].includes(base.protocol)) return { url: '', loopback: false };
  try {
    const candidate = new URL(configured);
    if (['http:', 'https:'].includes(candidate.protocol) && !candidate.username && !candidate.password &&
        !candidate.search && !candidate.hash) base = candidate;
  } catch { /* keep the booth's own address */ }
  const host = base.hostname.replace(/\.$/, '').toLowerCase();
  const loopback = host === 'localhost' || host.endsWith('.localhost') || host.startsWith('127.') ||
    host === '[::1]' || host === '[::]' || host.startsWith('[::ffff:7f') || host === '0.0.0.0';
  // Assign the path to the validated origin so multiple leading slashes
  // in a configured base cannot be reinterpreted as a new authority.
  base.pathname = base.pathname.replace(/\/+$/, '') + '/gallery/' + encodeURIComponent(id);
  base.search = '';
  base.hash = '';
  return { url: base.href, loopback };
}

export function validateLANGalleryOrigin(value) {
  try {
    const url = new URL(value);
    const octets = url.hostname.split('.').map(Number);
    const privateIPv4 = octets.length === 4 && (octets[0] === 10 ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168));
    return privateIPv4 && url.protocol === 'http:' && Number(url.port) >= 1024 &&
      url.pathname === '/' && !url.username && !url.password && !url.hash && !url.search && value === url.origin ?
      url.origin : '';
  } catch { return ''; }
}

export async function readLANGalleryOrigin(signal) {
  const response=await fetch('/health',{mode:'same-origin',credentials:'omit',redirect:'error',cache:'no-store',signal});
  if (!response.ok) return '';
  const data=(await response.json())?.data;
  return data?.galleryVersion === 2 ? validateLANGalleryOrigin(data.lanGalleryOrigin) : '';
}

export async function saveLANGalleryResult({ session, artifact, photos, animatedImage = '', liveImage = '', qrDeliveryId, origin, signal }) {
  if (!session?.id || !session.customerToken || !/^[a-f0-9]{32}$/.test(qrDeliveryId) || !validateLANGalleryOrigin(origin)) {
    throw new Error('Sesi QR Wi‑Fi tidak tersedia.');
  }
  if (!INLINE_IMAGE.test(artifact.src) || artifact.src.length > MAX_GALLERY_ARTIFACT) {
    throw new Error('Hasil terlalu besar untuk QR. Unduh hasil langsung.');
  }
  if ((animatedImage && !isSessionGifData(animatedImage)) || (liveImage && !isSessionGifData(liveImage))) {
    throw new Error('File gerak tidak dapat dimasukkan ke galeri.');
  }
  const images=[];
  for (const photo of photos) {
    signal.throwIfAborted();
    images.push(await makeGalleryCopy(photo.src,signal));
  }
  const payload=JSON.stringify({
    qrDeliveryId, layoutId:artifact.layoutId, paperSize:artifact.outputMeta.paperSizeId || artifact.paperSizeId,
    frameId:artifact.frameId, finalImage:artifact.src, images,
    ...(animatedImage ? {animatedImage} : {}), ...(liveImage ? {liveImage} : {}),
  });
  if (payload.length > 39 * 1024 * 1024) throw new Error('Hasil terlalu besar untuk QR. Unduh hasil langsung.');
  const response=await fetch('/api/sessions/'+encodeURIComponent(session.id)+'/finalize',{
    method:'POST',mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-store',signal,
    headers:{'Content-Type':'application/json','X-Session-Token':session.customerToken},
    body:payload,
  });
  signal.throwIfAborted();
  if (!response.ok) {
    if ([401,403,409,410].includes(response.status)) throw new Error('Sesi ini tidak dapat membuat QR. Unduh hasil di Mac.');
    throw new Error('Galeri belum berhasil disimpan.');
  }
  const saved=(await response.json())?.data;
  signal.throwIfAborted();
  let target;
  try { target = new URL(saved?.guestUrl); } catch { /* read-only target not issued */ }
  const prefix='/g/'+encodeURIComponent(session.id)+'/';
  if (saved?.galleryVersion !== 2 || saved.sessionId !== session.id || saved.status !== 'finalized' ||
      !target || target.origin !== origin || target.search || target.hash || target.username || target.password ||
      !target.pathname.startsWith(prefix) || !/^[a-zA-Z0-9_-]{43}$/.test(target.pathname.slice(prefix.length)) ||
      !saved.finalImage?.url || Boolean(saved.animatedImage?.url)!==Boolean(animatedImage) ||
      Boolean(saved.liveImage?.url)!==Boolean(liveImage) || !Array.isArray(saved.images) ||
      saved.images.length !== photos.length + 1 + Number(Boolean(animatedImage)) + Number(Boolean(liveImage))) {
    throw new Error('QR belum bisa diverifikasi. Unduh hasil di Mac atau coba lagi.');
  }
  return {url:target.href};
}

export async function saveBoothPhotoResult({ session, artifact, photos, animatedImage = '', signal }) {
  if (!session?.id || !session.customerToken || !boothResultLink(session.id).url) {
    throw new Error('Sesi galeri tidak tersedia. Unduh hasil di perangkat ini.');
  }
  if (!INLINE_IMAGE.test(artifact.src) || artifact.src.length > MAX_GALLERY_ARTIFACT) {
    throw new Error('Hasil terlalu besar untuk galeri. Cetak atau unduh hasil langsung.');
  }
  if (animatedImage && !isSessionGifData(animatedImage)) throw new Error('GIF tidak bisa disertakan ke galeri. Unduh GIF di perangkat ini.');
  const images = [];
  for (const photo of photos) {
    signal.throwIfAborted();
    images.push(await makeGalleryCopy(photo.src, signal));
  }
  // Do not let an override in browser settings redirect a booth's photos
  // to a different backend. Only the existing owner-token local route is used.
  const response = await fetch('/api/sessions/' + encodeURIComponent(session.id) + '/finalize', {
    method: 'POST',
    mode: 'same-origin',
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    signal,
    headers: { 'Content-Type': 'application/json', 'X-Session-Token': session.customerToken },
    body: JSON.stringify({
      layoutId: artifact.layoutId,
      paperSize: artifact.outputMeta.paperSizeId || artifact.paperSizeId,
      frameId: artifact.frameId,
      finalImage: artifact.src,
      ...(animatedImage ? { animatedImage } : {}),
      images,
    }),
  });
  signal.throwIfAborted();
  if (!response.ok) {
    if ([401, 403, 410].includes(response.status)) throw new Error('Sesi galeri tidak aktif. Unduh hasil di perangkat ini.');
    if (response.status === 413) throw new Error('Hasil terlalu besar untuk galeri. Unduh hasil di perangkat ini.');
    throw new Error('Galeri belum berhasil disimpan.');
  }
  const payload = await response.json();
  signal.throwIfAborted();
  const saved = payload?.data;
  if (animatedImage && (!saved?.animatedImage?.url || !Array.isArray(saved.images) || !saved.images.includes(saved.animatedImage.url))) {
    throw new Error('Galeri belum mengonfirmasi GIF. GIF tetap bisa diunduh di perangkat ini.');
  }
  if (!saved?.finalImage?.url || !Array.isArray(saved.images) || saved.images.length !== photos.length + (animatedImage ? 2 : 1)) {
    throw new Error('Galeri belum mengonfirmasi semua pose. Hasil masih bisa diunduh di perangkat ini.');
  }
  return boothResultLink(session.id);
}
