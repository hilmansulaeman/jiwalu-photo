import { useEffect, useRef, useState } from 'react';
import { logTransaction } from '../utils/transactionLogger.js';
import { backendRequest, reportMonitoringError } from '../utils/backendApi.js';

const paymentIsPaid = payment => ['paid', 'success'].includes(payment?.status);
const paymentHasFailed = payment => ['failed', 'expired', 'cancelled', 'canceled'].includes(payment?.status);
const statusUnknown = 'Pembayaran belum terverifikasi. Cek status sebelum mencoba bayar lagi.';

export default function PaymentView({ orderDetails, onPaymentSuccess, onBack, title = 'PEMBAYARAN', description = 'Scan QRIS di bawah ini menggunakan aplikasi e-wallet Anda', showFeatures = false, apiBase }) {
  const [isSimulating, setIsSimulating] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [pendingCheckout, setPendingCheckout] = useState(null);
  const [voucherCode, setVoucherCode] = useState('');
  const activeAttempt = useRef(null);
  useEffect(() => () => { activeAttempt.current = null; }, []);

  const paymentMode = String(import.meta.env.VITE_PAYMENT_MODE || import.meta.env.VITE_MIDTRANS_ENVIRONMENT || 'sandbox').toLowerCase();
  const isDummyPayment = paymentMode === 'dummy';
  const normalizedEmail = (orderDetails.email || orderDetails.backendSession?.email || '').trim().toLowerCase();
  const currentTotal = orderDetails.totalPrice || 0;
  const packageName = showFeatures ? 'Basic Package'
    : orderDetails.upsellDetails ? `Upsell: ${orderDetails.upsellDetails.map(item => item.name).join(', ')}`
      : orderDetails.tier?.name || 'Package';

  const startAttempt = () => {
    if (activeAttempt.current) return null;
    const attempt = Symbol('checkout');
    activeAttempt.current = attempt;
    setIsSimulating(true);
    setPaymentError('');
    return attempt;
  };

  const stopAttempt = (attempt) => {
    if (activeAttempt.current !== attempt) return false;
    activeAttempt.current = null;
    setIsSimulating(false);
    return true;
  };

  const fetchStatus = ({ session, payment }) => backendRequest(`/api/payments/${payment.id}`, null, { apiBase,
    sessionToken: session.customerToken,
  });

  const handleVerifiedStatus = (attempt, checkout, payment, message = statusUnknown) => {
    if (!stopAttempt(attempt)) return;
    if (paymentIsPaid(payment)) {
      setPendingCheckout(null);
      logTransaction({
        amount: payment.amount ?? currentTotal,
        packageName,
        method: payment.provider === 'free' ? 'Free' : isDummyPayment ? 'Midtrans Dummy' : 'Midtrans',
        status: 'Success',
      });
      onPaymentSuccess({ session: checkout.session, payment });
    } else if (paymentHasFailed(payment)) {
      setPendingCheckout(null);
      setPaymentError('Pembayaran gagal atau sudah kedaluwarsa. Silakan coba lagi.');
    } else {
      setPendingCheckout(checkout);
      setPaymentError(message);
    }
  };

  const handleCheckStatus = async () => {
    if (!pendingCheckout) return;
    const attempt = startAttempt();
    if (!attempt) return;
    try {
      const payment = await fetchStatus(pendingCheckout);
      handleVerifiedStatus(attempt, pendingCheckout, payment);
    } catch {
      handleVerifiedStatus(attempt, pendingCheckout, null);
    }
  };

  const loadMidtransSnap = () => new Promise((resolve, reject) => {
    if (window.snap) {
      resolve(window.snap);
      return;
    }
    const clientKey = import.meta.env.VITE_MIDTRANS_CLIENT_KEY;
    if (!clientKey) {
      reject(new Error('Midtrans client key belum dikonfigurasi.'));
      return;
    }
    const environment = String(import.meta.env.VITE_MIDTRANS_ENVIRONMENT || 'sandbox').toLowerCase();
    const script = document.createElement('script');
    script.src = environment === 'production'
      ? 'https://app.midtrans.com/snap/snap.js'
      : 'https://app.sandbox.midtrans.com/snap/snap.js';
    script.setAttribute('data-client-key', clientKey);
    script.onload = () => window.snap ? resolve(window.snap) : reject(new Error('Midtrans Snap gagal dimuat.'));
    script.onerror = () => reject(new Error('Gagal memuat Midtrans Snap.js.'));
    document.body.appendChild(script);
  });

  const openGateway = async (attempt, checkout) => {
    if (!checkout.payment.snapToken) throw new Error('Backend tidak mengembalikan Midtrans Snap token.');
    const snap = await loadMidtransSnap();
    if (activeAttempt.current !== attempt) return;

    let checkingGateway = false;
    const checkGatewayResult = async (message) => {
      if (checkingGateway || activeAttempt.current !== attempt) return;
      checkingGateway = true;
      let confirmed;
      try {
        confirmed = await fetchStatus(checkout);
      } catch {
        // Gateway callbacks are only hints. Keep this transaction for a later status check.
      }
      handleVerifiedStatus(attempt, checkout, confirmed, message);
    };
    snap.pay(checkout.payment.snapToken, {
      onSuccess: () => checkGatewayResult(statusUnknown),
      onPending: () => checkGatewayResult('Pembayaran masih tertunda. Selesaikan pembayaran, lalu cek status.'),
      onError: () => checkGatewayResult(statusUnknown),
      onClose: () => {
        if (!checkingGateway) handleVerifiedStatus(attempt, checkout, null, 'Popup ditutup. Cek status atau lanjutkan transaksi yang sama.');
      },
    });
  };

  const handleResumePayment = async () => {
    if (!pendingCheckout) return;
    const attempt = startAttempt();
    if (!attempt) return;
    try {
      await openGateway(attempt, pendingCheckout);
    } catch (err) {
      handleVerifiedStatus(attempt, pendingCheckout, null, err.message || statusUnknown);
    }
  };

  const handleMidtransPayment = async () => {
    const attempt = startAttempt();
    if (!attempt) return;
    let checkout;
    try {
      if (normalizedEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalizedEmail)) {
        throw new Error('Format email tidak valid.');
      }

      let session = orderDetails.backendSession || await backendRequest('/api/sessions', null, { apiBase,
        method: 'POST',
        body: JSON.stringify({
          status: 'created',
          email: normalizedEmail || null,
          paperSize: orderDetails.paperSize,
          layoutId: orderDetails.layoutId,
          frameId: orderDetails.frameId,
        }),
      });
      if (activeAttempt.current !== attempt) return;
      if (!session?.id || !session.customerToken) throw new Error('Sesi pembayaran belum siap.');
      if (orderDetails.backendSession?.id && normalizedEmail && orderDetails.backendSession.email !== normalizedEmail) {
        await backendRequest(`/api/sessions/${session.id}`, null, { apiBase,
          method: 'PATCH',
          sessionToken: session.customerToken,
          body: JSON.stringify({ email: normalizedEmail }),
        });
        if (activeAttempt.current !== attempt) return;
        session = { ...session, email: normalizedEmail };
      }

      const payment = await backendRequest('/api/payments', null, { apiBase,
        method: 'POST',
        sessionToken: session.customerToken,
        body: JSON.stringify({
          sessionId: session.id,
          provider: isDummyPayment ? 'qris-simulation' : 'midtrans',
          amount: currentTotal,
          currency: 'IDR',
          voucherCode: voucherCode.trim() || undefined,
        }),
      });
      if (activeAttempt.current !== attempt) return;
      if (!payment?.id) throw new Error('Backend tidak mengembalikan ID pembayaran.');
      checkout = { session, payment };
      if (paymentIsPaid(payment) || paymentHasFailed(payment) || isDummyPayment) {
        handleVerifiedStatus(attempt, checkout, payment);
        return;
      }

      await openGateway(attempt, checkout);
    } catch (err) {
      if (activeAttempt.current !== attempt) return;
      reportMonitoringError({
        category: 'payment',
        sessionId: checkout?.session.id || orderDetails.backendSession?.id || '',
        message: err.message || 'Gagal memproses pembayaran.',
        source: 'payment_view',
      });
      if (checkout) {
        handleVerifiedStatus(attempt, checkout, null, `${err.message || 'Gagal memproses pembayaran.'} Cek status transaksi terlebih dahulu.`);
      } else if (stopAttempt(attempt)) {
        setPaymentError(err.message || 'Gagal memproses pembayaran.');
      }
    }
  };

  if (isSimulating) {
    return (
      <div className="wizard-step payment-success">
        <div className="success-icon">...</div>
        <h2>{pendingCheckout ? 'Mengecek Pembayaran' : 'Membuka Pembayaran'}</h2>
        <p className="subtitle">Tunggu sebentar, status pembayaran sedang diproses.</p>
      </div>
    );
  }

  return (
    <section className="wizard-step payment-step" aria-label="Payment">
      <header className="payment-header">
        {onBack && <button className="payment-back-button" onClick={onBack}>← Back</button>}
        <div className="payment-title-block">
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
      </header>

      <div className="payment-card">
        <h3>Ringkasan Pesanan</h3>

        {showFeatures ? (
          <div className="payment-feature-box">
            <div>Maks. 5 orang</div>
            <div>5 menit sesi</div>
            <div>QR digital (send email/QR Download foto, link aktif 7 hari)</div>
          </div>
        ) : (
          <div className="payment-detail-list">
            {orderDetails.tier && (
              <div className="summary-row">
                <span>Paket {orderDetails.tier.name}</span>
                <span>Rp {orderDetails.tier.pricePerHead?.toLocaleString('id-ID')} / org</span>
              </div>
            )}

            {orderDetails.headCount && (
              <div className="summary-row">
                <span>Jumlah Orang</span>
                <span>{orderDetails.headCount}x</span>
              </div>
            )}

            {orderDetails.upsellDetails && orderDetails.upsellDetails.map((item, idx) => (
              <div className="summary-row" key={idx}>
                <span>{item.name}</span>
                <span>Rp {item.price.toLocaleString('id-ID')}</span>
              </div>
            ))}
          </div>
        )}

        <div className="payment-total-row">
          <span>Total Bayar</span>
          <span>Rp {currentTotal.toLocaleString('id-ID')}</span>
        </div>

        <div style={{ marginBottom: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#475569' }}>Kode Voucher (Opsional)</label>
          <input
            type="text"
            value={voucherCode}
            onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
            placeholder="Masukkan kode..."
            style={{ width: '100%', padding: '0.8rem', borderRadius: '999px', border: '1px solid #cbd5e1', fontSize: '1rem', textTransform: 'uppercase' }}
          />
          {voucherCode && <p style={{ fontSize: '0.75rem', color: '#64748b' }}>Diskon akan diterapkan saat lanjut bayar.</p>}
        </div>

        {pendingCheckout ? (
          <div>
            <button className="primary-action payment-action-button" type="button" onClick={handleCheckStatus}>Cek Status Pembayaran</button>
            {!isDummyPayment && pendingCheckout.payment.snapToken && (
              <button className="primary-action payment-action-button" type="button" onClick={handleResumePayment}>Lanjutkan Pembayaran</button>
            )}
          </div>
        ) : (
          <button className="primary-action payment-action-button" type="button" onClick={handleMidtransPayment}>
            {isDummyPayment ? 'Simulasikan Bayar Berhasil' : 'Bayar Sekarang'}
          </button>
        )}
        {paymentError && (
          <p className="payment-error" role="alert">{paymentError}</p>
        )}
      </div>
    </section>
  );
}
