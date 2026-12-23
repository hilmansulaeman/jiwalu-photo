// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AdminOverview from '../src/components/AdminOverview.jsx';
import { checkOverviewRange, defaultOverviewRange, measureAdminOverview } from '../src/utils/adminOverviewMetrics.js';

const now = new Date('2026-12-19T18:00:00Z'); // 01.00 WIB, 20 December
const date = '2026-12-19T17:15:00Z'; // 00.15 WIB, 20 December
const old = {
  id: 'outside', shortCode: 'OLD', status: 'finalized', createdAt: '2026-10-25T17:00:00Z',
  images: ['fixture-original.jpg', 'fixture-frame.jpg', 'fixture.gif'],
  totalPrice: 40000,
};
const current = { id: 'current', shortCode: 'FRESH', status: 'finalized', createdAt: date };
const sessionWithNoReceipt = { id: 'no-payment', shortCode: 'CODE-321', status: 'finalized', createdAt: date };
const payment = (id, changes = {}) => ({ id, sessionId: 'current', provider: 'midtrans', currency: 'IDR', status: 'paid', amount: 20000, createdAt: date, ...changes });

describe('Admin Analytics record semantics', () => {
  it('does not clamp the decisive 55-day-old fixture into the current window or count its media as prints', () => {
    const result = measureAdminOverview({ now, sessions: [old], payments: [
      payment('outside-order', { sessionId: old.id, provider: 'dummy', amount: 40000, createdAt: old.createdAt }),
    ] });
    expect(result.sessionsCreated).toBe(0);
    expect(result.sessionsFinalized).toBe(0);
    expect(result.successfulPayments).toBe(0);
    expect(result.paymentsByKind.simulation.amount).toBe(0);
    expect(result.periods).toHaveLength(4);
    expect(result.periods.every((period) => period.created === 0 && period.payments.simulation.count === 0)).toBe(true);
  });

  it('honors inclusive dates in WIB, but never future times, missing times or impossible dates', () => {
    const range = { from: '2026-12-20', to: '2026-12-20' };
    const dates = ['2026-12-19T16:59:59Z', '2026-12-19T17:00:00Z', date, now.toISOString(),
      '2026-12-19T18:00:00.001Z', '2026-02-30T17:00:00Z', '2026-12-20T00:30:00', null];
    const result = measureAdminOverview({
      now, range,
      sessions: dates.map((createdAt, index) => ({ id: 's' + index, status: 'finalized', createdAt })),
      payments: dates.map((createdAt, index) => payment('p' + index, { createdAt })),
    });
    expect(defaultOverviewRange(now)).toEqual({ from: '2026-11-23', to: '2026-12-20' });
    expect(result.periods).toHaveLength(1);
    expect(result.sessionsCreated).toBe(3);
    expect(result.successfulPayments).toBe(3);
    expect(checkOverviewRange({ from: '2026-12-21', to: '2026-12-21' }, now)).toMatch(/hari ini/);
    expect(checkOverviewRange({ from: '2026-02-30', to: '2026-12-12' }, now)).toMatch(/valid/);
  });

  it('counts saved payments by ID and status, not by completed session nor invented amounts', () => {
    const result = measureAdminOverview({ now, sessions: [current, sessionWithNoReceipt], payments: [
      payment('gateway1'),
      payment('gateway2', { amount: 23000, provider: 'midtrans-qris', status: 'settlement' }),
      payment('demo1', { provider: 'qris-simulation', amount: 40000 }),
      payment('demo1', { provider: 'qris-simulation', amount: 40000 }),
      payment('free1', { provider: 'free', amount: 0 }),
      payment('other1', { provider: 'legacy', amount: 27000, status: 'success' }),
      payment('other2', { provider: 'legacy', amount: 10000, currency: 'USD' }),
      payment('pending', { amount: 100000, status: 'pending' }),
      payment('latest', { status: 'paid', updatedAt: '2026-12-19T17:45:00Z' }),
      payment('latest', { status: 'refunded', updatedAt: '2026-12-19T17:46:00Z' }),
    ] });
    expect(result.sessionsFinalized).toBe(2);
    expect(result.successfulPayments).toBe(6);
    expect(result.paymentsByKind.gateway).toEqual({ count: 2, amount: 43000, missingAmount: 0 });
    expect(result.paymentsByKind.simulation).toEqual({ count: 1, amount: 40000, missingAmount: 0 });
    expect(result.paymentsByKind.free).toEqual({ count: 1, amount: 0, missingAmount: 0 });
    expect(result.paymentsByKind.unverified).toEqual({ count: 2, amount: 27000, missingAmount: 1 });
  });

  it('lists at most five newest server-finalized records without inferring failures or exposing row details', () => {
    const finals = Array.from({ length: 7 }, (_, i) => ({
      id: 'saved-' + i, shortCode: 'CODE-' + i, status: 'finalized',
      createdAt: new Date(Date.parse(date) + i * 60000).toISOString(),
      email: 'not-a-list-column@example.invalid', downloadUrl: 'https://private.example.invalid/',
    }));
    const masqueraders = ['paid', 'created', 'expired', 'unknown'].map((status) => ({
      id: status, shortCode: 'OTHER-' + status, status, createdAt: date,
      images: ['not-evidence.jpg'],
    }));
    const result = measureAdminOverview({ now, sessions: [...finals, ...masqueraders], payments: [] });
    expect(result.sessionsCreated).toBe(11);
    expect(result.sessionsFinalized).toBe(7);
    expect(result.recentFinalized).toEqual([6, 5, 4, 3, 2].map(i => ({
      id: finals[i].id, code: finals[i].shortCode, createdAt: finals[i].createdAt,
    })));
    expect(measureAdminOverview({ now, sessions: finals, payments: [], query: 'CODE-3' }).recentFinalized.map(row => row.code)).toEqual(['CODE-3']);
    expect(measureAdminOverview({ now, sessions: finals, payments: [], sourceErrors: ['sessions'] }).recentFinalized).toEqual([]);
  });

  it('filters sessions and independent payments by ID and short code only', () => {
    const input = {
      now, sessions: [{ ...current, email: 'private-test@example.invalid' }, sessionWithNoReceipt],
      payments: [payment('g'), payment('d', { sessionId: 'unjoined', provider: 'dummy' })],
    };
    expect(measureAdminOverview({ ...input, query: ' fresh ' })).toMatchObject({ sessionsCreated: 1, successfulPayments: 1 });
    expect(measureAdminOverview({ ...input, query: 'UNJOINED' })).toMatchObject({ sessionsCreated: 0, successfulPayments: 1 });
    expect(measureAdminOverview({ ...input, query: '321' })).toMatchObject({ sessionsCreated: 1, successfulPayments: 0 });
    expect(measureAdminOverview({ ...input, query: 'private-test' })).toMatchObject({ sessionsCreated: 0, successfulPayments: 0 });
  });

  it('marks unavailable sources independently and ignores stale rows on refresh error', () => {
    const sessions = [current];
    const payments = [payment('p')];
    expect(measureAdminOverview({ now, sessions, payments, sourceErrors: ['payments'] }))
      .toMatchObject({ sessionsReady: true, paymentsReady: false, sessionsCreated: 1, successfulPayments: 0 });
    expect(measureAdminOverview({ now, sessions, payments, sourceErrors: ['sessions'], query: 'current' }))
      .toMatchObject({ sessionsReady: false, paymentsReady: true, sessionsCreated: 0, successfulPayments: 1 });
    expect(measureAdminOverview({ now, sessions: [], payments: [] }))
      .toMatchObject({ sessionsReady: true, paymentsReady: true, sessionsCreated: 0, successfulPayments: 0 });
  });
});

