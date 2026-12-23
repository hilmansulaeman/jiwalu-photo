import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { backendRequest, getFramePhotoApiUrl } from '../utils/backendApi.js';
import { detectSmartFrameFile } from '../utils/smartFrameDetection.js';
import { makeSmartFramePayload } from '../utils/smartFramePreset.js';
import { checkFrameName } from '../utils/adminFrameName.js';
import { frameMutationFailure, frameSuccess } from '../utils/adminFrameFeedback.js';
import FrameMutationAlert from './FrameMutationAlert.jsx';
import { normalizePublishedPhotoFrames } from '../utils/customFrameConfig.js';
import { captureCountForFrame, getFrameChoices } from '../utils/boothPhotoPlan.js';
import SmartFrameDialog from './SmartFrameDialog.jsx';
import { FRAME_PHOTO_WIDTH, FRAME_PHOTO_HEIGHT, FRAME_PHOTO_SIZE_TEXT, localFrameAssetURL, requireFramePhotoSize, uploadFramePhoto, createBlankFramePhoto } from '../utils/framePhotoSize.js';
import {
  Plus, UploadCloud
} from './ui/icons.jsx';

const requestFramePhoto = (path, token, options = {}) => backendRequest(path, token, {
  ...options, apiBase: getFramePhotoApiUrl(), cache: 'no-store', redirect: 'error',
});

import { AdminFrameCatalog, AdminStoredAssetPages, FrameInspector, FrameOrderDialog } from './AdminFrameCatalog.jsx';
import { AdminButton, AdminInput } from './ui/admin-form.jsx';
import { AdminDialog } from './ui/admin-overlay.jsx';

const validFrame = frame => typeof frame?.id === 'string' && Boolean(frame.id) && typeof frame.name === 'string' &&
  typeof frame.active === 'boolean' && typeof frame.imageUrl === 'string' && typeof frame.slotJson === 'string';

function checkedCatalog(frames) {
  if (!Array.isArray(frames) || !frames.every(validFrame) ||
      new Set(frames.map(frame => frame.id)).size !== frames.length) {
    throw new Error('Daftar bingkai belum terkonfirmasi.');
  }
  return frames;
}

function sameFrameJSON(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameFrameJSON(a[key], b[key]));
}

function isNamedFrameReceipt(saved, expected) {
  if (!validFrame(saved)) return false;
  const { slotJson, ...fields } = expected;
  if (Object.entries(fields).some(([key, value]) => saved[key] !== value)) return false;
  try {
    // Go/JSONB may canonicalize property order between the request and receipt.
    return sameFrameJSON(JSON.parse(slotJson), JSON.parse(saved.slotJson));
  } catch { return false; }
}

function frameSaveError(frameReason, status) {
  return Object.assign(new Error('Frame save could not be confirmed.'), { frameReason, status });
}

// Both creation paths use the same receipt and one new ID for the draft.
// Confirm a possibly committed POST before retrying, and always keep staged artwork.
async function savePhotoFrame(adminToken, pending, prefix, makeDraft, stageImage) {
  pending.id ??= prefix + Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
  const payload = () => ({ id: pending.id, ...makeDraft(pending.imageUrl) });
  if (pending.unconfirmed) {
    const latest = checkedCatalog(await requestFramePhoto('/api/admin/frames', adminToken));
    const stored = latest.find(frame => frame.id === pending.id);
    if (stored) {
      if (!pending.imageUrl || !isNamedFrameReceipt(stored, payload())) throw frameSaveError('saved-different');
      pending.unconfirmed = false;
      return stored;
    }
    pending.unconfirmed = false;
  }
  if (!pending.imageUrl) pending.imageUrl = await stageImage();
  const body = payload();
  pending.unconfirmed = true;
  let saved;
  try {
    saved = await requestFramePhoto('/api/admin/frames', adminToken, {
      method: 'POST', body: JSON.stringify(body),
    });
  } catch (cause) {
    if (cause?.status >= 400 && cause.status < 500 && cause.status !== 408) pending.unconfirmed = false;
    throw cause;
  }
  if (!isNamedFrameReceipt(saved, body)) throw frameSaveError('unconfirmed');
  pending.unconfirmed = false;
  return saved;
}

