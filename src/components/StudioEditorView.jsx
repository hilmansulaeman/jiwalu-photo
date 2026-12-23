import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import FramePoseArtwork from './FramePoseArtwork.jsx';
import { composeFramedLiveClip, composePhotoOutputs } from '../utils/photoConfig.js';
import { getBoothPhotoFilterStyle } from '../utils/boothPhotoFilters.js';
import { BOOTH_PHOTO_EFFECTS, fillGroupPhotos, chooseGroupPhoto, photosForFrameSlots, makePrintPlan } from '../utils/boothPhotoPlan.js';
import { readLANGalleryOrigin, saveLANGalleryResult } from '../utils/boothPhotoDelivery.js';
import { isSessionGifData } from '../utils/sessionGifSampler.js';
import { useSessionGifEncoder } from '../utils/useSessionGifEncoder.js';
import { createPoseSlideshowClip } from '../utils/poseSlideshow.js';
import { DEFAULT_PHOTO_CROP, MIN_PHOTO_ZOOM, MAX_PHOTO_ZOOM, normalizePhotoCrop } from '../utils/photoCrop.js';

const STEPS = ['Pilih foto', 'Filter', 'Preview & Cetak'];
const [POSE_STEP, FILTER_STEP, OUTPUT_STEP] = [0, 1, 2];
const NO_CROPS = Object.freeze({});
const RESULT_TABS = ['LIVE', 'FOTO', 'GIF'];
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const downloadName = 'jiwalu-hasil-cetak.jpg';
function DownloadPoses({ photos }) {
  return <details>
    <summary>Unduh masing-masing pose di perangkat ini</summary>
    <div className="booth-photo-buttons">
      {photos.map((photo, index) => <a key={index} href={photo.src} download={`jiwalu-pose-${index + 1}.jpg`}>Pose {index + 1}</a>)}
    </div>
  </details>;
}

