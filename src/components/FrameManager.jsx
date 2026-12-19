import React, { useState, useEffect, useRef } from 'react';
import { backendRequest, getFramePhotoApiUrl } from '../utils/backendApi.js';
import { detectSmartFrameFile } from '../utils/smartFrameDetection.js';
import { makeSmartFramePayload, readSmartFrameSlots, slotPoseIndex, smartFrameLayout } from '../utils/smartFramePreset.js';
import SmartFrameDialog from './SmartFrameDialog.jsx';
import { FRAME_PHOTO_WIDTH, FRAME_PHOTO_HEIGHT, FRAME_PHOTO_SIZE_TEXT, localFrameAssetURL, requireFramePhotoSize, uploadFramePhoto, createBlankFramePhoto } from '../utils/framePhotoSize.js';
import {
  Search, Grid, List, ChevronDown, X, File, Plus, Wand2,
  Trash2, Download, UploadCloud, ArrowLeft
} from './ui/icons.jsx';

const requestFramePhoto = (path, token, options = {}) => backendRequest(path, token, {
  ...options, apiBase: getFramePhotoApiUrl(), cache: 'no-store', redirect: 'error',
});

// ==============================================
// FRAME OPTIONS MODAL
// ==============================================
function SavedFrameSlotLabels({ frame }) {
  let config;
  try { config = JSON.parse(frame.slotJson || '{}'); } catch { config = {}; }
  const width = Number(config?.width) || 1080, height = Number(config?.height) || 1920;
  if (!frame.slots.length) return null;
  return <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`}
    className="absolute inset-0 z-20 pointer-events-none w-full h-full">
    {frame.slots.map((slot, index) => <text key={index} x={slot.x + slot.width / 2} y={slot.y + slot.height / 2}
      fill="#293449" stroke="#fff" strokeWidth="3" paintOrder="stroke" textAnchor="middle"
      dominantBaseline="central" fontWeight="800" fontSize={Math.min(slot.width * .42,slot.height * .42)}>
      {slotPoseIndex(slot, index) + 1}
    </text>)}
  </svg>;
}

function FrameOptionsModal({ frame, onClose, onToggleActive, onDelete }) {
  if (!frame) return null;
  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="p-6">
          <h3 className="text-xl font-bold text-gray-900 mb-2">{frame.name}</h3>
          <p className="text-sm text-gray-500 mb-6">Status: {frame.active ? 'Aktif' : 'Tidak Aktif'}</p>

          <div className="flex flex-col gap-3">
            <button
              onClick={() => onToggleActive(frame)}
              className="w-full bg-blue-50 hover:bg-blue-100 text-blue-600 font-bold py-3 px-4 rounded-xl transition-colors"
            >
              {frame.active ? 'Nonaktifkan Frame' : 'Aktifkan Frame'}
            </button>
            <button
              onClick={() => {
                if (confirm('Yakin ingin menghapus bingkai ini?')) {
                  onDelete(frame.id);
                }
              }}
              className="w-full bg-red-50 hover:bg-red-100 text-red-600 font-bold py-3 px-4 rounded-xl transition-colors flex items-center justify-center gap-2"
            >
              Hapus Bingkai
            </button>
            <button
              onClick={onClose}
              className="w-full bg-gray-50 hover:bg-gray-100 text-gray-600 font-bold py-3 px-4 rounded-xl transition-colors mt-2"
            >
              Batal
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function FrameManager({ adminToken }) {

  // Data
  const [frames, setFrames] = useState([]);
  const [filteredFrames, setFilteredFrames] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('grid'); // 'grid' or 'list'

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAssetModal, setShowAssetModal] = useState(false);

  // Load frames
  const loadFrames = async () => {
    try {
      const backendFrames = await requestFramePhoto('/api/admin/frames', adminToken);
      const framesArray = Array.isArray(backendFrames) ? backendFrames : [];
      const mappedFrames = framesArray.map(f => {
        const slots = readSmartFrameSlots(f.slotJson);
        return {
          ...f,
          url: f.imageUrl,
          photoCount: f.layoutCount,
          slots: slots,
          disabled: !f.active,
        };
      });
      setFrames(mappedFrames);
      setFilteredFrames(mappedFrames);
    } catch (err) {
      console.error('Failed to load frames', err);
    }
  };

  useEffect(() => {
    loadFrames();
  }, []);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredFrames(frames);
    } else {
      setFilteredFrames(frames.filter(f => f.name.toLowerCase().includes(searchQuery.toLowerCase())));
    }
  }, [searchQuery, frames]);

  const [selectedFrame, setSelectedFrame] = useState(null);

  const generateSvgForSlots = (slots) => {
    const width = 1080;
    const height = 1920;
    let rects = '';

    slots.forEach((s, i) => {
      rects += `<rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" fill="#e2e8f0" rx="${s.borderRadius || 20}" />
       <text x="${s.x + s.width / 2}" y="${s.y + s.height / 2 + 20}" font-family="sans-serif" font-size="64" font-weight="bold" fill="#94a3b8" text-anchor="middle">${slotPoseIndex(s, i) + 1}</text>`;
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="100%">
      <rect width="100%" height="100%" fill="#f8fafc" />
      ${rects}
    </svg>`;
    return `data:image/svg+xml;base64,${btoa(svg)}`;
  };

  const handleCreateBlankFrame = async (name, slots = []) => {
    try {
      const imageUrl = await uploadFramePhoto(await createBlankFramePhoto(), 'bingkai-kosong.png',
        getFramePhotoApiUrl(), adminToken);
      const payload = {
        name: name || 'Untitled Frame', imageUrl, templateType: 'strip',
        layoutCount: slots.length, paperSize: 'strip-2x6', orientation: 'portrait',
        printCopies: 2, active: true,
        slotJson: JSON.stringify({ width: FRAME_PHOTO_WIDTH, height: FRAME_PHOTO_HEIGHT, slots }),
      };

      await requestFramePhoto('/api/admin/frames', adminToken, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      loadFrames();
      setShowCreateModal(false);
    } catch (e) {
      alert('Gagal membuat bingkai kosong: ' + e.message);
    }
  };

  const handleToggleActive = async (frame) => {
    try {
      const payload = { ...frame, active: !frame.active, id: frame.id.replace(/^custom_/, '') };
      // Omit url, disabled etc that we added for UI
      delete payload.url;
      delete payload.photoCount;
      delete payload.disabled;
      delete payload.slots;

      const rawId = frame.id.replace(/^custom_/, '');
      await requestFramePhoto(`/api/admin/frames/${rawId}`, adminToken, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      loadFrames();
      setSelectedFrame(null);
    } catch (e) {
      alert('Gagal merubah status: ' + e.message);
    }
  };

  const handleDeleteFrame = async (id) => {
    try {
      const rawId = id.replace(/^custom_/, '');
      await requestFramePhoto(`/api/admin/frames/${rawId}`, adminToken, {
        method: 'DELETE'
      });
      loadFrames();
      setSelectedFrame(null);
    } catch (e) {
      alert('Gagal menghapus: ' + e.message);
    }
  };

  const handleFrameClick = (frame) => {
    setSelectedFrame(frame);
  };

  return (
    <div className="flex flex-col h-full bg-[#f1f2f4] overflow-hidden p-6 rounded-xl border border-gray-200 shadow-sm">
      {/* Header */}
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 m-0">Manajemen Bingkai</h2>
          <p className="text-gray-500 text-sm mt-1">Buat dan kelola bingkai photobooth Anda</p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="bg-[#3b82f6] hover:bg-blue-600 text-white font-medium py-2 px-4 rounded-lg flex items-center gap-2 transition-colors"
        >
          <Plus size={18} /> Buat Baru
        </button>
      </div>

      {/* Toolbar */}
      <div className="flex justify-between items-center bg-white p-2 rounded-lg border border-gray-200 mb-6 shadow-sm">
        <div className="flex-1 max-w-2xl relative">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search by name..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-transparent border-none focus:ring-0 text-sm text-gray-700 outline-none"
          />
        </div>
        <div className="flex items-center gap-4 border-l border-gray-200 pl-4 ml-4">
          <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-md">
            <button 
              onClick={() => setViewMode('grid')}
              className={`p-1 rounded shadow-sm transition-colors ${viewMode === 'grid' ? 'bg-[#3b82f6] text-white' : 'text-gray-500 hover:text-gray-700'}`}
            >
              <Grid size={16} />
            </button>
            <button 
              onClick={() => setViewMode('list')}
              className={`p-1 rounded shadow-sm transition-colors ${viewMode === 'list' ? 'bg-[#3b82f6] text-white' : 'text-gray-500 hover:text-gray-700'}`}
            >
              <List size={16} />
            </button>
          </div>
          <button className="flex items-center gap-2 text-sm font-medium text-gray-700 hover:text-gray-900">
            <ChevronDown size={16} /> Newest
          </button>
        </div>
      </div>

      {/* Gallery */}
      <div className="flex-1 overflow-auto">
        {viewMode === 'grid' ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
            {filteredFrames.map(frame => (
              <div
                key={frame.id}
                className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden hover:shadow-md transition-shadow group flex flex-col cursor-pointer"
                onClick={() => handleFrameClick(frame)}
              >
                <div
                  className="p-4 bg-gray-50 aspect-[3/4] flex items-center justify-center relative overflow-hidden"
                  style={{
                    backgroundImage: 'repeating-linear-gradient(45deg, #e5e7eb 25%, transparent 25%, transparent 75%, #e5e7eb 75%, #e5e7eb), repeating-linear-gradient(45deg, #e5e7eb 25%, #f9fafb 25%, #f9fafb 75%, #e5e7eb 75%, #e5e7eb)',
                    backgroundPosition: '0 0, 10px 10px',
                    backgroundSize: '20px 20px'
                  }}
                >
                  {frame.url && !frame.url.startsWith('data:image/svg+xml') && !frame.url.startsWith('data:image/gif') ? (
                    <div className="relative w-full h-full flex items-center justify-center group-hover:scale-105 transition-transform">
                      <img src={frame.url} alt={frame.name} className="absolute inset-0 m-auto max-w-full max-h-full object-contain drop-shadow-md z-10" />
                      <SavedFrameSlotLabels frame={frame} />
                    </div>
                  ) : (
                    <img src={generateSvgForSlots(readSmartFrameSlots(frame.slotJson))} alt={frame.name} className="max-w-full max-h-full object-contain drop-shadow-md group-hover:scale-105 transition-transform" />
                  )}
                  {!frame.active && (
                    <div className="absolute top-2 right-2 bg-gray-800 text-white text-[10px] px-2 py-1 rounded font-bold">INACTIVE</div>
                  )}
                </div>
                <div className="p-3 border-t border-gray-100 flex justify-between items-center">
                  <div className="font-semibold text-xs text-gray-800 truncate">{frame.name || 'Untitled Frame'}</div>
                </div>
              </div>
            ))}
            {filteredFrames.length === 0 && (
              <div className="col-span-full py-20 text-center text-gray-400">
                <div className="inline-block p-4 bg-white rounded-full mb-4 shadow-sm"><Search size={32} /></div>
                <p>Tidak ada frame yang ditemukan.</p>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {filteredFrames.map(frame => (
              <div 
                key={frame.id}
                className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden hover:shadow-md transition-shadow group flex items-center cursor-pointer p-4"
                onClick={() => handleFrameClick(frame)}
              >
                <div 
                  className="w-24 h-32 bg-gray-50 flex-shrink-0 flex items-center justify-center relative overflow-hidden rounded-lg border border-gray-200"
                  style={{
                    backgroundImage: 'repeating-linear-gradient(45deg, #e5e7eb 25%, transparent 25%, transparent 75%, #e5e7eb 75%, #e5e7eb), repeating-linear-gradient(45deg, #e5e7eb 25%, #f9fafb 25%, #f9fafb 75%, #e5e7eb 75%, #e5e7eb)',
                    backgroundPosition: '0 0, 10px 10px',
                    backgroundSize: '20px 20px'
                  }}
                >
                  {frame.url && !frame.url.startsWith('data:image/svg+xml') && !frame.url.startsWith('data:image/gif') ? (
                    <div className="relative w-full h-full flex items-center justify-center group-hover:scale-105 transition-transform">
                      <img src={frame.url} alt={frame.name} className="absolute inset-0 m-auto max-w-full max-h-full object-contain drop-shadow-md z-10" />
                      <SavedFrameSlotLabels frame={frame} />
                    </div>
                  ) : (
                    <img src={generateSvgForSlots(readSmartFrameSlots(frame.slotJson))} alt={frame.name} className="max-w-full max-h-full object-contain drop-shadow-md group-hover:scale-105 transition-transform" />
                  )}
                </div>
                <div className="ml-6 flex-1">
                  <h4 className="font-bold text-gray-900 text-lg mb-1">{frame.name || 'Untitled Frame'}</h4>
                  <p className="text-sm text-gray-500">
                    {(() => {
                      try {
                        return readSmartFrameSlots(frame.slotJson).length;
                      } catch {
                        return 0;
                      }
                    })()} Kotak Foto
                  </p>
                </div>
                <div className="mr-4">
                  <span className={`px-3 py-1 text-xs font-bold rounded-full ${frame.active ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-600'}`}>
                    {frame.active ? 'Aktif' : 'Tidak Aktif'}
                  </span>
                </div>
              </div>
            ))}
            {filteredFrames.length === 0 && (
              <div className="py-20 text-center text-gray-400 w-full">
                <div className="inline-block p-4 bg-white rounded-full mb-4 shadow-sm"><Search size={32} /></div>
                <p>Tidak ada frame yang ditemukan.</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modals */}
      {selectedFrame && (
        <FrameOptionsModal
          frame={selectedFrame}
          onClose={() => setSelectedFrame(null)}
          onToggleActive={handleToggleActive}
          onDelete={handleDeleteFrame}
        />
      )}

      {showCreateModal && (
        <CreateFrameModal
          onClose={() => setShowCreateModal(false)}
          onOpenAsset={() => {
            setShowCreateModal(false);
            setShowAssetModal(true);
          }}
          onSelectBlank={handleCreateBlankFrame}
        />
      )}

      {showAssetModal && (
        <AddAssetModal
          adminToken={adminToken}
          onClose={() => setShowAssetModal(false)}
          onAssetSelected={async (assetUrl, layout) => {
            await requestFramePhoto('/api/admin/frames', adminToken, {
              method: 'POST', body: JSON.stringify(makeSmartFramePayload(assetUrl, layout)),
            });
            setShowAssetModal(false);
            loadFrames();
          }}
        />
      )}
    </div>
  );
}

// ==============================================
// CREATE FRAME MODAL
// ==============================================
function CreateFrameModal({ onClose, onOpenAsset, onSelectBlank }) {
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

  const blankTemplatesCount = templates.filter(t => t.type === 'blank').length;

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
    onSelectBlank(frameName || 'Untitled Frame', dummySlots);
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">

        <div className="flex justify-between items-center p-5 border-b border-gray-100">
          <div><h3 className="text-xl font-bold text-gray-900">Buat Bingkai Baru</h3><p className="text-sm text-gray-500">Ukuran tetap: {FRAME_PHOTO_SIZE_TEXT}</p></div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-full p-1 transition-colors">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-6 bg-gray-50/50">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
            <button
              className="bg-white border-2 border-blue-500 rounded-xl p-6 flex flex-col items-center justify-center gap-4 hover:bg-blue-50 transition-colors shadow-sm"
            >
              <div className="text-gray-400"><File size={40} strokeWidth={1.5} /></div>
              <span className="font-bold text-gray-800">Bingkai Kosong</span>
            </button>
            <button
              onClick={onOpenAsset}
              className="bg-white border border-gray-200 rounded-xl p-6 flex flex-col items-center justify-center gap-4 hover:border-gray-400 hover:bg-gray-50 transition-all shadow-sm"
            >
              <div className="text-gray-400"><Plus size={40} strokeWidth={1.5} /></div>
              <span className="font-bold text-gray-800">Add from files</span>
            </button>
          </div>

          <div className="flex items-center justify-between border-b border-gray-200 mb-6">
            <div className="flex gap-6">
              <div className="pb-3 font-semibold text-sm flex items-center gap-2 border-b-2 border-blue-500 text-blue-600">
                Blank templates <span className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full text-xs">{blankTemplatesCount}</span>
              </div>
            </div>
            <div className="pb-3 flex items-center gap-2 text-sm text-gray-600">
              Urutkan <button className="font-semibold flex items-center gap-1 hover:text-gray-900">Popularitas <ChevronDown size={14} /></button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {templates.filter(t => t.type === 'blank').map(t => (
              <div
                key={t.id}
                className="cursor-pointer group"
                onClick={() => {
                  setSelectedTemplateId(t.id);
                  setFrameName(t.name);
                }}
              >
                <div className={`bg-white border-2 rounded-lg p-2 aspect-[3/4] mb-2 shadow-sm group-hover:shadow-md transition-all ${selectedTemplateId === t.id ? 'border-blue-500' : 'border-gray-200 group-hover:border-blue-300'}`}>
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
                  <div className="text-sm font-semibold text-gray-800 truncate">{t.name}</div>
                  {t.desc && <div className="text-[10px] text-gray-500 truncate">{t.desc}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 border-t border-gray-100 bg-white flex justify-between items-center">
          <input
            type="text"
            placeholder="Untitled Frame"
            value={frameName}
            onChange={(e) => setFrameName(e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm w-64 outline-none focus:border-blue-500"
          />
          <button
            onClick={handleCreateSubmit}
            className="bg-blue-500 hover:bg-blue-600 text-white font-bold py-2 px-6 rounded-lg transition-colors"
          >
            {selectedTemplateId ? 'Gunakan Terpilih' : 'Buat Bingkai Kosong'}
          </button>
        </div>
      </div>
    </div>
  );
}


// ==============================================
// ADD ASSET MODAL
// ==============================================
function AddAssetModal({ onClose, onAssetSelected, adminToken }) {
  const [assets, setAssets] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [fileError, setFileError] = useState('');

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    requestFramePhoto('/api/admin/frames', adminToken).then(res => {
      setAssets(Array.isArray(res) ? res : res?.data || []);
    }).catch(e => console.error(e));
  }, [adminToken]);

  const [draft, setDraft] = useState(null);
  const cycle = useRef(0);
  const uploaded = useRef(null);
  useEffect(() => () => { cycle.current++; }, []);

  const prepareFrame = async (readFile, source = null) => {
    const request = ++cycle.current;
    setFileError('');
    setIsUploading(true);
    try {
      const scanned = await detectSmartFrameFile(await readFile());
      if (cycle.current === request) {
        uploaded.current = scanned.convertedColorKey ? null : source;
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

  const saveSmartFrame = async layout => {
    requireFramePhotoSize(layout.width, layout.height);
    if (!uploaded.current) uploaded.current = await uploadFramePhoto(layout.blob,
      layout.convertedColorKey ? layout.originalName.replace(/\.[^/.]+$/, '') + '_transparent.png' : layout.originalName,
      getFramePhotoApiUrl(), adminToken);
    await onAssetSelected(uploaded.current, layout);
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

  if (draft) return <SmartFrameDialog draft={draft} onConfirm={saveSmartFrame}
    onCancel={() => { uploaded.current = null; setDraft(null); }} />;

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl flex flex-col overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex justify-between items-center bg-white z-10">
          <h3 className="text-xl font-bold text-gray-900">Tambahkan Aset dari File</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={24} /></button>
        </div>

        <div className="flex-1 overflow-auto p-6 bg-gray-50 flex flex-col gap-6" style={{ maxHeight: '70vh' }}>

          <div className="flex justify-between items-center">
            <button className="text-gray-500 font-semibold text-sm hover:text-gray-800">Refresh Aset</button>
            <button className="flex items-center gap-1 border border-gray-200 bg-white rounded-md px-3 py-1.5 text-sm text-gray-600 font-medium hover:bg-gray-50">
              Terbaru dulu <ChevronDown size={14} />
            </button>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-4">
            {assets.slice(0, 10).map((asset, i) => (
              <div
                key={i}
                onClick={() => useExistingAsset(asset.imageUrl || asset.url)}
                className="bg-white rounded-lg border border-gray-200 aspect-square flex items-center justify-center p-2 relative group cursor-pointer hover:border-blue-400 shadow-sm overflow-hidden"
              >
                <img src={asset.imageUrl || asset.url} alt="asset" className="max-w-full max-h-full object-contain" />
                <div className="absolute inset-x-0 bottom-0 bg-black/60 text-white text-[10px] p-1 truncate opacity-0 group-hover:opacity-100 transition-opacity">
                  {asset.name}
                </div>
                <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button className="bg-red-500 text-white p-1 rounded hover:bg-red-600" onClick={e => e.stopPropagation()}><Trash2 size={12} /></button>
                  <button className="bg-blue-500 text-white p-1 rounded hover:bg-blue-600" onClick={e => e.stopPropagation()}><Download size={12} /></button>
                </div>
              </div>
            ))}
            {assets.length === 0 && (
              <div className="col-span-full py-4 text-center text-gray-400 text-sm">Belum ada aset frame.</div>
            )}
          </div>

          <div
            className={`border-2 border-dashed rounded-xl p-10 flex flex-col items-center justify-center text-center cursor-pointer transition-colors mt-4
              ${isDraggingOver ? 'border-blue-500 bg-blue-50' : 'border-gray-300 bg-white hover:bg-gray-50 hover:border-gray-400'}`}
            onDragOver={(e) => { e.preventDefault(); setIsDraggingOver(true); }}
            onDragLeave={() => setIsDraggingOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadCloud size={36} className="text-gray-400 mb-3" />
            <p className="text-gray-600 font-medium">Letakkan gambar di sini atau klik untuk memilih</p>
            <p className="text-sm text-gray-600">PNG atau JPG · wajib {FRAME_PHOTO_SIZE_TEXT} (lebar × tinggi) · tanpa resize</p>
            <input
              type="file"
              accept="image/png, image/jpeg"
              className="hidden"
              ref={fileInputRef}
              onChange={handleFileChange}
            />
            {isUploading && <p className="text-blue-500 text-sm mt-2 font-bold animate-pulse">Mendeteksi kotak foto…</p>}
          </div>

          {fileError && <p role="alert" className="text-sm font-medium text-red-700">{fileError}</p>}
        </div>

        <div className="p-4 border-t border-gray-100 bg-white flex justify-end gap-3">
          <button onClick={onClose} className="bg-gray-500 hover:bg-gray-600 text-white font-bold py-2 px-6 rounded-lg text-sm transition-colors">
            Batal
          </button>
          <button className="bg-gray-300 text-gray-500 cursor-not-allowed font-bold py-2 px-6 rounded-lg text-sm">
            Buat Aset (0)
          </button>
        </div>
      </div>
    </div>
  );
}

