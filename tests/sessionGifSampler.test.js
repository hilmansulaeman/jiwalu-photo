import { describe, expect, it, vi } from 'vitest';
import { encodeBoothGif } from '../src/utils/boothGifEncoding.js';
import { createSessionGifSampler, SESSION_GIF_FRAMES_PER_POSE } from '../src/utils/sessionGifSampler.js';

function fixture() {
  let current=0;
  const ctx={
    setTransform:vi.fn(),
    drawImage:vi.fn(element=> {current=element.tone;}),
    getImageData:vi.fn((_x,_y,w,h)=>({data:new Uint8ClampedArray(w*h*4).fill(current)})),
  };
  const sampler=createSessionGifSampler({createCanvas:()=>({width:1,height:1,getContext:()=>ctx})});
  const sample=(tone,at,marker=tone,width=500,height=600)=>sampler.sample({
    element:{tone},marker,width,height,mirror:true,stream:'one',
  },at);
  return {sampler,sample,ctx};
}

describe('Automatic GIF sampler',()=>{
  it('bounds real, distinct live frames per successful original, rejects uncommitted/canceled/removed poses and no pre-start samples',()=>{
    const {sampler,sample,ctx}=fixture();
    const poses=Array.from({length:6},(_,i)=>({pose:i+1}));
    sample(7,0);
    expect(ctx.drawImage).not.toHaveBeenCalled();
    sampler.begin(); sample(8,1); sampler.discard();
    sampler.begin(); sample(9,20); sampler.commit({pose:'removed'});
    for (let i=0;i<poses.length;i++) {
      sampler.begin();
      for(let j=0;j<10;j++) {
        sample(20+i*11+j,200*(1+i*12+j));
        sample(230,200*(1+i*12+j)+50,20+i*11+j); // not a fresh displayed marker
      }
      sampler.commit(poses[i]);
    }
    sampler.begin();sample(11,22000);sampler.discard();
    const clip=sampler.take(poses);
    expect(clip.frames).toHaveLength(6*SESSION_GIF_FRAMES_PER_POSE);
    expect([clip.width,clip.height]).toEqual([267,320]);
    expect(clip.frames.map(({rgba})=>new Uint8Array(rgba)[0]).filter(n=>[7,8,9,11,230].includes(n))).toEqual([]);
    expect(clip.frames.every(frame=>frame.delay>=12&&frame.delay<=22)).toBe(true);
    expect(ctx.setTransform.mock.calls[0]).toEqual([-1,0,0,1,267,0]);
    expect(sampler.take(poses)).toBeNull();
  });

  it('compresses gaps and returns a real GIF of selected live samples only',()=>{
    const {sampler,sample}=fixture();
    const a={}, b={}, other={};
    sampler.begin(); sample(70,0,1,32,24);sample(150,12500,2,32,24);sampler.commit(a);
    sampler.begin(); sample(190,34000,3,32,24);sampler.commit(b);
    sampler.begin(); sample(240,36000,4,32,24);sampler.commit(other);sampler.remove(other);
    const clip=sampler.take([a,b,other]);
    expect(clip.frames.map(item=>item.delay)).toEqual([22,18,18]);
    expect(clip.frames.map(item=>new Uint8Array(item.rgba)[0])).toEqual([70,150,190]);
    const data=new Uint8Array(encodeBoothGif(clip));
    expect(String.fromCharCode(...data.slice(0,6))).toBe('GIF89a');
    expect(data[6]).toBe(32); expect(data[8]).toBe(24);
  });
});