export default function StudioEditorView({ photos, cameraGifLayout, frame, liveClip, paidForGallery, backendSession, onFinish }) {
  const { gif:stillSlideshow, encode:encodeStillSlideshow } = useSessionGifEncoder('poses');
  const { gif:liveReplay, encode:encodeFramedLive } = useSessionGifEncoder('live');
  useEffect(() => {
    void encodeStillSlideshow(signal => createPoseSlideshowClip(photos, signal, {cameraLayout:cameraGifLayout}));
  }, [encodeStillSlideshow, photos, cameraGifLayout]);
  const [step, setStep] = useState(POSE_STEP);
  const [placed, setPlaced] = useState({});
  const [selectedOpening, setSelectedOpening] = useState(null);
  const [crops, setCrops] = useState({});
  const [cropDraft, setCropDraft] = useState(null);
  const cropDialog = useRef(null);
  const cropTrigger = useRef(null);
  const heading = useRef(null);
  const previousStep = useRef(POSE_STEP);
  const [effect, setEffect] = useState('ORIGINAL');
  const [mirrorPhoto, setMirrorPhoto] = useState(false);
  const [renderRetry, setRenderRetry] = useState(0);
  const [rendered, setRendered] = useState(null);
  const [painted, setPainted] = useState(null);
  const [delivery, setDelivery] = useState(null);
  const [lanOrigin, setLanOrigin] = useState('');
  const [checkedLAN, setCheckedLAN] = useState(false);
  const [qrIntent, setQRIntent] = useState(null);
  const [qrFailed, setQRFailed] = useState(false);
  const launchedQR = useRef(null);
  const [isSaving, setIsSaving] = useState(false);
  const [resultTab, setResultTab] = useState('FOTO');
  const [focusedTab, setFocusedTab] = useState('FOTO');
  const [motionIntent, setMotionIntent] = useState('auto');
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  const [reducedMotion, setReducedMotion] = useState(() => Boolean(window.matchMedia?.(REDUCED_MOTION)?.matches));
  const [confirmRestart, setConfirmRestart] = useState(false);
  const restartButton = useRef(null);
  const restartPrompt = useRef(null);
  const [message, setMessage] = useState('');
  const userRequest = useRef(null);
  const lastPrint = useRef(-Infinity);
  const printable = useRef(null);

  useEffect(() => {
    if (previousStep.current !== step) {
      previousStep.current = step;
      heading.current?.focus();
    }
  }, [step]);

  useEffect(() => () => {
    userRequest.current?.abort();
    userRequest.current = null;
  }, []);

  const groupChoices = useMemo(() => frame ? fillGroupPhotos(frame.groups, photos.length, placed[frame.id]) : [],
    [frame, photos.length, placed]);
  const assignment = useMemo(() => frame ? photosForFrameSlots(frame, groupChoices) : [], [frame, groupChoices]);
  const frameCrops = (frame && crops[frame.id]) || NO_CROPS;
  const slotCrops = useMemo(() => assignment.map((pose, index) => frameCrops[index + ':' + pose]), [frameCrops, assignment]);
  const activeOpening = Number.isInteger(selectedOpening) && assignment[selectedOpening] != null ? selectedOpening : null;
  const activeGroup = frame?.groups.findIndex(group => group.slots.includes(activeOpening)) ?? -1;
  const activePose = activeOpening !== null ? assignment[activeOpening] : null;
  const activeCropKey = activePose == null ? null : activeOpening + ':' + activePose;
  const activeCrop = (activeCropKey && frameCrops[activeCropKey]) || DEFAULT_PHOTO_CROP;
  const slotPhotos = assignment.map(pose => photos[pose] || null);
  const cropOpen = cropDraft !== null;
  const draftAssignment = cropOpen ? photosForFrameSlots(frame, cropDraft.choices) : [];
  const draftPhotos = draftAssignment.map(pose => photos[pose] || null);
  const draftCrops = draftAssignment.map((pose,index) => index === cropDraft.index ? cropDraft.crop : frameCrops[index + ':' + pose]);
  useEffect(() => {
    if (!cropOpen) return undefined;
    cropDialog.current?.focus();
    return () => { if (cropTrigger.current?.isConnected) cropTrigger.current.focus(); };
  }, [cropOpen]);
  const composition = useMemo(() => frame ? makePrintPlan(frame, assignment, photos, effect, slotCrops, { mirrorPhoto }) : null,
    [frame, assignment, photos, effect, slotCrops, mirrorPhoto]);
  const filterSample = slotPhotos.find(photo => photo?.src) || photos.find(photo => photo?.src);
  const frameLayoutId = frame?.layoutId, framePaperSizeId = frame?.paperSizeId, sourceFrameId = frame?.frameId;
  const cropKey = slotCrops.map(crop => crop ? [crop.zoom, crop.panX, crop.panY].join(',') : '').join('/');
  const renderID = frame ? [frame.id, assignment.join(','), cropKey, effect, mirrorPhoto, renderRetry].join('|') : null;
  useEffect(() => {
    if (!composition) return undefined;
    let current = true;
    // Do not start a full-resolution render for every mouse/touch event
    // during a quick sequence of selections.
    const timer = setTimeout(async () => {
      try {
        const output = await composePhotoOutputs(composition);
        if (!current) return;
        // Treat the actual print sheet as the canonical picture whenever
        // the template specifies multiple strips on one sheet.
        const src = output?.printImage || output?.digitalImage;
        if (!src?.startsWith('data:image/jpeg;base64,') || !output?.printMeta) throw new Error();
        setRendered({ id: renderID, src, outputMeta: output.printMeta, layoutId: frameLayoutId,
          paperSizeId: framePaperSizeId, frameId: sourceFrameId });
      } catch (error) {
        const reason = error?.message === 'Gambar frame tidak tersedia. Coba lagi atau pilih frame lain.' ? error.message : 'Hasil belum bisa disiapkan. Coba lagi atau pilih frame lain.';
        if (current) setRendered({ id: renderID, error: reason });
      }
    }, 95);
    return () => { current = false; clearTimeout(timer); };
  }, [composition, renderID, frameLayoutId, framePaperSizeId, sourceFrameId]);

  const artifact = rendered?.id === renderID ? rendered : null;
  const ready = Boolean(artifact?.src && painted === artifact);
  const printStage = step === FILTER_STEP || (step === OUTPUT_STEP && resultTab === 'FOTO');
  useLayoutEffect(() => {
    printable.current = ready && printStage ? artifact : null;
    return () => { printable.current = null; };
  }, [artifact, ready, printStage, step]);
  const visual = artifact?.src ? artifact : (step === FILTER_STEP && !artifact?.error &&
    rendered?.src && rendered?.frameId === sourceFrameId ? rendered : null);
  const inchWidth = Number(artifact?.outputMeta?.inchWidth);
  const inchHeight = Number(artifact?.outputMeta?.inchHeight);
  const paper = [inchWidth, inchHeight].every(size => Number.isFinite(size) && size >= 1 && size <= 20)
    ? { width: inchWidth, height: inchHeight } : { width: 4, height: 6 };
  const localGif = stillSlideshow?.phase === 'ready' && isSessionGifData(stillSlideshow.src) ? stillSlideshow.src : '';
  const recordedLive = liveReplay?.phase === 'ready' && isSessionGifData(liveReplay.src) ? liveReplay.src : '';
  const motionSource = resultTab === 'GIF' ? localGif : resultTab === 'LIVE' ? recordedLive : '';
  const playingMotion = step === OUTPUT_STEP && pageVisible && Boolean(motionSource) &&
    (motionIntent === 'play' || (motionIntent === 'auto' && !reducedMotion));
  const gifStatus = localGif ? 'File GIF sesi foto siap diunduh.' : stillSlideshow?.phase === 'encoding' ?
    'Menyiapkan GIF…' : stillSlideshow?.message || 'GIF tiga jepretan belum tersedia. Foto tetap tersedia.';
  const delivered = delivery?.id === qrIntent?.deliveryId ? delivery : null;
  const canUseLAN = Boolean(paidForGallery && backendSession?.id && backendSession?.customerToken && lanOrigin);
  const qrPending = Boolean(qrIntent && !delivered && !qrFailed);
  useEffect(() => {
    if (step !== FILTER_STEP || !paidForGallery) return undefined;
    const controller = new AbortController();
    let current=true;
    const timeout=setTimeout(()=>controller.abort(),3200);
    void readLANGalleryOrigin(controller.signal).then(origin => { if (current) setLanOrigin(origin); })
      .catch(()=>{ if (current) setLanOrigin(''); })
      .finally(()=>{ if (current) setCheckedLAN(true); clearTimeout(timeout); });
    return ()=>{current=false;clearTimeout(timeout);controller.abort();};
  }, [step,paidForGallery]);

  const selectOpening = index => {
    if (assignment[index] != null) setSelectedOpening(index);
  };
  const openCrop = () => {
    if (activeOpening == null || activeCropKey == null || activeGroup < 0) return;
    setCropDraft({ frameId: frame.id, index: activeOpening, originKey: activeCropKey,
      key: activeCropKey, crop: activeCrop, group: activeGroup, choices: groupChoices,
      changes: {}, });
  };
  const updateCropDraft = (axis, value) =>
    setCropDraft(previous => previous && { ...previous, crop: normalizePhotoCrop({ ...previous.crop, [axis]: value }) });
  const changeDraftPose = pose => {
    setCropDraft(previous => {
      if (!previous) return previous;
      const choices = chooseGroupPhoto(previous.choices, previous.group, pose, photos.length);
      if (choices === previous.choices) return previous;
      const changes = { ...previous.changes, [previous.key]: previous.crop };
      const key = previous.index + ':' + choices[previous.group];
      return { ...previous, choices, changes, key, crop: changes[key] || frameCrops[key] || DEFAULT_PHOTO_CROP };
    });
  };
  const commitCrop = () => {
    if (!cropDraft || frame?.id !== cropDraft.frameId || assignment[cropDraft.index] == null ||
        cropDraft.originKey !== cropDraft.index + ':' + assignment[cropDraft.index]) return;
    const { choices, crop, key, frameId } = cropDraft;
    if (choices !== groupChoices) setPlaced(previous => ({ ...previous, [frameId]: choices }));
    setCrops(previous => {
      const next = { ...(previous[frameId] || NO_CROPS) };
      if (crop.zoom === 1 && crop.panX === 0 && crop.panY === 0) delete next[key];
      else next[key] = crop;
      return { ...previous, [frameId]: next };
    });
    setCropDraft(null);
  };
  const handleCropKeyboard = event => {
    if (event.key === 'Escape') { event.preventDefault(); setCropDraft(null); return; }
    if (event.key !== 'Tab') return;
    const list = [...cropDialog.current.querySelectorAll('button:not(:disabled), input:not(:disabled), summary')]
      .filter(element => element === element.closest('summary') || !element.closest('details:not([open])'));
    if (event.shiftKey && (document.activeElement === list[0] || document.activeElement === cropDialog.current)) {
      event.preventDefault(); list.at(-1)?.focus();
    } else if (!event.shiftKey && document.activeElement === list.at(-1)) {
      event.preventDefault(); list[0]?.focus();
    }
  };

  const chooseAppearance = (nextEffect, nextMirror = mirrorPhoto) => {
    if (effect === nextEffect && mirrorPhoto === nextMirror) return;
    printable.current = null;
    setMessage('');
    setEffect(nextEffect);
    setMirrorPhoto(nextMirror);
  };

  const printCurrent = event => {
    if (!ready || !printable.current || printable.current !== artifact ||
        event.detail > 1 || performance.now() - lastPrint.current < 700) return;
    lastPrint.current = performance.now();
    setMessage('');
    try { window.print(); }
    catch { setMessage('Dialog cetak tidak bisa dibuka. Hasil masih bisa diunduh.'); }
  };

  const motionsSettled = ['ready','unavailable'].includes(stillSlideshow?.phase) &&
    ['ready','unavailable'].includes(liveReplay?.phase);
  const persistQR = async intent => {
    if (!intent || intent.session.id !== backendSession?.id || userRequest.current || !motionsSettled) return;
    const request = new AbortController();
    userRequest.current = request;
    const timeout=setTimeout(()=>request.abort(),20000);
    setQRFailed(false);
    setIsSaving(true);
    setMessage('');
    try {
      const link = await saveLANGalleryResult({session:intent.session,artifact:intent.artifact,photos:intent.photos,
        qrDeliveryId:intent.deliveryId,origin:intent.origin,animatedImage:localGif,liveImage:recordedLive,signal:request.signal});
      if (userRequest.current === request && !request.signal.aborted) setDelivery({url:link.url,id:intent.deliveryId});
    } catch (error) {
      if (userRequest.current === request) {
        setQRFailed(true);
        setMessage(request.signal.aborted ? 'QR belum dapat dikonfirmasi. Coba lagi atau unduh hasil.' : error.message || 'QR belum tersedia.');
      }
    } finally {
      clearTimeout(timeout);
      if (userRequest.current === request) {
        userRequest.current = null;
        setIsSaving(false);
      }
    }
  };
  useEffect(() => {
    if (step !== OUTPUT_STEP || !qrIntent || !motionsSettled || launchedQR.current === qrIntent.deliveryId) return;
    launchedQR.current = qrIntent.deliveryId;
    void persistQR(qrIntent);
  }, [step,qrIntent,motionsSettled]);

  const goTo = index => {
    setMessage('');
    const firstTab = index === OUTPUT_STEP && (localGif || stillSlideshow?.phase === 'encoding') ? 'GIF' : 'FOTO';
    setMotionIntent(document.hidden ? 'paused' : 'auto');
    setResultTab(firstTab);
    setFocusedTab(firstTab);
    setConfirmRestart(false);
    setStep(index);
  };
  const advanceToResults = event => {
    if (!ready || printable.current !== artifact || event.detail > 1) return;
    printable.current = null;
    // Lock disclosure, exact composition, and authorization to this explicit
    // click. No LAN capability seen before the click means no gallery POST.
    if (canUseLAN && checkedLAN && !document.hidden) {
      try {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        const deliveryId = [...bytes].map(value=>value.toString(16).padStart(2,'0')).join('');
        setQRIntent({deliveryId,origin:lanOrigin,session:backendSession,artifact,photos});
      } catch { /* local downloads remain usable */ }
    }
    void encodeFramedLive(liveClip ? signal => composeFramedLiveClip({clip:liveClip,plan:composition,assignment,signal}) : null);
    goTo(OUTPUT_STEP);
  };
  const selectResultTab = tab => {
    if (tab !== resultTab) {
      printable.current = null;
      setResultTab(tab);
    }
    setFocusedTab(tab);
  };
  const handleTabKeyboard = (event, index) => {
    const offsets = { ArrowRight: 1, ArrowLeft: -1 };
    if (!Object.hasOwn(offsets, event.key) && !['Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? RESULT_TABS.length - 1
      : (index + offsets[event.key] + RESULT_TABS.length) % RESULT_TABS.length;
    setFocusedTab(RESULT_TABS[target]);
    event.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[target]?.focus();
  };
  useEffect(() => {
    const visibilityChanged = () => {
      setPageVisible(!document.hidden);
      if (document.hidden) setMotionIntent('paused');
    };
    const media = window.matchMedia?.(REDUCED_MOTION);
    const motionPreferenceChanged = () => {
      setReducedMotion(Boolean(media?.matches));
      if (media?.matches) setMotionIntent(intent => intent === 'play' ? 'paused' : intent);
    };
    document.addEventListener('visibilitychange', visibilityChanged);
    if (media?.addEventListener) media.addEventListener('change', motionPreferenceChanged);
    else media?.addListener?.(motionPreferenceChanged);
    visibilityChanged();
    return () => {
      document.removeEventListener('visibilitychange', visibilityChanged);
      if (media?.removeEventListener) media.removeEventListener('change', motionPreferenceChanged);
      else media?.removeListener?.(motionPreferenceChanged);
    };
  }, []);
  useEffect(() => {
    if (confirmRestart) restartPrompt.current?.focus();
  }, [confirmRestart]);
  const askRestart = () => {
    if (userRequest.current || qrPending) return;
    if (delivered) onFinish();
    else if (!confirmRestart) {
      setMotionIntent('paused');
      setConfirmRestart(true);
    }
  };
  const cancelRestart = () => {
    setConfirmRestart(false);
    restartButton.current?.focus();
  };
  const resultImage = visual?.src ? (
    <img key={visual.id} className={printStage && ready ? 'booth-photo-print-target' : undefined}
      src={visual.src} alt="Pratinjau hasil cetak" onLoad={() => { if (visual === artifact) setPainted(artifact); }}
      onError={() => { if (visual === artifact) setRendered({ id: artifact.id, error: 'Gambar hasil tidak bisa ditampilkan.' }); }} />
  ) : (
    <div className="booth-photo-sheet-status" role={artifact?.error ? 'alert' : 'status'}>
      <p>{artifact?.error || (frame ? 'Menyiapkan pratinjau…' : 'Pratinjau tersedia setelah frame dipilih.')}</p>
      {artifact?.error && <button type="button" onClick={() => setRenderRetry(count => count + 1)}>Coba lagi</button>}
    </div>
  );

  return (
    <section className="booth-photo-workflow" data-photo-step={step === POSE_STEP ? 'pose' : step === FILTER_STEP ? 'filter' : 'output'} aria-labelledby="booth-photo-heading">
      <header className="booth-photo-workflow-header">
        <ol aria-label="Langkah setelah foto">
          {STEPS.map((name, index) => <li key={name} aria-current={step === index ? 'step' : undefined}>{index + 1}. {name}</li>)}
        </ol>
        <h1 id="booth-photo-heading" tabIndex={-1} ref={heading}>{STEPS[step]}</h1>
        {frame && <p className="booth-selected-frame">Frame: <strong>{frame.name}</strong></p>}
      </header>
      <div className="booth-photo-workflow-grid">
        <div className="booth-photo-sheet">
          {printStage && ready && <style>{`@page { size: ${paper.width}in ${paper.height}in; margin: 0; }`}</style>}
          {step === POSE_STEP && frame?.custom ? <div className="booth-editor-frame-stage">
            <FramePoseArtwork layout={frame.custom} previewUrl={frame.custom.frameImage} matchPrint
              className="booth-editor-frame-art" label="Frame hasil foto, pilih kotak"
              slotPhotos={slotPhotos} slotCrops={slotCrops} selectedSlot={activeOpening} onSelectSlot={selectOpening} />
            <button type="button" className="booth-editor-zoom" ref={cropTrigger} disabled={activeOpening == null}
              onClick={openCrop}>Zoom</button>
            <button type="button" className="booth-editor-next" disabled={groupChoices.includes(null) || Boolean(artifact?.error)}
              onClick={() => goTo(FILTER_STEP)}>Lanjut ke filter</button>
          </div> : step !== OUTPUT_STEP ? resultImage : <>
            <div className="booth-result-stage">
              <div role="tabpanel" id="booth-result-foto" aria-labelledby="booth-tab-foto"
                hidden={resultTab !== 'FOTO'} tabIndex={0} className="booth-result-media">
                {resultImage}
              </div>
              {['LIVE','GIF'].map(tab => <div key={tab} role="tabpanel" id={'booth-result-' + tab.toLowerCase()}
                aria-labelledby={'booth-tab-' + tab.toLowerCase()} hidden={resultTab !== tab}
                tabIndex={0} className="booth-result-media booth-result-motion">
                {resultTab === tab && (playingMotion ?
                  <img src={motionSource} alt={tab === 'LIVE' ? 'Cuplikan live sesi foto' : 'Pratinjau GIF tiga jepretan'} /> :
                  visual?.src ? <img className="booth-result-poster" src={visual.src} alt="Foto sesi sebagai pratinjau" /> :
                    <div className="booth-result-motion-placeholder">
                      <span aria-hidden="true">GIF</span>
                      <p>{artifact?.error || 'Menyiapkan pratinjau foto…'}</p>
                    </div>)}
              </div>)}
            </div>
            <div className="booth-result-transport">
              <div className="booth-result-tabs" role="tablist" aria-label="Format hasil sesi"
              onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTab(resultTab); }}>
              {RESULT_TABS.map((tab, index) => <button key={tab} type="button" role="tab" id={'booth-tab-' + tab.toLowerCase()}
                aria-controls={'booth-result-' + tab.toLowerCase()} aria-selected={resultTab === tab}
                tabIndex={focusedTab === tab ? 0 : -1} onFocus={() => setFocusedTab(tab)}
                onKeyDown={event => handleTabKeyboard(event, index)} onClick={() => selectResultTab(tab)}>{tab}</button>)}
              </div>
              {motionSource && <button type="button" className="booth-result-motion-toggle"
                aria-label={resultTab === 'LIVE' ? (playingMotion ? 'Jeda LIVE' : 'Putar LIVE') :
                  playingMotion ? 'Jeda GIF' : motionIntent === 'paused' ? 'Putar lagi' : 'Putar GIF'}
                title={resultTab === 'LIVE' ? (playingMotion ? 'Jeda LIVE' : 'Putar LIVE') : playingMotion ? 'Jeda GIF' : 'Putar GIF'}
                onClick={() => { if (!document.hidden) setMotionIntent(playingMotion ? 'paused' : 'play'); }}>
                <span aria-hidden="true">{playingMotion ? 'Ⅱ' : '▶'}</span>
              </button>}
            </div>
            {resultTab === 'LIVE' && !recordedLive && <p className="booth-result-motion-message" role="status">
              {liveReplay?.phase === 'encoding' ? 'Menyiapkan cuplikan LIVE…' : liveReplay?.message || 'Cuplikan LIVE tidak tersedia.'}
            </p>}
            {resultTab === 'FOTO' && <div className="booth-result-actions">
              <div className="booth-photo-buttons">
                <button type="button" className="booth-photo-main-action" onClick={printCurrent} disabled={!ready}>Cetak lembar</button>
              </div>
              {message && !qrFailed && <p className="booth-photo-error" role="alert">{message}</p>}
              {artifact?.outputMeta?.paperName && <p><strong>Kertas:</strong> {artifact.outputMeta.paperName}
                {artifact.outputMeta.copies > 1 ? ' · ' + artifact.outputMeta.copies + ' strip per lembar' : ''}</p>}
            </div>}
          </>}
          {step === FILTER_STEP && <div className="booth-filter-print">
            {canUseLAN && checkedLAN && <small id="booth-qr-disclosure">Cetak menyiapkan galeri hasil foto, LIVE berbingkai, GIF, dan semua pose. Siapa pun yang punya tautannya bisa membukanya.</small>}
            <button type="button" onClick={advanceToResults} disabled={!ready}
              aria-describedby={canUseLAN && checkedLAN ? 'booth-qr-disclosure' : undefined}>Cetak</button>
            {!ready && visual?.src && <small role="status">Memperbarui pratinjau…</small>}
            {message && <p role="alert" className="booth-photo-error">{message}</p>}
          </div>}
        </div>

        {!frame && <div className="booth-photo-tool">
          <p role="alert">Frame sesi ini belum tersedia. Foto kamu masih bisa diunduh.</p>
          <DownloadPoses photos={photos} />
        </div>}

        {step === FILTER_STEP && (
          <aside className="booth-filter-panel" aria-labelledby="booth-filter-heading">
            <header><h2 id="booth-filter-heading">Pilih filter</h2>
              <p>Filter dan Mirror hanya mengubah foto, bukan desain frame atau GIF.</p>
            </header>
            <div className="booth-filter-scroll" role="region" aria-label="Daftar filter" tabIndex={0}>
              <div className="booth-filter-cards" role="group" aria-label="Pilihan efek">
                {BOOTH_PHOTO_EFFECTS.map(option => <button type="button" key={option.id} aria-pressed={effect === option.id}
                  onClick={() => chooseAppearance(option.id)}>
                  {filterSample?.src && <img src={filterSample.src} alt=""
                    style={{ filter: getBoothPhotoFilterStyle(option.id), transform: mirrorPhoto ? 'scaleX(-1)' : undefined }} />}
                  <span>{option.name}</span>
                </button>)}
              </div>
            </div>
            <footer>
              <div className="booth-filter-tools">
                <button type="button" aria-pressed={mirrorPhoto} onClick={() => chooseAppearance(effect, !mirrorPhoto)}>Mirror foto</button>
                <button type="button" onClick={() => chooseAppearance('ORIGINAL', false)}
                  disabled={effect === 'ORIGINAL' && !mirrorPhoto}>Reset</button>
              </div>
            </footer>
          </aside>
        )}

        {step === OUTPUT_STEP && (
          <aside className="booth-photo-tool booth-result-digital" aria-labelledby="booth-result-digital-title">
            <h2 id="booth-result-digital-title">Hasil digital</h2>
            <div className="booth-photo-qr">
              {delivered ? <>
                <div className="booth-result-code">
                  <QRCodeSVG value={delivered.url} size={206} marginSize={3} level="M" title="QR galeri hasil foto" />
                </div>
                <p>Pindai QR di HP yang tersambung ke Wi‑Fi yang sama.</p>
                {!recordedLive && <small>Cuplikan LIVE berbingkai tidak tersedia untuk sesi ini.</small>}
                {!localGif && <small>GIF tiga jepretan belum tersedia.</small>}
              </> : qrPending ? <p role="status">Menyiapkan QR…</p> : qrFailed ? <>
                <p role="alert" className="booth-photo-error">{message}</p>
                <button type="button" className="booth-result-gallery-create" disabled={isSaving || confirmRestart}
                  onClick={()=>{void persistQR(qrIntent);}}>Coba lagi</button>
              </> : <p>QR Wi‑Fi belum tersedia. Unduh hasil di Mac ini.</p>}
            </div>
            {!delivered && !qrPending && <div className="booth-result-downloads">
              <div className="booth-photo-buttons">
                {ready && <a href={artifact.src} download={downloadName}>Unduh hasil</a>}
                {recordedLive && <a href={recordedLive} download="jiwalu-live-berbingkai.gif">Unduh LIVE</a>}
                {localGif && <a href={localGif} download="jiwalu-3-jepretan.gif">Unduh GIF</a>}
              </div>
              <p role="status" aria-atomic="true" className={localGif ? 'booth-result-status-announced' : undefined}>{gifStatus}</p>
            </div>}
            <footer className="booth-result-ending">
              <button type="button" className="booth-result-restart" ref={restartButton} aria-expanded={confirmRestart}
                disabled={isSaving || qrPending} onClick={askRestart}>Mulai lagi <span aria-hidden="true">→</span></button>
              {confirmRestart && <section aria-labelledby="booth-result-restart-title" tabIndex={-1} ref={restartPrompt}
                onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); cancelRestart(); } }}
                className="booth-result-restart-confirm">
                <h3 id="booth-result-restart-title">Mulai sesi baru?</h3>
                <p>Foto dan GIF yang belum kamu unduh atau simpan tidak bisa dibuka lagi dari booth. Galeri yang sudah dibuat tidak dihapus.</p>
                <div className="booth-photo-buttons">
                  <button type="button" onClick={cancelRestart}>Batal</button>
                  <button type="button" onClick={() => { if (!userRequest.current) onFinish(); }}>Mulai sesi baru</button>
                </div>
              </section>}
            </footer>
          </aside>
        )}
      </div>
      {cropDraft && <div className="booth-crop-overlay">
        <section role="dialog" aria-modal="true" aria-labelledby="booth-crop-title" className="booth-crop-dialog"
          ref={cropDialog} tabIndex={-1} onKeyDown={handleCropKeyboard}>
          <header><h2 id="booth-crop-title">Atur foto {cropDraft.index + 1} dari {frame.count}</h2></header>
          <div className="booth-crop-frame-stage">
            <FramePoseArtwork layout={frame.custom} previewUrl={frame.custom.frameImage} matchPrint
              className="booth-editor-frame-art" label="Pratinjau hasil crop"
              selectedSlot={cropDraft.index} slotPhotos={draftPhotos}
              slotCrops={draftCrops} />
          </div>
          <footer>
            <details className="booth-crop-pose-picker">
              <summary>Ganti foto</summary>
              <div className="booth-pose-picks" role="group" aria-label="Pilih foto untuk grup">
                {photos.map((photo,index) => {
                  const other = cropDraft.choices.indexOf(index);
                  const swaps = other >= 0 && cropDraft.group !== other;
                  return <button key={index} type="button" className="booth-crop-pose-choice"
                    aria-label={swaps ? 'Gunakan pose ' + (index+1) + ', tukar dengan Grup ' + (frame.groups[other].id+1) : 'Gunakan pose ' + (index+1)}
                    aria-pressed={cropDraft.choices[cropDraft.group] === index} onClick={() => changeDraftPose(index)}>
                    <img src={photo.src} alt="" /><span>Pose {index+1}</span>
                  </button>;
                })}
              </div>
            </details>
            <div className="booth-crop-zoom-controls">
              <button type="button" aria-label="Kurangi zoom" disabled={cropDraft.crop.zoom <= MIN_PHOTO_ZOOM}
                onClick={() => updateCropDraft('zoom', cropDraft.crop.zoom - .1)}>−</button>
              <label><span>Zoom {Math.round(cropDraft.crop.zoom * 100)}%</span>
                <input type="range" aria-label="Zoom foto" min={MIN_PHOTO_ZOOM * 100} max={MAX_PHOTO_ZOOM * 100} step="5"
                  value={Math.round(cropDraft.crop.zoom * 100)} onChange={event => updateCropDraft('zoom', Number(event.target.value) / 100)} /></label>
              <button type="button" aria-label="Tambah zoom" disabled={cropDraft.crop.zoom >= MAX_PHOTO_ZOOM}
                onClick={() => updateCropDraft('zoom', cropDraft.crop.zoom + .1)}>+</button>
            </div>
            <div className="booth-crop-pan-controls">
              <label>Geser horizontal<input type="range" aria-label="Geser horizontal" min="-100" max="100" step="5"
                value={Math.round(cropDraft.crop.panX*100)} onChange={event => updateCropDraft('panX', Number(event.target.value) / 100)} /></label>
              <label>Geser vertikal<input type="range" aria-label="Geser vertikal" min="-100" max="100" step="5"
                value={Math.round(cropDraft.crop.panY*100)} onChange={event => updateCropDraft('panY', Number(event.target.value) / 100)} /></label>
            </div>
            <div className="booth-crop-dialog-actions">
              <button type="button" onClick={() => setCropDraft(previous => ({ ...previous, crop: DEFAULT_PHOTO_CROP }))}>Ulangi</button>
              <button type="button" onClick={() => setCropDraft(null)}>Batal</button>
              <button type="button" onClick={commitCrop}>Selesai</button>
            </div>
          </footer>
        </section>
      </div>}
    </section>
  );
}
