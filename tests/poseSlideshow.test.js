import { describe, expect, it, vi } from 'vitest';
import { createPoseSlideshowClip } from '../src/utils/poseSlideshow.js';
import { encodeBoothGif } from '../src/utils/boothGifEncoding.js';

const fixture = () => {
  let current;
  const draw=vi.fn(image=>{ current=image.id; });
  const canvas={ width:0,height:0,getContext:()=>({
    fillRect:vi.fn(), drawImage:draw,
    getImageData:()=>({data:new Uint8ClampedArray(canvas.width*canvas.height*4).fill(current)}),
  })};
  const readPhoto=vi.fn(async src=>({id:Number(src),naturalWidth:1620,naturalHeight:1080}));
  return {canvas,readPhoto,draw,createCanvas:()=>canvas};
};
describe('three accepted photo GIF',()=>{
  it.each([3,4,5])('uses only first three final stills in accepted order for %i poses', async count=>{
    const f=fixture();
    const photos=Array.from({length:count},(_,i)=>({src:[17,196,82,113,175][i]}));
    const clip=await createPoseSlideshowClip(photos, new AbortController().signal, f);
    expect(clip).toMatchObject({kind:'poses',width:384,height:256});
    expect(f.readPhoto.mock.calls.map(([src])=>src)).toEqual([17,196,82]);
    expect(clip.frames.map(({rgba,delay})=>[new Uint8Array(rgba)[0],delay])).toEqual([[17,92],[196,92],[82,92]]);
    expect([f.canvas.width,f.canvas.height]).toEqual([1,1]);
  });
  it.each([
    [{width:1620,height:1080},[1080,1620],[384,256]],
    [{width:1080,height:1620},[1620,1080],[256,384]],
    [{width:1920,height:1080},[1080,1920],[384,216]],
  ])('uses locked %j layout even if the first final retake is rotated, without stretching',async(cameraLayout,retake,size)=>{
    const f=fixture();
    const images=[
      {id:17,naturalWidth:retake[0],naturalHeight:retake[1]},
      {id:196,naturalWidth:cameraLayout.width,naturalHeight:cameraLayout.height},
      {id:82,naturalWidth:cameraLayout.width,naturalHeight:cameraLayout.height},
    ];
    const clip=await createPoseSlideshowClip([0,1,2,3].map(src=>({src})),new AbortController().signal,
      {...f,cameraLayout,readPhoto:async n=>images[n]});
    expect([clip.width,clip.height]).toEqual(size);
    const [,x,y,w,h]=f.draw.mock.calls[0];
    expect(w/h).toBeCloseTo(retake[0]/retake[1]);
    expect(x*2+w).toBeCloseTo(size[0]);expect(y*2+h).toBeCloseTo(size[1]);
    expect(x>0 || y>0).toBe(true);
    expect(clip.frames.map(({rgba,delay})=>[new Uint8Array(rgba)[0],delay])).toEqual([[17,92],[196,92],[82,92]]);
    const bytes = new DataView(encodeBoothGif(clip));
    expect([bytes.getUint16(6,true),bytes.getUint16(8,true)]).toEqual(size);
  });

  it('falls back to the oriented first still when camera layout metadata is invalid',async()=>{
    const f=fixture();
    const clip=await createPoseSlideshowClip([{src:1},{src:2},{src:3}],new AbortController().signal,
      {...f,cameraLayout:{width:'1200',height:1800},readPhoto:async()=>({id:1,naturalWidth:720,naturalHeight:1080})});
    expect([clip.width,clip.height]).toEqual([256,384]);
  });

  it('does not substitute motion or repeat a still if a pose is missing; abort stops before decoding the next', async ()=>{
    const f=fixture(); const abort=new AbortController();
    expect(await createPoseSlideshowClip([{src:1},{src:2}],abort.signal,f)).toBeNull();
    const exact=f.readPhoto;
    f.readPhoto=vi.fn(async(src,signal)=>{
      if (src===2) abort.abort();
      return exact(src,signal);
    });
    await expect(createPoseSlideshowClip([{src:1},{src:2},{src:3}],abort.signal,f)).rejects.toMatchObject({name:'AbortError'});
    expect(f.readPhoto.mock.calls.map(([src])=>src)).toEqual([1,2]);
    expect([f.canvas.width,f.canvas.height]).toEqual([1,1]);
  });
});
