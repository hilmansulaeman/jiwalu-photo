import { adminPaymentKind } from './adminOverviewMetrics.js';
import { isoDateOnly } from './adminDates.js';
import { localSessionImage, sessionDetailHref } from './adminLinkedSession.js';
import { paymentReference, paymentSource } from './adminPaymentPresentation.js';
import { validateLANGalleryOrigin } from './boothPhotoDelivery.js';
import { getAdminLocalDraft } from './sessionRecovery.js';

export const sessionSupportHref = id => sessionDetailHref(id) ? sessionDetailHref(id) + '?view=recovery' : null;
export const localDraftHref = id => paymentReference(id) ? '/admin/recovery?session=' + encodeURIComponent(id) : null;
export const isSessionSupportSearch = (search = window.location.search) => new URLSearchParams(search).getAll('view').join(',') === 'recovery';

// null = the existing generic Recovery workspace; '' = invalid scoped route.
// An invalid scope must not fall back to the generic latest-draft selection.
export function localDraftFromLocation(path = window.location.pathname, search = window.location.search) {
  if (!/^\/admin\/recovery\/?$/.test(path)) return null;
  const ids = new URLSearchParams(search).getAll('session');
  return ids.length === 0 ? null : ids.length === 1 ? paymentReference(ids[0]) : '';
}

const sessionLabels = new Map([
  ['created','Dibuat'], ['pending','Menunggu'], ['paid','Dibayar'], ['active','Berlangsung'],
  ['finalized','Selesai'], ['expired','Kedaluwarsa'], ['cancelled','Dibatalkan'], ['canceled','Dibatalkan'],
]);
const accepted = new Set(['paid','success','settlement']);
const rejected = new Set(['failed','denied','cancelled','canceled','expired']);
const knownSessionStatus = input => sessionLabels.has(input) ? input : '';

function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(value) || !isoDateOnly(value.slice(0,10))) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function summarizeCheckout(rows,id) {
  if (!Array.isArray(rows) || rows.some(row => !paymentReference(row?.id) || row.sessionId !== id)) {
    return { kind:'unknown', sources:[] };
  }
  if (!rows.length) return { kind:'unrecorded',sources:[] };
  const statuses = rows.map(row => typeof row.status === 'string' ? row.status.trim().toLowerCase() : '');
  const modes = new Map();
  rows.forEach((row,index) => {
    if (accepted.has(statuses[index])) modes.set(adminPaymentKind(row),paymentSource(row));
  });
  // Duplicate IDs mean we can't determine which status is the actual receipt.
  if (new Set(rows.map(row => row.id)).size !== rows.length) return { kind:'unknown',sources:[] };
  if (modes.size) return { kind:'accepted',sources:[...modes.values()] };
  if (statuses.some(status => !rejected.has(status) && status !== 'pending')) return { kind:'unknown',sources:[] };
  return { kind:statuses.includes('pending') ? 'pending' : 'denied',sources:[] };
}

// The key and the URL come from the same authoritative session's final image.
// A strict Wi-Fi batch indicates stored assets, not issuance or HP reachability.
function storedWiFiBatch(record,id,origin) {
  const file = localSessionImage(record.finalImage?.url,id,origin);
  if (!file || typeof record.finalImage?.key !== 'string' || file !== '/files/' + record.finalImage.key) return false;
  const relative = file.slice(('/files/sessions/' + id + '/').length);
  return /^qr-[a-f0-9]{32}\/final-digital\.(jpg|png)$/.test(relative);
}

export function sessionSupportModel(detail,id,origin) {
  const record = detail?.session;
  if (!paymentReference(id) || record?.id !== id || (record.images != null && !Array.isArray(record.images))) {
    throw new Error('Sesi tidak cocok.');
  }
  const status = knownSessionStatus(record.status);
  const recorded = [record.finalImage?.url,record.printImage?.url,record.animatedImage?.url,...(record.images || [])];
  const hasLocalReference = recorded.some(url => !!localSessionImage(url,id,origin));
  const hasAnyReference = recorded.some(Boolean);
  const gallery = status === 'finalized'
    ? storedWiFiBatch(record,id,origin) ? 'wifi-stored' : hasLocalReference ? 'stored' : 'unknown'
    : status && !hasAnyReference ? 'not-stored' : 'unknown';
  return {
    id, shortCode:paymentReference(record.shortCode), status, statusLabel:sessionLabels.get(status) || 'Tidak diketahui',
    checkout:summarizeCheckout(detail.payments,id), gallery,
    createdAt:timestamp(record.createdAt), expiresAt:timestamp(record.expiresAt),
  };
}

