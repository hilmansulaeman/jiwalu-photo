import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminButton as Button, adminButtonVariants as buttonVariants } from './ui/admin-form.jsx';
import { AdminPageHeader } from './AdminUi.jsx';
import AdminNotice, {adminNotice} from './AdminNotice.jsx';
import { AdminTabs, AdminTabsList, AdminTab, AdminTabPanel } from './ui/admin-tabs.jsx';
import { DashboardHeading, DashboardPage, DashboardPanel } from './AdminDashboardTemplate.jsx';
import { backendRequest, getFramePhotoApiUrl } from '../utils/backendApi.js';
import { validateLANGalleryOrigin } from '../utils/boothPhotoDelivery.js';
import { captureCountForFrame, getFrameChoices } from '../utils/boothPhotoPlan.js';
import { listVideoDevices } from '../utils/camera.js';
import { fetchPublishedPhotoFrames } from '../utils/customFrameConfig.js';
import { listDslrCameras, MAC_DSLR_SELECTOR } from '../utils/dslr.js';
import { readBoothCameraSettings, readBoothSummary } from '../utils/boothProject.js';
import { getKioskSettings, getSavedBoothCameraProfile } from '../utils/kioskConfig.js';

const mode = String(import.meta.env.VITE_PAYMENT_MODE || import.meta.env.VITE_MIDTRANS_ENVIRONMENT || 'sandbox').toLowerCase();
const labelClass = {
  'Aktif':'positive',
  'Terdeteksi':'positive',
  'Tersimpan':'neutral',
  'Cek manual':'attention',
  'Belum diuji':'neutral',
  'Perlu dicek':'attention',
  'Tidak siap':'negative',
};
const status = (label, detail) => ({label, detail});
const touch = 'min-h-11 whitespace-normal text-left';
const checking = status('Belum diuji', 'Pemeriksaan belum selesai.');

function cameraLabel(profile) {
  if (!profile) return 'Kamera utama';
  if (profile.captureMode === 'webcam') return 'Webcam browser';
  return profile.tetherPort === MAC_DSLR_SELECTOR ? 'Canon DSLR (gPhoto2 · Mac)' : 'Canon DSLR (EDSDK · Windows)';
}

function cameraScope(profile) {
  if (!profile) return '';
  return JSON.stringify([profile.id, profile.captureMode, profile.tetherPort, profile.deviceId, profile.deviceLabel, profile.useBrowserDefault]);
}

const normalizeLabel = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
async function readCameraInventory(_signal, profile) {
  if (!profile) return {scope:'', item:status('Tidak siap', 'Kamera utama belum disetel.')};
  let item;
  let readFailed = false;
  try {
    if (profile.captureMode === 'dslr') {
      const cameras = await listDslrCameras();
      if (!Array.isArray(cameras)) throw new Error('invalid inventory');
      if (!cameras.some(camera => camera.port === profile.tetherPort)) {
        item = status('Tidak siap', 'Port kamera utama tidak terdeteksi. Cek sambungan dan pilihan kamera di Setelan booth.');
      }
    } else {
      const devices = await listVideoDevices();
      const exact = profile.deviceId && devices.some(device => device.deviceId === profile.deviceId);
      if (!exact) {
        const label = normalizeLabel(profile.deviceLabel);
        const matched = label ? devices.filter(device => normalizeLabel(device.label) === label) : [];
        if (profile.useBrowserDefault && !profile.deviceId && !profile.deviceLabel && devices.length) {
          item = status('Cek manual', 'Daftar webcam terbaca, tetapi pilihan default dan izin kamera belum diuji.');
        } else if (matched.length === 1) {
          item = status('Cek manual', 'Nama webcam terlihat, tetapi ID perangkat berbeda. Verifikasi di Setelan booth.');
        } else {
          item = status('Tidak siap', 'Webcam yang dipilih tidak terlihat secara pasti. Cek sambungan dan izin browser.');
        }
      }
    }
    item ||= status('Terdeteksi', 'Sumber yang disetel terlihat di daftar. Live view dan hasil foto belum diuji.');
  } catch {
    readFailed = true;
    item = status('Perlu dicek', 'Daftar kamera tidak dapat dibaca. Cek koneksi atau izin, lalu coba ulang.');
  }
  return {scope:cameraScope(profile), item, readFailed};
}

const readPassiveBoothSummary = signal => readBoothSummary({signal});

