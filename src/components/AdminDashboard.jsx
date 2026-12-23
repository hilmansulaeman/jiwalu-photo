import { useState, useEffect, useRef } from 'react';
import { AdminDialog, AdminPageHeader, AdminStatus } from './AdminUi.jsx';
import AdminNotice, { adminNotice, adminErrorText } from './AdminNotice.jsx';
import PaymentView from './PaymentView';
import WalletTab from './WalletTab';
import FrameManager from './FrameManager';
import { GIF_LIST_PATH, isRetiredGifCollectionPath } from '../utils/adminGifRoutes.js';
import AdminKioskDirectory from './AdminKioskDirectory.jsx';
import AdminBoothFilters from './AdminBoothFilters.jsx';
import { AdminTab, AdminTabPanel, AdminTabs, AdminTabsList } from './ui/admin-tabs.jsx';
import { AdminPaymentDetails, AdminPaymentsTable, PaymentStatusBadge } from './AdminPayments.jsx';
import { adminPaymentExportColumns, adminPaymentStatuses, formatPaymentAmount, formatPaymentWib, paymentEventLabel, paymentStatus } from '../utils/adminPaymentPresentation.js';
import { manualVoucherPayload, voucherSaveMatches } from '../utils/adminManualVoucher.js';
import PaymentKeyTab from './PaymentKeyTab';
import { supabase } from '../utils/supabaseClient';
import { getPublicGalleryBaseUrl, saveAdminKioskSettings, normalizeCameraProfiles, defaultSettings as defaultKioskSettings } from '../utils/kioskConfig.js';
import { getFrameSettings, saveFrameSettings } from '../utils/frameConfig.js';
import { fetchCustomFrames, setCustomFrameDisabled, validateFrameConfig } from '../utils/customFrameConfig.js';
import { FRAMES } from '../utils/photoConfig.js';
import { BACKEND_API_URL, backendRequest, formatCurrency, formatDateTime, getBackendApiUrl, reportMonitoringError } from '../utils/backendApi.js';
import { getCameraStreamForProfile, stopStream, listVideoDevices } from '../utils/camera.js';
import { captureDslrPhoto, listDslrCameras, MAC_DSLR_SELECTOR } from '../utils/dslr.js';
import useMacDslrPreview from '../utils/useMacDslrPreview.js';
import { clearRecoveryHistory, getAdminRecoveryHistory, removeRecoverySession, saveRecoverySession } from '../utils/sessionRecovery.js';
import AdminOverview from './AdminOverview.jsx';
import AdminPaymentReport from './AdminPaymentReport.jsx';
import {defaultReportScope,fetchCompleteReportRows} from '../utils/adminReportScope.js';
import {useAdminReportRows} from '../utils/useAdminReportRows.js';
import AdminOperations from './AdminOperations.jsx';
import AdminPagination from './AdminPagination.jsx';
import { AdminNumberHead, AdminNumberCell, AdminNumberStamp } from './AdminRecordNumber.jsx';
import { localPageOf, readAdminListPage } from '../utils/adminPagination.js';
import { AdminButton as Button, adminButtonVariants as buttonVariants, AdminInput, AdminNativeSelect, AdminTextarea, AdminDateField } from './ui/admin-form.jsx';
import { AdminConfirm, AdminDialog as RegistryAdminDialog } from './ui/admin-overlay.jsx';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from './ui/admin-dashboard-table.jsx';
import { dateAtJakartaBoundary, getJakartaDate } from '../utils/adminDates.js';
import ProfileTab from './ProfileTab';
import ProjectManager from './ProjectManager.jsx';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faTableCellsLarge, faDesktop, faImage, faChartColumn, faReceipt, faSquare, faVideo, faTicket, faCreditCard, faUser, faCalendar, faFilter, faBorderAll, faSquarePollVertical, faFolderOpen } from '@fortawesome/free-solid-svg-icons';
import AdminShell from './AdminShell.jsx';
import { AdminTheme, AdminThemeToggle } from './AdminTheme.jsx';
import AdminLinkedSession from './AdminLinkedSession.jsx';
import AdminSessionSupport from './AdminSessionSupport.jsx';
import AdminIssuedGalleryQR from './AdminIssuedGalleryQR.jsx';
import { sessionSupportModel, supportAvailability, isSessionSupportSearch, localDraftFromLocation, localDraftHref, sessionSupportHref } from '../utils/adminSessionSupport.js';
import { linkedSessionFromPath, sessionDetailHref } from '../utils/adminLinkedSession.js';
import logoLogin from '../assets/logo_login.svg';
const ADMIN_TOKEN_KEY = 'urbanmenphoto_admin_token';
const ADMIN_USER_KEY = 'urbanmenphoto_admin_user';
const ADMIN_EXPIRES_KEY = 'urbanmenphoto_admin_expires_at';
const ADMIN_PAYMENT_MODE = String(import.meta.env.VITE_PAYMENT_MODE || import.meta.env.VITE_MIDTRANS_ENVIRONMENT || 'sandbox').toLowerCase();
const ADMIN_PAYMENT_LABEL = ADMIN_PAYMENT_MODE === 'dummy' ? 'Mode demo · pembayaran simulasi' :
  ADMIN_PAYMENT_MODE === 'sandbox' ? 'Mode sandbox · pembayaran uji' : 'Nominal dan pencairan produksi belum diverifikasi di Admin.';

// --- SVG Icons Helper Components ---
const OverviewIcon = () => <FontAwesomeIcon icon={faSquarePollVertical} className="text-[18px]" />;
const KioskIcon = () => <FontAwesomeIcon icon={faDesktop} className="text-[18px]" />;
const GalleryIcon = () => <FontAwesomeIcon icon={faImage} className="text-[18px]" />;
const StatisticIcon = () => <FontAwesomeIcon icon={faSquarePollVertical} className="text-[18px]" />;
const TransactionIcon = () => <FontAwesomeIcon icon={faReceipt} className="text-[18px]" />;
const FramePhotoIcon = () => <FontAwesomeIcon icon={faBorderAll} className="text-[18px]" />;
const FrameGifIcon = () => <FontAwesomeIcon icon={faVideo} className="text-[18px]" />;
const VoucherIcon = () => <FontAwesomeIcon icon={faTicket} className="text-[18px]" />;
const PaymentKeyIcon = () => <FontAwesomeIcon icon={faCreditCard} className="text-[18px]" />;
const ProfileIcon = () => <FontAwesomeIcon icon={faUser} className="text-[18px]" />;
const FilterIcon = () => <FontAwesomeIcon icon={faFilter} className="text-[18px]" />;
const ProjectIcon = () => <FontAwesomeIcon icon={faFolderOpen} className="text-[18px]" />;

const MENU_ITEMS = [
  { id: 'operations', label: 'Operasional', icon: <KioskIcon /> },
  { id: 'overview', label: 'Overview', icon: <OverviewIcon /> },
  { id: 'projects', label: 'Proyek', icon: <ProjectIcon /> },
  { id: 'kiosks', label: 'Daftar Kiosk', icon: <KioskIcon /> },
  { id: 'kiosk', label: 'Setelan booth', icon: <KioskIcon /> },
  { id: 'filters', label: 'Filters', icon: <FilterIcon /> },
  { id: 'recovery', label: 'Recovery', icon: <TransactionIcon /> },
  { id: 'storage', label: 'Storage', icon: <GalleryIcon /> },
  { id: 'gallery', label: 'Gallery', icon: <GalleryIcon /> },
  { id: 'reports', label: 'Reports', icon: <StatisticIcon /> },
  { id: 'statistic', label: 'Statistic', icon: <StatisticIcon /> },
  { id: 'payments', label: 'Payments', icon: <PaymentKeyIcon /> },
  { id: 'messages', label: 'Messages', icon: <GalleryIcon /> },
  { id: 'frame_photo', label: 'Frame Photo', icon: <FramePhotoIcon /> },
  { id: 'frame_gif', label: 'Frame GIF', icon: <FrameGifIcon /> },
  { id: 'voucher', label: 'Voucher', icon: <VoucherIcon /> },
  { id: 'profile', label: 'Profile', icon: <ProfileIcon /> },
  { id: 'wallet', label: 'Dompet', icon: <PaymentKeyIcon /> },
  { id: 'admin_users', label: 'Admin Users', icon: <KioskIcon /> },
  { id: 'audit_logs', label: 'Audit Logs', icon: <StatisticIcon /> },
  { id: 'payment_key', label: 'Payment Key', icon: <PaymentKeyIcon /> },
];

const STAFF_ALLOWED_MENUS = new Set(['operations', 'profile', 'filters', 'recovery', 'gallery', 'reports', 'statistic', 'payments', 'messages', 'frame_photo']);

const getAdminTabFromPath = () => {
  const section = window.location.pathname.replace(/^\/admin\/?/, '').split('/')[0];
  if (!section) return 'landing';
  if (isRetiredGifCollectionPath(window.location.pathname)) return 'frame_gif';
  if (section === 'kiosk-settings') return 'kiosk';
  if (section === 'statistic') return 'overview';
  if (section === 'transaction') return 'payments';
  if (legacyDevicePath()) return 'operations';
  return MENU_ITEMS.some(item => item.id === section) ? section : 'operations';
};

const getAdminPath = (tab, owner) => {
  return tab === (owner ? 'overview' : 'operations') ? '/admin' : `/admin/${tab}`;
};

const legacyDevicePath = () => /^\/admin\/(?:booth_health|devices)\/?$/.test(window.location.pathname);
const getOperationsPanel = () => {
  if(legacyDevicePath()) return 'perangkat';
  const tabs = new URLSearchParams(window.location.search).getAll('tab');
  return /^\/admin\/operations\/?$/.test(window.location.pathname) && tabs.length===1 && tabs[0]==='perangkat' ? 'perangkat' : 'ringkasan';
};
const operationsPanelUrl = panel => '/admin/operations'+(panel==='perangkat'?'?tab=perangkat':'');
const legacyPaymentPath = () => /^\/admin\/transaction\/?$/.test(window.location.pathname);
const getPaymentPanel = () => legacyPaymentPath() ||
  (getAdminTabFromPath() === 'payments' && new URLSearchParams(window.location.search).get('tab') === 'riwayat')
  ? 'riwayat' : 'transaksi';
const paymentPanelUrl = (panel) => {
  const url = new URL(window.location.href);
  url.pathname = '/admin/payments';
  if (panel === 'riwayat') url.searchParams.set('tab','riwayat');
  else url.searchParams.delete('tab');
  return url.pathname + url.search + url.hash;
};

const spreadsheetEscape = (value) => {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString();
  const normalized = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return normalized
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
};

const getNestedValue = (row, path) => {
  if (!path) return '';
  return String(path).split('.').reduce((value, key) => value?.[key], row);
};

const buildSpreadsheetHTML = (rows = [], columns = []) => {
  const headers = columns.map(column => `<th>${spreadsheetEscape(column.label || column.key)}</th>`).join('');
  const body = rows.map(row => `<tr>${columns.map(column => {
    const value = column.value ? column.value(row) : getNestedValue(row, column.key);
    return `<td>${spreadsheetEscape(value)}</td>`;
  }).join('')}</tr>`).join('');
  return `<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
  </head>
  <body>
    <table border="1">
      <thead><tr>${headers}</tr></thead>
      <tbody>${body}</tbody>
    </table>
  </body>
</html>`;
};

const toSpreadsheetFilename = (filename = 'urbanmenphoto_report.xls') => (
  String(filename).replace(/\.(csv|xlsx?)$/i, '') + '.xls'
);

const downloadSpreadsheet = (filename, rows = [], columns = []) => downloadReportHTML(filename,buildSpreadsheetHTML(rows,columns));
const downloadReportHTML = (filename, html) => {
  const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = toSpreadsheetFilename(filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const reportDateStamp = () => new Date().toISOString().slice(0, 10);

const fetchAllAdminRows = async (endpoint, adminToken, extraParams = {}) => {
  const rows = [];
  let page = 1;
  let totalPages = 1;

  do {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: '100',
      ...extraParams,
    });
    const separator = endpoint.includes('?') ? '&' : '?';
    const data = await backendRequest(`${endpoint}${separator}${params.toString()}`, adminToken);
    if (Array.isArray(data)) return data;

    if (!Array.isArray(data?.items)) throw new Error('Daftar admin tidak valid.');
    rows.push(...data.items);
    totalPages = Number(data?.totalPages || 1);
    page += 1;
  } while (page <= totalPages);

  return rows;
};

const SESSION_EXPORT_COLUMNS = [
  { key: 'id', label: 'Session ID' },
  { key: 'shortCode', label: 'Short Code' },
  { key: 'status', label: 'Status' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'layoutId', label: 'Layout' },
  { key: 'paperSize', label: 'Paper Size' },
  { key: 'frameId', label: 'Frame' },
  { key: 'downloadUrl', label: 'Download URL' },
  { key: 'finalImage.url', label: 'Final Image' },
  { key: 'printImage.url', label: 'Print Image' },
  { key: 'animatedImage.url', label: 'Animated Image' },
  { key: 'images', label: 'Jumlah aset tersimpan', value: row => new Set(Array.isArray(row.images) ? row.images.filter(Boolean) : []).size },
  { key: 'createdAt', label: 'Created At', value: row => formatDateTime(row.createdAt) },
  { key: 'updatedAt', label: 'Updated At', value: row => formatDateTime(row.updatedAt) },
  { key: 'expiresAt', label: 'Expires At', value: row => formatDateTime(row.expiresAt) },
];

const PAYMENT_EXPORT_COLUMNS = [
  { key: 'id', label: 'Payment ID' },
  { key: 'sessionId', label: 'Session ID' },
  { key: 'provider', label: 'Provider' },
  { key: 'amount', label: 'Amount' },
  { key: 'currency', label: 'Currency' },
  { key: 'status', label: 'Status' },
  { key: 'createdAt', label: 'Created At', value: row => formatDateTime(row.createdAt) },
  { key: 'updatedAt', label: 'Updated At', value: row => formatDateTime(row.updatedAt) },
];

const TRANSACTION_EXPORT_COLUMNS = [
  { key: 'id', label: 'Transaction ID' },
  { key: 'sessionId', label: 'Session ID' },
  { key: 'provider', label: 'Provider' },
  { key: 'amount', label: 'Amount' },
  { key: 'currency', label: 'Currency' },
  { key: 'status', label: 'Status' },
  { key: 'createdAt', label: 'Created At', value: row => formatDateTime(row.createdAt) },
];

const PAYMENT_LOG_EXPORT_COLUMNS = [
  { key: 'id', label: 'Log ID' },
  { key: 'paymentId', label: 'Payment ID' },
  { key: 'sessionId', label: 'Session ID' },
  { key: 'event', label: 'Event' },
  { key: 'provider', label: 'Provider' },
  { key: 'amount', label: 'Amount' },
  { key: 'currency', label: 'Currency' },
  { key: 'statusBefore', label: 'Status Before' },
  { key: 'statusAfter', label: 'Status After' },
  { key: 'providerRef', label: 'Provider Ref' },
  { key: 'ip', label: 'IP' },
  { key: 'userAgent', label: 'User Agent' },
  { key: 'createdAt', label: 'Created At', value: row => formatDateTime(row.createdAt) },
];

const MESSAGE_EXPORT_COLUMNS = [
  { key: 'id', label: 'Message ID' },
  { key: 'sessionId', label: 'Session ID' },
  { key: 'channel', label: 'Channel' },
  { key: 'recipient', label: 'Recipient' },
  { key: 'downloadUrl', label: 'Download URL' },
  { key: 'status', label: 'Status' },
  { key: 'createdAt', label: 'Created At', value: row => formatDateTime(row.createdAt) },
];

const AUDIT_EXPORT_COLUMNS = [
  { key: 'id', label: 'Audit ID' },
  { key: 'actorId', label: 'Actor ID' },
  { key: 'action', label: 'Action' },
  { key: 'resource', label: 'Resource' },
  { key: 'metadata', label: 'Metadata', value: row => row.metadata ? JSON.stringify(row.metadata) : '' },
  { key: 'ip', label: 'IP' },
  { key: 'userAgent', label: 'User Agent' },
  { key: 'success', label: 'Success', value: row => row.success ? 'yes' : 'no' },
  { key: 'createdAt', label: 'Created At', value: row => formatDateTime(row.createdAt) },
];

const successNotice = message => adminNotice('success', message);
const errorNotice = message => adminNotice('error', message);
const infoNotice = message => adminNotice('info', message);

function StatusBadge({ status, before }) {
  const normalized = String(status || 'unknown').toLowerCase();
  const isSuccess = ['paid', 'success', 'sent', 'completed', 'finalized', 'active', 'saved', 'local'].includes(normalized);
  const isPending = ['pending', 'created', 'processing', 'queued', 'waiting', 'saving'].includes(normalized);
  const isFailed = ['failed', 'expired', 'cancelled', 'canceled', 'error', 'inactive'].includes(normalized);
  return (
    <span className="admin-ui-status" data-tone={isSuccess ? 'positive' : isPending ? 'attention' : isFailed ? 'negative' : 'neutral'}>
      {normalized === 'paid' ? 'Success Paid' : `${before ? `${before} → ` : ''}${normalized}`}
    </span>
  );
}

