import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { RotateCcw, Upload } from 'lucide-react';
import { BOOTH_PHOTO_EFFECTS } from '../utils/boothPhotoPlan.js';
import { applyBoothPhotoMatrices, getBoothPhotoMatrices } from '../utils/boothPhotoFilters.js';
import { backendRequest } from '../utils/backendApi.js';
import {
  ADMIN_FILTER_PREVIEW_HEIGHT, ADMIN_FILTER_PREVIEW_WIDTH, ADMIN_FILTER_SAMPLE_ACCEPT,
  rasterFromAdminFilterSource, readAdminFilterSample,
} from '../utils/adminFilterSample.js';
import { AdminPageHeader } from './AdminUi.jsx';
import AdminNotice, { adminNotice, adminErrorText } from './AdminNotice.jsx';
import { AdminButton } from './ui/admin-form.jsx';
import sample from '../assets/booth-filter-sample.svg?inline';

function FilterProof({ effect, raster, sourceFailed }) {
  const canvas = useRef(null);
  const [painted,setPainted] = useState(false);
  const [failed,setFailed] = useState(false);
  useLayoutEffect(() => {
    if (!raster) { setPainted(false); setFailed(false); return; }
    try {
      const ctx = canvas.current.getContext('2d', {willReadFrequently:true});
      if (!ctx) throw new Error('No raster preview');
      const {width,height} = raster;
      ctx.clearRect(0,0,width,height);
      ctx.drawImage(raster,0,0);
      const matrices = getBoothPhotoMatrices(effect.id);
      if (matrices) {
        const photo = ctx.getImageData(0,0,width,height);
        applyBoothPhotoMatrices(photo.data,matrices);
        ctx.putImageData(photo,0,0);
      }
      setFailed(false);
      setPainted(true);
    } catch { setPainted(false); setFailed(true); }
  },[raster,effect.id]);
  return <figure className="admin-filter-card">
    <figcaption>{effect.name}</figcaption>
    <div className="admin-filter-photo">
      <canvas width={ADMIN_FILTER_PREVIEW_WIDTH} height={ADMIN_FILTER_PREVIEW_HEIGHT} ref={canvas}
        role="img" aria-label={'Pratinjau ' + effect.name} hidden={!painted} />
      {!painted && <span>{failed || sourceFailed ? 'Pratinjau tidak tersedia.' : 'Memuat pratinjau…'}</span>}
    </div>
  </figure>;
}

// The legacy API lists only active legacy records. Neither names nor CSS from
// that list may register a new effect, override a preset, or enter the canvas.
function LegacyFilterList({ token }) {
  const [open,setOpen] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const [list,setList] = useState(null);
  const [readError,setReadError] = useState('');
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setReadError('');
    setList(null);
    backendRequest('/api/admin/filters', token, {signal:controller.signal}).then(rows => {
      if (!Array.isArray(rows) || rows.some(row => !row || typeof row.name !== 'string')) throw new Error('Invalid legacy catalog');
      if (!controller.signal.aborted) setList(rows.filter(row => row.active !== false).map(row => row.name));
    }).catch(error => {
      if (!controller.signal.aborted) setReadError(adminErrorText(error,'Daftar lama tidak dapat dimuat.'));
    });
    return () => controller.abort();
  },[open,token,attempt]);
  return <div className="admin-filter-legacy">
    <AdminButton type="button" variant="ghost" aria-expanded={open} aria-controls={id}
      onClick={() => setOpen(value => !value)}>Filter kustom lama</AdminButton>
    {open && <div id={id}>
      <p>Hanya entri lama berstatus aktif yang tercantum. Filter kustom tidak tersedia di booth.</p>
      {readError ? <AdminNotice notice={adminNotice('error',readError,{title:'Filter lama belum tersedia'})}
        actionLabel="Muat ulang daftar lama" onAction={() => setAttempt(n => n + 1)} />
        : !list ? <p role="status">Memuat daftar lama…</p>
        : !list.length ? <p>Tidak ada filter kustom lama berstatus aktif.</p>
        : <ul>{list.map((name,index) => <li key={index}>{name}</li>)}</ul>}
    </div>}
  </div>;
}


export default function AdminBoothFilters({ adminToken }) {
  const input = useRef(null);
  const picker = useRef(null);
  const pending = useRef(null);
  const helpId = useId();
  const [defaultRaster,setDefaultRaster] = useState(null);
  const [defaultFailed,setDefaultFailed] = useState(false);
  const [localRaster,setLocalRaster] = useState(null);
  const [busy,setBusy] = useState(false);
  const [sampleError,setSampleError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    rasterFromAdminFilterSource(sample,controller.signal).then(raster => {
      if (!controller.signal.aborted) setDefaultRaster(raster);
    }).catch(() => { if (!controller.signal.aborted) setDefaultFailed(true); });
    return () => controller.abort();
  },[]);
  useEffect(() => () => pending.current?.abort(),[]);

  async function chooseSample(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setSampleError('');
    setBusy(true);
    try {
      const raster = await readAdminFilterSample(file,controller.signal);
      if (!controller.signal.aborted) setLocalRaster(raster);
    } catch (error) {
      if (!controller.signal.aborted) setSampleError(error?.message || 'Foto contoh tidak dapat dibaca.');
    } finally {
      if (pending.current === controller && !controller.signal.aborted) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  function restoreSample() {
    pending.current?.abort();
    pending.current = null;
    setLocalRaster(null);
    setSampleError('');
    setBusy(false);
    picker.current?.focus();
  }

  return <section className="admin-ui-panel admin-filter-page">
    <AdminPageHeader title="Filter foto" description="Bandingkan efek booth pada foto yang sama, tanpa mengubah bingkai.">
      <input ref={input} type="file" accept={ADMIN_FILTER_SAMPLE_ACCEPT} onChange={chooseSample} hidden />
      <AdminButton type="button" ref={picker} onClick={() => input.current?.click()} aria-describedby={helpId}>
        <Upload aria-hidden="true" /> Pakai foto contoh
      </AdminButton>
      {(localRaster || busy) && <AdminButton type="button" variant="outline" onClick={restoreSample}>
        <RotateCcw aria-hidden="true" /> Kembalikan contoh bawaan
      </AdminButton>}
    </AdminPageHeader>
    <div className="admin-filter-sample-info">
      <p id={helpId}>JPG atau PNG, maks. 10 MB. Foto contoh tidak diunggah.</p>
      <p role="status">{busy ? 'Menyiapkan foto contoh…' : localRaster ? 'Memakai foto dari perangkat ini.' : ''}</p>
    </div>
    {sampleError && <AdminNotice notice={adminNotice('error',sampleError,{title:'Foto contoh tidak bisa digunakan'})} />}
    <ul className="admin-filter-grid" role="list" aria-label="Efek di booth" aria-busy={busy}>
      {BOOTH_PHOTO_EFFECTS.map(effect => <li key={effect.id}>
        <FilterProof effect={effect} raster={localRaster || defaultRaster} sourceFailed={!localRaster && defaultFailed} />
      </li>)}
    </ul>
    <LegacyFilterList token={adminToken} />
  </section>;
}
