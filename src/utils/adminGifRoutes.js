export const GIF_LIST_PATH = '/admin/frame_gif';
const modalModes = new Set(['lihat', 'ubah']);

export const gifListHref = mode => modalModes.has(mode) ? GIF_LIST_PATH + '?dialog=' + mode : GIF_LIST_PATH;

export function isRetiredGifCollectionPath(pathname) {
  return /^\/admin\/(?:frame_gif\/(?:lihat|kelola)|frame_gif_(?:view|manage))\/?$/.test(pathname);
}

export function gifDialogFromLocation({pathname,search} = window.location) {
  if (pathname !== GIF_LIST_PATH && pathname !== GIF_LIST_PATH + '/') return null;
  const modes = new URLSearchParams(search).getAll('dialog');
  return modes.length === 1 && modalModes.has(modes[0]) ? modes[0] : null;
}
