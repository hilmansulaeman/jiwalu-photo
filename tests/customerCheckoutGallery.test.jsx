// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PaymentView from '../src/components/PaymentView.jsx';
import MobileGalleryView from '../src/components/MobileGalleryView.jsx';
import WalletTab from '../src/components/WalletTab.jsx';
import PaymentKeyTab from '../src/components/PaymentKeyTab.jsx';
import { getRecoveryHistory, getRecoverySession, saveRecoverySession } from '../src/utils/sessionRecovery.js';
import { backendRequest } from '../src/utils/backendApi.js';
import { logTransaction } from '../src/utils/transactionLogger.js';

vi.mock('../src/utils/backendApi.js', () => ({
  backendRequest: vi.fn(),
  getBackendApiUrl: () => 'http://localhost:8787',
  reportMonitoringError: vi.fn(),
  formatDateTime: value => value || '-',
  formatCurrency: value => String(value),
}));
vi.mock('../src/utils/transactionLogger.js', () => ({ logTransaction: vi.fn() }));

const session = { id: 'session-fixture', customerToken: 'synthetic-session-token' };
const payment = { id: 'payment-fixture', status: 'pending', snapToken: 'stub-snap', amount: 35000 };
let host;
let root;
let pay;
let storage;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('VITE_PAYMENT_MODE', 'sandbox');
  storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  pay = vi.fn();
  window.snap = { pay };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete window.snap;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function render(component) {
  await act(async () => root.render(component));
}
function button(text) {
  return [...host.querySelectorAll('button')].find(element => element.textContent.trim() === text);
}
async function click(text) {
  const target = button(text);
  expect(target).toBeTruthy();
  await act(async () => target.click());
}
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

describe('Checkout waits for the correct server status', () => {
  it('keeps a pending checkout after gateway success and advances only when authenticated GET reports paid', async () => {
    const onPaymentSuccess = vi.fn();
    backendRequest.mockResolvedValueOnce(session).mockResolvedValueOnce(payment)
      .mockResolvedValueOnce(payment).mockResolvedValueOnce({ ...payment, status: 'paid' });
    await render(<PaymentView orderDetails={{ totalPrice: 35000 }} onPaymentSuccess={onPaymentSuccess} />);
    expect(button('Lewati Pembayaran (Testing)')).toBeUndefined();
    await click('Bayar Sekarang');
    expect(pay).toHaveBeenCalledOnce();
    await act(async () => pay.mock.calls[0][1].onSuccess({ transaction_status: 'settlement' }));
    expect(onPaymentSuccess).not.toHaveBeenCalled();
    expect(logTransaction).not.toHaveBeenCalled();
    expect(backendRequest).toHaveBeenNthCalledWith(3, '/api/payments/payment-fixture', null, { sessionToken: session.customerToken });
    expect(button('Bayar Sekarang')).toBeUndefined();
    await click('Cek Status Pembayaran');
    expect(onPaymentSuccess).toHaveBeenCalledOnce();
    expect(onPaymentSuccess.mock.calls[0][0].payment.status).toBe('paid');
    expect(backendRequest.mock.calls.filter(([path, , options]) => path === '/api/payments' && options.method === 'POST')).toHaveLength(1);
  });

  it('keeps the same checkout when a status read fails or the popup closes', async () => {
    const onPaymentSuccess = vi.fn();
    backendRequest.mockResolvedValueOnce(session).mockResolvedValueOnce(payment)
      .mockRejectedValueOnce(new Error('offline'));
    await render(<PaymentView orderDetails={{ totalPrice: 35000 }} onPaymentSuccess={onPaymentSuccess} />);
    await click('Bayar Sekarang');
    await act(async () => pay.mock.calls[0][1].onSuccess());
    expect(onPaymentSuccess).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]').textContent).toContain('belum terverifikasi');
    await click('Lanjutkan Pembayaran');
    expect(pay).toHaveBeenCalledTimes(2);
    expect(pay.mock.calls.map(([snapToken]) => snapToken)).toEqual([payment.snapToken, payment.snapToken]);
    expect(backendRequest).toHaveBeenCalledTimes(3);
    await act(async () => pay.mock.calls[1][1].onClose());
    expect(button('Cek Status Pembayaran')).toBeTruthy();
  });

  it('does not advance on terminal failure; allows an explicit retry', async () => {
    const onPaymentSuccess = vi.fn();
    backendRequest.mockResolvedValueOnce(session).mockResolvedValueOnce(payment)
      .mockResolvedValueOnce({ ...payment, status: 'failed' });
    await render(<PaymentView orderDetails={{ totalPrice: 35000 }} onPaymentSuccess={onPaymentSuccess} />);
    await click('Bayar Sekarang');
    await act(async () => pay.mock.calls[0][1].onError());
    expect(onPaymentSuccess).not.toHaveBeenCalled();
    expect(button('Bayar Sekarang')).toBeTruthy();
    expect(host.querySelector('[role="alert"]').textContent).toContain('Pembayaran gagal');
  });

  it('does not progress in explicit dummy mode if the server has not marked the payment paid', async () => {
    vi.stubEnv('VITE_PAYMENT_MODE', 'dummy');
    const onPaymentSuccess = vi.fn();
    backendRequest.mockResolvedValueOnce(session).mockResolvedValueOnce({ ...payment, snapToken: '' });
    await render(<PaymentView orderDetails={{ totalPrice: 35000 }} onPaymentSuccess={onPaymentSuccess} />);
    await click('Simulasikan Bayar Berhasil');
    expect(JSON.parse(backendRequest.mock.calls[1][2].body).provider).toBe('qris-simulation');
    expect(onPaymentSuccess).not.toHaveBeenCalled();
    expect(pay).not.toHaveBeenCalled();
    expect(button('Cek Status Pembayaran')).toBeTruthy();
  });
});

