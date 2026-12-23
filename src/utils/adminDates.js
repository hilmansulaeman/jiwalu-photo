// Device timezone must never change Jiwalu admin date-only values.
const jakartaDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Asia/Jakarta', year:'numeric', month:'2-digit', day:'2-digit',
});

export function isoDateOnly(raw = '') {
  const text = String(raw ?? '').trim();
  let iso = text;
  const local = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(text);
  if (local) iso = [local[3],local[2],local[1]].join('-');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso < '0001-01-01') return '';
  const utc = Date.parse(iso + 'T00:00:00.000Z');
  return Number.isFinite(utc) && new Date(utc).toISOString().slice(0, 10) === iso ? iso : '';
}

export function displayDateForAdmin(value) {
  const iso = isoDateOnly(value);
  return iso ? iso.split('-').reverse().join('/') : '';
}

export function getJakartaDate(timestamp = new Date()) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = Object.fromEntries(jakartaDateFormat.formatToParts(date).map(part => [part.type,part.value]));
  return `${parts.year.padStart(4,'0')}-${parts.month}-${parts.day}`;
}

export function dateAtLocalNoon(value) {
  const iso = isoDateOnly(value);
  if (!iso) return undefined;
  const [yr,month,day] = iso.split('-').map(Number);
  const date = new Date(0);
  date.setFullYear(yr,month-1,day);
  date.setHours(12,0,0,0);
  return date;
}

export function dateOnlyFromLocal(date) {
  if (!date || !Number.isFinite(date.getTime())) return '';
  const parts = [String(date.getFullYear()).padStart(4,'0'), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')];
  return isoDateOnly(parts.join('-'));
}

export function dateAtJakartaBoundary(value, end = false) {
  const iso = isoDateOnly(value);
  if (!iso) return null;
  const time = end ? '23:59:59.999' : '00:00:00.000';
  const timestamp = Date.parse(`${iso}T${time}+07:00`);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}
