import { useEffect, useRef, useState } from 'react';
import AdminIssuedGalleryQR from './AdminIssuedGalleryQR.jsx';
import { ArrowLeft } from 'lucide-react';
import { AdminButton, adminButtonVariants as buttonVariants } from './ui/admin-form.jsx';
import AdminNotice,{ adminNotice } from './AdminNotice.jsx';
import { backendRequest } from '../utils/backendApi.js';
import { formatPaymentWib } from '../utils/adminPaymentPresentation.js';
import { canOpenLocalDraft, isExactLocalDraftAsset, readExactLocalDraft, reportedLANStatus, sessionSupportModel, supportAvailability } from '../utils/adminSessionSupport.js';
import { isRecoveryStorageEvent } from '../utils/sessionRecovery.js';

const checkoutLabel = {
  accepted:'Checkout diterima', pending:'Menunggu konfirmasi', denied:'Checkout tidak diterima',
  unrecorded:'Catatan checkout tidak ditemukan', unknown:'Status checkout belum dapat dikonfirmasi',
};
const lanLabel = {
  checking:'Memeriksa alamat galeri Wi-Fi…', reported:'Alamat galeri Wi-Fi dilaporkan. Akses dari HP belum diuji.',
  unavailable:'Galeri QR Wi-Fi tidak tersedia dari booth ini.', unknown:'Kesiapan QR Wi-Fi belum dapat dipastikan.',
  skipped:'Tidak diperiksa untuk sesi yang sudah kedaluwarsa.',
};
const draftLabel = {
  checking:'Memeriksa salinan di browser ini…', ready:'Salinan untuk ID sesi ini tersedia di browser ini.',
  missing:'Tidak ada draft untuk ID sesi ini di browser ini.',
  invalid:'Ada catatan draft, tetapi file atau waktu simpan tidak cocok. Salinan tidak dibuka.',
  unreadable:'Draft lokal tidak dapat dibaca. Tidak dapat dipastikan apakah salinan tersedia.',
  locked:'Draft tidak dibuka karena syarat pemulihan sesi belum terpenuhi.',
};
const captionClass = 'mt-1 text-sm text-[var(--admin-muted-foreground,#52606c)]';
const ruleClass = 'min-w-0 space-y-3 border-t border-[var(--admin-outline)] pt-4';

function galleryLabel(gallery,availability) {
  if (availability === 'expired') return 'Masa akses hasil sudah berakhir.';
  if (availability === 'unknown') return 'Masa aktif galeri belum dapat dikonfirmasi.';
  switch (gallery) {
    case 'wifi-stored': return 'Hasil galeri Wi-Fi tersimpan untuk sesi ini.';
    case 'stored': return 'Hasil tercatat di server. Tidak ada bukti QR Wi-Fi untuk sesi ini.';
    case 'not-stored': return 'Belum ada hasil galeri yang tercatat di server untuk sesi ini.';
    default: return 'Ketersediaan hasil galeri belum dapat dikonfirmasi.';
  }
}

function guidance(session,availability,wifi,draft,showDraft) {
  if (availability === 'expired') return 'Gunakan salinan yang sudah diunduh, jika ada. Halaman ini tidak memperpanjang masa sesi atau menerbitkan QR baru.';
  if (availability === 'unknown') return 'Periksa lagi masa aktif sebelum menindaklanjuti sesi. Jangan memulai pembayaran baru dari catatan ini.';
  if (session.gallery === 'wifi-stored') return 'Gunakan QR asli bila tersedia. Jika QR tidak bisa ditampilkan, simpan hasil dari layar booth yang masih terbuka.';
  if (session.gallery === 'stored')
    return 'Bila layar hasil untuk sesi yang sama masih terbuka, gunakan hasil atau QR yang sudah tampil di sana. Admin tidak menampilkan ulang QR dari catatan ini.';
  if (session.checkout.kind !== 'accepted') return 'Cocokkan status di Pembayaran dengan ID sesi ini. Halaman pemulihan tidak menagih atau mengulang pembayaran.';
  if (!canOpenLocalDraft(session)) return 'Status sesi dan galeri belum cukup untuk membuka draft. Periksa lagi detail sesi; jangan menimpa hasil lama.';
  if (showDraft && draft === 'ready') return 'Unduh salinan ini bila diperlukan. Salinan tidak diunggah dan tidak menghasilkan QR.';
  if (showDraft) return 'Jika draft tidak ada di browser ini, cek browser dan profil yang dipakai booth saat sesi berlangsung.';
  const checkBooth = wifi === 'reported'
    ? 'Jika hasil sesi yang sama masih terbuka di booth, pakai Coba lagi jika tombol itu tersedia, atau pilih Unduh hasil.'
    : 'Jika hasil sesi yang sama masih terbuka di booth, pilih Unduh hasil di Mac.';
  const keepBooth = 'Jangan muat ulang atau mulai sesi baru di tab itu sebelum menyimpan hasil.';
  if (draft === 'ready') return 'Draft bisa diunduh di sini tanpa menerbitkan galeri. ' + checkBooth;
  if (draft === 'missing') return checkBooth + ' ' + keepBooth + ' Cek browser dan profil booth yang dipakai untuk sesi ini. Tanpa hasil atau salinan, Admin tidak bisa membuat ulang foto.';
  return checkBooth + ' ' + keepBooth;
}