async function stageFrameImage(file, filename, adminToken) {
  try { return await uploadFramePhoto(file, filename, getFramePhotoApiUrl(), adminToken); }
  catch (cause) { throw frameSaveError('upload', cause?.status); }
}

export default function FrameManager({ adminToken, canManage = false }) {

  const [frames, setFrames] = useState([]);
  const [loadingFrames, setLoadingFrames] = useState(true);
  const [frameError, setFrameError] = useState(false);
  const [catalogNotice, setCatalogNotice] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('grid');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAssetModal, setShowAssetModal] = useState(false);
  const [showOrderDialog, setShowOrderDialog] = useState(false);
  const [selectedFrameID, setSelectedFrameID] = useState(null);
  const frameTrigger = useRef(null);
  const createTrigger = useRef(null);
  const orderTrigger = useRef(null);
  const catalogRead = useRef(0);

  const loadFrames = useCallback(async () => {
    const request = ++catalogRead.current;
    setLoadingFrames(true);
    setFrameError(false);
    try {
      const stored = checkedCatalog(await requestFramePhoto('/api/admin/frames', adminToken));
      if (catalogRead.current !== request) return null;
      setFrames(stored);
      return stored;
    } catch {
      if (catalogRead.current === request) setFrameError(true);
      return null;
    } finally {
      if (catalogRead.current === request) setLoadingFrames(false);
    }
  }, [adminToken]);

  useEffect(() => {
    loadFrames();
    return () => { catalogRead.current++; };
  }, [loadFrames]);

  const catalog = useMemo(() => {
    // Do not expose disabled photos to customers. Override active only here so
    // operators can see the exact count this design would use after activation.
    const compatible = getFrameChoices(normalizePublishedPhotoFrames(
      frames.map(frame => ({ ...frame, active: true })), getFramePhotoApiUrl(),
    ));
    const counts = new Map(compatible.map(frame => [frame.id, captureCountForFrame(frame)]));
    return frames.map((frame, index) => ({
      ...frame, url: frame.imageUrl, catalogIndex: index,
      boothShots: counts.get('custom_' + frame.id) ?? null,
    }));
  }, [frames]);
  const term = searchQuery.trim().toLowerCase();
  const filteredFrames = catalog.filter(frame => !term || frame.name.toLowerCase().includes(term));
  const selectedFrame = catalog.find(frame => frame.id === selectedFrameID);

  const closeFrameOptions = () => setSelectedFrameID(null);
  const dialogOpen = Boolean(selectedFrame) || (canManage && (showCreateModal || showAssetModal || showOrderDialog));
  // A dismissed dialog leaves its last result visible without reading it twice.
  const recordDialogFeedback = feedback => setCatalogNotice(feedback ? { ...feedback, announce: false } : null);

  const handleFrameSaved = stored => {
    setFrames(previous => [stored, ...previous.filter(frame => frame.id !== stored.id)]);
    setShowCreateModal(false);
    setShowAssetModal(false);
    setCatalogNotice(frameSuccess(`Bingkai “${stored.name}” tersimpan.`));
    loadFrames();
  };

  const handleCreateBlankFrame = async (name, slots, pending) => {
    if (!canManage) throw frameSaveError('authorization', 403);
    const stored = await savePhotoFrame(adminToken, pending, 'frame-blank-', imageUrl => ({
      name, imageUrl, templateType: 'strip', layoutCount: slots.length,
      paperSize: 'strip-2x6', orientation: 'portrait', printCopies: 2, active: true,
      slotJson: JSON.stringify({ width: FRAME_PHOTO_WIDTH, height: FRAME_PHOTO_HEIGHT, slots }),
    }), async () => {
      let file;
      try { file = await createBlankFramePhoto(); }
      catch { throw frameSaveError('blank'); }
      return stageFrameImage(file, 'bingkai-kosong.png', adminToken);
    });
    handleFrameSaved(stored);
  };

  const updateFrame = async (id, changes) => {
    if (!canManage) throw new Error('Hanya Owner yang dapat mengubah bingkai.');
    const stored = await requestFramePhoto(`/api/admin/frames/${encodeURIComponent(id)}`, adminToken, {
      method: 'PATCH', body: JSON.stringify(changes),
    });
    if (!validFrame(stored) || stored.id !== id || Object.entries(changes).some(([key, value]) => stored[key] !== value)) {
      throw Object.assign(frameSaveError('unconfirmed'), { needsReload: true });
    }
    setFrames(previous => previous.map(frame => frame.id === id ? stored : frame));
  };

  const handleDeleteFrame = async (id, name) => {
    if (!canManage) throw frameSaveError('authorization', 403);
    await requestFramePhoto(`/api/admin/frames/${encodeURIComponent(id)}`, adminToken, {
      method: 'DELETE', expectedStatus: 204,
    });
    setFrames(previous => previous.filter(frame => frame.id !== id));
    setSelectedFrameID(null);
    setCatalogNotice(frameSuccess(`Bingkai “${name?.trim() || 'Tanpa nama'}” dihapus.`));
  };

  const saveOrder = async (frameIds, expectedFrameIds) => {
    if (!canManage) throw new Error('Hanya Owner yang dapat menyimpan urutan.');
    const ack = await requestFramePhoto('/api/admin/frames/order', adminToken, {
      method: 'PUT', body: JSON.stringify({frameIds, expectedFrameIds}),
    });
    let stored;
    try { stored = checkedCatalog(ack); }
    catch (error) { error.needsReload = true; throw error; }
    if (stored.length !== frameIds.length || stored.some((frame, index) => frame.id !== frameIds[index])) {
      const error = new Error('Urutan belum terkonfirmasi. Muat ulang untuk memeriksa hasilnya.');
      error.needsReload = true;
      throw error;
    }
    setFrames(stored);
    setCatalogNotice(frameSuccess('Urutan tersimpan. Berlaku untuk sesi foto baru.'));
  };

  const handleFrameClick = (frame, trigger) => {
    frameTrigger.current = trigger;
    setSelectedFrameID(frame.id);
  };

  return (
    <section className="jw-asset-page" data-admin-assets="foto">
      <AdminFrameCatalog
        canManage={canManage} createRef={createTrigger} onCreate={() => setShowCreateModal(true)}
        frames={filteredFrames} total={frames.length} view={viewMode} onView={setViewMode}
        query={searchQuery} onQuery={setSearchQuery} loading={loadingFrames} failed={frameError}
        onRetry={loadFrames} onInspect={handleFrameClick}
        orderRef={orderTrigger} onOrder={frames.length > 1 ? () => setShowOrderDialog(true) : undefined}
        managementReady={!loadingFrames && !frameError}
        notice={canManage && !dialogOpen ? catalogNotice : null} onNoticeDismiss={() => setCatalogNotice(null)} onNoticeReload={loadFrames} />

      {canManage && showOrderDialog && <FrameOrderDialog initialFrames={catalog} restoreFocusRef={orderTrigger}
        onClose={() => setShowOrderDialog(false)} onSave={saveOrder} onReload={loadFrames} onFeedback={recordDialogFeedback} />}

      {/* Modals */}
      {selectedFrame && (
        <FrameInspector
          key={selectedFrame.id} frame={selectedFrame} canManage={canManage && !frameError && !loadingFrames}
          onClose={closeFrameOptions} restoreFocusRef={frameTrigger}
          onRename={(frame, name) => updateFrame(frame.id, {name})}
          onToggleActive={frame => updateFrame(frame.id, {active: !frame.active})}
          onDelete={id => handleDeleteFrame(id, selectedFrame.name)} onFeedback={recordDialogFeedback}
        />
      )}

      {canManage && showCreateModal && (
        <CreateFrameModal
          restoreFocusRef={createTrigger}
          onClose={() => setShowCreateModal(false)} onRefreshCatalog={loadFrames} onFeedback={recordDialogFeedback}
          onOpenAsset={() => {
            setShowCreateModal(false);
            setShowAssetModal(true);
          }}
          onSelectBlank={handleCreateBlankFrame}
        />
      )}

      {canManage && showAssetModal && (
        <AddAssetModal
          adminToken={adminToken} restoreFocusRef={createTrigger}
          onClose={() => setShowAssetModal(false)}
          onAssetSaved={handleFrameSaved} onRefreshCatalog={loadFrames} onFeedback={recordDialogFeedback}
        />
      )}
    </section>
  );
}

