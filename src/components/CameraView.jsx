import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { cameraDisconnectedMessage, captureVideoFrame, getCameraStreamForProfile, stopStream } from '../utils/camera.js';
import { getActiveProjectId, getSavedBoothCameraProfile, getKioskSettings, persistRecoveredWebcam } from '../utils/kioskConfig.js';
import { captureDslrPhoto, captureMacStill, focusMacPreview, listDslrCameras, MAC_DSLR_SELECTOR, waitForMacStillHandoff } from '../utils/dslr.js';
import useMacDslrPreview from '../utils/useMacDslrPreview.js';
import FramePoseArtwork from './FramePoseArtwork.jsx';
import { createShutterSound } from '../utils/shutterSound.js';
import { createSessionGifSampler } from '../utils/sessionGifSampler.js';
import { originalCameraGifLayout } from '../utils/gifPhotoLayout.js';
import { markMacFocusAccepted, markMacFocusStarted, measureMacScene, newMacFocusMeter, observeMacFocus } from '../utils/macSceneFocus.js';

const RetakeIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: 18, height: 18 }}>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);

const CameraIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" style={{ width: 32, height: 32, color: '#374151' }}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 0 1 5.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 0 0-1.134-.175 2.31 2.31 0 0 1-1.64-1.055l-.822-1.316a2.192 2.192 0 0 0-1.736-1.039 48.774 48.774 0 0 0-5.232 0 2.192 2.192 0 0 0-1.736 1.039l-.821 1.316Z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM18.75 10.5h.008v.008h-.008V10.5Z" />
  </svg>
);

const UpIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" style={{ width: 14, height: 14, color: '#fff' }}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
  </svg>
);

const PlayIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: 18, height: 18 }}>
    <polygon points="5 3 19 12 5 21 5 3"></polygon>
  </svg>
);

const DownloadIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: 18, height: 18 }}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
    <polyline points="7 10 12 15 17 10"></polyline>
    <line x1="12" y1="15" x2="12" y2="3"></line>
  </svg>
);

const macPrimaryButton = {
  minWidth: '7rem', color: '#111827', background: '#7dd3fc', padding: '.7rem 1.15rem',
  fontWeight: 800, borderRadius: '999px', border: 0,
};
const macSecondaryButton = {
  maxWidth: '100%', overflowWrap: 'anywhere', background: '#1f2937', color: 'white', padding: '.55rem .8rem',
  borderRadius: '999px', border: '1px solid #9ca3af',
};
const macStatusLine = { margin: '.4rem 0', fontSize: '.85rem', background: '#111827' };
const boothPhotoRail = { display: 'flex', flexDirection: 'column', gap: '0.8rem' };
const boothPhotoImage = { width: '100%', height: '100%', objectFit: 'cover', display: 'block' };
const boothPhotoCard = photo => ({
  position: 'relative',
  background: photo ? 'transparent' : '#e5e7eb',
  borderRadius: '16px',
  border: photo ? '4px solid #374151' : '4px dashed #9ca3af',
  overflow: 'hidden',
  minHeight: '80px',
});
const MAC_TIMER_PRESETS = [0, 3, 5, 10];
const MAC_TIMER_FRESH_MS = 1500;
const MAC_TIMER_GRACE_MS = 1200;
const MAC_SERIES_MIN_GAP_MS = 1000;
const MAC_SERIES_LIVE_WAIT_MS = 12000;
const MAC_SERIES_DECODE_WAIT_MS = 3000;
const LIVE_PREVIEW_ZOOM = 1.35;
const PREFERENCES_PAINT_GRACE_MS = 2500;

function macTimerDefault(value) {
  const seconds = Number(value);
  return value !== null && value !== undefined && value !== '' &&
    Number.isInteger(seconds) && seconds >= 0 && seconds <= 15 ? seconds : 3;
}

