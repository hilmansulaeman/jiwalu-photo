const DAY = 86_400_000;
const KINDS = ['gateway', 'simulation', 'unverified', 'free'];
const CONFIRMED = new Set(['paid', 'settlement', 'success']);
const DEMO_PROVIDERS = new Set(['qris-simulation', 'dummy', 'demo', 'simulation', 'sandbox', 'test']);
const GATEWAY_PROVIDERS = new Set(['midtrans', 'midtrans-qris']);
const timeZone = 'Asia/Jakarta';

const dateParts = new Intl.DateTimeFormat('en-GB', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
});
const shortDate = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', month: 'short', day: 'numeric' });

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function timestamp(value) {
  if (value instanceof Date) return value.getTime();
  const iso = clean(value);
  if (!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(iso)) return NaN;
  return dayNumber(iso.slice(0, 10)) !== null ? Date.parse(iso) : NaN;
}

function dateKey(day) {
  return new Date(day * DAY).toISOString().slice(0, 10);
}

function dayNumber(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < '0001-01-01') return null;
  const n = Date.parse(day + 'T00:00:00Z') / DAY;
  return Number.isFinite(n) && dateKey(n) === day ? n : null;
}

function jakartaDay(instant) {
  const parts = Object.fromEntries(dateParts.formatToParts(instant).map(({ type, value }) => [type, value]));
  return dayNumber(parts.year.padStart(4, '0') + '-' + parts.month + '-' + parts.day);
}

export function defaultOverviewRange(now = new Date(), days = 28) {
  const today = jakartaDay(now);
  return { from: dateKey(today - days + 1), to: dateKey(today) };
}

export function checkOverviewRange(range, now = new Date()) {
  const from = dayNumber(range.from);
  const to = dayNumber(range.to);
  if (from === null || to === null || from > to) return 'Isi tanggal mulai dan selesai yang valid, dengan urutan yang benar.';
  if (to > jakartaDay(now)) return 'Tanggal selesai tidak boleh melewati hari ini (WIB).';
  return '';
}

function uniqueRows(rows) {
  const byId = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = clean(row?.id);
    if (!id) continue;
    const old = byId.get(id);
    const version = timestamp(row.updatedAt ?? row.updated_at ?? row.createdAt ?? row.created_at);
    const oldVersion = timestamp(old?.updatedAt ?? old?.updated_at ?? old?.createdAt ?? old?.created_at);
    if (!old || (Number.isFinite(version) && (!Number.isFinite(oldVersion) || version > oldVersion))) byId.set(id, row);
  }
  return byId;
}

export function adminPaymentKind(payment) {
  const provider = clean(payment.provider).toLowerCase();
  if (DEMO_PROVIDERS.has(provider)) return 'simulation';
  if (provider === 'free' && payment.amount === 0) return 'free';
  if (GATEWAY_PROVIDERS.has(provider)) return 'gateway';
  return 'unverified';
}

function emptyPayments() {
  return Object.fromEntries(KINDS.map((kind) => [kind, { count: 0, amount: 0, missingAmount: 0 }]));
}

