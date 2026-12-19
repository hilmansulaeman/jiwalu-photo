import { useEffect, useMemo, useState } from 'react';
import { fetchPublishedPhotoFrames } from '../utils/customFrameConfig.js';
import { captureCountForFrame, getFrameChoices } from '../utils/boothPhotoPlan.js';
import FramePoseArtwork from './FramePoseArtwork.jsx';

const CATALOG_TIMEOUT_MS = 8000;

function FrameArtwork({src}) {
  const [missing, setMissing] = useState(false);
  return missing ? <span className="booth-frame-no-art">Gambar tidak tersedia</span> :
    <img className="booth-frame-art" src={src} alt="" loading="lazy" onError={() => setMissing(true)} />;
}

export default function BoothFramePicker({ authorized, frames, onFramesLoaded, previousFrame, onPick }) {
  const [status, setStatus] = useState('loading');
  const [retry, setRetry] = useState(0);
  const [selectedId, setSelectedId] = useState(previousFrame?.id || null);

  useEffect(() => {
    if (!authorized || frames) return;
    let current = true;
    const request = new AbortController();
    const timeout = setTimeout(() => {
      request.abort();
      if (current) setStatus('error');
    }, CATALOG_TIMEOUT_MS);
    fetchPublishedPhotoFrames({signal: request.signal})
      .then(results => {
        if (!current || request.signal.aborted) return;
        if (results.length) onFramesLoaded(results);
        setStatus(results.length ? 'ready' : 'empty');
      })
      .catch(() => { if (current && !request.signal.aborted) setStatus('error'); })
      .finally(() => clearTimeout(timeout));
    return () => {
      current = false;
      clearTimeout(timeout);
      request.abort();
    };
  }, [authorized, frames, onFramesLoaded, retry]);

  const choices = useMemo(() => getFrameChoices(frames || []), [frames]);
  const selected = choices.find(choice => choice.id === selectedId && captureCountForFrame(choice));
  const count = captureCountForFrame(selected);
  const compatible = choices.some(captureCountForFrame);
  const refresh = () => { onFramesLoaded(null); setSelectedId(null); setStatus('loading'); setRetry(value => value + 1); };

  return <section className="booth-photo-workflow booth-frame-before-camera" aria-labelledby="pick-booth-frame">
    <div className="booth-frame-preview">
      <header>
        <h1 id="pick-booth-frame">Pilih frame</h1>
        <p>Ketuk bingkai untuk melihat susunan fotonya.</p>
      </header>
      <div className="booth-frame-preview-stage">
        {selected ?
          <FramePoseArtwork
            layout={selected.custom}
            previewUrl={selected.custom.frameImage}
            className="booth-frame-pose-art"
            label={'Peta pose ' + selected.name + ': ' + selected.defaults.map(index => index + 1).join(', ')}
            matchPrint />
          : <div className="booth-frame-preview-placeholder">
            <svg aria-hidden="true" width="46" height="56" viewBox="0 0 46 56" fill="none">
              <rect x="5" y="2" width="36" height="52" rx="4" stroke="currentColor" strokeWidth="2"/>
              <path d="M11 32l8-9 7 6 4-4 5 7M11 43h24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              <circle cx="30" cy="16" r="3" fill="currentColor"/>
            </svg>
            <p>Pilih dari daftar untuk melihat pratinjau.</p>
          </div>}
      </div>
      <div className="booth-frame-preview-caption" aria-live="polite" aria-atomic="true">
        {selected && <>
          <strong>{selected.name}</strong>
          <span>Sesi ini mengambil {count} jepretan · {selected.count} kotak</span>
        </>}
      </div>
    </div>

    <div className="booth-frame-catalog">
      <header>
        <h2>Semua frame</h2>
        <span>{choices.length > 0 ? choices.length + ' bingkai' : 'Frame Photo'}</span>
      </header>
      <div className="booth-frame-catalog-scroll" role="region" aria-label="Daftar semua frame"
          tabIndex={choices.length ? 0 : undefined}>
        {!authorized && <p role="alert">Sesi belum siap. Minta operator mengecek pembayaran; jangan bayar ulang.</p>}
        {authorized && !frames && status === 'loading' && <p role="status">Memuat frame dari Dashboard…</p>}
        {authorized && !frames && status === 'error' && <p role="alert" className="booth-photo-error">Daftar frame belum bisa dimuat. Coba lagi tanpa bayar ulang.</p>}
        {authorized && !frames && status === 'empty' && <p role="status">Belum ada frame aktif yang siap dipakai. Minta operator cek Frame Photo di Dashboard.</p>}
        {authorized && !!choices.length && !compatible && <p role="status">Tidak ada frame yang sesuai untuk sesi foto.</p>}
        {authorized && !compatible && (frames || status !== 'loading') &&
          <button type="button" className="booth-frame-retry" onClick={refresh}>Coba muat frame lagi</button>}
        {choices.length > 0 && <div className="booth-frame-catalog-grid" role="group" aria-label="Pilihan frame">
          {choices.map(choice => {
            const expected = captureCountForFrame(choice);
            return <button type="button" key={choice.id} aria-pressed={selected?.id === choice.id} disabled={!authorized || !expected}
                onClick={() => setSelectedId(choice.id)}>
              <FrameArtwork key={choice.custom.frameImage} src={choice.custom.frameImage} />
              <strong>{choice.name}</strong>
              <small>{expected ? choice.count + ' kotak · ' + expected + ' jepretan' : 'Butuh ' + choice.required + ' pose · belum didukung'}</small>
            </button>;
          })}
        </div>}
      </div>
      {authorized && <footer>
        <button type="button" disabled={!selected} className="booth-frame-confirm"
          onClick={() => { if (selected && count) onPick(selected); }}>Lanjut ke kamera</button>
      </footer>}
    </div>
  </section>;
}
