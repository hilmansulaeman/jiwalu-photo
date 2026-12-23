import AdminPagination from './AdminPagination.jsx';
import AdminNotice, { adminNotice } from './AdminNotice.jsx';
import { AdminNumberHead, AdminNumberCell } from './AdminRecordNumber.jsx';
import { localPageOf } from '../utils/adminPagination.js';
import { checkFrameName, FRAME_NAME_HELP } from '../utils/adminFrameName.js';
import { frameFailure, frameMutationFailure, frameSuccess } from '../utils/adminFrameFeedback.js';
import FrameMutationAlert from './FrameMutationAlert.jsx';
import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { AdminButton, AdminInput } from './ui/admin-form.jsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from './ui/admin-dashboard-table.jsx';
import { AdminDialog, DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from './ui/admin-overlay.jsx';
import { Grid, List, Plus, Search } from './ui/icons.jsx';
import { readSmartFrameSlots, slotPoseIndex } from '../utils/smartFramePreset.js';
import './AdminFrameCatalog.css';

const titleFor = frame => frame.name?.trim() || 'Bingkai tanpa nama';
const slotsFor = slots => slots.length ? `${slots.length} kotak` : 'Tanpa kotak';
const photoShots = (frame, kind) => kind === 'foto' && typeof frame.boothShots === 'number' ? `${frame.boothShots} jepretan` : '';
const geometryOf = frame => {
  try { return JSON.parse(frame.slotJson || '{}') || {}; }
  catch { return {}; }
};
function savedSize(frame) {
  const {width, height} = geometryOf(frame);
  return [width,height].every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0) ? `${width}×${height} px` : '';
}
const paperLabels = new Map([['4r','4R'],['strip-2x6','Strip 2×6'],['5r','5R'],['6r','6R'],['a4','A4']]);
const paperLabel = value => paperLabels.get(String(value || '').toLowerCase());

function FrameLayoutText({ frame, kind, slots }) {
  const shots = photoShots(frame,kind);
  return <span className="jw-asset-layout">
    <span className="jw-asset-slots">{slotsFor(slots)}</span>
    {shots && <><span aria-hidden="true" className="jw-asset-layout-separator"> · </span><span className="jw-asset-slots">{shots}</span></>}
  </span>;
}

function FrameStatus({ active }) {
  return <span className="jw-asset-status" data-active={Boolean(active)}>
    <span className="jw-asset-status-dot" aria-hidden="true" />
    {active ? 'Aktif' : 'Nonaktif'}
  </span>;
}

function FramePreview({ frame, kind, slots }) {
  const meta = geometryOf(frame);
  const width = Number(meta.width) > 0 ? Number(meta.width) : 1080;
  const height = Number(meta.height) > 0 ? Number(meta.height) : 1920;
  const art = frame.url && !frame.url.startsWith('data:image/svg+xml') && !frame.url.startsWith('data:image/gif') ? frame.url : null;
  return <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} className="jw-asset-art">
    <rect width={width} height={height} fill="#fff" />
    {art && <image href={art} width={width} height={height} />}
    {slots.map((slot, i) => <g key={i}>
      {!art && <rect x={slot.x} y={slot.y} width={slot.width} height={slot.height} rx={slot.borderRadius || 0} fill="#e4e5e8"/>}
      <text x={slot.x + slot.width / 2} y={slot.y + slot.height / 2} fill="#34373d" stroke="#fff" strokeWidth="3" paintOrder="stroke"
        textAnchor="middle" dominantBaseline="central" fontWeight="700" fontSize={Math.min(slot.width,slot.height)*.42}>
        {kind === 'gif' ? i + 1 : slotPoseIndex(slot, i) + 1}
      </text></g>)}
  </svg>;
}

