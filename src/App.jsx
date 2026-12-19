import { useEffect, useState } from 'react';
import LandingPage from './components/LandingPage.jsx';
import PackageTierView from './components/PackageTierView.jsx';
import HeadcountView from './components/HeadcountView.jsx';
import PaymentView from './components/PaymentView.jsx';
import CameraView from './components/CameraView.jsx';
import StudioEditorView from './components/StudioEditorView.jsx';
import BoothFramePicker from './components/BoothFramePicker.jsx';
import { captureCountForFrame } from './utils/boothPhotoPlan.js';
import { FILTERS } from './utils/photoConfig.js';
import MobileGalleryView from './components/MobileGalleryView.jsx';
import AdminDashboard from './components/AdminDashboard.jsx';
import { syncKioskSettings, getKioskSettings } from './utils/kioskConfig.js';
import logoJiwalu from './assets/logo-jiwalu.svg';

const STEPS = {
  IDLE: 'IDLE',
  PACKAGE_TIER: 'PACKAGE_TIER',
  HEADCOUNT: 'HEADCOUNT',
  PAYMENT_1: 'PAYMENT_1', // Initial payment
  PRE_CAPTURE_FRAME: 'PRE_CAPTURE_FRAME',
  CAMERA: 'CAMERA',
  STUDIO_EDITOR: 'STUDIO_EDITOR',
};

const defaultLivePreferences = Object.freeze({ mirror: null, zoomed: false, confirmed: false });

const getSessionDurationMs = () => {
  const settings = getKioskSettings();
  const minutes = parseFloat(settings.sessionTimer) || 5;
  return Math.floor(minutes * 60 * 1000);
};

function formatRemainingTime(milliseconds) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}


export default function App() {
  const [path, setPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const updatePath = () => setPath(window.location.pathname);
    window.addEventListener('popstate', updatePath);
    return () => window.removeEventListener('popstate', updatePath);
  }, []);

  useEffect(() => {
    syncKioskSettings();
  }, []);

  const sessionId = path.startsWith('/gallery/') ? path.split('/')[2] : null;
  if (sessionId) return <MobileGalleryView key={sessionId} sessionId={sessionId} />;
  if (path === '/admin' || path.startsWith('/admin/')) return <AdminDashboard />;
  return <KioskApp />;
}

