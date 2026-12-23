import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { AdminButton } from './ui/admin-form.jsx';
import AdminNotice, { adminNotice } from './AdminNotice.jsx';
import { backendRequest } from '../utils/backendApi.js';
import { formatPaymentWib } from '../utils/adminPaymentPresentation.js';
import { linkedSessionView } from '../utils/adminLinkedSession.js';

function SessionMedia({ item }) {
  const [failed,setFailed] = useState(false);
  return <figure>
    {failed ? <span className="admin-linked-image-error">Pratinjau tidak tersedia.</span> :
      <img src={item.path} alt={item.label} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />}
    <figcaption>{item.label}</figcaption>
  </figure>;
}

export default function AdminLinkedSession({ sessionId, paymentId, adminToken, onReturn }) {
  const [result,setResult] = useState({kind:'loading'});
  const [attempt,setAttempt] = useState(0);
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus({preventScroll:true}); },[sessionId]);
  useEffect(() => {
    if (!sessionId || !adminToken) return;
    const controller = new AbortController();
    const origin = window.location.origin;
    backendRequest('/api/admin/sessions/' + encodeURIComponent(sessionId), adminToken, {
      apiBase:origin, signal:controller.signal, cache:'no-store', redirect:'error',
    }).then(detail => {
      if (!controller.signal.aborted) setResult({kind:'ready',session:linkedSessionView(detail,sessionId,paymentId,origin)});
    }).catch(error => {
      if (controller.signal.aborted) return;
      const missing = error?.status === 404 || error?.status === 410;
      const denied = error?.status === 403 || error?.status === 401;
      setResult({kind:'error',retryable:!(missing || denied),message: missing ? 'Sesi ini tidak ditemukan atau sudah dihapus.' :
        denied ? 'Akun ini tidak memiliki akses ke sesi tersebut.' :
        'Detail sesi belum dapat dikonfirmasi. Coba muat ulang.'});
    });
    return () => controller.abort();
  },[sessionId,paymentId,adminToken,attempt]);

  const session = result.session;
  return <section className="admin-ui-panel admin-linked-session" aria-labelledby="linked-session-title">
    <header className="admin-ui-header">
      <div><h1 id="linked-session-title" tabIndex={-1} ref={heading}>Detail sesi</h1><p>Sesi &amp; Galeri{paymentId ? ' · Dari Detail Pembayaran' : ''}</p></div>
      <AdminButton type="button" variant="outline" onClick={onReturn}><ArrowLeft aria-hidden="true" />
        {paymentId ? 'Kembali ke detail pembayaran' : 'Kembali ke Sesi & Galeri'}</AdminButton>
    </header>
    {!sessionId ? <AdminNotice notice={adminNotice('error','Referensi sesi tidak valid.')} /> :
      result.kind === 'loading' ? <p role="status">Memuat detail sesi…</p> :
      result.kind === 'error' ? <AdminNotice notice={adminNotice('error',result.message)}
        onAction={result.retryable ? () => {heading.current?.focus();setResult({kind:'loading'});setAttempt(value => value + 1);} : undefined} /> :
      <>
        <dl className="admin-linked-session-facts">
          <div><dt>Kode sesi</dt><dd>{session.shortCode || 'Tidak tercatat'}</dd></div>
          <div><dt>Status sesi</dt><dd>{session.status}</dd></div>
          <div><dt>Dibuat</dt><dd>{formatPaymentWib(session.createdAt)}</dd></div>
          <div><dt>ID sesi</dt><dd><code>{session.id}</code></dd></div>
        </dl>
        <section aria-labelledby="linked-session-media">
          <h2 id="linked-session-media">Hasil foto</h2>
          {session.expired ? <p>Masa akses hasil foto sudah berakhir.</p> :
            <>{session.media.length ? <div className="admin-linked-images">{session.media.map(item => <SessionMedia key={item.path} item={item} />)}</div> :
              !session.hasUnpreviewable && <p>Belum ada hasil foto yang tersimpan untuk sesi ini.</p>}
            {session.hasUnpreviewable && <p>Sebagian media tidak bisa ditampilkan di Admin ini.</p>}</>}
        </section>
      </>}
  </section>;
}
