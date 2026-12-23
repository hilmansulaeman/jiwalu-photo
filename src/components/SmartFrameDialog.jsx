import { useId, useRef, useState } from 'react';
import { checkFrameName, FRAME_NAME_HELP } from '../utils/adminFrameName.js';
import { frameMutationFailure } from '../utils/adminFrameFeedback.js';
import FrameMutationAlert from './FrameMutationAlert.jsx';
import { pairedCaptureCount, SMART_FRAME_PRESETS, SMART_FRAME_ROTATIONS, smartFrameLayout } from '../utils/smartFramePreset.js';
import FramePoseArtwork from './FramePoseArtwork.jsx';
import { AdminButton, AdminInput } from './ui/admin-form.jsx';
import { AdminDialog } from './ui/admin-overlay.jsx';

export default function SmartFrameDialog({ draft, onCancel, onConfirm, onReplace, preparing, fileError, restoreFocusRef, onFeedback }) {
  const [draftName, setDraftName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const nameID = useId();
  const nameInput = useRef(null);
  const { name, error: nameError } = checkFrameName(draftName);
  const showNameError = nameError && (nameTouched || Boolean(name));
  const [preset, setPreset] = useState('repeat');
  const [rotation, setRotation] = useState('normal');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const confirmPending = useRef(false);
  const hasSix = draft.slots.length === 6;
  const paired = pairedCaptureCount(draft.slots.length);

  const confirm = async event => {
    event.preventDefault();
    if (confirmPending.current || preparing) return;
    if (nameError) {
      setNameTouched(true);
      nameInput.current?.focus();
      return;
    }
    confirmPending.current = true;
    setBusy(true);
    try { await onConfirm(smartFrameLayout(draft, preset, rotation), name); }
    catch (cause) {
      const issue = frameMutationFailure('create', cause);
      setFeedback(issue);
      onFeedback(issue);
    }
    finally { confirmPending.current = false; setBusy(false); }
  };

  return <AdminDialog open title="Photolab Smart Frame System"
      description={`Ukuran tetap: ${draft.width} × ${draft.height} px`}
      className="jw-asset-dialog jw-asset-smart"
      showCloseButton={false} dismissDisabled={busy} initialFocusRef={nameInput} restoreFocusRef={restoreFocusRef}
      onOpenChange={open => { if (!open && !confirmPending.current) onCancel(); }}>
    <form className="jw-asset-smart-form" onSubmit={confirm} noValidate aria-busy={busy || preparing || undefined}>
      <div className="smart-frame-scroll">
        <div className="jw-asset-smart-name">
          <label htmlFor={nameID}>Nama bingkai</label>
          <AdminInput ref={nameInput} id={nameID} value={draftName} required autoComplete="off" disabled={busy}
            placeholder="Contoh: Denim Biru" aria-invalid={Boolean(showNameError) || undefined} aria-describedby={`${nameID}-help`}
            onChange={event => setDraftName(event.target.value)} />
          <p id={`${nameID}-help`} className={showNameError ? 'jw-asset-edit-error' : 'jw-asset-feedback'}
            role={showNameError ? 'alert' : undefined}>
            {showNameError ? nameError : `${FRAME_NAME_HELP} Nama ini tampil di pilihan pelanggan.`}
          </p>
        </div>
        <div className="jw-asset-smart-file">
          <span className="jw-asset-smart-filename" title={draft.originalName}><bdi>{draft.originalName}</bdi></span>
          <AdminButton type="button" variant="outline" size="sm" onClick={onReplace} disabled={busy || preparing}>Ganti file</AdminButton>
        </div>
        {preparing && <p role="status">Mendeteksi kotak foto…</p>}
        {fileError && <p className="jw-asset-edit-error" role="alert">{fileError} File sebelumnya tetap dipakai.</p>}
        {draft.convertedColorKey && <p>Bagian hijau di kotak foto akan disimpan transparan sebagai PNG, tanpa ubah ukuran.</p>}
        <p><strong>Kotak Foto Terdeteksi.</strong> {draft.slots.length} kotak ditemukan.
          {hasSix ? ' Berapa pose berbeda untuk mengisinya?' : ''}</p>
        <h4>Orientasi Frame</h4>
        <p>Kiri atau Kanan memutar foto agar tegak di layar yang dirotasi. Posisi kotak tetap.</p>
        <div className="smart-frame-rotation" role="group" aria-label="Orientasi Frame">
          {SMART_FRAME_ROTATIONS.map(option => <AdminButton variant="outline" key={option.id} type="button" disabled={busy}
            aria-pressed={rotation === option.id} onClick={() => setRotation(option.id)}>
            <span aria-hidden="true">{option.sign} </span>{option.label}
          </AdminButton>)}
        </div>
        {hasSix ? <div className="smart-frame-cards" role="group" aria-label="Pola isi enam kotak">
          {SMART_FRAME_PRESETS.map(option => <AdminButton variant="outline" type="button" key={option.id} disabled={busy}
              aria-pressed={preset === option.id} onClick={() => setPreset(option.id)}>
            <FramePoseArtwork layout={smartFrameLayout(draft, option.id, rotation)} previewUrl={draft.previewUrl} previewMasks={draft.previewMasks} />
            <strong>{option.label}</strong><small>{option.hint}</small>
          </AdminButton>)}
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
      <FrameMutationAlert feedback={feedback} />
      <footer className="jw-asset-actions jw-asset-actions-end">
        <AdminButton type="button" variant="outline" onClick={onCancel} disabled={busy}>Batal</AdminButton>
        <AdminButton type="submit" disabled={busy || preparing}>{busy ? 'Menyimpan…' : 'Simpan frame'}</AdminButton>
      </footer>
    </form>
  </AdminDialog>;
}