function FrameEntry({ frame, kind, onInspect }) {
  const name = titleFor(frame);
  const slots = readSmartFrameSlots(frame.slotJson);
  const dimensions = kind === 'foto' ? savedSize(frame) : '';
  const format = kind === 'foto' ? paperLabel(frame.paperSize) : '';
  return <li>
    <AdminButton type="button" variant="ghost" aria-label={name}
      aria-description={[slotsFor(slots),photoShots(frame,kind),frame.active ? 'aktif' : 'nonaktif',format,dimensions].filter(Boolean).join(', ')} aria-haspopup="dialog"
      className="jw-asset-item" onClick={event => onInspect(frame, event.currentTarget)}>
      <span className="jw-asset-thumb"><FramePreview frame={frame} kind={kind} slots={slots}/></span>
      <strong className="jw-asset-name" title={name}>{name}</strong>
      <FrameLayoutText frame={frame} kind={kind} slots={slots}/>
      <FrameStatus active={frame.active} />
      {(dimensions || format) && <span className="jw-asset-formats">{[format,dimensions].filter(Boolean).join(' · ')}</span>}
    </AdminButton>
  </li>;
}

function FrameTable({ frames, kind, onInspect }) {
  return <Table aria-label={kind === 'gif' ? 'Daftar bingkai GIF' : 'Daftar bingkai foto'} className="jw-asset-table" data-asset-kind={kind}>
    <TableHeader>
      <TableRow>
        <AdminNumberHead />
        <TableHead scope="col">Bingkai</TableHead><TableHead scope="col" className="jw-asset-table-slots">Susunan</TableHead><TableHead scope="col" className="jw-asset-table-status">Status</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>{frames.map((frame, index) => {
      const name = titleFor(frame);
      const slots = readSmartFrameSlots(frame.slotJson);
      return <TableRow key={frame.id}>
        <AdminNumberCell index={frame.catalogIndex ?? index} />
        <TableCell>
          <AdminButton type="button" variant="ghost" className="jw-asset-table-open" aria-haspopup="dialog" aria-label={name}
            onClick={event => onInspect(frame, event.currentTarget)}>
            <span className="jw-asset-thumb"><FramePreview frame={frame} kind={kind} slots={slots}/></span>
            <span className="jw-asset-name" title={name}>{name}</span>
          </AdminButton>
        </TableCell>
        <TableCell><FrameLayoutText frame={frame} kind={kind} slots={slots}/></TableCell>
        <TableCell><FrameStatus active={frame.active}/></TableCell>
      </TableRow>;
    })}</TableBody>
  </Table>;
}

