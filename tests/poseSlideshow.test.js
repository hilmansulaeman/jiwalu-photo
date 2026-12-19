import { describe, expect, it, vi } from 'vitest';
import { createPoseSlideshowClip } from '../src/utils/poseSlideshow.js';

const fixture = () => {
  let current;
  const canvas={ width:0,height:0,getContext:()=>({
    fillRect:vi.fn(), drawImage:image=>{ current=image.id; },
    getImageData:()=>({data:new Uint8ClampedArray(canvas.width*canvas.height*4).fill(current)}),
  })};
  const readPhoto=vi.fn(async src=>({id:Number(src),naturalWidth:1620,naturalHeight:1080}));
  return {canvas,readPhoto,createCanvas:()=>canvas};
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
