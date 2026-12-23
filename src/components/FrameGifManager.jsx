import React, { useState, useEffect, useRef } from 'react';
import { backendRequest, getBackendApiUrl } from '../utils/backendApi.js';
import AdminNotice, { adminNotice, adminErrorText } from './AdminNotice.jsx';
import { readSmartFrameSlots } from '../utils/smartFramePreset.js';
import {
  Plus, UploadCloud, ArrowLeft
} from './ui/icons.jsx';

import { AdminFrameCatalog, AdminStoredAssetPages, FrameInspector } from './AdminFrameCatalog.jsx';
import { AdminButton, AdminInput } from './ui/admin-form.jsx';
import { AdminDialog } from './ui/admin-overlay.jsx';

const gifPath = '/api/admin/frames_gif';
const validGif = row => typeof row?.id === 'string' && !!row.id && typeof row.name === 'string' && typeof row.active==='boolean';
const mappedGif = row => ({...row,url:row.imageUrl,photoCount:row.layoutCount,slots:readSmartFrameSlots(row.slotJson),disabled:!row.active});
const newGifId = () => 'custom_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
const gifMatches = (saved, draft) => validGif(saved) && ['id','name','imageUrl','slotJson','active'].every(key=>saved[key]===draft[key]);

export default function FrameGifManager({ adminToken, canManage = true, onBack }) {
  const [frames, setFrames] = useState([]);
  const [loadingFrames, setLoadingFrames] = useState(true);
  const [frameError, setFrameError] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('grid');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAssetModal, setShowAssetModal] = useState(false);
  const [selectedFrame, setSelectedFrame] = useState(null);
  const [notice,setNotice] = useState(null);
  const [createError,setCreateError] = useState('');
  const [saving,setSaving] = useState(false);
  const listRequest = useRef(null);
  const draftRef = useRef(null);
  const saveRequest = useRef(false);
  const frameTrigger = useRef(null);
  const createTrigger = useRef(null);
  const filteredFrames = frames.filter(f=>!searchQuery.trim() || f.name.toLowerCase().includes(searchQuery.trim().toLowerCase()));

  const loadFrames = async () => {
    listRequest.current?.abort();
    const request = new AbortController();
    listRequest.current = request;
    setLoadingFrames(true);
    setFrameError(false);
    try {
      const rows = await backendRequest(gifPath, adminToken,{signal:request.signal,cache:'no-store'});
      if (!Array.isArray(rows) || !rows.every(validGif)) throw new Error();
      if (!request.signal.aborted) setFrames(rows.map(mappedGif));
    } catch {
      if (!request.signal.aborted) setFrameError(true);
    } finally {
      if (!request.signal.aborted) setLoadingFrames(false);
    }
  };
  useEffect(() => {
    void loadFrames();
    return () => listRequest.current?.abort();
  }, [adminToken]);

  const closeFrameOptions = () => {
    setSelectedFrame(null);
    window.requestAnimationFrame(() => frameTrigger.current?.focus());
  };
  const openCreate = () => {
    if (!canManage) return;
    setCreateError('');setNotice(null);draftRef.current=null;setShowCreateModal(true);
  };

  const createGif = async (payload, usedFallback=false) => {
    if (!canManage || saveRequest.current) return;
    saveRequest.current = true;
    setSaving(true);
    setCreateError('');
    try {
      const draft = draftRef.current ??= {id:newGifId(),uncertain:false};
      const item = {...payload,id:draft.id};
      let saved;
      if (draft.uncertain) {
        const rows=await backendRequest(gifPath,adminToken,{cache:'no-store'});
        if (!Array.isArray(rows) || !rows.every(validGif)) throw new Error();
        saved=rows.find(row=>row.id===draft.id);
        // Never overwrite an earlier request with different state after a lost response.
        if (saved && !gifMatches(saved,item)) throw new Error();
      }
      if (!saved) {
        try {
          saved=await backendRequest(gifPath,adminToken,{method:'POST',body:JSON.stringify(item)});
          if (!gifMatches(saved,item)) throw new Error();
        } catch (err) { draft.uncertain = !err.status; throw err; }
      }
      setFrames(rows=>[mappedGif(saved),...rows.filter(row=>row.id!==saved.id)]);
      setNotice(adminNotice('success',`Bingkai GIF “${saved.name}” ditambahkan ke koleksi lama.${usedFallback?' Tidak ada kotak terdeteksi; satu kotak standar digunakan.':''}`));
      draftRef.current=null;
      setShowCreateModal(false);
      setShowAssetModal(false);
    } catch (err) {
      setCreateError(adminErrorText(err,'Bingkai GIF belum terkonfirmasi. Pilihan tetap tersedia; coba simpan lagi atau periksa koleksi.'));
    } finally {saveRequest.current=false;setSaving(false);}
  };

  const handleCreateBlankFrame = (name, slots = []) => createGif({
    name:name?.trim() || 'Untitled Frame',
    imageUrl:'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==',
    slotJson:JSON.stringify(slots),active:true,
  });
  const handleAsset = ({assetUrl,detectedSlots}) => {
    if (typeof assetUrl!=='string' || !assetUrl.trim()) {
      setCreateError('Alamat gambar belum tersedia. Pilih file atau aset lain.');
      return;
    }
    const fallback=!Array.isArray(detectedSlots) || !detectedSlots.length;
    const slots=fallback ? [{x:100,y:100,width:880,height:1720,borderRadius:20}] : detectedSlots;
    return createGif({name:'Bingkai Upload',imageUrl:assetUrl,slotJson:JSON.stringify(slots),active:true},fallback);
  };
  const handleToggleActive = async frame => {
    if (!canManage) return;
    const { id, name, imageUrl, slotJson, createdAt } = frame;
    const active = !frame.active;
    const next={id,name,imageUrl,slotJson,createdAt,active};
    const saved=await backendRequest(gifPath+'/'+encodeURIComponent(id),adminToken,{method:'PUT',body:JSON.stringify(next)});
    if (!gifMatches(saved,next)) throw new Error();
    setFrames(rows=>rows.map(row=>row.id===id?mappedGif(saved):row));
    setNotice(adminNotice('success',`Bingkai GIF “${name}” ${active?'diaktifkan':'dinonaktifkan'} di koleksi lama.`));
    closeFrameOptions();
  };
  const handleDeleteFrame = async id => {
    if (!canManage) return;
    await backendRequest(gifPath+'/'+encodeURIComponent(id),adminToken,{method:'DELETE',expectedStatus:204});
    setFrames(rows=>rows.filter(row=>row.id!==id));
    setNotice(adminNotice('success',`Bingkai GIF “${selectedFrame.name}” dihapus dari koleksi lama.`));
    closeFrameOptions();
  };

  return (
    <section className="jw-asset-page" data-admin-assets="gif">
      {onBack && <AdminButton type="button" variant="ghost" className="w-fit min-h-11" onClick={event => {
        const main = event.currentTarget.closest('main'); onBack(); window.requestAnimationFrame(() => main?.focus());
      }}><ArrowLeft size={15} aria-hidden="true"/> Kembali ke Daftar Frame GIF</AdminButton>}
      <AdminNotice notice={notice} onDismiss={()=>setNotice(null)}/>
      <AdminFrameCatalog kind="gif" canManage={canManage} createRef={createTrigger} onCreate={openCreate}
        frames={filteredFrames} total={frames.length} view={viewMode} onView={setViewMode}
        query={searchQuery} onQuery={setSearchQuery} loading={loadingFrames} failed={frameError}
        onRetry={loadFrames} onInspect={(frame,trigger)=>{setNotice(null);frameTrigger.current=trigger;setSelectedFrame(frame);}} />
      {selectedFrame && <FrameInspector kind="gif" frame={selectedFrame} canManage={canManage} onClose={closeFrameOptions} restoreFocusRef={frameTrigger}
        onToggleActive={handleToggleActive} onDelete={handleDeleteFrame} />}
      {canManage && showCreateModal && <CreateFrameModal restoreFocusRef={createTrigger} busy={saving} error={createError}
        onClose={() => setShowCreateModal(false)} onOpenAsset={() => {
          setCreateError('');setShowCreateModal(false);setShowAssetModal(true);
        }} onSelectBlank={handleCreateBlankFrame}/>}
      {canManage && showAssetModal && <AddAssetModal adminToken={adminToken} restoreFocusRef={createTrigger}
        saving={saving} createError={createError} clearError={()=>setCreateError('')}
        onClose={()=>setShowAssetModal(false)} onAssetSelected={handleAsset} />}
    </section>
  );
}

