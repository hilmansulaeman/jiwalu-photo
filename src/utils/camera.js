export async function getCameraStream(cameraOptions = 'user') {
  if (!globalThis.navigator?.mediaDevices?.getUserMedia) {
    throw new Error('Akses kamera perlu browser yang mendukung kamera di localhost atau HTTPS.');
  }

  const options = typeof cameraOptions === 'string'
    ? { facingMode: cameraOptions }
    : (cameraOptions || {});

  const videoConstraints = {
    width: { ideal: 1440 },
    height: { ideal: 1080 },
  };

  if (options.deviceId) {
    videoConstraints.deviceId = { exact: options.deviceId };
  } else if (!options.any) {
    videoConstraints.facingMode = { ideal: options.facingMode || 'user' };
  }

  return navigator.mediaDevices.getUserMedia({
    video: videoConstraints,
    audio: false,
  });
}

export async function listVideoDevices() {
  if (!globalThis.navigator?.mediaDevices?.enumerateDevices) {
    throw new Error('Browser ini belum mendukung daftar kamera.');
  }

  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter(device => device.kind === 'videoinput' && device.deviceId && !isDeviceAlias(device.deviceId))
    .map(({ deviceId, label, groupId }) => ({ deviceId, label, groupId }));
}

const isDeviceAlias = id => id === 'default' || id === 'communications';
const normalizeLabel = label => (label || '').trim().replace(/\s+/g, ' ').toLowerCase();
const unavailable = () => new Error('Kamera yang dipilih tidak tersedia. Sambungkan kembali atau pilih ulang di Device Setup.');
export const cameraDisconnectedMessage = 'Koneksi kamera terputus. Sambungkan kembali, lalu coba lagi.';

function cameraAccessError(error) {
  if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(error?.name)) {
    return new Error('Izin kamera belum diberikan. Izinkan kamera untuk situs ini di browser, lalu coba lagi.');
  }
  if (['NotReadableError', 'TrackStartError', 'AbortError'].includes(error?.name)) {
    return new Error('Kamera tidak dapat dibuka. Tutup aplikasi lain yang memakai kamera, lalu coba lagi.');
  }
  if (['NotFoundError', 'DevicesNotFoundError'].includes(error?.name)) {
    return new Error('Kamera tidak terdeteksi. Periksa sambungan kamera, lalu coba lagi.');
  }
  return error;
}

function deviceCanChange(error) {
  return ['NotFoundError', 'DevicesNotFoundError'].includes(error?.name)
    || (['OverconstrainedError', 'ConstraintNotSatisfiedError'].includes(error?.name)
      && (!error.constraint || error.constraint === 'deviceId'))
    || error?.name === 'CameraDeviceMismatch';
}

function deviceMismatch() {
  const error = unavailable();
  error.name = 'CameraDeviceMismatch';
  return error;
}

async function openProfileCamera(facingMode, deviceId, expectedLabel, recovered) {
  const stream = await getCameraStream({ facingMode, deviceId });
  try {
    const track = stream.getVideoTracks?.()[0];
    const actualId = track?.getSettings?.()?.deviceId || '';
    const actualLabel = normalizeLabel(track?.label);
    if (!track || track.readyState === 'ended') throw unavailable();
    if (deviceId && ((actualId && actualId !== deviceId)
      || (recovered && actualLabel && actualLabel !== expectedLabel)
      || (!actualId && (recovered || !actualLabel || actualLabel !== expectedLabel)))) {
      throw deviceMismatch();
    }
    return { stream, track, deviceId: actualId || deviceId, deviceLabel: track.label || '', recovered };
  } catch (error) {
    stopStream(stream);
    throw error;
  }
}

// Never open the default webcam for an explicitly configured profile. A device
// ID may rotate, but only an unambiguous physical label may restore it.
export async function getCameraStreamForProfile(profile = {}, fallbackFacingMode = 'user') {
  const facingMode = profile.facingMode || fallbackFacingMode;
  const requestedDeviceId = profile.deviceId || '';
  const expectedLabel = normalizeLabel(profile.deviceLabel);

  if ((!requestedDeviceId && !expectedLabel) || (requestedDeviceId && !isDeviceAlias(requestedDeviceId))) {
    try {
      return await openProfileCamera(facingMode, requestedDeviceId, expectedLabel, false);
    } catch (error) {
      if (!requestedDeviceId || !deviceCanChange(error)) throw cameraAccessError(error);
    }
  }

  if (!expectedLabel) throw unavailable();
  let devices;
  try {
    devices = await listVideoDevices();
  } catch (error) {
    throw cameraAccessError(error);
  }
  const matchingDevices = devices.filter(device => normalizeLabel(device.label) === expectedLabel);
  if (matchingDevices.length !== 1 || matchingDevices[0].deviceId === requestedDeviceId) throw unavailable();

  const match = matchingDevices[0];
  try {
    const resolved = await openProfileCamera(facingMode, match.deviceId, expectedLabel, true);
    return { ...resolved, deviceLabel: resolved.deviceLabel || match.label };
  } catch (error) {
    throw deviceCanChange(error) ? unavailable() : cameraAccessError(error);
  }
}

export function stopStream(stream) {
  stream?.getTracks?.().forEach(track => track.stop());
}

export function captureVideoFrame(videoElement, options = {}) {
  const { mirror = false } = options;

  const canvas = document.createElement('canvas');
  canvas.width = videoElement.videoWidth;
  canvas.height = videoElement.videoHeight;
  const ctx = canvas.getContext('2d');

  if (mirror) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }

  // Draw base video
  ctx.drawImage(videoElement, 0, 0, canvas.width, canvas.height);

  return canvas.toDataURL('image/jpeg', 0.95);
}