export default function AdminSessionSupport({ sessionId, adminToken, allowQR=false, showDraft=false, onBack, onOpenDraft }) {
  const [result,setResult] = useState({ kind:'loading' });
  const [attempt,setAttempt] = useState(0);
  const [lan,setLAN] = useState(null);
  const [draft,setDraft] = useState(null);
  const [revision,setRevision] = useState(0);
  const [expiryTick,onExpiry] = useState(0);
  const heading = useRef(null);

  useEffect(() => { heading.current?.focus({preventScroll:true}); },[sessionId,showDraft]);
  useEffect(() => {
    if (!sessionId || !adminToken) return;
    const controller = new AbortController();
    const origin = window.location.origin;
    const timeout = setTimeout(() => {
      setResult({kind:'error',retry:true,message:'Detail sesi tidak merespons. Coba periksa lagi.'});
      controller.abort();
    },7000);
    backendRequest('/api/admin/sessions/' + encodeURIComponent(sessionId), adminToken,{
      apiBase:origin, signal:controller.signal, cache:'no-store', redirect:'error',
    }).then(data => {
      if (!controller.signal.aborted) setResult({kind:'ready',session:sessionSupportModel(data,sessionId,origin)});
    }).catch(error => {
      if (controller.signal.aborted) return;
      const denied = error?.status === 403 || error?.status === 401;
      const missing = error?.status === 404 || error?.status === 410;
      setResult({kind:'error',retry:!(denied || missing),message:
        denied ? 'Akun ini tidak memiliki akses ke sesi tersebut.' :
        error?.status === 410 ? 'Sesi ini tidak lagi tersedia. Masa akses sudah berakhir.' :
        missing ? 'Sesi ini tidak ditemukan atau sudah dihapus.' : 'Detail sesi belum dapat dikonfirmasi. Coba periksa lagi.'});
    }).finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); controller.abort(); };
  },[sessionId,adminToken,attempt]);

  const session = result.session;
  const availability = session ? supportAvailability(session) : 'unknown';
  const eligible = !!session && canOpenLocalDraft(session);
  useEffect(() => {
    if (!session?.expiresAt || session.expiresAt <= Date.now()) return;
    const delay = Math.min(session.expiresAt-Date.now()+5,2**31-1);
    const timer = setTimeout(() => onExpiry(n=>n+1),delay);
    return () => clearTimeout(timer);
  },[session,expiryTick]);

  useEffect(() => {
    if (!session || showDraft || availability === 'expired') return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLAN({session,kind:'unknown'});
      controller.abort();
    },4000);
    fetch('/health',{mode:'same-origin',credentials:'omit',redirect:'error',cache:'no-store',signal:controller.signal})
      .then(async resp => resp.ok ? reportedLANStatus((await resp.json())?.data) : 'unknown')
      .then(kind => { if (!controller.signal.aborted) setLAN({session,kind}); })
      .catch(() => { if (!controller.signal.aborted) setLAN({session,kind:'unknown'}); })
      .finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  },[session,showDraft,availability]);

  useEffect(() => {
    if (!eligible) return;
    const recheck = event => { if (event.type !== 'storage' || isRecoveryStorageEvent(event)) setRevision(n=>n+1); };
    const onVisible = event => { if (!document.hidden) recheck(event); };
    window.addEventListener('storage',recheck);
    document.addEventListener('visibilitychange',onVisible);
    return () => { window.removeEventListener('storage',recheck); document.removeEventListener('visibilitychange',onVisible); };
  },[eligible]);
  useEffect(() => {
    if (!eligible) return;
    const controller = new AbortController();
    readExactLocalDraft(session,controller.signal,showDraft).then(value => {
      if (!controller.signal.aborted) setDraft({ ...value, session, revision });
    }).catch(() => {
      if (!controller.signal.aborted) setDraft({kind:'unreadable',session,revision});
    });
    return () => controller.abort();
  },[session,eligible,revision,showDraft]);

  const wifi = availability === 'expired' ? 'skipped' : lan && lan.session === session ? lan.kind : 'checking';
  const local = !eligible ? {kind:'locked'} : draft?.session === session && draft.revision === revision ? draft : {kind:'checking'};
  const stamp = value => value === null ? 'Tidak tercatat' : formatPaymentWib(new Date(value).toISOString());
  const refresh = () => {
    heading.current?.focus();
    setResult({kind:'loading'}); setLAN(null); setDraft(null); setAttempt(n=>n+1);
  };

  return <section className="admin-ui-panel admin-linked-session min-w-0" aria-labelledby="session-support-title">
    <header className="admin-ui-header">
      <div><h1 id="session-support-title" ref={heading} tabIndex={-1}>{showDraft ? 'Draft lokal sesi' : 'Pemulihan sesi'}</h1>
        <p>Sesi &amp; Galeri · Pemeriksaan satu sesi</p></div>
      <AdminButton type="button" variant="outline" onClick={onBack}><ArrowLeft aria-hidden="true"/>
        {showDraft && sessionId ? 'Kembali ke pemulihan sesi' : 'Kembali ke Sesi & Galeri'}</AdminButton>
    </header>
    {!sessionId ? <AdminNotice notice={adminNotice('error','Referensi sesi tidak valid.')}/> :
      result.kind === 'loading' ? <p role="status">Memeriksa detail sesi…</p> :
      result.kind === 'error' ? <AdminNotice notice={adminNotice('error',result.message)}
        actionLabel="Periksa lagi" onAction={result.retry ? refresh : undefined}/> : <>
        <dl className="admin-linked-session-facts">
          <div><dt>Kode sesi</dt><dd>{session.shortCode || 'Tidak tercatat'}</dd></div>
          <div><dt>Status sesi</dt><dd>{availability === 'expired' ? 'Kedaluwarsa' : session.statusLabel}</dd></div>
          <div><dt>Berlaku sampai</dt><dd>{stamp(session.expiresAt)}</dd></div>
          <div><dt>ID sesi</dt><dd><code>{session.id}</code></dd></div>
        </dl>
        {!showDraft && <>
          <section className={ruleClass} aria-labelledby="support-checkout-title">
            <div><h2 id="support-checkout-title">Checkout</h2>
              <p className="font-medium">{checkoutLabel[session.checkout.kind]}</p>
              {session.checkout.sources.map(source => <p key={source.label} className={captionClass}>{source.label}. {source.note}</p>)}
              {session.checkout.kind === 'unrecorded' && <p className={captionClass}>Tidak ada catatan bukan berarti sesi terbukti belum membayar.</p>}
            </div>
          </section>
          <section className={ruleClass} aria-labelledby="support-gallery-title">
            <div><h2 id="support-gallery-title">Galeri dan QR</h2>
              <p className="font-medium">{galleryLabel(session.gallery,availability)}</p>
              <p className={captionClass} role={wifi === 'checking' ? 'status' : undefined}>{lanLabel[wifi]}</p>
            </div>
            {allowQR && session.id===sessionId && availability==='active' && session.gallery==='wifi-stored' &&
              <AdminIssuedGalleryQR key={sessionId} sessionId={sessionId} expiresAt={session.expiresAt} adminToken={adminToken}/>}
          </section>
        </>}
        <section className={ruleClass} aria-labelledby="support-draft-title">
          <div><h2 id="support-draft-title">Draft lokal</h2>
            <p className="font-medium" role={local.kind === 'checking' ? 'status' : undefined}>{draftLabel[local.kind]}</p></div>
          {showDraft && local.asset && <>
            <div className="admin-linked-images">
              <figure><img src={local.asset.src} alt="Pratinjau draft untuk sesi ini" referrerPolicy="no-referrer"/>
                <figcaption>Salinan dari browser ini, bukan galeri tamu.</figcaption></figure>
            </div>
            <div><a className={buttonVariants({variant:'outline'})} href={local.asset.src} download={'jiwalu-draft-lokal.' + local.asset.extension}
              referrerPolicy="no-referrer" onClick={event => {
                if (!isExactLocalDraftAsset(session,local.asset)) {
                  event.preventDefault(); setRevision(n=>n+1);
                }
              }}>Unduh salinan lokal</a></div>
          </>}
          <div><h2>Langkah berikutnya</h2><p>{guidance(session,availability,wifi,local.kind,showDraft)}</p></div>
          <div className="flex flex-wrap gap-2">
            {!showDraft && local.kind === 'ready' && onOpenDraft && <AdminButton type="button"
              onClick={() => canOpenLocalDraft(session) ? onOpenDraft(session.id) : onExpiry(n=>n+1)}>Buka draft lokal</AdminButton>}
            <AdminButton type="button" variant="outline" onClick={refresh}>Periksa lagi</AdminButton>
          </div>
        </section>
      </>}
  </section>;
}
