import React, { useState, useEffect, useRef } from 'react';
import { listDslrCameras } from '../utils/dslr.js';
import { cameraDisconnectedMessage, getCameraStreamForProfile, listVideoDevices, stopStream } from '../utils/camera.js';
import { getKioskSettings, normalizeCameraProfiles, defaultSettings, saveKioskSettings, readLocalDevicePin, saveLocalDevicePin, getActiveProjectId, setActiveProjectId, syncKioskSettings, selectCameraDevice, applyRecoveredWebcam } from '../utils/kioskConfig.js';
import { backendRequest, getBackendApiUrl, getFramePhotoApiUrl } from '../utils/backendApi.js';
import { readBoothSummary } from '../utils/boothProject.js';
import { X, Lock, Camera, Download, Power, MonitorPlay, Globe, LayoutTemplate } from './ui/icons.jsx';

export default function DeviceSetupModal({ onClose }) {
  const [settings, setSettings] = useState(getKioskSettings);
  const [cameras, setCameras] = useState([]);
  const [webcams, setWebcams] = useState([]);
  const [projects, setProjects] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState(getActiveProjectId() || '');
  const [loading, setLoading] = useState(false);
  const [boothBinding, setBoothBinding] = useState({kind:'checking'});
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [hardwareAttempt, setHardwareAttempt] = useState(0);
  const [previewError, setPreviewError] = useState('');
  const [webcamError, setWebcamError] = useState('');
  const [dslrStatus, setDslrStatus] = useState('');
  const verifiedRecovery = useRef(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [pinMode, setPinMode] = useState(false);
  const [newPin, setNewPin] = useState(readLocalDevicePin);
  const videoRef = useRef(null);

  const managedProject = boothBinding.kind === 'managed' && boothBinding.binding.project;
  const canSaveHere = ['legacy','managed'].includes(boothBinding.kind) && !managedProject;
  const currentCamera = settings.cameraProfiles[0];
  const isWebcam = currentCamera.captureMode === 'webcam';
  const selectedOption = currentCamera.captureMode === 'dslr'
    ? (currentCamera.tetherPort ? `dslr:${currentCamera.tetherPort}` : '')
    : (currentCamera.deviceId ? `webcam:${currentCamera.deviceId}` : currentCamera.deviceLabel ? 'saved-webcam' : currentCamera.useBrowserDefault ? 'default-webcam' : '');
  const cameraOptions = [
    ...webcams.map(device => ({ kind: 'webcam', key: `webcam:${device.deviceId}`, ...device })),
    ...cameras.map(device => ({ kind: 'dslr', key: `dslr:${device.port}`, port: device.port, label: device.model })),
  ];
  const optionIsMissing = selectedOption && selectedOption !== 'default-webcam'
    && !cameraOptions.some(option => option.key === selectedOption);

  useEffect(() => {
    if (!canSaveHere) return;
    let cancelled = false;
    let stream;
    const video = videoRef.current;
    const profile = { id: currentCamera.id, captureMode: currentCamera.captureMode,
      deviceId: currentCamera.deviceId, deviceLabel: currentCamera.deviceLabel, facingMode: currentCamera.facingMode };
    verifiedRecovery.current = null;
    setPreviewError('');
    if (profile.captureMode !== 'webcam' || (!profile.deviceId && !profile.deviceLabel && !previewAttempt)) return;

    async function startPreview() {
      try {
        const resolved = await getCameraStreamForProfile(profile);
        if (cancelled) {
          stopStream(resolved.stream);
          return;
        }
        stream = resolved.stream;
        if (resolved.recovered) verifiedRecovery.current = { profile, resolved };
        video.srcObject = stream;
        resolved.track.addEventListener?.('ended', () => {
          if (cancelled) return;
          stopStream(stream);
          video.srcObject = null;
          setPreviewError(cameraDisconnectedMessage);
        }, { once: true });
        // Permissions granted by this exact preview can now expose device labels.
        listVideoDevices().then(devices => {
          if (!cancelled) {
            setWebcams(devices);
            setWebcamError('');
          }
        }).catch(() => {});
      } catch (error) {
        if (!cancelled) setPreviewError(error.message || 'Kamera tidak dapat dibuka.');
      }
    }

    startPreview();
    return () => {
      cancelled = true;
      stopStream(stream);
      if (video && video.srcObject === stream) video.srcObject = null;
    };
  }, [currentCamera.id, currentCamera.captureMode, currentCamera.deviceId, currentCamera.deviceLabel, currentCamera.facingMode, previewAttempt, canSaveHere]);

  useEffect(() => {
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(),6500);
    let active = true;
    readBoothSummary({signal:request.signal}).then(async context => {
      if (!active || request.signal.aborted) return;
      if (context.kind === 'managed' && context.binding.configured && !context.binding.project) {
        const global = await backendRequest('/api/settings',null,{
          apiBase:getFramePhotoApiUrl(),signal:request.signal,cache:'no-store',redirect:'error',
        });
        if (!global || typeof global !== 'object' || Array.isArray(global)) throw new Error('Global settings not available.');
        if (!active || request.signal.aborted) return;
        const loaded = { ...defaultSettings, ...global, boothId:global.boothId || getKioskSettings().boothId };
        setSettings({ ...loaded, cameraProfiles:normalizeCameraProfiles(loaded) });
      }
      setBoothBinding(context);
      if (context.kind !== 'legacy') return;
      // Project-list failure needn't block ordinary legacy camera settings.
      try {
        const response = await fetch(`${getBackendApiUrl()}/api/projects`, { signal:request.signal });
        if (response.ok) {
          const data = await response.json();
          if (active && !request.signal.aborted) setProjects(data?.data || []);
        }
      } catch { /* Legacy project choices are optional. */ }
    }).catch(() => { if (active) setBoothBinding({kind:'error'}); })
      .finally(() => clearTimeout(timeout));
    return () => { active=false; clearTimeout(timeout); request.abort(); };
  }, []);

  useEffect(() => {
    if (!canSaveHere) return;
    let cancelled = false;
    setWebcamError('');
    setDslrStatus('Mengecek Canon DSLR lewat backend booth…');
    listVideoDevices().then(devices => {
      if (!cancelled) setWebcams(devices);
    }).catch(error => {
      if (!cancelled) {
        setWebcams([]);
        setWebcamError(error.message);
      }
    });
    listDslrCameras().then(devices => {
      if (cancelled) return;
      const found = Array.isArray(devices) ? devices.filter(device => typeof device.port === 'string' && device.port) : [];
      setCameras(found);
      setDslrStatus(found.length ? '' : 'Canon DSLR belum terdeteksi. Cek daya, kabel USB data, dan mode kamera di backend booth.');
    }).catch(error => {
      if (!cancelled) {
        setCameras([]);
        setDslrStatus(error.status === 503 ? error.message : 'Backend kamera USB belum dapat dihubungi. Windows memakai CanonBridge.exe; Mac memakai backend lokal dengan mode gPhoto.');
      }
    });
    return () => { cancelled = true; };
  }, [hardwareAttempt,canSaveHere]);

  const handleChange = (field, value) => {
    setSettings(prev => ({ ...prev, [field]: value }));
  };

  const handleCameraChange = key => {
    const selection = key === 'default-webcam' ? { kind: 'default' } : cameraOptions.find(option => option.key === key);
    setSettings(prev => selectCameraDevice(prev, currentCamera.id, selection));
  };

  const handleSave = () => {
    if (managedProject && newPin !== readLocalDevicePin()) {
      if (saveLocalDevicePin(newPin)) onClose();
      else setErrorMsg('Masukkan PIN browser 6 digit untuk menyimpan.');
      return;
    }
    if (!canSaveHere) return;
    const recovery = verifiedRecovery.current;
    const updated = recovery ? applyRecoveredWebcam(settings, recovery.profile, recovery.resolved) : settings;
    if (pinMode && !saveLocalDevicePin(newPin)) { setErrorMsg('Masukkan PIN browser 6 digit untuk menyimpan.'); return; }
    const destination = boothBinding.kind === 'managed' && boothBinding.binding.configured ? { projectId:null, apiBase:getFramePhotoApiUrl() } : undefined;
    if (saveKioskSettings({ ...updated, lockFullscreenPin: newPin }, destination)) onClose();
    else setErrorMsg('Pengaturan belum tersimpan. Coba tekan Save lagi.');
  };

  const handleProjectChange = async (projectId) => {
    if (boothBinding.kind !== 'legacy') return;
    setSelectedProjectId(projectId);
    setActiveProjectId(projectId);
    setLoading(true);
    await syncKioskSettings();
    setSettings(getKioskSettings());
    setLoading(false);
  };

  return (
    <div style={styles.overlay}>
      <div style={styles.modal}>
        <div style={styles.header}>
          <h2 style={styles.title}>Device Setup</h2>
          <button onClick={onClose} style={styles.closeBtn}><X size={24} /></button>
        </div>

        <div style={styles.content}>
          {errorMsg && <div style={styles.error}>{errorMsg}</div>}
          
          <div style={styles.section}>
            <h3 style={styles.sectionTitle}><LayoutTemplate size={18}/> Profil Kiosk</h3>
            <div style={styles.card}>
              {boothBinding.kind === 'legacy' ? <>
                <select style={styles.select} disabled={loading} value={selectedProjectId}
                  aria-label="Profil kiosk versi lama" onChange={event => { void handleProjectChange(event.target.value); }}>
                  <option value="">Setelan umum</option>
                  {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
                </select>
                <p style={styles.hint}>Pilihan ini hanya berlaku di browser untuk backend versi lama.</p>
              </> : <>
                <strong>{boothBinding.kind === 'managed'
                  ? boothBinding.binding.project?.name || (boothBinding.binding.configured ? 'Setelan umum' : 'Belum ditetapkan di server')
                  : boothBinding.kind === 'checking' ? 'Mengecek proyek…' : 'Status proyek belum tersedia'}</strong>
                <p style={styles.hint}>Hanya Owner dapat mengaktifkan proyek untuk sesi baru dari Admin → Proyek.</p>
                {managedProject && <p style={styles.hint}>Ubah kamera dan timer proyek ini dari Edit proyek di Admin. Form perangkat di sini tidak menyimpan ke proyek aktif.</p>}
              </>}
            </div>
          </div>

          {canSaveHere && <>
          <div style={styles.section}>
            <h3 style={styles.sectionTitle}><Camera size={18}/> Camera</h3>
            <div style={styles.card}>
              <div style={{ width: '100%', aspectRatio: '16/9', backgroundColor: '#000', borderRadius: '6px', marginBottom: '1rem', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {isWebcam ? (
                  <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: currentCamera.mirror !== false ? 'scaleX(-1)' : 'none' }} />
                ) : (
                  <div style={{ color: '#6b7280', textAlign: 'center', fontSize: '0.85rem' }}>
                    Preview tidak tersedia untuk DSLR
                  </div>
                )}
              </div>
              <select
                aria-label="Kamera utama"
                style={styles.select}
                value={selectedOption}
                onChange={event => handleCameraChange(event.target.value)}
              >
                <option value="" disabled>Pilih Kamera</option>
                <option value="default-webcam">Default kamera browser</option>
                {optionIsMissing && <option value={selectedOption} disabled>{currentCamera.deviceLabel || currentCamera.tetherPort || 'Kamera tersimpan'} (ID tersimpan)</option>}
                <optgroup label="Webcams">
                  {cameraOptions.filter(option => option.kind === 'webcam').map((option, index) => (
                    <option key={option.key} value={option.key}>{option.label || `Kamera ${index + 1}`}</option>
                  ))}
                </optgroup>
                <optgroup label="Canon DSLR (USB tethering)">
                  {cameraOptions.filter(option => option.kind === 'dslr').map(option => (
                    <option key={option.key} value={option.key}>{option.label || 'Canon DSLR'} ({option.port === 'gphoto2:canon-eos-1200d' ? 'USB Mac' : option.port})</option>
                  ))}
                </optgroup>
              </select>
              <p style={styles.hint}>Untuk EOS Webcam Utility, pilih Webcams. Setelah menyimpan Canon USB (Mac), lanjutkan dari pilihan frame untuk mulai live. Daftar ini hanya mengecek perangkat.</p>
              {previewError && <p role="alert" style={styles.error}>{previewError}</p>}
              {webcamError && <p role="status" style={styles.hint}>{webcamError}</p>}
              {dslrStatus && <p role="status" style={styles.hint}>{dslrStatus}</p>}
              {isWebcam && <button type="button" style={styles.changeBtn} onClick={() => setPreviewAttempt(value => value + 1)}>
                {previewError ? 'Coba lagi' : 'Coba preview webcam'}
              </button>}
              <button type="button" style={styles.changeBtn} onClick={() => setHardwareAttempt(value => value + 1)}>Muat ulang daftar kamera</button>
            </div>
          </div>

          <div style={styles.section}>
            <h3 style={styles.sectionTitle}><Download size={18}/> Download Settings</h3>
            <div style={styles.card}>
              <div style={styles.row}>
                <label style={styles.label}>Save files to local device</label>
                <input 
                  type="checkbox" 
                  checked={!!settings.saveToLocalDevice}
                  onChange={(e) => handleChange('saveToLocalDevice', e.target.checked)}
                  style={styles.toggle}
                />
              </div>
              <p style={styles.hint}>Simpan salinan foto langsung ke perangkat lokal ini.</p>
            </div>
          </div>

          </>}

          <div style={styles.section}>
            <h3 style={styles.sectionTitle}><Lock size={18}/> Lock Fullscreen PIN</h3>
            <div style={styles.card}>
              <div style={styles.row}>
                <input 
                  type={pinMode ? "text" : "password"}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  style={styles.input}
                  placeholder="PIN 6 Angka"
                />
                <button 
                  onClick={() => setPinMode(!pinMode)} 
                  style={styles.changeBtn}
                >
                  {pinMode ? 'Hide' : 'Show'}
                </button>
              </div>
              <p style={styles.hint}>PIN ini digunakan untuk membuka menu Device Setup ini dari halaman utama.</p>
            </div>
          </div>

          {canSaveHere && <>
          <div style={styles.section}>
            <h3 style={styles.sectionTitle}><Power size={18}/> Auto-Start Settings</h3>
            <div style={styles.card}>
              <div style={styles.row}>
                <label style={styles.label}>Auto-start with this project</label>
                <input 
                  type="checkbox" 
                  checked={!!settings.autoStartProject}
                  onChange={(e) => handleChange('autoStartProject', e.target.checked)}
                  style={styles.toggle}
                />
              </div>
              <p style={styles.hint}>Lewati layar tunggu dan langsung mulai sesi foto saat aplikasi dijalankan.</p>
            </div>
          </div>

          <div style={styles.section}>
            <h3 style={styles.sectionTitle}><MonitorPlay size={18}/> Screensaver</h3>
            <div style={styles.card}>
              <div style={styles.row}>
                <label style={styles.label}>Enable Screensaver (Idle Mode)</label>
                <input 
                  type="checkbox" 
                  checked={!!settings.enableScreensaver}
                  onChange={(e) => handleChange('enableScreensaver', e.target.checked)}
                  style={styles.toggle}
                />
              </div>
              <p style={styles.hint}>Tampilkan screensaver video/gambar saat booth sedang tidak digunakan.</p>
            </div>
          </div>

          <div style={styles.section}>
            <h3 style={styles.sectionTitle}><Globe size={18}/> Web browser</h3>
            <div style={styles.card}>
              <div style={styles.row}>
                <label style={styles.label}>Reduce pull-to-refresh and overscroll</label>
                <input 
                  type="checkbox" 
                  checked={!!settings.reducePullToRefresh}
                  onChange={(e) => handleChange('reducePullToRefresh', e.target.checked)}
                  style={styles.toggle}
                />
              </div>
              <p style={styles.hint}>Mencegah gesture browser bawaan yang mengganggu pengalaman kiosk.</p>
            </div>
          </div>
          </>}

        </div>

        <div style={styles.footer}>
          <button onClick={onClose} style={styles.btnCancel}>Cancel</button>
          <button onClick={handleSave} disabled={loading || (!canSaveHere && !(managedProject && newPin !== readLocalDevicePin()))} style={styles.btnSave}>{managedProject && newPin !== readLocalDevicePin() ? 'Simpan PIN browser' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}

const styles = {
  overlay: {
    position: 'fixed',
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
  },
  modal: {
    backgroundColor: '#fff',
    width: '90%',
    maxWidth: '560px',
    maxHeight: '90vh',
    borderRadius: '12px',
    display: 'flex',
    flexDirection: 'column',
    boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
    fontFamily: 'Inter, system-ui, sans-serif',
  },
  header: {
    padding: '1.25rem 1.5rem',
    borderBottom: '1px solid #e5e7eb',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    margin: 0,
    fontSize: '1.25rem',
    fontWeight: 700,
    color: '#111827',
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    color: '#6b7280',
    padding: '0.25rem',
  },
  content: {
    padding: '1.5rem',
    overflowY: 'auto',
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  section: {
    marginBottom: '1.5rem',
  },
  sectionTitle: {
    margin: '0 0 0.75rem 0',
    fontSize: '0.95rem',
    fontWeight: 600,
    color: '#374151',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem'
  },
  card: {
    backgroundColor: '#fff',
    border: '1px solid #e5e7eb',
    borderRadius: '8px',
    padding: '1rem',
  },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    fontSize: '0.9rem',
    color: '#111827',
    fontWeight: 500,
  },
  hint: {
    margin: '0.5rem 0 0 0',
    fontSize: '0.8rem',
    color: '#6b7280',
  },
  select: {
    width: '100%',
    padding: '0.6rem',
    borderRadius: '6px',
    border: '1px solid #d1d5db',
    fontSize: '0.9rem',
    outline: 'none',
  },
  input: {
    flex: 1,
    padding: '0.6rem',
    borderRadius: '6px',
    border: '1px solid #d1d5db',
    fontSize: '1rem',
    letterSpacing: '0.1em',
    outline: 'none',
  },
  changeBtn: {
    marginLeft: '0.75rem',
    padding: '0.6rem 1rem',
    backgroundColor: '#eff6ff',
    color: '#40a3eb',
    border: 'none',
    borderRadius: '6px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  toggle: {
    width: '40px',
    height: '24px',
    cursor: 'pointer',
  },
  error: {
    padding: '0.75rem',
    backgroundColor: '#fef2f2',
    color: '#991b1b',
    borderRadius: '6px',
    marginBottom: '1rem',
    fontSize: '0.85rem',
  },
  footer: {
    padding: '1.25rem 1.5rem',
    borderTop: '1px solid #e5e7eb',
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '0.75rem',
  },
  btnCancel: {
    padding: '0.6rem 1.25rem',
    backgroundColor: '#fff',
    border: '1px solid #d1d5db',
    color: '#374151',
    borderRadius: '6px',
    fontWeight: 500,
    cursor: 'pointer',
  },
  btnSave: {
    padding: '0.6rem 1.25rem',
    backgroundColor: '#0066ff',
    border: 'none',
    color: '#fff',
    borderRadius: '6px',
    fontWeight: 500,
    cursor: 'pointer',
  }
};