function KioskSettingsTab({ projectId, adminToken, onBack, backLabel = 'Kembali ke Proyek' }) {
  const [settings, setSettings] = useState(null);
  const [savedMessage, setSavedMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const [settingsInfo, setSettingsInfo] = useState(null);
  const coverPending = useRef(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadSettings, setReloadSettings] = useState(0);
  const savePending = useRef(false);
  const loadedScope = useRef(null);
  const mounted = useRef(false);
  const [dslrCameras, setDslrCameras] = useState([]);
  const [webcams, setWebcams] = useState([]);
  const [cameraMessage, setCameraMessage] = useState('');
  const [refreshingCameraId, setRefreshingCameraId] = useState('');
  const [deviceListMessage, setDeviceListMessage] = useState(null);
  const [inventory, setInventory] = useState({});
  const inventoryJob = useRef(null);
  const [isTestingCamera, setIsTestingCamera] = useState(false);
  const [previewCameraId, setPreviewCameraId] = useState('');
  const [projectName, setProjectName] = useState('');
  const [projectCover, setProjectCover] = useState('');
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const previewVideoRef = useRef(null);
  const previewStreamRef = useRef(null);
  const previewAttemptRef = useRef(0);
  const dslrTestPending = useRef(false);
  const [previewImage, setPreviewImage] = useState('');
  const { active: macPreviewActive, src: macPreviewSrc, error: macPreviewError, start: startMacPreview, stop: stopMacPreview } = useMacDslrPreview();

  useEffect(() => {
    stopMacPreview();
  }, [adminToken, projectId, stopMacPreview]);

  useEffect(() => () => {
    previewAttemptRef.current += 1;
    stopStream(previewStreamRef.current);
  }, []);

  useEffect(() => () => {
    const current = inventoryJob.current;
    inventoryJob.current = null;
    current?.abort();
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const apiBase = getBackendApiUrl();
    loadedScope.current = null;
    setSettings(null);
    setLoadError('');
    setSavedMessage('');
    setSaveError('');
    setSettingsInfo(null);
    const fetchSettings = async () => {
      try {
        const url = projectId ? '/api/admin/projects/' + encodeURIComponent(projectId) : '/api/settings';
        const res = await backendRequest(url, projectId ? adminToken : null, { apiBase, signal, cache: 'no-store', redirect: 'error' });
        if (signal.aborted) return;
        if (!res || typeof res !== 'object' || Array.isArray(res) || (projectId && res.id !== projectId)) throw new Error('invalid settings');
        const fetchedSettings = projectId ? (res.settings || {}) : res;
        const merged = { ...defaultKioskSettings, ...fetchedSettings };
        loadedScope.current = { projectId, apiBase, projectName: projectId ? res.name || '' : '' };
        setSettings({ ...merged, cameraProfiles: normalizeCameraProfiles(merged) });
        if (projectId) {
          setProjectName(res.name || '');
          setProjectCover(res.coverImage || res.cover || '');
        }
      } catch {
        if (!signal.aborted) setLoadError('Pengaturan tidak bisa dimuat. Coba lagi.');
      }
    };
    void fetchSettings();
    return () => controller.abort();
  }, [projectId, adminToken, reloadSettings]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setSavedMessage('');
    setSaveError('');
    setSettings(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  const loadCameraDevices = async (profile) => {
    if (inventoryJob.current) return;
    const controller = new AbortController();
    inventoryJob.current = controller;
    const mode = profile.captureMode === 'webcam' ? 'webcam' : 'dslr';
    setRefreshingCameraId(profile.id);
    setDeviceListMessage(null);
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const devices = await Promise.race([
        mode === 'webcam' ? listVideoDevices() : listDslrCameras(),
        new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('timeout')), {once:true})),
      ]);
      if (inventoryJob.current !== controller) return;
      if (!Array.isArray(devices)) throw new Error('invalid device list');
      if (mode === 'webcam') setWebcams(devices);
      else setDslrCameras(devices);
      setInventory(prev => ({...prev, [mode]:'read'}));
      setDeviceListMessage({ id:profile.id, mode, text:devices.length
        ? devices.length + ' perangkat terlihat dalam daftar. Hasil foto belum diuji.'
        : 'Daftar berhasil dibaca, tetapi tidak ada perangkat yang terdeteksi.' });
    } catch {
      if (inventoryJob.current !== controller) return;
      if (mode === 'webcam') setWebcams([]);
      else setDslrCameras([]);
      setInventory(prev => ({...prev, [mode]:'unavailable'}));
      setDeviceListMessage({ id:profile.id, mode, failed:true, text:'Daftar perangkat tidak dapat dibaca. Cek sambungan atau izin, lalu coba lagi.' });
    } finally {
      clearTimeout(timer);
      if (inventoryJob.current === controller) {
        inventoryJob.current = null;
        setRefreshingCameraId('');
      }
    }
  };

  const updateCameraProfile = (profileId, changes) => {
    setSavedMessage('');
    setSaveError('');
    const sourceChanged = ['captureMode', 'deviceId', 'tetherPort'].some(field => field in changes);
    if (profileId === previewCameraId && (sourceChanged || changes.enabled === false)) {
      handleStopPreview();
    }
    setSettings(prev => ({
      ...prev,
      cameraProfiles: (prev.cameraProfiles || []).map(profile => profile.id === profileId ? { ...profile, ...changes } : profile),
    }));
  };

  const getCameraProfileStatus = (profile) => {
    if (!profile.enabled) return { text: 'Nonaktif', color: 'var(--admin-control-muted,#6b7280)', background: 'var(--admin-control-secondary,#f3f4f6)' };
    const mode = profile.captureMode === 'webcam' ? 'webcam' : 'dslr';
    const id = mode === 'webcam' ? profile.deviceId : profile.tetherPort;
    const caution = { color:'var(--admin-warning-text,#713f12)', background:'var(--admin-warning-bg,#fef3c7)' };
    if (mode === 'webcam' && profile.useBrowserDefault) return { ...caution, text:'Kamera default dipilih. Sumber gambar belum diuji.' };
    if (!id && !(mode === 'webcam' && profile.deviceLabel)) return { ...caution, text:mode === 'webcam' ? 'Pilih Webcam' : 'Pilih Canon DSLR' };
    if (inventory[mode] === 'unavailable') return { ...caution, text:'Daftar belum bisa diperiksa.' };
    if (inventory[mode] !== 'read') return { ...caution, text:'Pilihan tersimpan. Daftar perangkat belum diperiksa.' };
    const found = mode === 'webcam' ? webcams.some(device => device.deviceId === id) : dslrCameras.some(device => device.port === id);
    return found
      ? { text:mode === 'webcam' ? 'Webcam terdeteksi di daftar' : 'Canon DSLR terdeteksi di daftar', color:'var(--admin-success-text,#166534)', background:'var(--admin-success-bg,#dcfce7)' }
      : { text:'Pilihan belum terdeteksi di daftar.', color:'var(--admin-error-text,#991b1b)', background:'var(--admin-error-bg,#fee2e2)' };
  };

  const handleTestCamera = async (cameraId) => {
    const cameraProfile = settings.cameraProfiles?.find(profile => profile.id === cameraId) || settings.cameraProfiles?.[0];
    const isDslr = (cameraProfile?.captureMode || 'dslr') === 'dslr';
    if (isDslr && (dslrTestPending.current || macPreviewActive)) return;
    if (isDslr) dslrTestPending.current = true;
    stopMacPreview();
    const attempt = ++previewAttemptRef.current;
    setIsTestingCamera(true);
    setCameraMessage('');
    setPreviewImage('');
    stopStream(previewStreamRef.current);
    previewStreamRef.current = null;
    try {
      setPreviewCameraId(cameraProfile?.id || '');

      if (!isDslr) {
        const { stream } = await getCameraStreamForProfile(cameraProfile);
        if (attempt !== previewAttemptRef.current) {
          stopStream(stream);
          return;
        }
        listVideoDevices().then(devices => {
          if (attempt === previewAttemptRef.current) setWebcams(devices);
        }).catch(() => {});
        previewStreamRef.current = stream;
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = stream;
          await previewVideoRef.current.play();
        }
        if (attempt === previewAttemptRef.current) setCameraMessage(infoNotice('Preview Webcam aktif.'));
        return;
      }

      if (!cameraProfile?.tetherPort) throw new Error('Pilih Canon DSLR terlebih dahulu.');
      const result = await captureDslrPhoto(cameraProfile.tetherPort, { adminToken });
      if (attempt !== previewAttemptRef.current) return;
      setPreviewImage(result.url);
      setCameraMessage(successNotice(`Foto uji ${cameraProfile.name || 'DSLR'} berhasil diambil.`));
    } catch (err) {
      if (attempt === previewAttemptRef.current) {
        stopStream(previewStreamRef.current);
        previewStreamRef.current = null;
        setCameraMessage(errorNotice(isDslr && !cameraProfile?.tetherPort
          ? 'Pilih Canon DSLR terlebih dahulu.' : 'Uji kamera belum berhasil. Periksa sambungan, izin, dan pilihan kamera.'));
      }
    } finally {
      if (isDslr) dslrTestPending.current = false;
      if (attempt === previewAttemptRef.current) setIsTestingCamera(false);
    }
  };

  const toggleMacPreview = (profile) => {
    if (macPreviewActive) {
      handleStopPreview();
      return;
    }
    previewAttemptRef.current += 1;
    stopStream(previewStreamRef.current);
    previewStreamRef.current = null;
    setCameraMessage('');
    setPreviewImage('');
    setPreviewCameraId(profile.id);
    startMacPreview(profile.tetherPort, { adminToken });
  };

  const handleStopPreview = () => {
    stopMacPreview();
    previewAttemptRef.current += 1;
    setIsTestingCamera(false);
    stopStream(previewStreamRef.current);
    previewStreamRef.current = null;
    setPreviewCameraId('');
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    setPreviewImage('');
    setCameraMessage(infoNotice('Preview kamera dihentikan.'));
  };

  const handleUseCurrentFrontendUrl = () => {
    const currentUrl = window.location.origin.replace(/\/$/, '');
    setSettings(prev => ({
      ...prev,
      publicFrontendUrl: currentUrl,
      publicGalleryBaseUrl: currentUrl,
    }));
    setSettingsInfo(infoNotice('Alamat frontend diisi, tetapi belum disimpan. Ini tidak mengubah QR Wi-Fi.'));
  };

  const handleUseDefaultBackendUrl = () => {
    setSettings(prev => ({ ...prev, backendApiUrl: BACKEND_API_URL }));
    setSettingsInfo(infoNotice('Alamat default diisi, tetapi belum disimpan.'));
  };

  const handleCopyText = async (text) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setSettingsInfo(infoNotice('Alamat berhasil disalin.'));
    } catch {
      setSettingsInfo(errorNotice('Browser tidak mengizinkan penyalinan otomatis.'));
    }
  };

  const handleUploadCover = async (e) => {
    const file = e.target.files?.[0];
    const scope = loadedScope.current;
    if (!file || coverPending.current || !scope) return;

    coverPending.current = true;
    setIsUploadingCover(true);
    setSettingsInfo(null);
    try {
      const formData = new FormData();
      formData.append('file', file, file.name);

      const res = await fetch(`${getBackendApiUrl()}/api/admin/frames/upload`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${adminToken}` },
        body: formData
      });
      if (!res.ok) throw new Error('Gagal upload cover');
      const resData = await res.json();
      const assetUrl = resData.data?.url || resData.url || resData.imageUrl;
      if (typeof assetUrl === 'string' && assetUrl.trim()) {
        if (mounted.current && loadedScope.current === scope) {
          setProjectCover(assetUrl);
          setSettingsInfo(infoNotice('Sampul sudah terunggah. Simpan pengaturan untuk menerapkannya pada proyek.'));
        }
      } else {
        throw new Error('URL gambar tidak ditemukan dari response server');
      }
    } catch {
      if (mounted.current && loadedScope.current === scope) setSettingsInfo(errorNotice('Sampul belum terunggah. Pilih ulang file untuk mencoba lagi.'));
    } finally {
      coverPending.current = false;
      if (mounted.current) setIsUploadingCover(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const scope = loadedScope.current;
    if (savePending.current || coverPending.current || !settings || !scope || scope.projectId !== projectId || !adminToken) return;
    savePending.current = true;
    setSavingSettings(true);
    setSavedMessage('');
    setSaveError('');
    setSettingsInfo(null);
    try {
      const result = await saveAdminKioskSettings({
        settings, projectId, projectName, projectCover, adminToken, apiBase: scope.apiBase,
      });
      if (!mounted.current || loadedScope.current !== scope) return;
      setSettings(result.settings);
      if (result.project) {
        scope.projectName = result.project.name || '';
        setProjectName(result.project.name || '');
        setProjectCover(result.project.coverImage || result.project.cover || '');
      }
      if (result.cacheError) {
        setSaveError('Server sudah menyimpan, tetapi browser tidak bisa memperbarui salinan lokal. Sinkronkan lagi sebelum membuka booth.');
      } else {
        setSavedMessage('Pengaturan berhasil disimpan.');
      }
    } catch (error) {
      if (mounted.current && loadedScope.current === scope) {
        setSaveError(error?.status
          ? 'Server menolak penyimpanan (' + error.status + '). Isian masih ada. Periksa pengaturan lalu coba lagi.'
          : 'Penyimpanan belum bisa dikonfirmasi. Isian masih ada; periksa koneksi dan muat ulang pengaturan jika perlu.');
      }
    } finally {
      savePending.current = false;
      if (mounted.current) setSavingSettings(false);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {
        setSettingsInfo(errorNotice('Browser tidak dapat membuka mode layar penuh.'));
      });
    } else {
      document.exitFullscreen().catch(() => setSettingsInfo(errorNotice('Mode layar penuh belum bisa ditutup.')));
    }
  };

  if (loadError) return <div style={{ padding: '2rem' }}>
    <AdminNotice notice={errorNotice(loadError)} onAction={() => setReloadSettings(value => value + 1)} />
  </div>;
  if (!settings) return <div role="status" style={{ padding: '2rem' }}>Memuat pengaturan...</div>;

  const scopeName = loadedScope.current?.projectName || projectId || '';
  const scopeLabel = projectId ? (/^proyek\b/i.test(scopeName) ? scopeName : `Proyek ${scopeName}`) : 'Setelan umum booth';
  return (
    <div className="admin-ui-kiosk">
      <AdminPageHeader title="Setelan booth" description={scopeLabel}>
        {onBack && <Button type="button" variant="ghost" className="min-h-11" onClick={onBack}>{backLabel}</Button>}
        <a href="/" target="_blank" rel="noopener noreferrer" className={buttonVariants({variant:'outline',className:'min-h-11'})}>Buka booth</a>
      </AdminPageHeader>
      <form onSubmit={handleSave} className="w-full min-w-0" onInvalidCapture={event => {
        const advanced = event.target.closest('details');
        if (advanced) advanced.open = true;
      }}>
        <fieldset disabled={savingSettings} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <section aria-labelledby="kiosk-timers-title" className="admin-settings-section">
          <div className="admin-settings-section-label"><h3 id="kiosk-timers-title">Timer sesi</h3></div>
          <div className="admin-settings-timers">
          <div style={{ flex: '1 1 200px' }}>
            <label htmlFor="kiosk-idleTimeout" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)' }}>Idle Timeout (Detik)</label>
            <AdminInput
              type="number"
              id="kiosk-idleTimeout" name="idleTimeout"
              value={settings.idleTimeout ?? 60}
              onChange={handleChange}
              min="10" max="300"
              style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '1rem' }}
            />
            <p style={{ fontSize: '0.8rem', color: 'var(--admin-control-muted,#868e96)', marginTop: '0.3rem' }}>Kembali ke layar awal saat diam.</p>
          </div>
          <div style={{ flex: '1 1 200px' }}>
            <label htmlFor="kiosk-cameraTimer" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)' }}>Countdown Kamera (Detik)</label>
            <AdminInput
              type="number"
              id="kiosk-cameraTimer" name="cameraTimer"
              value={settings.cameraTimer ?? 3}
              onChange={handleChange}
              min="1" max="15"
              style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '1rem' }}
            />
            <p style={{ fontSize: '0.8rem', color: 'var(--admin-control-muted,#868e96)', marginTop: '0.3rem' }}>Sebelum mengambil foto.</p>
          </div>
          <div style={{ flex: '1 1 200px' }}>
            <label htmlFor="kiosk-sessionTimer" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)' }}>Durasi Sesi (Menit)</label>
            <AdminInput
              type="number"
              id="kiosk-sessionTimer" name="sessionTimer"
              value={settings.sessionTimer ?? 5}
              onChange={handleChange}
              min="1" max="60"
              step="0.5"
              style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '1rem' }}
            />
            <p style={{ fontSize: '0.8rem', color: 'var(--admin-control-muted,#868e96)', marginTop: '0.3rem' }}>Batas waktu pelanggan.</p>
          </div>
        </div>
        </section>

        <section className="admin-settings-section" aria-labelledby="kiosk-identity-title">
          <div className="admin-settings-section-label">
            <h3 id="kiosk-identity-title">Identitas booth</h3>
          </div>
          <div className="admin-settings-fields">
          {projectId && (
            <div className="mb-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="kiosk-project-name" style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.9rem' }}>Nama Proyek / Event</label>
                <AdminInput
                  type="text"
                  id="kiosk-project-name" value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '0.95rem' }}
                />
              </div>
              <div>
                <label htmlFor="kiosk-project-cover" style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.9rem' }}>Cover Image</label>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  {projectCover && (
                    <img src={projectCover.startsWith('/') ? `${getBackendApiUrl()}${projectCover}` : projectCover} alt="Cover Preview" style={{ width: '48px', height: '48px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--admin-control-stroke,#ced4da)' }} />
                  )}
                  <div style={{ flex: 1, position: 'relative' }}>
                    <AdminInput
                      id="kiosk-project-cover" type="file"
                      accept="image/*"
                      onChange={handleUploadCover}
                      disabled={isUploadingCover}
                      style={{
                        position: 'absolute',
                        width: '100%',
                        height: '100%',
                        opacity: 0,
                        cursor: isUploadingCover ? 'wait' : 'pointer',
                        zIndex: 10,
                      }}
                    />
                    <div style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px dashed var(--admin-control-stroke,#ced4da)', fontSize: '0.95rem', background: 'var(--admin-control-secondary,#f8fafc)', color: 'var(--admin-control-muted,#64748b)', textAlign: 'center' }}>
                      {isUploadingCover ? 'Mengunggah...' : (projectCover ? 'Ganti Cover Image' : 'Pilih/Upload Image')}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="kiosk-boothId" style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.9rem' }}>Booth ID</label>
              <AdminInput
                type="text"
                id="kiosk-boothId" name="boothId"
                value={settings.boothId || ''}
                readOnly
                style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '0.95rem', background: 'var(--admin-control-secondary,#f8fafc)', color: 'var(--admin-control-muted,#64748b)' }}
              />
              <p style={{ fontSize: '0.78rem', color: 'var(--admin-control-muted,#868e96)', marginTop: '0.35rem' }}>ID unik browser/mesin ini untuk membedakan booth.</p>
            </div>

            <div>
              <label htmlFor="kiosk-kioskName" style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.9rem' }}>Nama Kiosk / Cabang</label>
              <AdminInput
                type="text"
                id="kiosk-kioskName" name="kioskName"
                value={settings.kioskName || ''}
                onChange={handleChange}
                placeholder="Urbanmenphoto Booth"
                style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '1rem' }}
              />
            </div>

            <div>
              <label htmlFor="kiosk-eventName" style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.9rem' }}>Nama Event</label>
              <AdminInput
                type="text"
                id="kiosk-eventName" name="eventName"
                value={settings.eventName || ''}
                onChange={handleChange}
                placeholder="Contoh: Wedding Andi & Sinta"
                style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '1rem' }}
              />
            </div>

            <div>
              <label htmlFor="kiosk-boothLocation" style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.9rem' }}>Lokasi Booth</label>
              <AdminInput
                type="text"
                id="kiosk-boothLocation" name="boothLocation"
                value={settings.boothLocation || ''}
                onChange={handleChange}
                placeholder="Contoh: Lobby Utama / Ballroom A"
                style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '1rem' }}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="kiosk-operatorName" style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.9rem' }}>Operator</label>
              <AdminInput
                type="text"
                id="kiosk-operatorName" name="operatorName"
                value={settings.operatorName || ''}
                onChange={handleChange}
                placeholder="Nama operator yang jaga booth"
                style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '1rem' }}
              />
            </div>
          </div>
          </div>
        </section>

        <section aria-labelledby="kiosk-camera-title" className="admin-settings-section">
          <div className="admin-settings-section-label">
            <h3 id="kiosk-camera-title">Kamera booth</h3>
            <p>Refresh hanya membaca daftar. Test DSLR mengambil satu foto.</p>
          </div>
          <div className="admin-settings-fields">
          <div className="admin-settings-camera-grid">
            {(settings.cameraProfiles || []).map((profile, index) => (
              <div key={profile.id} className="admin-ui-camera-profile">
                <label style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.9rem' }}>Posisi Kamera {index + 1}</label>
                <AdminInput
                  aria-label={`Posisi Kamera ${index + 1}`}
                  value={profile.name || ''}
                  onChange={(event) => updateCameraProfile(profile.id, { name: event.target.value })}
                  placeholder={`Posisi Kamera ${index + 1}`}
                  style={{ width: '100%', boxSizing: 'border-box', marginBottom: '0.6rem', padding: '0.7rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)' }}
                />
                <div style={{ marginBottom: '0.4rem', color: 'var(--admin-surface-fg,#495057)', fontWeight: 700, fontSize: '0.82rem' }}>Mode Kamera</div>
                <AdminNativeSelect aria-label={`Mode Kamera ${index + 1}`} value={profile.captureMode || 'dslr'} onChange={(event) => updateCameraProfile(profile.id, { captureMode: event.target.value, deviceId: '', deviceLabel: '', tetherPort: '', useBrowserDefault: false })} style={{ width: '100%', marginBottom: '0.6rem', padding: '0.7rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', background: 'var(--admin-input-bg,white)' }}>
                  <option value="dslr">Canon DSLR USB</option>
                  <option value="webcam">Webcam (Browser / HP)</option>
                </AdminNativeSelect>

                {(profile.captureMode || 'dslr') === 'dslr' ? (
                  <>
                    <div style={{ marginBottom: '0.4rem', color: 'var(--admin-surface-fg,#495057)', fontWeight: 700, fontSize: '0.82rem' }}>Canon DSLR via USB (gPhoto Mac atau EDSDK Windows)</div>
                    <AdminNativeSelect aria-label={`Sumber Canon DSLR ${index + 1}`} value={profile.tetherPort || ''} onChange={(event) => updateCameraProfile(profile.id, { tetherPort: event.target.value })} style={{ width: '100%', marginTop: '0.6rem', padding: '0.7rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', background: 'var(--admin-input-bg,white)' }}>
                      <option value="">Pilih Canon DSLR</option>
                      {profile.tetherPort && !dslrCameras.some(device => device.port === profile.tetherPort) && (
                        <option value={profile.tetherPort} disabled>{profile.deviceLabel || 'Canon tersimpan'} (pilihan tersimpan)</option>
                      )}
                      {dslrCameras.map(camera => <option key={camera.port} value={camera.port}>{camera.model} — {camera.stable === false ? `${camera.port} (ID sementara)` : camera.port}</option>)}
                    </AdminNativeSelect>
                  </>
                ) : (
                  <>
                    <div style={{ marginBottom: '0.4rem', color: 'var(--admin-surface-fg,#495057)', fontWeight: 700, fontSize: '0.82rem' }}>Pilih Webcam Device (Aktifkan Izin Kamera di Browser)</div>
                    <AdminNativeSelect aria-label={`Sumber Webcam ${index + 1}`} value={profile.useBrowserDefault ? 'browser-default' : profile.deviceId || ''}
                      onChange={event => {
                        const useBrowserDefault = event.target.value === 'browser-default';
                        const deviceId = useBrowserDefault ? '' : event.target.value;
                        updateCameraProfile(profile.id, { deviceId, useBrowserDefault, deviceLabel: webcams.find(camera => camera.deviceId === deviceId)?.label || '' });
                      }} style={{ width: '100%', marginTop: '0.6rem', padding: '0.7rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', background: 'var(--admin-input-bg,white)' }}>
                      <option value="" disabled>Pilih Webcam</option>
                      <option value="browser-default">Default Kamera ({profile.facingMode === 'environment' ? 'Belakang' : 'Depan'})</option>
                      {profile.deviceId && !webcams.some(camera => camera.deviceId === profile.deviceId) && <option value={profile.deviceId} disabled>{profile.deviceLabel || 'Webcam tersimpan'} (ID tersimpan)</option>}
                      {webcams.map((cam, index) => <option key={cam.deviceId} value={cam.deviceId}>{cam.label || `Kamera ${index + 1}`}</option>)}
                    </AdminNativeSelect>
                  </>
                )}
                <Button type="button" variant="outline" onClick={() => loadCameraDevices(profile)}
                  disabled={Boolean(refreshingCameraId)} className="mt-2 min-h-11">
                  {refreshingCameraId === profile.id ? `Mengecek Kamera ${index + 1}...` : `Refresh Kamera ${index + 1}`}
                </Button>
                {deviceListMessage?.id === profile.id && deviceListMessage.mode === (profile.captureMode || 'dslr') && (
                  <AdminNotice notice={adminNotice(deviceListMessage.failed ? 'error' : 'info', deviceListMessage.text)} />
                )}
                {(() => {
                  const status = getCameraProfileStatus(profile);
                  return <div style={{ marginTop: '0.6rem', padding: '0.45rem 0.6rem', borderRadius: '7px', color: status.color, background: status.background, fontSize: '0.78rem', fontWeight: 800 }}>{status.text}</div>;
                })()}
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.7rem', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.85rem', fontWeight: 'bold' }}>
                  <AdminInput type="checkbox" checked={Boolean(profile.enabled)} onChange={(event) => updateCameraProfile(profile.id, { enabled: event.target.checked })} style={{ width: 17, height: 17, accentColor: 'var(--admin-control-primary,#40a3eb)' }} />
                  Aktifkan pilihan posisi ini
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.45rem', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.85rem', fontWeight: 'bold' }}>
                  <AdminInput type="checkbox" checked={Boolean(profile.mirror)} onChange={(event) => updateCameraProfile(profile.id, { mirror: event.target.checked })} style={{ width: 17, height: 17, accentColor: 'var(--admin-control-primary,#40a3eb)' }} />
                  Mirror preview & hasil
                </label>

                {profile.enabled && (
                  <div className="admin-settings-camera-test">
                    <Button type="button" variant="outline" onClick={() => handleTestCamera(profile.id)}
                      disabled={isTestingCamera || macPreviewActive} className="min-h-11">
                      {isTestingCamera && previewCameraId === profile.id ? 'Menyalakan...' : `Test Kamera ${index + 1}`}
                    </Button>

                    <p className="mt-2 text-xs text-admin-muted-foreground">{(profile.captureMode || 'dslr') === 'dslr'
                      ? 'Test Kamera akan mengambil satu foto. Untuk cek daftar saja, gunakan Refresh.'
                      : 'Test Kamera membuka pratinjau webcam.'}</p>
                    {profile.captureMode === 'dslr' && profile.tetherPort === MAC_DSLR_SELECTOR && (
                      <Button type="button" disabled={isTestingCamera || (macPreviewActive && previewCameraId !== profile.id)
                          || (!macPreviewActive && !dslrCameras.some(camera => camera.port === profile.tetherPort))}
                        onClick={() => toggleMacPreview(profile)}
                        style={{ marginTop: '.55rem', padding: '.55rem .85rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#8795a1)', background: 'var(--admin-surface-bg,white)', color: 'var(--admin-surface-fg,#1f2937)' }}>
                        {macPreviewActive && previewCameraId === profile.id ? 'Stop live preview' : 'Mulai live preview'}
                      </Button>
                    )}
                    {previewCameraId === profile.id && (
                      <div style={{ marginTop: '1rem' }}>
                        <div style={{ background: '#111827', borderRadius: '8px', minHeight: '180px', overflow: 'hidden', display: 'grid', placeItems: 'center', border: '1px solid #1f2937', marginBottom: '0.75rem' }}>
                          {previewImage ? (
                            <img src={previewImage} alt="Hasil foto" style={{ width: '100%', height: '100%', minHeight: '180px', objectFit: 'contain', display: 'block' }} />
                          ) : macPreviewSrc ? (
                            <img src={macPreviewSrc} alt="Live preview Canon USB" style={{ width: '100%', objectFit: 'contain', transform: profile.mirror ? 'scaleX(-1)' : undefined }} />
                          ) : profile.captureMode === 'dslr' ? (
                            <p style={{ color: '#e5e7eb', padding: '.75rem' }}>{macPreviewActive ? 'Menunggu frame Canon…' : 'Tidak ada preview aktif.'}</p>
                          ) : (
                            <video
                              ref={previewVideoRef}
                              muted
                              playsInline
                              className={profile.mirror ? 'is-mirrored' : ''}
                              style={{ width: '100%', height: '100%', minHeight: '180px', objectFit: 'cover', display: 'block' }}
                            />
                          )}
                        </div>
                        <Button
                          type="button"
                          onClick={handleStopPreview}
                          style={{ width: '100%', padding: '0.85rem 1rem', background: 'var(--admin-surface-bg,white)', color: 'var(--admin-surface-fg,#111827)', border: '1px solid var(--admin-control-stroke,#d1d5db)', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}
                        >
                          Stop Preview
                        </Button>
                        <AdminNotice notice={macPreviewError ? errorNotice('Preview DSLR belum tersedia. Periksa sambungan lalu coba lagi.') : cameraMessage} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          <p className="admin-settings-help">Pakai perangkat berbeda untuk tiap posisi. Jangan simpan perangkat dengan ID sementara.</p>
          </div>
        </section>

        <details className="admin-settings-network">
          <summary id="kiosk-network-title" className="min-h-11 cursor-pointer py-3 text-sm font-semibold focus-visible:outline-2">Jaringan lanjutan</summary>
          <div className="admin-settings-network-body">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <p style={{ margin: '0.25rem 0 0', color: 'var(--admin-control-muted,#6b7280)', fontSize: '0.85rem' }}>Alamat lanjutan untuk kiosk dan integrasi lama. Bagian ini tidak mengubah alamat QR Wi-Fi yang dilaporkan server.</p>
            </div>
            <Button type="button" variant="outline" onClick={handleUseCurrentFrontendUrl} className="min-h-11 whitespace-normal">
              Isi alamat dari halaman ini
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="kiosk-publicFrontendUrl" style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.9rem' }}>Alamat frontend lama (opsional)</label>
              <AdminInput
                type="url"
                id="kiosk-publicFrontendUrl" name="publicFrontendUrl"
                value={settings.publicFrontendUrl || ''}
                onChange={handleChange}
                placeholder="https://contoh.example (opsional)"
                style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '1rem' }}
              />
            </div>

            <div>
              <label htmlFor="kiosk-publicGalleryBaseUrl" style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.9rem' }}>Alamat galeri lama (opsional)</label>
              <AdminInput
                type="url"
                id="kiosk-publicGalleryBaseUrl" name="publicGalleryBaseUrl"
                value={settings.publicGalleryBaseUrl || ''}
                onChange={handleChange}
                placeholder="https://contoh.example (opsional)"
                style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '1rem' }}
              />
              <p style={{ fontSize: '0.78rem', color: 'var(--admin-control-muted,#868e96)', marginTop: '0.35rem' }}>QR sesi baru memakai alamat galeri Wi-Fi dari server. Cek statusnya di Operasional → Perangkat.</p>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="kiosk-backendApiUrl" style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.9rem' }}>Alamat API backend</label>
              <div className="admin-settings-url-action">
                <AdminInput
                  type="url"
                  id="kiosk-backendApiUrl" name="backendApiUrl"
                  value={settings.backendApiUrl || ''}
                  onChange={handleChange}
                  placeholder={BACKEND_API_URL}
                  style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--admin-control-stroke,#ced4da)', fontSize: '1rem' }}
                />
                <Button
                  type="button"
                  onClick={handleUseDefaultBackendUrl}
                  style={{ padding: '0.65rem 1rem', background: 'var(--admin-surface-bg,white)', color: 'var(--admin-surface-fg,#111827)', border: '1px solid var(--admin-control-stroke,#d1d5db)', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', whiteSpace: 'nowrap' }}
                >
                  Default
                </Button>
              </div>
            </div>

          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Button
              type="button"
              onClick={() => handleCopyText(window.location.origin)}
              style={{ padding: '0.75rem', background: 'var(--admin-surface-bg,white)', color: 'var(--admin-surface-fg,#374151)', border: '1px solid var(--admin-control-border,#e5e7eb)', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', textAlign: 'left', overflowWrap: 'anywhere' }}
            >
              Browser sekarang: {window.location.origin}
            </Button>
            <Button
              type="button"
              onClick={() => handleCopyText(getBackendApiUrl())}
              style={{ padding: '0.75rem', background: 'var(--admin-surface-bg,white)', color: 'var(--admin-surface-fg,#374151)', border: '1px solid var(--admin-control-border,#e5e7eb)', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', textAlign: 'left', overflowWrap: 'anywhere' }}
            >
              Backend aktif: {getBackendApiUrl()}
            </Button>
          </div>

          </div>
        </details>

        <div className="admin-settings-save">
          <Button type="submit" disabled={isUploadingCover} className="min-h-11 px-5" aria-describedby="kiosk-save-scope">
            {savingSettings ? 'Menyimpan…' : 'Simpan Pengaturan'}
          </Button>
          <p id="kiosk-save-scope" className="admin-settings-save-scope">
            {projectId ? 'Proyek ini saja; tidak mengaktifkannya.' : 'Setelan global saja.'}
          </p>
        </div>
        </fieldset>
        <AdminNotice notice={saveError ? errorNotice(saveError) : savedMessage ? successNotice(savedMessage) : settingsInfo} />
      </form>
    </div>
  );
}

function RecoveryTab() {
  const getRecoveryKey = (session = {}) => session?.backendSessionId || session?.localGalleryId || session?.id || '';
  const [history, setHistory] = useState([]);
  const [recovery, setRecovery] = useState(null);
  const [notice, setNotice] = useState(null);
  const [readError, setReadError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const retrying = useRef(false);
  const [isPrintActive, setIsPrintActive] = useState(false);

  useEffect(() => {
    const handleAfterPrint = () => setIsPrintActive(false);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  const refresh = () => {
    try {
      const nextHistory = getAdminRecoveryHistory();
      const currentKey = getRecoveryKey(recovery);
      setHistory(nextHistory);
      setRecovery(nextHistory.find(item => getRecoveryKey(item) === currentKey) || nextHistory[0] || null);
      setReadError(false);
    } catch {
      setReadError(true);
    } finally {
      setLoaded(true);
    }
  };
  useEffect(refresh, []);

  const selectRecovery = (session) => {
    setRecovery(session);
    setNotice(null);
  };

  const handleRetrySave = async () => {
    if (retrying.current || !recovery?.backendSessionId || !recovery?.customerToken || !recovery?.finalizePayload) return;
    retrying.current = true;
    setSaving(true);
    setNotice(null);
    try {
      const finalized = await backendRequest(`/api/sessions/${recovery.backendSessionId}/finalize`, null, {
        method: 'POST',
        sessionToken: recovery.customerToken,
        body: JSON.stringify(recovery.finalizePayload),
      });
      if (finalized?.id !== recovery.backendSessionId || finalized.status !== 'finalized') throw new Error('Unconfirmed recovery.');
      const downloadUrl = `${getPublicGalleryBaseUrl()}/gallery/${recovery.backendSessionId}`;
      const next = {
        ...recovery,
        status: 'saved',
        error: '',
        downloadUrl,
        backendDownloadUrl: finalized?.downloadUrl || recovery.backendDownloadUrl || '',
        finalizedAt: new Date().toISOString(),
      };
      const cached = saveRecoverySession(next);
      setRecovery(next);
      if (cached) refresh();
      setNotice(cached ? successNotice('Sesi berhasil disimpan ulang di server.')
        : errorNotice('Server telah menyimpan sesi, tetapi salinan pemulihan lokal belum diperbarui.'));
    } catch (err) {
      const message = err.status === 409 ? 'Sesi sudah memiliki galeri. Periksa galeri sebelum mencoba lagi.'
        : adminErrorText(err, 'Simpanan ulang belum terkonfirmasi. Draft tetap ada.');
      setNotice(errorNotice(message));
    } finally {
      retrying.current = false;
      setSaving(false);
    }
  };

  const handlePrintAgain = () => {
    if (!recovery?.printImage) {
      setNotice(infoNotice('Tidak ada file cetak yang tersimpan untuk sesi ini.'));
      return;
    }
    setIsPrintActive(true);
    window.setTimeout(() => {
      try {
        window.print();
      } catch (err) {
        setNotice(errorNotice('Dialog cetak tidak dapat dibuka.'));
        reportMonitoringError({
          category: 'print',
          sessionId: recovery?.backendSessionId || recovery?.id || '',
          message: err.message || 'Gagal print ulang dari recovery.',
          source: 'admin',
          metadata: {
            trigger: 'recovery_print_again',
          },
        });
      }
    }, 100);
  };

  const handleRemoveSelected = () => {
    const sessionKey = getRecoveryKey(recovery);
    if (!sessionKey) return;
    try {
      if (!removeRecoverySession(sessionKey)) throw new Error('Unconfirmed local delete.');
      const nextHistory = getAdminRecoveryHistory();
      if (nextHistory.some(item => getRecoveryKey(item) === sessionKey)) throw new Error('Unconfirmed local delete.');
      setHistory(nextHistory);
      setRecovery(nextHistory[0] || null);
      setNotice(successNotice('Draft terpilih dihapus dari browser ini.'));
    } catch {
      setNotice(errorNotice('Draft lokal belum terkonfirmasi terhapus. Muat ulang daftar untuk memeriksa.'));
    }
  };

  const handleClearAll = () => {
    try {
      if (!clearRecoveryHistory() || getAdminRecoveryHistory().length) throw new Error('Unconfirmed local clear.');
      setHistory([]);
      setRecovery(null);
      setNotice(successNotice('Semua draft lokal di browser ini dibersihkan.'));
    } catch {
      setNotice(errorNotice('Draft lokal belum bisa dibersihkan. Muat ulang daftar untuk memeriksa.'));
    }
  };

  const status = recovery?.status || 'idle';
  const hasBackendRetry = Boolean(recovery?.backendSessionId && recovery?.customerToken && recovery?.finalizePayload);
  const selectedKey = getRecoveryKey(recovery);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {isPrintActive && recovery?.printImage && (
        <div className="print-area">
          {recovery.printMeta && (
            <style>{`
              @page {
                size: ${recovery.printMeta.inchWidth}in ${recovery.printMeta.inchHeight}in;
                margin: 0;
              }
            `}</style>
          )}
          <img
            src={recovery.printImage}
            alt="Recovery print"
            className="print-output-image"
            style={{
              width: recovery.printMeta ? `${recovery.printMeta.inchWidth}in` : '4in',
              height: recovery.printMeta ? `${recovery.printMeta.inchHeight}in` : '6in',
            }}
          />
        </div>
      )}

      <section className="admin-ui-panel">
        <AdminPageHeader title="Pemulihan lokal" description="Draft dari browser ini. Bukan pemulihan QR galeri Wi-Fi.">
          <Button type="button" variant="outline" onClick={refresh} disabled={saving}>Refresh</Button>
          <Button type="button" variant="ghost" className="admin-ui-danger" onClick={handleClearAll} disabled={!history.length || saving || readError}>Hapus semua draft</Button>
        </AdminPageHeader>
        <AdminNotice notice={readError ? errorNotice('Draft lokal tidak dapat dibaca. Riwayat terakhir tetap dipertahankan.') : null} onAction={refresh} busy={saving} />
        <AdminNotice notice={notice} />
        {saving && <p role="status">Menyimpan ulang ke server…</p>}

        {!loaded ? <p role="status">Memuat draft lokal…</p> : !history.length && !recovery && readError ? null : !history.length && !recovery ? (
          <div style={{ padding: '2rem', borderRadius: '8px', border: '1px dashed var(--admin-control-stroke,#d1d5db)', color: 'var(--admin-control-muted,#6b7280)', textAlign: 'center' }}>
            Belum ada recovery history yang bisa dipakai di browser booth ini.
          </div>
        ) : (
          <div className="admin-ui-recovery-grid">
            <div style={{ borderRadius: '8px', border: '1px solid var(--admin-control-border,#e5e7eb)', background: 'var(--admin-control-secondary,#f8fafc)', overflow: 'hidden' }}>
              <div style={{ padding: '0.9rem 1rem', borderBottom: '1px solid var(--admin-control-border,#e5e7eb)', background: 'var(--admin-surface-bg,white)' }}>
                <div style={{ fontWeight: 900, color: 'var(--admin-surface-fg,#111827)' }}>Sesi Terakhir</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--admin-control-muted,#64748b)', marginTop: '0.2rem' }}>{history.length} sesi tersimpan di browser booth ini</div>
              </div>
              <div style={{ display: 'grid', gap: '0.65rem', padding: '0.75rem', maxHeight: '620px', overflowY: 'auto' }}>
                {history.map((session, index) => {
                  const sessionKey = getRecoveryKey(session);
                  const isSelected = sessionKey === selectedKey;
                  return (
                    <Button
                      key={sessionKey || index}
                      type="button"
                      aria-pressed={isSelected} onClick={() => selectRecovery(session)} disabled={saving}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '74px minmax(0, 1fr)',
                        gap: '0.75rem',
                        width: '100%',
                        padding: '0.65rem',
                        borderRadius: '8px',
                        border: isSelected ? '2px solid var(--admin-control-ring,#40a3eb)' : '1px solid var(--admin-control-border,#e5e7eb)',
                        background: isSelected ? 'var(--admin-control-accent,#fff7ed)' : 'white',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ width: 74, height: 74, borderRadius: '8px', overflow: 'hidden', background: 'var(--admin-control-secondary,#e5e7eb)', display: 'grid', placeItems: 'center' }}>
                        {session.printImage || session.finalImage ? (
                          <img src={session.printImage || session.finalImage} alt="Recovery thumbnail" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <span style={{ color: 'var(--admin-control-muted,#94a3b8)', fontWeight: 900, fontSize: '0.75rem' }}>NO IMG</span>
                        )}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'center', marginBottom: '0.35rem' }}>
                          <span style={{ fontWeight: 900, color: 'var(--admin-surface-fg,#111827)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {session.backendSessionId ? `#${session.backendSessionId.slice(0, 8)}` : session.localGalleryId || 'Local session'}
                          </span>
                          <StatusBadge status={session.status || 'idle'} />
                        </div>
                        <div style={{ color: 'var(--admin-control-muted,#64748b)', fontSize: '0.78rem', fontWeight: 700 }}>
                          {formatDateTime(session.updatedAt || session.createdAt)}
                        </div>
                        <div style={{ color: session.error ? 'var(--admin-control-danger,#dc2626)' : 'var(--admin-control-muted,#94a3b8)', fontSize: '0.75rem', marginTop: '0.25rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {session.error ? 'Penyimpanan sebelumnya gagal.' : (session.downloadUrl ? 'Gallery link tersedia' : 'Menunggu hasil')}
                        </div>
                      </div>
                    </Button>
                  );
                })}
              </div>
            </div>

            <div className="admin-ui-recovery-detail">
              <div style={{ borderRadius: '8px', border: '1px solid var(--admin-control-border,#e5e7eb)', overflow: 'hidden', background: 'var(--admin-control-secondary,#f8fafc)' }}>
                {recovery?.printImage ? (
                  <img src={recovery.printImage} alt="Selected print preview" style={{ width: '100%', display: 'block', maxHeight: '420px', objectFit: 'contain', background: 'white' }} />
                ) : (
                  <div style={{ aspectRatio: '2/3', display: 'grid', placeItems: 'center', color: 'var(--admin-control-muted,#9ca3af)', fontWeight: 900 }}>No Print Preview</div>
                )}
              </div>

              <div>
                <div style={{ display: 'grid', gap: '0.85rem', marginBottom: '1.2rem' }}>
                  {[
                    ['Status', <StatusBadge status={status} />],
                    ['Session ID', recovery?.backendSessionId || recovery?.localGalleryId || '-'],
                    ['Tautan lama', recovery?.downloadUrl ? 'Tersimpan' : 'Tidak tersedia'],
                    ['Created', formatDateTime(recovery?.createdAt)],
                    ['Updated', formatDateTime(recovery?.updatedAt)],
                    ['Error', recovery?.error ? 'Penyimpanan sebelumnya gagal.' : '-'],
                    ['Backend Retry', hasBackendRetry ? 'Available' : 'Not available'],
                  ].map(([label, value]) => (
                    <div key={label} style={{ display: 'grid', gridTemplateColumns: '130px minmax(0, 1fr)', gap: '1rem', paddingBottom: '0.7rem', borderBottom: '1px solid var(--admin-control-border,#f1f5f9)' }}>
                      <div style={{ color: 'var(--admin-control-muted,#64748b)', fontWeight: 900 }}>{label}</div>
                      <div style={{ color: 'var(--admin-surface-fg,#111827)', fontWeight: 700, overflowWrap: 'anywhere' }}>{value}</div>
                    </div>
                  ))}
                </div>

                <div className="admin-ui-actions">
                  <Button type="button" onClick={handleRetrySave} disabled={!hasBackendRetry || saving}>
                    {saving ? 'Menyimpan…' : 'Coba simpan ulang'}
                  </Button>
                  <Button type="button" variant="outline" onClick={handlePrintAgain} disabled={!recovery?.printImage}>Cetak ulang</Button>
                  {recovery?.downloadUrl && <Button type="button" variant="outline"
                    onClick={() => window.open(recovery.downloadUrl, '_blank', 'noopener,noreferrer')}>Buka galeri lama</Button>}
                  <Button type="button" variant="ghost" className="admin-ui-danger"
                    onClick={handleRemoveSelected} disabled={!recovery || saving || readError}>Hapus draft ini</Button>
                </div>

                {history.length >= 8 && (
                  <div style={{ marginTop: '1rem', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid var(--admin-warning-line,#bae0f9)', background: 'var(--admin-warning-bg,#fff7ed)', color: 'var(--admin-warning-text,#9a3412)', fontWeight: 800, fontSize: '0.85rem' }}>
                    Browser menyimpan maksimal 10 recovery session. Kalau file foto terlalu besar, history otomatis disusutkan agar sesi terbaru tetap aman.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

const formatBytes = (bytes = 0) => {
  const value = Number(bytes || 0);
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }
  return `${size.toFixed(size >= 10 ? 1 : 2)} ${units[unitIndex]}`;
};

function StorageManagementTab({ adminToken }) {
  const [stats, setStats] = useState(null);
  const [localCacheCount, setLocalCacheCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState('');
  const runningCleanup = useRef(false);
  const statsRequest = useRef(0);

  const countLocalCache = () => {
    try {
      const count = Object.keys(window.localStorage).filter(key => key.startsWith('potobox_gallery_')).length;
      setLocalCacheCount(count);
    } catch {
      setLocalCacheCount(null);
    }
  };

  const loadStats = async () => {
    const read = ++statsRequest.current;
    setLoading(true);
    setError('');
    try {
      const data = await backendRequest('/api/admin/storage', adminToken);
      if (['storageBytes','storageFiles','totalSessions','expiredSessions','finalizedSessions','paidSessions'].some(key => !Number.isSafeInteger(data?.[key]) || data[key] < 0)) throw new Error('Invalid storage.');
      if (read === statsRequest.current) setStats(data);
    } catch (err) {
      if (read === statsRequest.current) setError(adminErrorText(err, 'Ringkasan penyimpanan belum dapat dimuat.'));
    } finally {
      if (read === statsRequest.current) { countLocalCache(); setLoading(false); }
    }
  };

  useEffect(() => {
    void loadStats();
    return () => { statsRequest.current += 1; };
  }, [adminToken]);

  const handleCleanupExpired = async () => {
    if (runningCleanup.current) return;
    runningCleanup.current = true;
    setCleanupLoading(true);
    setNotice(null);
    try {
      const result = await backendRequest('/api/admin/cleanup', adminToken, { method: 'POST' });
      if (['deletedSessions','deletedFiles'].some(key => !Number.isSafeInteger(result?.[key]) || result[key] < 0)) throw new Error('Unconfirmed cleanup.');
      setNotice(result.deletedSessions || result.deletedFiles
        ? successNotice(`Server menghapus ${result.deletedSessions} sesi dan ${result.deletedFiles} file.`)
        : infoNotice('Tidak ada sesi kedaluwarsa atau file untuk dibersihkan.'));
      await loadStats();
    } catch (err) {
      setNotice(errorNotice(adminErrorText(err, 'Pembersihan belum terkonfirmasi. Muat ulang ringkasan untuk memeriksa.')));
    } finally {
      runningCleanup.current = false;
      setCleanupLoading(false);
    }
  };

  const handleClearLocalCache = () => {
    try {
      Object.keys(window.localStorage)
        .filter(key => key.startsWith('potobox_gallery_'))
        .forEach(key => window.localStorage.removeItem(key));
      countLocalCache();
      if (Object.keys(window.localStorage).some(key => key.startsWith('potobox_gallery_'))) throw new Error('Local cleanup unconfirmed.');
      setNotice(successNotice('Cache galeri lokal browser dibersihkan.'));
    } catch {
      setNotice(errorNotice('Cache lokal belum bisa dibersihkan.'));
    }
  };

  const numbers = [
    ['Ruang terpakai', stats?.storageBytes == null ? null : formatBytes(stats.storageBytes)],
    ['File tersimpan', stats?.storageFiles],
    ['Semua sesi', stats?.totalSessions],
    ['Kedaluwarsa', stats?.expiredSessions],
    ['Sesi selesai', stats?.finalizedSessions],
    ['Dibayar, belum selesai', stats?.paidSessions],
  ];
  return <section className="admin-ui-panel">
    <AdminPageHeader title="Penyimpanan" description="Ringkasan file dan sesi yang disimpan backend.">
      <Button type="button" variant="outline" onClick={loadStats} disabled={loading}>{loading ? 'Memuat…' : 'Refresh'}</Button>
    </AdminPageHeader>
    <AdminNotice notice={notice} />
    <AdminNotice notice={error ? errorNotice(stats ? error + ' Ringkasan terakhir tetap tampil.' : error) : null} onAction={loadStats} busy={loading} />
    <AdminNotice notice={localCacheCount === null ? errorNotice('Cache galeri lokal browser belum dapat diperiksa.') : null} />
    <dl className="admin-ui-record-grid" aria-busy={loading}>
      {numbers.map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
    </dl>
    <ul className="admin-ui-list">
      <li>
        <div><h3>Sesi kedaluwarsa</h3><p>Menghapus sesi kedaluwarsa dan file terkait dari backend.</p></div>
        <Button type="button" variant="outline" className="admin-ui-danger" onClick={handleCleanupExpired} disabled={cleanupLoading}>
          {cleanupLoading ? 'Membersihkan…' : 'Bersihkan sesi kedaluwarsa'}
        </Button>
      </li>
      <li>
        <div><h3>Cache galeri browser ini</h3><p>{localCacheCount ?? "—"} salinan lokal. Ini bukan file galeri di backend.</p></div>
        <Button type="button" variant="outline" className="admin-ui-danger" onClick={handleClearLocalCache} disabled={!localCacheCount}>
          Bersihkan cache lokal
        </Button>
      </li>
    </ul>
  </section>;
}

function StatisticTab({ sessions }) {
  const totalSessions = sessions.length;
  const totalPhotos = sessions.reduce((acc, s) => acc + (s.images ? s.images.length : 0), 0);
  const avgPhotos = totalSessions > 0 ? (totalPhotos / totalSessions).toFixed(1) : 0;

  const today = new Date().toDateString();
  const sessionsToday = sessions.filter(s => new Date(s.createdAt || s.created_at).toDateString() === today).length;

  // Simple calculation for a CSS bar chart (Sessions per day for the last 7 days)
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - i);
    return d.toDateString();
  }).reverse();

  const sessionsPerDay = last7Days.map(dateStr => {
    return {
      date: dateStr.substring(0, 3), // Mon, Tue...
      count: sessions.filter(s => new Date(s.createdAt || s.created_at).toDateString() === dateStr).length
    };
  });

  const maxCount = Math.max(...sessionsPerDay.map(d => d.count), 1);

  return (
    <div>
      <h2 style={{ marginBottom: '1.5rem', color: '#111' }}>Kiosk Statistics</h2>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
        <div style={{ background: 'white', padding: '1.5rem', borderRadius: '8px', border: '1px solid #e9ecef', borderLeft: '4px solid #10B981' }}>
          <div style={{ color: '#6c757d', marginBottom: '0.5rem', fontWeight: 'bold', fontSize: '0.85rem', textTransform: 'uppercase' }}>Sesi Hari Ini</div>
          <div style={{ fontSize: '2.5rem', fontWeight: 'bold', color: '#111' }}>{sessionsToday}</div>
        </div>
        <div style={{ background: 'white', padding: '1.5rem', borderRadius: '8px', border: '1px solid #e9ecef', borderLeft: '4px solid #3b82f6' }}>
          <div style={{ color: '#6c757d', marginBottom: '0.5rem', fontWeight: 'bold', fontSize: '0.85rem', textTransform: 'uppercase' }}>Total Sesi (All Time)</div>
          <div style={{ fontSize: '2.5rem', fontWeight: 'bold', color: '#111' }}>{totalSessions}</div>
        </div>
        <div style={{ background: 'white', padding: '1.5rem', borderRadius: '8px', border: '1px solid #e9ecef', borderLeft: '4px solid #8b5cf6' }}>
          <div style={{ color: '#6c757d', marginBottom: '0.5rem', fontWeight: 'bold', fontSize: '0.85rem', textTransform: 'uppercase' }}>Total Foto Diambil</div>
          <div style={{ fontSize: '2.5rem', fontWeight: 'bold', color: '#111' }}>{totalPhotos}</div>
        </div>
        <div style={{ background: 'white', padding: '1.5rem', borderRadius: '8px', border: '1px solid #e9ecef', borderLeft: '4px solid #f59e0b' }}>
          <div style={{ color: '#6c757d', marginBottom: '0.5rem', fontWeight: 'bold', fontSize: '0.85rem', textTransform: 'uppercase' }}>Rata-rata Foto / Sesi</div>
          <div style={{ fontSize: '2.5rem', fontWeight: 'bold', color: '#111' }}>{avgPhotos}</div>
        </div>
      </div>

      <div style={{ background: 'white', padding: '2rem', borderRadius: '8px', border: '1px solid #e9ecef' }}>
        <h3 style={{ marginTop: 0, marginBottom: '2rem', color: '#111' }}>Aktivitas 7 Hari Terakhir</h3>
        <div style={{ display: 'flex', alignItems: 'flex-end', height: '200px', gap: '2rem', paddingBottom: '1rem', borderBottom: '1px solid #e9ecef' }}>
          {sessionsPerDay.map((day, idx) => {
            const heightPercent = (day.count / maxCount) * 100;
            return (
              <div key={idx} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                <div style={{ fontSize: '0.8rem', color: '#111', fontWeight: 'bold', marginBottom: '0.5rem' }}>{day.count > 0 ? day.count : ''}</div>
                <div style={{
                  width: '100%',
                  maxWidth: '40px',
                  height: `${heightPercent}%`,
                  background: day.count > 0 ? '#00e58c' : '#f1f3f5',
                  borderRadius: '6px 6px 0 0',
                  transition: 'height 0.5s ease-out'
                }}></div>
              </div>
            );
          })}
        </div>
        <div style={{ display: 'flex', gap: '2rem', paddingTop: '1rem' }}>
          {sessionsPerDay.map((day, idx) => (
            <div key={idx} style={{ flex: 1, textAlign: 'center', fontSize: '0.85rem', color: '#6c757d', fontWeight: 'bold' }}>
              {day.date}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function FrameSettingsTab() {
  const [settings, setSettings] = useState(getFrameSettings());
  const [customFrames, setCustomFrames] = useState([]);
  const [savedMessage, setSavedMessage] = useState('');
  const [isUploading, setIsUploading] = useState(false);

  // UI States
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'form'
  const [activeFilter, setActiveFilter] = useState('Semua');
  const [editingFrame, setEditingFrame] = useState(null);

  const loadFrames = async () => {
    const frames = await fetchCustomFrames({ includeInvalid: true, includeDisabled: true });
    setCustomFrames(frames);
  };

  useEffect(() => {
    loadFrames();
  }, []);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setSettings(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  const handleSaveText = (e) => {
    e.preventDefault();
    if (saveFrameSettings(settings)) {
      setSavedMessage('Desain Bingkai berhasil disimpan!');
      setTimeout(() => setSavedMessage(''), 3000);
    }
  };
  const [jsonText, setJsonText] = useState('');

  useEffect(() => {
    if (viewMode === 'form' && editingFrame?.slots) {
      setJsonText(JSON.stringify(editingFrame.slots, null, 2));
    } else {
      setJsonText('[\n  {\n    "id": "photo1",\n    "x": 0,\n    "y": 0,\n    "width": 300,\n    "height": 400,\n    "borderRadius": 0,\n    "rotate": 0\n  }\n]');
    }
  }, [viewMode, editingFrame]);

  const handleSaveJson = async () => {
    if (!editingFrame || !editingFrame.url) return;
    try {
      // Validate JSON
      const parsed = JSON.parse(jsonText);
      const validation = validateFrameConfig({
        ...(Array.isArray(parsed) ? { slots: parsed } : parsed),
        url: editingFrame.url,
        frameImage: editingFrame.url,
        width: editingFrame.width,
        height: editingFrame.height,
      });
      if (!validation.isValid) {
        alert(`Config belum aman dipakai:\n- ${validation.errors.join('\n- ')}`);
        return;
      }
      const fileName = editingFrame.url.split('/').pop();
      const baseName = fileName.split('.')[0];
      const jsonPath = `frames/${baseName}.json`;

      setIsUploading(true);
      const jsonBlob = new Blob([jsonText], { type: 'application/json' });

      const { error } = await supabase.storage
        .from('potobox-galleries')
        .upload(jsonPath, jsonBlob, {
          cacheControl: '3600',
          upsert: true,
          contentType: 'application/json'
        });

      if (error) throw error;
      alert("Konfigurasi JSON berhasil disimpan!");
      await loadFrames();
    } catch (e) {
      alert("Format JSON tidak valid atau gagal menyimpan: " + e.message);
    } finally {
      setIsUploading(false);
    }
  };
  const handleUploadFrame = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!supabase) {
      alert("Supabase belum terhubung!");
      return;
    }

    setIsUploading(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `frame_${Date.now()}.${fileExt}`;
      const filePath = `frames/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('potobox-galleries')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: false,
          contentType: file.type || 'image/png'
        });

      if (uploadError) throw uploadError;

      await loadFrames();
    } catch (err) {
      alert("Gagal mengunggah bingkai: " + err.message);
    } finally {
      setIsUploading(false);
      e.target.value = null; // Reset input
    }
  };

  const handleDeleteFrame = async (frame) => {
    if (window.confirm(`Hapus bingkai ${frame.name}?`)) {
      try {
        const fileName = frame.url.split('/').pop();
        const baseName = fileName.split('.')[0];
        if (fileName) {
          await supabase.storage.from('potobox-galleries').remove([
            `frames/${fileName}`,
            `frames/${baseName}.json`
          ]);
        }
      } catch (err) {
        console.error("Gagal menghapus dari storage", err);
      }

      await loadFrames();
      setViewMode('list');
    }
  };

  const handleToggleComposerFrameDisabled = async (frame) => {
    if (!frame?.id) return;
    setCustomFrameDisabled(frame.id, !frame.disabled);
    const nextFrame = { ...frame, disabled: !frame.disabled };
    setSelectedFrame(prev => prev?.id === frame.id ? { ...prev, disabled: !frame.disabled } : prev);
    setFrames(prev => prev.map(item => item.id === frame.id ? nextFrame : item));
  };

  const handleToggleFrameDisabled = async (frame) => {
    if (!frame?.id) return;
    setCustomFrameDisabled(frame.id, !frame.disabled);
    await loadFrames();
  };

  // Combine default frames and custom frames for the list
  const allFrames = [
    ...FRAMES,
    ...customFrames.map(cf => ({ ...cf, type: 'custom', tone: '#f8f9fa', accent: cf.disabled ? '#94a3b8' : cf.validation?.isValid ? '#10b981' : '#ef4444' }))
  ];

  const filteredFrames = activeFilter === 'Semua'
    ? allFrames
    : allFrames.filter(f => f.type === activeFilter.toLowerCase());

  if (viewMode === 'form') {
    return (
      <div style={{ background: 'white', padding: '2.5rem', borderRadius: '8px', border: '1px solid #e9ecef', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
        <div style={{ marginBottom: '2rem' }}>
          <Button
            onClick={() => setViewMode('list')}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'transparent', border: 'none', color: '#40a3eb', fontWeight: 'bold', fontSize: '1.2rem', cursor: 'pointer', padding: 0, marginBottom: '0.5rem' }}
          >
            <span style={{ fontSize: '1.5rem' }}>←</span> Bingkai Bawaan (Default)
          </Button>
          <p style={{ margin: 0, color: '#6c757d', fontSize: '0.9rem', marginLeft: '2rem' }}>Detail bingkai photobooth ukuran panjang ke samping</p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', marginBottom: '2rem' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold', color: '#495057', fontSize: '0.85rem' }}>Nama</label>
            <AdminInput
              type="text"
              defaultValue={editingFrame?.name || ''}
              placeholder="Masukkan Nama Bingkai"
              style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid #ced4da', fontSize: '1rem', background: '#f8f9fa' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold', color: '#495057', fontSize: '0.85rem' }}>Kategori</label>
            <AdminNativeSelect
              defaultValue={editingFrame?.type || 'basic'}
              style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid #ced4da', fontSize: '1rem', background: '#f8f9fa' }}
            >
              <option value="basic">Reguler</option>
              <option value="premium">Premium</option>
              <option value="special">Spesial</option>
              <option value="custom">Custom</option>
            </AdminNativeSelect>
          </div>
        </div>

        {/* --- CUSTOM JSON EDITOR --- */}
        {editingFrame?.id?.startsWith('custom_') && (
          <div style={{ marginBottom: '2rem' }}>
            <label style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontWeight: 'bold', color: '#495057', fontSize: '0.85rem' }}>
              <span>Figma Template JSON Config (Advanced)</span>
              <a href="#" style={{ color: '#3b82f6', textDecoration: 'none' }}>Panduan Mapping</a>
            </label>
            <div style={{ background: '#f8f9fa', border: '1px solid #ced4da', borderRadius: '8px', padding: '1rem', position: 'relative' }}>
              <p style={{ margin: '0 0 1rem 0', fontSize: '0.8rem', color: '#6c757d' }}>
                Jika PNG Anda dirancang di Figma dengan posisi foto spesifik, tempelkan susunan JSON <code>slots</code> di bawah ini agar sistem dapat menyinkronkan posisinya secara otomatis!
              </p>
              <AdminTextarea
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                style={{ width: '100%', height: '200px', padding: '1rem', borderRadius: '6px', border: '1px solid #ced4da', fontFamily: 'monospace', fontSize: '0.85rem', background: '#1e1e1e', color: '#d4d4d4', resize: 'vertical' }}
              />
              <Button
                onClick={handleSaveJson}
                disabled={isUploading}
                style={{ marginTop: '1rem', padding: '0.6rem 1.5rem', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.9rem' }}
              >
                {isUploading ? 'Menyimpan...' : 'Simpan JSON Koordinat'}
              </Button>
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', marginBottom: '2rem' }}>
          <div style={{ background: '#fff7ed', border: '2px dashed #bae0f9', borderRadius: '8px', padding: '3rem 2rem', textAlign: 'center', position: 'relative' }}>
            <div style={{ fontSize: '2rem', marginBottom: '1rem' }}>🖼️</div>
            <h4 style={{ margin: 0, color: '#2c8ed6', marginBottom: '0.5rem' }}>Thumbnail frame photobooth</h4>
            <p style={{ margin: 0, color: '#fdba74', fontSize: '0.85rem' }}>ukuran panjang ke samping</p>
            {editingFrame?.id?.startsWith('custom_') && (
              <img src={editingFrame.url} alt="thumbnail" style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'contain', opacity: 0.2 }} />
            )}
          </div>
          <div style={{ background: '#fff7ed', border: '2px dashed #bae0f9', borderRadius: '8px', padding: '3rem 2rem', textAlign: 'center', position: 'relative' }}>
            <div style={{ fontSize: '2rem', marginBottom: '1rem' }}>📥</div>
            <h4 style={{ margin: 0, color: '#2c8ed6', marginBottom: '0.5rem' }}>File mentahan frame</h4>
            <p style={{ margin: 0, color: '#fdba74', fontSize: '0.85rem' }}>ukuran panjang ke samping</p>
            {editingFrame?.id?.startsWith('custom_') && (
              <img src={editingFrame.url} alt="overlay" style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'contain', opacity: 0.9 }} />
            )}
            <AdminInput
              type="file"
              accept="image/png"
              onChange={handleUploadFrame}
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', marginBottom: '2rem' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold', color: '#495057', fontSize: '0.85rem' }}>Tone Dasar</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: '#f8f9fa', border: '1px solid #ced4da', borderRadius: '8px', padding: '0.5rem 0.8rem' }}>
              <AdminInput type="color" defaultValue={editingFrame?.tone || '#ffffff'} style={{ border: 'none', width: '30px', height: '30px', padding: 0, background: 'transparent', cursor: 'pointer' }} />
              <AdminInput type="text" defaultValue={editingFrame?.tone || '#ffffff'} style={{ border: 'none', background: 'transparent', outline: 'none', flex: 1, fontSize: '1rem', textTransform: 'uppercase' }} />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold', color: '#495057', fontSize: '0.85rem' }}>Aksen / Garis</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: '#f8f9fa', border: '1px solid #ced4da', borderRadius: '8px', padding: '0.5rem 0.8rem' }}>
              <AdminInput type="color" defaultValue={editingFrame?.accent || '#111827'} style={{ border: 'none', width: '30px', height: '30px', padding: 0, background: 'transparent', cursor: 'pointer' }} />
              <AdminInput type="text" defaultValue={editingFrame?.accent || '#111827'} style={{ border: 'none', background: 'transparent', outline: 'none', flex: 1, fontSize: '1rem', textTransform: 'uppercase' }} />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid #e9ecef', paddingTop: '1.5rem' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '0.2rem', fontWeight: 'bold', color: '#495057', fontSize: '0.85rem' }}>Status</label>
            <div style={{ color: editingFrame?.disabled ? '#64748b' : editingFrame?.validation?.isValid === false ? '#dc2626' : '#10b981', fontWeight: 'bold', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: editingFrame?.disabled ? '#94a3b8' : editingFrame?.validation?.isValid === false ? '#dc2626' : '#10b981', display: 'inline-block' }}></span>
              {editingFrame?.disabled ? 'Nonaktif' : editingFrame?.validation?.isValid === false ? 'Rusak / Perlu diperbaiki' : 'Aktif'}
            </div>
            {editingFrame?.validation?.errors?.length > 0 && (
              <div style={{ marginTop: '0.55rem', color: '#b91c1c', fontSize: '0.78rem', fontWeight: 800 }}>
                {editingFrame.validation.errors.slice(0, 2).join(' ')}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: '1rem' }}>
            {editingFrame?.id?.startsWith('custom_') && (
              <Button
                type="button"
                onClick={async () => {
                  await handleToggleFrameDisabled(editingFrame);
                  setEditingFrame(prev => prev ? { ...prev, disabled: !prev.disabled } : prev);
                }}
                style={{ padding: '0.8rem 1.4rem', background: editingFrame.disabled ? '#dcfce7' : '#f1f5f9', color: editingFrame.disabled ? '#166534' : '#475569', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '1rem' }}
              >
                {editingFrame.disabled ? 'Aktifkan' : 'Nonaktifkan'}
              </Button>
            )}
            {editingFrame?.id?.startsWith('custom_') && (
              <Button
                onClick={() => handleDeleteFrame(editingFrame)}
                style={{ padding: '0.8rem 2rem', background: '#fee2e2', color: '#ef4444', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '1rem' }}
              >
                Hapus
              </Button>
            )}
            <Button
              onClick={() => setViewMode('list')}
              style={{ padding: '0.8rem 3rem', background: '#40a3eb', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '1rem', boxShadow: '0 4px 12px rgba(249, 115, 22, 0.3)' }}
            >
              Simpan Data
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {/* SECTION: BINGKAI BAWAAN (DEFAULT) & KUSTOM */}
      <div style={{ background: 'white', padding: '2.5rem', borderRadius: '8px', border: '1px solid #e9ecef', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h2 style={{ margin: 0, color: '#111' }}>Bingkai Bawaan (Default)</h2>
            <p style={{ margin: 0, color: '#6c757d', marginTop: '0.2rem', fontSize: '0.9rem' }}>Atur dan kelola frame bawaan sistem (Default) dan kustom.</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', color: '#6c757d', fontWeight: 'bold', fontSize: '0.9rem' }}>
              {['Semua', 'Premium', 'Reguler', 'Spesial', 'Custom'].map(cat => (
                <span
                  key={cat}
                  onClick={() => setActiveFilter(cat)}
                  style={{
                    cursor: 'pointer',
                    padding: '0.4rem 0.8rem',
                    borderRadius: '20px',
                    background: activeFilter === cat ? '#f8f9fa' : 'transparent',
                    color: activeFilter === cat ? '#40a3eb' : '#6c757d'
                  }}
                >
                  {cat}
                </span>
              ))}
              <span style={{ cursor: 'pointer', padding: '0.4rem' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>
              </span>
            </div>
            <Button
              onClick={() => { setEditingFrame(null); setViewMode('form'); }}
              style={{ padding: '0.6rem 1.2rem', background: '#40a3eb', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.4rem', boxShadow: '0 4px 10px rgba(249, 115, 22, 0.3)' }}
            >
              + Custom Frame
            </Button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '1.5rem', overflowX: 'auto', paddingBottom: '1rem', paddingTop: '0.5rem' }}>
          {filteredFrames.map((frame, idx) => (
            <div
              key={frame.id || idx}
              onClick={() => { setEditingFrame(frame); setViewMode('form'); }}
              className={`frame-${frame.id}`}
              style={{
                flex: '0 0 160px',
                aspectRatio: '1/2',
                background: frame.tone || '#fff',
                border: `4px solid ${frame.accent || '#ccc'}`,
                borderRadius: '8px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0.5rem',
                position: 'relative',
                overflow: 'hidden',
                boxShadow: '0 4px 12px rgba(0,0,0,0.05)',
                cursor: 'pointer',
                transition: 'transform 0.2s',
                opacity: frame.disabled ? 0.55 : 1,
              }}
              onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.03)'}
              onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
            >
              {frame.id?.startsWith('custom_') && (
                <div style={{ position: 'absolute', top: 8, left: 8, right: 8, zIndex: 12, display: 'flex', justifyContent: 'space-between', gap: '0.35rem', alignItems: 'center' }}>
                  <span style={{ padding: '0.18rem 0.45rem', borderRadius: '8px', background: frame.disabled ? '#e5e7eb' : frame.validation?.isValid ? '#dcfce7' : '#fee2e2', color: frame.disabled ? '#475569' : frame.validation?.isValid ? '#166534' : '#b91c1c', fontSize: '0.62rem', fontWeight: 900 }}>
                    {frame.disabled ? 'DISABLED' : frame.validation?.isValid ? 'VALID' : 'RUSAK'}
                  </span>
                  {Number(frame.usageCount || 0) > 0 && (
                    <span style={{ padding: '0.18rem 0.4rem', borderRadius: '8px', background: '#111827', color: 'white', fontSize: '0.62rem', fontWeight: 900 }}>
                      {frame.usageCount}x
                    </span>
                  )}
                  <Button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      handleToggleFrameDisabled(frame);
                    }}
                    style={{ border: 'none', borderRadius: '8px', background: 'rgba(17,24,39,0.78)', color: 'white', fontSize: '0.62rem', fontWeight: 900, padding: '0.2rem 0.45rem', cursor: 'pointer' }}
                  >
                    {frame.disabled ? 'ON' : 'OFF'}
                  </Button>
                </div>
              )}
              {frame.id?.startsWith('custom_') ? (
                <div style={{ width: '100%', height: '100%', backgroundImage: `url(${frame.url})`, backgroundSize: 'contain', backgroundPosition: 'center', backgroundRepeat: 'no-repeat', zIndex: 5 }} />
              ) : (
                <>
                  <div style={{ width: '80%', height: '60%', background: 'rgba(0,0,0,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.5rem', fontWeight: 'bold', color: 'rgba(0,0,0,0.3)', zIndex: 5 }}>
                    1
                  </div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 'bold', textAlign: 'center', marginTop: '0.5rem', color: frame.accent, zIndex: 5 }}>
                    {frame.name}
                  </span>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function FramePhotoComposerTab({ adminToken }) {
  const [frames, setFrames] = useState([]);
  const [selectedFrame, setSelectedFrame] = useState(null);
  const [frameMeta, setFrameMeta] = useState({
    templateType: 'strip',
    paperSize: 'strip-2x6',
    orientation: 'portrait',
    photoCount: 3,
    printMode: 'auto',
    printCopies: 2,
  });
  const [isUploading, setIsUploading] = useState(false);
  const [slots, setSlots] = useState([]);
  const [selectedSlotIdx, setSelectedSlotIdx] = useState(null);
  const [isSavingJson, setIsSavingJson] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState(null);
  const [isGeneratingPreview, setIsGeneratingPreview] = useState(false);

  // Canvas drawing state
  const canvasRef = useRef(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawStart, setDrawStart] = useState(null);
  const [frameImgObj, setFrameImgObj] = useState(null);
  const [canvasScale, setCanvasScale] = useState(1);

  // Frame base dimensions follow the uploaded PNG's natural size. This keeps
  // slot coordinates aligned even when custom frames are not exported 1080x1920.
  const frameBaseWidth = Number(frameImgObj?.naturalWidth || selectedFrame?.width || 1080);
  const frameBaseHeight = Number(frameImgObj?.naturalHeight || selectedFrame?.height || 1920);

  useEffect(() => {
    loadFrames();
  }, []);

  const loadFrames = async () => {
    const fetched = await fetchCustomFrames({ includeInvalid: true, includeDisabled: true });
    setFrames(fetched);
  };

  // Load frame image and draw canvas
  useEffect(() => {
    if (!selectedFrame) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      setFrameImgObj(img);
    };
    img.src = selectedFrame.url;
    // Load existing slots
    if (selectedFrame.slots && Array.isArray(selectedFrame.slots)) {
      setSlots(selectedFrame.slots);
    } else {
      setSlots([]);
    }
    setFrameMeta({
      templateType: selectedFrame.templateType || 'strip',
      paperSize: selectedFrame.paperSize || (selectedFrame.templateType === 'print_sheet' ? '4r' : 'strip-2x6'),
      orientation: selectedFrame.orientation || 'portrait',
      photoCount: Number(selectedFrame.photoCount || selectedFrame.layoutCount || selectedFrame.slots?.length || 3),
      printMode: selectedFrame.printMode || (selectedFrame.templateType === 'print_sheet' ? 'same' : 'auto'),
      printCopies: Number(selectedFrame.printCopies || 2),
    });
    setSelectedSlotIdx(null);
    setPreviewDataUrl(null);
  }, [selectedFrame]);

  // Redraw canvas whenever slots or image changes
  useEffect(() => {
    drawCanvas();
  }, [slots, frameImgObj, selectedSlotIdx]);

  const getCanvasCoords = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = frameBaseWidth / rect.width;
    const scaleY = frameBaseHeight / rect.height;
    return {
      x: Math.round((e.clientX - rect.left) * scaleX),
      y: Math.round((e.clientY - rect.top) * scaleY),
    };
  };

  const drawCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = frameBaseWidth;
    canvas.height = frameBaseHeight;

    // Draw background
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(0, 0, frameBaseWidth, frameBaseHeight);

    // Draw checkerboard (to indicate transparency)
    const size = 40;
    for (let x = 0; x < frameBaseWidth; x += size) {
      for (let y = 0; y < frameBaseHeight; y += size) {
        ctx.fillStyle = ((x / size + y / size) % 2 === 0) ? '#e8e8e8' : '#d0d0d0';
        ctx.fillRect(x, y, size, size);
      }
    }

    // Draw frame overlay
    if (frameImgObj) {
      ctx.drawImage(frameImgObj, 0, 0, frameBaseWidth, frameBaseHeight);
    }

    // Draw slots
    slots.forEach((slot, i) => {
      const isSelected = i === selectedSlotIdx;
      ctx.save();
      ctx.strokeStyle = isSelected ? '#3b82f6' : '#ef4444';
      ctx.lineWidth = isSelected ? 5 : 3;
      ctx.setLineDash(isSelected ? [] : [15, 8]);
      ctx.strokeRect(slot.x, slot.y, slot.width, slot.height);
      ctx.restore();

      // Fill with semi-transparent gray placeholder
      ctx.save();
      ctx.fillStyle = isSelected ? 'rgba(59, 130, 246, 0.18)' : 'rgba(200,200,200,0.35)';
      ctx.fillRect(slot.x, slot.y, slot.width, slot.height);
      ctx.restore();

      // Label
      ctx.save();
      ctx.fillStyle = isSelected ? '#1d4ed8' : '#dc2626';
      ctx.font = `bold ${Math.min(slot.height * 0.25, 60)}px Arial`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`📷 ${i + 1}`, slot.x + slot.width / 2, slot.y + slot.height / 2);
      ctx.restore();

      // Corner handles
      if (isSelected) {
        [
          [slot.x, slot.y],
          [slot.x + slot.width, slot.y],
          [slot.x, slot.y + slot.height],
          [slot.x + slot.width, slot.y + slot.height],
        ].forEach(([hx, hy]) => {
          ctx.save();
          ctx.fillStyle = '#3b82f6';
          ctx.strokeStyle = 'white';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(hx, hy, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        });
      }
    });
  };

  const handleCanvasMouseDown = (e) => {
    const { x, y } = getCanvasCoords(e);

    // Check if clicking on an existing slot
    const clickedIdx = slots.findIndex(s =>
      x >= s.x && x <= s.x + s.width &&
      y >= s.y && y <= s.y + s.height
    );

    if (clickedIdx !== -1) {
      setSelectedSlotIdx(clickedIdx);
      setIsDrawing(false);
    } else {
      setSelectedSlotIdx(null);
      setIsDrawing(true);
      setDrawStart({ x, y });
    }
  };

  const handleCanvasMouseMove = (e) => {
    if (!isDrawing || !drawStart) return;
    const { x, y } = getCanvasCoords(e);
    drawCanvas();
    // Draw live rectangle
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 6]);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.15)';
    const rx = Math.min(x, drawStart.x);
    const ry = Math.min(y, drawStart.y);
    const rw = Math.abs(x - drawStart.x);
    const rh = Math.abs(y - drawStart.y);
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  };

  const handleCanvasMouseUp = (e) => {
    if (!isDrawing || !drawStart) return;
    const { x, y } = getCanvasCoords(e);
    const newSlot = {
      id: `photo${slots.length + 1}`,
      source: `photo_${Math.min(slots.length + 1, Number(frameMeta.photoCount) || slots.length + 1)}`,
      x: Math.round(Math.min(x, drawStart.x)),
      y: Math.round(Math.min(y, drawStart.y)),
      width: Math.round(Math.abs(x - drawStart.x)),
      height: Math.round(Math.abs(y - drawStart.y)),
      borderRadius: 0,
      rotate: 0,
    };
    if (newSlot.width > 20 && newSlot.height > 20) {
      const newSlots = [...slots, newSlot];
      setSlots(newSlots);
      setSelectedSlotIdx(newSlots.length - 1);
    }
    setIsDrawing(false);
    setDrawStart(null);
  };

  const updateSelectedSlot = (field, value) => {
    if (selectedSlotIdx === null) return;
    setSlots(prev => prev.map((s, i) =>
      i === selectedSlotIdx ? { ...s, [field]: field === 'source' ? value : parseInt(value) || 0 } : s
    ));
  };

  const deleteSelectedSlot = () => {
    setSlots(prev => prev.filter((_, i) => i !== selectedSlotIdx));
    setSelectedSlotIdx(null);
  };

  const handleGeneratePreview = async () => {
    if (!selectedFrame || slots.length === 0) return;
    setIsGeneratingPreview(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = frameBaseWidth;
      canvas.height = frameBaseHeight;
      const ctx = canvas.getContext('2d');

      // White background
      ctx.fillStyle = '#fffdf8';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Draw dummy gradient photos in each slot
      const colors = [
        ['#667eea', '#764ba2'],
        ['#f093fb', '#f5576c'],
        ['#4facfe', '#00f2fe'],
        ['#43e97b', '#38f9d7'],
      ];
      slots.forEach((slot, i) => {
        const [c1, c2] = colors[i % colors.length];
        const gradient = ctx.createLinearGradient(slot.x, slot.y, slot.x + slot.width, slot.y + slot.height);
        gradient.addColorStop(0, c1);
        gradient.addColorStop(1, c2);
        ctx.save();
        ctx.beginPath();
        const r = slot.borderRadius || 0;
        ctx.roundRect ? ctx.roundRect(slot.x, slot.y, slot.width, slot.height, r) : ctx.rect(slot.x, slot.y, slot.width, slot.height);
        ctx.clip();
        ctx.fillStyle = gradient;
        ctx.fillRect(slot.x, slot.y, slot.width, slot.height);
        // Label
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.font = `bold ${Math.min(slot.height * 0.2, 72)}px Arial`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`FOTO ${i + 1}`, slot.x + slot.width / 2, slot.y + slot.height / 2);
        ctx.restore();
      });

      // Draw frame overlay on top
      const overlayImg = await new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = selectedFrame.url;
      });
      ctx.drawImage(overlayImg, 0, 0, frameBaseWidth, frameBaseHeight);

      setPreviewDataUrl(canvas.toDataURL('image/png'));
    } catch (err) {
      alert('Gagal membuat preview: ' + err.message);
    } finally {
      setIsGeneratingPreview(false);
    }
  };

  const handleSaveConfig = async () => {
    if (!selectedFrame || slots.length === 0) {
      alert('Pilih frame dan tambahkan minimal 1 slot foto terlebih dahulu.');
      return;
    }
    const jsonData = {
      frameImage: selectedFrame.url,
      width: frameBaseWidth,
      height: frameBaseHeight,
      ...frameMeta,
      active: true,
      photoCount: Number(frameMeta.photoCount) || slots.length,
      layoutCount: Number(frameMeta.photoCount) || slots.length,
      printCopies: Number(frameMeta.printCopies) || 1,
      slots: slots.map((s, i) => ({
        id: s.id || `photo${i + 1}`,
        source: s.source || `photo_${Math.min(i + 1, Number(frameMeta.photoCount) || i + 1)}`,
        x: s.x, y: s.y,
        width: s.width, height: s.height,
        borderRadius: s.borderRadius || 0,
        rotate: s.rotate || 0,
      })),
    };
    const validation = validateFrameConfig(jsonData);
    if (!validation.isValid) {
      alert(`Frame belum aman dipakai customer:\n- ${validation.errors.join('\n- ')}`);
      return;
    }

    setIsSavingJson(true);
    try {

      const fileName = selectedFrame.url.split('/').pop();
      const baseName = fileName.split('?')[0].split('.')[0];
      const jsonPath = `frames/${baseName}.json`;
      const jsonBlob = new Blob([JSON.stringify(jsonData, null, 2)], { type: 'application/json' });

      const { error } = await supabase.storage
        .from('potobox-galleries')
        .upload(jsonPath, jsonBlob, {
          cacheControl: '3600',
          upsert: true,
          contentType: 'application/json',
        });

      if (error) throw error;
      setCustomFrameDisabled(selectedFrame.id, false);
      if (adminToken) {
        await backendRequest('/api/admin/frames', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            id: selectedFrame.id,
            name: selectedFrame.name,
            category: 'custom',
            layoutCount: Number(frameMeta.photoCount) || slots.length,
            imageUrl: selectedFrame.url,
            slotJson: JSON.stringify(jsonData),
            templateType: frameMeta.templateType,
            paperSize: frameMeta.paperSize,
            orientation: frameMeta.orientation,
            printMode: frameMeta.printMode,
            printCopies: Number(frameMeta.printCopies) || 1,
            active: true,
          }),
        });
      }
      const warningText = validation.warnings.length ? `\n\nCatatan:\n- ${validation.warnings.join('\n- ')}` : '';
      alert(`✅ Konfigurasi ${slots.length} slot foto berhasil disimpan untuk frame "${selectedFrame.name}"!${warningText}`);
      await loadFrames();
      setSelectedFrame({ ...selectedFrame, ...jsonData, disabled: false, validation });
    } catch (err) {
      alert('Gagal menyimpan: ' + err.message);
    } finally {
      setIsSavingJson(false);
    }
  };

  const handleUploadNewFrame = async (e) => {
    const file = e.target.files[0];
    if (!file || !supabase) return;
    setIsUploading(true);
    try {
      const fileName = `frame_${Date.now()}.png`;
      const { error } = await supabase.storage
        .from('potobox-galleries')
        .upload(`frames/${fileName}`, file, {
          cacheControl: '3600',
          upsert: false,
          contentType: 'image/png',
        });
      if (error) throw error;
      await loadFrames();
      alert('✅ Frame PNG berhasil di-upload! Silakan pilih dari daftar.');
    } catch (err) {
      alert('Gagal upload: ' + err.message);
    } finally {
      setIsUploading(false);
      e.target.value = null;
    }
  };

  const handleDeleteFrame = async (frame) => {
    if (!window.confirm(`Hapus frame "${frame.name}" beserta konfigurasinya?`)) return;
    try {
      const fileName = frame.url.split('/').pop().split('?')[0];
      const baseName = fileName.split('.')[0];
      await supabase.storage.from('potobox-galleries').remove([
        `frames/${fileName}`,
        `frames/${baseName}.json`,
      ]);
      if (selectedFrame?.id === frame.id) {
        setSelectedFrame(null);
        setSlots([]);
      }
      await loadFrames();
    } catch (err) {
      alert('Gagal menghapus: ' + err.message);
    }
  };

  const selectedSlot = selectedSlotIdx !== null ? slots[selectedSlotIdx] : null;
  const currentFrameDraftValidation = selectedFrame
    ? validateFrameConfig({
      ...selectedFrame,
      frameImage: selectedFrame.url,
      width: frameBaseWidth,
      height: frameBaseHeight,
      ...frameMeta,
      active: !selectedFrame.disabled,
      slots,
    })
    : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e9ecef', padding: '1.5rem 2rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 style={{ margin: 0, color: '#111', fontSize: '1.4rem' }}>🖼️ Frame Photo Composition</h2>
          <p style={{ margin: '0.3rem 0 0 0', color: '#6c757d', fontSize: '0.9rem' }}>Upload frame PNG, gambar area slot foto, lalu simpan konfigurasinya.</p>
        </div>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.7rem 1.5rem', background: '#40a3eb', color: 'white', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.95rem', boxShadow: '0 4px 12px rgba(249,115,22,0.3)' }}>
          {isUploading ? '⏳ Uploading...' : '+ Upload Frame PNG'}
          <AdminInput type="file" accept="image/png" style={{ display: 'none' }} onChange={handleUploadNewFrame} disabled={isUploading} />
        </label>
      </div>

      <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e9ecef', padding: '1.25rem 1.5rem' }}>
        <h3 style={{ margin: '0 0 1rem', color: '#111', fontSize: '1rem' }}>Template & Print Output</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '0.35rem', fontSize: '0.75rem', fontWeight: 'bold', color: '#6b7280' }}>Jumlah Foto User</label>
            <AdminNativeSelect
              value={frameMeta.photoCount}
              onChange={(event) => setFrameMeta(prev => ({ ...prev, photoCount: Number(event.target.value) }))}
              style={{ width: '100%', padding: '0.65rem', borderRadius: '8px', border: '1px solid #d1d5db', background: 'white', fontWeight: 'bold' }}
            >
              {[1, 3, 4, 6, 8].map(count => <option key={count} value={count}>{count} foto</option>)}
            </AdminNativeSelect>
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.35rem', fontSize: '0.75rem', fontWeight: 'bold', color: '#6b7280' }}>Ukuran Output</label>
            <AdminNativeSelect
              value={frameMeta.paperSize}
              onChange={(event) => setFrameMeta(prev => ({ ...prev, paperSize: event.target.value }))}
              style={{ width: '100%', padding: '0.65rem', borderRadius: '8px', border: '1px solid #d1d5db', background: 'white', fontWeight: 'bold' }}
            >
              <option value="strip-2x6">Strip 2x6</option>
              <option value="2r">2R</option>
              <option value="3r">3R</option>
              <option value="4r">4R</option>
              <option value="5r">5R</option>
            </AdminNativeSelect>
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.35rem', fontSize: '0.75rem', fontWeight: 'bold', color: '#6b7280' }}>Jumlah Strip di Kertas</label>
            <AdminInput
              type="number"
              min="1"
              max="4"
              value={frameMeta.printCopies}
              onChange={(event) => setFrameMeta(prev => ({ ...prev, printCopies: Number(event.target.value) }))}
              style={{ width: '100%', padding: '0.65rem', borderRadius: '8px', border: '1px solid #d1d5db', background: 'white', fontWeight: 'bold' }}
            />
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr 280px', gap: '1.5rem', alignItems: 'start' }}>
        {/* LEFT: Frame list */}
        <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e9ecef', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '0.95rem', fontWeight: 'bold', color: '#374151' }}>Daftar Frame</h3>
          {frames.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2rem 1rem', color: '#9ca3af', fontSize: '0.85rem', border: '2px dashed #e5e7eb', borderRadius: '8px' }}>
              Belum ada frame.<br />Upload PNG pertamamu!
            </div>
          ) : frames.map((frame) => (
            <div
              key={frame.id}
              onClick={() => setSelectedFrame(frame)}
              style={{
                padding: '0.75rem',
                borderRadius: '8px',
                border: selectedFrame?.id === frame.id ? '2px solid #40a3eb' : '1px solid #e9ecef',
                background: selectedFrame?.id === frame.id ? '#fff7ed' : '#f9fafb',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                transition: 'all 0.2s',
                opacity: frame.disabled ? 0.55 : 1,
              }}
            >
              <img src={frame.url} alt={frame.name} style={{ width: '48px', height: '72px', objectFit: 'cover', borderRadius: '6px', border: '1px solid #e9ecef', flexShrink: 0, background: '#e5e7eb' }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 'bold', color: '#111', fontSize: '0.85rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{frame.name}</div>
                <div style={{ fontSize: '0.75rem', color: frame.disabled ? '#64748b' : frame.validation?.isValid ? '#10b981' : '#ef4444', marginTop: '0.2rem', fontWeight: 800 }}>
                  {frame.disabled ? 'Nonaktif' : frame.validation?.isValid ? `Valid · ${frame.slots.length} slot` : 'Rusak / belum aman'}
                </div>
                <div style={{ fontSize: '0.7rem', color: '#6b7280', marginTop: '0.15rem' }}>
                  {(frame.templateType || 'strip').replace('_', ' ')} · {frame.photoCount || frame.layoutCount || frame.slots?.length || 0} foto · {Number(frame.usageCount || 0)}x dipakai
                </div>
              </div>
              <Button
                onClick={(e) => { e.stopPropagation(); handleToggleComposerFrameDisabled(frame); }}
                title={frame.disabled ? 'Aktifkan frame' : 'Nonaktifkan frame'}
                style={{ background: frame.disabled ? '#dcfce7' : '#f1f5f9', border: '1px solid #e5e7eb', color: frame.disabled ? '#166534' : '#475569', cursor: 'pointer', fontSize: '0.72rem', padding: '0.25rem 0.45rem', borderRadius: '8px', fontWeight: 900, flexShrink: 0 }}
              >
                {frame.disabled ? 'ON' : 'OFF'}
              </Button>
              <Button
                onClick={(e) => { e.stopPropagation(); handleDeleteFrame(frame); }}
                style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '1rem', padding: '0.2rem', flexShrink: 0 }}
              >🗑️</Button>
            </div>
          ))}
        </div>

        {/* CENTER: Canvas mapper */}
        <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e9ecef', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {!selectedFrame ? (
            <div style={{ display: 'grid', placeItems: 'center', minHeight: '400px', color: '#9ca3af', textAlign: 'center', border: '2px dashed #e5e7eb', borderRadius: '8px' }}>
              <div>
                <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>👈</div>
                <p style={{ margin: 0, fontWeight: 'bold' }}>Pilih frame dari daftar</p>
                <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.85rem' }}>atau upload frame PNG baru</p>
              </div>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 'bold', color: '#111' }}>{selectedFrame.name}</h3>
                  <p style={{ margin: '0.2rem 0 0 0', color: '#6c757d', fontSize: '0.8rem' }}>Klik dan drag di atas kanvas untuk menandai area foto</p>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <Button
                    onClick={handleGeneratePreview}
                    disabled={slots.length === 0 || isGeneratingPreview}
                    style={{ padding: '0.5rem 1rem', background: '#40a3eb', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.85rem', opacity: slots.length === 0 ? 0.5 : 1 }}
                  >
                    {isGeneratingPreview ? '⏳' : '👁 Preview'}
                  </Button>
                  <Button
                    onClick={handleSaveConfig}
                    disabled={slots.length === 0 || isSavingJson || currentFrameDraftValidation?.errors?.length > 0}
                    style={{ padding: '0.5rem 1rem', background: currentFrameDraftValidation?.errors?.length ? '#cbd5e1' : '#40a3eb', color: 'white', border: 'none', borderRadius: '8px', cursor: currentFrameDraftValidation?.errors?.length ? 'not-allowed' : 'pointer', fontWeight: 'bold', fontSize: '0.85rem', opacity: slots.length === 0 ? 0.5 : 1 }}
                  >
                    {isSavingJson ? '⏳ Menyimpan...' : '💾 Simpan Config'}
                  </Button>
                </div>
              </div>

              {currentFrameDraftValidation && (
                <div style={{ display: 'grid', gap: '0.45rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', padding: '0.7rem 0.85rem', borderRadius: '8px', border: currentFrameDraftValidation.isValid ? '1px solid #bbf7d0' : '1px solid #fecaca', background: currentFrameDraftValidation.isValid ? '#f0fdf4' : '#fef2f2', color: currentFrameDraftValidation.isValid ? '#166534' : '#991b1b', fontWeight: 900, fontSize: '0.82rem' }}>
                    <span>{currentFrameDraftValidation.isValid ? 'Frame aman dipakai customer' : 'Frame belum aman dipakai customer'}</span>
                    <span>{slots.length} slot</span>
                    <span>{Number(frameMeta.photoCount) || 0} foto user</span>
                  </div>
                  {currentFrameDraftValidation.errors.length > 0 && (
                    <div style={{ padding: '0.7rem 0.85rem', borderRadius: '8px', background: '#fff7ed', color: '#9a3412', fontSize: '0.78rem', fontWeight: 800, lineHeight: 1.45 }}>
                      {currentFrameDraftValidation.errors.slice(0, 4).map((error, index) => <div key={index}>- {error}</div>)}
                    </div>
                  )}
                  {currentFrameDraftValidation.warnings.length > 0 && (
                    <div style={{ padding: '0.7rem 0.85rem', borderRadius: '8px', background: '#fffbeb', color: '#92400e', fontSize: '0.78rem', fontWeight: 800, lineHeight: 1.45 }}>
                      {currentFrameDraftValidation.warnings.slice(0, 3).map((warning, index) => <div key={index}>- {warning}</div>)}
                    </div>
                  )}
                </div>
              )}

              <div style={{ position: 'relative', lineHeight: 0, borderRadius: '8px', overflow: 'hidden', border: '2px solid #e9ecef', cursor: isDrawing ? 'crosshair' : 'default', userSelect: 'none' }}>
                <canvas
                  ref={canvasRef}
                  style={{ width: '100%', height: 'auto', display: 'block' }}
                  onMouseDown={handleCanvasMouseDown}
                  onMouseMove={handleCanvasMouseMove}
                  onMouseUp={handleCanvasMouseUp}
                  onMouseLeave={() => { if (isDrawing) { setIsDrawing(false); setDrawStart(null); drawCanvas(); } }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', background: '#f9fafb', borderRadius: '8px', padding: '0.75rem 1rem', fontSize: '0.8rem', color: '#6c757d' }}>
                <span>✏️ Klik & drag = Tambah slot baru</span>
                <span>•</span>
                <span>🖱️ Klik kotak = Pilih untuk edit</span>
                <span>•</span>
                <span style={{ color: '#ef4444', fontWeight: 'bold' }}>{slots.length} slot ditambahkan</span>
              </div>
            </>
          )}
        </div>

        {/* RIGHT: Slot editor + preview */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Slot editor panel */}
          <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e9ecef', padding: '1.25rem' }}>
            <h3 style={{ margin: '0 0 1rem 0', fontSize: '0.95rem', fontWeight: 'bold', color: '#374151' }}>
              {selectedSlot ? `Slot ${selectedSlotIdx + 1} Properties` : 'Slot Properties'}
            </h3>
            {!selectedSlot ? (
              <div style={{ textAlign: 'center', color: '#9ca3af', fontSize: '0.85rem', padding: '1rem 0' }}>
                Pilih slot di kanvas untuk mengedit propertinya
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 'bold', color: '#6b7280', marginBottom: '0.25rem' }}>Source Foto</label>
                  <AdminNativeSelect
                    value={selectedSlot.source || `photo_${selectedSlotIdx + 1}`}
                    onChange={(e) => updateSelectedSlot('source', e.target.value)}
                    style={{ width: '100%', padding: '0.5rem 0.75rem', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '0.9rem', background: '#f9fafb', fontWeight: 'bold' }}
                  >
                    {Array.from({ length: Number(frameMeta.photoCount) || 1 }, (_, index) => (
                      <option key={index} value={`photo_${index + 1}`}>Foto {index + 1}</option>
                    ))}
                  </AdminNativeSelect>
                </div>
                {[
                  { label: 'X (pixel)', field: 'x' },
                  { label: 'Y (pixel)', field: 'y' },
                  { label: 'Width (pixel)', field: 'width' },
                  { label: 'Height (pixel)', field: 'height' },
                  { label: 'Border Radius', field: 'borderRadius' },
                  { label: 'Rotate (derajat)', field: 'rotate' },
                ].map(({ label, field }) => (
                  <div key={field}>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 'bold', color: '#6b7280', marginBottom: '0.25rem' }}>{label}</label>
                    <AdminInput
                      type="number"
                      value={selectedSlot[field] || 0}
                      onChange={(e) => updateSelectedSlot(field, e.target.value)}
                      style={{ width: '100%', padding: '0.5rem 0.75rem', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '0.9rem', background: '#f9fafb' }}
                    />
                  </div>
                ))}
                <Button
                  onClick={deleteSelectedSlot}
                  style={{ marginTop: '0.5rem', padding: '0.6rem', background: '#fee2e2', color: '#ef4444', border: '1px solid #fca5a5', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.85rem' }}
                >
                  🗑️ Hapus Slot Ini
                </Button>
              </div>
            )}

            {slots.length > 0 && (
              <div style={{ marginTop: '1rem', borderTop: '1px solid #e9ecef', paddingTop: '1rem' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 'bold', color: '#6b7280', marginBottom: '0.5rem' }}>SEMUA SLOT</div>
                {slots.map((s, i) => (
                  <div
                    key={i}
                    onClick={() => setSelectedSlotIdx(i)}
                    style={{
                      padding: '0.4rem 0.6rem',
                      borderRadius: '6px',
                      background: i === selectedSlotIdx ? '#eff6ff' : 'transparent',
                      border: i === selectedSlotIdx ? '1px solid #bfdbfe' : '1px solid transparent',
                      cursor: 'pointer',
                      fontSize: '0.8rem',
                      color: '#374151',
                      marginBottom: '0.25rem',
                      display: 'flex',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>📷 Slot {i + 1}</span>
                    <span style={{ color: '#6b7280' }}>{s.source || `photo_${i + 1}`}</span>
                    <span style={{ color: '#9ca3af' }}>{s.width}×{s.height}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Preview panel */}
          {previewDataUrl && (
            <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e9ecef', padding: '1.25rem' }}>
              <h3 style={{ margin: '0 0 0.75rem 0', fontSize: '0.95rem', fontWeight: 'bold', color: '#374151' }}>🎉 Hasil Komposisi</h3>
              <img src={previewDataUrl} alt="preview" style={{ width: '100%', borderRadius: '8px', border: '1px solid #e9ecef' }} />
              <a
                href={previewDataUrl}
                download="frame_preview.png"
                style={{ display: 'block', textAlign: 'center', marginTop: '0.75rem', padding: '0.5rem', background: '#f0fdf4', color: '#10b981', borderRadius: '8px', textDecoration: 'none', fontWeight: 'bold', fontSize: '0.85rem', border: '1px solid #bbf7d0' }}
              >
                ⬇️ Download Preview
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TransactionTab({ adminToken }) {
  const [paymentLogs, setPaymentLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [logsError, setLogsError] = useState('');
  const [transactionPage, setTransactionPage] = useState(1);
  const [transactionPageSize, setTransactionPageSize] = useState(10);
  const [statusFilter, setStatusFilter] = useState('ALL');

  const loadPaymentLogs = async () => {
    if (!adminToken) return;
    setLogsLoading(true);
    setLogsError('');
    try {
      const logs = await backendRequest('/api/admin/payment-logs?view=ledger', adminToken);
      if (!Array.isArray(logs)) throw new Error('Data riwayat pembayaran tidak dapat dibaca.');
      setPaymentLogs(logs);
    } catch (err) {
      setLogsError(adminErrorText(err, 'Riwayat pembayaran belum dapat dimuat.'));
    } finally {
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    loadPaymentLogs();
  }, [adminToken]);

  const filteredLogs = paymentLogs.filter(log => statusFilter === 'ALL' || (log.statusAfter || '').toLowerCase() === statusFilter.toLowerCase());

  const transaction = localPageOf(filteredLogs, transactionPage, transactionPageSize);
  const { rows:paginatedPaymentLogs } = transaction;

  useEffect(() => {
    if (transactionPage !== transaction.page) setTransactionPage(transaction.page);
  }, [transactionPage, transaction.page]);

  const exportPaymentLogsToXLS = () => {
    if (!filteredLogs.length || logsLoading || logsError) return;
    downloadSpreadsheet(`urbanmenphoto_payment_logs_${new Date().toISOString().split('T')[0]}.xls`, filteredLogs, [
      { key: 'paymentId', label: 'Payment ID' },
      { key: 'sessionId', label: 'Session ID' },
      { key: 'event', label: 'Event' },
      { key: 'provider', label: 'Provider' },
      { key: 'amount', label: 'Amount' },
      { key: 'currency', label: 'Currency' },
      { key: 'statusBefore', label: 'Status Before', value: row => row.statusBefore || '' },
      { key: 'statusAfter', label: 'Status After' },
      { key: 'createdAt', label: 'Dicatat (WIB)', value: row => formatPaymentWib(row.createdAt) },
    ]);
  };

  return (
    <div className="admin-ui-panel">
      <AdminPageHeader secondary title="Riwayat kejadian pembayaran" description="Log kejadian, bukan daftar penjualan. Lihat status terkini di menu Pembayaran.">
        <Button type="button" variant="outline" onClick={exportPaymentLogsToXLS} disabled={logsLoading || Boolean(logsError) || !filteredLogs.length}>Export XLS</Button>
      </AdminPageHeader>
      <div className="admin-ui-data-toolbar admin-transaction-toolbar" role="group" aria-label="Filter riwayat transaksi">
          <AdminNativeSelect
            aria-label="Status transaksi" value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setTransactionPage(1); }}
          >
            <option value="ALL">Semua Status</option>
            {adminPaymentStatuses.slice(1).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
          </AdminNativeSelect>
          <Button type="button" variant="ghost" onClick={loadPaymentLogs} disabled={logsLoading}>Refresh</Button>
      </div>

      <AdminNotice notice={logsError ? errorNotice(paymentLogs.length ? logsError + ' Daftar terakhir tetap tampil.' : logsError) : null}
        onAction={loadPaymentLogs} busy={logsLoading} />

      {logsLoading ? (
        <div style={{ textAlign: 'center', padding: '4rem 2rem', border: '1px dashed var(--admin-control-stroke,#ced4da)', borderRadius: '8px', color: 'var(--admin-control-muted,#6c757d)' }}>
          Memuat payment log...
        </div>
      ) : logsError && filteredLogs.length === 0 ? null : filteredLogs.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '4rem 2rem', border: '1px dashed var(--admin-control-stroke,#ced4da)', borderRadius: '8px', color: 'var(--admin-control-muted,#6c757d)' }}>
          Belum ada payment log yang sesuai filter.
        </div>
      ) : (
        <>
        <div className="admin-table-scroll admin-ui-table" role="region" tabIndex={0} aria-label="Riwayat pembayaran">
          <Table bare style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <TableHeader>
              <TableRow style={{ borderBottom: '2px solid var(--admin-control-border,#e9ecef)', color: 'var(--admin-control-muted,#6c757d)', fontSize: '0.9rem', textTransform: 'uppercase' }}>
                <AdminNumberHead />
                <TableHead style={{ padding: '1rem 0' }}>Payment ID</TableHead>
                <TableHead style={{ padding: '1rem 0' }}>Dicatat</TableHead>
                <TableHead style={{ padding: '1rem 0' }}>Event</TableHead>
                <TableHead style={{ padding: '1rem 0' }}>Provider</TableHead>
                <TableHead style={{ padding: '1rem 0' }}>Nominal</TableHead>
                <TableHead style={{ padding: '1rem 0' }}>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedPaymentLogs.map((log, index) => (
                <TableRow key={log.id} style={{ borderBottom: '1px solid var(--admin-control-border,#f1f3f5)' }}>
                  <AdminNumberCell index={index} slice={transaction} />
                  <TableCell style={{ padding: '1rem 0', fontFamily: 'monospace', color: 'var(--admin-surface-fg,#111)', fontSize: '0.85rem' }}>
                    <div>{String(log.paymentId || '')}</div>
                    <div style={{ color: 'var(--admin-control-muted,#9ca3af)', fontSize: '0.75rem', marginTop: '0.2rem' }}>{String(log.sessionId || '')}</div>
                  </TableCell>
                  <TableCell style={{ padding: '1rem 0', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.95rem' }}>
                    {formatPaymentWib(log.createdAt)}
                  </TableCell>
                  <TableCell style={{ padding: '1rem 0', color: 'var(--admin-surface-fg,#111)', fontWeight: '700' }}>{paymentEventLabel(log.event)}</TableCell>
                  <TableCell style={{ padding: '1rem 0', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.95rem' }}>{log.provider}</TableCell>
                  <TableCell style={{ padding: '1rem 0', color: 'var(--admin-surface-fg,#111)', fontWeight: 'bold' }}>{formatPaymentAmount(log.amount,log.currency)}</TableCell>
                  <TableCell style={{ padding: '1rem 0' }}>
                    <PaymentStatusBadge status={log.statusAfter} />
                    {log.statusBefore && log.statusBefore !== log.statusAfter &&
                      <small className="admin-payment-muted"> · dari {paymentStatus(log.statusBefore).label}</small>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
          <AdminPagination
            {...transaction} rowCount={paginatedPaymentLogs.length} label="Halaman riwayat transaksi"
            onPageChange={setTransactionPage}
            onPageSizeChange={(size) => {
              setTransactionPageSize(size);
              setTransactionPage(1);
            }}
          />
        </>
      )}
    </div>
  );
}

function MonitoringTab({ adminToken }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const loadLogs = async () => {
    if (!adminToken) return;
    setLoading(true);
    setError('');
    try {
      const rows = await fetchAllAdminRows('/api/admin/audit-logs', adminToken, { q: 'monitoring.error' });
      setLogs(rows.filter(row => String(row.action || '').startsWith('monitoring.error.')));
    } catch (err) {
      setError(err.message || 'Gagal memuat monitoring error.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [adminToken]);

  const filteredLogs = logs.filter((log) => {
    const logCategory = log.metadata?.category || String(log.action || '').replace('monitoring.error.', '');
    if (category && logCategory !== category) return false;
    if (query.trim()) {
      const text = [
        log.action,
        log.resource,
        log.metadata?.message,
        log.metadata?.source,
        log.metadata ? JSON.stringify(log.metadata) : '',
      ].filter(Boolean).join(' ').toLowerCase();
      if (!text.includes(query.trim().toLowerCase())) return false;
    }
    return true;
  });
  const totals = filteredLogs.reduce((acc, log) => {
    const key = log.metadata?.category || String(log.action || '').replace('monitoring.error.', '') || 'system';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const logPage = localPageOf(filteredLogs, page, pageSize);
  const { rows:paginatedLogs } = logPage;

  useEffect(() => {
    if (page !== logPage.page) setPage(logPage.page);
  }, [page, logPage.page]);

  const categoryLabel = (value) => ({
    save_photo: 'Gagal Save Foto',
    print: 'Gagal Print',
    whatsapp: 'Gagal WhatsApp',
    payment: 'Gagal Payment',
    system: 'System',
  }[value] || value);

  return (
    <div style={{ background: 'white', padding: '2rem', borderRadius: '8px', border: '1px solid #e9ecef', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'flex-start', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, color: '#111' }}>Monitoring Error</h2>
          <p style={{ margin: '0.25rem 0 0', color: '#6c757d', fontSize: '0.9rem' }}>Ringkasan error penting: save foto, print, WhatsApp, dan payment.</p>
        </div>
        <Button onClick={loadLogs} disabled={loading} style={{ padding: '0.65rem 1rem', background: '#f8f9fa', color: '#111827', border: '1px solid #e5e7eb', borderRadius: '8px', cursor: loading ? 'wait' : 'pointer', fontWeight: 'bold' }}>
          {loading ? 'Loading...' : 'Refresh'}
        </Button>
      </div>

      {error && <div style={{ marginBottom: '1rem', padding: '0.85rem 1rem', borderRadius: '8px', background: '#fee2e2', color: '#b91c1c', fontWeight: 800 }}>{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.8rem', marginBottom: '1rem' }}>
        {['save_photo', 'print', 'whatsapp', 'payment'].map(key => (
          <div key={key} style={{ padding: '1rem', borderRadius: '8px', background: totals[key] ? '#fff7ed' : '#f8fafc', border: totals[key] ? '1px solid #bae0f9' : '1px solid #e5e7eb' }}>
            <div style={{ color: totals[key] ? '#c2410c' : '#64748b', fontSize: '0.78rem', fontWeight: 900 }}>{categoryLabel(key)}</div>
            <div style={{ fontSize: '1.7rem', fontWeight: 900 }}>{totals[key] || 0}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '220px minmax(180px, 1fr)', gap: '0.75rem', padding: '1rem', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e5e7eb', marginBottom: '1rem' }}>
        <AdminNativeSelect value={category} onChange={event => { setCategory(event.target.value); setPage(1); }} style={{ padding: '0.7rem 0.8rem', border: '1px solid #d1d5db', borderRadius: '8px', background: 'white' }}>
          <option value="">Semua kategori</option>
          <option value="save_photo">Gagal Save Foto</option>
          <option value="print">Gagal Print</option>
          <option value="whatsapp">Gagal WhatsApp</option>
          <option value="payment">Gagal Payment</option>
          <option value="system">System</option>
        </AdminNativeSelect>
        <AdminInput value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} placeholder="Cari pesan, session, source..." style={{ padding: '0.7rem 0.8rem', border: '1px solid #d1d5db', borderRadius: '8px' }} />
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '4rem 2rem', border: '1px dashed #ced4da', borderRadius: '8px', color: '#6c757d' }}>Memuat monitoring error...</div>
      ) : filteredLogs.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '4rem 2rem', border: '1px dashed #ced4da', borderRadius: '8px', color: '#10b981', fontWeight: 900 }}>Belum ada error penting tercatat.</div>
      ) : (
        <>
          <div style={{ display: 'grid', gap: '0.65rem' }}>
            {paginatedLogs.map(log => {
              const key = log.metadata?.category || String(log.action || '').replace('monitoring.error.', '') || 'system';
              return (
                <div key={log.id} style={{ display: 'grid', gridTemplateColumns: '180px minmax(0, 1fr) 120px', gap: '1rem', alignItems: 'center', padding: '0.95rem', borderRadius: '8px', border: '1px solid #fee2e2', background: '#fffafa' }}>
                  <div>
                    <div style={{ color: '#111827', fontWeight: 900 }}>{formatDateTime(log.createdAt)}</div>
                    <div style={{ color: '#94a3b8', fontSize: '0.74rem', fontWeight: 800, marginTop: '0.2rem' }}>{log.ip || '-'}</div>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.35rem' }}>
                      <span style={{ padding: '0.2rem 0.55rem', borderRadius: '8px', fontSize: '0.72rem', fontWeight: 900, background: '#fee2e2', color: '#b91c1c', border: '1px solid #fecaca' }}>{categoryLabel(key)}</span>
                      <span style={{ color: '#64748b', fontSize: '0.78rem', fontWeight: 800 }}>{log.metadata?.source || 'backend'}</span>
                    </div>
                    <div style={{ color: '#111827', fontSize: '0.9rem', fontWeight: 900, overflowWrap: 'anywhere' }}>{log.metadata?.message || describeAuditAction(log.action)}</div>
                    <div style={{ color: '#94a3b8', fontSize: '0.78rem', marginTop: '0.25rem', overflowWrap: 'anywhere' }}>
                      Resource/session: {log.resource || '-'}
                    </div>
                  </div>
                  <StatusBadge status="failed" />
                </div>
              );
            })}
          </div>
          <AdminPagination
            {...logPage} rowCount={paginatedLogs.length} label="Halaman monitoring"
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </>
      )}
    </div>
  );
}

function ReportExportTab({ adminToken, adminUser, finance }) {
  const [exportingKey, setExportingKey] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Operational lists use their own event times, not a current payment's date/status.
  // Distinguish clearly and omit contacts, gallery links, event bodies and tracking fields.
  const job=useRef(null);
  useEffect(()=>()=>job.current?.abort(),[adminToken]);
  const safe=(columns,keys)=>columns.filter(column=>keys.includes(column.key)).map(column=>({
    ...column,value:row=>{
      const value=column.key==='createdAt'?formatPaymentWib(row.createdAt):column.value?column.value(row):row[column.key];
      return typeof value==='string' && /^[\s]*[-+=@]/.test(value)?"'"+value:value;
    },
  }));
  const reports=[
    {key:'sessions',title:'Sesi & galeri',endpoint:'/api/admin/sessions',columns:safe(SESSION_EXPORT_COLUMNS,['id','shortCode','status','layoutId','frameId','createdAt'])},
    {key:'events',title:'Kejadian pembayaran',endpoint:'/api/admin/payment-logs?view=ledger',columns:safe(PAYMENT_LOG_EXPORT_COLUMNS,['id','paymentId','sessionId','event','statusBefore','statusAfter','createdAt'])},
    {key:'messages',title:'Riwayat pengiriman',endpoint:'/api/admin/messages',columns:safe(MESSAGE_EXPORT_COLUMNS,['id','sessionId','channel','status','createdAt'])},
    {key:'audit',title:'Audit aktivitas',endpoint:'/api/admin/audit-logs',columns:safe(AUDIT_EXPORT_COLUMNS,['id','action','resource','success','createdAt']),ownerOnly:true},
  ].filter(report=>!report.ownerOnly || adminUser?.role==='owner');
  const exportReport = async (report) => {
    if(job.current)return;
    const c=new AbortController();job.current=c;
    setExportingKey(report.key);
    setMessage('');
    setError('');
    try {
      const separator=report.endpoint.includes('?')?'&':'?';
      const rows=await fetchCompleteReportRows((page,pageSize)=>backendRequest(report.endpoint+separator+'page='+page+'&pageSize='+pageSize,adminToken,{signal:c.signal,cache:'no-store'}),{signal:c.signal});
      if(c.signal.aborted)return;
      if (!rows.length) {
        setMessage(`${report.title}: tidak ada data untuk diekspor.`);
        return;
      }
      downloadSpreadsheet('jiwalu-operasional_'+report.key+'_semua-periode_'+reportDateStamp()+'.xls', rows, report.columns);
      setMessage(`${report.title}: unduhan ${rows.length} baris dimulai.`);
    } catch (err) {
      if(!c.signal.aborted)setError(adminErrorText(err, `${report.title}: file belum bisa disiapkan. Coba ekspor lagi.`));
    } finally {
      job.current=null; if(!c.signal.aborted)setExportingKey('');
    }
  };

  return (
    <div className="grid min-w-0 gap-5">
      <AdminPaymentReport {...finance} owner={adminUser?.role==='owner'} download={downloadReportHTML}/>
      <details className="admin-ui-panel min-w-0">
        <summary className="min-h-11 cursor-pointer text-base font-semibold">Ekspor operasional terpisah</summary>
        <p>Semua periode. Filter pembayaran di atas tidak berlaku untuk daftar operasional ini. Kejadian status bukan transaksi tambahan.</p>
        {(error || message) && <AdminNotice notice={error ? errorNotice(error) : infoNotice(message)} />}

        <ul className="admin-ui-list">
          {reports.map(report => (
            <li key={report.key}>
              <div><h3>{report.title}</h3></div>
              <Button type="button" variant="outline" onClick={() => exportReport(report)}
                disabled={Boolean(exportingKey)} aria-label={`Unduh semua periode: ${report.title}`}>
                {exportingKey === report.key ? 'Mengekspor…' : 'Unduh semua periode'}
              </Button>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

const describeAuditAction = (action = '') => {
  const parts = String(action || '').split('.');
  const area = parts[0] || 'system';
  const subject = parts.slice(1, -1).join(' ') || parts[1] || 'activity';
  const verb = parts[parts.length - 1] || 'event';
  const verbMap = {
    create: 'membuat',
    update: 'mengubah',
    delete: 'menghapus',
    login: 'login',
    logout: 'logout',
    failed: 'gagal',
    success: 'berhasil',
    finalize: 'menyimpan hasil',
    cleanup: 'cleanup',
  };
  return `${area} ${verbMap[verb] || verb} ${subject}`.replace(/\s+/g, ' ').trim();
};

const auditAreaStyle = (action = '') => {
  const area = String(action).split('.')[0];
  if (area === 'admin') return { background: 'var(--admin-info-bg,#eff6ff)', color: 'var(--admin-info-text,#1d4ed8)', border: '1px solid var(--admin-info-line,#bfdbfe)' };
  if (area === 'customer') return { background: 'var(--admin-success-bg,#f0fdf4)', color: 'var(--admin-success-text,#166534)', border: '1px solid var(--admin-success-line,#bbf7d0)' };
  if (area === 'webhook' || area === 'payment') return { background: 'var(--admin-warning-bg,#fff7ed)', color: 'var(--admin-warning-text,#c2410c)', border: '1px solid var(--admin-warning-line,#bae0f9)' };
  return { background: 'var(--admin-control-secondary,#f3f4f6)', color: 'var(--admin-surface-fg,#374151)', border: '1px solid var(--admin-control-border,#e5e7eb)' };
};

const formatAuditMetadataValue = (value) => {
  if (value == null || value === '') return '-';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') {
    if ('url' in value && value.url) return value.url;
    return JSON.stringify(value);
  }
  return String(value);
};

function AuditMetadataDetails({ metadata }) {
  if (!metadata || typeof metadata !== 'object' || Object.keys(metadata).length === 0) {
    return (
      <div style={{ padding: '0.8rem', borderRadius: '8px', background: 'var(--admin-control-secondary,#f8fafc)', color: 'var(--admin-control-muted,#64748b)', fontSize: '0.78rem', lineHeight: 1.45 }}>
        Belum ada metadata detail untuk audit ini.
      </div>
    );
  }

  const before = metadata.before && typeof metadata.before === 'object' ? metadata.before : null;
  const after = metadata.after && typeof metadata.after === 'object' ? metadata.after : null;
  const beforeAfterKeys = before || after
    ? Array.from(new Set([...Object.keys(before || {}), ...Object.keys(after || {})]))
    : [];
  const groupedEntries = Object.entries(metadata).filter(([key]) => key !== 'before' && key !== 'after');

  return (
    <div style={{ display: 'grid', gap: '0.75rem' }}>
      {beforeAfterKeys.length > 0 && (
        <div style={{ border: '1px solid var(--admin-control-border,#e5e7eb)', borderRadius: '8px', overflow: 'hidden' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', background: 'var(--admin-control-secondary,#f8fafc)', color: 'var(--admin-control-muted,#64748b)', fontSize: '0.72rem', fontWeight: 900, textTransform: 'uppercase' }}>
            <div style={{ padding: '0.55rem' }}>Field</div>
            <div style={{ padding: '0.55rem' }}>Before</div>
            <div style={{ padding: '0.55rem' }}>After</div>
          </div>
          {beforeAfterKeys.map((key) => {
            const beforeValue = formatAuditMetadataValue(before?.[key]);
            const afterValue = formatAuditMetadataValue(after?.[key]);
            const changed = beforeValue !== afterValue;
            return (
              <div key={key} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', borderTop: '1px solid var(--admin-control-border,#f1f5f9)', background: changed ? 'var(--admin-warning-bg,#fff7ed)' : 'var(--admin-surface-bg,white)', fontSize: '0.75rem' }}>
                <div style={{ padding: '0.55rem', color: 'var(--admin-control-muted,#475569)', fontWeight: 900 }}>{key}</div>
                <div style={{ padding: '0.55rem', color: 'var(--admin-control-muted,#64748b)', overflowWrap: 'anywhere' }}>{beforeValue}</div>
                <div style={{ padding: '0.55rem', color: changed ? 'var(--admin-warning-text,#c2410c)' : 'var(--admin-control-muted,#64748b)', fontWeight: changed ? 900 : 700, overflowWrap: 'anywhere' }}>{afterValue}</div>
              </div>
            );
          })}
        </div>
      )}

      {groupedEntries.map(([groupKey, groupValue]) => (
        <div key={groupKey} style={{ border: '1px solid var(--admin-control-border,#e5e7eb)', borderRadius: '8px', padding: '0.75rem', background: 'var(--admin-surface-bg,#fff)' }}>
          <div style={{ color: 'var(--admin-control-muted,#64748b)', fontSize: '0.72rem', fontWeight: 900, textTransform: 'uppercase', marginBottom: '0.45rem' }}>{groupKey}</div>
          {groupValue && typeof groupValue === 'object' && !Array.isArray(groupValue) ? (
            <div style={{ display: 'grid', gap: '0.35rem' }}>
              {Object.entries(groupValue).map(([key, value]) => (
                <div key={key} style={{ display: 'grid', gridTemplateColumns: '110px minmax(0, 1fr)', gap: '0.5rem', fontSize: '0.76rem' }}>
                  <div style={{ color: 'var(--admin-control-muted,#94a3b8)', fontWeight: 900 }}>{key}</div>
                  <div style={{ color: 'var(--admin-surface-fg,#111827)', fontWeight: 750, overflowWrap: 'anywhere' }}>{formatAuditMetadataValue(value)}</div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: 'var(--admin-surface-fg,#111827)', fontWeight: 800, fontSize: '0.78rem', overflowWrap: 'anywhere' }}>{formatAuditMetadataValue(groupValue)}</div>
          )}
        </div>
      ))}
    </div>
  );
}

function AuditActivityTab({ adminToken }) {
  const [logs, setLogs] = useState([]);
  const [adminUsers, setAdminUsers] = useState([]);
  const [filters, setFilters] = useState({
    dateFrom: '',
    dateTo: '',
    actor: '',
    action: '',
    success: '',
    query: '',
  });
  const [selectedLog, setSelectedLog] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [actorError, setActorError] = useState(false);
  const [exportNotice, setExportNotice] = useState(null);
  const readAudit = useRef(0);
  const [auditPage, setAuditPage] = useState(1);
  const [dateResetRevision, setDateResetRevision] = useState(0);
  const [auditPageSize, setAuditPageSize] = useState(10);

  const actorMap = adminUsers.reduce((acc, user) => {
    acc[user.id] = user;
    return acc;
  }, {});

  const loadAuditLogs = async () => {
    if (!adminToken) return;
    const read = ++readAudit.current;
    setLoading(true);
    setError('');
    setActorError(false);
    try {
      const rows = await fetchAllAdminRows('/api/admin/audit-logs', adminToken);
      if (rows.some(row => !row || typeof row.action !== 'string')) throw new Error('Invalid audit list.');
      if (read !== readAudit.current) return;
      setLogs(rows);
      try {
        const users = await backendRequest('/api/admin/users', adminToken);
        if (!Array.isArray(users) || users.some(user => !user?.id)) throw new Error('Invalid actor list.');
        if (read === readAudit.current) setAdminUsers(users);
      } catch {
        if (read === readAudit.current) setActorError(true);
      }
    } catch (err) {
      if (read === readAudit.current) setError(adminErrorText(err, 'Daftar audit belum dapat dimuat.'));
    } finally {
      if (read === readAudit.current) setLoading(false);
    }
  };

  useEffect(() => {
    void loadAuditLogs();
    return () => { readAudit.current += 1; };
  }, [adminToken]);

  const actionOptions = Array.from(new Set(logs.map(log => log.action).filter(Boolean))).sort();
  const actorOptions = Array.from(new Set(logs.map(log => log.actorId || 'system').filter(Boolean)));

  const filteredLogs = logs.filter((log) => {
    const createdDate = log.createdAt ? new Date(log.createdAt) : null;
    if (filters.dateFrom && createdDate && createdDate < new Date(dateAtJakartaBoundary(filters.dateFrom))) return false;
    if (filters.dateTo && createdDate && createdDate > new Date(dateAtJakartaBoundary(filters.dateTo,true))) return false;
    if (filters.actor) {
      const actorValue = log.actorId || 'system';
      if (actorValue !== filters.actor) return false;
    }
    if (filters.action && log.action !== filters.action) return false;
    if (filters.success && String(Boolean(log.success)) !== filters.success) return false;
    if (filters.query.trim()) {
      const haystack = [
        log.id,
        log.actorId,
        actorMap[log.actorId]?.email,
        actorMap[log.actorId]?.role,
        log.action,
        log.resource,
        log.ip,
        log.userAgent,
        log.metadata ? JSON.stringify(log.metadata) : '',
      ].filter(Boolean).join(' ').toLowerCase();
      if (!haystack.includes(filters.query.trim().toLowerCase())) return false;
    }
    return true;
  });

  const totals = filteredLogs.reduce((acc, log) => {
    acc.total += 1;
    if (log.success) acc.success += 1;
    else acc.failed += 1;
    const area = String(log.action || 'system').split('.')[0] || 'system';
    acc.areas[area] = (acc.areas[area] || 0) + 1;
    return acc;
  }, { total: 0, success: 0, failed: 0, areas: {} });
  const audit = localPageOf(filteredLogs, auditPage, auditPageSize);
  const { rows:paginatedLogs } = audit;

  useEffect(() => {
    if (auditPage !== audit.page) setAuditPage(audit.page);
  }, [auditPage, audit.page]);

  const handleFilterChange = (key, value) => {
    setFilters(prev => ({ ...prev, [key]: value }));
    setAuditPage(1);
  };

  const resetFilters = () => {
    setFilters({ dateFrom: '', dateTo: '', actor: '', action: '', success: '', query: '' });
    setDateResetRevision(value => value + 1);
    setAuditPage(1);
  };

  const exportFiltered = async () => {
    setExporting(true);
    setExportNotice(null);
    try {
      if (!filteredLogs.length) {
        setExportNotice(infoNotice('Tidak ada catatan audit untuk diekspor.'));
        return;
      }
      downloadSpreadsheet(`urbanmenphoto_audit_filtered_${reportDateStamp()}.xls`, filteredLogs, [
        ...AUDIT_EXPORT_COLUMNS,
        { key: 'actorEmail', label: 'Actor Email', value: row => actorMap[row.actorId]?.email || (row.actorId ? row.actorId : 'system/customer') },
        { key: 'actorRole', label: 'Actor Role', value: row => actorMap[row.actorId]?.role || (row.actorId ? '-' : 'system/customer') },
        { key: 'description', label: 'Readable Detail', value: row => describeAuditAction(row.action) },
      ]);
    } catch {
      setExportNotice(errorNotice('File catatan audit belum bisa disiapkan. Coba ekspor lagi.'));
    } finally {
      setExporting(false);
    }
  };

  const selectedActor = selectedLog ? actorMap[selectedLog.actorId] : null;
  const auditPaginationControls = filteredLogs.length > 0 && (
    <AdminPagination
      {...audit} rowCount={paginatedLogs.length} label="Halaman audit"
      onPageChange={setAuditPage}
      onPageSizeChange={(size) => {
        setAuditPageSize(size);
        setAuditPage(1);
      }}
    />
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="admin-ui-panel">
        <AdminPageHeader title="Audit" description="Aktivitas Admin, pelanggan, dan backend.">
          <Button type="button" variant="ghost" onClick={loadAuditLogs} disabled={loading}>Refresh</Button>
          <Button type="button" variant="outline" onClick={exportFiltered} disabled={exporting || loading || Boolean(error) || filteredLogs.length === 0}>
            {exporting ? 'Exporting…' : 'Export Filtered XLS'}
          </Button>
        </AdminPageHeader>
        <AdminNotice notice={error ? errorNotice(logs.length ? error + ' Daftar terakhir tetap tampil.' : error) : actorError
          ? errorNotice('Nama pelaku audit belum tersedia. Catatan tetap ditampilkan dengan ID pelaku.') : null}
          onAction={loadAuditLogs} busy={loading} />
        <AdminNotice notice={exportNotice} />
        <dl className="admin-ui-inline-counts">
          {[
            ['Cocok dengan filter', totals.total], ['Berhasil', totals.success], ['Gagal', totals.failed],
          ].map(([key,value]) => <div key={key}><dt>{key}</dt><dd>{loading || error ? '—' : value}</dd></div>)}
        </dl>

        <div className="admin-ui-audit-toolbar">
          <label className="admin-ui-audit-date-label"><span>Mulai (WIB)</span>
            <AdminDateField key={"start-"+dateResetRevision} aria-label="Audit mulai tanggal" value={filters.dateFrom} onChange={value => handleFilterChange('dateFrom', value)} />
          </label>
          <label className="admin-ui-audit-date-label"><span>Sampai (WIB)</span>
            <AdminDateField key={"end-"+dateResetRevision} aria-label="Audit sampai tanggal" value={filters.dateTo} onChange={value => handleFilterChange('dateTo', value)} />
          </label>
          <AdminNativeSelect aria-label="Pelaku audit" value={filters.actor} onChange={event => handleFilterChange('actor', event.target.value)} style={{ padding: '0.7rem 0.8rem', border: '1px solid var(--admin-control-stroke,#d1d5db)', borderRadius: '8px', background: 'var(--admin-input-bg,white)' }}>
            <option value="">Semua admin/operator</option>
            {actorOptions.map(actorId => {
              const user = actorMap[actorId];
              return <option key={actorId} value={actorId}>{actorId === 'system' ? 'System / customer' : `${user?.email || actorId} (${user?.role || 'admin'})`}</option>;
            })}
          </AdminNativeSelect>
          <AdminNativeSelect aria-label="Jenis aktivitas" value={filters.action} onChange={event => handleFilterChange('action', event.target.value)} style={{ padding: '0.7rem 0.8rem', border: '1px solid var(--admin-control-stroke,#d1d5db)', borderRadius: '8px', background: 'var(--admin-input-bg,white)' }}>
            <option value="">Semua event/action</option>
            {actionOptions.map(action => <option key={action} value={action}>{action}</option>)}
          </AdminNativeSelect>
          <AdminNativeSelect aria-label="Status aktivitas" value={filters.success} onChange={event => handleFilterChange('success', event.target.value)} style={{ padding: '0.7rem 0.8rem', border: '1px solid var(--admin-control-stroke,#d1d5db)', borderRadius: '8px', background: 'var(--admin-input-bg,white)' }}>
            <option value="">Semua status</option>
            <option value="true">Success</option>
            <option value="false">Failed</option>
          </AdminNativeSelect>
          <AdminInput aria-label="Cari audit" value={filters.query} onChange={event => handleFilterChange('query', event.target.value)} placeholder="Cari resource, IP, email..." style={{ padding: '0.7rem 0.8rem', border: '1px solid var(--admin-control-stroke,#d1d5db)', borderRadius: '8px' }} />
          <Button type="button" onClick={resetFilters} style={{ padding: '0.7rem 0.8rem', border: '1px solid var(--admin-control-stroke,#d1d5db)', borderRadius: '8px', background: 'var(--admin-surface-bg,white)', color: 'var(--admin-surface-fg,#111827)', cursor: 'pointer', fontWeight: 900 }}>
            Reset Filter
          </Button>
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: '4rem 2rem', border: '1px dashed var(--admin-control-stroke,#ced4da)', borderRadius: '8px', color: 'var(--admin-control-muted,#6c757d)' }}>Memuat audit logs...</div>
        ) : error ? null : filteredLogs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '4rem 2rem', border: '1px dashed var(--admin-control-stroke,#ced4da)', borderRadius: '8px', color: 'var(--admin-control-muted,#6c757d)' }}>Tidak ada audit log yang cocok dengan filter.</div>
        ) : (
          <>
            <div className="admin-audit-layout admin-ui-audit" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 360px', gap: '1rem', alignItems: 'start' }}>
              <div className="admin-ui-audit-rows">
                {paginatedLogs.map((log, index) => {
                  const actor = actorMap[log.actorId];
                  const isSelected = selectedLog?.id === log.id;
                  return (
                    <Button
                      key={log.id}
                      type="button"
                      aria-pressed={isSelected}
                      variant="ghost"
                      className="admin-audit-row h-auto whitespace-normal"
                      onClick={() => setSelectedLog(log)}
                    >
                      <div>
                        <div className="admin-audit-stamp">
                          <AdminNumberStamp index={index} slice={audit} />
                          <span style={{ color: 'var(--admin-surface-fg,#111827)', fontWeight: 900 }}>{formatDateTime(log.createdAt)}</span>
                        </div>
                        <div style={{ color: 'var(--admin-control-muted,#94a3b8)', fontSize: '0.74rem', fontWeight: 800, marginTop: '0.2rem' }}>{log.ip || '-'}</div>
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.35rem' }}>
                          <span style={{ padding: '0.2rem 0.5rem', borderRadius: '8px', fontSize: '0.72rem', fontWeight: 900, ...auditAreaStyle(log.action) }}>{String(log.action || 'system').split('.')[0]}</span>
                          <span style={{ color: 'var(--admin-surface-fg,#111827)', fontWeight: 900 }}>{log.action}</span>
                        </div>
                        <div style={{ color: 'var(--admin-control-muted,#475569)', fontSize: '0.86rem', fontWeight: 700, overflowWrap: 'anywhere' }}>{describeAuditAction(log.action)}</div>
                        <div style={{ color: 'var(--admin-control-muted,#94a3b8)', fontSize: '0.78rem', marginTop: '0.25rem', overflowWrap: 'anywhere' }}>
                          {actor?.email || log.actorId || 'System / customer'} · {log.resource || '-'}
                        </div>
                      </div>
                      <StatusBadge status={log.success ? 'success' : 'failed'} />
                    </Button>
                  );
                })}
              </div>

              <aside style={{ position: 'sticky', top: 0, border: '1px solid var(--admin-control-border,#e5e7eb)', borderRadius: '8px', background: 'var(--admin-surface-bg,#fff)', padding: '1rem' }}>
                {!selectedLog ? (
                  <div style={{ color: 'var(--admin-control-muted,#64748b)', textAlign: 'center', padding: '2rem 1rem', fontWeight: 800 }}>Pilih audit log untuk melihat detail.</div>
                ) : (
                  <div style={{ display: 'grid', gap: '0.85rem' }}>
                    <div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--admin-control-muted,#64748b)', fontWeight: 900, textTransform: 'uppercase' }}>Detail Perubahan</div>
                      <h3 style={{ margin: '0.3rem 0 0', color: 'var(--admin-surface-fg,#111827)', lineHeight: 1.25 }}>{describeAuditAction(selectedLog.action)}</h3>
                    </div>
                    {[
                      ['Event / Action', selectedLog.action],
                      ['Status', selectedLog.success ? 'Success' : 'Failed'],
                      ['Actor', selectedActor?.email || selectedLog.actorId || 'System / customer'],
                      ['Role', selectedActor?.role || (selectedLog.actorId ? '-' : 'system/customer')],
                      ['Resource', selectedLog.resource || '-'],
                      ['IP Address', selectedLog.ip || '-'],
                      ['Waktu', formatDateTime(selectedLog.createdAt)],
                      ['Audit ID', selectedLog.id],
                    ].map(([label, value]) => (
                      <div key={label} style={{ borderTop: '1px solid var(--admin-control-border,#f1f5f9)', paddingTop: '0.65rem' }}>
                        <div style={{ color: 'var(--admin-control-muted,#94a3b8)', fontSize: '0.74rem', fontWeight: 900, textTransform: 'uppercase', marginBottom: '0.25rem' }}>{label}</div>
                        <div style={{ color: 'var(--admin-surface-fg,#111827)', fontWeight: 800, overflowWrap: 'anywhere' }}>{value}</div>
                      </div>
                    ))}
                    <div style={{ borderTop: '1px solid var(--admin-control-border,#f1f5f9)', paddingTop: '0.65rem' }}>
                      <div style={{ color: 'var(--admin-control-muted,#94a3b8)', fontSize: '0.74rem', fontWeight: 900, textTransform: 'uppercase', marginBottom: '0.25rem' }}>User Agent</div>
                      <div style={{ color: 'var(--admin-control-muted,#475569)', fontSize: '0.78rem', lineHeight: 1.45, overflowWrap: 'anywhere' }}>{selectedLog.userAgent || '-'}</div>
                    </div>
                    <div style={{ borderTop: '1px solid var(--admin-control-border,#f1f5f9)', paddingTop: '0.65rem' }}>
                      <div style={{ color: 'var(--admin-control-muted,#94a3b8)', fontSize: '0.74rem', fontWeight: 900, textTransform: 'uppercase', marginBottom: '0.5rem' }}>Metadata / Field Changes</div>
                      <AuditMetadataDetails metadata={selectedLog.metadata} />
                    </div>
                  </div>
                )}
              </aside>
            </div>
            {auditPaginationControls}
          </>
        )}
      </div>
    </div>
  );
}

function BackendListTab({ title, description, endpoint, adminToken, columns, fixedPageSize, statusOptions, renderTable, downloadColumns, secondary = false }) {
  const [dataset, setDataset] = useState(null);
  const [query, setQuery] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [exportError, setExportError] = useState(null);
  const request = useRef(null);
  const retrySpec = useRef(null);
  const tableRegion = useRef(null);
  const defaultSize = fixedPageSize ?? 25;
  const rows = dataset?.rows ?? [];
  const filterKey = endpoint.includes('payments') ? 'status' : endpoint.includes('messages') ? 'channel' : 'status';

  const pageSpec = (page, size = dataset?.pageSize ?? defaultSize, filters = dataset?.filters) => ({
    page, size:fixedPageSize ?? size, filters: filters ?? { query:'', value:'' },
  });

  const loadRows = async (spec) => {
    if (!adminToken) return;
    const key = JSON.stringify(spec);
    if (request.current?.key === key) return;
    request.current?.controller.abort();
    const task = { key, controller:new AbortController() };
    request.current = task;
    retrySpec.current = spec;
    setLoading(true);
    setError('');
    setExportError('');
    const fetchPage = async (page) => {
      const params = new URLSearchParams({ page:String(page), pageSize:String(spec.size) });
      if (spec.filters.query) params.set('q', spec.filters.query);
      if (spec.filters.value) params.set(filterKey, spec.filters.value);
      const data = await backendRequest(`${endpoint}?${params}`, adminToken, { signal:task.controller.signal });
      const result = readAdminListPage(data, page, spec.size);
      // Do not silently accept a different effective size or slice away
      // records from a malformed server page.
      if (fixedPageSize && (result.pageSize !== fixedPageSize || result.rows.length > fixedPageSize)) {
        throw Object.assign(new Error('Invalid page size.'), { pageSizeMismatch:true });
      }
      return result;
    };

    try {
      let next = await fetchPage(spec.page);
      if (request.current !== task) return;
      if (next.backfillPage) {
        next = await fetchPage(next.backfillPage);
        if (request.current !== task) return;
        if (next.backfillPage) throw new Error('Daftar berubah. Muat ulang dari halaman pertama.');
      }
      setDataset({ ...next, filters:spec.filters });
      retrySpec.current = null;
    } catch (err) {
      if (request.current === task && !task.controller.signal.aborted) setError(err.pageSizeMismatch ? 'Ukuran halaman pembayaran tidak sesuai. Coba muat ulang.' : adminErrorText(err, 'Daftar catatan belum dapat dimuat.'));
    } finally {
      if (request.current === task) {
        request.current = null;
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void loadRows(pageSpec(1, defaultSize, { query:'', value:'' }));
    return () => {
      request.current?.controller.abort();
      request.current = null;
    };
  }, [endpoint, adminToken, fixedPageSize]);

  const navigatePage = (page, size = dataset?.pageSize ?? defaultSize) => {
    if (!dataset || request.current) return;
    if (dataset.legacyRows) {
      setDataset({ ...dataset, ...localPageOf(dataset.legacyRows, page, size) });
      setError('');
    } else {
      void loadRows(pageSpec(page,size));
    }
  };

  const applyFilters = () => loadRows(pageSpec(1, dataset?.pageSize ?? defaultSize, {
    query:query.trim(), value:filterValue.trim(),
  }));

  const exportCurrentList = async () => {
    if (!adminToken || !dataset) return;
    setExporting(true);
    setExportError('');
    try {
      const params = {};
      if (dataset.filters.query) params.q = dataset.filters.query;
      if (dataset.filters.value) params[filterKey] = dataset.filters.value;
      const exportRows = await fetchAllAdminRows(endpoint, adminToken, params);
      if (!exportRows.length) {
        setExportError(infoNotice('Tidak ada data untuk diekspor.'));
        return;
      }
      const exportColumns = downloadColumns || columns.map(column => ({
        key: column.key,
        label: column.label,
        value: (row) => {
          const value = row[column.key];
          if (column.key === 'amount') return value;
          if (String(column.key).toLowerCase().includes('at')) return formatDateTime(value);
          if (typeof value === 'boolean') return value ? 'yes' : 'no';
          return value;
        },
      }));
      const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      downloadSpreadsheet(`urbanmenphoto_${name || 'report'}_${reportDateStamp()}.xls`, exportRows, exportColumns);
    } catch (err) {
      setExportError(errorNotice(adminErrorText(err, 'File belum bisa disiapkan. Coba ekspor lagi.')));
    } finally {
      setExporting(false);
    }
  };

  const searchField = <AdminInput
    value={query}
    onChange={event => setQuery(event.target.value)}
    onKeyDown={event => { if (event.key === 'Enter') void applyFilters(); }}
    aria-label="Cari catatan" placeholder={renderTable ? "ID pembayaran atau ID sesi" : "Cari…"}
    className="admin-ui-input"
  />;

  return (
    <div className={renderTable ? "admin-ui-panel admin-payment-ledger" : "admin-ui-panel"}>
      <AdminPageHeader secondary={secondary} title={title} description={description}>
        <Button type="button" variant="outline" onClick={exportCurrentList} disabled={exporting || loading || !rows.length || Boolean(error)}>
          {exporting ? 'Mengekspor…' : 'Export XLS'}
        </Button>
      </AdminPageHeader>
      <div className={statusOptions ? 'admin-ui-data-toolbar admin-payment-filters' : 'admin-ui-data-toolbar'}>
          {statusOptions ? <label className="admin-payment-filter-field admin-payment-search">
            <span>Cari catatan</span>{searchField}
          </label> : searchField}
          {statusOptions ? <label className="admin-payment-filter-field admin-payment-status">
            <span>Status pembayaran</span>
            <AdminNativeSelect className="admin-ui-input" value={filterValue}
              onChange={event => setFilterValue(event.target.value)}>
              {statusOptions.map(([value,label]) => <option key={value} value={value}>{label}</option>)}
            </AdminNativeSelect>
          </label> : <AdminInput
            value={filterValue}
            onChange={(event) => setFilterValue(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') void applyFilters(); }}
            aria-label={`Filter ${filterKey}`} placeholder={`Filter ${filterKey}`}
            className="admin-ui-input"
          />}
          <Button type="button" variant="outline" onClick={applyFilters}>Terapkan</Button>
          <Button type="button" variant="ghost" onClick={() => loadRows(pageSpec(dataset?.page ?? 1))}>Refresh</Button>
      </div>

      <AdminNotice notice={error ? errorNotice((dataset ? 'Daftar terakhir tetap tampil. ' : '') + error) : null}
        busy={loading} onAction={() => loadRows(retrySpec.current ?? pageSpec(1))} />
      <AdminNotice notice={exportError} />
      {renderTable && dataset && !loading &&
        (dataset.filters.query !== query.trim() || dataset.filters.value !== filterValue) &&
        <p role="status" className="admin-payment-draft-note">Terapkan untuk memperbarui daftar dan ekspor.</p>}
      {loading && <p className="admin-ui-empty" role="status">{dataset ? 'Memuat halaman…' : 'Memuat data…'}</p>}

      {!loading && !error && rows.length === 0 && dataset && <p className="admin-ui-empty">
        {dataset.total === null ? 'Jumlah dan kelengkapan data belum bisa dipastikan.' : 'Belum ada data.'}
      </p>}
      {rows.length > 0 && (renderTable ? renderTable({ rows,dataset,tableRegion,loading }) :
        <div ref={tableRegion} className="admin-table-scroll admin-ui-table" role="region" tabIndex={0} aria-label="Daftar catatan" aria-busy={loading || undefined}>
          <Table bare style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <TableHeader>
              <TableRow style={{ borderBottom: '2px solid var(--admin-control-border,#e9ecef)', color: 'var(--admin-control-muted,#6c757d)', fontSize: '0.85rem', textTransform: 'uppercase' }}>
                <AdminNumberHead />
                {columns.map(col => <TableHead key={col.key} style={{ padding: '1rem 0.75rem' }}>{col.label}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, idx) => (
                <TableRow key={row.id || row.tokenHash || idx} style={{ borderBottom: '1px solid var(--admin-control-border,#f1f3f5)' }}>
                  <AdminNumberCell index={idx} slice={dataset} />
                  {columns.map(col => (
                    <TableCell key={col.key} style={{ padding: '1rem 0.75rem', color: 'var(--admin-surface-fg,#374151)', fontSize: '0.9rem', verticalAlign: 'top' }}>
                      {col.render ? col.render(row) : String(row[col.key] ?? '-')}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>)}
      {dataset && <AdminPagination {...dataset} rowCount={rows.length} label={`Halaman ${title.toLowerCase()}`} busy={loading}
        fallbackFocusRef={tableRegion} onPageChange={navigatePage}
        onPageSizeChange={fixedPageSize ? undefined : size => navigatePage(1,size)} />}
    </div>
  );
}

function PaymentsTab({ adminToken,active,visible,onOpenSession }) {
  const [selected,setSelected] = useState(null);
  const opener = useRef(null);
  const returnToSessionLink = useRef(false);
  useEffect(() => { if (!active) setSelected(null); },[active]);
  return <>
    <BackendListTab secondary title="Transaksi" description="Cek status dan nominal akhir. Buka Detail untuk melihat riwayat."
      endpoint="/api/admin/payments" fixedPageSize={10} statusOptions={adminPaymentStatuses} adminToken={adminToken}
      downloadColumns={adminPaymentExportColumns} renderTable={state =>
        <AdminPaymentsTable {...state} onDetail={(payment,button) => {
          opener.current = button;
          returnToSessionLink.current = false;
          setSelected(payment);
        }} />} />
    {visible && active && selected && <AdminPaymentDetails key={selected.id} payment={selected} adminToken={adminToken}
      focusSessionLink={returnToSessionLink.current} onOpenSession={row => {
        returnToSessionLink.current = onOpenSession(row);
        return returnToSessionLink.current;
      }} opener={opener} onClose={() => setSelected(null)} />}
  </>;
}

function PaymentsWorkspace({ adminToken,panel,onPanelChange,visible,onOpenSession }) {
  const [visited,setVisited] = useState(() => new Set([panel]));
  useEffect(() => {
    setVisited(current => current.has(panel) ? current : new Set([...current,panel]));
  },[panel]);
  return <section className="admin-ui-panel admin-payments-workspace">
    <AdminPageHeader title="Pembayaran" description="Lihat transaksi dan riwayat perubahannya di satu tempat." />
    <AdminTabs value={panel} onValueChange={onPanelChange}>
      <AdminTabsList aria-label="Tampilan pembayaran">
        <AdminTab value="transaksi">Transaksi</AdminTab>
        <AdminTab value="riwayat">Riwayat pembayaran</AdminTab>
      </AdminTabsList>
      <AdminTabPanel value="transaksi">
        {(panel === 'transaksi' || visited.has('transaksi')) && <PaymentsTab adminToken={adminToken} active={panel === 'transaksi'} visible={visible} onOpenSession={onOpenSession} />}
      </AdminTabPanel>
      <AdminTabPanel value="riwayat">
        {(panel === 'riwayat' || visited.has('riwayat')) && <TransactionTab adminToken={adminToken} />}
      </AdminTabPanel>
    </AdminTabs>
  </section>;
}

function AdminSessionDetailModal({ detail, loading, error, onClose, onRetry, opener, qrAdminToken }) {
  const session = detail?.session || {};
  let qrSession;
  if(qrAdminToken && !loading && !error && session.status==='finalized') {
    try { const candidate=sessionSupportModel({session,payments:[]},session.id,window.location.origin);
      if(candidate.gallery==='wifi-stored' && supportAvailability(candidate)==='active') qrSession=candidate;
    } catch { /* Missing or mismatched metadata is not proof of a Wi-Fi QR. */ }
  }
  const images = [
    session.animatedImage?.url,
    session.finalImage?.url,
    session.printImage?.url,
    ...(session.images || []),
  ].filter(Boolean);
  const payments = detail?.payments || [];
  const messages = detail?.messages || [];
  const auditLogs = detail?.auditLogs || [];

  return (
    <RegistryAdminDialog open title="Detail sesi" description={session.id || undefined}
      restoreFocusRef={opener} className="sm:max-w-[min(66rem,calc(100vw-1rem))]"
      onOpenChange={next => { if (!next) onClose(); }}>
        {loading ? (
          <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--admin-control-muted,#6c757d)' }}>Memuat detail...</div>
        ) : error ? (
          <AdminNotice notice={errorNotice(error)} onAction={onRetry} />
        ) : (
          <div style={{ display: 'grid', gap: '1.25rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.9rem' }}>
              {[
                ['Status', session.status],
                ['Created', formatDateTime(session.createdAt)],
                ['Expires', formatDateTime(session.expiresAt)],
                ['Download', session.downloadUrl],
              ].map(([label, value]) => (
                <div key={label} style={{ border: '1px solid var(--admin-control-border,#e9ecef)', borderRadius: '8px', padding: '0.9rem', background: 'var(--admin-control-secondary,#f8f9fa)' }}>
                  <div style={{ color: 'var(--admin-control-muted,#6c757d)', fontSize: '0.76rem', fontWeight: '900', textTransform: 'uppercase', marginBottom: '0.35rem' }}>{label}</div>
                  <div style={{ color: 'var(--admin-surface-fg,#111827)', fontWeight: '800', overflowWrap: 'anywhere' }}>{value || '-'}</div>
                </div>
              ))}
            </div>

            {qrSession && <section aria-label="QR galeri">
              <AdminIssuedGalleryQR key={qrSession.id} sessionId={qrSession.id} expiresAt={qrSession.expiresAt} adminToken={qrAdminToken}/>
            </section>}
            <section>
              <h3 style={{ margin: '0 0 0.75rem', color: 'var(--admin-surface-fg,#111)' }}>Media</h3>
              {images.length === 0 ? (
                <div style={{ padding: '1rem', borderRadius: '8px', border: '1px dashed var(--admin-control-stroke,#ced4da)', color: 'var(--admin-control-muted,#6c757d)' }}>Belum ada media.</div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '0.75rem' }}>
                  {images.map((url, index) => (
                    <a key={`${url}-${index}`} href={url} target="_blank" rel="noreferrer" style={{ display: 'block', border: '1px solid var(--admin-control-border,#e9ecef)', borderRadius: '8px', overflow: 'hidden', background: 'var(--admin-control-secondary,#f8f9fa)', textDecoration: 'none' }}>
                      <img src={url} alt={`Session media ${index + 1}`} style={{ width: '100%', aspectRatio: '4/3', objectFit: 'cover', display: 'block' }} />
                      <div style={{ padding: '0.5rem', color: 'var(--admin-surface-fg,#374151)', fontSize: '0.78rem', fontWeight: '800' }}>{url.includes('.gif') ? 'GIF' : `Image ${index + 1}`}</div>
                    </a>
                  ))}
                </div>
              )}
            </section>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 250px), 1fr))', gap: '1rem' }}>
              <DetailList title="Payments" rows={payments} columns={['provider', 'amount', 'status', 'createdAt']} />
              <DetailList title="Messages" rows={messages} columns={['channel', 'recipient', 'status', 'createdAt']} />
              <DetailList title="Activity" rows={auditLogs} columns={['action', 'success', 'createdAt']} />
            </div>
          </div>
        )}
    </RegistryAdminDialog>
  );
}

function DetailList({ title, rows, columns }) {
  return (
    <section style={{ border: '1px solid #e9ecef', borderRadius: '8px', padding: '1rem' }}>
      <h3 style={{ margin: '0 0 0.75rem', color: '#111' }}>{title}</h3>
      {rows.length === 0 ? (
        <div style={{ color: '#6c757d', fontSize: '0.9rem' }}>Belum ada data.</div>
      ) : (
        <div style={{ display: 'grid', gap: '0.65rem' }}>
          {rows.map((row, index) => (
            <div key={row.id || `${title}-${index}`} style={{ borderBottom: index === rows.length - 1 ? 'none' : '1px solid #f1f3f5', paddingBottom: '0.6rem' }}>
              {columns.map((column) => (
                <div key={column} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', fontSize: '0.84rem', marginBottom: '0.2rem' }}>
                  <span style={{ color: '#6c757d', fontWeight: '800' }}>{column}</span>
                  <span style={{ color: '#111827', fontWeight: '700', textAlign: 'right', overflowWrap: 'anywhere' }}>{formatDetailValue(row[column], column)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function formatDetailValue(value, column) {
  if (value == null || value === '') return '-';
  if (column === 'createdAt' || column === 'updatedAt') return formatDateTime(value);
  if (column === 'amount') return formatCurrency(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

const emptyVoucherForm = {
  code: '',
  name: '',
  type: 'fixed',
  value: '',
  minAmount: 0,
  maxDiscount: 0,
  usageLimit: 0,
  active: true,
  startsAt: '',
  endsAt: ''
};

const toDateInputValue = value => value ? getJakartaDate(value) : '';



const voucherStatus = (voucher) => {
  if (!voucher.active) return 'inactive';
  const now = new Date();
  if (voucher.startsAt && new Date(voucher.startsAt) > now) return 'scheduled';
  if (voucher.endsAt && new Date(voucher.endsAt) < now) return 'expired';
  if (voucher.usageLimit > 0 && voucher.usedCount >= voucher.usageLimit) return 'depleted';
  return 'active';
};

function AddVoucherModal({ isOpen, onClose, opener, form, updateForm, saveVoucher, saving, error, serverError, isEdit }) {
  if (!isOpen) return null;
  return (
    <AdminDialog labelId="admin-voucher-dialog-title" title={isEdit ? 'Edit Voucher' : 'Buat Voucher Baru'} opener={opener} onDismiss={onClose} dismissDisabled={saving}>
      <h2 id="admin-voucher-dialog-title">{isEdit ? 'Edit Voucher' : 'Buat Voucher Baru'}</h2>
      {error && <AdminStatus tone="negative">{error}</AdminStatus>}
      <AdminNotice notice={errorNotice(serverError)} />
      <form noValidate onSubmit={saveVoucher}>
        <fieldset disabled={saving} className="admin-ui-form-fields admin-ui-voucher-fields" aria-label="Rincian voucher">
          <label className="admin-ui-form-label">
            Kode Voucher
            <AdminInput name="code" data-admin-dialog-focus value={form.code} onChange={e => updateForm('code', e.target.value.toUpperCase())} placeholder="PROMO2026" required maxLength={32} className="admin-ui-input uppercase" />
          </label>

          <label className="admin-ui-form-label">
            Nama Voucher (Opsional)
            <AdminInput value={form.name} onChange={e => updateForm('name', e.target.value)} placeholder="Diskon Spesial" className="admin-ui-input" />
          </label>

          <div className="admin-ui-form-pair">
            <label className="admin-ui-form-label">
              Tipe Diskon
              <AdminNativeSelect value={form.type} onChange={e => updateForm('type', e.target.value)} className="admin-ui-input">
                <option value="fixed">Tunai (Rp)</option>
                <option value="percent">Diskon (%)</option>
              </AdminNativeSelect>
            </label>
            <label className="admin-ui-form-label">
              Nilai
              <AdminInput name="value" type="number" min="1" step="1" max={form.type === 'percent' ? "100" : undefined} value={form.value} onChange={e => updateForm('value', e.target.value)} placeholder={form.type === 'percent' ? '10' : '5000'} required className="admin-ui-input" />
            </label>
          </div>

          <div className="admin-ui-form-pair">
            <label className="admin-ui-form-label">
              Mulai (WIB, opsional)
              <AdminDateField aria-label="Mulai berlaku (WIB)" value={form.startsAt} max={form.endsAt || undefined} onChange={value => updateForm('startsAt', value)} />
            </label>
            <label className="admin-ui-form-label">
              Berakhir (WIB, opsional)
              <AdminDateField aria-label="Berakhir (WIB)" value={form.endsAt} min={form.startsAt || undefined} onChange={value => updateForm('endsAt', value)} />
            </label>
          </div>

          <div className="admin-ui-form-pair">
            <label className="admin-ui-form-label">
              Kuota pemakaian
              <AdminInput name="usageLimit" type="number" min="0" step="1" aria-describedby="voucher-usage-help" value={form.usageLimit} onChange={e => updateForm('usageLimit', e.target.value)} placeholder="0" className="admin-ui-input" />
              <small id="voucher-usage-help">0 atau kosong berarti tanpa batas.</small>
            </label>
            <label className="admin-ui-form-checkbox">
              <AdminInput type="checkbox" checked={form.active} onChange={e => updateForm('active', e.target.checked)} />
              Aktif
            </label>
          </div>

        </fieldset>
        <div className="admin-ui-actions admin-ui-actions-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Batal</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan Voucher'}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

function VoucherSettingsTab({ adminToken }) {
  const [vouchers, setVouchers] = useState([]);
  const dialogOpener = useRef(null);
  const [activeTab, setActiveTab] = useState('tunai'); // 'tunai' | 'diskon'
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [form, setForm] = useState(emptyVoucherForm);
  const [editingId, setEditingId] = useState('');

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const voucherSaving = useRef(false);
  const [listFailed, setListFailed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const voucherDeleteOpener = useRef(null);
  const [deleteVoucherChoice, setDeleteVoucherChoice] = useState(null);
  const [deleteVoucherError, setDeleteVoucherError] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [serverError, setServerError] = useState('');
  const [partialDelete, setPartialDelete] = useState(false);
  const readVersion = useRef(0);

  const loadVouchers = async () => {
    if (!adminToken) return;
    const version = ++readVersion.current;
    setLoading(true);
    setListFailed(false);
    try {
      const data = await backendRequest('/api/admin/vouchers', adminToken);
      if (!Array.isArray(data) || data.some(v => typeof v?.id !== 'string' || typeof v?.code !== 'string')) throw new Error('Invalid catalog.');
      if (version !== readVersion.current) return;
      setVouchers(data);
      const ids = new Set(data.map(v => v.id));
      setSelectedIds(current => new Set([...current].filter(id => ids.has(id))));
    } catch {
      if (version === readVersion.current) setListFailed(true);
    } finally {
      if (version === readVersion.current) setLoading(false);
    }
  };

  useEffect(() => { void loadVouchers(); return () => { readVersion.current += 1; }; }, [adminToken]);

  const filteredVouchers = vouchers.filter(v => activeTab === 'tunai' ? v.type === 'fixed' : v.type === 'percent');
  const isAllSelected = filteredVouchers.length > 0 && filteredVouchers.every(v => selectedIds.has(v.id));

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredVouchers.map(v => v.id)));
    }
  };

  const toggleSelect = (id) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const resetForm = () => {
    setForm(emptyVoucherForm);
    setEditingId('');
  };

  const openModalNew = () => {
    resetForm();
    updateForm('type', activeTab === 'tunai' ? 'fixed' : 'percent');
    setIsModalOpen(true);
    setError('');
    setServerError('');
  };

  const openModalEdit = (voucher) => {
    setEditingId(voucher.id);
    setForm({
      id: voucher.id,
      code: voucher.code || '',
      name: voucher.name || '',
      type: voucher.type || 'fixed',
      value: String(voucher.value || ''),
      minAmount: String(voucher.minAmount || ''),
      maxDiscount: String(voucher.maxDiscount || ''),
      usageLimit: String(voucher.usageLimit || ''),
      active: Boolean(voucher.active),
      startsAt: toDateInputValue(voucher.startsAt),
      endsAt: toDateInputValue(voucher.endsAt),
    });
    setIsModalOpen(true);
    setError('');
    setServerError('');
  };

  const updateForm = (key, value) => {
    setForm(prev => ({ ...prev, [key]: value }));
  };

  const saveVoucher = async (event) => {
    event.preventDefault();
    if (!adminToken || voucherSaving.current) return;
    // An optional date with an invalid display draft must not become an open-ended date.
    const invalidDate = event.currentTarget.querySelector('.admin-shadcn-date-input:invalid');
    if (invalidDate) {
      setError(invalidDate.getAttribute('aria-label') + ': ' + invalidDate.validationMessage);
      invalidDate.focus();
      return;
    }
    let payload;
    try { payload = manualVoucherPayload(form); }
    catch (cause) { setError(cause.message); return; }
    // A browser can represent an incomplete number ('-' or 'e') with an empty
    // value. Do not silently turn that into an unlimited optional quota.
    const invalidNumber = Array.from(event.currentTarget.querySelectorAll('input[type="number"]')).find(input => input.validity.badInput);
    if (invalidNumber) { setError('Masukkan angka yang valid.'); invalidNumber.focus(); return; }
    voucherSaving.current = true;
    setSaving(true);
    setError('');
    setServerError('');
    setMessage('');
    try {
      const endpoint = editingId ? `/api/admin/vouchers/${editingId}` : '/api/admin/vouchers';
      const saved = await backendRequest(endpoint, adminToken, {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      if (!voucherSaveMatches(saved,payload) || (editingId && saved.id !== editingId) ||
          (!editingId && vouchers.some(v => v.id === saved.id))) throw new Error('Unconfirmed voucher.');
      setActiveTab(saved.type === 'percent' ? 'diskon' : 'tunai');
      setSelectedIds(new Set());
      setVouchers(prev => {
        const exists = prev.some(item => item.id === saved.id);
        return exists ? prev.map(item => item.id === saved.id ? saved : item) : [saved, ...prev];
      });
      setMessage(`Voucher ${saved.code} berhasil disimpan.`);
      setIsModalOpen(false);
      resetForm();
    } catch (err) {
      setServerError(err.status === 409 ? 'Kode voucher sudah digunakan. Pilih kode lain.'
        : adminErrorText(err, 'Penyimpanan voucher belum terkonfirmasi. Isian tetap ada. Periksa daftar sebelum mencoba lagi.'));
    } finally {
      voucherSaving.current = false;
      setSaving(false);
    }
  };

  const proposeVoucherDelete = (opener, voucher = null) => {
    const ids = voucher ? [voucher.id] : Array.from(selectedIds);
    if (!ids.length || !adminToken || deletingRef.current) return;
    voucherDeleteOpener.current = opener;
    setDeleteVoucherError('');
    setPartialDelete(false);
    setMessage('');
    setDeleteVoucherChoice({ids,voucher});
  };

  const confirmVoucherDelete = async () => {
    if (!deleteVoucherChoice || !adminToken || deletingRef.current) return;
    const {ids,voucher} = deleteVoucherChoice;
    deletingRef.current = true;
    setDeleting(true);
    setDeleteVoucherError('');
    try {
      if (voucher) await backendRequest(`/api/admin/vouchers/${encodeURIComponent(voucher.id)}`, adminToken, { method:'DELETE', expectedStatus:204 });
      else {
        const receipt = await backendRequest('/api/admin/vouchers/bulk-delete', adminToken, {
          method:'POST', body:JSON.stringify({ ids }),
        });
        if (receipt?.deleted !== ids.length) {
          setPartialDelete(true);
          setDeleteVoucherError('Penghapusan semua voucher belum terkonfirmasi. Tutup dialog dan periksa daftar terbaru.');
          await loadVouchers();
          return;
        }
      }
      const removed = new Set(ids);
      setVouchers(previous => previous.filter(item => !removed.has(item.id)));
      setSelectedIds(previous => new Set([...previous].filter(id => !removed.has(id))));
      setMessage(voucher ? 'Voucher berhasil dihapus.' : 'Voucher terpilih berhasil dihapus.');
      setDeleteVoucherChoice(null);
    } catch (err) {
      setDeleteVoucherError(adminErrorText(err, 'Penghapusan voucher belum terkonfirmasi. Periksa daftar sebelum mencoba lagi.'));
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  return (
    <section className="admin-ui-panel admin-ui-vouchers">
      {deleteVoucherChoice && <AdminConfirm title={deleteVoucherChoice.voucher
        ? 'Hapus voucher ' + deleteVoucherChoice.voucher.code + '?' : 'Hapus voucher terpilih?'}
        description={deleteVoucherChoice.voucher ? 'Voucher ini tidak bisa digunakan setelah dihapus.' : `${deleteVoucherChoice.ids.length} voucher akan dihapus.`}
        opener={voucherDeleteOpener} pending={deleting} confirmDisabled={partialDelete} error={deleteVoucherError}
        onClose={() => setDeleteVoucherChoice(null)} onConfirm={confirmVoucherDelete} />}
      <AddVoucherModal
        isOpen={isModalOpen}
        opener={dialogOpener}
        onClose={() => setIsModalOpen(false)}
        form={form}
        updateForm={updateForm}
        saveVoucher={saveVoucher}
        saving={saving}
        error={error} serverError={serverError}
        isEdit={!!editingId}
      />

      <AdminPageHeader title="Voucher" description="Buat atau edit kode secara manual. Impor berkas belum tersedia.">
        <Button type="button" onClick={event => { dialogOpener.current = event.currentTarget; openModalNew(); }}>
          Buat Voucher {activeTab === 'tunai' ? 'Tunai' : 'Diskon'}
        </Button>
      </AdminPageHeader>
      <AdminNotice notice={listFailed ? errorNotice(vouchers.length ? 'Daftar voucher terbaru belum tersedia. Daftar terakhir tetap tampil.' : 'Daftar voucher belum dapat dimuat.') : null}
        onAction={loadVouchers} actionLabel="Muat ulang daftar voucher" busy={loading} />
      <AdminNotice notice={isModalOpen || deleteVoucherChoice ? null : message ? successNotice(message)
        : {...errorNotice(deleteVoucherError || serverError), announce:false}} />

      <div className="admin-ui-voucher-toolbar">
        <div className="admin-ui-segment" role="group" aria-label="Jenis voucher">
          <Button type="button" variant="ghost" aria-pressed={activeTab === 'tunai'} onClick={() => { setActiveTab('tunai'); setSelectedIds(new Set()); }}>
            Voucher Tunai {!loading && !listFailed && <span>{vouchers.filter(v => v.type === 'fixed').length}</span>}
          </Button>
          <Button type="button" variant="ghost" aria-pressed={activeTab === 'diskon'} onClick={() => { setActiveTab('diskon'); setSelectedIds(new Set()); }}>
            Voucher Diskon {!loading && !listFailed && <span>{vouchers.filter(v => v.type === 'percent').length}</span>}
          </Button>
        </div>
        <div className="admin-ui-actions">
          {selectedIds.size > 0 && <Button type="button" variant="outline" className="admin-ui-danger"
            onClick={event => proposeVoucherDelete(event.currentTarget)} disabled={deleting}>{deleting ? 'Menghapus…' : `Hapus Terpilih (${selectedIds.size})`}</Button>}
        </div>
      </div>

      <div>
        <div className="admin-table-scroll admin-ui-table" role="region" tabIndex={0} aria-label="Daftar voucher">
          <Table bare style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '800px' }}>
            <TableHeader style={{ background: 'var(--admin-layout-sidebar,#f9fafb)', borderBottom: '1px solid var(--admin-control-border,#e5e7eb)' }}>
              <TableRow>
                <AdminNumberHead />
                <TableHead style={{ padding: '1rem', width: '40px' }}>
                  <AdminInput type="checkbox" aria-label="Pilih semua voucher yang ditampilkan" checked={isAllSelected} onChange={toggleSelectAll} style={{ cursor: 'pointer' }} />
                </TableHead>
                <TableHead style={{ padding: '1rem', color: 'var(--admin-control-muted,#4b5563)', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Kode</TableHead>
                <TableHead style={{ padding: '1rem', color: 'var(--admin-control-muted,#4b5563)', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Nilai</TableHead>
                <TableHead style={{ padding: '1rem', color: 'var(--admin-control-muted,#4b5563)', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Ketersediaan</TableHead>
                <TableHead style={{ padding: '1rem', color: 'var(--admin-control-muted,#4b5563)', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Masa Berlaku</TableHead>
                <TableHead style={{ padding: '1rem', color: 'var(--admin-control-muted,#4b5563)', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Status</TableHead>
                <TableHead style={{ padding: '1rem', color: 'var(--admin-control-muted,#4b5563)', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Pembuat</TableHead>
                <TableHead style={{ padding: '1rem', color: 'var(--admin-control-muted,#4b5563)', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', textAlign: 'right' }}>Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={9} style={{ padding: '2rem', textAlign: 'center', color: 'var(--admin-control-muted,#6b7280)' }}>Memuat data...</TableCell></TableRow>
              ) : listFailed && !vouchers.length ? null : filteredVouchers.length === 0 ? (
                <TableRow><TableCell colSpan={9} style={{ padding: '3rem', textAlign: 'center', color: 'var(--admin-control-muted,#9ca3af)' }}>Tidak ada data voucher.</TableCell></TableRow>
              ) : (
                filteredVouchers.map((v, index) => (
                  <TableRow key={v.id} style={{ borderBottom: '1px solid var(--admin-control-border,#f3f4f6)', background: selectedIds.has(v.id) ? 'var(--admin-success-bg,#f0fdf4)' : 'transparent' }}>
                    <AdminNumberCell index={index} />
                    <TableCell style={{ padding: '1rem' }}>
                      <AdminInput type="checkbox" aria-label={`Pilih voucher ${v.code}`} checked={selectedIds.has(v.id)} onChange={() => toggleSelect(v.id)} style={{ cursor: 'pointer' }} />
                    </TableCell>
                    <TableCell style={{ padding: '1rem', fontWeight: 600, color: 'var(--admin-surface-fg,#111827)' }}>{v.code}</TableCell>
                    <TableCell style={{ padding: '1rem', color: 'var(--admin-control-muted,#4b5563)', fontWeight: 500 }}>{v.type === 'percent' ? `${v.value}%` : formatCurrency(v.value)}</TableCell>
                    <TableCell style={{ padding: '1rem', color: 'var(--admin-control-muted,#4b5563)' }}>{v.usageLimit ? `${v.usedCount || 0} / ${v.usageLimit}` : 'Tidak terbatas'}</TableCell>
                    <TableCell style={{ padding: '1rem', color: 'var(--admin-control-muted,#4b5563)', fontSize: '0.85rem' }}>
                      {v.startsAt ? new Date(v.startsAt).toLocaleDateString('id-ID', { timeZone:'Asia/Jakarta' }) : '-'} s/d {v.endsAt ? new Date(v.endsAt).toLocaleDateString('id-ID', { timeZone:'Asia/Jakarta' }) : '-'}
                    </TableCell>
                    <TableCell style={{ padding: '1rem' }}>
                      <StatusBadge status={voucherStatus(v)} />
                    </TableCell>
                    <TableCell style={{ padding: '1rem', color: 'var(--admin-control-muted,#4b5563)', fontSize: '0.85rem' }}>
                      {v.createdBy || '-'}
                    </TableCell>
                    <TableCell style={{ padding: '1rem', textAlign: 'right' }}>
                      <Button onClick={event => { dialogOpener.current = event.currentTarget; openModalEdit(v); }} style={{ padding: '0.4rem 0.75rem', background: 'none', border: '1px solid var(--admin-control-border,#e5e7eb)', borderRadius: '8px', color: 'var(--admin-surface-fg,#374151)', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', marginRight: '0.5rem' }}>Edit</Button>
                      <Button onClick={event => proposeVoucherDelete(event.currentTarget, v)} style={{ padding: '0.4rem 0.75rem', background: 'none', border: '1px solid var(--admin-error-line,#fee2e2)', borderRadius: '8px', color: 'var(--admin-control-danger,#dc2626)', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}>Hapus</Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        {!loading && !listFailed && <p className="admin-ui-table-summary">{filteredVouchers.length} voucher</p>}
      </div>
    </section>
  );
}


function AdminUsersTab({ adminToken }) {
  const [users, setUsers] = useState([]);
  const dialogOpener = useRef(null);
  const [form, setForm] = useState({ email: '', password: '', role: 'staff' });
  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({ password: '', role: 'staff' });
  const [deletingUser, setDeletingUser] = useState(null);
  const [modalMode, setModalMode] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const writing = useRef(false);
  const readRevision = useRef(0);
  const [successMessage, setSuccessMessage] = useState('');

  const loadUsers = async () => {
    if (!adminToken) return;
    const read = ++readRevision.current;
    setLoading(true);
    setLoadError('');
    try {
      const data = await backendRequest('/api/admin/users', adminToken);
      if (!Array.isArray(data) || data.some(user => typeof user?.id !== 'string' || typeof user?.email !== 'string' || !['owner','staff'].includes(user?.role))) throw new Error('Invalid users.');
      if (readRevision.current === read) setUsers(data);
    } catch (err) {
      if (readRevision.current === read) setLoadError(adminErrorText(err, 'Daftar tim belum dapat dimuat.'));
    } finally {
      if (readRevision.current === read) setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
    return () => { readRevision.current += 1; };
  }, [adminToken]);

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm(prev => ({ ...prev, [name]: value }));
  };

  const openCreateModal = () => {
    setForm({ email: '', password: '', role: 'staff' });
    setEditingUser(null);
    setDeletingUser(null);
    setModalMode('create');
    setError('');
    setSuccessMessage('');
  };

  const startEditUser = (user) => {
    setEditingUser(user);
    setEditForm({ password: '', role: user.role || 'staff' });
    setDeletingUser(null);
    setModalMode('edit');
    setError('');
    setSuccessMessage('');
  };

  const startDeleteUser = (user) => {
    setDeletingUser(user);
    setEditingUser(null);
    setModalMode('delete');
    setError('');
    setSuccessMessage('');
  };

  const closeUserModal = () => {
    if (writing.current) return;
    setModalMode(null);
    setEditingUser(null);
    setDeletingUser(null);
    setEditForm({ password: '', role: 'staff' });
    setForm({ email: '', password: '', role: 'staff' });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (writing.current) return;
    writing.current = true;
    setSaving(true);
    setError('');
    setSuccessMessage('');
    try {
      const saved = await backendRequest('/api/admin/users', adminToken, {
        method: 'POST', expectedStatus:201,
        body: JSON.stringify({
          email: form.email,
          password: form.password,
          role: form.role,
        }),
      });
      if (!saved?.id || saved.email !== form.email.trim().toLowerCase() || saved.role !== form.role || users.some(user => user.id === saved.id)) throw new Error('Unconfirmed user.');
      setUsers(prev => [...prev,saved]);
      setForm({ email: '', password: '', role: 'staff' });
      setSuccessMessage('Akun Admin berhasil ditambahkan.');
      setModalMode(null);
      await loadUsers();
    } catch (err) {
      setError(err.status === 409 ? 'Email ini sudah terdaftar. Periksa akun yang ada sebelum mencoba lagi.'
        : adminErrorText(err, 'Penambahan akun belum terkonfirmasi. Isian tetap ada. Periksa daftar sebelum mencoba lagi.'));
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  const handleUpdateUser = async (event) => {
    event.preventDefault();
    if (!editingUser || writing.current) return;
    writing.current = true;
    setUpdating(true);
    setError('');
    setSuccessMessage('');
    try {
      const body = { role: editForm.role };
      if (editForm.password.trim()) {
        body.password = editForm.password;
      }
      const saved = await backendRequest(`/api/admin/users/${encodeURIComponent(editingUser.id)}`, adminToken, {
        method: 'PATCH', expectedStatus:200,
        body: JSON.stringify(body),
      });
      if (saved?.id !== editingUser.id || saved.email !== editingUser.email || saved.role !== body.role) throw new Error('Unconfirmed user.');
      setUsers(prev => prev.map(user => user.id === saved.id ? saved : user));
      setSuccessMessage('Perubahan akun Admin dikonfirmasi server.');
      setModalMode(null);
      setEditingUser(null);
      setEditForm({ password: '', role: 'staff' });
      await loadUsers();
    } catch (err) {
      setError(adminErrorText(err, 'Perubahan akun belum terkonfirmasi. Isian tetap ada.'));
    } finally {
      writing.current = false;
      setUpdating(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deletingUser || writing.current) return;
    writing.current = true;
    setDeleting(true);
    setError('');
    setSuccessMessage('');
    try {
      await backendRequest(`/api/admin/users/${encodeURIComponent(deletingUser.id)}`, adminToken, { method:'DELETE', expectedStatus:204 });
      setUsers(prev => prev.filter(user => user.id !== deletingUser.id));
      setSuccessMessage('Akun Admin berhasil dihapus.');
      setModalMode(null);
      setDeletingUser(null);
      await loadUsers();
    } catch (err) {
      setError(adminErrorText(err, 'Penghapusan akun belum terkonfirmasi. Periksa daftar sebelum mencoba lagi.'));
    } finally {
      writing.current = false;
      setDeleting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div className="admin-ui-panel">
        <AdminPageHeader title="Tim" description="Akun Owner dan Staf yang tersimpan di backend.">
          <Button type="button" variant="ghost" onClick={loadUsers} disabled={loading}>Refresh</Button>
          <Button type="button" onClick={event => { dialogOpener.current = event.currentTarget; openCreateModal(); }}>Tambah User</Button>
        </AdminPageHeader>

        <AdminNotice notice={!modalMode && error ? {...errorNotice(error), announce:false} : successNotice(successMessage)} />
        <AdminNotice notice={loadError ? errorNotice(users.length ? loadError + ' Daftar terakhir tetap tampil.' : loadError) : null}
          onAction={loadUsers} busy={loading} />

        {loading ? (
          <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--admin-control-muted,#6c757d)' }}>Memuat user...</div>
         ) : !users.length ? (
          loadError ? null : <p className="admin-ui-empty" role="status">Belum ada anggota tim.</p>
        ) : (
          <div className="admin-table-scroll admin-ui-table" role="region" tabIndex={0} aria-label="Daftar anggota tim">
            <Table bare style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <TableHeader>
                <TableRow style={{ borderBottom: '2px solid var(--admin-control-border,#e9ecef)', color: 'var(--admin-control-muted,#6c757d)', fontSize: '0.85rem', textTransform: 'uppercase' }}>
                  <AdminNumberHead />
                  <TableHead style={{ padding: '1rem 0.75rem' }}>User ID</TableHead>
                  <TableHead style={{ padding: '1rem 0.75rem' }}>Email</TableHead>
                  <TableHead style={{ padding: '1rem 0.75rem' }}>Role</TableHead>
                  <TableHead style={{ padding: '1rem 0.75rem' }}>Created</TableHead>
                  <TableHead style={{ padding: '1rem 0.75rem' }}>Updated</TableHead>
                  <TableHead style={{ padding: '1rem 0.75rem', textAlign: 'right' }}>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user, index) => (
                  <TableRow key={user.id} style={{ borderBottom: '1px solid var(--admin-control-border,#f1f3f5)' }}>
                    <AdminNumberCell index={index} />
                    <TableCell style={{ padding: '1rem 0.75rem', fontFamily: 'monospace', fontSize: '0.85rem' }}>{user.id}</TableCell>
                    <TableCell style={{ padding: '1rem 0.75rem', color: 'var(--admin-surface-fg,#111)', fontWeight: 'bold' }}>{user.email}</TableCell>
                    <TableCell style={{ padding: '1rem 0.75rem' }}>
                      <span style={{ padding: '0.25rem 0.6rem', borderRadius: '8px', background: user.role === 'owner' ? 'var(--admin-info-bg,#dbeafe)' : 'var(--admin-control-secondary,#f3f4f6)', color: user.role === 'owner' ? 'var(--admin-info-text,#1d4ed8)' : 'var(--admin-surface-fg,#374151)', fontWeight: 'bold', fontSize: '0.8rem' }}>
                        {user.role}
                      </span>
                    </TableCell>
                    <TableCell style={{ padding: '1rem 0.75rem', color: 'var(--admin-control-muted,#6c757d)' }}>{formatDateTime(user.createdAt)}</TableCell>
                    <TableCell style={{ padding: '1rem 0.75rem', color: 'var(--admin-control-muted,#6c757d)' }}>{formatDateTime(user.updatedAt)}</TableCell>
                    <TableCell style={{ padding: '1rem 0.75rem', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.5rem' }}>
                        <Button
                          type="button"
                          onClick={event => { dialogOpener.current = event.currentTarget; startEditUser(user); }}
                          style={{ padding: '0.45rem 0.75rem', borderRadius: '7px', border: '1px solid var(--admin-info-line,#bfdbfe)', background: 'var(--admin-info-bg,#eff6ff)', color: 'var(--admin-info-text,#1d4ed8)', cursor: 'pointer', fontWeight: 'bold' }}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          onClick={event => { dialogOpener.current = event.currentTarget; startDeleteUser(user); }}
                          style={{ padding: '0.45rem 0.75rem', borderRadius: '7px', border: '1px solid var(--admin-error-line,#fecaca)', background: 'var(--admin-error-bg,#fee2e2)', color: 'var(--admin-control-danger,#dc2626)', cursor: 'pointer', fontWeight: 'bold' }}
                        >
                          Delete
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {modalMode && (
        <AdminDialog key={modalMode} labelId="admin-team-dialog-title" title={modalMode === 'create' ? 'Tambah Admin User' : modalMode === 'edit' ? 'Edit Admin User' : 'Hapus Admin User'} opener={dialogOpener}
          onDismiss={closeUserModal} dismissDisabled={saving || updating || deleting}>
            {modalMode === 'create' && (
              <form onSubmit={handleSubmit}>
                <div style={{ marginBottom: '1.25rem' }}>
                  <h2 id="admin-team-dialog-title">Tambah Admin User</h2>
                  <p style={{ margin: '0.35rem 0 0', color: 'var(--admin-control-muted,#6c757d)', fontSize: '0.9rem' }}>Buat akun owner atau staff baru.</p>
                </div>

                <fieldset className="admin-ui-form-fields" disabled={saving}>
                  <div>
                    <label htmlFor="admin-team-email" style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.85rem' }}>Email</label>
                    <AdminInput id="admin-team-email" data-admin-dialog-focus
                      type="email"
                      name="email"
                      value={form.email}
                      onChange={handleChange}
                      placeholder="staff@urbanmenphoto.com"
                      required
                      className="admin-ui-input w-full"
                    />
                  </div>
                  <div>
                    <label htmlFor="admin-team-password" style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.85rem' }}>Password</label>
                    <AdminInput id="admin-team-password"
                      type="password"
                      name="password"
                      value={form.password}
                      onChange={handleChange}
                      placeholder="Minimal 10 karakter"
                      minLength={10}
                      required
                      className="admin-ui-input w-full"
                    />
                  </div>
                  <div>
                    <label htmlFor="admin-team-role" style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.85rem' }}>Role</label>
                    <AdminNativeSelect id="admin-team-role"
                      name="role"
                      value={form.role}
                      onChange={handleChange}
                      className="admin-ui-input w-full"
                    >
                      <option value="staff">Staff</option>
                      <option value="owner">Owner</option>
                    </AdminNativeSelect>
                  </div>
                </fieldset>

                <AdminNotice notice={errorNotice(error)} />

                <div className="admin-ui-actions admin-ui-actions-end mt-4">
                  <Button type="button" onClick={closeUserModal} disabled={saving} variant="outline">
                    Batal
                  </Button>
                  <Button type="submit" disabled={saving}>
                    {saving ? 'Menyimpan...' : 'Tambah User'}
                  </Button>
                </div>
              </form>
            )}

            {modalMode === 'edit' && editingUser && (
              <form onSubmit={handleUpdateUser}>
                <div style={{ marginBottom: '1.25rem' }}>
                  <h2 id="admin-team-dialog-title">Edit User</h2>
                  <p style={{ margin: '0.35rem 0 0', color: 'var(--admin-control-muted,#6c757d)', fontSize: '0.9rem' }}>{editingUser.email}</p>
                </div>

                <fieldset className="admin-ui-form-fields" disabled={updating}>
                  <div>
                    <label htmlFor="admin-team-next-password" style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.85rem' }}>Password Baru</label>
                    <AdminInput id="admin-team-next-password" data-admin-dialog-focus
                      type="password"
                      value={editForm.password}
                      onChange={(event) => setEditForm(prev => ({ ...prev, password: event.target.value }))}
                      placeholder="Kosongkan jika tidak diganti"
                      minLength={editForm.password ? 10 : undefined}
                      className="admin-ui-input w-full"
                    />
                  </div>
                  <div>
                    <label htmlFor="admin-team-edit-role" style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 'bold', color: 'var(--admin-surface-fg,#495057)', fontSize: '0.85rem' }}>Role</label>
                    <AdminNativeSelect id="admin-team-edit-role"
                      value={editForm.role}
                      onChange={(event) => setEditForm(prev => ({ ...prev, role: event.target.value }))}
                      className="admin-ui-input w-full"
                    >
                      <option value="staff">Staff</option>
                      <option value="owner">Owner</option>
                    </AdminNativeSelect>
                  </div>
                </fieldset>

                <AdminNotice notice={errorNotice(error)} />

                <div className="admin-ui-actions admin-ui-actions-end mt-4">
                  <Button type="button" onClick={closeUserModal} disabled={updating} variant="outline">
                    Batal
                  </Button>
                  <Button type="submit" disabled={updating}>
                    {updating ? 'Menyimpan...' : 'Simpan Edit'}
                  </Button>
                </div>
              </form>
            )}

            {modalMode === 'delete' && deletingUser && (
              <div>
                <div style={{ marginBottom: '1.25rem' }}>
                  <h2 id="admin-team-dialog-title">Delete User</h2>
                  <p style={{ margin: '0.35rem 0 0', color: 'var(--admin-control-muted,#6c757d)', fontSize: '0.9rem' }}>
                    Hapus admin user <strong>{deletingUser.email}</strong>? Tindakan ini tidak bisa dibatalkan.
                  </p>
                </div>

                <AdminNotice notice={errorNotice(error)} />

                <div className="admin-ui-actions admin-ui-actions-end mt-4">
                  <Button type="button" data-admin-dialog-focus onClick={closeUserModal} variant="outline" disabled={deleting}>
                    Batal
                  </Button>
                  <Button type="button" onClick={handleDeleteUser} variant="outline" className="admin-ui-danger" disabled={deleting}>
                    {deleting ? 'Menghapus…' : 'Delete User'}
                  </Button>
                </div>
              </div>
            )}
        </AdminDialog>
      )}
    </div>
  );
}

export default function AdminDashboard() {
  return <AdminTheme><AdminDashboardContent /></AdminTheme>;
}

function AdminDashboardContent() {
  const [adminToken, setAdminToken] = useState(() => {
    try { return window.localStorage.getItem(ADMIN_TOKEN_KEY) || ''; } catch { return ''; }
  });
  const [isAuthenticated, setIsAuthenticated] = useState(Boolean(adminToken));
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [requires2FA, setRequires2FA] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [adminUser, setAdminUser] = useState(null);
  const [verifiedToken, setVerifiedToken] = useState('');
  const [authCheckError, setAuthCheckError] = useState('');
  const [authCheckRetry, setAuthCheckRetry] = useState(0);
  const [error, setError] = useState('');
  const [sessionNotice, setSessionNotice] = useState('');

  useEffect(() => {
    if (isAuthenticated) return;

    const handleCredentialResponse = async (response) => {
      try {
        const res = await backendRequest('/api/auth/google/verify', null, {
          method: 'POST',
          body: JSON.stringify({ credential: response.credential })
        });

        if (res?.token && res?.user) {
          localStorage.setItem("urbanmenphoto_admin_token", res.token);
          localStorage.setItem("urbanmenphoto_admin_user", JSON.stringify(res.user));
          setAdminToken(res.token);
          setAdminUser(res.user);
          setIsAuthenticated(true);
        }
      } catch (err) {
        setError('Login dengan Google belum berhasil. Coba lagi atau masuk dengan email Admin.');
      }
    };

    const initGoogle = () => {
      if (!window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({
        client_id: import.meta.env.VITE_GOOGLE_CLIENT_ID || '657226319551-2269ospiircnegcjj570kkr75q580m0c.apps.googleusercontent.com',
        callback: handleCredentialResponse
      });
      const btnContainer = document.getElementById('googleSignInBtn');
      if (btnContainer) {
        window.google.accounts.id.renderButton(
          btnContainer,
          { theme: 'outline', size: 'large', width: String(Math.min(300, btnContainer.clientWidth || 240)) }
        );
      }
    };

    if (window.google?.accounts?.id) {
      initGoogle();
    } else {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = initGoogle;
      document.head.appendChild(script);
    }
  }, [isAuthenticated]);

  const [showNotificationMenu, setShowNotificationMenu] = useState(false);
  const [activeTab, setActiveTab] = useState(getAdminTabFromPath);
  const [paymentPanel, setPaymentPanel] = useState(getPaymentPanel);
  const [operationsPanel,setOperationsPanel] = useState(getOperationsPanel);
  const [linkedId,setLinkedId] = useState(linkedSessionFromPath);
  const [supportMode,setSupportMode] = useState(isSessionSupportSearch);
  const [scopedDraftId,setScopedDraftId] = useState(localDraftFromLocation);
  const supportOrigin = useRef(null);
  const draftOrigin = useRef(null);
  const focusSupportRow = useRef(null);
  // Keep only the selected reference in memory. A refresh/new tab is a standalone, authenticated detail.
  const [linkedOrigin,setLinkedOrigin] = useState(null);
  const handoffNumber = useRef(0);
  const [selectedProjectId, setSelectedProjectId] = useState(null);

  const adminMenuRef = useRef(null);

  const [sessions, setSessions] = useState([]);
  const [reportScope,setReportScope]=useState(()=>defaultReportScope(new Date()));
  const [sourceErrors, setSourceErrors] = useState([]);
  const [dataTab, setDataTab] = useState('');
  const [loading, setLoading] = useState(false);
  const dataRequest = useRef(0);
  const [galleryQuery, setGalleryQuery] = useState('');
  const [galleryStatus, setGalleryStatus] = useState('');
  const [sessionDetail, setSessionDetail] = useState(null);
  const detailRequest = useRef(0);
  const galleryDialogOpener = useRef(null);
  const sessionDeleteOpener = useRef(null);
  const sessionDeleteBusy = useRef(false);
  const [sessionDelete, setSessionDelete] = useState(null);
  const [sessionDeleting, setSessionDeleting] = useState(false);
  const [sessionDeleteError, setSessionDeleteError] = useState('');
  const [sessionFeedback, setSessionFeedback] = useState(null);
  const galleryScope = useRef(0);
  const [sessionDetailLoading, setSessionDetailLoading] = useState(false);
  const [sessionDetailError, setSessionDetailError] = useState('');
  const [galleryPage, setGalleryPage] = useState(1);
  const [galleryPageSize, setGalleryPageSize] = useState(10);
  const verified = Boolean(adminUser && adminToken && verifiedToken === adminToken);
  const isOwner = verified && adminUser.role === 'owner';
  const visibleMenuItems = isOwner ? MENU_ITEMS : MENU_ITEMS.filter(item => STAFF_ALLOWED_MENUS.has(item.id));
  const homeTab = isOwner ? 'overview' : 'operations';
  const currentTab = visibleMenuItems.some(item => item.id === activeTab) ? activeTab : homeTab;
  const financeActive=verified && (currentTab==='overview' || currentTab==='reports');
  const reportLedger=useAdminReportRows(financeActive,adminToken,'payments');
  const reportLookup=useAdminReportRows(financeActive && !!reportScope.query,adminToken,'sessions',reportScope.query);
  const isLinkedSession = currentTab === 'gallery' && linkedId !== null;
  const hasPaymentReturn = isLinkedSession && !supportMode && verified && linkedOrigin?.sessionId === linkedId &&
    linkedOrigin?.entry === window.history.state?.jiwaluPaySession;
  const sidebarGroups = [
    { label: 'Operasional', ids: ['overview', 'operations', 'gallery', 'kiosks', 'projects'] },
    { label: 'Aset', ids: ['frame_photo', 'filters', 'frame_gif', 'voucher'] },
    { label: 'Bisnis', ids: ['payments', 'reports', 'wallet', 'payment_key'] },
    { label: 'Akun', ids: ['profile', 'admin_users', 'audit_logs'] },
  ].map((group) => ({
    ...group,
    items: group.ids.map((id) => visibleMenuItems.find((item) => item.id === id)).filter(Boolean),
  })).filter((group) => group.items.length > 0);
  const sidebarLabels = {
    overview: 'Beranda',
    operations: 'Operasional',
    gallery: 'Sesi & Galeri',
    kiosk: 'Setelan booth',
    reports: 'Laporan',
    audit_logs: 'Audit',
    filters: 'Filter',
    frame_photo: 'Bingkai',
    frame_gif: 'Frame GIF',
    profile: 'Profil',
    admin_users: 'Tim',
    payments: 'Pembayaran',
    payment_key: 'API Payment',
    recovery: 'Pemulihan lokal',
    storage: 'Penyimpanan',
    messages: 'Riwayat pengiriman',
  };

  const clearAdminSession = (message = '') => {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    localStorage.removeItem(ADMIN_USER_KEY);
    localStorage.removeItem(ADMIN_EXPIRES_KEY);
    setIsAuthenticated(false);
    setAdminToken('');
    setAdminUser(null);
    setVerifiedToken('');
    setLinkedOrigin(null);
    supportOrigin.current = draftOrigin.current = focusSupportRow.current = null;
    dataRequest.current += 1;
    setSessions([]);
    setReportScope(defaultReportScope(new Date()));
    setSourceErrors([]);
    setDataTab('');
    setLoading(false);
    detailRequest.current += 1;
    setSessionDetail(null);
    setSessionNotice(message);
  };

  useEffect(() => {
    if (!verified || currentTab === activeTab || activeTab === 'landing') return;
    setActiveTab(currentTab);
    window.history.replaceState({}, '', getAdminPath(currentTab, isOwner));
  }, [verified, currentTab, activeTab, isOwner]);

  useEffect(() => {
    const normalizeGifBookmark = () => {
      if (isOwner && isRetiredGifCollectionPath(window.location.pathname)) {
        // Replace only this history entry. Old routes cannot open an edit
        // dialog via a stale query or fall through to the retired workspace.
        window.history.replaceState({},'',GIF_LIST_PATH);
      }
    };
    const normalizeDeviceBookmark = () => {
      if(verified && legacyDevicePath()) window.history.replaceState(window.history.state,'',operationsPanelUrl('perangkat'));
    };
    normalizeGifBookmark();
    normalizeDeviceBookmark();
    const handlePopState = () => {
      normalizeGifBookmark();normalizeDeviceBookmark();
      setOperationsPanel(getOperationsPanel());
      const next = getPaymentPanel();
      if (legacyPaymentPath()) window.history.replaceState(window.history.state,'',paymentPanelUrl(next));
      const tab = getAdminTabFromPath();
      const target = linkedSessionFromPath();
      setLinkedId(target);
      setSupportMode(target !== null && isSessionSupportSearch());
      setScopedDraftId(localDraftFromLocation());
      if (tab !== 'payments' && !(tab === 'gallery' && target !== null)) setLinkedOrigin(null);
      setSelectedProjectId(null); setActiveTab(tab); setPaymentPanel(next);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isOwner,verified]);

  useEffect(() => {
    if (currentTab === 'gallery' && verified && !isLinkedSession) return;
    detailRequest.current += 1;
    setSessionDetail(null);
    setSessionDelete(null);
    setSessionFeedback(null);
    galleryScope.current += 1;
  }, [currentTab, verified, isLinkedSession]);

  useEffect(() => {
    if (verified && currentTab === 'payments' && legacyPaymentPath()) {
      window.history.replaceState(window.history.state,'',paymentPanelUrl('riwayat'));
    }
  },[verified,currentTab]);

  const selectPaymentPanel = (next) => {
    if (next !== 'riwayat' && next !== 'transaksi') return;
    const destination = paymentPanelUrl(next);
    if (destination !== window.location.pathname + window.location.search + window.location.hash) {
      window.history.pushState({},'',destination);
    }
    setPaymentPanel(next);
  };

  const selectOperationsPanel = next => {
    if (!verified || currentTab!=='operations' || !['ringkasan','perangkat'].includes(next)) return;
    const url=operationsPanelUrl(next);
    if (window.location.pathname+window.location.search+window.location.hash!==url) window.history.pushState({},'',url);
    setOperationsPanel(next);
  };

  const navigateToTab = (tab, project = null) => {
    if (!verified || !visibleMenuItems.some(item => item.id === tab)) return;
    setSelectedProjectId(project);
    if(tab==='operations') setOperationsPanel('ringkasan');
    setLinkedOrigin(null);setLinkedId(null);setSupportMode(false);setScopedDraftId(null);
    supportOrigin.current = draftOrigin.current = focusSupportRow.current = null;
    if (tab === 'payments' && currentTab === 'payments') selectPaymentPanel('transaksi');
    else if (window.location.pathname + window.location.search !== getAdminPath(tab, isOwner)) {
      window.history.pushState({}, '', getAdminPath(tab, isOwner));
      if (tab === 'payments') setPaymentPanel('transaksi');
    }
    setActiveTab(tab);
  };

  const openLinkedFromPayment = payment => {
    const path = sessionDetailHref(payment?.sessionId);
    if (!verified || currentTab !== 'payments' || !path || !visibleMenuItems.some(item => item.id === 'gallery')) return false;
    const entry = ++handoffNumber.current;
    window.history.pushState({jiwaluPaySession:entry},'',path);
    setLinkedOrigin({sessionId:payment.sessionId,paymentId:payment.id,entry});
    setLinkedId(payment.sessionId);setSupportMode(false);setActiveTab('gallery');
    return true;
  };

  const openSessionSupport = id => {
    const path = sessionSupportHref(id);
    if (!verified || currentTab !== 'gallery' || isLinkedSession || !path) return;
    const entry = ++handoffNumber.current;
    window.history.pushState({jiwaluSessionSupport:entry},'',path);
    supportOrigin.current = {id,entry};
    focusSupportRow.current = id;
    setLinkedOrigin(null);setLinkedId(id);setSupportMode(true);
  };

  const openScopedDraft = id => {
    const path = localDraftHref(id);
    if (!verified || !isLinkedSession || !supportMode || linkedId !== id || !path) return;
    const entry = ++handoffNumber.current;
    window.history.pushState({jiwaluScopedDraft:entry},'',path);
    draftOrigin.current = {id,entry};
    setLinkedId(null);setSupportMode(false);setScopedDraftId(id);setActiveTab('recovery');
  };

  const returnFromSupport = () => {
    if (supportOrigin.current?.id === linkedId && supportOrigin.current.entry === window.history.state?.jiwaluSessionSupport) {
      focusSupportRow.current = linkedId;
      window.history.back();
      return;
    }
    navigateToTab('gallery');
  };

  const returnFromScopedDraft = () => {
    const path = sessionSupportHref(scopedDraftId);
    if (!path) { navigateToTab('gallery'); return; }
    if (draftOrigin.current?.id === scopedDraftId && draftOrigin.current.entry === window.history.state?.jiwaluScopedDraft) {
      window.history.back();
      return;
    }
    window.history.replaceState({},'',path);
    setScopedDraftId(null);setLinkedId(scopedDraftId);setSupportMode(true);setActiveTab('gallery');
  };

  useEffect(() => {
    const handleUnauthorized = (event) => {
      const path = event?.detail?.path || '';
      if (localStorage.getItem(ADMIN_TOKEN_KEY) && String(path).includes('/api/admin/')) {
        clearAdminSession('Sesi admin habis. Silakan login ulang.');
      }
    };
    window.addEventListener('backend:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('backend:unauthorized', handleUnauthorized);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const expiresAt = localStorage.getItem(ADMIN_EXPIRES_KEY);
    if (!expiresAt) return undefined;

    const expiresMs = new Date(expiresAt).getTime();
    if (!Number.isFinite(expiresMs)) return undefined;
    const remainingMs = expiresMs - Date.now();
    if (remainingMs <= 0) {
      clearAdminSession('Sesi admin habis. Silakan login ulang.');
      return undefined;
    }

    const timer = window.setTimeout(() => {
      clearAdminSession('Sesi admin habis. Silakan login ulang.');
    }, remainingMs);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !adminToken) return;
    const expires = localStorage.getItem(ADMIN_EXPIRES_KEY);
    if (expires && new Date(expires).getTime() <= Date.now()) {
      clearAdminSession('Sesi admin habis. Silakan login ulang.');
      return;
    }
    const controller = new AbortController();
    setAuthCheckError('');
    backendRequest('/api/admin/auth/me', adminToken, {signal:controller.signal, cache:'no-store', redirect:'error'})
      .then(user => {
        if (controller.signal.aborted) return;
        if (!['owner', 'staff'].includes(user?.role)) throw new Error('invalid role');
        setAdminUser(user);
        setVerifiedToken(adminToken);
        try { localStorage.setItem(ADMIN_USER_KEY, JSON.stringify(user)); } catch { /* validated in memory */ }
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        if (error.status === 401) {
          clearAdminSession('Sesi admin tidak valid. Silakan login ulang.');
        } else setAuthCheckError('Sesi admin belum bisa diverifikasi. Periksa koneksi lalu coba lagi.');
      });
    return () => controller.abort();
  }, [isAuthenticated, adminToken, authCheckRetry]);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!loginEmail || !loginPassword) {
      setError('Email dan Password harus diisi.');
      return;
    }
    try {
      const result = await backendRequest('/api/admin/auth/login', null, {
        method: 'POST',
        body: JSON.stringify({
          email: loginEmail,
          password: loginPassword,
        })
      });

      if (result.requires2FA) {
        setRequires2FA(true);
        setError('');
        return;
      }

      const user = { email: loginEmail, role: result.role };

      localStorage.setItem('urbanmenphoto_admin_token', result.token);
      localStorage.setItem('urbanmenphoto_admin_user', JSON.stringify(user));
      setAdminToken(result.token);
      setAdminUser(user);
      setIsAuthenticated(true);
      setError('');
      setLoginPassword('');
    } catch (err) {
      setError('Tidak bisa masuk. Periksa email, kata sandi, dan koneksi lalu coba lagi.');
      setLoginPassword('');
    }
  };

  const handleVerifyOTP = async (e) => {
    e.preventDefault();
    if (!otpCode) {
      setError('Kode OTP harus diisi.');
      return;
    }
    try {
      const result = await backendRequest('/api/admin/auth/login/verify-otp', null, {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail, otp: otpCode })
      });

      const user = { email: loginEmail, role: result.role };
      localStorage.setItem('urbanmenphoto_admin_token', result.token);
      localStorage.setItem('urbanmenphoto_admin_user', JSON.stringify(user));
      setAdminToken(result.token);
      setAdminUser(user);
      setIsAuthenticated(true);
      setError('');
      setLoginPassword('');
      setOtpCode('');
      setRequires2FA(false);
    } catch (err) {
      setError('Kode belum terverifikasi. Periksa kode dan koneksi lalu coba lagi.');
      setOtpCode('');
    }
  };

  const handleLogout = async () => {
    const token = adminToken || localStorage.getItem(ADMIN_TOKEN_KEY);
    if (token) {
      try {
        await backendRequest('/api/admin/auth/logout', token, { method: 'POST' });
      } catch (err) {
        console.warn('Admin logout request could not be confirmed.');
      }
    }
    clearAdminSession('');
    setLoginEmail('');
    setLoginPassword('');
  };

  const fetchSessions = async (token = adminToken) => {
    if (!token || token !== verifiedToken) return;
    const check = ++dataRequest.current;
    setLoading(true);
    setSourceErrors([]);

    const readRows = async (source, onRows, onDone) => {
      try {
        const rows = await fetchAllAdminRows('/api/admin/' + source, token);
        if (rows.some(row => !row || typeof row.id !== 'string' || !row.id)) throw new Error('Invalid source rows.');
        if (check === dataRequest.current) onRows(rows);
      } catch {
        if (check === dataRequest.current) {
          setSourceErrors(previous => [...previous, source]);
        }
      } finally {
        if (check === dataRequest.current) onDone();
      }
    };

    // A slow or unavailable payment source must not hold back the session queue.
    const sessionRead = readRows('sessions', setSessions, () => {
      setDataTab(currentTab);
      setLoading(false);
    });
    await sessionRead;
  };

  useEffect(() => {
    if (!verified || isLinkedSession || !['overview', 'gallery', 'statistic'].includes(currentTab)) return;
    void fetchSessions();
    return () => { dataRequest.current += 1; };
  }, [verified, adminToken, currentTab, isLinkedSession]);

  const proposeSessionDelete = (session, opener) => {
    if (!isOwner || !adminToken || sessionDeleteBusy.current) return;
    sessionDeleteOpener.current = opener;
    setSessionDelete({id:session.id, code:session.shortCode || session.id});
    setSessionDeleteError('');
    setSessionFeedback(null);
  };

  const deleteSession = async () => {
    if (!isOwner || !adminToken || !sessionDelete || sessionDeleteBusy.current) return;
    const {id:sessionId, code} = sessionDelete;
    const scope = galleryScope.current;
    sessionDeleteBusy.current = true;
    setSessionDeleting(true);
    setSessionDeleteError('');
    try {
      await backendRequest(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, adminToken, { method:'DELETE', expectedStatus:204 });
      if (scope !== galleryScope.current) return;
      setSessions(previous => previous.filter(session => session.id !== sessionId));
      setSessionDelete(null);
      setSessionFeedback(successNotice(`Sesi “${code}” berhasil dihapus.`));
    } catch (err) {
      if (scope !== galleryScope.current) return;
      const message = adminErrorText(err, 'Penghapusan sesi belum terkonfirmasi. Periksa daftar sebelum mencoba lagi.');
      setSessionDeleteError(message);
      setSessionFeedback({...errorNotice(message), announce:false});
    } finally {
      sessionDeleteBusy.current = false;
      setSessionDeleting(false);
    }
  };

  const openSessionDetail = async (sessionId, opener) => {
    if (!adminToken) return;
    galleryDialogOpener.current = opener;
    const request = ++detailRequest.current;
    setSessionDetail({ session: { id: sessionId } });
    setSessionDetailLoading(true);
    setSessionDetailError('');
    try {
      const detail = await backendRequest(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, adminToken);
      if (detail?.session?.id !== sessionId || ['payments','messages','auditLogs'].some(key => detail[key] != null && !Array.isArray(detail[key]))) throw new Error('Invalid session detail.');
      if (detailRequest.current === request) setSessionDetail(detail);
    } catch (err) {
      if (detailRequest.current === request) setSessionDetailError(adminErrorText(err, 'Detail sesi belum dapat dimuat.'));
    } finally {
      if (detailRequest.current === request) setSessionDetailLoading(false);
    }
  };

  const galleryNeedle = galleryQuery.trim().toLowerCase();
  const filteredGallerySessions = sessions.filter(session => {
    const matches = !galleryNeedle || [session.id, session.shortCode].some(value => String(value || '').toLowerCase().includes(galleryNeedle));
    const expired = session.status === 'expired' || (Number.isFinite(Date.parse(session.expiresAt)) && Date.parse(session.expiresAt) <= Date.now());
    return matches && (!galleryStatus || (galleryStatus === 'expired' ? expired : !expired && String(session.status || '').toLowerCase() === galleryStatus));
  });
  const galleryList = localPageOf(filteredGallerySessions, galleryPage, galleryPageSize);
  const { rows:paginatedGallerySessions } = galleryList;

  useEffect(() => {
    if (galleryPage !== galleryList.page) setGalleryPage(galleryList.page);
  }, [galleryPage, galleryList.page]);

  useEffect(() => {
    if (!verified || currentTab !== 'gallery' || isLinkedSession || loading || dataTab !== currentTab || !focusSupportRow.current) return;
    const frame = window.requestAnimationFrame(() => {
      const id = focusSupportRow.current;
      if (!id) return;
      focusSupportRow.current = null;
      const main = document.querySelector('.jiwalu-admin-shell main');
      (main?.querySelector('[data-session-support="' + id + '"]') || main)?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  },[verified,currentTab,isLinkedSession,loading,dataTab,galleryList.page]);

  if (!isAuthenticated) {
    return (
      <main className="admin-sign-in admin-shadcn-scope">
        <AdminThemeToggle className="admin-sign-in-theme" />
        <form onSubmit={requires2FA ? handleVerifyOTP : handleLogin} className="admin-sign-in-form">
          <img src={logoLogin} alt="Jiwalu" />
          <div>
            <h1>{requires2FA ? 'Verifikasi akun' : 'Masuk ke Admin'}</h1>
            <p>{requires2FA ? 'Cek email Anda untuk kode verifikasi 6 digit.' : 'Gunakan akun Jiwalu Photobooth.'}</p>
          </div>
          {sessionNotice && <AdminNotice notice={errorNotice(sessionNotice)} />}
          {!requires2FA ? (
            <>
              <label>Email admin
                <AdminInput className="admin-ui-input" type="email" autoComplete="username" aria-label="Email admin"
                  value={loginEmail} onChange={event => setLoginEmail(event.target.value)} autoFocus />
              </label>
              <label>Kata sandi admin
                <AdminInput className="admin-ui-input" type="password" autoComplete="current-password" aria-label="Kata sandi admin"
                  value={loginPassword} onChange={event => setLoginPassword(event.target.value)} />
              </label>
            </>
          ) : <label>Kode 6 digit
            <AdminInput className="admin-ui-input" type="text" inputMode="numeric" autoComplete="one-time-code" aria-label="Kode 6 digit"
              value={otpCode} onChange={event => setOtpCode(event.target.value)} maxLength={6} autoFocus />
          </label>}
          {error && <AdminNotice notice={errorNotice(error)} />}
          <Button type="submit" className="min-h-11">{requires2FA ? 'Verifikasi OTP' : 'Masuk'}</Button>
          {!requires2FA && <div className="admin-sign-in-provider">
            <span>Atau masuk dengan Google</span>
            <div id="googleSignInBtn"></div>
          </div>}
          {requires2FA && <Button type="button" variant="ghost" className="min-h-11"
            onClick={() => { setRequires2FA(false); setOtpCode(''); }}>Batal</Button>}
        </form>
      </main>
    );
  }

  if (!verified) return <main className="admin-sign-in admin-shadcn-scope">
    <AdminThemeToggle className="admin-sign-in-theme" />
    <div className="admin-sign-in-form">
      <h1>Admin Jiwalu</h1>
      {authCheckError ? <AdminNotice notice={errorNotice(authCheckError)} onAction={() => setAuthCheckRetry(value => value + 1)} />
        : <p role="status">Memverifikasi sesi admin…</p>}
      {authCheckError && <div className="admin-sign-in-actions">
        <Button type="button" variant="outline" onClick={handleLogout}>Keluar</Button>
      </div>}
    </div>
  </main>;

  // Render only sections allowed by the verified role.
  const renderContent = () => {
    switch (currentTab) {
      case 'operations':
        return <AdminOperations panel={operationsPanel} onPanelChange={selectOperationsPanel} onNavigate={navigateToTab} owner={isOwner} />;

      case 'overview':
        return <AdminOverview sessions={sessions} payments={reportLedger.rows} reportScope={reportScope}
          onScopeChange={setReportScope} paymentSessions={reportLookup.rows} now={reportLedger.asOf || new Date()}
          financeAsOf={reportLedger.asOf} onReloadPayments={()=>{reportLedger.retry();if(reportScope.query)reportLookup.retry();}}
          sourceErrors={reportLedger.failed || (reportScope.query && reportLookup.failed)?[...sourceErrors,'payments']:sourceErrors}
          loading={loading || dataTab !== currentTab} onOpenReports={()=>navigateToTab('reports')}
          paymentsLoading={reportLedger.loading || (!!reportScope.query && reportLookup.loading)} onOpenOperations={() => navigateToTab('operations')} onRetry={() => {void fetchSessions();reportLedger.retry();if(reportScope.query)reportLookup.retry();}} onOpenSessions={(event) => {
            const main = event.currentTarget.closest('main');
            navigateToTab('gallery');
            window.requestAnimationFrame(() => main?.focus());
          }} />;

      case 'wallet':
        return <WalletTab adminToken={adminToken} />;

      case 'profile':
        return <ProfileTab adminUser={adminUser} />;

      case 'kiosks':
      case 'frame_gif':
        return <AdminKioskDirectory key={currentTab} kind={currentTab === 'kiosks' ? 'kiosk' : 'gif'} adminToken={adminToken} onNavigate={navigateToTab} />;

      case 'payment_key':
        return <PaymentKeyTab />;

      case 'projects':
        return <ProjectManager
          adminToken={adminToken}
          onEditProject={(id) => navigateToTab('kiosk', id)}
          owner={isOwner}
        />;

      case 'kiosk':
        return <KioskSettingsTab key={selectedProjectId || 'global'} projectId={selectedProjectId} adminToken={adminToken} backLabel={selectedProjectId ? 'Kembali ke Proyek' : 'Kembali ke Daftar Kiosk'} onBack={() => navigateToTab(selectedProjectId ? 'projects' : 'kiosks')} />;

      case 'filters':
        return <AdminBoothFilters adminToken={adminToken} />;

      case 'recovery':
        return scopedDraftId === null ? <RecoveryTab /> :
          <AdminSessionSupport key={'draft:' + scopedDraftId} sessionId={scopedDraftId} adminToken={adminToken} showDraft onBack={returnFromScopedDraft} />;

      case 'storage':
        return <StorageManagementTab adminToken={adminToken} />;

      case 'reports':
        return <ReportExportTab adminToken={adminToken} adminUser={adminUser} finance={{scope:reportScope,onApply:setReportScope,ledger:reportLedger,lookup:reportLookup,onBackHome:isOwner?()=>navigateToTab('overview'):undefined}} />;

      case 'statistic':
        return <StatisticTab sessions={sessions} />;


      case 'messages':
        return (
          <BackendListTab key="messages"
            title="Riwayat pengiriman"
            description="Status pengiriman tautan melalui email atau WhatsApp."
            endpoint="/api/admin/messages"
            adminToken={adminToken}
            columns={[
              { key: 'id', label: 'Message ID', render: row => <span style={{ fontFamily: 'monospace' }}>{String(row.id).slice(0, 18)}...</span> },
              { key: 'sessionId', label: 'Session ID', render: row => <span style={{ fontFamily: 'monospace' }}>{String(row.sessionId).slice(0, 18)}...</span> },
              { key: 'channel', label: 'Channel' },
              { key: 'recipient', label: 'Recipient' },
              { key: 'status', label: 'Status', render: row => <StatusBadge status={row.status} /> },
              { key: 'createdAt', label: 'Created', render: row => formatDateTime(row.createdAt) },
            ]}
          />
        );

      case 'frame_photo':
        return <FrameManager adminToken={adminToken} canManage={isOwner} />;

      case 'voucher':
        return <VoucherSettingsTab adminToken={adminToken} />;

      case 'admin_users':
        return <AdminUsersTab adminToken={adminToken} />;

      case 'audit_logs':
        return <AuditActivityTab adminToken={adminToken} />;

      case 'gallery':
        const exportGallerySessions = () => {
          if (!filteredGallerySessions.length) return;
          try { downloadSpreadsheet(`urbanmenphoto_gallery_sessions_${reportDateStamp()}.xls`, filteredGallerySessions, SESSION_EXPORT_COLUMNS); }
          catch { setSessionFeedback(errorNotice('File sesi belum bisa disiapkan. Coba ekspor lagi.')); }
        };
        return (
          <div className="admin-ui-panel">
            <AdminPageHeader title="Sesi & Galeri" description={loading || dataTab !== currentTab
              ? 'Memuat daftar sesi…' : sourceErrors.includes('sessions') ? 'Daftar belum tersedia.' : `${filteredGallerySessions.length} dari ${sessions.length} sesi.`}>
              <Button type="button" variant="ghost" disabled={loading} onClick={() => fetchSessions()}>Refresh</Button>
              <Button type="button" variant="outline" disabled={loading || dataTab !== currentTab || sourceErrors.includes('sessions') || !filteredGallerySessions.length}
                onClick={exportGallerySessions}>Export XLS</Button>
            </AdminPageHeader>

            <p className="text-sm text-[var(--admin-muted-foreground)]">Untuk sesi dengan hasil yang belum tersedia, pilih Pemulihan sesi pada baris yang sesuai.</p>
            {!(sessionDelete || sessionDetail) && sessionFeedback && <AdminNotice notice={sessionFeedback} />}
            {!loading && dataTab === currentTab && sourceErrors.includes('sessions') && <AdminNotice notice={errorNotice(
              sessions.length ? 'Daftar sesi terbaru belum tersedia. Daftar terakhir tetap tampil.' : 'Daftar sesi tidak bisa dimuat.')}
              onAction={() => fetchSessions()} busy={loading} />}
            <div className="admin-session-toolbar">
              <label className="admin-session-field">Cari ID sesi
                <AdminInput className="admin-ui-input" type="search" value={galleryQuery}
                  onChange={event => { setGalleryQuery(event.target.value); setGalleryPage(1); }} placeholder="ID atau kode sesi" />
              </label>
              <label className="admin-session-field">Status sesi
                <AdminNativeSelect className="admin-ui-input" value={galleryStatus}
                  onChange={event => { setGalleryStatus(event.target.value); setGalleryPage(1); }}>
                  <option value="">Semua</option>
                  <option value="created">Dibuat</option>
                  <option value="paid">Dibayar</option>
                  <option value="finalized">Selesai</option>
                  <option value="expired">Kedaluwarsa</option>
                </AdminNativeSelect>
              </label>
            </div>
            {loading || dataTab !== currentTab ? (
              <p role="status" className="admin-ui-empty">Memuat data…</p>
            ) : sourceErrors.includes('sessions') && !sessions.length ? null
              : !filteredGallerySessions.length && sessions.length > 0 ? (
              <p role="status" className="admin-ui-empty">Tidak ada sesi yang cocok.</p>
            ) : sessions.length === 0 ? (
              <p role="status" className="admin-ui-empty">Belum ada sesi foto yang tersimpan.</p>
            ) : (
              <div className="admin-session-queue">
                <div className="admin-table-scroll admin-ui-table admin-session-ledger" role="region" tabIndex={0} aria-label="Daftar sesi dan galeri">
                  <Table bare role="table" aria-label="Sesi foto">
                    <TableHeader role="rowgroup">
                      <TableRow role="row">
                        <AdminNumberHead role="columnheader" />
                        <TableHead role="columnheader" scope="col">Sesi</TableHead>
                        <TableHead role="columnheader" scope="col">Waktu</TableHead>
                        <TableHead role="columnheader" scope="col">Status / masa aktif</TableHead>
                        <TableHead role="columnheader" scope="col">Pratinjau</TableHead>
                        <TableHead role="columnheader" scope="col" className="admin-session-action-head">Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody role="rowgroup">
                    {paginatedGallerySessions.map((s, index) => {
                      const imageList = Array.from(new Set([
                        s.animatedImage?.url,
                        s.finalImage?.url,
                        s.printImage?.url,
                        ...(s.images || []),
                      ].filter(Boolean)));
                      const previews = imageList.slice(0, 3);

                      return (
                        <TableRow key={s.id} role="row">
                          <AdminNumberCell index={index} slice={galleryList} mobileLabel role="cell" />
                          <TableHead role="rowheader" scope="row" className="admin-session-code">{s.shortCode || s.id.substring(0, 15)}</TableHead>
                          <TableCell role="cell" className="admin-session-time">{formatDateTime(s.createdAt || s.created_at)}</TableCell>
                          <TableCell role="cell" className="admin-session-state">
                            <StatusBadge status={Date.parse(s.expiresAt) <= Date.now() ? 'expired' : s.status} />
                            {s.expiresAt && <p>{formatDateTime(s.expiresAt)}</p>}
                          </TableCell>
                          <TableCell role="cell" className="admin-session-photocell" data-empty={!previews.length}>
                            <div className="admin-session-thumbs">
                              {previews.map((imgUrl, idx) => (
                                <img key={idx} src={imgUrl} alt={`Pratinjau ${idx + 1}`} loading="lazy" />
                              ))}
                              {imageList.length > 3 && <span>+{imageList.length - 3}</span>}
                            </div>
                          </TableCell>
                          <TableCell role="cell" className="admin-session-detail">
                            <div className="admin-ui-actions">
                              <Button type="button" size="sm" variant="outline" onClick={event => openSessionDetail(s.id, event.currentTarget)}>Detail</Button>
                              {sessionSupportHref(s.id) && <Button type="button" size="sm" variant="ghost"
                                data-session-support={s.id} aria-label={'Pemulihan sesi ' + (s.shortCode || s.id)}
                                onClick={() => openSessionSupport(s.id)}>Pemulihan sesi</Button>}
                              {s.status === 'finalized' && !(Date.parse(s.expiresAt) <= Date.now()) && <a href={`/gallery/${s.id}`} target="_blank" rel="noreferrer"
                                className={buttonVariants({variant:'ghost',size:'sm'})}>Lihat lokal</a>}
                              {isOwner && <Button type="button" size="sm" variant="ghost" className="admin-ui-danger"
                                onClick={event => proposeSessionDelete(s,event.currentTarget)}>Hapus</Button>}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                </div>
                <AdminPagination
                  {...galleryList} rowCount={paginatedGallerySessions.length} label="Halaman sesi dan galeri"
                  onPageChange={setGalleryPage}
                  onPageSizeChange={(size) => {
                    setGalleryPageSize(size);
                    setGalleryPage(1);
                  }}
                />
              </div>
            )}
          </div>
        );

      default:
        // Placeholder for unimplemented menus
        return (
          <div style={{ background: 'var(--admin-surface-bg,white)', padding: '4rem 2rem', borderRadius: '8px', border: '1px dashed var(--admin-control-stroke,#ced4da)', textAlign: 'center' }}>
            <h2 style={{ color: 'var(--admin-surface-fg,#495057)', marginBottom: '0.5rem' }}>{MENU_ITEMS.find(m => m.id === activeTab)?.label} Settings</h2>
            <p style={{ color: 'var(--admin-control-muted,#868e96)' }}>Modul ini sedang dalam pengembangan dan akan segera hadir.</p>
          </div>
        );
    }
  };

  const activeLabel = sidebarLabels[currentTab] || visibleMenuItems.find(item => item.id === currentTab)?.label || 'Operasional';
  return (
    <AdminShell groups={sidebarGroups} labels={sidebarLabels} active={currentTab === 'kiosk' ? (selectedProjectId ? 'projects' : 'kiosks') : currentTab}
      section={activeLabel} user={adminUser} onNavigate={navigateToTab} onLogout={handleLogout}
      overlay={currentTab === 'gallery' && !isLinkedSession && <>
        {isOwner && sessionDelete && <AdminConfirm title={'Hapus sesi ' + sessionDelete.code + '?'}
          description="Galeri dan filenya akan dihapus permanen."
          opener={sessionDeleteOpener} pending={sessionDeleting} error={sessionDeleteError}
          onClose={() => setSessionDelete(null)} onConfirm={deleteSession} />}
        {sessionDetail && <AdminSessionDetailModal qrAdminToken={verified && ['owner','staff'].includes(adminUser.role)?adminToken:null}
          detail={sessionDetail}
          loading={sessionDetailLoading}
          error={sessionDetailError}
          opener={galleryDialogOpener}
          onRetry={() => openSessionDetail(sessionDetail.session.id, galleryDialogOpener.current)}
          onClose={() => {
            detailRequest.current += 1;
            const opener=galleryDialogOpener.current;
            setSessionDetail(null);
            // A conditional dialog unmount may not run Radix's close autofocus.
            window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{
              if(opener?.isConnected && !opener.disabled && !document.querySelector('[role="dialog"][data-state="open"]') &&
                (!document.activeElement || document.activeElement===document.body)) opener.focus({preventScroll:true});
            }));
          }}
        />}
      </>}>
      {['payments', 'reports', 'wallet', 'payment_key'].includes(currentTab) &&
        <p className="admin-ui-mode">{ADMIN_PAYMENT_LABEL}</p>}
      {(currentTab === 'payments' || hasPaymentReturn) &&
        <div hidden={currentTab !== 'payments'} aria-hidden={currentTab !== 'payments' || undefined}>
          <PaymentsWorkspace adminToken={adminToken} panel={paymentPanel} onPanelChange={selectPaymentPanel}
            visible={currentTab === 'payments'} onOpenSession={openLinkedFromPayment} />
        </div>}
      {isLinkedSession
        ? supportMode
          ? <AdminSessionSupport allowQR={verified && ['owner','staff'].includes(adminUser.role)} key={'support:' + linkedId} sessionId={linkedId} adminToken={adminToken} onBack={returnFromSupport} onOpenDraft={openScopedDraft} />
          : <AdminLinkedSession key={linkedId} sessionId={linkedId} paymentId={hasPaymentReturn ? linkedOrigin.paymentId : null}
              adminToken={adminToken} onReturn={() => hasPaymentReturn ? window.history.back() : navigateToTab('gallery')} />
        : currentTab !== 'payments' && renderContent()}
    </AdminShell>
  );
}
