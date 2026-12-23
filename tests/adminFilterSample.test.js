import { describe,expect,it } from 'vitest';
import { ADMIN_FILTER_SAMPLE_MAX_BYTES,inspectAdminFilterSample } from '../src/utils/adminFilterSample.js';

const signature=Buffer.from([137,80,78,71,13,10,26,10]);
function chunk(type,payload=Buffer.alloc(0)) {
  const header=Buffer.alloc(8);
  header.writeUInt32BE(payload.length);
  header.write(type,4);
  // Fixture tests structural preflight only. Native decoding is covered separately.
  return Buffer.concat([header,payload,Buffer.alloc(4)]);
}
function png(width=1200,height=1800,more=[]) {
  const ihdr=Buffer.alloc(13);
  ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=2;
  return Buffer.concat([signature,chunk('IHDR',ihdr),...more,chunk('IDAT',Buffer.from([1])),chunk('IEND')]);
}
function jpeg(width=3000,height=4000,sof=192) {
  return Buffer.from([255,216,255,sof,0,11,8,height>>8,height&255,width>>8,width&255,1,1,17,0,
    255,218,0,8,1,1,0,0,63,0,12,255,217]);
}
function inspect(buffer,mime='') {
  return inspectAdminFilterSample(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset + buffer.byteLength),mime);
}

describe('Admin filter sample image preflight before native decode',()=>{
  it.each([[png(),'image/png'],[jpeg(),'image/jpeg'],[jpeg(400,600,194),'image/jpeg']])(
    'accepts genuine types and their detected signature when file MIME is unavailable', (image,type)=>{
      expect(inspect(image,type)).toBe(type);
      expect(inspect(image)).toBe(type);
    });
  it('rejects unknown bytes, animations and mismatched declarations',()=>{
    expect(()=>inspect(Buffer.from('<svg/>'),'image/png')).toThrow('Pilih foto JPG atau PNG.');
    expect(()=>inspect(Buffer.from('GIF89a'),'image/gif')).toThrow('Pilih foto JPG atau PNG.');
    expect(()=>inspect(jpeg(),'image/png')).toThrow('Pilih foto JPG atau PNG.');
    expect(()=>inspect(png(300,200,[chunk('acTL',Buffer.alloc(8))]))).toThrow('PNG animasi');
  });
  it('rejects corrupt/truncated structural headers and empty dimensions',()=>{
    expect(()=>inspect(png().subarray(0,-1))).toThrow('tidak bisa dibaca');
    expect(()=>inspect(jpeg().subarray(0,-1))).toThrow('tidak bisa dibaca');
    expect(()=>inspect(jpeg(0,4000))).toThrow('tidak bisa dibaca');
    expect(()=>inspect(Buffer.concat([png(),Buffer.from('extra')]))).toThrow('tidak bisa dibaca');
  });
  it('rejects oversized source bytes, maximum edge and pixel budget before decoding',()=>{
    expect(()=>inspect(Buffer.alloc(ADMIN_FILTER_SAMPLE_MAX_BYTES + 1),'image/png')).toThrow('10 MB');
    expect(()=>inspect(png(8001,100))).toThrow('24 MP');
    expect(()=>inspect(jpeg(6000,6000))).toThrow('24 MP');
    expect(inspect(jpeg(6000,4000))).toBe('image/jpeg');
  });
});
