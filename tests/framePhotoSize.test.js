// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { frameRasterSize, localFrameAssetURL, verifyFramePhotoFile } from '../src/utils/framePhotoSize.js';
import { detectSmartFrameFile } from '../src/utils/smartFrameDetection.js';

function pngHeader(width, height) {
  const bytes = Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,0,0,0,0,0]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}
const file = (w,h) => new File([pngHeader(w,h)], 'synthetic.png', {type:'image/png'});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Frame Photo exact byte and decode validation', () => {
  it.each([[1199,1800],[1200,1799],[1201,1800],[1200,1801],[1800,1200],[2400,3600],[600,900]])(
    'rejects %d × %d before browser decode or slot detection', async (width, height) => {
      const decode = vi.fn();
      vi.stubGlobal('Image', decode);
      const canvas = vi.spyOn(document,'createElement');
      await expect(detectSmartFrameFile(file(width,height))).rejects.toThrow(width+' × '+height+' px');
      expect(decode).not.toHaveBeenCalled();
      expect(canvas).not.toHaveBeenCalled();
    });
  it('double-checks decoded natural size and genuinely rejects failed decoding', async () => {
    const decode=vi.fn().mockResolvedValue();
    class TestImage {
      naturalWidth = 1800; naturalHeight = 1200;
      set src(value) { if (value) this.onload(); }
      decode() { return decode(); }
    }
    vi.stubGlobal('Image',TestImage);
    await expect(verifyFramePhotoFile(file(1200,1800))).rejects.toThrow('1800 × 1200');
    decode.mockRejectedValueOnce(new Error('truncated'));
    await expect(verifyFramePhotoFile(file(1200,1800))).rejects.toThrow('rusak');
    vi.stubGlobal('Image',class extends TestImage {naturalWidth=1200;naturalHeight=1800;});
    await expect(verifyFramePhotoFile(file(1200,1800))).resolves.toHaveProperty('naturalWidth',1200);
    await expect(verifyFramePhotoFile(new File(['not an image'],'broken.png'))).rejects.toThrow('bukan gambar PNG atau JPG');
  });
  it('reads JPEG SOF dimensions after the APP segment and does not accept mislabeled bytes', () => {
    expect(frameRasterSize(Uint8Array.from([255,216,255,225,0,4,93,7,255,194,0,8,8,7,8,4,176,1]))).toEqual({width:1200,height:1800});
    expect(frameRasterSize(Uint8Array.from([255,216,255,225,102,4,93,7]))).toBeNull();
  });
  it('only permits recognized local stored frame paths, never arbitrary URLs or external hosts', () => {
    const source = 'http://127.0.0.1:8789';
    expect(localFrameAssetURL('/files/frames/test.png',source,source)?.href).toBe(source+'/files/frames/test.png');
    expect(localFrameAssetURL(source+'/files/frames/test.jpg',source,source)?.origin).toBe(source);
    for (const raw of [
      'https://external.example.test/files/frames/test.png','//external.example.test/files/frames/test.png',
      '/files/frames/%2fnot-local.png','/files/frames/test.png?x=1','/files/frames-else/test.png',
      'data:image/gif;base64,abcd','/files/frames/stored.webp',
    ]) expect(localFrameAssetURL(raw,source,source)).toBeNull();
  });
});