let root;
let host;
async function mount(props) {
  if (!root) {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  await act(async () => root.render(<AdminOverview now={now} {...props} />));
}

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove();
  root = host = null;
  vi.unstubAllGlobals();
});

function paymentCount() {
  return [...host.querySelectorAll('details p')].find(element => element.textContent.startsWith('Pembayaran tercatat berhasil:')).querySelector('strong').textContent;
}

function details(label) {
  return [...host.querySelectorAll('summary')].find(element => element.textContent.trim() === label).parentElement;
}

function cardValue(label) {
  const heading = [...host.querySelectorAll('.admin-dashboard-overview-metrics dt,[data-ledger-source]')]
    .find(element => element.textContent === label);
  return (heading.closest('tr')?.querySelector('[data-ledger-amount]') ??
    heading.nextElementSibling).textContent;
}

async function fillInput(input, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function setInput(type, value) {
  return fillInput(host.querySelector('input[type="' + type + '"]'), value);
}

async function setDateField(id, value) {
  return fillInput(host.querySelector('#overview-' + id), value);
}

async function action(label) {
  const button = [...host.querySelectorAll('button')].find((element) => element.textContent.trim() === label);
  await act(async () => button.click());
}

describe('Admin Analytics user controls', () => {
  it('shows no fictional rating, prints, projects, revenue or current-date sales from the decisive old fixture', async () => {
    await mount({ sessions: [old], payments: [payment('outdated', { provider: 'dummy', amount: 40000, createdAt: old.createdAt })] });
    expect(host.textContent).not.toMatch(/Proyek A|Proyek B|RATING RATA-RATA|SALINAN DICETAK|TOTAL PENDAPATAN|40\.000/);
    expect(host.textContent).toContain('Filter proyek belum tersedia');
    expect(host.textContent).toContain('bukan unduhan di booth, akses QR, atau bukti cetak');
    expect(host.textContent).toContain('Tidak ada galeri tercatat untuk pilihan ini.');
    expect(host.textContent).toContain('Tidak ada sesi yang cocok');
    expect(cardValue('Sesi dibuat')).toBe('0');
    expect(paymentCount()).toBe('0');
  });

  it('applies date and typed session query, rejects invalid ranges, and resets', async () => {
    await mount({ sessions: [current, sessionWithNoReceipt, old], payments: [
      payment('sim', { provider: 'dummy', amount: 40000, sessionId: old.id, createdAt: old.createdAt }),
      payment('real'),
    ] });
    expect(cardValue('Sesi dibuat')).toBe('2');
    expect(paymentCount()).toBe('1');

    expect(details('Filter periode dan sesi').open).toBe(false);
    await act(async () => details('Filter periode dan sesi').querySelector('summary').click());
    expect(details('Filter periode dan sesi').open).toBe(true);
    await setInput('search', 'CODE-321');
    await action('Terapkan filter');
    expect(cardValue('Sesi dibuat')).toBe('1');
    expect(paymentCount()).toBe('0');

    await setInput('search', 'old');
    await setDateField('from', '26/10/2026');
    await setDateField('to', '26/10/2026');
    await action('Terapkan filter');
    expect(cardValue('Sesi dibuat')).toBe('1');
    expect(paymentCount()).toBe('1');
    expect(cardValue('Simulasi')).toMatch(/40\.000/);
    expect(cardValue('Gateway tercatat')).not.toMatch(/40\.000/);

    await setDateField('to', '25/10/2026');
    await action('Terapkan filter');
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/urutan/);
    expect(cardValue('Simulasi')).toMatch(/40\.000/);

    await action('Reset 28 hari');
    expect(cardValue('Sesi dibuat')).toBe('2');
    expect(cardValue('Simulasi')).not.toMatch(/40\.000/);
  });

  it('keeps a valid WIB range until localized typed dates are explicitly applied', async () => {
    await mount({ sessions: [current, old], payments: [] });
    const filter = details('Filter periode dan sesi');
    await act(async () => filter.querySelector('summary').click());
    expect(host.querySelector('label[for="overview-from"]').textContent).toBe('Tanggal mulai (WIB)');
    expect(host.querySelector('#overview-date-format').textContent).toContain('DD/MM/YYYY');

    await setDateField('from', '26/10/2026');
    await setDateField('to', '10/26/2026'); // reversed month and day is invalid, not an alternate format
    await action('Terapkan filter');
    expect(host.querySelector('#overview-filter-error')?.textContent).toMatch(/valid/);
    expect(host.querySelector('header [role="status"]')?.textContent).toContain('20 Des 2026');
    expect(host.querySelector('[aria-labelledby="overview-recent-title"] tbody').textContent).toContain('FRESH');

    await setDateField('to', '26/10/2026');
    expect(host.querySelector('[aria-labelledby="overview-recent-title"] tbody').textContent).toContain('FRESH');
    await action('Terapkan filter');
    expect(host.querySelector('#overview-filter-error')).toBeNull();
    expect(host.querySelector('header [role="status"]')?.textContent).toContain('26 Okt 2026');
    expect(host.querySelector('[aria-labelledby="overview-recent-title"] tbody').textContent).toContain('OLD');
  });

  it('opens the real calendar, keeps the current period on Escape, and only applies picked dates on submit', async () => {
    await mount({ sessions: [current, old], payments: [] });
    await act(async () => details('Filter periode dan sesi').querySelector('summary').click());
    const trigger = host.querySelector('button[aria-label="Buka kalender: Tanggal mulai (WIB)"]');
    const findCalendar = () => document.body.querySelector('[data-slot="popover-content"][aria-label="Kalender: Tanggal mulai (WIB)"]');
    const period = () => host.querySelector('header [role="status"]').textContent;
    const field = host.querySelector('#overview-from');
    const initial = period();

    await act(async () => { trigger.focus(); trigger.click(); });
    expect(findCalendar()?.querySelector('[data-slot="calendar"]')).toBeTruthy();
    await act(async () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})));
    expect(findCalendar()).toBeNull();
    expect(period()).toBe(initial);
    expect(field.value).toBe('23/11/2026');

    await act(async () => trigger.click());
    const day = findCalendar().querySelector('button[data-day="24/11/2026"]');
    expect(day).toBeTruthy();
    await act(async () => day.click());
    expect(findCalendar()).toBeNull();
    expect(field.value).toBe('24/11/2026');
    expect(period()).toBe(initial);
    await action('Terapkan filter');
    expect(period()).toContain('24 Nov 2026');
  });

  it('shows unavailable payment source without fake zero (including stale payment data)', async () => {
    await mount({ sessions: [current], payments: [payment('p')], sourceErrors: ['payments'] });
    expect(host.querySelector('[role="alert"]').textContent).toContain('Catatan pembayaran belum tersedia.');
    expect(cardValue('Sesi dibuat')).toBe('1');
    expect(paymentCount()).toBe('—');
    expect(cardValue('Gateway tercatat')).toBe('—');
  });
  it('leads with saved session records and deliberate queue action, while finance defaults closed', async () => {
    const open = vi.fn();
    await mount({ onOpenSessions: open, sessions: [
      { ...current, email: 'unneeded@example.invalid' },
      { id: 'open', shortCode: 'PENDING-PHOTO', status: 'paid', createdAt: date, images: ['late.jpg'] },
    ], payments: [payment('p', { provider: 'simulation' })] });
    expect(cardValue('Galeri tercatat')).toBe('1');
    expect(cardValue('Sesi dibuat')).toBe('2');
    expect(details('Rincian pembayaran').open).toBe(false);
    expect(host.querySelector('[aria-labelledby="overview-recent-title"] tbody').textContent).toContain('FRESH');
    expect(host.textContent).not.toMatch(/PENDING-PHOTO|unneeded@example|Sesi gagal|Sesi bermasalah/);
    expect(open).not.toHaveBeenCalled();
    await action('Buka Sesi & Galeri');
    expect(open).toHaveBeenCalledTimes(1);

    await mount({ sessions:[current], payments: [], sourceErrors:['sessions'] });
    expect(cardValue('Galeri tercatat')).toBe('—');
    expect(host.querySelector('[aria-labelledby="overview-recent-title"] tbody')).toBeNull();
    expect(host.querySelector('[role="alert"]').textContent).toMatch(/sesi belum tersedia/);
  });

  it('draws only real created and finalized values and updates the dashboard-01 range controls', async () => {
    await mount({ sessions: [
      current, old, { id:'mid-month', shortCode:'MID', status:'paid', createdAt: '2026-12-03T17:15:00Z' },
    ], payments:[] });
    expect(cardValue('Galeri tercatat')).toBe('1');
    expect(cardValue('Sesi dibuat')).toBe('2');
    expect(host.querySelector('section[aria-labelledby="overview-activity-title"] h2')?.textContent).toBe('Aktivitas sesi');
    expect(host.querySelector('section[aria-labelledby="overview-recent-title"] h2')?.textContent).toBe('Galeri terbaru');
    expect(host.querySelector('svg g[data-series="created"]').getAttribute('data-values')).toBe('0,1,0,1');
    expect(host.querySelector('svg g[data-series="finalized"]').getAttribute('data-values')).toBe('0,0,0,1');
    await action('7 hari');
    expect(cardValue('Sesi dibuat')).toBe('1');
    expect([...host.querySelectorAll('[aria-pressed="true"]')].some(node => node.textContent === '7 hari')).toBe(true);
    await action('90 hari');
    expect(cardValue('Sesi dibuat')).toBe('3');
    expect(cardValue('Galeri tercatat')).toBe('2');
    expect(host.querySelector('[aria-labelledby="overview-recent-title"] tbody').textContent).toContain('OLD');
    await mount({ sessions:[current], payments:[], sourceErrors:['sessions'] });
    expect(host.querySelector('svg [data-values]')).toBeNull();
    expect(host.textContent).toContain('Aktivitas sesi belum tersedia.');
  });

  it('shows semantic payment and activity tables in focusable scroll regions', async () => {
    await mount({ sessions: [current], payments: [payment('fixture')] });
    const activity = host.querySelector('[role="region"][aria-labelledby="overview-activity-title"]');
    expect(activity.tabIndex).toBe(0);
    expect(activity.querySelector('[data-slot=table]')).toBeTruthy();
    expect(activity.querySelector('thead th[scope="col"]').textContent).toBe('Tanggal (WIB)');
    expect(activity.querySelectorAll('tbody th[scope="row"]')).toHaveLength(4);
    expect(activity.classList.contains('overflow-x-auto')).toBe(true);
    const payments = host.querySelector('[role="region"][aria-labelledby="overview-payments-title"]');
    expect(payments.querySelectorAll('tbody th[scope="row"]')).toHaveLength(4);
    expect(payments.querySelector('[data-slot=table]')).toBeTruthy();
    expect(cardValue('Gateway tercatat')).toMatch(/20\.000/);
  });

});