export function supportAvailability(session, now = Date.now()) {
  if (session.status === 'expired' || (session.expiresAt !== null && session.expiresAt <= now)) return 'expired';
  if (session.expiresAt === null || session.createdAt === null || session.createdAt >= session.expiresAt || session.createdAt > now) return 'unknown';
  return 'active';
}

export const canOpenLocalDraft = (session,now) => supportAvailability(session,now) === 'active' &&
  session.status === 'paid' && session.checkout.kind === 'accepted' && session.gallery === 'not-stored';

export function reportedLANStatus(data) {
  if (data?.galleryVersion !== 2) return 'unknown';
  if (data.lanGalleryOrigin === '') return 'unavailable';
  return validateLANGalleryOrigin(data.lanGalleryOrigin) ? 'reported' : 'unknown';
}

const MAX_INLINE_IMAGE = 10_900_000;
function localRaster(src) {
  if (typeof src !== 'string' || !src || src.length > MAX_INLINE_IMAGE) return null;
  const header = /^data:image\/(png|jpeg);base64,/.exec(src);
  if (!header || (src.length - header[0].length) % 4 !== 0 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(src.slice(header[0].length))) return null;
  try {
    const bytes = atob(src.slice(header[0].length,header[0].length + 12));
    if (header[1] === 'png' ? !bytes.startsWith('\x89PNG\r\n\x1a\n') : !bytes.startsWith('\xff\xd8\xff')) return null;
  } catch { return null; }
  return { src, extension:header[1] === 'png' ? 'png' : 'jpg' };
}

function exactDraftAssets(session,now) {
  const draft = getAdminLocalDraft(session.id);
  if (!draft) return { kind:'missing' };
  const created = timestamp(draft.createdAt), updated = timestamp(draft.updatedAt ?? draft.createdAt);
  if (!draft.sameRecord || created === null || updated === null ||
      created < session.createdAt || updated < created || updated > now || updated >= session.expiresAt) return { kind:'invalid' };
  const assets = [...new Set(draft.images)].map(localRaster).filter(Boolean);
  return assets.length ? { kind:'candidate',assets } : { kind:'invalid' };
}

function decodesImage(src,signal) {
  return new Promise(resolve => {
    const image = new Image();
    const finish = result => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      image.onload = image.onerror = null;
      resolve(result);
    };
    const stop = () => { finish(false); image.removeAttribute('src'); };
    const timer = setTimeout(stop,3000);
    signal.addEventListener('abort',stop,{once:true});
    if (signal.aborted) { stop(); return; }
    image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0);
    image.onerror = () => finish(false);
    image.src = src;
  });
}

export async function readExactLocalDraft(session,signal,showAsset=false) {
  if (signal.aborted || !canOpenLocalDraft(session)) return { kind:'locked' };
  let draft;
  try { draft = exactDraftAssets(session,Date.now()); }
  catch { return { kind:'unreadable' }; }
  if (draft.kind !== 'candidate') return draft;
  for (const asset of draft.assets) {
    if (await decodesImage(asset.src,signal)) {
      if (!signal.aborted && isExactLocalDraftAsset(session,asset)) return showAsset ? { kind:'ready',asset } : { kind:'ready' };
      return { kind:'invalid' };
    }
    if (signal.aborted) return { kind:'locked' };
  }
  return { kind:'invalid' };
}

export function isExactLocalDraftAsset(session,asset,now=Date.now()) {
  if (!asset || !canOpenLocalDraft(session,now)) return false;
  try { return !!exactDraftAssets(session,now).assets?.some(row => row.src === asset.src); }
  catch { return false; }
}