export default function CameraView({ filter, poseLimit = 5, frameName, framePlan, livePreferences, onLivePreferencesChange, onBackToFrame, onFinishSession, onSessionGifCapture, backendSession, boothContext }) {
  const videoRef = useRef(null);
  const macLiveImageRef = useRef(null);
  const paintedMacFrame = useRef(null);
  const streamRef = useRef(null);
  const dslrCapturePending = useRef(false);
  const shutterSound = useRef(null);
  const legacySoundIntent = useRef(null);
  const sessionGifSampler = useRef(null);
  const sessionGifDispatched = useRef(false);
  const originalFramePhotos = useRef([]);
  const originalCameraMode = useRef('shutter');
  const originalWithoutFocus = useRef(false);
  const pendingLegacyStep = useRef(null);
  const legacyCaptureEpoch = useRef(0);
  const currentGifView = useRef(null);
  const [collectingSessionGif, setCollectingSessionGif] = useState(false);
  const hasSavedPhoto = useRef(false);
  const pendingFrameSave = useRef(null);
  const lastFrameSave = useRef('');
  const focusRequest = useRef(null);
  const macPhotoSeries = useRef(null);
  const macReviewRef = useRef(null);
  const evaluateTimedPhoto = useRef(null);
  const sceneFocusMeter = useRef(null);
  const sceneSampleCanvas = useRef({});
  const [focusPending, setFocusPending] = useState(false);
  const [focusFrame, setFocusFrame] = useState(null);
  const [focusError, setFocusError] = useState('');
  const [focusNotice, setFocusNotice] = useState('');
  const [loadedPreview, setLoadedPreview] = useState(null);
  const [expiredPreferencePaint, setExpiredPreferencePaint] = useState(null);
  const [failedPreferenceLease, setFailedPreferenceLease] = useState(null);
  const [savingPreviewFrame, setSavingPreviewFrame] = useState(false);
  const [previewSaveError, setPreviewSaveError] = useState('');
  const [projectId] = useState(() => boothContext ? boothContext.project?.id ?? null : getActiveProjectId());
  const [cameraSettings] = useState(() => boothContext?.settings ?? getKioskSettings());
  const defaultMacTimer = macTimerDefault(cameraSettings.cameraTimer);
  const [macTimerSeconds, setMacTimerSeconds] = useState(defaultMacTimer);
  const [cameraMode, setCameraMode] = useState('shutter');
  const [macCountdown, setMacCountdown] = useState(null);
  const [macSeriesActive, setMacSeriesActive] = useState(false);
  const [macReview, setMacReview] = useState(null);
  const [reviewNotice, setReviewNotice] = useState('');
  const macTimerOptions = [...new Set([...MAC_TIMER_PRESETS, defaultMacTimer])].sort((a, b) => a - b);
  const [activeCamera, setActiveCamera] = useState(() => getSavedBoothCameraProfile(boothContext?.settings));
  const activeCameraId = activeCamera?.id;
  const [isReady, setIsReady] = useState(false);
  const [webcamFrameReady, setWebcamFrameReady] = useState(false);
  const [error, setError] = useState('');

  const [flash, setFlash] = useState(false);
  const [capturedPhotos, setCapturedPhotos] = useState([]);
  const [isRecordingBurst, setIsRecordingBurst] = useState(false);
  const [isAutoCapturing, setIsAutoCapturing] = useState(false);
  const [countdown, setCountdown] = useState(null);
  const [viewingPhotoIndex, setViewingPhotoIndex] = useState(null);
  const [isPlayingVideo, setIsPlayingVideo] = useState(false);
  const [playbackFrameIdx, setPlaybackFrameIdx] = useState(0);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const isDslr = activeCamera?.captureMode === 'dslr';
  const isMacUsb = isDslr && activeCamera?.tetherPort === MAC_DSLR_SELECTOR;
  const sessionId = backendSession?.id;
  const customerToken = backendSession?.customerToken;
  const hasBoothSession = Boolean(sessionId && customerToken);
  // The mount represents a deliberate frame confirmation. A reused
  // component must not silently transfer that permission to another session.
  const confirmedCameraSession = useRef({ sessionId, customerToken });
  const isMacRetake = macReview?.mode === 'retake';
  const isMacReview = macReview?.mode === 'review';
  const hasMacSlot = isMacRetake || capturedPhotos.length < poseLimit;
  // This is part of the current live camera, not a second view/stream. An
  // EDSDK-only camera does not expose live video to this customer view.
  const choosingLivePreferences = Boolean(livePreferences && onLivePreferencesChange && !livePreferences.confirmed &&
    hasBoothSession && (isMacUsb || !isDslr) &&
    !hasSavedPhoto.current && !capturedPhotos.length && !macReview);
  // Keep the previously visible defaults. The webcam's preview originally
  // had no effective flip; its separately configured capture mirror is left alone.
  const rawPreviewMirror = isMacUsb && Boolean(activeCamera?.mirror);
  const displayMirror = livePreferences?.mirror ?? rawPreviewMirror;
  const displayZoom = livePreferences?.zoomed ? LIVE_PREVIEW_ZOOM : 1;
  const previewTransform = displayMirror || displayZoom !== 1
    ? 'scale(' + (displayMirror ? -displayZoom : displayZoom) + ', ' + displayZoom + ')'
    : undefined;
  const {
    active: macPreviewActive, src: macPreviewSrc, frame: macPreviewFrame, error: macPreviewError,
    isCurrentPreview, start: startMacPreview, stop: stopMacPreview,
  } = useMacDslrPreview();

  useLayoutEffect(() => {
    paintedMacFrame.current = null;
  }, [activeCameraId, sessionId, customerToken]);

  const getGifSource = () => {
    if (isMacUsb) {
      const image = macLiveImageRef.current;
      const frame = paintedMacFrame.current;
      if (!image || !frame || image.currentSrc !== frame.src || !isCurrentPreview(frame)) return null;
      return { element: image, width: image.naturalWidth, height: image.naturalHeight, marker: frame.src, stream: frame.lease,
        mirror: Boolean(activeCamera?.mirror) };
    }
    const video = videoRef.current;
    if (isDslr || !streamRef.current || !video || video.readyState < 2) return null;
    return { element: video, width: video.videoWidth, height: video.videoHeight, marker: video.currentTime, stream: streamRef.current,
      mirror: activeCamera?.mirror ?? cameraSettings.mirrorCamera };
  };

  useLayoutEffect(() => { currentGifView.current = getGifSource; });
  useEffect(() => () => sessionGifSampler.current?.reset(), []);
  const discardGifPose = useCallback(() => {
    sessionGifSampler.current?.discard();
    setCollectingSessionGif(false);
  }, []);
  const captureGifSample = useCallback(() => {
    if (!document.hidden && sessionGifSampler.current) {
      try { sessionGifSampler.current.sample(currentGifView.current?.(), performance.now()); }
      catch { /* optional GIF must not interrupt the photo flow */ }
    }
  }, []);
  const beginGifPose = () => {
    if (choosingLivePreferences || !onSessionGifCapture || !hasBoothSession ||
        (isDslr && !isMacUsb) || document.hidden || typeof Worker !== 'function') return;
    sessionGifSampler.current ??= createSessionGifSampler();
    sessionGifSampler.current.begin();
    setCollectingSessionGif(true);
    captureGifSample();
  };
  const acceptGifPose = useCallback(photo => {
    if (!document.hidden) sessionGifSampler.current?.commit(photo);
    else sessionGifSampler.current?.discard();
    setCollectingSessionGif(false);
  }, []);
  const finishSessionGif = useCallback(photos => {
    if (!onSessionGifCapture || !hasBoothSession || sessionGifDispatched.current) return;
    sessionGifDispatched.current = true;
    const clip = sessionGifSampler.current?.take(framePlan ? originalFramePhotos.current : photos) || null;
    setCollectingSessionGif(false);
    onSessionGifCapture(clip);
  }, [framePlan, hasBoothSession, onSessionGifCapture]);

  // USB samples arrive on the already displayed JPEG event. A webcam's
  // already-playing <video> instead provides advancing currentTime markers.
  useEffect(() => {
    if (!collectingSessionGif || isDslr) return;
    const timer = setInterval(captureGifSample, 175);
    return () => clearInterval(timer);
  }, [collectingSessionGif, isDslr, captureGifSample]);

  const armShutterSound = () => {
    shutterSound.current ??= createShutterSound();
    shutterSound.current.arm();
  };
  const playShutterSound = useCallback(() => shutterSound.current?.play(), []);
  useEffect(() => () => shutterSound.current?.dispose(), []);

  const resetMacSeries = useCallback(() => {
    const series = macPhotoSeries.current;
    if (!series) return false;
    macPhotoSeries.current = null;
    clearTimeout(series.timer);
    setMacCountdown(null);
    setMacSeriesActive(false);
    return true;
  }, []);

  const discardPendingFrame = useCallback(() => {
    const reader = pendingFrameSave.current;
    pendingFrameSave.current = null;
    if (reader?.readyState === FileReader.LOADING) reader.abort();
  }, []);

  const discardFocusRequest = useCallback(() => {
    const request = focusRequest.current;
    focusRequest.current = null;
    if (!request) return;
    request.controller.abort();
    if (request.src?.startsWith('blob:')) URL.revokeObjectURL(request.src);
  }, []);

  const clearFocusView = useCallback(() => {
    discardFocusRequest();
    setFocusPending(false);
    setFocusFrame(null);
    setFocusError('');
  }, [discardFocusRequest]);

  const cancelMacSeries = useCallback(() => {
    if (!resetMacSeries()) return;
    discardGifPose();
    discardPendingFrame();
    setSavingPreviewFrame(false);
    clearFocusView();
  }, [resetMacSeries, discardGifPose, discardPendingFrame, clearFocusView]);

  const showMacReview = useCallback((index, message = '') => {
    resetMacSeries();
    discardPendingFrame();
    setSavingPreviewFrame(false);
    clearFocusView();
    stopMacPreview();
    if (framePlan) {
      legacyCaptureEpoch.current++;
      pendingLegacyStep.current = null;
      setIsAutoCapturing(false);
      setIsRecordingBurst(false);
      setCountdown(null);
      stopStream(streamRef.current);
      streamRef.current = null;
    }
    setError('');
    setPreviewSaveError('');
    setFocusNotice('');
    setViewingPhotoIndex(null);
    const stage = { mode: 'review', index };
    macReviewRef.current = stage;
    setMacReview(stage);
    setReviewNotice(message);
  }, [resetMacSeries, discardPendingFrame, clearFocusView, stopMacPreview, framePlan]);

  useLayoutEffect(() => {
    // A reused CameraView must never send the previous customer's drafts
    // to the editor. Changing angle within the same session keeps drafts.
    hasSavedPhoto.current = false;
    sessionGifDispatched.current = false;
    originalFramePhotos.current = [];
    originalCameraMode.current = 'shutter';
    originalWithoutFocus.current = false;
    pendingLegacyStep.current = null;
    legacyCaptureEpoch.current++;
    sessionGifSampler.current?.reset();
    setCollectingSessionGif(false);
    setCapturedPhotos([]);
    setViewingPhotoIndex(null);
    sceneFocusMeter.current = newMacFocusMeter();
    sceneSampleCanvas.current = {};
    setMacTimerSeconds(defaultMacTimer);
    setCameraMode('shutter');
    macReviewRef.current = null;
    setMacReview(null);
    setReviewNotice('');
  }, [backendSession?.id, backendSession?.customerToken, defaultMacTimer]);

  useLayoutEffect(() => {
    if (capturedPhotos.length) hasSavedPhoto.current = true;
  }, [capturedPhotos.length]);

  useLayoutEffect(() => {
    stopMacPreview();
    clearFocusView();
    setMacCountdown(null);
    setMacSeriesActive(false);
    setFocusNotice('');
    setLoadedPreview(null);
    setPreviewSaveError('');
    sceneSampleCanvas.current = {};
    return () => {
      legacySoundIntent.current = null;
      legacyCaptureEpoch.current++;
      pendingLegacyStep.current = null;
      clearTimeout(macPhotoSeries.current?.timer);
      macPhotoSeries.current = null;
      discardFocusRequest();
      discardPendingFrame();
    };
  }, [activeCameraId, activeCamera?.tetherPort, sessionId, customerToken, stopMacPreview, clearFocusView,
    discardFocusRequest, discardPendingFrame]);

  useLayoutEffect(() => {
    const stage = macReviewRef.current;
    if ((stage?.mode === 'retake' || stage?.mode === 'advance') && (error || macPreviewError)) {
      showMacReview(stage.index, (error || macPreviewError) + ' Foto lama tidak berubah.');
    } else if (!isMacUsb || (!isReady && stage?.mode !== 'retake' && macPhotoSeries.current?.phase !== 'waiting-first') || error || macPreviewError || viewingPhotoIndex !== null ||
        (macPhotoSeries.current && macPhotoSeries.current.limit !== poseLimit)) cancelMacSeries();
  }, [isMacUsb, isReady, error, macPreviewError, viewingPhotoIndex, poseLimit, cancelMacSeries, showMacReview]);

  useLayoutEffect(() => {
    if (!macPreviewActive) {
      discardPendingFrame();
      setLoadedPreview(null);
      setSavingPreviewFrame(false);
      lastFrameSave.current = '';
    }
    return discardPendingFrame;
  }, [activeCameraId, activeCamera?.tetherPort, macPreviewActive, backendSession?.id, backendSession?.customerToken, discardPendingFrame]);

  const openMacPreview = useCallback(() => {
    if (isMacUsb && hasBoothSession && !document.hidden && !focusRequest.current &&
        macReviewRef.current?.mode !== 'review' && macReviewRef.current?.mode !== 'submitted') {
      setError('');
      setFocusError('');
      startMacPreview(MAC_DSLR_SELECTOR, { sessionId, sessionToken: customerToken });
    }
  }, [isMacUsb, hasBoothSession, sessionId, customerToken, startMacPreview]);

  const retakeProfileFor = photo => (isMacUsb || framePlan) && activeCameraId === photo?.cameraId ? activeCamera : null;

  const startReviewShot = mode => {
    const previous = macReviewRef.current;
    if (!framePlan || previous?.mode !== 'review' || !hasBoothSession || document.hidden ||
        macPhotoSeries.current || dslrCapturePending.current ||
        (mode === 'advance' && capturedPhotos.length >= poseLimit) ||
        (mode === 'retake' && !retakeProfileFor(capturedPhotos[previous.index]))) return;
    const step = { mode, index: previous.index };
    macReviewRef.current = step;
    setMacReview(step);
    setReviewNotice('');
    const method = mode === 'retake'
      ? capturedPhotos[step.index].captureKind === 'preview' ? 'preview' : 'shutter'
      : originalCameraMode.current;
    setCameraMode(method);
    if (!isMacUsb || method !== 'shutter') armShutterSound();
    if (isMacUsb) {
      const series = { shots: [...capturedPhotos], limit: poseLimit, intervalMs: macTimerSeconds * 1000,
        retakeIndex: mode === 'retake' ? step.index : null, previousIndex: step.index,
        withoutFocus: mode === 'retake' ? Boolean(capturedPhotos[step.index].withoutFocus) : originalWithoutFocus.current,
        method, phase: 'waiting-first', timer: null };
      macPhotoSeries.current = series;
      setMacSeriesActive(true);
      series.timer = setTimeout(() => failMacSeries(series, 'Live belum tersedia.'), MAC_SERIES_LIVE_WAIT_MS);
      if (isReady) openMacPreview();
      else retryCameraConnection();
    } else {
      pendingLegacyStep.current = step;
      setIsReady(false);
      setWebcamFrameReady(false);
      retryCameraConnection();
    }
  };

  const cancelReviewShot = () => {
    const stage = macReviewRef.current;
    if (framePlan && (stage?.mode === 'retake' || stage?.mode === 'advance')) {
      cancelMacSeries();
      discardGifPose();
      showMacReview(stage.index);
    } else cancelMacSeries();
  };

  const beginMacRetake = () => {
    if (framePlan) { startReviewShot('retake'); return; }
    const stage = macReviewRef.current;
    if (stage?.mode !== 'review' || !hasBoothSession || document.hidden) return;
    const profile = retakeProfileFor(capturedPhotos[stage.index]);
    if (!profile?.enabled) return;
    const next = { mode: 'retake', index: stage.index };
    setCameraMode(capturedPhotos[stage.index].captureKind === 'preview' ? 'preview' : 'shutter');
    macReviewRef.current = next;
    setMacReview(next);
    setReviewNotice('');
    if (!isReady) retryCameraConnection();
    else openMacPreview();
  };

  const retryCameraConnection = () => {
    if (!hasBoothSession || document.hidden) return;
    confirmedCameraSession.current = { sessionId, customerToken };
    // First-setup recovery can read newly saved configuration. A previously
    // chosen profile always retries the same physical identity.
    if (!activeCamera && !hasSavedPhoto.current) setActiveCamera(getSavedBoothCameraProfile(boothContext?.settings));
    setCameraAttempt(value => value + 1);
  };

  const hasUsableLiveFrame = Boolean(isMacUsb && hasBoothSession && macPreviewActive && macPreviewFrame &&
    loadedPreview?.src === macPreviewFrame.src && !focusPending && !focusFrame && !savingPreviewFrame && hasMacSlot);
  const canSavePreview = hasUsableLiveFrame && lastFrameSave.current !== macPreviewFrame?.src;
  // Continue only changes screens. Once this lease has painted a real
  // JPEG, keep navigation stable while its next blob is still decoding.
  // The strict current-src check above still governs Foto, AF and sampling.
  const currentLease = macPreviewFrame?.lease;
  const preferencePaint = choosingLivePreferences && isMacUsb && macPreviewActive && !macPreviewError &&
    loadedPreview?.lease === currentLease && isCurrentPreview(loadedPreview) ? loadedPreview : null;
  const preferencePaintFresh = () => Boolean(preferencePaint && expiredPreferencePaint !== preferencePaint &&
    performance.now() - preferencePaint.displayedAt < PREFERENCES_PAINT_GRACE_MS &&
    isCurrentPreview(preferencePaint));
  const preferencesLiveReady = isReady && !error && !document.hidden &&
    (isMacUsb ? preferencePaintFresh() : webcamFrameReady);
  useEffect(() => {
    if (!preferencePaint) return undefined;
    const remaining = PREFERENCES_PAINT_GRACE_MS - (performance.now() - preferencePaint.displayedAt);
    const expiry = setTimeout(() => setExpiredPreferencePaint(preferencePaint), Math.max(0, remaining));
    return () => clearTimeout(expiry);
  }, [preferencePaint]);
  const completeLivePreferences = () => {
    if (!choosingLivePreferences || !preferencesLiveReady || document.hidden ||
        (isMacUsb && !preferencePaintFresh())) return;
    onLivePreferencesChange(previous => ({ ...previous, confirmed: true }));
  };

  const saveDraftFrame = (frame, dimensions, stillCurrent, committed, failed) => {
    if (pendingFrameSave.current || !stillCurrent()) return;
    const { width, height } = dimensions;
    const reader = new FileReader();
    pendingFrameSave.current = reader;
    setSavingPreviewFrame(true);
    setPreviewSaveError('');

    const release = () => {
      if (pendingFrameSave.current === reader) {
        pendingFrameSave.current = null;
        setSavingPreviewFrame(false);
      }
    };
    const fail = () => {
      if (pendingFrameSave.current !== reader) return;
      const current = stillCurrent();
      release();
      if (current) failed();
    };
    reader.onload = () => {
      if (pendingFrameSave.current !== reader) return;
      if (!stillCurrent() || typeof reader.result !== 'string' || !reader.result.startsWith('data:image/jpeg;base64,')) {
        fail();
        return;
      }
      const src = reader.result;
      release();
      committed({ src, frames: [src], mediaWidth: width, mediaHeight: height,
        cameraId: activeCamera.id, cameraName: activeCamera.name, captureKind: 'preview' });
    };
    reader.onerror = fail;
    reader.onabort = release;
    try { reader.readAsDataURL(frame.blob); } catch { fail(); }
  };

  const failMacSeries = (series, message) => {
    if (macPhotoSeries.current !== series) return;
    if (series.retakeIndex !== null || Number.isInteger(series.previousIndex)) {
      discardGifPose();
      showMacReview(series.retakeIndex ?? series.previousIndex, message.replace(' Tekan Foto untuk lanjut.', '') + ' Foto lama tidak berubah.');
    } else {
      cancelMacSeries();
      setPreviewSaveError(message);
    }
  };

  const completeMacPose = (series, photo, reopenLive = false) => {
    if (macPhotoSeries.current !== series || document.hidden) return;
    clearTimeout(series.timer);
    if (series.retakeIndex !== null) {
      const stage = macReviewRef.current;
      if (stage?.mode !== 'retake' || stage.index !== series.retakeIndex) return;
      setCapturedPhotos(series.shots.map((previous, idx) => idx === series.retakeIndex ? photo : previous));
      if (series.method !== 'shutter') playShutterSound();
      showMacReview(series.retakeIndex);
      return;
    }
    acceptGifPose(photo);
    series.shots.push(photo);
    const completed = [...series.shots];
    setCapturedPhotos(completed);
    if (series.method !== 'shutter') playShutterSound();
    if (framePlan) {
      originalFramePhotos.current[completed.length - 1] = photo;
      if (completed.length >= series.limit) finishSessionGif(completed);
      showMacReview(completed.length - 1);
      return;
    }
    if (completed.length >= series.limit) {
      finishSessionGif(completed);
      showMacReview(0);
      return;
    }
    beginGifPose();
    series.phase = 'waiting-live';
    setMacCountdown(0);
    series.timer = setTimeout(() => failMacSeries(series, 'Gambar live belum kembali. Tekan Foto untuk lanjut.'), MAC_SERIES_LIVE_WAIT_MS);
    if (reopenLive) openMacPreview();
  };

  const commitLiveFrame = (series = null, fromClick = false) => {
    if (!canSavePreview || macPhotoSeries.current !== series || focusRequest.current ||
        pendingFrameSave.current || !isCurrentPreview(macPreviewFrame)) return;
    if (fromClick) {
      armShutterSound();
      beginGifPose();
      if (framePlan) originalWithoutFocus.current = true;
    }
    const frame = macPreviewFrame;
    saveDraftFrame(frame, loadedPreview, () => macPhotoSeries.current === series && isCurrentPreview(frame), draft => {
      const photo = framePlan && (fromClick || series?.withoutFocus) ? { ...draft, withoutFocus:true } : draft;
      lastFrameSave.current = frame.src;
      if (series) completeMacPose(series, photo);
      else {
        acceptGifPose(photo);
        const completed = [...capturedPhotos, photo];
        setCapturedPhotos(completed);
        playShutterSound();
        if (framePlan) {
          originalFramePhotos.current[completed.length - 1] = photo;
          if (completed.length >= poseLimit) finishSessionGif(completed);
          showMacReview(completed.length - 1);
        } else if (completed.length >= poseLimit) { finishSessionGif(completed); showMacReview(0); }
      }
    }, () => {
      if (series) failMacSeries(series, 'Frame belum tersimpan. Tekan Foto untuk lanjut.');
      else { discardGifPose(); setPreviewSaveError('Frame belum tersimpan. Coba simpan lagi.'); }
    });
  };

  const savePreviewFrame = (event) => {
    if (choosingLivePreferences || event.detail > 1) return;
    if (macReviewRef.current?.mode === 'retake') beginMacPoseCapture(event, true);
    else if (!macReviewRef.current) commitLiveFrame(null, true);
  };

  const runFocusPreview = async (automatic, series = null) => {
    if (choosingLivePreferences || !isMacUsb || !hasBoothSession || !isReady || !macPreviewActive ||
      !hasMacSlot || macPhotoSeries.current !== series || focusRequest.current || pendingFrameSave.current ||
      macReviewRef.current?.mode === 'review' || !isCurrentPreview(macPreviewFrame)) return;
    const job = { controller: new AbortController(), src: '', series };
    focusRequest.current = job;
    if (sceneFocusMeter.current) markMacFocusStarted(sceneFocusMeter.current, performance.now());
    setFocusError('');
    setFocusNotice('');
    setPreviewSaveError('');
    setFocusPending(true);
    stopMacPreview(); // cooperative shutdown; the local focus route waits for USB release
    if (series) series.timer = setTimeout(() => failMacSeries(series, 'Autofocus terlalu lama. Tekan Foto untuk lanjut.'), 16000);
    try {
      const blob = await focusMacPreview(MAC_DSLR_SELECTOR, { sessionId, sessionToken: customerToken }, job.controller.signal);
      if (focusRequest.current !== job || macPhotoSeries.current !== series || document.hidden) return;
      if (automatic) {
        // Automatic AF never creates a photo draft.
        if (sceneFocusMeter.current) markMacFocusAccepted(sceneFocusMeter.current, performance.now());
        clearFocusView();
        openMacPreview();
        return;
      }
      job.src = URL.createObjectURL(blob);
      setFocusFrame({ blob, src: job.src, job });
      setFocusPending(false);
      // A returned JPEG still has to be successfully painted and read.
      clearTimeout(series.timer);
      series.timer = setTimeout(() => failMacSeries(series, 'Frame fokus belum tersimpan. Tekan Foto untuk lanjut.'),
        MAC_SERIES_DECODE_WAIT_MS);
    } catch (focusFailure) {
      if (focusRequest.current !== job) return;
      if (series && series.retakeIndex !== null) {
        showMacReview(series.retakeIndex, 'Autofocus gagal. Foto lama tidak berubah.');
        return;
      }
      if (series) cancelMacSeries();
      else clearFocusView();
      if (automatic && !document.hidden && ![401, 403, 404].includes(focusFailure.status)) {
        setFocusNotice('Fokus otomatis belum berhasil. Live dilanjutkan; tidak ada foto tersimpan.');
        openMacPreview();
      } else {
        setFocusError(focusFailure.message || 'Autofocus tidak berhasil.');
      }
    }
  };

  const runMacStill = async (series) => {
    const job = { controller: new AbortController(), src: '', series, kind: 'still' };
    focusRequest.current = job;
    setFocusError('');
    setFocusNotice('');
    setFocusPending(true);
    stopMacPreview();
    const current = () => focusRequest.current === job && macPhotoSeries.current === series && !document.hidden;
    series.timer = setTimeout(() => failMacSeries(series,
      'Shutter Canon belum memberi hasil. Tidak dicoba ulang; cek bodi kamera.'), 44000);
    try {
      await waitForMacStillHandoff(job.controller.signal);
      if (!current()) return;
      // An error may mean the physical shutter fired but transfer failed.
      // Never retry this POST or silently switch to a preview frame.
      job.src = await captureMacStill(MAC_DSLR_SELECTOR, { sessionId, sessionToken: customerToken }, job.controller.signal);
      if (!current()) return;
      setFocusFrame({ src: job.src, job });
      setFocusPending(false);
      clearTimeout(series.timer);
      series.timer = setTimeout(() => failMacSeries(series, 'Foto dari shutter belum dapat ditampilkan.'),
        MAC_SERIES_DECODE_WAIT_MS);
    } catch (error) {
      if (!current()) return;
      failMacSeries(series, error?.message || 'Shutter Canon tidak mengembalikan foto.');
    }
  };

  const takeMacPose = (series) => {
    if (!hasUsableLiveFrame || macPhotoSeries.current !== series || focusRequest.current ||
        pendingFrameSave.current || !isCurrentPreview(macPreviewFrame)) return;
    if (series.method === 'shutter') {
      runMacStill(series);
      return;
    }
    const meter = sceneFocusMeter.current;
    if (canSavePreview && (series.withoutFocus || (loadedPreview.focusReady && meter && performance.now() <= meter.readyUntil))) {
      series.timer = setTimeout(() => failMacSeries(series, 'Frame belum tersimpan. Tekan Foto untuk lanjut.'), MAC_SERIES_DECODE_WAIT_MS);
      commitLiveFrame(series);
    } else {
      runFocusPreview(false, series);
    }
  };

  const scheduleMacPose = (series, delay, first = false) => {
    if (macPhotoSeries.current !== series) return;
    clearTimeout(series.timer);
    series.phase = 'counting';
    const job = {
      deadline: performance.now() + delay,
      initialSrc: first && delay === 0 ? null : macPreviewFrame.src,
      lease: macPreviewFrame.lease,
    };
    const tick = () => {
      if (macPhotoSeries.current !== series || series.phase !== 'counting') return;
      const now = performance.now();
      const remaining = job.deadline - now;
      if (remaining > 0) {
        const seconds = Math.ceil(remaining / 1000);
        setMacCountdown(seconds);
        series.timer = setTimeout(tick, Math.max(1, remaining - (seconds - 1) * 1000));
        return;
      }
      // A suspended page may not take a late pose, even if the live
      // connection has already recovered by the time this callback runs.
      const action = now > job.deadline + MAC_TIMER_GRACE_MS ? 'wait' : evaluateTimedPhoto.current(series, job, now);
      if (action === 'wait' && now < job.deadline + MAC_TIMER_GRACE_MS) {
        setMacCountdown(0);
        series.timer = setTimeout(tick, Math.min(80, job.deadline + MAC_TIMER_GRACE_MS - now));
        return;
      }
      if (action === 'wait') failMacSeries(series, 'Belum ada gambar live baru. Tekan Foto untuk lanjut.');
      else if (action === 'cancel') cancelMacSeries();
      else {
        series.phase = 'capturing';
        setMacCountdown(null);
        action(series);
      }
    };
    tick();
  };

  // The timer always resolves against the latest committed render.
  useLayoutEffect(() => {
    evaluateTimedPhoto.current = (series, job, now) => {
      if (macPhotoSeries.current !== series || !isMacUsb || !hasBoothSession || !isReady ||
          !macPreviewActive || error || macPreviewError || document.hidden || viewingPhotoIndex !== null ||
          (series.retakeIndex === null && series.shots.length >= series.limit) ||
          (series.retakeIndex !== null && (macReviewRef.current?.mode !== 'retake' || macReviewRef.current.index !== series.retakeIndex)) ||
          focusRequest.current || pendingFrameSave.current || !isCurrentPreview(macPreviewFrame) ||
          macPreviewFrame?.lease !== job.lease) return 'cancel';
      if (!canSavePreview || macPreviewFrame.src === job.initialSrc ||
          now - loadedPreview.displayedAt > MAC_TIMER_FRESH_MS) return 'wait';
      return takeMacPose;
    };
    const series = macPhotoSeries.current;
    if (['waiting-live', 'waiting-first'].includes(series?.phase) && hasUsableLiveFrame && viewingPhotoIndex === null && !error &&
        !document.hidden && isCurrentPreview(macPreviewFrame)) {
      if (series.phase === 'waiting-first') {
        if (series.retakeIndex === null) beginGifPose();
        scheduleMacPose(series, series.intervalMs, true);
      } else scheduleMacPose(series, Math.max(MAC_SERIES_MIN_GAP_MS, series.intervalMs));
    }
  });

  const beginMacPoseCapture = (event, withoutFocus = false) => {
    const stage = macReviewRef.current;
    if (choosingLivePreferences || !hasUsableLiveFrame || event.detail > 1 || document.hidden || macPhotoSeries.current ||
        focusRequest.current || pendingFrameSave.current || !isCurrentPreview(macPreviewFrame) ||
        (stage && stage.mode !== 'retake')) return;
    const method = withoutFocus ? 'preview' : cameraMode;
    if (framePlan && !stage) originalWithoutFocus.current = withoutFocus;
    if (method !== 'shutter') armShutterSound();
    const retakeIndex = stage?.mode === 'retake' ? stage.index : null;
    if (retakeIndex === null) beginGifPose();
    const series = { shots: [...capturedPhotos], limit: poseLimit, intervalMs: macTimerSeconds * 1000,
      retakeIndex, withoutFocus, method, phase: '', timer: null };
    macPhotoSeries.current = series;
    setMacSeriesActive(true);
    setPreviewSaveError('');
    scheduleMacPose(series, series.intervalMs, true);
  };

  const onLiveFrameDisplayed = image => {
    if (!isCurrentPreview(macPreviewFrame)) return;
    paintedMacFrame.current = macPreviewFrame;
    if (choosingLivePreferences && failedPreferenceLease === macPreviewFrame.lease) setFailedPreferenceLease(null);
    if (!choosingLivePreferences && (!macReviewRef.current || macReviewRef.current.mode === 'advance')) captureGifSample();
    const meter = sceneFocusMeter.current;
    const canObserve = !choosingLivePreferences && cameraMode === 'preview' && isMacUsb && hasBoothSession && isReady &&
      viewingPhotoIndex === null && hasMacSlot && isCurrentPreview(macPreviewFrame);
    const sample = canObserve && meter ? measureMacScene(image, sceneSampleCanvas.current) : null;
    const now = performance.now();
    const decision = sample ? observeMacFocus(meter, sample, now,
      !macReviewRef.current && !macPhotoSeries.current && !focusRequest.current && !pendingFrameSave.current) : { focus: false, ready: false };
    setLoadedPreview({ src: macPreviewSrc, lease: macPreviewFrame.lease,
      width: image.naturalWidth, height: image.naturalHeight, focusReady: decision.ready, displayedAt: now });
    if (decision.focus) runFocusPreview(true);
  };

  const acceptLoadedFocusFrame = (frame, width, height) => {
    const series = frame.job.series;
    if (!series || macPhotoSeries.current !== series || (series.retakeIndex === null && series.shots.length >= series.limit)) return;
    if (frame.job.kind === 'still') {
      if (focusRequest.current !== frame.job || document.hidden) return;
      if (width * height > 40_000_000) {
        failMacSeries(series, 'Ukuran foto dari shutter tidak valid.');
        return;
      }
      clearFocusView();
      completeMacPose(series, { src: frame.src, frames: [frame.src], mediaWidth: width, mediaHeight: height,
        cameraId: activeCamera.id, cameraName: activeCamera.name, captureKind: 'shutter' }, true);
      return;
    }
    saveDraftFrame(frame, { width, height }, () => focusRequest.current === frame.job &&
      macPhotoSeries.current === series && !document.hidden, photo => {
      clearFocusView();
      if (sceneFocusMeter.current) markMacFocusAccepted(sceneFocusMeter.current, performance.now());
      completeMacPose(series, photo, true);
    }, () => failMacSeries(series, 'Frame fokus belum tersimpan. Tekan Foto untuk lanjut.'));
  };

  const finishSession = () => {
    if (capturedPhotos.length !== poseLimit || macPhotoSeries.current) return;
    if (isMacUsb) {
      showMacReview(0);
      return;
    }
    discardPendingFrame();
    clearFocusView();
    stopMacPreview();
    finishSessionGif(capturedPhotos);
    handOffAcceptedPhotos(capturedPhotos);
  };

  useEffect(() => {
    const cancelStartWhenHidden = () => {
      if (document.hidden) {
        discardGifPose();
        legacySoundIntent.current = null;
        const stage = macReviewRef.current;
        legacyCaptureEpoch.current++;
        pendingLegacyStep.current = null;
        if (stage?.mode === 'retake' || stage?.mode === 'advance') showMacReview(stage.index);
        else cancelMacSeries();
        setIsAutoCapturing(false);
        setCountdown(null);
        discardPendingFrame();
        clearFocusView();
        sceneSampleCanvas.current = {};
        if (sceneFocusMeter.current) sceneFocusMeter.current.readyUntil = -Infinity;
        setFocusNotice('');
        setSavingPreviewFrame(false);
      }
    };
    document.addEventListener('visibilitychange', cancelStartWhenHidden);
    return () => document.removeEventListener('visibilitychange', cancelStartWhenHidden);
  }, [cancelMacSeries, clearFocusView, discardPendingFrame, showMacReview, discardGifPose]);

  useEffect(() => {
    let cancelled = false;

    async function startCamera() {
      setIsReady(false);
      setWebcamFrameReady(false);
      setError('');
      stopStream(streamRef.current);
      streamRef.current = null;

      try {
        if (!hasBoothSession) throw new Error('Sesi booth belum aktif, kamera tidak dinyalakan.');
        const intent = confirmedCameraSession.current;
        if (intent.sessionId !== sessionId || intent.customerToken !== customerToken) {
          throw new Error('Sesi booth berganti. Cek ulang koneksi untuk menyalakan kamera pada sesi ini.');
        }
        if (document.hidden) throw new Error('Tab booth tidak aktif. Buka tab ini, lalu coba lagi.');
        if (!activeCamera) throw new Error('Kamera utama belum dikonfigurasi. Minta operator memilih dan menyimpannya di Device Setup.');
        if (isDslr) {
          const cameras = await listDslrCameras();
          if (cancelled) return;
          if (document.hidden) throw new Error('Tab booth tidak aktif. Buka tab ini, lalu cek ulang koneksi.');
          if (!cameras.some(camera => camera.port === activeCamera.tetherPort)) {
            throw new Error('Kamera utama tidak terdeteksi. Periksa perangkat dan sambungan, lalu cek ulang koneksi.');
          }
          setIsReady(true);
          if (isMacUsb) openMacPreview();
          return;
        }
        const resolved = await getCameraStreamForProfile(activeCamera, cameraSettings.defaultCamera || 'user');
        const { stream } = resolved;
        if (cancelled || document.hidden) {
          stopStream(stream);
          if (!cancelled) setError('Tab booth tidak aktif. Buka tab ini, lalu coba lagi.');
          return;
        }

        streamRef.current = stream;
        if (!boothContext) persistRecoveredWebcam(activeCamera, resolved, projectId);
        resolved.track.addEventListener?.('ended', () => {
          if (cancelled) return;
          stopStream(stream);
          setIsReady(false);
          setError(cameraDisconnectedMessage);
          setCountdown(null);
          setIsAutoCapturing(false);
        }, { once: true });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          if (!cancelled && resolved.track.readyState !== 'ended') {
            setIsReady(true);
            if (videoRef.current?.readyState >= 2 && videoRef.current.videoWidth > 0) setWebcamFrameReady(true);
          }
        }
      } catch (cameraError) {
        if (!cancelled) {
          stopStream(streamRef.current);
          setError(cameraError.message || 'Kamera tidak bisa diakses.');
        }
      }
    }

    // Dev StrictMode can dispose a first effect before the next microtask.
    // Do not open any sensor for an already disposed attempt.
    queueMicrotask(() => { if (!cancelled) startCamera(); });

    return () => {
      cancelled = true;
      stopStream(streamRef.current);
    };
  }, [activeCamera?.captureMode, activeCamera?.deviceId, activeCamera?.deviceLabel, activeCamera?.facingMode, activeCamera?.id, activeCamera?.tetherPort,
    cameraSettings.defaultCamera, cameraAttempt, projectId, isMacUsb, isDslr, hasBoothSession, sessionId, customerToken, openMacPreview]);

  const handleCaptureClick = () => {
    if (!hasBoothSession || document.hidden || choosingLivePreferences || isMacUsb || (!isDslr && !videoRef.current) || !isReady || isRecordingBurst || countdown !== null) return;
    if (capturedPhotos.length >= poseLimit && macReviewRef.current?.mode !== 'retake') return;
    if (!legacySoundIntent.current && !document.hidden) {
      legacySoundIntent.current = Symbol('booth-shutter');
      armShutterSound();
    }
    if (!isAutoCapturing && macReviewRef.current?.mode !== 'retake') beginGifPose();
    setIsAutoCapturing(true);
  };

  useEffect(() => {
    const step = pendingLegacyStep.current;
    if (!step || step !== macReviewRef.current || isMacUsb || !isReady ||
        (!isDslr && !webcamFrameReady) || document.hidden) return;
    pendingLegacyStep.current = null;
    handleCaptureClick();
  });

  const capturePhoto = useCallback(async () => {
    if (!hasBoothSession || document.hidden || choosingLivePreferences || isMacUsb || !isReady || isRecordingBurst) return;
    const step = macReviewRef.current;
    if (capturedPhotos.length >= poseLimit && step?.mode !== 'retake') return;
    const epoch = legacyCaptureEpoch.current;
    const isCurrent = () => legacyCaptureEpoch.current === epoch && !document.hidden &&
      (!framePlan || macReviewRef.current === step);
    const acceptFramePlanPhoto = photo => {
      if (step?.mode === 'retake') {
        setCapturedPhotos(previous => previous.map((old, index) => index === step.index ? photo : old));
        showMacReview(step.index);
      } else {
        const index = capturedPhotos.length;
        acceptGifPose(photo);
        originalFramePhotos.current[index] = photo;
        if (index + 1 >= poseLimit) finishSessionGif();
        setCapturedPhotos(previous => [...previous,photo]);
        showMacReview(index);
      }
    };
    const legacyFailure = error => {
      if (!isCurrent()) return;
      if (framePlan && (step?.mode === 'retake' || step?.mode === 'advance')) {
        discardGifPose();
        showMacReview(step.index, error + ' Foto lama tidak berubah.');
      } else {
        discardGifPose();
        setError(error);
      }
    };
    if (isDslr) {
      if (dslrCapturePending.current) return;
      dslrCapturePending.current = true;
      setError('');
    }

    const soundIntent = legacySoundIntent.current;
    const consumeShutterSound = (accepted) => {
      if (!soundIntent || legacySoundIntent.current !== soundIntent) return;
      legacySoundIntent.current = null;
      if (accepted) playShutterSound();
    };
    setIsRecordingBurst(true);
    const showFlash = () => {
      setFlash(true);
      setTimeout(() => setFlash(false), 150);
    };

    if (isDslr) {
      try {
        const result = await captureDslrPhoto(activeCamera?.tetherPort, {
          sessionId: backendSession?.id,
          sessionToken: backendSession?.customerToken,
        });
        if (!isCurrent()) return;
        if (framePlan) {
          if (typeof result?.url !== 'string' || !result.url.trim()) throw new Error('Foto belum tersedia.');
          const image = new Image();
          image.src = result.url;
          await image.decode();
          if (!isCurrent() || !image.naturalWidth || !image.naturalHeight) return;
          showFlash();
          consumeShutterSound(true);
          acceptFramePlanPhoto({ src: result.url, frames: [result.url], mediaWidth: image.naturalWidth,
            mediaHeight: image.naturalHeight, cameraId: activeCamera.id, cameraName: activeCamera.name, captureKind:'shutter' });
          return;
        }
        showFlash();
        consumeShutterSound(typeof result?.url === 'string' && Boolean(result.url.trim()));
        setCapturedPhotos(prev => {
          const newPhotos = [...prev, {
            src: result.url,
            frames: [result.url],
            cameraId: activeCamera?.id || 'camera-1',
            cameraName: activeCamera?.name || 'Posisi Kamera 1',
          }];
          return newPhotos;
        });
      } catch (captureError) {
        legacyFailure(captureError.message || 'DSLR gagal mengambil foto.');
      } finally {
        consumeShutterSound(false);
        dslrCapturePending.current = false;
        setIsRecordingBurst(false);
        setIsAutoCapturing(false);
      }
      return;
    }

    if (!videoRef.current) {
      consumeShutterSound(false);
      setIsRecordingBurst(false);
      return;
    }

    showFlash();
    const burstStream = streamRef.current;
    const burstTrack = burstStream?.getVideoTracks()[0];
    const burstFrames = [];
    let firstRaster;
    let count = 0;

    // Capture 8 frames at 150ms intervals (~1.2 seconds of animation)
    const interval = setInterval(() => {
      if (!isCurrent() || !burstTrack || burstTrack.readyState === 'ended' || streamRef.current !== burstStream) {
        clearInterval(interval);
        discardGifPose();
        consumeShutterSound(false);
        setIsRecordingBurst(false);
        setIsAutoCapturing(false);
        return;
      }
      const source = videoRef.current;
      if (source) {
        if (!burstFrames.length) firstRaster = { width:source.videoWidth, height:source.videoHeight };
        burstFrames.push(captureVideoFrame(source, { mirror: activeCamera?.mirror ?? cameraSettings.mirrorCamera }));
      }
      count++;

      if (count >= 8) {
        clearInterval(interval);
        consumeShutterSound(burstFrames.length === 8 && burstFrames.every(src => src.startsWith('data:image/jpeg;base64,')));

        const accepted = {
          src: burstFrames[0], // Main static photo is the first frame
          frames: burstFrames, // The legacy webcam burst preview frames
          mediaWidth: firstRaster?.width || 0,
          mediaHeight: firstRaster?.height || 0,
          cameraId: activeCamera?.id || 'camera-1',
          cameraName: activeCamera?.name || 'Posisi Kamera 1',
        };
        if (framePlan) {
          if (accepted.src?.startsWith('data:image/jpeg;base64,')) acceptFramePlanPhoto({ ...accepted, captureKind:'preview' });
          else legacyFailure('Foto webcam belum tersedia.');
          setIsRecordingBurst(false);
          setIsAutoCapturing(false);
          return;
        }
        if (accepted.src?.startsWith('data:image/jpeg;base64,')) acceptGifPose(accepted);
        else discardGifPose();
        setCapturedPhotos(prev => {
          const newPhotos = [...prev, accepted];
          return newPhotos;
        });

        setIsRecordingBurst(false);
        setIsAutoCapturing(false);
      }
    }, 150);
  }, [hasBoothSession, choosingLivePreferences, isReady, isDslr, isMacUsb, backendSession?.id, backendSession?.customerToken, activeCamera?.id, activeCamera?.name, activeCamera?.tetherPort, activeCamera?.mirror, cameraSettings.mirrorCamera, poseLimit, capturedPhotos.length, isRecordingBurst, playShutterSound, acceptGifPose, discardGifPose, finishSessionGif, framePlan, showMacReview]);

  useEffect(() => {
    if (!isAutoCapturing) return;
    if (capturedPhotos.length >= poseLimit && macReviewRef.current?.mode !== 'retake') {
      setIsAutoCapturing(false);
      return;
    }

    // Do not count down while recording the burst or not ready
    if (isRecordingBurst || !isReady) return;

    if (isMacUsb) {
      setIsAutoCapturing(false);
      setCountdown(null);
      return;
    }
    if (countdown === null) {
      // Start countdown at configured timer or default to 3
      const timer = parseInt(cameraSettings.cameraTimer, 10);
      setCountdown(isNaN(timer) ? 3 : timer);
      return;
    }

    if (countdown > 0) {
      // Tick down after 1 second
      const timerId = setTimeout(() => {
        setCountdown(countdown - 1);
      }, 1000);
      return () => clearTimeout(timerId);
    } else if (countdown === 0) {
      // Reached zero, take photo
      setCountdown(null);
      capturePhoto();
    }
  }, [isAutoCapturing, capturedPhotos.length, poseLimit, countdown, isMacUsb, isRecordingBurst, isReady, capturePhoto, cameraSettings.cameraTimer]);

  const removePhoto = (indexToRemove) => {
    cancelMacSeries();
    sessionGifSampler.current?.remove(capturedPhotos[indexToRemove]);
    setCapturedPhotos(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const thumbnailSlots = Array.from({ length: poseLimit });

  useEffect(() => {
    setIsPlayingVideo(false);
    setPlaybackFrameIdx(0);
  }, [viewingPhotoIndex]);

  useEffect(() => {
    let interval;
    if (isPlayingVideo && viewingPhotoIndex !== null) {
      const frames = capturedPhotos[viewingPhotoIndex]?.frames;
      if (frames && frames.length > 0) {
        interval = setInterval(() => {
          setPlaybackFrameIdx(prev => (prev + 1) % frames.length);
        }, 150);
      }
    }
    return () => clearInterval(interval);
  }, [isPlayingVideo, viewingPhotoIndex, capturedPhotos]);

  const selectedReviewPhoto = isMacReview ? capturedPhotos[macReview.index] : null;
  const canRetakeReviewPhoto = Boolean(retakeProfileFor(selectedReviewPhoto)?.enabled && hasBoothSession);
  const selectReviewPose = index => {
    if (macReviewRef.current?.mode !== 'review' || !capturedPhotos[index]) return;
    const stage = { mode: 'review', index };
    macReviewRef.current = stage;
    setMacReview(stage);
    setReviewNotice('');
  };
  const handOffAcceptedPhotos = photos => {
    if (!framePlan) { onFinishSession(photos); return; }
    // A retake replaces the image, not the reference layout for this session.
    onFinishSession(photos,originalCameraGifLayout(originalFramePhotos.current[0]));
  };

  const continueFromMacReview = () => {
    if (macReviewRef.current?.mode !== 'review' || !hasBoothSession || document.hidden || capturedPhotos.length !== poseLimit) return;
    macReviewRef.current = { mode: 'submitted' };
    if (framePlan) finishSessionGif(capturedPhotos);
    handOffAcceptedPhotos([...capturedPhotos]);
  };

  const mayChangeFrame = Boolean(onBackToFrame) && !isMacReview && !isMacRetake &&
    !hasSavedPhoto.current && !capturedPhotos.length && !isAutoCapturing && countdown === null &&
    !isRecordingBurst && !macSeriesActive && !focusPending && !savingPreviewFrame;
  const returnToFrame = () => {
    if (mayChangeFrame && !macPhotoSeries.current && !dslrCapturePending.current &&
        !focusRequest.current && !pendingFrameSave.current) onBackToFrame();
  };

  return (
    <section className={'camera-fullscreen-workspace' + (choosingLivePreferences ? ' camera-live-preferences'
      : framePlan ? ' camera-frame-workspace' : isMacUsb ? ' camera-fullscreen-workspace--scroll-rail' : '')}
      aria-label={isMacReview ? 'Tinjau foto' : undefined} aria-labelledby={choosingLivePreferences ? 'camera-preference-title' : undefined}
      style={{
        display: 'grid',
        gridTemplateColumns: choosingLivePreferences ? 'minmax(0, 1fr)' : framePlan ? undefined : 'minmax(0, 1fr) 280px',
        gap: choosingLivePreferences ? undefined : '1.5rem',
        width: choosingLivePreferences ? undefined : 'calc(100% - 2rem)',
        maxWidth: choosingLivePreferences ? undefined : '1600px',
        margin: '0 auto',
        padding: '0'
      }}>

      {choosingLivePreferences && <header className="camera-live-preference-header">
        <h1 id="camera-preference-title">Pilih preferensi Anda</h1>
        {frameName && <div className="camera-live-preference-frame">
          <span>Frame: {frameName} · {poseLimit} jepretan</span>
          {mayChangeFrame && <button type="button" onClick={returnToFrame}>Ganti frame</button>}
        </div>}
      </header>}
      {/* Keep exactly the same camera pane and actual media element when
          Continue turns preference controls into the normal photo controls. */}
      <div key="camera-pane" className="camera-booth-main" style={{ position: 'relative', background: 'black', borderRadius: '16px', overflow: 'hidden',
        ...(choosingLivePreferences ? {} : { aspectRatio: '16/11', maxHeight: 'calc(100svh - 120px)' }),
        display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {!choosingLivePreferences && collectingSessionGif && !isMacReview &&
          <span className="booth-session-gif-cue">Cuplikan GIF lokal</span>}
        {isMacReview ? (
          <>
            <h2 className="sr-only">Tinjau foto</h2>
            {selectedReviewPhoto && <img className="mac-review-main-image" src={selectedReviewPhoto.src} alt={`Pratinjau pose ${macReview.index + 1}`}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />}
            <span className="sr-only" aria-live="polite">{`Pose ${macReview.index + 1} dari ${capturedPhotos.length}`}</span>
            {!framePlan && <div className="mac-review-actions">
              {reviewNotice && <p role="alert">{reviewNotice}</p>}
              <div className="mac-review-buttons">
                <button type="button" aria-label={`Foto ulang pose ${macReview.index + 1}`} disabled={!canRetakeReviewPhoto}
                  onClick={beginMacRetake} style={macSecondaryButton}>
                  Foto ulang
                </button>
              </div>
            </div>}
          </>
        ) : (
        <>
        {isDslr ? (
          <>
            {focusFrame || macPreviewSrc ? (
              <img ref={focusFrame ? null : macLiveImageRef} src={focusFrame?.src || macPreviewSrc} alt={focusFrame ? (focusFrame.job.kind === 'still' ? 'Foto baru Canon' : 'Frame untuk cek fokus') : 'Live preview Canon USB'}
                onLoad={event => {
                  const image = event.currentTarget;
                  const src = focusFrame?.src || macPreviewSrc;
                  if (image.currentSrc === src && image.naturalWidth > 0 && image.naturalHeight > 0) {
                    if (focusFrame) acceptLoadedFocusFrame(focusFrame, image.naturalWidth, image.naturalHeight);
                    else onLiveFrameDisplayed(image);
                  }
                }}
                onError={event => {
                  if (choosingLivePreferences && !focusFrame) {
                    const image = event.currentTarget;
                    const failedSrc = image.currentSrc || image.getAttribute('src');
                    // A superseded image's error must not revoke the current
                    // lease's newer paint proof.
                    if (isCurrentPreview(macPreviewFrame) && failedSrc === macPreviewFrame.src) {
                      paintedMacFrame.current = null;
                      setLoadedPreview(null);
                      setFailedPreferenceLease(macPreviewFrame.lease);
                    }
                    return;
                  }
                  const stage = macReviewRef.current;
                  if (stage?.mode === 'retake') showMacReview(stage.index, 'Frame baru gagal ditampilkan. Foto lama tidak berubah.');
                  else if (focusFrame || macPhotoSeries.current) {
                    if (framePlan && macPhotoSeries.current) failMacSeries(macPhotoSeries.current, 'Frame baru tidak bisa ditampilkan.');
                    else {
                      cancelMacSeries();
                      setFocusError('Frame baru tidak bisa ditampilkan.');
                    }
                  }
                }}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', transform: focusFrame ? (rawPreviewMirror ? 'scaleX(-1)' : undefined) : previewTransform }} />
            ) : (
              <div style={{ color: 'white', textAlign: 'center', padding: '2rem', alignSelf: 'flex-start' }}>
                <CameraIcon />
                <p role="status" style={{ margin: '1rem 0 .35rem', fontWeight: 800 }}>
                  {isMacUsb
                    ? focusPending ? (macPhotoSeries.current?.method === 'shutter' ? 'Menunggu shutter Canon…' : 'Memfokuskan…') : macPreviewActive ? 'Menyalakan live Canon…' : macPreviewError ? 'Live Canon terhenti' : isReady ? 'Live Canon belum aktif' : 'Mengecek koneksi Canon…'
                    : isReady ? 'DSLR terdeteksi' : 'Mengecek DSLR'}
                </p>
                <p style={{ margin: 0, color: '#d1d5db', fontSize: '.9rem' }}>
                  {choosingLivePreferences ? 'Lanjut tersedia setelah live tampil.'
                    : isMacUsb ? 'Tombol Foto aktif setelah gambar muncul.' : 'Tekan tombol kamera untuk mengambil foto.'}
                </p>
              </div>
            )}
            {choosingLivePreferences && isMacUsb && !error && (
              <div className="camera-live-preference-state">
                {macPreviewError && <p role="alert">{macPreviewError}</p>}
                {!macPreviewError && currentLease && failedPreferenceLease === currentLease &&
                  <p role="status">Gambar live tidak bisa ditampilkan. Tunggu gambar berikutnya atau nyalakan ulang live.</p>}
                {preferencePaint && !preferencesLiveReady &&
                  <p role="status">Belum ada gambar live baru. Tunggu gambar berikutnya atau nyalakan ulang live.</p>}
                {macPreviewActive
                  ? <button type="button" onClick={stopMacPreview}>Stop live</button>
                  : isReady && <button type="button" onClick={openMacPreview}>
                    {macPreviewError ? 'Coba lagi live' : 'Nyalakan lagi live'}
                  </button>}
              </div>
            )}
            {!choosingLivePreferences && isMacUsb && (
              <>
                <label className="booth-capture-mode">
                  <select aria-label="Mode kamera" value={cameraMode} disabled={macSeriesActive || focusPending || Boolean(focusFrame)}
                    onChange={event => {
                      if (!macPhotoSeries.current && !focusRequest.current) {
                        const mode = event.target.value === 'preview' ? 'preview' : 'shutter';
                        if (macReviewRef.current?.mode !== 'retake') {
                          originalCameraMode.current = mode;
                          originalWithoutFocus.current = false;
                        }
                        setCameraMode(mode);
                      }
                    }}
                    style={{ ...macSecondaryButton, padding: '.35rem .65rem', colorScheme: 'dark' }}>
                    <option value="shutter">Foto shutter Canon</option>
                    <option value="preview">Foto live (tanpa shutter)</option>
                  </select>
                </label>
                <label style={{ position: 'absolute', zIndex: 15, top: '.65rem', right: '.75rem', fontSize: '.85rem', color: 'white' }}>
                  <span className="sr-only">Timer foto</span>
                  <select aria-label="Timer foto" value={macTimerSeconds}
                    disabled={macSeriesActive || focusPending || Boolean(focusFrame)}
                    onChange={event => setMacTimerSeconds(Number(event.target.value))}
                    style={{ ...macSecondaryButton, padding: '.35rem .65rem', colorScheme: 'dark' }}>
                    {macTimerOptions.map(seconds => (
                      <option key={seconds} value={seconds}>{seconds === 0 ? 'Tanpa timer' : `Timer ${seconds} dtk`}</option>
                    ))}
                  </select>
                </label>
                {(macSeriesActive || isMacRetake) && (
                  <span aria-live="polite" style={{ position: 'absolute', zIndex: 15, left: '.75rem', top: '2.95rem',
                    background: '#111827', color: 'white', fontWeight: 700, fontSize: '.85rem', padding: '.35rem .65rem', borderRadius: '999px' }}>
                    {isMacRetake ? `Retake pose ${macReview.index + 1}` : `Pose ${Math.min(capturedPhotos.length + 1, poseLimit)}/${poseLimit}`}
                  </span>
                )}
                {macCountdown !== null && (
                  <div role="status" aria-label={macCountdown ? `${macCountdown} detik` : 'Menunggu gambar baru'}
                    style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none',
                      zIndex: 14, color: 'white', fontSize: macCountdown ? 'clamp(2.75rem, 9vw, 7rem)' : '1rem',
                      fontWeight: 800, textShadow: '0 2px 15px #000, 0 2px 4px #000' }}>
                    {framePlan && macCountdown ? <span className="camera-smile-countdown"><small>Senyum!</small>{macCountdown}</span>
                      : macCountdown || 'Menunggu gambar…'}
                  </div>
                )}
              <div style={{ position: 'absolute', zIndex: 15, bottom: '1rem', left: '1rem', right: '1rem', textAlign: 'center', color: 'white' }}>
                <div className="mac-photo-control-row">
                  <div className="mac-photo-side mac-photo-side-start">
                    {isMacRetake ? (
                      <button type="button" onClick={framePlan ? cancelReviewShot : () => showMacReview(macReview.index)} style={macSecondaryButton}>Batal retake</button>
                    ) : macPreviewActive ? (
                      <button type="button" onClick={() => {
                        cancelMacSeries();
                        stopMacPreview();
                        sceneSampleCanvas.current = {};
                        if (sceneFocusMeter.current) sceneFocusMeter.current.readyUntil = -Infinity;
                      }} style={macSecondaryButton}>Stop live</button>
                    ) : !macSeriesActive && focusPending ? (
                      <button type="button" onClick={clearFocusView} style={macSecondaryButton}>Batal autofocus</button>
                    ) : !macSeriesActive && focusFrame ? (
                      <button type="button" disabled={savingPreviewFrame}
                        onClick={() => { clearFocusView(); openMacPreview(); }} style={macSecondaryButton}>Buang &amp; kembali live</button>
                    ) : null}
                  </div>
                  <button type="button" className="mac-photo-main" aria-label={isMacRetake ? 'Foto ulang' : 'Foto'} disabled={!hasUsableLiveFrame || macSeriesActive}
                    onClick={event => beginMacPoseCapture(event)} style={macPrimaryButton}>
                    {focusPending || focusFrame ? (macPhotoSeries.current?.method === 'shutter' ? 'Memotret…' : 'Memfokuskan…') : isMacRetake ? 'Foto ulang' : 'Foto'}
                  </button>
                  <div className="mac-photo-side mac-photo-side-end">
                    {macSeriesActive && !isMacRetake ? (
                      <button type="button" onClick={framePlan ? cancelReviewShot : cancelMacSeries} style={macSecondaryButton}>{framePlan ? 'Batal foto' : 'Batal rangkaian'}</button>
                    ) : macPreviewActive && !macSeriesActive && cameraMode === 'preview' ? (
                      <button type="button" disabled={!canSavePreview} onClick={savePreviewFrame}
                        title={isMacRetake ? 'Foto ulang tanpa autofocus, mengikuti timer' : 'Ambil sekarang tanpa autofocus atau timer'} style={macSecondaryButton}>
                        {savingPreviewFrame ? 'Menyimpan…' : 'Foto tanpa AF'}
                      </button>
                    ) : !macPreviewActive && isReady && hasBoothSession && !focusPending && !focusFrame && (
                      <button type="button" onClick={openMacPreview} style={macSecondaryButton}>
                        {macPreviewError || focusError ? 'Coba lagi live' : 'Nyalakan lagi live'}
                      </button>
                    )}
                  </div>
                </div>
                {focusFrame?.job.kind !== 'still' && focusFrame && (
                  <p role="status" style={macStatusLine}>Autofocus diminta; menunggu frame baru. Canon tidak melaporkan fokus terkunci.</p>
                )}
                {!hasBoothSession && <p role="alert">Mulai sesi booth yang aktif terlebih dahulu.</p>}
                {capturedPhotos.length >= poseLimit && macPreviewActive && !isMacRetake && (
                  <button type="button" onClick={finishSession}
                    style={{ color: '#111827', background: 'white', padding: '.55rem .8rem', borderRadius: '999px', border: 0 }}>
                    Tinjau foto
                  </button>
                )}
                {focusNotice && <p role="status" style={macStatusLine}>{focusNotice}</p>}
                {focusError && <p role="alert" style={{ color: '#fecaca', background: '#111827' }}>{focusError} Belum ada pose baru.</p>}
                {previewSaveError && <p role="alert" style={{ color: '#fecaca', background: '#111827' }}>{previewSaveError}</p>}
                {macPreviewError && <p role="alert" style={{ color: '#fecaca', background: '#111827' }}>{macPreviewError}</p>}
              </div>
              </>
            )}
          </>
        ) : (
          <video
            ref={videoRef}
            playsInline
            muted
            onLoadedData={event => {
              const video = event.currentTarget;
              if (video.srcObject && video.srcObject === streamRef.current && video.videoWidth > 0) setWebcamFrameReady(true);
            }}
            style={{ filter: filter?.css || 'none', width: '100%', height: '100%', objectFit: 'cover', transform: previewTransform }}
          />
        )}

        {framePlan && !isMacReview && ((macPhotoSeries.current?.phase === 'capturing' && focusPending) || isRecordingBurst) &&
          <span className="camera-smile-shutter" aria-live="polite">Senyum!</span>}
        {flash && (
          <div style={{
            position: 'absolute', inset: 0, background: 'white', zIndex: 50, opacity: 0.8
          }}></div>
        )}

        {countdown !== null && (
          <div style={{
            position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'white', fontSize: '8rem', fontWeight: 'bold', textShadow: '0 4px 20px rgba(0,0,0,0.5)', zIndex: 40
          }}>
            {framePlan && countdown > 0 ? <span className="camera-smile-countdown"><small>Senyum!</small>{countdown}</span> : countdown}
          </div>
        )}

        {!isMacUsb && !isReady && !error && <div style={{ position: 'absolute', color: 'white' }}>Menyalakan kamera...</div>}
        {error && (
          <div style={{ position: 'absolute', zIndex: 20, maxWidth: '80%', padding: '1rem', borderRadius: '12px', background: 'rgba(17,24,39,.88)', color: 'white', textAlign: 'center' }}>
            <div role="alert" style={{ marginBottom: '.45rem', color: '#fecaca' }}>{error}</div>
            {activeCamera && <p style={{ margin: '0 0 .65rem', fontSize: '.85rem' }}>Untuk mengganti kamera, minta operator membuka Device Setup.</p>}
            <div style={{ display: 'flex', justifyContent: 'center', gap: '0.6rem' }}>
              <button type="button" onClick={retryCameraConnection} style={{ padding: '0.55rem .8rem', border: 0, borderRadius: '999px', background: '#40a3eb', color: 'white', fontWeight: 800, cursor: 'pointer' }}>{isDslr ? "Cek ulang koneksi" : "Coba lagi"}</button>
            </div>
          </div>
        )}

        {/* Center Capture Button */}
        {!choosingLivePreferences && !isMacUsb && isReady && capturedPhotos.length < poseLimit && !isAutoCapturing && (
          <>
            <button
              onClick={handleCaptureClick}
              aria-label="Ambil foto"
              disabled={isRecordingBurst || countdown !== null || macPreviewActive}
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                width: '80px',
                height: '80px',
                borderRadius: '999px',
                background: isRecordingBurst ? 'rgba(239, 68, 68, 0.7)' : 'rgba(156, 163, 175, 0.7)', // Red when recording
                backdropFilter: 'blur(4px)',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10,
                transition: 'transform 0.1s'
              }}
              onMouseDown={(e) => e.currentTarget.style.transform = 'translate(-50%, -50%) scale(0.95)'}
              onMouseUp={(e) => e.currentTarget.style.transform = 'translate(-50%, -50%) scale(1)'}
            >
              <CameraIcon />
            </button>

            {/* Small Arrow Button */}
            <button
              style={{
                position: 'absolute',
                bottom: '40px',
                left: '50%',
                transform: 'translateX(-50%)',
                width: '32px',
                height: '32px',
                borderRadius: '999px',
                background: 'rgba(0, 0, 0, 0.6)',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10
              }}
            >
              <UpIcon />
            </button>
          </>
        )}

        {!framePlan && capturedPhotos.length >= poseLimit && !isMacRetake && !(isMacUsb && macPreviewActive) && (
          <div style={{
            position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'rgba(0,0,0,0.6)', zIndex: 20
          }}>
            <button onClick={finishSession} style={{
              padding: '1rem 3rem', background: 'white', color: 'black', borderRadius: '999px', fontSize: '1.2rem', fontWeight: 'bold', border: 'none', cursor: 'pointer', boxShadow: '0 10px 30px rgba(0,0,0,0.3)'
            }}>
              {isMacUsb ? 'Tinjau foto' : 'LANJUTKAN'}
            </button>
          </div>
        )}
        </>
        )}
      </div>

      {choosingLivePreferences && <footer className="camera-live-preference-footer">
        <p>Mirror dan zoom hanya mengubah pratinjau, bukan foto atau GIF.</p>
        <div className="camera-live-preference-actions">
          <button type="button" aria-label="Mirror pratinjau" aria-pressed={displayMirror}
            onClick={() => onLivePreferencesChange(previous => ({ ...previous, mirror: !(previous.mirror ?? rawPreviewMirror) }))}>
            <strong>Mirror</strong><small>{displayMirror ? 'Aktif' : 'Non-mirror'}</small>
          </button>
          <button type="button" aria-label="Zoom pratinjau" aria-pressed={displayZoom !== 1}
            onClick={() => onLivePreferencesChange(previous => ({ ...previous, zoomed: !previous.zoomed }))}>
            <strong>Zoom</strong><small>{displayZoom !== 1 ? '1,35×' : 'Normal'}</small>
          </button>
          <button type="button" className="camera-live-preference-next" disabled={!preferencesLiveReady}
            onClick={completeLivePreferences}>Lanjut</button>
        </div>
      </footer>}

      {!choosingLivePreferences && framePlan && <>
        <aside className="camera-progress-frame" aria-label="Satu frame sesi foto">
          <header><strong>{framePlan.name}</strong><span>{capturedPhotos.length} dari {poseLimit} foto</span></header>
          <FramePoseArtwork layout={framePlan.custom} previewUrl={framePlan.custom.frameImage}
            className="camera-progress-art" label="Pratinjau frame sesi" matchPrint
            slotPhotos={framePlan.defaults.map(group => capturedPhotos[group])}
            selectedSlot={isMacReview ? framePlan.defaults.indexOf(macReview.index) : null}
            onSelectSlot={isMacReview ? index => selectReviewPose(framePlan.defaults[index]) : undefined} />
        </aside>
        <div className="camera-frame-actions">
          {isMacReview ? <>
            {reviewNotice && <p role="alert">{reviewNotice}</p>}
            <button type="button" onClick={beginMacRetake} disabled={!canRetakeReviewPhoto}
              aria-label={'Foto ulang pose ' + (macReview.index + 1)}>Foto ulang</button>
            {capturedPhotos.length < poseLimit
              ? <button type="button" onClick={() => startReviewShot('advance')}>Foto berikutnya</button>
              : <button type="button" onClick={continueFromMacReview}>Selanjutnya</button>}
          </> : <>
            {mayChangeFrame && <button type="button" onClick={returnToFrame}>Ganti frame</button>}
            {!isMacUsb && macReview &&
              <button type="button" onClick={cancelReviewShot}>{isMacRetake ? 'Batal retake' : 'Batal foto'}</button>}
          </>}
        </div>
      </>}
      {/* Standalone/legacy consumer does not have a pinned frame. */}
      {!choosingLivePreferences && !framePlan && <div className="camera-booth-photo-rail" role={isMacUsb ? 'region' : undefined}
        aria-label={isMacUsb ? 'Daftar foto' : undefined} tabIndex={isMacUsb ? 0 : undefined}
        style={{ ...boothPhotoRail, height: '100%' }}>
        {mayChangeFrame &&
          <button type="button" onClick={returnToFrame} style={macSecondaryButton}>Ganti frame</button>}
        {thumbnailSlots.map((_, idx) => {
          const photo = capturedPhotos[idx];
          return (
            <div key={idx} className="camera-booth-photo-card" style={{
              ...boothPhotoCard(photo),
              flex: 1,
              cursor: photo && !isMacUsb ? 'pointer' : 'default'
            }} onClick={() => { if (photo && !isMacUsb && !isMacReview) setViewingPhotoIndex(idx); }}>
              {photo && (
                <>
                  <img src={photo.src} alt={isMacReview ? '' : `Shot ${idx + 1}`} style={boothPhotoImage} />
                  {isMacReview && <button type="button" className="mac-review-select" aria-label={`Lihat pose ${idx + 1}`}
                    aria-pressed={macReview.index === idx} onClick={() => selectReviewPose(idx)} />}
                  {/* Legacy immediate remove; Canon's safe replacement is review-only. */}
                  {!isMacUsb && !isMacReview && <button
                    onClick={(e) => { e.stopPropagation(); removePhoto(idx); }}
                    style={{
                      position: 'absolute',
                      top: '0',
                      right: '0',
                      background: 'white',
                      border: 'none',
                      borderBottomLeftRadius: '12px',
                      padding: '4px 6px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: '-2px 2px 5px rgba(0,0,0,0.1)'
                    }}
                  >
                    <RetakeIcon />
                  </button>}
                </>
              )}
            </div>
          );
        })}
        {isMacUsb && (
          <div className="camera-booth-rail-footer">
            {isMacReview && <button type="button" disabled={capturedPhotos.length !== poseLimit} onClick={continueFromMacReview} style={macPrimaryButton}>
              Selanjutnya
            </button>}
          </div>
        )}
      </div>}

      {/* Fullscreen Viewer Modal */}
      {!isMacReview && viewingPhotoIndex !== null && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.95)', display: 'flex', flexDirection: 'column', color: 'white' }}>
          {/* Top Bar */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '1.5rem', gap: '1.5rem', alignItems: 'center' }}>
            <button onClick={() => { removePhoto(viewingPhotoIndex); setViewingPhotoIndex(null); }} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'transparent', color: 'white', border: 'none', cursor: 'pointer', fontSize: '1rem', fontWeight: 'bold' }}>
              <RetakeIcon /> Retake
            </button>
            <button onClick={() => setIsPlayingVideo(!isPlayingVideo)} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'transparent', color: 'white', border: 'none', cursor: 'pointer', fontSize: '1rem', fontWeight: 'bold' }}>
              <PlayIcon /> {isPlayingVideo ? 'Stop Video' : 'Play Video'}
            </button>

            <button onClick={() => setViewingPhotoIndex(null)} style={{ background: 'transparent', color: '#9ca3af', border: 'none', cursor: 'pointer', fontSize: '1.5rem', marginLeft: '1rem' }}>
              ✕
            </button>
          </div>

          {/* Main Image View */}
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
            <button
              onClick={() => setViewingPhotoIndex(prev => Math.max(0, prev - 1))}
              style={{ position: 'absolute', left: '3rem', background: 'transparent', border: 'none', color: 'white', fontSize: '2.5rem', cursor: 'pointer', opacity: viewingPhotoIndex > 0 ? 1 : 0.2 }}
              disabled={viewingPhotoIndex === 0}
            >
              ‹
            </button>

            <img
              src={isPlayingVideo && capturedPhotos[viewingPhotoIndex].frames ? capturedPhotos[viewingPhotoIndex].frames[playbackFrameIdx] : capturedPhotos[viewingPhotoIndex].src}
              style={{ maxWidth: '80%', maxHeight: '90%', objectFit: 'contain', borderRadius: '16px' }}
            />

            <button
              onClick={() => setViewingPhotoIndex(prev => Math.min(capturedPhotos.length - 1, prev + 1))}
              style={{ position: 'absolute', right: '3rem', background: 'transparent', border: 'none', color: 'white', fontSize: '2.5rem', cursor: 'pointer', opacity: viewingPhotoIndex < capturedPhotos.length - 1 ? 1 : 0.2 }}
              disabled={viewingPhotoIndex === capturedPhotos.length - 1}
            >
              ›
            </button>
          </div>

          {/* Pager Dots */}
          <div style={{ padding: '2rem', display: 'flex', justifyContent: 'center', gap: '0.8rem' }}>
            {capturedPhotos.map((_, i) => (
              <div
                key={i}
                onClick={() => setViewingPhotoIndex(i)}
                style={{
                  width: i === viewingPhotoIndex ? '32px' : '8px',
                  height: '8px',
                  borderRadius: '4px',
                  background: i === viewingPhotoIndex ? 'white' : 'rgba(255,255,255,0.3)',
                  cursor: 'pointer',
                  transition: 'all 0.3s'
                }}
              ></div>
            ))}
          </div>
        </div>
      )}

    </section>
  );
}
