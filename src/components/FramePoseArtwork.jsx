import { useEffect, useId, useRef } from 'react';
import { aperturePreviewKey, slotPoseIndex } from '../utils/smartFramePreset.js';

import { photoCropPlacement } from '../utils/photoCrop.js';

const poseColors = ['#e93241', '#1c3150', '#ff8000', '#750aa9', '#390e9e', '#405be3'];
const isRasterColor = value => /^(?:#[\da-f]{3,8}|[a-z]{1,20}|(?:rgb|hsl)a?\([\d.,% /]+\))$/i.test(value || '');

export default function FramePoseArtwork({
  layout, previewUrl, previewMasks, label, className = 'smart-frame-preview', matchPrint = false,
  slotPhotos, slotCrops, selectedSlot, onSelectSlot,
}) {
  const id = useId();
  const artMask = useRef(null);
  const alphaPixel = useRef(null);
  useEffect(() => {
    artMask.current = null;
    alphaPixel.current = null;
    if (!onSelectSlot || !previewUrl) return;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => { artMask.current = image; };
    image.src = previewUrl;
    return () => { image.onload = null; artMask.current = null; };
  }, [Boolean(onSelectSlot), previewUrl]);
  const select = (event, index) => {
    if (event.type === 'keydown') {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
    } else if (previewUrl && (event.detail > 0 || event.clientX || event.clientY)) {
      // An artwork island or trim is not a photo opening. Map in screen
      // coordinates with the SVG's xMidYMid meet rule, including letterbox
      // offsets. This also works when WebKit's SVG DOM matrix is unavailable.
      const image = artMask.current;
      const bounds = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
      if (!image?.naturalWidth || !image?.naturalHeight || !bounds?.width || !bounds.height) return;
      const scale = Math.min(bounds.width / layout.width, bounds.height / layout.height);
      const x = (event.clientX - bounds.left - (bounds.width - layout.width*scale)/2) / scale;
      const y = (event.clientY - bounds.top - (bounds.height - layout.height*scale)/2) / scale;
      if (!(x >= 0 && x < layout.width && y >= 0 && y < layout.height)) return;
      try {
        if (!alphaPixel.current) {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 1;
          alphaPixel.current = canvas.getContext('2d', { willReadFrequently:true });
        }
        const ctx = alphaPixel.current;
        if (!ctx) return;
        ctx.clearRect(0, 0, 1, 1);
        ctx.drawImage(image, Math.floor(x * image.naturalWidth / layout.width),
          Math.floor(y * image.naturalHeight / layout.height), 1, 1, 0, 0, 1, 1);
        if (ctx.getImageData(0, 0, 1, 1).data[3] >= 230) return;
      } catch { return; } // Keyboard remains usable even if artwork cannot be sampled.
    }
    onSelectSlot(index);
  };
  const background = matchPrint && isRasterColor(layout.background) ? layout.background : matchPrint ? '#fffdf8' : '#19233a';
  const apertures = layout.slots.flatMap((slot, index) => {
    if (![slot.x, slot.y, slot.width, slot.height].every(Number.isFinite)) return [];
    const aperture = previewMasks?.[aperturePreviewKey(slot)];
    const turn = slot.sourceRotate || 0;
    // A legacy slot may itself be tilted; sourceRotate still affects just its pose number.
    const tilt = matchPrint && Number.isFinite(slot.rotate) ? slot.rotate : 0;
    const anchor = aperture?.[turn ? 'turned' : 'normal'];
    const x = slot.x + (anchor?.x ?? slot.width / 2);
    const y = slot.y + (anchor?.y ?? slot.height / 2);
    const fontSize = anchor?.fontSize || Math.min(slot.height, slot.width) * (matchPrint ? .53 : .50);
    const pose = slotPoseIndex(slot, index) + 1;
    const number = Number.isSafeInteger(pose) ? pose : index + 1;
    return [{ slot, index, aperture, turn, tilt, x, y, fontSize, number,
      maskId: id + '-aperture-' + index }];
  });
  return (
    <svg className={className} viewBox={`0 0 ${layout.width} ${layout.height}`} role={onSelectSlot ? 'group' : label ? 'img' : undefined}
      aria-label={label} aria-hidden={label ? undefined : true}>
      <defs>{apertures.map(({ slot, aperture, maskId }) => aperture ? (
        <mask key={maskId} id={maskId} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse"
          x={slot.x} y={slot.y} width={slot.width} height={slot.height} style={{maskType:'alpha'}}>
          <image href={aperture.src} x={slot.x} y={slot.y} width={slot.width} height={slot.height} />
        </mask>
      ) : matchPrint ? (
        <clipPath id={maskId} key={maskId}>
          <rect x={slot.x} y={slot.y} width={slot.width} height={slot.height}
            rx={Math.max(0, Math.min(Number(slot.borderRadius) || 0, slot.width / 2, slot.height / 2))} />
        </clipPath>
      ) : null)}</defs>
      <rect width={layout.width} height={layout.height} fill={background} />
      {apertures.map(({ slot, index, aperture, turn, tilt, x, y, fontSize, number, maskId }) => (
        <g key={maskId} mask={aperture ? 'url(#' + maskId + ')' : undefined}
          clipPath={matchPrint && !aperture ? 'url(#' + maskId + ')' : undefined}
          transform={tilt ? 'rotate(' + tilt + ' ' + (slot.x + slot.width / 2) + ' ' + (slot.y + slot.height / 2) + ')' : undefined}
          data-frame-pose={number}>
          {slotPhotos?.[index]?.src ? <PlacedPhoto slot={slot} photo={slotPhotos[index]} crop={slotCrops?.[index]} /> : <>
          <rect x={slot.x} y={slot.y} width={slot.width} height={slot.height} rx={aperture || matchPrint ? 0 : slot.borderRadius || 0}
            fill={poseColors[(number - 1) % poseColors.length]} />
          <text x={x} y={y} fill="#fff" stroke="#182136" strokeOpacity=".45" strokeWidth={fontSize * .022}
            strokeLinejoin="round" paintOrder="stroke" dominantBaseline="central" textAnchor="middle"
            transform={turn ? `rotate(${turn} ${x} ${y})` : undefined}
            fontWeight="800" fontSize={fontSize}>{number}</text>
          </>}
          {selectedSlot === index && !onSelectSlot &&
            <rect x={slot.x + 4} y={slot.y + 4} width={Math.max(0,slot.width - 8)} height={Math.max(0,slot.height - 8)}
              className="booth-frame-opening-mark" fill="none" vectorEffect="non-scaling-stroke" />}
          {onSelectSlot && slotPhotos?.[index]?.src && <rect x={slot.x} y={slot.y} width={slot.width} height={slot.height}
            className="booth-frame-opening-target" fill="transparent" tabIndex={0} role="button"
            aria-label={'Kotak ' + (index + 1)} aria-pressed={selectedSlot === index}
            onClick={event => select(event,index)} onKeyDown={event => select(event,index)} />}
        </g>
      ))}
      {/* The original raster is painted LAST. Its alpha reveals pose colors and
          preserves artwork, oval apertures and decorations above the photos. */}
      {previewUrl && <image href={previewUrl} width={layout.width} height={layout.height} pointerEvents="none"
        preserveAspectRatio={matchPrint ? 'none' : undefined} />}
    </svg>
  );
}


function PlacedPhoto({ slot, photo, crop }) {
  const centerX = slot.x + slot.width / 2;
  const centerY = slot.y + slot.height / 2;
  const placement = photoCropPlacement(slot, photo.mediaWidth, photo.mediaHeight, crop);
  if (placement) return <image href={photo.src} width={placement.width} height={placement.height}
    x={-placement.width/2} y={-placement.height/2} preserveAspectRatio="none"
    transform={'translate(' + (centerX+placement.x) + ' ' + (centerY+placement.y) + ') rotate(' + placement.rotation + ')'} />;
  const turn = slot.sourceRotate || 0;
  const w = turn ? slot.height : slot.width, h = turn ? slot.width : slot.height;
  return <image href={photo.src} width={w} height={h} x={-w/2} y={-h/2} preserveAspectRatio="xMidYMid slice"
    transform={'translate(' + centerX + ' ' + centerY + ') rotate(' + turn + ')'} />;
}