async function readCurrentInventory(signal, summary) {
  if (summary?.kind === 'legacy') {
    return readCameraInventory(signal,getSavedBoothCameraProfile());
  }
  const context = await readBoothCameraSettings({signal});
  const profile = getSavedBoothCameraProfile(context?.settings);
  const result = await readCameraInventory(signal,profile);
  return { ...result, revision:context?.binding.revision ?? null, checkedCamera:cameraLabel(profile) };
}

async function readHealth(signal) {
  const apiBase = getFramePhotoApiUrl();
  const value = await backendRequest('/health', null, {apiBase, signal, cache:'no-store', redirect:'error'});
  if (value?.ok !== true) throw new Error('health unavailable');
  const origin = apiBase === window.location.origin && value.galleryVersion === 2 && validateLANGalleryOrigin(value.lanGalleryOrigin);
  return {lanReported:Boolean(origin)};
}

async function readSummary(signal) {
  const [health, catalog, booth] = await Promise.allSettled([readHealth(signal), fetchPublishedPhotoFrames({signal}), readBoothSummary({signal})]);
  return {
    health:health.status === 'fulfilled' ? health.value : null,
    booth:booth.status === 'fulfilled' ? booth.value : null,
    frames:catalog.status === 'fulfilled'
      ? getFrameChoices(catalog.value).filter(frame => captureCountForFrame(frame) != null) : null,
  };
}

function useTimedRead(read, auto = false) {
  const [state, setState] = useState({busy:false, result:null, error:false, checkedAt:null});
  const active = useRef(null);
  const run = useCallback(async (...args) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setState({busy:true, result:null, error:false, checkedAt:null});
    const { signal } = controller;
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const result = await Promise.race([
        read(signal, ...args),
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('check stopped')), {once:true})),
      ]);
      if (active.current === controller) setState({busy:false, result, error:false, checkedAt:new Date()});
    } catch {
      if (active.current === controller) setState({busy:false, result:null, error:true, checkedAt:new Date()});
    } finally {
      clearTimeout(timer);
      if (active.current === controller) active.current = null;
    }
  }, [read]);
  useEffect(() => {
    if (auto) void run();
    return () => {
      const job = active.current;
      active.current = null;
      job?.abort();
    };
  }, [auto, run]);
  return { ...state, run };
}

const healthStatus = (health, down) => health
  ? status('Aktif','Backend booth merespons.')
  : down ? status('Tidak siap','Backend booth tidak merespons atau belum sehat.') : checking;
const wifiStatus = (health, down) => !health
  ? down ? status('Perlu dicek','Status galeri Wi-Fi tidak dapat dibaca karena backend belum dapat diperiksa.') : checking
  : health.lanReported ? status('Cek manual','Server melaporkan alamat galeri. Akses HP belum dikonfirmasi.')
    : status('Tidak siap','Galeri QR Wi-Fi belum tersedia untuk booth ini. Hasil tetap bisa diunduh di Mac.');
const frameStatus = (frames, checked) => !checked ? checking : !frames
  ? status('Perlu dicek','Daftar bingkai tidak dapat dimuat.')
  : frames.length === 0 ? status('Tidak siap','Belum ada bingkai aktif yang bisa dipakai.')
    : status('Aktif',`Teratas: ${frames[0].name} · ${frames[0].count} kotak · ${captureCountForFrame(frames[0])} jepretan.`);

function StatusRow({ title, item, action, children }) {
  return (
    <div className="admin-ops-row">
      <dt>{title}</dt>
      <dd>
        <span className="admin-ui-status normal-case" data-tone={labelClass[item.label]}>{item.label}</span>
        <p>{item.detail}</p>
        {children}
      </dd>
      {action && <dd className="admin-ops-row-action">{action}</dd>}
    </div>
  );
}

