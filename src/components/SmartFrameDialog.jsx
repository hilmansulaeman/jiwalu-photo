import { useEffect, useId, useRef, useState } from 'react';
import { pairedCaptureCount, SMART_FRAME_PRESETS, SMART_FRAME_ROTATIONS, smartFrameLayout } from '../utils/smartFramePreset.js';
import FramePoseArtwork from './FramePoseArtwork.jsx';

export default function SmartFrameDialog({ draft, onCancel, onConfirm }) {
  const [preset, setPreset] = useState('repeat');
  const [rotation, setRotation] = useState('normal');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirmPending = useRef(false);
  const dialog = useRef(null);
  const titleId = useId();
  const hasSix = draft.slots.length === 6;
  const paired = pairedCaptureCount(draft.slots.length);

  useEffect(() => {
    const previous = document.activeElement;
    dialog.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);

  const onKeyDown = event => {
    if (event.key === 'Escape' && !confirmPending.current) { event.preventDefault(); onCancel(); }
    if (event.key !== 'Tab') return;
    const focusable = [...dialog.current.querySelectorAll('button:not(:disabled)')];
    const start = focusable[0], end = focusable.at(-1);
    if (!start) { event.preventDefault(); return; }
    if (event.shiftKey && (document.activeElement === start || document.activeElement === dialog.current)) {
      event.preventDefault(); end.focus();
    } else if (!event.shiftKey && document.activeElement === end) {
      event.preventDefault(); start.focus();
    }
  };

  const confirm = async () => {
    if (confirmPending.current) return;
    confirmPending.current = true;
    setBusy(true);
    setError('');
    try { await onConfirm(smartFrameLayout(draft, preset, rotation)); }
    catch (cause) { setError(cause?.message || 'Frame belum tersimpan. Coba lagi.'); }
    finally { confirmPending.current = false; setBusy(false); }
  };

  return <div className="smart-frame-overlay">
    <section ref={dialog} className="smart-frame-dialog" role="dialog" aria-modal="true"
        aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown}>
      <header>
        <h3 id={titleId}>Photolab Smart Frame System</h3>
        <p>Ukuran tetap: {draft.width} × {draft.height} px</p>
        {draft.convertedColorKey && <p>Bagian hijau di kotak foto akan disimpan transparan sebagai PNG, tanpa ubah ukuran.</p>}
        <p><strong>Kotak Foto Terdeteksi.</strong> {draft.slots.length} kotak ditemukan.
          {hasSix ? ' Berapa pose berbeda untuk mengisinya?' : ''}</p>
      </header>
      <div className="smart-frame-scroll">
        <h4>Orientasi Frame</h4>
        <p>Kiri atau Kanan memutar foto agar tegak di layar yang dirotasi. Posisi kotak tetap.</p>
        <div className="smart-frame-rotation" role="group" aria-label="Orientasi Frame">
          {SMART_FRAME_ROTATIONS.map(option => <button key={option.id} type="button" disabled={busy}
            aria-pressed={rotation === option.id} onClick={() => setRotation(option.id)}>
            <span aria-hidden="true">{option.sign} </span>{option.label}
          </button>)}
        </div>
        {hasSix ? <div className="smart-frame-cards" role="group" aria-label="Pola isi enam kotak">
          {SMART_FRAME_PRESETS.map(option => <button type="button" key={option.id} disabled={busy}
              aria-pressed={preset === option.id} onClick={() => setPreset(option.id)}>
            <FramePoseArtwork layout={smartFrameLayout(draft, option.id, rotation)} previewUrl={draft.previewUrl} previewMasks={draft.previewMasks} />
            <strong>{option.label}</strong><small>{option.hint}</small>
          </button>)}
        </div> : <div className="smart-frame-default">
          {!draft.slots.length && <p>Tidak ada lubang terdeteksi. Jika disimpan, satu kotak bawaan akan dipakai.</p>}
          {paired && <p className="smart-frame-requirement">
            {draft.slots.length} kotak memakai {paired} jepretan. Urutan foto diulang pada kelompok kotak berikutnya.
          </p>}
          <FramePoseArtwork layout={smartFrameLayout(draft, preset, rotation)} previewUrl={draft.previewUrl} previewMasks={draft.previewMasks} />
        </div>}
        {hasSix && <p className="smart-frame-requirement">{preset === 'six'
          ? 'Pola 123456 disimpan. Saat sesi foto, 6 kotak memakai 3 jepretan dengan urutan 123|123.'
          : 'Saat sesi foto, 6 kotak selalu memakai 3 jepretan.'}</p>}
      </div>
      <footer>
        {error && <p role="alert">{error}</p>}
        <button type="button" onClick={onCancel} disabled={busy}>Batal</button>
        <button type="button" className="smart-frame-submit" onClick={confirm} disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan frame'}</button>
      </footer>
    </section>
  </div>;
}
