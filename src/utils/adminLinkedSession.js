// Only an authenticated Admin session identifier travels in this route. Never put
// gallery capabilities, customer contacts, payment tokens or whole rows in history.
import { paymentReference } from './adminPaymentPresentation.js';

export const sessionDetailHref = id => paymentReference(id) ? '/admin/gallery/' + encodeURIComponent(id) : null;

// null = ordinary session list, '' = malformed detail (do not fetch the entire list).
export function linkedSessionFromPath(pathname = window.location.pathname) {
  if (!pathname.startsWith('/admin/gallery/') || pathname === '/admin/gallery/') return null;
  return paymentReference(pathname.slice('/admin/gallery/'.length).replace(/\/$/, ''));
}

const statusLabels = new Map([
  ['pending','Menunggu'], ['created','Dibuat'], ['paid','Dibayar'], ['active','Berlangsung'],
  ['finalized','Selesai'], ['expired','Kedaluwarsa'], ['cancelled','Dibatalkan'],
]);

export function localSessionImage(value, id, origin) {
  if (typeof value !== 'string' || value.length > 2048 || !paymentReference(id)) return '';
  try {
    const url = new URL(value, origin);
    const prefix = '/files/sessions/' + id + '/';
    if (url.origin !== origin || url.username || url.password || url.search || url.hash || !url.pathname.startsWith(prefix)) return '';
    const rest = url.pathname.slice(prefix.length);
    if (!/^(?:[A-Za-z0-9_-]+\/)?[A-Za-z0-9_-]+\.(?:jpe?g|png|gif|webp)$/i.test(rest)) return '';
    return url.pathname;
  } catch { return ''; }
}

// The existing owner/staff detail API also serves other Admin workflows. Keep
// only fields used by this read-only handoff, not raw payments/messages/audit.
export function linkedSessionView(detail, id, paymentId, origin) {
  const record = detail?.session;
  if (!paymentReference(id) || record?.id !== id ||
      (paymentId && (!paymentReference(paymentId) || !Array.isArray(detail.payments) ||
        !detail.payments.some(row => row?.id === paymentId && row?.sessionId === id)))) throw new Error('Session mismatch');
  if (record.images != null && !Array.isArray(record.images)) throw new Error('Invalid media list');
  const media = new Map();
  let hasUnpreviewable = false;
  const append = (input, preferredLabel) => {
    if (input == null || input === '') return;
    const path = localSessionImage(input, id, origin);
    if (!path) { hasUnpreviewable = true; return; }
    if (media.has(path)) return;
    const filename = path.split('/').pop();
    const original = /^image-(\d+)\./i.exec(filename);
    const label = preferredLabel || (original ? 'Foto asli ' + original[1] : /^live-framed\./.test(filename) ? 'LIVE berbingkai' : 'Media sesi');
    media.set(path, {path, label});
  };
  append(record.finalImage?.url, 'Foto berbingkai');
  append(record.printImage?.url, 'Foto cetak');
  append(record.animatedImage?.url, 'GIF');
  for (const image of record.images || []) append(image, '');
  const date = key => typeof record[key] === 'string' && !Number.isNaN(Date.parse(record[key])) ? record[key] : '';
  return {
    id, shortCode:paymentReference(record.shortCode), status:statusLabels.get(record.status) || 'Tidak diketahui',
    createdAt:date('createdAt'), expiresAt:date('expiresAt'), expired:record.status === 'expired' || (date('expiresAt') && Date.parse(date('expiresAt')) <= Date.now()),
    media:[...media.values()], hasUnpreviewable,
  };
}