export function measureAdminOverview({ sessions, payments, paymentSessions, sourceErrors = [], query = '', range, now = new Date() }) {
  const errors = new Set(Array.isArray(sourceErrors) ? sourceErrors : []);
  const sessionsReady = Array.isArray(sessions) && !errors.has('sessions');
  const paymentsReady = Array.isArray(payments) && !errors.has('payments');
  const summary = {
    sessionsReady, paymentsReady, sessionsCreated: 0, sessionsFinalized: 0,
    recentFinalized: [], reportRows: [], successfulPayments: 0, paymentsByKind: emptyPayments(), periods: [], paymentTrend: [],
  };

  const selectedRange = range ?? defaultOverviewRange(now);
  if (checkOverviewRange(selectedRange, now)) return summary;
  const start = dayNumber(selectedRange.from);
  const end = dayNumber(selectedRange.to);
  const days = end - start + 1;
  const step = days < 8 ? 1 : Math.ceil(days / 56) * 7;
  // Daily points for usual viewing windows; cap arbitrary custom ranges.
  const trendStep = days <= 90 ? 1 : step;
  for (let day = start; day <= end; day += trendStep) {
    const a = shortDate.format(day * DAY), b = shortDate.format(Math.min(end, day + trendStep - 1) * DAY);
    summary.paymentTrend.push({ key: dateKey(day), label: a === b ? a : a + ' – ' + b, payments: emptyPayments() });
  }
  for (let day = start; day <= end; day += step) {
    const from = shortDate.format(day * DAY);
    const stop = Math.min(end, day + step - 1);
    const to = shortDate.format(stop * DAY);
    summary.periods.push({ key: dateKey(day), label: day === stop ? from : from + ' – ' + to, created: 0, finalized: 0, payments: emptyPayments() });
  }

  const bySession = uniqueRows(sessionsReady ? sessions : []);
  const search = clean(query).toLowerCase();
  const matches = (id, row) => !search || [id, row?.shortCode ?? row?.short_code].some((value) => clean(value).toLowerCase().includes(search));
  const findPeriod = (record, buckets = summary.periods, width = step) => {
    const at = timestamp(record?.createdAt ?? record?.created_at);
    if (!Number.isFinite(at) || at > now.getTime()) return null;
    const day = jakartaDay(at);
    if (day < start || day > end) return null;
    return buckets[Math.floor((day - start) / width)] ?? null;
  };

  const finalized = [];
  for (const [id, session] of bySession) {
    const period = findPeriod(session);
    if (!period || !matches(id, session)) continue;
    summary.sessionsCreated += 1;
    period.created += 1;
    if (clean(session.status).toLowerCase() === 'finalized') {
      summary.sessionsFinalized += 1;
      period.finalized += 1;
      finalized.push({ id, code: clean(session.shortCode ?? session.short_code) || id,
        createdAt: timestamp(session.createdAt ?? session.created_at) });
    }
  }

  summary.recentFinalized = finalized.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
    .slice(0, 5).map((entry) => ({ ...entry, createdAt: new Date(entry.createdAt).toISOString() }));

  const lookup=paymentSessions===undefined?bySession:uniqueRows(paymentSessions);
  for (const [, payment] of uniqueRows(paymentsReady ? payments : [])) {
    const sessionId = clean(payment.sessionId ?? payment.session_id);
    if (!matches(sessionId, lookup.get(sessionId))) continue;
    const period = findPeriod(payment);
    if (!period) continue;
    const status = clean(payment.status).toLowerCase();
    const confirmed = CONFIRMED.has(status);
    const kind = adminPaymentKind(payment);
    if (selectedRange.mode && selectedRange.mode !== kind) continue;
    if (selectedRange.status && (selectedRange.status === 'confirmed' ? !confirmed :
      selectedRange.status !== (status === 'canceled' ? 'cancelled' : status))) continue;
    const validAmount = Number.isSafeInteger(payment.amount) && payment.amount >= 0;
    const recognizedAmount = confirmed && validAmount && payment.currency === 'IDR' ? payment.amount : null;
    summary.reportRows.push({id: clean(payment.id),sessionId,kind,status,
      time: timestamp(payment.createdAt ?? payment.created_at),currency:clean(payment.currency),
      amount:validAmount ? payment.amount : null,recognizedAmount});
    if (!confirmed) continue;
    const total = summary.paymentsByKind[kind];
    const bucket = period.payments[kind];
    total.count += 1;
    bucket.count += 1;
    const trend = findPeriod(payment,summary.paymentTrend,trendStep).payments[kind];
    summary.successfulPayments += 1;
    trend.count += 1;
    if (payment.currency === 'IDR' && Number.isSafeInteger(payment.amount) && payment.amount >= 0) {
      trend.amount += payment.amount;
      total.amount += payment.amount;
      bucket.amount += payment.amount;
    } else {
      trend.missingAmount += 1;
      total.missingAmount += 1;
      bucket.missingAmount += 1;
    }
  }
  summary.reportRows.sort((a,b)=>b.time-a.time || a.id.localeCompare(b.id));
  return summary;
}
