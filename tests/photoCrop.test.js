import { describe, expect, it } from 'vitest';
import { photoCropPlacement, normalizePhotoCrop } from '../src/utils/photoCrop.js';
import { getFrameChoices, fillGroupPhotos, chooseGroupPhoto, photosForFrameSlots } from '../src/utils/boothPhotoPlan.js';

describe('Photo crop and pose grouping', () => {
  it('never spends pan beyond scaled image edges, including both quarter turns', () => {
    for (const [imageW,imageH] of [[500,1400],[1800,400],[640,640]]) {
      for (const [width,height] of [[320,620],[730,250],[240,240]]) {
        for (const sourceRotate of [-90,0,90]) {
          for (const zoom of [1,1.15,2.5]) {
            for (const panX of [-1,0,1]) for (const panY of [-1,0,1]) {
              const placement=photoCropPlacement({width,height,sourceRotate},imageW,imageH,{zoom,panX,panY});
              const [drawW,drawH]=sourceRotate ? [placement.height,placement.width] : [placement.width,placement.height];
              expect(drawW / 2 - Math.abs(placement.x)+1e-8).toBeGreaterThanOrEqual(width/2);
              expect(drawH / 2 - Math.abs(placement.y)+1e-8).toBeGreaterThanOrEqual(height/2);
              expect(placement.rotation).toBe(sourceRotate);
            }
          }
        }
      }
    }
    expect(normalizePhotoCrop({zoom:999,panX:-300,panY:NaN})).toEqual({zoom:2.5,panX:-1,panY:0});
  });
  it('counts groups, not apertures or highest sparse label, and swaps rather than duplicating', () => {
    const [frame]=getFrameChoices([{id:'one',slots:[{source:'photo_4'},{source:'photo_2'},{source:'photo_4'}]}]);
    expect(frame.required).toBe(2);
    const initial=fillGroupPhotos(frame.groups,5);
    expect(initial).toEqual([0,1]);
    expect(photosForFrameSlots(frame,initial)).toEqual([0,1,0]);
    expect(photosForFrameSlots(frame,chooseGroupPhoto(initial,0,1,5))).toEqual([1,0,1]);
    expect(fillGroupPhotos([1,2,3],5,[null,0,4])).toEqual([1,0,4]);
  });
});