function KioskApp() {
  const [currentStep, setCurrentStep] = useState(STEPS.IDLE);

  const [orderDetails, setOrderDetails] = useState({
    tier: null,
    headCount: 1,
    basePrice: 0,
    totalPrice: 0,
    filter: FILTERS[0]
  });

  const [capturedPhotos, setCapturedPhotos] = useState([]);
  const [chosenFrame, setChosenFrame] = useState(null);
  const [livePreferences, setLivePreferences] = useState(defaultLivePreferences);
  const [frameCatalog, setFrameCatalog] = useState(null);
  const boothPoseLimit = captureCountForFrame(chosenFrame);
  const [sessionExpiresAt, setSessionExpiresAt] = useState(null);
  const [remainingSessionMs, setRemainingSessionMs] = useState(0);
  const [backendSession, setBackendSession] = useState(null);
  const [liveClip, setLiveClip] = useState(null);
  const [paidForGallery, setPaidForGallery] = useState(false);
  const authorized = Boolean(backendSession?.id && backendSession?.customerToken);

  useEffect(() => {
    if (!sessionExpiresAt) return undefined;

    const updateRemaining = () => {
      const remaining = sessionExpiresAt - Date.now();
      if (remaining <= 0) {
        setRemainingSessionMs(0);
        resetApp();
        return;
      }
      setRemainingSessionMs(remaining);
    };

    updateRemaining();
    const timerId = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timerId);
  }, [sessionExpiresAt]);

  const resetApp = () => {
    setLiveClip(null);
    setCurrentStep(STEPS.IDLE);
    setOrderDetails({
      tier: null,
      headCount: 1,
      basePrice: 0,
      totalPrice: 0,
      filter: FILTERS[0]
    });
    setCapturedPhotos([]);
    setFrameCatalog(null);
    setChosenFrame(null);
    setLivePreferences(defaultLivePreferences);
    setSessionExpiresAt(null);
    setRemainingSessionMs(getSessionDurationMs());
    setBackendSession(null);
    setPaidForGallery(false);
  };

  const startTimedSession = ({ session, payment } = {}) => {
    setLiveClip(null);
    setFrameCatalog(null);
    setChosenFrame(null);
    setLivePreferences(defaultLivePreferences);
    setBackendSession(session || null);
    setPaidForGallery(Boolean(session?.id && session?.customerToken && ['paid','success'].includes(payment?.status) &&
      (!payment.sessionId || payment.sessionId === session.id)));
    const duration = getSessionDurationMs();
    setSessionExpiresAt(Date.now() + duration);
    setRemainingSessionMs(duration);
    setCurrentStep(STEPS.PRE_CAPTURE_FRAME);
  };

  const renderStep = () => {
    switch (currentStep) {
      case STEPS.IDLE:
        return <LandingPage onStart={() => {
          setOrderDetails(prev => ({
            ...prev,
            tier: { id: 'basic', name: 'Basic Session', poseLimit: 1, printLimit: 1, price: 35000 },
            headCount: null,
            basePrice: 35000,
            totalPrice: 35000
          }));
          setCurrentStep(STEPS.PAYMENT_1);
        }} />;

      case STEPS.PACKAGE_TIER:
        return (
          <PackageTierView
            onNext={(tier) => {
              setOrderDetails(prev => ({ ...prev, tier }));
              setCurrentStep(STEPS.HEADCOUNT);
            }}
            onBack={() => setCurrentStep(STEPS.IDLE)}
          />
        );

      case STEPS.HEADCOUNT:
        return (
          <HeadcountView
            orderDetails={orderDetails}
            onNext={({ headCount, basePrice, totalPrice }) => {
              setOrderDetails(prev => ({ ...prev, headCount, basePrice, totalPrice }));
              setCurrentStep(STEPS.PAYMENT_1);
            }}
            onBack={() => setCurrentStep(STEPS.PACKAGE_TIER)}
          />
        );

      case STEPS.PAYMENT_1:
        return (
          <PaymentView
            title="Mulai Sesi Photobooth"
            orderDetails={orderDetails}
            onPaymentSuccess={startTimedSession}
            onBack={() => setCurrentStep(STEPS.IDLE)}
            showFeatures={true}
          />
        );

      case STEPS.PRE_CAPTURE_FRAME:
        return <BoothFramePicker authorized={authorized} frames={frameCatalog} onFramesLoaded={setFrameCatalog}
          previousFrame={chosenFrame}
          onPick={frame => {
            if (!authorized || document.hidden || !captureCountForFrame(frame)) return;
            setChosenFrame(frame);
            setCurrentStep(STEPS.CAMERA);
          }} />;

      case STEPS.CAMERA:
        if (!authorized || !chosenFrame || !boothPoseLimit) return null;
        return (
          <CameraView
            backendSession={backendSession}
            filter={orderDetails.filter}
            poseLimit={boothPoseLimit}
            frameName={chosenFrame.name}
            framePlan={chosenFrame}
            livePreferences={livePreferences}
            onLivePreferencesChange={setLivePreferences}
            onBackToFrame={() => setCurrentStep(STEPS.PRE_CAPTURE_FRAME)}
            onSessionGifCapture={setLiveClip}
            onFinishSession={(photos) => {
              if (photos.length !== boothPoseLimit) return;
              setCapturedPhotos(photos);
              setSessionExpiresAt(null);
              setCurrentStep(STEPS.STUDIO_EDITOR);
            }}
          />
        );

      case STEPS.STUDIO_EDITOR:
        return (
          <StudioEditorView
            key={backendSession?.id || 'booth-editor'}
            photos={capturedPhotos}
            frame={chosenFrame}
            liveClip={liveClip}
            paidForGallery={paidForGallery}
            backendSession={backendSession}
            onFinish={resetApp}
          />
        );

      default:
        return <LandingPage onStart={() => {
          setOrderDetails(prev => ({
            ...prev,
            tier: { id: 'basic', name: 'Basic Session', poseLimit: 20, printLimit: 1, price: 35000 },
            headCount: null,
            basePrice: 35000,
            totalPrice: 35000
          }));
          setCurrentStep(STEPS.PAYMENT_1);
        }} />;
    }
  };

  return (
    <main className="app-shell wizard-shell">
      <header className="topbar">
        <button className="brand-button" type="button" onClick={resetApp}
          disabled={authorized && [STEPS.PRE_CAPTURE_FRAME, STEPS.CAMERA, STEPS.STUDIO_EDITOR].includes(currentStep)}>
          <img src={logoJiwalu} alt="Jiwalu Photobooth" style={{ height: '58px', width: 'auto' }} />
        </button>
        {sessionExpiresAt ? (
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            border: '1px solid var(--line)',
            borderRadius: '999px',
            padding: '0.55rem 0.9rem',
            background: remainingSessionMs <= 30000 ? '#fee2e2' : 'rgba(255,255,255,0.78)',
            color: remainingSessionMs <= 30000 ? '#991b1b' : 'var(--ink)',
            fontWeight: 900,
            fontVariantNumeric: 'tabular-nums'
          }}>
            <span>Sisa sesi</span>
            <span>{formatRemainingTime(remainingSessionMs)}</span>
          </div>
        ) : null}
      </header>


      {renderStep()}
    </main>
  );
}