export function AdminFrameCatalog({ kind='foto', canManage, onCreate, createRef, frames, total, view, onView, query, onQuery, loading, failed, onRetry, onInspect, onOrder, orderRef, managementReady = true, notice, onNoticeDismiss, onNoticeReload }) {
  const search = useRef(null);
  const isGif = kind === 'gif';
  const isList = view === 'list';
  const ready = !loading && !failed;
  return <div className="jw-asset-catalog">
    <header className="jw-asset-heading">
      <div>
        <h2>{isGif ? 'Bingkai GIF lama' : 'Bingkai foto'}</h2>
        <p>{isGif ? 'Koleksi lama saja. GIF otomatis disusun dari tiga foto sesi; LIVE memakai rekaman dengan bingkai foto yang dipilih pelanggan. Aset di sini tidak mengubah keduanya.'
          : canManage ? 'Hanya bingkai aktif yang muncul di pilihan pelanggan.' : 'Staf hanya dapat melihat bingkai.'}</p>
      </div>
      {canManage && <div className="jw-asset-heading-actions">
        {onOrder && !isGif && <AdminButton ref={orderRef} type="button" variant="outline" disabled={!managementReady} onClick={onOrder}>Urutkan</AdminButton>}
        <AdminButton ref={createRef} type="button" className="jw-asset-create gap-2" disabled={!managementReady} onClick={onCreate}><Plus size={14} aria-hidden="true"/> Buat Baru</AdminButton>
      </div>}
    </header>

    <div className="jw-asset-toolbar">
      <label className="jw-asset-search">
        <Search size={14} aria-hidden="true"/>
        <AdminInput ref={search} className="jw-asset-search-input" type="search" aria-label="Cari nama bingkai" placeholder="Cari nama bingkai…" value={query} onChange={event => onQuery(event.target.value)}/>
      </label>
      <span className="jw-asset-count" role="status">
        {ready && (query.trim() ? `${frames.length} dari ${total} bingkai` : `${total} bingkai`)}
      </span>
      <div className="jw-asset-toggle" role="group" aria-label="Tampilan katalog">
        {[['grid','Tampilan kisi',Grid],['list','Tampilan daftar',List]].map(([key,label,Icon]) =>
          <AdminButton variant="ghost" key={key} type="button" title={label} aria-label={label} aria-pressed={view === key} onClick={() => onView(key)}>
            <Icon size={14} aria-hidden="true"/>
          </AdminButton>)}
      </div>
    </div>

    {!isGif && <FrameMutationAlert feedback={notice} onDismiss={() => {
      onNoticeDismiss?.();
      search.current?.focus({preventScroll:true});
    }} onReload={onNoticeReload} reloading={loading} />}
    {loading && <p role="status" className="jw-asset-state">Memuat daftar bingkai…</p>}
    {!loading && failed && <AdminNotice notice={adminNotice('error', total ? 'Daftar terbaru belum dapat dimuat. Daftar terakhir tetap ditampilkan.' : 'Daftar bingkai tidak dapat dimuat.')} onAction={onRetry} actionLabel="Muat ulang" />}
    {!frames.length ? ready && <div className="jw-asset-state" role="status">
        <strong>{total ? 'Tidak ada hasil pencarian.' : 'Belum ada bingkai.'}</strong>
        <p>{total ? 'Coba kata lain atau hapus pencarian.' : canManage ? 'Gunakan Buat Baru untuk menambahkan bingkai.' : 'Bingkai yang tersimpan akan muncul di sini.'}</p>
      </div> : isList ? <FrameTable frames={frames} kind={kind} onInspect={onInspect}/> :
      <ul className="jw-asset-gallery" data-view="grid" aria-label={isGif ? 'Daftar bingkai GIF' : 'Daftar bingkai foto'}>
        {frames.map(frame => <FrameEntry key={frame.id} frame={frame} kind={kind} onInspect={onInspect} />)}
      </ul>}
  </div>;
}

// Add-asset dialogs used to clip everything after the first ten entries.
export function AdminStoredAssetPages({ assets, kind, loading, failed, busy, onRetry, children }) {
  const [page, setPage] = useState(1);
  const current = localPageOf(assets, page, 10);
  useLayoutEffect(() => {
    if (page !== current.page) setPage(current.page);
  }, [page, current.page]);

  if (loading) return <p className="jw-asset-state" role="status">Memuat aset tersimpan…</p>;
  if (failed) return <AdminNotice notice={adminNotice('error','Aset tersimpan tidak dapat dimuat.')} actionLabel="Muat ulang aset" onAction={onRetry} />;
  if (assets.length === 0) return <p className="jw-asset-state">Belum ada aset frame.</p>;
  return <>
    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-4">
      {children(current.rows)}
    </div>
    <AdminPagination {...current} rowCount={current.rows.length} label={`Halaman aset ${kind}`}
      busy={busy} onPageChange={setPage} />
  </>;
}