// ==============================================
// CREATE FRAME MODAL
// ==============================================
function CreateFrameModal({ onClose, onOpenAsset, onSelectBlank, restoreFocusRef, onRefreshCatalog, onFeedback }) {
  const templates = [
    { id: 1, name: 'Rect Triple Strip', type: 'blank', desc: '6 placeholders · rect', slots: [{ x: 40, y: 40, width: 480, height: 586, borderRadius: 0 }, { x: 560, y: 40, width: 480, height: 586, borderRadius: 0 }, { x: 40, y: 666, width: 480, height: 586, borderRadius: 0 }, { x: 560, y: 666, width: 480, height: 586, borderRadius: 0 }, { x: 40, y: 1292, width: 480, height: 586, borderRadius: 0 }, { x: 560, y: 1292, width: 480, height: 586, borderRadius: 0 }] },
    { id: 2, name: 'Rounded Triple Strip', type: 'blank', desc: '6 placeholders · rounded', slots: [{ x: 40, y: 40, width: 480, height: 586, borderRadius: 30 }, { x: 560, y: 40, width: 480, height: 586, borderRadius: 30 }, { x: 40, y: 666, width: 480, height: 586, borderRadius: 30 }, { x: 560, y: 666, width: 480, height: 586, borderRadius: 30 }, { x: 40, y: 1292, width: 480, height: 586, borderRadius: 30 }, { x: 560, y: 1292, width: 480, height: 586, borderRadius: 30 }] },
    { id: 3, name: 'Oval Triple Strip', type: 'blank', desc: '6 placeholders · oval', slots: [{ x: 40, y: 170, width: 480, height: 480, borderRadius: 240 }, { x: 560, y: 170, width: 480, height: 480, borderRadius: 240 }, { x: 40, y: 720, width: 480, height: 480, borderRadius: 240 }, { x: 560, y: 720, width: 480, height: 480, borderRadius: 240 }, { x: 40, y: 1270, width: 480, height: 480, borderRadius: 240 }, { x: 560, y: 1270, width: 480, height: 480, borderRadius: 240 }] },
    { id: 4, name: 'Square Triple Strip', type: 'blank', desc: '6 placeholders · square', slots: [{ x: 40, y: 170, width: 480, height: 480, borderRadius: 0 }, { x: 560, y: 170, width: 480, height: 480, borderRadius: 0 }, { x: 40, y: 720, width: 480, height: 480, borderRadius: 0 }, { x: 560, y: 720, width: 480, height: 480, borderRadius: 0 }, { x: 40, y: 1270, width: 480, height: 480, borderRadius: 0 }, { x: 560, y: 1270, width: 480, height: 480, borderRadius: 0 }] },
    { id: 5, name: 'Rect Quadruple Strip', type: 'blank', desc: '8 placeholders · rect', slots: [{ x: 40, y: 40, width: 480, height: 430, borderRadius: 0 }, { x: 560, y: 40, width: 480, height: 430, borderRadius: 0 }, { x: 40, y: 510, width: 480, height: 430, borderRadius: 0 }, { x: 560, y: 510, width: 480, height: 430, borderRadius: 0 }, { x: 40, y: 980, width: 480, height: 430, borderRadius: 0 }, { x: 560, y: 980, width: 480, height: 430, borderRadius: 0 }, { x: 40, y: 1450, width: 480, height: 430, borderRadius: 0 }, { x: 560, y: 1450, width: 480, height: 430, borderRadius: 0 }] },
    { id: 6, name: 'Rect Quad 2x2', type: 'blank', desc: '4 placeholders · rect', slots: [{ x: 40, y: 40, width: 480, height: 900, borderRadius: 0 }, { x: 560, y: 40, width: 480, height: 900, borderRadius: 0 }, { x: 40, y: 980, width: 480, height: 900, borderRadius: 0 }, { x: 560, y: 980, width: 480, height: 900, borderRadius: 0 }] },
    { id: 7, name: 'Rect Quad Masthead', type: 'blank', desc: '4 placeholders · rect', slots: [{ x: 40, y: 40, width: 1000, height: 1100, borderRadius: 0 }, { x: 40, y: 1180, width: 306, height: 700, borderRadius: 0 }, { x: 387, y: 1180, width: 306, height: 700, borderRadius: 0 }, { x: 734, y: 1180, width: 306, height: 700, borderRadius: 0 }] },
    { id: 8, name: 'Newspaper Hero Split', type: 'blank', desc: '3 placeholders · rect', slots: [{ x: 40, y: 40, width: 1000, height: 1000, borderRadius: 0 }, { x: 40, y: 1080, width: 480, height: 800, borderRadius: 0 }, { x: 560, y: 1080, width: 480, height: 800, borderRadius: 0 }] },
    { id: 9, name: 'Newspaper Three Up', type: 'blank', desc: '3 placeholders · rect', slots: [{ x: 40, y: 40, width: 1000, height: 586, borderRadius: 0 }, { x: 40, y: 666, width: 1000, height: 586, borderRadius: 0 }, { x: 40, y: 1292, width: 1000, height: 586, borderRadius: 0 }] },
    { id: 10, name: 'Newspaper Lede Side', type: 'blank', desc: '3 placeholders · rect', slots: [{ x: 40, y: 40, width: 480, height: 1840, borderRadius: 0 }, { x: 560, y: 40, width: 480, height: 900, borderRadius: 0 }, { x: 560, y: 980, width: 480, height: 900, borderRadius: 0 }] },
    { id: 11, name: 'Circle Grid', type: 'blank', desc: '4 placeholders · circle', slots: [{ x: 40, y: 460, width: 480, height: 480, borderRadius: 240 }, { x: 560, y: 460, width: 480, height: 480, borderRadius: 240 }, { x: 40, y: 980, width: 480, height: 480, borderRadius: 240 }, { x: 560, y: 980, width: 480, height: 480, borderRadius: 240 }] },
  ].map(template => ({...template, slots: Array.isArray(template.slots) ? template.slots.map(slot => ({
    ...slot,
    x: Math.round(slot.x * FRAME_PHOTO_WIDTH / 1080),
    width: Math.round(slot.width * FRAME_PHOTO_WIDTH / 1080),
    y: Math.round(slot.y * FRAME_PHOTO_HEIGHT / 1920),
    height: Math.round(slot.height * FRAME_PHOTO_HEIGHT / 1920),
    borderRadius: Math.round(slot.borderRadius * FRAME_PHOTO_HEIGHT / 1920),
  })) : template.slots }));

  const [frameName, setFrameName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const saving = useRef(false);
  const submission = useRef({});

  const close = () => {
    if (saving.current) return;
    if (submission.current.unconfirmed) onRefreshCatalog();
    onClose();
  };

  const handleCreateSubmit = async () => {
    if (saving.current) return;
    let dummySlots = [];
    if (selectedTemplateId) {
      const t = templates.find(temp => temp.id === selectedTemplateId);
      if (t && t.type === 'blank') {
        if (Array.isArray(t.slots)) {
          dummySlots = t.slots;
        } else {
          const numSlots = t.slots || 3;
          const padY = 120;
          const padX = 80;
          const gap = 60;
          const sWidth = FRAME_PHOTO_WIDTH - (padX * 2);
          const availHeight = FRAME_PHOTO_HEIGHT - (padY * 2);
          const totalGaps = Math.max(0, numSlots - 1) * gap;
          const sHeight = Math.floor((availHeight - totalGaps) / numSlots);

          dummySlots = Array.from({ length: numSlots }).map((_, i) => ({
            x: padX,
            y: padY + (i * (sHeight + gap)),
            width: sWidth,
            height: sHeight,
            borderRadius: 20
          }));
        }
      }
    }
    saving.current = true;
    setBusy(true);
    try { await onSelectBlank(frameName || 'Untitled Frame', dummySlots, submission.current); }
    catch (cause) {
      const issue = frameMutationFailure('create', cause);
      setFeedback(issue);
      onFeedback(issue);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <AdminDialog open title="Buat Bingkai Baru" description={`Ukuran tetap: ${FRAME_PHOTO_SIZE_TEXT}`} className="jw-asset-dialog jw-asset-create-dialog"
      restoreFocusRef={restoreFocusRef} dismissDisabled={busy} onOpenChange={open => { if (!open) close(); }}>
      <div className="jw-asset-dialog-scroll">
        <div className="jw-asset-template-heading">
          <h4>Templat kosong</h4>
          <AdminButton type="button" variant="outline" disabled={busy} onClick={() => {
            if (submission.current.unconfirmed) onRefreshCatalog();
            onOpenAsset();
          }}><Plus size={14} aria-hidden="true"/> Unggah file</AdminButton>
        </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {templates.filter(t => t.type === 'blank').map(t => (
              <AdminButton type="button" variant="ghost" key={t.id} disabled={busy}
                className="jw-asset-template group"
                aria-pressed={selectedTemplateId === t.id}
                onClick={() => {
                  setSelectedTemplateId(t.id);
                  setFrameName(t.name);
                }}
              >
                <div className={`bg-admin-background border-2 rounded-lg p-2 aspect-[3/4] mb-2 shadow-sm group-hover:shadow-md transition-all ${selectedTemplateId === t.id ? 'border-admin-ring' : 'border-admin-input group-hover:border-admin-ring'}`}>
                  <div
                    className="w-full h-full rounded p-2 relative overflow-hidden"
                    style={{ background: t.type === 'public' ? t.bg : '#f8fafc' }}
                  >
                    {t.type === 'blank' && Array.isArray(t.slots) ? t.slots.map((s, i) => (
                      <div
                        key={i}
                        className="bg-gray-200 absolute flex items-center justify-center text-gray-400 text-[10px] font-bold shadow-[inset_0_0_2px_rgba(0,0,0,0.1)]"
                        style={{
                          left: `${(s.x / FRAME_PHOTO_WIDTH) * 100}%`,
                          top: `${(s.y / FRAME_PHOTO_HEIGHT) * 100}%`,
                          width: `${(s.width / FRAME_PHOTO_WIDTH) * 100}%`,
                          height: `${(s.height / FRAME_PHOTO_HEIGHT) * 100}%`,
                          borderRadius: s.borderRadius ? `${(s.borderRadius / FRAME_PHOTO_WIDTH) * 100}%` : '2px'
                        }}
                      >
                        {i + 1}
                      </div>
                    )) : (
                      t.type === 'blank' && Array.from({ length: t.slots || 3 }).map((_, i) => (
                        <div key={i} className="bg-gray-200 w-full flex-1 rounded flex items-center justify-center text-gray-400 text-xs font-bold mb-1">{i + 1}</div>
                      ))
                    )}
                  </div>
                </div>
                <div className="flex flex-col mt-1">
                  <div className="text-sm font-semibold text-admin-foreground truncate">{t.name}</div>
                  {t.desc && <div className="text-[10px] text-admin-muted-foreground truncate">{t.desc}</div>}
                </div>
              </AdminButton>
            ))}
          </div>
        </div>

        <FrameMutationAlert feedback={feedback} />
        <div className="jw-asset-actions">
          <AdminInput
            type="text" aria-label="Nama bingkai"
            placeholder="Nama bingkai"
            value={frameName} disabled={busy}
            onChange={(e) => setFrameName(e.target.value)}
            className="jw-asset-name-input"
          />
          <AdminButton type="button" onClick={handleCreateSubmit} disabled={busy}>
            {busy ? 'Menyimpan…' : selectedTemplateId ? 'Gunakan Terpilih' : 'Buat Bingkai Kosong'}
          </AdminButton>
        </div>
    </AdminDialog>
  );
}


// ==============================================
// ADD ASSET MODAL
// ==============================================
function AddAssetModal({ onClose, onAssetSaved, onRefreshCatalog, adminToken, restoreFocusRef, onFeedback }) {
  const [assets, setAssets] = useState([]);
  const [assetsLoading, setAssetsLoading] = useState(true);
  const [assetsFailed, setAssetsFailed] = useState(false);
  const [assetsRetry, setAssetsRetry] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [fileError, setFileError] = useState('');

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const fileInputRef = useRef(null);
  const uploadTrigger = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setAssetsLoading(true);
    setAssetsFailed(false);
    requestFramePhoto('/api/admin/frames', adminToken, { signal }).then(res => {
      const list = Array.isArray(res) ? res : res?.data;
      if (!Array.isArray(list)) throw new Error('invalid asset list');
      if (!signal.aborted) setAssets(list);
    }).catch(() => {
      if (!signal.aborted) setAssetsFailed(true);
    }).finally(() => {
      if (!signal.aborted) setAssetsLoading(false);
    });
    return () => controller.abort();
  }, [adminToken, assetsRetry]);

  const [draft, setDraft] = useState(null);
  const cycle = useRef(0);
  const submission = useRef({});
  useEffect(() => () => { cycle.current++; }, []);

  const prepareFrame = async (readFile, source = null) => {
    const request = ++cycle.current;
    setFileError('');
    setIsUploading(true);
    try {
      const scanned = await detectSmartFrameFile(await readFile());
      if (cycle.current === request) {
        submission.current.imageUrl = scanned.convertedColorKey ? null : source;
        setDraft(scanned);
      }
    } catch (error) {
      if (cycle.current === request) setFileError(error.message || 'Frame tidak dapat dideteksi.');
    } finally {
      if (cycle.current === request) {
        setIsUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    }
  };

  const handleUpload = file => { if (file) prepareFrame(() => file); };

  const saveSmartFrame = async (layout, draftName) => {
    const { name, error } = checkFrameName(draftName);
    if (error) throw new Error(error);
    requireFramePhotoSize(layout.width, layout.height);
    const stored = await savePhotoFrame(adminToken, submission.current, 'frame-upload-',
      imageUrl => makeSmartFramePayload(imageUrl, layout, name),
      () => stageFrameImage(layout.blob,
        layout.convertedColorKey ? layout.originalName.replace(/\.[^/.]+$/, '') + '_transparent.png' : layout.originalName, adminToken),
    );
    onAssetSaved(stored);
  };

  const cancelSmartFrame = () => {
    cycle.current++;
    if (submission.current.unconfirmed) onRefreshCatalog();
    submission.current = {};
    setIsUploading(false);
    setFileError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    setDraft(null);
  };

  const useExistingAsset = assetUrl => {
    const local = localFrameAssetURL(assetUrl, getFramePhotoApiUrl(), window.location.origin);
    if (!local) {
      setFileError('Aset lama tetap tersimpan. Untuk membuat bingkai baru, pilih file PNG atau JPG berukuran tepat ' + FRAME_PHOTO_SIZE_TEXT + '.');
      return;
    }
    prepareFrame(async () => {
      const res = await fetch(local.href, {redirect:'error'});
      if (!res.ok) throw new Error('File aset tersimpan tidak bisa dibuka.');
      const blob = await res.blob();
      return new window.File([blob], local.pathname.split('/').at(-1), {type:blob.type});
    }, local.href);
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      handleUpload(e.target.files[0]);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleUpload(e.dataTransfer.files[0]);
    }
  };

  return <>
    <input type="file" accept="image/png, image/jpeg" hidden ref={fileInputRef} onChange={handleFileChange} />
    {draft ? <SmartFrameDialog draft={draft} onConfirm={saveSmartFrame} onCancel={cancelSmartFrame}
        onReplace={() => fileInputRef.current?.click()} preparing={isUploading} fileError={fileError}
        restoreFocusRef={restoreFocusRef} onFeedback={onFeedback} />
      : <AdminDialog open title="Tambahkan Aset dari File" description="Pilih aset tersimpan atau unggah file baru."
      className="jw-asset-dialog jw-asset-upload-dialog" initialFocusRef={uploadTrigger} restoreFocusRef={restoreFocusRef}
      onOpenChange={open => { if (!open) onClose(); }}>
      <div className="jw-asset-dialog-scroll">
          <AdminStoredAssetPages assets={assets} kind="bingkai foto" loading={assetsLoading} failed={assetsFailed}
            busy={isUploading} onRetry={() => setAssetsRetry(n => n + 1)}>
            {page => page.map((asset, i) => (
              <AdminButton type="button" variant="ghost"
                key={asset.id || i} aria-label={asset.name || 'Aset tersimpan'}
                disabled={isUploading}
                onClick={() => useExistingAsset(asset.imageUrl || asset.url)}
                className="jw-asset-stored group"
              >
                <img src={asset.imageUrl || asset.url} alt="" className="max-w-full max-h-full object-contain" />
                <div className="absolute inset-x-0 bottom-0 bg-black/60 text-white text-[10px] p-1 truncate opacity-0 group-hover:opacity-100 transition-opacity">
                  {asset.name}
                </div>
              </AdminButton>
            ))}
          </AdminStoredAssetPages>

          <div
            className="jw-asset-dropzone" data-dragging={isDraggingOver} aria-busy={isUploading}
            onDragOver={(e) => { e.preventDefault(); setIsDraggingOver(true); }}
            onDragLeave={() => setIsDraggingOver(false)}
            onDrop={event => { event.preventDefault(); if (!isUploading) handleDrop(event); }}
          >
            <AdminButton ref={uploadTrigger} type="button" variant="outline" disabled={isUploading} onClick={() => fileInputRef.current?.click()}>
              <UploadCloud size={15} aria-hidden="true"/> Pilih file
            </AdminButton>
            <p className="text-admin-muted-foreground font-medium">Atau letakkan gambar di sini.</p>
            <p className="text-sm text-admin-muted-foreground">PNG atau JPG · wajib {FRAME_PHOTO_SIZE_TEXT} (lebar × tinggi) · tanpa resize</p>
            {isUploading && <p role="status" className="text-sm font-semibold">Mendeteksi kotak foto…</p>}
          </div>

          {fileError && <p role="alert" className="text-sm font-medium text-admin-destructive">{fileError}</p>}
        </div>

        <div className="jw-asset-actions jw-asset-actions-end">
          <AdminButton type="button" variant="outline" onClick={onClose}>Batal</AdminButton>
        </div>
    </AdminDialog>}
  </>;
}

