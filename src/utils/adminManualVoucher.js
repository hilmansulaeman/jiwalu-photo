import { dateAtJakartaBoundary, isoDateOnly } from './adminDates.js';

const whole = (raw, label, minimum = 0, optional = false) => {
  const text = String(raw ?? '').trim();
  if (!text && optional) return 0;
  const n = Number(text);
  if (!text || !Number.isSafeInteger(n) || n < minimum) {
    throw new Error(label + (minimum ? ' harus berupa bilangan bulat lebih dari 0.' : ' harus berupa bilangan bulat minimal 0.'));
  }
  return n;
};

export function manualVoucherPayload(form) {
  const code = String(form.code || '').trim().toUpperCase();
  const name = String(form.name || '').trim();
  if (!/^[A-Z0-9_-]{1,32}$/.test(code)) throw new Error('Isi kode dengan 1–32 huruf, angka, tanda hubung, atau garis bawah.');
  if (new TextEncoder().encode(name).length > 80) throw new Error('Nama voucher terlalu panjang (maksimal 80 byte).');
  if (!['fixed','percent'].includes(form.type)) throw new Error('Pilih tipe tunai (Rp) atau diskon (%).');
  const value = whole(form.value, 'Nilai voucher', 1);
  if (form.type === 'percent' && value > 100) throw new Error('Persentase diskon harus antara 1 dan 100%.');
  if ((form.startsAt && !isoDateOnly(form.startsAt)) || (form.endsAt && !isoDateOnly(form.endsAt))) throw new Error('Tanggal berlaku tidak valid.');
  const startsAt = dateAtJakartaBoundary(form.startsAt);
  const endsAt = dateAtJakartaBoundary(form.endsAt, true);
  if (startsAt && endsAt && Date.parse(startsAt) > Date.parse(endsAt)) throw new Error('Tanggal berakhir tidak boleh sebelum tanggal mulai (WIB).');
  return {
    id:form.id || undefined, code, name, type:form.type, value, active:Boolean(form.active),
    minAmount:whole(form.minAmount,'Minimum transaksi',0,true),
    maxDiscount:whole(form.maxDiscount,'Batas diskon',0,true),
    usageLimit:whole(form.usageLimit,'Kuota pemakaian',0,true),
    startsAt, endsAt,
  };
}

export function voucherSaveMatches(record, payload) {
  const sameDate = (a, b) => a == null && b == null || Date.parse(a) === Date.parse(b);
  return Boolean(record && typeof record.id === 'string' && record.id && (!payload.id || record.id === payload.id)
    && record.code === payload.code && record.name === (payload.name || payload.code)
    && ['type','value','minAmount','maxDiscount','usageLimit','active'].every(key => record[key] === payload[key])
    && sameDate(record.startsAt,payload.startsAt) && sameDate(record.endsAt,payload.endsAt));
}