export function FrameOrderDialog({ initialFrames, onSave, onReload, onClose, restoreFocusRef, onFeedback }) {
  const [source,setSource] = useState(initialFrames);
  const [draft,setDraft] = useState(() => initialFrames.map(frame => frame.id));
  const [status,setStatus] = useState('');
  const [feedback,setFeedback] = useState(null);
  const [stale,setStale] = useState(false);
  const [busy,setBusy] = useState('');
  const inFlight = useRef(false);
  const cancel = useRef(null);
  const focusAfterMove = useRef(null);
  const staleReload = useRef(null);
  const dirty = draft.some((id,index) => id !== source[index]?.id);
  const entries = new Map(source.map(frame => [frame.id,frame]));

  useLayoutEffect(() => {
    if (stale && !busy) staleReload.current?.focus({preventScroll:true});
  }, [stale,busy]);

  useLayoutEffect(() => {
    if (!focusAfterMove.current) return;
    focusAfterMove.current.focus({preventScroll:true});
    focusAfterMove.current = null;
  }, [draft]);

  const move = (index, offset, control) => {
    const to = index + offset;
    if (inFlight.current || stale || to < 0 || to >= draft.length) return;
    const next = [...draft];
    [next[index], next[to]] = [next[to], next[index]];
    focusAfterMove.current = control;
    setDraft(next);
    setStatus(`${titleFor(entries.get(next[to]))} pindah ke nomor ${to + 1}. Belum disimpan.`);
  };

  const save = async () => {
    if (inFlight.current || stale || !dirty) return;
    inFlight.current = true;
    setBusy('save');
    setStatus('');
    try {
      await onSave(draft, source.map(frame => frame.id));
      onClose();
    } catch (cause) {
      const issue = frameMutationFailure('order', cause);
      setStale(issue.reload);
      setFeedback(issue);
      onFeedback(issue);
    } finally { inFlight.current = false; setBusy(''); }
  };

  const reload = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy('load');
    try {
      const newest = await onReload();
      if (!newest) throw new Error('not refreshed');
      setSource(newest);
      setDraft(newest.map(frame => frame.id));
      setStale(false);
      setFeedback(null);
      onFeedback(null);
      setStatus('Urutan terbaru dimuat. Perubahan lama tidak diterapkan.');
      window.requestAnimationFrame(() => cancel.current?.focus({preventScroll:true}));
    } catch {
      const issue = frameFailure('Urutan terbaru belum dapat dimuat. Daftar terakhir tidak berubah.', true);
      setFeedback(issue);
      onFeedback(issue);
    } finally { inFlight.current = false; setBusy(''); }
  };

  return <AdminDialog open title="Urutkan bingkai foto"
    description="Atur semua bingkai, termasuk yang nonaktif. Hanya bingkai aktif muncul di sesi foto baru."
    className="jw-asset-dialog jw-asset-order-dialog" dismissDisabled={Boolean(busy)}
    initialFocusRef={cancel} restoreFocusRef={restoreFocusRef}
    onOpenChange={open => {if (!open && !inFlight.current) onClose();}}>
    <ol className="jw-asset-order-list" aria-label="Urutan bingkai foto" aria-busy={Boolean(busy)}>
      {draft.map((id,index) => {
        const frame=entries.get(id);
        const name=titleFor(frame);
        return <li key={id} className="jw-asset-order-row">
          <span className="jw-asset-order-number">{index+1}</span>
          <div className="jw-asset-order-identity"><strong>{name}</strong><FrameStatus active={frame.active}/></div>
          <div role="group" aria-label={`Posisi ${name}`} className="jw-asset-order-movers">
            <AdminButton type="button" variant="outline" size="sm" aria-label={`Naikkan ${name}`}
              disabled={Boolean(busy) || stale} aria-disabled={index === 0 || Boolean(busy) || stale}
              onClick={event => move(index,-1,event.currentTarget)}>Naik</AdminButton>
            <AdminButton type="button" variant="outline" size="sm" aria-label={`Turunkan ${name}`}
              disabled={Boolean(busy) || stale} aria-disabled={index === draft.length-1 || Boolean(busy) || stale}
              onClick={event => move(index,1,event.currentTarget)}>Turun</AdminButton>
          </div>
        </li>;
      })}
    </ol>
    {status && <p role="status" className="jw-asset-feedback">{status}</p>}
    <FrameMutationAlert feedback={feedback} />
    {stale && <AdminButton ref={staleReload} type="button" variant="outline" onClick={reload} disabled={Boolean(busy)}>
      {busy === 'load' ? 'Memuat…' : 'Muat urutan terbaru'}
    </AdminButton>}
    <div className="jw-asset-actions jw-asset-actions-end">
      <AdminButton ref={cancel} type="button" variant="outline" onClick={onClose} disabled={Boolean(busy)}>Batal</AdminButton>
      <AdminButton type="button" onClick={save} disabled={Boolean(busy) || stale || !dirty}>{busy === 'save' ? 'Menyimpan…' : 'Simpan urutan'}</AdminButton>
    </div>
  </AdminDialog>;
}