// A passive glance for Beranda. No camera enumeration, printer discovery or
// customer session payloads are needed to assess these three independent sources.
async function readHomeStatus(signal) {
  const [server, frames] = await Promise.allSettled([readHealth(signal),fetchPublishedPhotoFrames({signal})]);
  return {server:server.status === 'fulfilled' ? server.value : null,
    count:frames.status === 'fulfilled' ? getFrameChoices(frames.value).filter(frame => captureCountForFrame(frame) != null).length : null};
}
export function AdminHomeHealth({onOpenOperations}) {
  const state = useTimedRead(readHomeStatus,true);
  const checked = Boolean(state.checkedAt);
  const server = state.result?.server;
  const count = state.result?.count;
  const missing = checked ? [!server && 'koneksi server', count == null && 'katalog bingkai'].filter(Boolean) : [];
  return <DashboardPanel id="home-kiosk-health" title="Kesehatan kiosk" className="home-health"
    description={state.checkedAt ? 'Diperiksa ' + state.checkedAt.toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'}) + ' WIB' : 'Memeriksa booth…'}
    action={<Button type="button" variant="ghost" onClick={onOpenOperations}>Buka Operasional</Button>}>
    {missing.length > 0 && <AdminNotice notice={adminNotice('error','Belum dapat memuat ' + missing.join(', ') + '.',
      {title:'Status kiosk belum lengkap'})} onAction={() => {void state.run();}} actionLabel="Muat ulang kesehatan" />}
    <dl className="home-health-facts" aria-busy={state.busy || undefined}>
      <div><dt>Server booth</dt><dd data-state={server ? 'available' : 'unknown'}>{!checked ? 'Memeriksa…' : server ? 'Terhubung' : 'Belum diketahui'}</dd></div>
      <div><dt>Bingkai aktif</dt><dd>{!checked ? 'Memeriksa…' : count == null ? 'Belum diketahui' : count + ' bingkai'}</dd></div>
      <div><dt>Galeri QR</dt><dd>{!checked ? 'Memeriksa…' : !server ? 'Belum diketahui' : server.lanReported ? 'Alamat Wi-Fi tersedia' : 'Belum tersedia'}</dd></div>
    </dl>
  </DashboardPanel>;
}

// Mount only the active pane: the device panel must never enumerate hardware on navigation.
export default function AdminOperations({ onNavigate, owner = false, panel='ringkasan', onPanelChange }) {
  const devices=panel==='perangkat';
  const showDevices=event=>{
    const main=event.currentTarget.closest('main');
    onPanelChange('perangkat');
    window.requestAnimationFrame(()=>main?.querySelector('[data-operations-tab="perangkat"]')?.focus({preventScroll:true}));
  };
  return <DashboardPage aria-labelledby="admin-operations-title">
    <DashboardHeading id="admin-operations-title" title="Operasional booth"
      action={!devices ? <a href="/" target="_blank" rel="noopener noreferrer" className={buttonVariants({variant:'outline',className:'min-h-11'})}>Buka booth</a> :
        owner && <Button type="button" variant="outline" className={touch} onClick={()=>onNavigate('kiosk')}>Setelan booth</Button>}>
      {['dummy','sandbox'].includes(mode) && (mode==='dummy'?'Mode demo · pembayaran simulasi':'Mode sandbox · bukan pembayaran sungguhan')}
    </DashboardHeading>
    <AdminTabs value={panel} onValueChange={onPanelChange}>
      <AdminTabsList aria-label="Tampilan Operasional">
        <AdminTab value="ringkasan" data-operations-tab="ringkasan">Ringkasan</AdminTab>
        <AdminTab value="perangkat" data-operations-tab="perangkat">Perangkat</AdminTab>
      </AdminTabsList>
      <AdminTabPanel value="ringkasan">{!devices && <OperationsSummary onNavigate={onNavigate} owner={owner} onOpenDevices={showDevices}/>}</AdminTabPanel>
      <AdminTabPanel value="perangkat">{devices && <AdminDeviceChecks embedded owner={owner} onNavigate={onNavigate}/>}</AdminTabPanel>
    </AdminTabs>
  </DashboardPage>;
}

function OperationsSummary({ onNavigate, owner, onOpenDevices }) {
  const summary = useTimedRead(readSummary, true);
  const profile = getSavedBoothCameraProfile();
  const { health, frames, booth } = summary.result || {};
  const checked = Boolean(summary.result || summary.error);
  const sourcesMissing = checked ? [
    !health && 'koneksi server', !frames && 'katalog bingkai', !booth && 'proyek booth',
  ].filter(Boolean) : [];
  const managed = booth?.kind === 'managed' && booth.binding.configured;
  const system = healthStatus(health, checked);
  const frame = frameStatus(frames, checked);
  const wifi = wifiStatus(health, checked);
  const camera = !checked ? checking : !booth
    ? status('Perlu dicek','Sumber kamera sesi baru belum terkonfirmasi.')
    : managed ? status('Belum diuji','Cek sumber kamera proyek di Perangkat.')
      : profile ? status('Tersimpan',`${cameraLabel(profile)} tersimpan; belum diuji.`)
        : status('Tidak siap','Kamera utama belum disetel.');

  // Report a concrete blocker when known; do not change or disable the booth itself.
  const blocker = checked && (!health || camera.label === 'Tidak siap') ? 'booth_health'
    : checked && frames?.length === 0 ? 'frame_photo' : null;
  const shortcuts = [
    ['booth_health', 'Buka Perangkat'],
    ['frame_photo', 'Bingkai'],
    ['gallery', 'Sesi & Galeri'],
    ...(owner ? [['kiosk', 'Setelan booth']] : []),
  ];
  const rows = [
    { key:'system', title:'Sistem booth', item:system },
    { key:'camera', title:'Kamera', item:camera },
    { key:'frame', title:'Frame Photo', item:frame, preview: frames?.length ? `${frames.length} aktif` : undefined },
    { key:'wifi', title:'QR Wi-Fi', item:wifi, preview:health && !health.lanReported ? 'Belum tersedia' : undefined },
  ];
  const moveTo = (event, tab) => {
    if(tab==='booth_health'){onOpenDevices(event);return;}
    const main = event.currentTarget.closest('main');
    onNavigate(tab);
    window.requestAnimationFrame(() => main?.focus());
  };
  const projectTitle = !checked ? '–' : !booth ? 'Belum dapat dibaca'
    : managed ? booth.binding.project?.name || 'Setelan umum' : 'Belum ditetapkan';
  const projectNote = !checked ? 'Memuat setelan sesi baru…' : !booth ? 'Status proyek tidak dapat dibaca.'
    : managed ? 'Berlaku untuk sesi baru. Sesi berjalan tidak berubah.' : 'Setelan lama tetap berlaku untuk sesi baru.';

  return <div className="admin-operations-summary">
    <DashboardPanel id="admin-ops-status" title="Kesiapan booth" className="admin-dashboard-readiness"
      description={summary.checkedAt ? <time dateTime={summary.checkedAt.toISOString()}>Diperbarui {summary.checkedAt.toLocaleTimeString('id-ID', {hour:'2-digit',minute:'2-digit'})}</time> : undefined}
      action={<Button type="button" variant="outline" className="admin-dashboard-secondary min-h-11"
        aria-label="Perbarui ringkasan" onClick={() => { void summary.run(); }} disabled={summary.busy}>
        {summary.busy ? 'Memuat…' : 'Perbarui ringkasan'}
      </Button>}>
      {sourcesMissing.length > 0 && <AdminNotice notice={adminNotice('error',
        'Belum dapat memuat ' + sourcesMissing.join(', ') + '. Gunakan Perbarui ringkasan untuk mencoba lagi.',
        {title:'Ringkasan booth belum lengkap'})} />}
      <dl className="admin-dashboard-readiness-grid" aria-live={sourcesMissing.length ? 'off' : 'polite'} aria-busy={summary.busy}>
        {rows.map(({key,title,item,preview}) => <div key={key} data-check={key}>
          <dt>{title}</dt>
          <dd><strong className="admin-dashboard-check-value" data-tone={labelClass[item.label]}>{preview ?? item.label}</strong>
            <p>{item.detail}</p></dd>
        </div>)}
      </dl>
    </DashboardPanel>

    <div className="admin-dashboard-support-grid">
      <DashboardPanel id="admin-project-next" title="Proyek sesi baru" className="admin-dashboard-project-panel">
        <strong>{projectTitle}</strong>
        <p>{projectNote}</p>
      </DashboardPanel>
      <DashboardPanel id="admin-ops-shortcuts" title="Pintasan" className="admin-dashboard-shortcuts-panel">
        <nav aria-labelledby="admin-ops-shortcuts" className="admin-dashboard-ops-shortcuts">
          {blocker && <Button type="button" className="admin-dashboard-primary min-h-11" onClick={event=>moveTo(event,blocker)}>
            {blocker==='booth_health'?'Buka Perangkat':'Buka Bingkai'}
          </Button>}
          {shortcuts.filter(([id]) => id !== blocker).map(([id,label]) => <Button key={id} type="button" variant="ghost"
            className="min-h-11" onClick={event => moveTo(event,id)}>{label}</Button>)}
        </nav>
      </DashboardPanel>
    </div>
  </div>;
}

export function AdminDeviceChecks({ onNavigate, owner = false, embedded = false }) {
  const connection = useTimedRead(readHealth, true);
  const camera = useTimedRead(readCurrentInventory);
  const booth = useTimedRead(readPassiveBoothSummary, true);
  const profile = getSavedBoothCameraProfile();
  const settings = getKioskSettings();
  const managed = Boolean(booth.result?.binding?.configured);
  const known = booth.result ?? (booth.error ? null : {kind:'checking'});
  const currentCheck = managed
    ? camera.result?.revision === booth.result.binding.revision
    : camera.result?.scope === cameraScope(profile);
  const cameraReadFailed = Boolean(camera.error || (currentCheck && camera.result?.readFailed));
  const missing = [connection.error && 'koneksi server', booth.error && 'proyek booth',
    cameraReadFailed && 'daftar kamera'].filter(Boolean);
  const deviceStatus = booth.error ? status('Perlu dicek','Setelan kamera sesi baru tidak dapat dibaca.') :
    !profile && !managed ? status('Tidak siap','Kamera utama belum disetel.') :
    camera.busy ? status('Belum diuji','Sedang membaca daftar perangkat…') :
    camera.error ? status('Perlu dicek','Waktu cek daftar kamera habis. Coba ulang.') :
    currentCheck ? camera.result.item :
      status('Belum diuji','Kamera sudah dipilih, tetapi daftarnya belum diperiksa.');
  return <section aria-label="Pemeriksaan perangkat" className="admin-ops">
    <AdminPageHeader secondary={embedded} title="Pemeriksaan perangkat" description="Pemeriksaan di halaman ini tidak mengambil foto atau mencetak.">
      {!embedded && <Button type="button" variant="ghost" className={touch} onClick={() => onNavigate('operations')}>Kembali ke Operasional</Button>}
      {owner && !embedded && <Button type="button" variant="outline" className={touch} onClick={() => onNavigate('kiosk')}>Setelan booth</Button>}
    </AdminPageHeader>
    {missing.length > 0 && <AdminNotice notice={adminNotice('error',
      'Belum dapat memuat ' + missing.join(', ') + '.' + (cameraReadFailed ? ' Gunakan Cek daftar kamera untuk mencoba lagi.' : ''),
      {title:'Pemeriksaan perangkat belum lengkap'})}
      actionLabel="Muat ulang status perangkat" busy={connection.busy || booth.busy}
      onAction={connection.error || booth.error ? () => {
        if (connection.error) void connection.run();
        if (booth.error) void booth.run();
      } : undefined} />}
    <section className="admin-ops-sheet" aria-labelledby="admin-devices-local">
      <div className="admin-ops-sheet-head"><h2 id="admin-devices-local">Kamera dan koneksi</h2></div>
      <dl aria-live={missing.length ? 'off' : 'polite'}>
        <StatusRow title={managed ? (currentCheck ? camera.result.checkedCamera : 'Kamera proyek aktif') : cameraLabel(profile)}
          item={deviceStatus}
          action={(profile || managed) && <Button type="button" className={touch} disabled={camera.busy || known?.kind === 'checking'}
            onClick={() => { void camera.run(known); }}>
            {camera.busy ? 'Membaca daftar kamera…' : 'Cek daftar kamera'}
          </Button>}>
          {camera.checkedAt && currentCheck && <p className="admin-ops-time">Daftar diperiksa {camera.checkedAt.toLocaleTimeString('id-ID')}</p>}
          {!booth.error && !profile && !managed && <p>{owner ? 'Tentukan kamera utama di Setelan booth.' : 'Minta Owner menentukan kamera utama.'}</p>}
        </StatusRow>
        <StatusRow title="Koneksi backend" item={healthStatus(connection.result, connection.error)}
          action={<Button type="button" variant="outline" className={touch} disabled={connection.busy} onClick={() => { void connection.run(); }}>
            {connection.busy ? 'Memeriksa koneksi…' : 'Cek koneksi booth'}
          </Button>} />
      </dl>
    </section>
    <section className="admin-ops-sheet" aria-labelledby="admin-devices-manual">
      <div className="admin-ops-sheet-head"><h2 id="admin-devices-manual">Uji manual operator</h2></div>
      <dl>
        <StatusRow title="Printer" item={status('Belum diuji',settings.printerName
          ? `Printer yang disetel: ${settings.printerName}. Hasil kertas belum diperiksa.`
          : 'Belum ada nama printer yang tersimpan. Hasil kertas belum diperiksa.')}>
          <p>Cek antrean dan kertas di pengaturan printer komputer booth.</p>
        </StatusRow>
        <StatusRow title="Galeri QR Wi-Fi" item={wifiStatus(connection.result, connection.error)}>
          <p>Scan QR dari sesi uji dengan HP di Wi-Fi yang sama.</p>
        </StatusRow>
      </dl>
    </section>
  </section>;
}
