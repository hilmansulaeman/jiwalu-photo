// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from 'vitest';
import {fitGifArtwork,inspectGifPng,readGifResizeSource,resizeGifArtwork,storedGifPngSource} from '../src/utils/adminGifArtwork.js';

const png=(w,h,extra='tEXt')=>{
  const bytes=new Uint8Array(57),view=new DataView(bytes.buffer);
  bytes.set([137,80,78,71,13,10,26,10]);view.setUint32(8,13);
  const key=(at,name)=>bytes.set([...name].map(c=>c.charCodeAt(0)),at);
  key(12,'IHDR');view.setUint32(16,w);view.setUint32(20,h);key(37,extra);key(49,'IEND');
  return bytes;
};
const pngFile=(w,h,extra)=>new Blob([png(w,h,extra)],{type:'image/png'});
const source=pngFile(1920,1080);
const pngData='data:image/png;base64,'+btoa(String.fromCharCode(...png(1920,1080)));
const base=window.location.origin;
const signal=()=>new AbortController().signal;
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
const fakeCanvas=({alpha=[255,0],wrongOutput=false}={})=>{
  vi.stubGlobal('Image',class {
    async decode(){this.naturalWidth=1920;this.naturalHeight=1080;}
    removeAttribute(){}
  });
  const draw=vi.fn();
  const context={drawImage:draw,getImageData:()=>({data:new Uint8ClampedArray(alpha.flatMap(a=>[17,25,150,a]))})};
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(context);
  const canvasBlob=vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(function(cb){
    cb(wrongOutput?pngFile(1080,1440):pngFile(this.width,this.height));
  });
  return {draw,canvasBlob};
};
function streamFile(bytes,headers={}) {
  return {ok:true,headers:new Headers({'Content-Type':'image/png',...headers}),
    body:new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();}})};
}

describe('Proportional resizing of the actual artwork',()=>{
  it('fits all 1920 × 1080 artwork inside a 1080 × 1350 canvas without stretch or cropping',()=>{
    expect(fitGifArtwork(1920,1080,1080,1350)).toEqual({x:0,y:371.25,w:1080,h:607.5});
    expect(fitGifArtwork(1080,1920,1920,1080)).toEqual({x:656.25,y:0,w:607.5,h:1080});
  });

  it('only reads a same-origin, non-redirected selected PNG file (or inline data) and does not forward credentials',async()=>{
    const stage=vi.fn(async()=>streamFile(png(1920,1080)));
    vi.stubGlobal('fetch',stage);
    expect(await readGifResizeSource(source,base,signal())).toBe(source);
    expect((await readGifResizeSource(pngData,base,signal())).size).toBe(57);
    expect(stage).not.toHaveBeenCalled();
    expect((await readGifResizeSource('/files/frames/existing.png',base,signal())).size).toBe(57);
    expect(stage).toHaveBeenCalledWith(base+'/files/frames/existing.png',expect.objectContaining({
      mode:'same-origin',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
    }));
    expect(stage.mock.calls[0][1].headers).toBeUndefined();
    for(const bad of ['/files/frames/other.gif','/files/frames/a.png?token=fixture','/api/admin/frames','https://test.invalid/files/frames/c.png']) {
      expect(storedGifPngSource(bad,base)).toBe('');
      await expect(readGifResizeSource(bad,base,signal())).rejects.toThrow(/Desain PNG/);
    }
    expect(storedGifPngSource('https://test.invalid/files/frames/c.png','https://test.invalid')).toBe('');
    expect(stage).toHaveBeenCalledOnce();
  });

  it('bounds streamed and declared sizes and refuses non-PNG replies',async()=>{
    const stage=vi.fn(async()=>streamFile(png(1,1),{'Content-Type':'image/jpeg'}));
    vi.stubGlobal('fetch',stage);
    await expect(readGifResizeSource('/files/frames/a.png',base,signal())).rejects.toThrow(/Desain PNG/);
    stage.mockResolvedValueOnce(streamFile(png(1,1),{'Content-Length':'99999999'}));
    await expect(readGifResizeSource('/files/frames/a.png',base,signal())).rejects.toThrow(/3 MB/);
    stage.mockResolvedValueOnce(streamFile(new Uint8Array(3*1024*1024+1)));
    await expect(readGifResizeSource('/files/frames/a.png',base,signal())).rejects.toThrow(/3 MB/);
  });

  it('checks alpha in the original and result and confirms the resulting actual PNG dimensions',async()=>{
    const {draw,canvasBlob}=fakeCanvas();
    const result=await resizeGifArtwork(source,1080,1350,signal());
    expect(result).toMatchObject({width:1080,height:1350,resizedFrom:{width:1920,height:1080}});
    expect(draw.mock.calls[0].slice(1)).toEqual([0,0]);
    expect(draw.mock.calls[1].slice(1)).toEqual([0,371.25,1080,607.5]);
    expect(canvasBlob).toHaveBeenCalledOnce();
    const bytes=Uint8Array.from(atob(result.url.split(',')[1]),c=>c.charCodeAt(0));
    expect(inspectGifPng(bytes)).toEqual({width:1080,height:1350});
    expect(result.file).not.toBe(source);
  });

  it.each([[255,255],[0,0]])('does not invent a design with transparent padding from source alpha %i/%i',async(...alpha)=>{
    const {canvasBlob}=fakeCanvas({alpha});
    await expect(resizeGifArtwork(source,1080,1350,signal())).rejects.toThrow(/PNG yang berisi gambar dan area transparan/);
    expect(canvasBlob).not.toHaveBeenCalled();
  });

  it('rejects malformed, animated, stale or wrongly sized PNG data',async()=>{
    fakeCanvas({wrongOutput:true});
    await expect(resizeGifArtwork(source,1080,1350,signal())).rejects.toThrow(/Ukuran hasil/);
    await expect(resizeGifArtwork(pngFile(1920,1080,'acTL'),1080,1350,signal())).rejects.toThrow(/tanpa animasi/);
    await expect(resizeGifArtwork(source,3,7,signal())).rejects.toThrow(/Ukuran PNG/);
    const controller=new AbortController();controller.abort();
    await expect(resizeGifArtwork(source,1080,1350,controller.signal)).rejects.toMatchObject({name:'AbortError'});
  });
});
