import { isoDateOnly } from './adminDates.js';
import { adminPaymentKind } from './adminOverviewMetrics.js';

const IDR = new Intl.NumberFormat('id-ID', {style:'currency',currency:'IDR',maximumFractionDigits:0});
const WIB = new Intl.DateTimeFormat('id-ID', {
  timeZone:'Asia/Jakarta', day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:false,
});

const acceptedStatuses = [
  ['pending','Menunggu','attention'], ['paid','Dibayar','positive'], ['success','Berhasil','positive'],
  ['failed','Gagal','negative'], ['expired','Kedaluwarsa','negative'], ['cancelled','Dibatalkan','negative'],
];
// Keep statuses separate here: the list endpoint matches one stored status exactly.
export const adminPaymentStatuses = [['','Semua status'], ...acceptedStatuses.map(([code,label]) => [code,label])];
const displayStatuses = new Map(acceptedStatuses.map(([code,label,tone]) => [code,{label,tone}]));
displayStatuses.set('settlement',displayStatuses.get('paid'));
displayStatuses.set('canceled',displayStatuses.get('cancelled'));

const sourceLabels = {
  simulation:{label:'Simulasi',note:'Pembayaran uji, bukan dana yang masuk.'},
  free:{label:'Gratis',note:'Tidak ada pembayaran yang ditagih.'},
  gateway:{label:'Gateway tercatat',note:'Jenis gateway tercatat. Lingkungan pembayaran dan pencairan belum terverifikasi.'},
  unverified:{label:'Sumber belum terverifikasi',note:'Catatan ini belum cukup untuk menentukan sumber pembayaran.'},
};

export const paymentStatus = value => displayStatuses.get(typeof value === 'string' ? value.trim().toLowerCase() : '') ||
  {label:'Tidak diketahui',tone:'neutral'};
export const paymentSource = row => sourceLabels[adminPaymentKind(row || {})];
export const paymentReference = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : '';
export const paymentAmount = (value, currency) => currency === 'IDR' && Number.isSafeInteger(value) && value >= 0 ? value : null;
export const formatPaymentAmount = (value, currency) => {
  const amount = paymentAmount(value,currency);
  return amount === null ? '—' : IDR.format(amount);
};

function paymentInstant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  if (!isoDateOnly(value.slice(0,10))) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}
export const formatPaymentWib = value => {
  const date = paymentInstant(value);
  return date === null ? '—' : WIB.format(date).replace(/ pukul /,' · ') + ' WIB';
};
export const paymentEventLabel = event => event === 'payment.created' ? 'Pembayaran dibuat'
  : event === 'payment.webhook' ? 'Pembaruan status' : 'Kejadian pembayaran';

export const adminPaymentExportColumns = [
  {key:'id',label:'ID pembayaran'}, {key:'sessionId',label:'ID sesi'},
  {key:'provider',label:'Provider'}, {key:'source',label:'Sumber tercatat',value:row => paymentSource(row).label},
  {key:'originalAmount',label:'Harga awal'}, {key:'discountAmount',label:'Potongan'}, {key:'amount',label:'Nominal akhir'}, {key:'currency',label:'Mata uang'},
  {key:'voucher',label:'Voucher',value:row=>paymentVoucher(row).label},
  {key:'frame',label:'Frame',value:row=>paymentFrame(row).label},
  {key:'status',label:'Status'}, {key:'createdAt',label:'Dicatat (WIB)',value:row => formatPaymentWib(row.createdAt)},
];

/** Validate the scoped response and extract only fields needed for the timeline. */
export function readPaymentTimeline(data,payment) {
  const paymentId = paymentReference(payment?.id);
  const sessionId = paymentReference(payment?.sessionId);
  if (!paymentId || !Array.isArray(data)) throw new Error('Riwayat tidak valid.');
  const seen = new Set();
  const timeline = [];
  for (const log of data) {
    if (!log || !paymentReference(log.id) || log.paymentId !== paymentId ||
      (sessionId && log.sessionId !== sessionId)) throw new Error('Riwayat tidak cocok.');
    if (seen.has(log.id)) continue;
    seen.add(log.id);
    timeline.push({
      id:log.id, event:paymentEventLabel(log.event),
      previous:log.statusBefore ? paymentStatus(log.statusBefore).label : '',
      current:log.statusAfter ? paymentStatus(log.statusAfter).label : '',
      createdAt:typeof log.createdAt === 'string' ? log.createdAt : '',
      millis:paymentInstant(log.createdAt)?.getTime() ?? Infinity,
    });
  }
  return timeline.sort((a,b) => a.millis - b.millis);
}

const unavailableReference = { label:'Tidak tercatat',detail:'Tidak tercatat' };
export function paymentVoucher(row) {
  const stored = row?.voucher;
  if (stored?.state === 'none') return {label:'Tidak pakai',detail:'Tidak pakai voucher'};
  const legacyId = paymentReference(row?.voucherId);
  if (stored?.state !== 'used' && !legacyId) return unavailableReference;
  const id = paymentReference(stored?.id) || legacyId;
  const code = typeof stored?.code === 'string' && /^[A-Z0-9_-]{1,32}$/.test(stored.code) ? stored.code : '';
  return {label:code || id || 'Dipakai',detail:code || (id ? 'ID tercatat: ' + id : 'Voucher dipakai; kode tidak ditampilkan.'),id};
}

export function paymentFrame(row) {
  const id = paymentReference(row?.frame?.id);
  if (!id) return unavailableReference;
  const name = typeof row.frame.name === 'string' && row.frame.name.length <= 160 ? row.frame.name.trim() : '';
  return {label:name || id,detail:name || 'ID tercatat: ' + id,id:name ? id : ''};
}