describe('Customer gallery and media recovery', () => {
  it('ignores a stale gallery response when opening a different gallery', async () => {
    const old = deferred();
    backendRequest.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ images: ['https://fixtures.invalid/current.png'] });
    await render(<MobileGalleryView sessionId="old" />);
    await render(<MobileGalleryView sessionId="current" />);
    await act(async () => old.resolve({ images: ['https://fixtures.invalid/stale.png'] }));
    const sources = [...host.querySelectorAll('img')].map(image => image.getAttribute('src'));
    expect(sources).toContain('https://fixtures.invalid/current.png');
    expect(sources).not.toContain('https://fixtures.invalid/stale.png');
  });

  it('shows a retry instead of being stuck when backend and local cache are unreadable', async () => {
    storage.set('potobox_gallery_bad', '{');
    backendRequest.mockRejectedValueOnce(new Error('Galeri offline'))
      .mockResolvedValueOnce({ images: ['https://fixtures.invalid/recovered.png'] });
    await render(<MobileGalleryView sessionId="bad" />);
    expect(host.textContent).toContain('Galeri offline');
    await click('Muat ulang galeri');
    expect(host.textContent).toContain('1 file siap');
    expect(host.textContent).not.toContain('Galeri offline');
  });

  it('never carries pending media from one recovery session into a different session', () => {
    saveRecoverySession({ id: 'a', backendSessionId: 'a', customerToken: 'stub-a', finalizePayload: { finalImage: 'mock-image-a' } });
    saveRecoverySession({ id: 'b', backendSessionId: 'b', customerToken: 'stub-b', status: 'waiting' });
    expect(getRecoverySession()).toMatchObject({ backendSessionId: 'b', customerToken: 'stub-b' });
    expect(getRecoverySession()).not.toHaveProperty('finalizePayload');
    saveRecoverySession({ id: 'a', backendSessionId: 'a', status: 'failed' });
    expect(getRecoverySession()).toMatchObject({ backendSessionId: 'a', customerToken: 'stub-a', finalizePayload: { finalImage: 'mock-image-a' } });
    expect(getRecoveryHistory().find(item => item.backendSessionId === 'b')).not.toHaveProperty('finalizePayload');
  });
});

describe('Admin wallet and gateway read errors', () => {
  it('uses the current admin session and does not display made-up balances on unsupported wallet data', async () => {
    backendRequest.mockRejectedValueOnce(Object.assign(new Error('unsupported'), { status: 501 }));
    await render(<WalletTab adminToken="fixture-admin-session" />);
    expect(backendRequest).toHaveBeenCalledWith('/api/admin/wallet', 'fixture-admin-session', expect.objectContaining({cache:'no-store'}));
    expect(host.querySelector('[role="status"]').textContent).toContain('tidak mendukung');
    expect(button('Tarik Dana')).toBeUndefined();
  });

  it('shows deployment-managed gateway status without fetching or displaying keys', async () => {
    await render(<PaymentKeyTab />);
    expect(host.textContent).toContain('dikelola oleh pengelola server');
    expect(host.querySelector('form,input')).toBeNull();
    expect(backendRequest).not.toHaveBeenCalled();
  });

  it('never labels old recorded totals as cash or offers withdrawal/settings even on a capable store', async () => {
    backendRequest.mockResolvedValueOnce({ balance:5000, totalEarnings:8000, withdrawals:[
      {id:'fixture-row',amount:3000,status:'pending'},
    ]});
    await render(<WalletTab adminToken="fixture-admin-session" />);
    expect(host.textContent).toContain('bukan saldo bank atau bukti pencairan');
    expect(host.textContent).toContain('pending');
    expect(host.querySelector('input')).toBeNull();
    expect(button('Tarik Dana')).toBeUndefined();
  });
});