// ==============================================
// CREATE FRAME MODAL
// ==============================================
function CreateFrameModal({ onClose, onOpenAsset, onSelectBlank, restoreFocusRef, busy, error }) {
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
  ];

  const [frameName, setFrameName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState(null);

  const handleCreateSubmit = () => {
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
          const sWidth = 1080 - (padX * 2);
          const availHeight = 1920 - (padY * 2);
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
    onSelectBlank(frameName || 'Untitled Frame', dummySlots);
  };

  return (
    <AdminDialog open title="Tambah bingkai GIF lama" description="Tersimpan di koleksi lama saja, bukan untuk GIF atau LIVE sesi foto." className="jw-asset-dialog jw-asset-create-dialog"
      restoreFocusRef={restoreFocusRef} dismissDisabled={busy} onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <div className="jw-asset-dialog-scroll">
        <div className="jw-asset-template-heading">
          <h4>Templat kosong</h4>
          <AdminButton type="button" variant="outline" disabled={busy} onClick={onOpenAsset}><Plus size={14} aria-hidden="true"/> Unggah file</AdminButton>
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
                <div className={`bg-white border-2 rounded-lg p-2 aspect-[3/4] mb-2 shadow-sm group-hover:shadow-md transition-all ${selectedTemplateId === t.id ? 'border-zinc-800' : 'border-gray-200 group-hover:border-zinc-400'}`}>
                  <div
                    className="w-full h-full rounded p-2 relative overflow-hidden"
                    style={{ background: t.type === 'public' ? t.bg : '#f8fafc' }}
                  >
                    {t.type === 'blank' && Array.isArray(t.slots) ? t.slots.map((s, i) => (
                      <div
                        key={i}
                        className="bg-gray-200 absolute flex items-center justify-center text-gray-400 text-[10px] font-bold shadow-[inset_0_0_2px_rgba(0,0,0,0.1)]"
                        style={{
                          left: `${(s.x / 1080) * 100}%`,
                          top: `${(s.y / 1920) * 100}%`,
                          width: `${(s.width / 1080) * 100}%`,
                          height: `${(s.height / 1920) * 100}%`,
                          borderRadius: s.borderRadius ? `${(s.borderRadius / 1080) * 100}%` : '2px'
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
                  <div className="text-sm font-semibold text-gray-800 truncate">{t.name}</div>
                  {t.desc && <div className="text-[10px] text-gray-500 truncate">{t.desc}</div>}
                </div>
              </AdminButton>
            ))}
          </div>
        </div>

        {error && <AdminNotice notice={adminNotice('error',error)}/>}
        <div className="jw-asset-actions">
          <AdminInput disabled={busy}
            type="text" aria-label="Nama bingkai"
            placeholder="Nama bingkai"
            value={frameName}
            onChange={(e) => setFrameName(e.target.value)}
            className="jw-asset-name-input"
          />
          <AdminButton type="button" disabled={busy} onClick={handleCreateSubmit}>
            {busy ? 'Menyimpan…' : selectedTemplateId ? 'Gunakan Terpilih' : 'Buat Bingkai Kosong'}
          </AdminButton>
        </div>
    </AdminDialog>
  );
}


// ==============================================
// ADD ASSET MODAL
// ==============================================
function AddAssetModal({ onClose, onAssetSelected, adminToken, restoreFocusRef, saving, createError, clearError }) {
  const [assets, setAssets] = useState([]);
  const [assetsLoading, setAssetsLoading] = useState(true);
  const [assetsFailed, setAssetsFailed] = useState(false);
  const [assetsRetry, setAssetsRetry] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [uploadError,setUploadError] = useState('');
  const [retained,setRetained] = useState(null);
  const uploadBusy = useRef(false);
  const busy = saving || isUploading;

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const fileInputRef = useRef(null);
  const uploadTrigger = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setAssetsLoading(true);
    setAssetsFailed(false);
    backendRequest('/api/admin/frames_gif', adminToken, { signal }).then(res => {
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

  const handleUpload = async (file) => {
    if (!file || busy || uploadBusy.current) return;
    uploadBusy.current = true;
    setIsUploading(true);
    setUploadError('');
    clearError();
    setRetained({file});
    try {
      // Auto-punch holes using HTML5 Canvas & Computer Vision projection mapping
      const processedResult = await new Promise((resolve, reject) => {
        const img = new Image();
        const localUrl = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(localUrl);
          try {
          const canvas = document.createElement('canvas');
          canvas.width = 1080;
          canvas.height = 1920;
          const ctx = canvas.getContext('2d');
          
          // Draw image using object-contain math to preserve aspect ratio
          const scale = Math.min(1080 / img.width, 1920 / img.height);
          const drawW = img.width * scale;
          const drawH = img.height * scale;
          const drawX = (1080 - drawW) / 2;
          const drawY = (1920 - drawH) / 2;

          ctx.drawImage(img, drawX, drawY, drawW, drawH);

          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const data = imgData.data;
          const w = canvas.width;
          const h = canvas.height;

          // CHROMA KEY OR TRANSPARENCY DETECTION
          const isSlotTarget = (r, g, b, a) => {
             if (a < 50) return true; // Already transparent hole
             return g > 80 && g > r * 1.1 && g > b * 1.1; // Extremely forgiving green screen
          };
          
          // 1. Pixel-perfect Chroma Key Erasure
          // Make all target pixels truly transparent first
          for (let i = 0; i < data.length; i += 4) {
             if (isSlotTarget(data[i], data[i+1], data[i+2], data[i+3])) {
                data[i+3] = 0; // Make pixel transparent
             }
          }
          ctx.putImageData(imgData, 0, 0);

          // 2. Breadth-First Search (BFS) to find contiguous transparent regions (holes)
          const visited = new Uint8Array(w * h);
          const blobs = [];
          
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const idx = y * w + x;
              if (!visited[idx] && data[idx * 4 + 3] < 50) {
                 // Found a new transparent region
                 let minX = x, maxX = x, minY = y, maxY = y;
                 let touchesEdge = false;
                 
                 // Manual queue for BFS to avoid recursion limit
                 const queueX = [x];
                 const queueY = [y];
                 visited[idx] = 1;
                 
                 let head = 0;
                 while(head < queueX.length) {
                    const cx = queueX[head];
                    const cy = queueY[head];
                    head++;
                    
                    if (cx === 0 || cx === w - 1 || cy === 0 || cy === h - 1) touchesEdge = true;
                    if (cx < minX) minX = cx;
                    if (cx > maxX) maxX = cx;
                    if (cy < minY) minY = cy;
                    if (cy > maxY) maxY = cy;
                    
                    // check 4 neighbors
                    if (cx > 0 && !visited[cy * w + (cx - 1)] && data[(cy * w + (cx - 1)) * 4 + 3] < 50) {
                       visited[cy * w + (cx - 1)] = 1;
                       queueX.push(cx - 1); queueY.push(cy);
                    }
                    if (cx < w - 1 && !visited[cy * w + (cx + 1)] && data[(cy * w + (cx + 1)) * 4 + 3] < 50) {
                       visited[cy * w + (cx + 1)] = 1;
                       queueX.push(cx + 1); queueY.push(cy);
                    }
                    if (cy > 0 && !visited[(cy - 1) * w + cx] && data[((cy - 1) * w + cx) * 4 + 3] < 50) {
                       visited[(cy - 1) * w + cx] = 1;
                       queueX.push(cx); queueY.push(cy - 1);
                    }
                    if (cy < h - 1 && !visited[(cy + 1) * w + cx] && data[((cy + 1) * w + cx) * 4 + 3] < 50) {
                       visited[(cy + 1) * w + cx] = 1;
                       queueX.push(cx); queueY.push(cy + 1);
                    }
                 }
                 
                 // If the region touches the edge, it's likely the outer transparent background, NOT a hole!
                 if (!touchesEdge && (maxX - minX > 20) && (maxY - minY > 20)) {
                    blobs.push({ x: minX, y: minY, width: maxX - minX, height: maxY - minY, borderRadius: 0 });
                 }
              } else {
                 visited[idx] = 1; // Mark opaque pixels as visited
              }
            }
          }
          
          // Sort slots top-to-bottom, left-to-right
          blobs.sort((a, b) => {
            if (Math.abs(a.y - b.y) > 50) return a.y - b.y;
            return a.x - b.x;
          });
          
          // Coordinates are already in 1080x1920 base space!
          const detectedSlots = blobs.map(b => ({
             x: b.x,
             y: b.y,
             width: b.width,
             height: b.height,
             borderRadius: 20
          }));
          
          canvas.toBlob((blob) => {
            if (blob) resolve({ blob, detectedSlots });
            else reject(new Error('Canvas toBlob failed'));
          }, 'image/png');
          } catch (err) { reject(err); }
        };
        img.onerror = () => {URL.revokeObjectURL(localUrl); reject(new Error('unreadable'));};
        img.src = localUrl;
      });

      const formData = new FormData();
      formData.append('file', processedResult.blob, file.name.replace(/\.[^/.]+$/, "") + "_transparent.png");

      const res = await fetch(`${getBackendApiUrl()}/api/admin/frames_gif/upload`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${adminToken}` },
        body: formData
      });
      if (!res.ok) throw Object.assign(new Error(),{status:res.status});
      const resData = await res.json();
      const assetUrl = resData.data?.url ?? resData.url;
      if (typeof assetUrl !== 'string' || !assetUrl.trim()) throw new Error();
      const asset = { assetUrl, detectedSlots: processedResult.detectedSlots };
      setRetained({asset});
      await onAssetSelected(asset);
    } catch (err) {
      setUploadError(adminErrorText(err,'File belum berhasil diunggah. Coba lagi atau pilih gambar lain.'));
    } finally {
      uploadBusy.current = false;
      setIsUploading(false);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      const file=e.target.files[0];
      e.target.value='';
      void handleUpload(file);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleUpload(e.dataTransfer.files[0]);
    }
  };

  return (
    <AdminDialog open title="Tambahkan Aset dari File" description="Pilih aset tersimpan atau unggah file baru."
      className="jw-asset-dialog jw-asset-upload-dialog" initialFocusRef={uploadTrigger} restoreFocusRef={restoreFocusRef} dismissDisabled={busy}
      onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <div className="jw-asset-dialog-scroll">
          <AdminStoredAssetPages assets={assets} kind="bingkai GIF" loading={assetsLoading} failed={assetsFailed}
            busy={busy} onRetry={() => setAssetsRetry(n => n + 1)}>
            {page => page.map((asset, i) => (
              <AdminButton type="button" variant="ghost"
                key={asset.id || i} aria-label={asset.name || 'Aset tersimpan'}
                disabled={busy}
                onClick={() => {setUploadError('');setRetained(null);void onAssetSelected({ assetUrl: asset.imageUrl || asset.url, detectedSlots: readSmartFrameSlots(asset.slotJson) });}}
                className="jw-asset-stored group"
              >
                <img src={asset.imageUrl || asset.url} alt="" className="max-w-full max-h-full object-contain" />
                <div className="absolute inset-x-0 bottom-0 bg-black/60 text-white text-[10px] p-1 truncate opacity-0 group-hover:opacity-100 transition-opacity">
                  {asset.name}
                </div>
              </AdminButton>
            ))}
          </AdminStoredAssetPages>

          {(uploadError || createError) && <AdminNotice notice={adminNotice('error',uploadError || createError)} busy={busy}
            onAction={retained?.file ? () => {void handleUpload(retained.file);} : retained?.asset ? () => {void onAssetSelected(retained.asset);} : undefined} />}
          <div
            className="jw-asset-dropzone" data-dragging={isDraggingOver} aria-busy={busy}
            onDragOver={(e) => { e.preventDefault(); setIsDraggingOver(true); }}
            onDragLeave={() => setIsDraggingOver(false)}
            onDrop={event => { event.preventDefault(); if (!busy) handleDrop(event); }}
          >
            <AdminButton ref={uploadTrigger} type="button" variant="outline" disabled={busy} onClick={() => fileInputRef.current?.click()}>
              <UploadCloud size={15} aria-hidden="true"/> Pilih file
            </AdminButton>
            <p className="text-gray-600 font-medium">Atau letakkan gambar di sini.</p>
            <input
              type="file"
              accept="image/png, image/jpeg"
              className="hidden"
              ref={fileInputRef}
              onChange={handleFileChange}
            />
            {isUploading && <p role="status" className="text-sm font-semibold">Mengunggah...</p>}
          </div>

          <form className="jw-asset-url" onSubmit={event => {
            event.preventDefault();
            if (!busy && imageUrl.trim()) {setUploadError('');setRetained(null);void onAssetSelected({ assetUrl: imageUrl.trim() });}
          }}>
            <AdminInput type="url" required pattern="https?://.+" aria-label="URL gambar"
              placeholder="Masukkan URL gambar" disabled={busy}
              value={imageUrl} onChange={event => setImageUrl(event.target.value)}/>
            <AdminButton type="submit" disabled={busy || !imageUrl.trim()}>Tambah URL</AdminButton>
          </form>
        </div>

        <div className="jw-asset-actions jw-asset-actions-end">
          <AdminButton type="button" variant="outline" onClick={onClose} disabled={busy}>Batal</AdminButton>
        </div>
    </AdminDialog>
  );
}