export function FrameInspector({ frame, kind='foto', canManage, onClose, onRename, onToggleActive, onDelete, restoreFocusRef, onFeedback }) {
  const name = titleFor(frame);
  const slots = readSmartFrameSlots(frame.slotJson);
  const actionTrigger = useRef(null);
  const renameTrigger = useRef(null);
  const cancelDelete = useRef(null);
  const renameField = useRef(null);
  const renameID = useId();
  const editOpening = useRef(false);
  const returnToControl = useRef(null);
  const [mode,setMode] = useState('details');
  const [draftName,setDraftName] = useState('');
  const [pending,setPending] = useState(false);
  const [feedback,setFeedback] = useState(null);
  const pendingRef = useRef(false);
  const confirmDelete = mode === 'delete';
  const rename = mode === 'rename';
  const { name: cleanedName, error: nameError } = checkFrameName(draftName);
  const editingName = !nameError && cleanedName !== frame.name;
  const displayedSize = kind === 'foto' ? savedSize(frame) : '';
  const format = kind === 'foto' ? paperLabel(frame.paperSize) : '';

  useLayoutEffect(() => {
    if (confirmDelete) cancelDelete.current?.focus({preventScroll:true});
    else if (rename) renameField.current?.focus({preventScroll:true});
    else if (returnToControl.current && !pending) {
      const control = returnToControl.current === 'rename' ? renameTrigger : actionTrigger;
      returnToControl.current = null;
      control.current?.focus({preventScroll:true});
    }
  }, [confirmDelete,rename,pending]);

  const exitEdit = () => {
    returnToControl.current = rename ? 'rename' : 'menu';
    setMode('details');
    setFeedback(null);
  };

  const showFeedback = issue => {
    setFeedback(issue);
    onFeedback?.(issue);
  };
  const result = kind === 'foto' ? <FrameMutationAlert feedback={feedback} />
    : feedback && <AdminNotice notice={feedback} />;

  const run = async (mutation, action, legacyFailure) => {
    if (pendingRef.current || !canManage) return;
    pendingRef.current = true;
    setPending(true);
    if (kind === 'gif' || feedback?.tone === 'success') setFeedback(null);
    try { await action(); }
    catch (cause) {
      showFeedback(kind === 'foto' ? frameMutationFailure(mutation, cause) :
        frameFailure(cause?.status === 409 ? 'Bingkai berubah di tempat lain. Muat ulang katalog, lalu coba lagi.' : legacyFailure));
    } finally { pendingRef.current = false; setPending(false); }
  };

  const startEdit = next => {
    // A menu item must not steal focus back while we switch to confirmation.
    editOpening.current = next === 'delete';
    setFeedback(null);
    if (next === 'rename') setDraftName(frame.name || '');
    setMode(next);
  };

  return <AdminDialog open
    title={confirmDelete ? 'Hapus bingkai?' : rename ? 'Ubah nama bingkai' : name}
    description={confirmDelete ? `Bingkai “${name}” akan dihapus.` : undefined}
    className={mode === 'details' ? 'jw-asset-dialog jw-asset-inspector jw-asset-inspector-detail' : 'jw-asset-dialog jw-asset-inspector'}
    restoreFocusRef={restoreFocusRef}
    dismissDisabled={pending} showCloseButton={mode === 'details'}
    onOpenChange={open => { if (!open && !pendingRef.current) { if (mode === 'details') onClose(); else exitEdit(); } }}>
    {confirmDelete ? <>
      {result}
      <div className="jw-asset-actions">
        <AdminButton ref={cancelDelete} type="button" variant="outline" disabled={pending} onClick={exitEdit}>Batal</AdminButton>
        <AdminButton type="button" variant="destructive" disabled={pending} onClick={() => run('delete', async () => { await onDelete(frame.id); exitEdit(); }, 'Bingkai belum terhapus. Daftar terakhir tidak berubah.')}>
          {pending ? 'Menghapus…' : 'Hapus Bingkai'}
        </AdminButton>
      </div>
    </> : rename ? <form className="jw-asset-rename" onSubmit={event => {
      event.preventDefault();
      if (!editingName || !canManage) return;
      run('rename', async () => {
        await onRename(frame,cleanedName);
        exitEdit();
        showFeedback(frameSuccess(`Nama tersimpan: “${cleanedName}”.`));
      }, 'Nama belum terkonfirmasi. Nama terakhir tetap ditampilkan.');
    }}>
      <label htmlFor={renameID}>Nama bingkai</label>
      <AdminInput id={renameID} ref={renameField} value={draftName} autoComplete="off" disabled={pending}
        aria-invalid={Boolean(draftName && nameError) || undefined} aria-describedby={`${renameID}-help`}
        onChange={event => setDraftName(event.target.value)} />
      <p id={`${renameID}-help`} className="jw-asset-feedback">{draftName && nameError ? nameError : FRAME_NAME_HELP}</p>
      {result}
      <div className="jw-asset-actions jw-asset-actions-end">
        <AdminButton type="button" variant="outline" disabled={pending} onClick={exitEdit}>Batal</AdminButton>
        <AdminButton type="submit" disabled={pending || !editingName}>{pending ? 'Menyimpan…' : 'Simpan nama'}</AdminButton>
      </div>
    </form> : <div className="jw-asset-inspector-view">
      <div className="jw-asset-inspector-main">
        <div className="jw-asset-inspector-body">
          <div className="jw-asset-inspector-preview">
            <FramePreview frame={frame} kind={kind} slots={slots}/>
          </div>
          <dl>
            <div><dt>Susunan</dt><dd><FrameLayoutText frame={frame} kind={kind} slots={slots}/></dd></div>
            {kind === 'foto' && !photoShots(frame,kind) && 'boothShots' in frame &&
              <div><dt>Jepretan</dt><dd>Tidak tersedia untuk booth</dd></div>}
            {kind === 'foto' && <div><dt>Ukuran tersimpan</dt><dd>{displayedSize || 'Tidak tercatat'}</dd></div>}
            {format && <div><dt>Format cetak</dt><dd>{format}</dd></div>}
            <div><dt>{kind === 'gif' ? 'Status di koleksi lama' : 'Status'}</dt><dd><FrameStatus active={frame.active}/></dd></div>
          </dl>
        </div>
        {result}
      </div>
      {canManage && <footer className="jw-asset-inspector-footer">
        {kind === 'foto' && onRename &&
          <AdminButton ref={renameTrigger} type="button" disabled={pending} onClick={() => startEdit('rename')}>Ubah nama</AdminButton>}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <AdminButton ref={actionTrigger} type="button" variant="outline" disabled={pending}>
              {pending ? 'Menyimpan…' : 'Tindakan'}
            </AdminButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="jw-asset-inspector-menu" side="top" align="end" sideOffset={6}
            onCloseAutoFocus={event => {
              if (editOpening.current) { event.preventDefault(); editOpening.current = false; }
            }}>
            <DropdownMenuItem onSelect={() => {
              returnToControl.current = 'menu';
              run('toggle', async () => {
                await onToggleActive(frame);
                if (kind === 'foto') showFeedback(frameSuccess(`Bingkai “${name}” ${frame.active ? 'dinonaktifkan' : 'diaktifkan'}.`));
              }, 'Status belum terkonfirmasi. Status terakhir tetap ditampilkan.');
            }}>{frame.active?'Nonaktifkan Frame':'Aktifkan Frame'}</DropdownMenuItem>
            <DropdownMenuSeparator/>
            <DropdownMenuItem variant="destructive" className="jw-asset-delete" onSelect={() => startEdit('delete')}>Hapus Bingkai</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </footer>}
    </div>}
  </AdminDialog>;
}
