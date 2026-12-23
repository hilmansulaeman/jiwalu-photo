export function gifPhotoLayout(width,height) {
  if (![width,height].every(value=>Number.isSafeInteger(value) && value >= 4) || width*height > 42_000_000) return null;
  return {width,height};
}

export function originalCameraGifLayout(photo) {
  // CameraView records these from the accepted still (or the exact webcam
  // raster) in its oriented dimensions, not from the viewfinder's CSS box.
  return gifPhotoLayout(photo?.mediaWidth,photo?.mediaHeight);
}
