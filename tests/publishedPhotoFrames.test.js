// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

function fakeSite({ origin, sameOrigin, configured }) {
  vi.resetModules();
  vi.stubEnv('VITE_KIOSK_SAME_ORIGIN', sameOrigin ? 'true' : 'false');
  vi.stubGlobal('window', {location: new URL(origin)});
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({backendApiUrl:configured}) });
}
const geometry = {
  width:1200,height:1800,frameImage:'/stale-overlay.png',
  slots:[{x:30,y:40,width:400,height:200,source:'photo_2',rotate:9,sourceRotate:90}],
};
const apiFrame = (id, flags={}) => ({
  id,name:'Artwork '+id,imageUrl:'/files/frames/'+id+'.png',active:true,layoutCount:2,
  slotJson:JSON.stringify(geometry),paperSize:'4r',orientation:'landscape',printMode:'same',printCopies:3,...flags,
});

describe('Authoritative dashboard Frame Photo catalog', () => {
  it('uses only the HTTP kiosk origin, ignores stale override and browser usage, and preserves publication order and geometry', async () => {
    const origin = 'http://127.0.0.1:8789';
    fakeSite({ origin, sameOrigin:true, configured:'https://stale.example.test' });
    const rows = [apiFrame('z'),apiFrame('unpublished',{active:false}),apiFrame('unknown',{active:undefined}),
      apiFrame('broken',{slotJson:'not-json'}),apiFrame('a',{imageUrl:'http://127.0.0.1:8787/files/frames/a.png'}),apiFrame('z')];
    const mock=vi.fn().mockResolvedValue({status:200,ok:true,json:async()=>({data:rows})});
    vi.stubGlobal('fetch',mock);
    const {fetchPublishedPhotoFrames}=await import('../src/utils/customFrameConfig.js');
    const signal=new AbortController().signal;
    const frames=await fetchPublishedPhotoFrames({signal});
    expect(mock).toHaveBeenCalledOnce();
    expect(mock.mock.calls[0][0]).toBe(origin+'/api/frames');
    expect(mock.mock.calls[0][1]).toMatchObject({cache:'no-store',signal,redirect:'error'});
    expect(frames.map(f=>f.id)).toEqual(['custom_z','custom_a']);
    expect(frames[0]).toMatchObject({name:'Artwork z',width:1200,height:1800,frameImage:origin+'/files/frames/z.png',orientation:'landscape',printMode:'same',printCopies:3});
    expect(frames[0].slots[0]).toMatchObject({source:'photo_2',rotate:9,sourceRotate:90});
    expect(frames[1].frameImage).toBe(origin+'/files/frames/a.png');
  });

  it('keeps an older paired template with stale source count but still rejects invalid geometry', async () => {
    fakeSite({ origin:'http://127.0.0.1:8789', sameOrigin:true, configured:'' });
    const slots=Array.from({length:10},(_,i)=>({
      x:40+(i>=5?575:0),y:40+(i%5)*200,width:400,height:150,source:'photo_'+(i+1),sourceRotate:-90,
    }));
    const rows=[apiFrame('stale-count',{layoutCount:5,slotJson:JSON.stringify({...geometry,slots})}),
      apiFrame('invalid',{layoutCount:5,slotJson:JSON.stringify({...geometry,slots:slots.map((slot,i)=>i===0?{...slot,x:'invalid'}:slot)})})];
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({status:200,ok:true,json:async()=>({data:rows})}));
    const {fetchPublishedPhotoFrames}=await import('../src/utils/customFrameConfig.js');
    const {captureCountForFrame,getFrameChoices}=await import('../src/utils/boothPhotoPlan.js');
    const frames=await fetchPublishedPhotoFrames();
    expect(frames.map(f=>f.id)).toEqual(['custom_stale-count']);
    expect(frames[0].slots[9].source).toBe('photo_10');
    const [frame]=getFrameChoices(frames);
    expect(captureCountForFrame(frame)).toBe(5);
    expect(frame.defaults).toEqual([0,1,2,3,4,0,1,2,3,4]);
    expect(frame.custom.slots[9]).toMatchObject({source:'photo_5',sourceRotate:-90});
  });

  it.each([['http://localhost:5173',false],['http://tauri.localhost',true],['https://tauri.localhost',true],['tauri://localhost',true]])('retains intentionally configured backend for dev or desktop %s', async (origin,sameOrigin) => {
    fakeSite({origin,sameOrigin,configured:'http://127.0.0.1:8787'});
    const {getFramePhotoApiUrl}=await import('../src/utils/backendApi.js');
    expect(getFramePhotoApiUrl()).toBe('http://127.0.0.1:8787');
  });

  it('does not substitute built-ins for empty, failed or malformed responses', async () => {
    fakeSite({origin:'http://127.0.0.1:8789',sameOrigin:true,configured:''});
    const fetch=vi.fn()
      .mockResolvedValueOnce({status:200,ok:true,json:async()=>({data:[]})})
      .mockResolvedValueOnce({status:503,ok:false,json:async()=>null})
      .mockResolvedValueOnce({status:200,ok:true,json:async()=>({unexpected:true})});
    vi.stubGlobal('fetch',fetch);
    const {fetchPublishedPhotoFrames}=await import('../src/utils/customFrameConfig.js');
    await expect(fetchPublishedPhotoFrames()).resolves.toEqual([]);
    await expect(fetchPublishedPhotoFrames()).rejects.toThrow('503');
    await expect(fetchPublishedPhotoFrames()).rejects.toThrow('tidak valid');
  });

  it('freezes the exact sorted active catalog before payment, including an unconfigured booth', async () => {
    const origin='http://127.0.0.1:8789';
    fakeSite({origin,sameOrigin:true,configured:'https://other.example.test'});
    const packed=(id,count,extra={})=>apiFrame(id,{
      layoutCount:count,
      slotJson:JSON.stringify({width:1200,height:1800,slots:Array.from({length:count},(_,i)=>({
        x:i%2===0?30:600, y:30+180*Math.floor(i/2), width:480,height:130,
        source:'photo_'+(1+i%Math.ceil(count/2)),sourceRotate:i%2===0?0:90,
      }))}),...extra,
    });
    const context={boothProjectVersion:1,project:null,revision:0,configured:false};
    const rows=[packed('z',8),packed('hidden',6,{active:false}),packed('first',6),packed('t',10)];
    const mock=vi.fn().mockResolvedValueOnce({ok:true,status:200,json:async()=>({data:{...context,frames:rows}})})
      .mockResolvedValueOnce({ok:true,status:200,json:async()=>({data:{...context,frames:[packed('t',10),packed('z',8,{name:'Nama baru'})]}})});
    vi.stubGlobal('fetch',mock);
    const {readNewBoothSession}=await import('../src/utils/boothProject.js');
    const {getFrameChoices,captureCountForFrame}=await import('../src/utils/boothPhotoPlan.js');
    const first=await readNewBoothSession();
    const next=await readNewBoothSession();
    expect(mock.mock.calls.map(([url])=>url)).toEqual(Array(2).fill(origin+'/api/settings?boothContext=1'));
    expect(first.frames.map(frame=>frame.id)).toEqual(['custom_z','custom_first','custom_t']);
    expect(getFrameChoices(first.frames).map(captureCountForFrame)).toEqual([4,3,5]);
    expect(first.frames.map(frame=>frame.name)).toEqual(['Artwork z','Artwork first','Artwork t']);
    expect(next.frames.map(frame=>frame.name)).toEqual(['Artwork t','Nama baru']);
    expect(first).toMatchObject({apiBase:undefined,settings:undefined});
    expect(first.frames[0].slots[1].sourceRotate).toBe(90);
  });

  it('keeps legacy compatibility, but refuses to progress with a known empty/invalid prepay catalog', async () => {
    fakeSite({origin:'http://127.0.0.1:8789',sameOrigin:true,configured:''});
    const context={boothProjectVersion:1,project:null,revision:0,configured:false};
    const mock=vi.fn()
      .mockResolvedValueOnce({ok:true,status:200,json:async()=>({data:context})})
      .mockResolvedValueOnce({ok:true,status:200,json:async()=>({data:{...context,frames:[]}})})
      .mockResolvedValueOnce({ok:true,status:200,json:async()=>({data:{...context,frames:null}})});
    vi.stubGlobal('fetch',mock);
    const {readNewBoothSession}=await import('../src/utils/boothProject.js');
    await expect(readNewBoothSession()).resolves.toBeNull();
    await expect(readNewBoothSession()).rejects.toThrow(/Belum ada frame aktif/);
    await expect(readNewBoothSession()).rejects.toThrow(/daftar frame booth belum tersedia/);
  });
});
