import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {AdminButton} from './ui/admin-form.jsx';
import {backendRequest} from '../utils/backendApi.js';
import {paymentReference,formatPaymentWib} from '../utils/adminPaymentPresentation.js';
import {readLANGalleryOrigin,validateLANGalleryOrigin} from '../utils/boothPhotoDelivery.js';

export function originalGalleryQR(data,id,origin,expiry,now=Date.now()) {
  if (!paymentReference(id) || !validateLANGalleryOrigin(origin) || data?.sessionId!==id ||
      typeof data.expiresAt!=='string' || !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(data.expiresAt) ||
      !Number.isFinite(expiry) || Date.parse(data.expiresAt)!==expiry || expiry<=now) return '';
  const prefix=origin+'/g/'+id+'/';
  return typeof data.guestUrl==='string' && data.guestUrl.startsWith(prefix) &&
    /^[A-Za-z0-9_-]{43}$/.test(data.guestUrl.slice(prefix.length)) &&
    data.guestUrl.length===prefix.length+43 ? data.guestUrl : '';
}
const messageFor=code=>({
  401:'Silakan masuk kembali untuk melihat QR.',403:'Akun ini tidak memiliki akses ke QR sesi ini.',
  404:'QR untuk sesi ini tidak tersedia.',409:'QR asli tidak bisa dipastikan. Tidak ada QR baru yang dibuat.',
  410:'Masa akses galeri ini sudah berakhir.',503:'Galeri Wi-Fi asli belum tersedia. Sambungkan booth ke Wi-Fi yang dipakai saat sesi.',
})[code] || 'QR belum bisa ditampilkan. Periksa koneksi booth, lalu coba lagi.';

// Only an explicit click requests the original URL. Never navigate, cache, copy,
// download, log or request the guest resource, including while rendering the QR.
export default function AdminIssuedGalleryQR({sessionId,expiresAt,adminToken}) {
  const [view,setView]=useState({kind:'idle'});
  const req=useRef(null);
  const close=()=>{ req.current?.abort();req.current=null;setView({kind:'idle'}); };
  useLayoutEffect(()=>{
    close();
    const hide=()=>{if(document.hidden)close();};
    const authChanged=event=>{if(event.key===null || event.key==='urbanmenphoto_admin_token')close();};
    document.addEventListener('visibilitychange',hide);
    window.addEventListener('storage',authChanged);
    window.addEventListener('offline',close);
    window.addEventListener('pagehide',close);
    return ()=>{
      req.current?.abort(); req.current=null;
      document.removeEventListener('visibilitychange',hide);window.removeEventListener('storage',authChanged);
      window.removeEventListener('offline',close);window.removeEventListener('pagehide',close);
    };
  },[sessionId,adminToken,expiresAt]);
  useEffect(()=>{
    if(view.kind!=='ready')return;
    const timer=setTimeout(()=>setView({kind:'notice',message:expiresAt<=Date.now()?messageFor(410):'QR disembunyikan. Tampilkan lagi jika diperlukan.'}),Math.max(0,Math.min(60000,expiresAt-Date.now())));
    return ()=>clearTimeout(timer);
  },[view,expiresAt]);
  async function reveal() {
    if(req.current || !adminToken || !paymentReference(sessionId))return;
    if(expiresAt<=Date.now()){setView({kind:'notice',message:messageFor(410)});return;}
    const ctl=new AbortController();req.current=ctl;setView({kind:'loading'});
    const timeout=setTimeout(()=>{if(req.current===ctl){req.current=null;ctl.abort();setView({kind:'notice',message:messageFor(0)});}},7000);
    try {
      const data=await backendRequest('/api/admin/sessions/'+encodeURIComponent(sessionId)+'/gallery-qr',adminToken,{
        apiBase:window.location.origin,method:'GET',mode:'same-origin',credentials:'omit',cache:'no-store',redirect:'error',
        referrerPolicy:'no-referrer',expectedStatus:200,signal:ctl.signal});
      if(ctl.signal.aborted)return;
      const origin=await readLANGalleryOrigin(ctl.signal);
      if(ctl.signal.aborted)return;
      const url=originalGalleryQR(data,sessionId,origin,expiresAt);
      if(!url){setView({kind:'notice',message:!origin?messageFor(503):'QR tidak cocok dengan sesi atau alamat galeri ini.'});return;}
      setView({kind:'ready',url});
    } catch (error) {if(!ctl.signal.aborted)setView({kind:'notice',message:messageFor(error?.status)});}
    finally {clearTimeout(timeout);if(req.current===ctl)req.current=null;}
  }
  return <div className="flex flex-col items-start gap-2">
    <AdminButton variant="outline" type="button" disabled={view.kind==='loading'}
      aria-expanded={view.kind==='ready'} onClick={view.kind==='ready'?close:reveal}>
      {view.kind==='loading'?'Memeriksa QR…':view.kind==='ready'?'Sembunyikan QR':'Tampilkan ulang QR'}</AdminButton>
    {view.kind==='notice' && <p role="status" className="text-sm">{view.message}</p>}
    {view.kind==='ready' && <figure className="max-w-full space-y-2">
      <QRCodeSVG value={view.url} size={224} marginSize={4} level="M" bgColor="#ffffff" fgColor="#000000"
        className="block h-auto max-w-full" role="img" title="QR galeri sesi ini" aria-label="QR galeri sesi ini"/>
      <figcaption className="text-sm">Pindai dengan HP di Wi-Fi booth. Berlaku sampai {formatPaymentWib(new Date(expiresAt).toISOString())}.</figcaption>
    </figure>}
  </div>;
}
