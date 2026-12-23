export const GIF_ART_MAX_BYTES=3*1024*1024;
const MAX_SIDE=4096, MAX_PIXELS=8*1024*1024;
export const GIF_ART_PRESETS = [
  ['16:9', [[1920,1080],[1080,1920]]], ['3:2', [[1620,1080],[1080,1620]]],
  ['4:3', [[1440,1080],[1080,1440]]], ['5:4', [[1350,1080],[1080,1350]]], ['1:1', [[1080,1080]]],
];
const kindError=() => new Error('Pilih file PNG transparan tanpa animasi.');
const dimensionsError=() => new Error('Ukuran PNG maksimum 4096 px per sisi dan 8 megapiksel.');
const aborted=()=>new DOMException('Dibatalkan','AbortError');
export function inspectGifPng(bytes) {
  const b = new Uint8Array(bytes), d = new DataView(b.buffer,b.byteOffset,b.byteLength);
  if (!b.length || b.length>GIF_ART_MAX_BYTES) throw new Error('Ukuran maksimum file adalah 3 MB.');
  if (b.length<33 || [137,80,78,71,13,10,26,10].some((v,i)=>b[i]!==v) || d.getUint32(8)!==13 || String.fromCharCode(...b.subarray(12,16))!=='IHDR') throw kindError();
  const width=d.getUint32(16), height=d.getUint32(20);
  if (!width||!height||width>MAX_SIDE||height>MAX_SIDE||width*height>MAX_PIXELS) throw dimensionsError();
  let end=false;
  for(let i=8;i<b.length;) {
    if(i+12>b.length) throw kindError();
    const n=d.getUint32(i), k=String.fromCharCode(...b.subarray(i+4,i+8)), next=i+n+12;
    if(next>b.length||['acTL','fcTL','fdAT'].includes(k))throw kindError();
    if(k==='IEND'){if(n!==0||next!==b.length)throw kindError();end=true;}
    i=next;
  }
  if(!end) throw kindError(); return {width,height};
}
function readBlob(file,method,signal) {
  return new Promise((resolve,reject)=>{
    if(signal?.aborted) {reject(aborted());return;}
    const reader=new FileReader(), cancel=()=>reader.abort();
    signal?.addEventListener('abort',cancel,{once:true});
    reader.onloadend=()=>{signal?.removeEventListener('abort',cancel);
      if(signal?.aborted)reject(aborted());else if(reader.error||reader.result==null)reject(kindError());else resolve(reader.result);
    };
    reader[method](file);
  });
}
export async function gifArtworkDraft(file,signal) {
  if (!file||!file.size) throw kindError();
  if(file.size>GIF_ART_MAX_BYTES)throw new Error('Ukuran maksimum file adalah 3 MB.');
  const bytes=await readBlob(file,'readAsArrayBuffer',signal);
  const {width,height}=inspectGifPng(bytes);
  const blob=new Blob([bytes],{type:'image/png'}), url=await readBlob(blob,'readAsDataURL',signal);
  const img=new Image(); img.src=url;
  try{await img.decode();}catch{throw kindError();}
  if(signal?.aborted)throw aborted();
  if(img.naturalWidth!==width || img.naturalHeight!==height)throw kindError();
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  try{
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx)throw new Error('Pratinjau PNG belum bisa dibaca.');
    ctx.drawImage(img,0,0);
    for(let y=0;y<height;y+=64){
      const data=ctx.getImageData(0,y,width,Math.min(64,height-y)).data;
      for(let i=3;i<data.length;i+=4)if(data[i]<255)return {file:blob,url,width,height};
    }
    throw new Error('PNG ini tidak memiliki area transparan. Pilih frame tanpa latar.');
  }finally{canvas.width=canvas.height=1;}
}
async function transparentGifCanvas(width,height,signal){
  if(signal?.aborted)throw aborted();
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  try{
    const file=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Template belum bisa dibuat.')),'image/png'));
    const url=await readBlob(file,'readAsDataURL',signal);return {file,url,width,height};
  }finally{canvas.width=canvas.height=1;}
}
export async function blankGifArtwork(width,height,signal){
  if(!GIF_ART_PRESETS.some(([,sizes])=>sizes.some(([w,h])=>w===width&&h===height)))throw dimensionsError();
  return transparentGifCanvas(width,height,signal);
}

export const GIF_ART_PATH='/api/admin/frame-gif-artwork';
export function previewGifArt(raw,base) {
  if(typeof raw!=='string'||!raw)return '';
  if(/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(raw))return raw.length<=15*1024*1024?raw:'';
  try{
    const origin=new URL(base,window.location.origin),url=new URL(raw,origin);
    return url.origin===origin.origin && !url.username&&!url.password&&!url.search&&!url.hash&&/^\/files\/frames\/[\w-]+\.(?:png|jpe?g|gif|webp)$/i.test(url.pathname)?url.href:'';
  }catch{return '';}
}
export const GIF_RESIZE_SIZES = GIF_ART_PRESETS.flatMap(([,sizes])=>sizes);

export function storedGifPngSource(raw,base) {
  const safe=previewGifArt(raw,base);
  if (!safe) return '';
  if (/^data:image\/png;base64,/i.test(safe)) return safe;
  try {
    const address=new URL(safe);
    return address.origin===window.location.origin && /\.png$/i.test(address.pathname) ? address.href : '';
  } catch { return ''; }
}

const resizableArtworkError = () => new Error('Desain PNG transparan tidak bisa dibuka. Pilih file PNG dari perangkat ini.');
const resizeLimitError = () => new Error('Ukuran PNG melebihi 3 MB. Coba ukuran lain atau sederhanakan desain.');

export async function readGifResizeSource(input,base,signal) {
  signal?.throwIfAborted();
  if (input instanceof Blob) {
    if (input.size > GIF_ART_MAX_BYTES) throw resizeLimitError();
    if (!input.size || input.type !== 'image/png') throw resizableArtworkError();
    return input;
  }
  const url=storedGifPngSource(input,base);
  if (!url) throw resizableArtworkError();
  if (/^data:/i.test(url)) {
    const payload=url.slice(url.indexOf(',')+1);
    if (payload.length>Math.ceil(GIF_ART_MAX_BYTES*4/3)+4) throw resizeLimitError();
    let raw;
    try { raw=atob(payload); } catch { throw resizableArtworkError(); }
    if (!raw.length) throw resizableArtworkError();
    if (raw.length>GIF_ART_MAX_BYTES) throw resizeLimitError();
    return new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:'image/png'});
  }
  let res;
  try { res=await fetch(url,{mode:'same-origin',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal}); }
  catch { signal?.throwIfAborted();throw resizableArtworkError(); }
  if (!res.ok || !res.body || res.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='image/png') throw resizableArtworkError();
  if (Number(res.headers.get('Content-Length'))>GIF_ART_MAX_BYTES) throw resizeLimitError();
  const reader=res.body.getReader(), chunks=[];
  let total=0;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const {done,value}=await reader.read();
      if (done) break;
      total+=value.byteLength;
      if (total>GIF_ART_MAX_BYTES) throw resizeLimitError();
      chunks.push(value);
    }
  } catch (err) {
    void reader.cancel().catch(()=>{});
    signal?.throwIfAborted();
    if (total>GIF_ART_MAX_BYTES) throw err;
    throw resizableArtworkError();
  } finally { reader.releaseLock(); }
  signal?.throwIfAborted();
  if (!total) throw resizableArtworkError();
  return new Blob(chunks,{type:'image/png'});
}

export function fitGifArtwork(width,height,targetWidth,targetHeight) {
  const scale=Math.min(targetWidth/width,targetHeight/height);
  const w=width*scale,h=height*scale;
  return {x:(targetWidth-w)/2,y:(targetHeight-h)/2,w,h};
}

// An opaque picture must not pass just because fit adds transparent margins;
// a wholly empty texture also is not a design to resize.
function retainsDesignAndAlpha(ctx,w,h,signal) {
  let ink=false, transparency=false;
  for (let y=0;y<h;y+=64) {
    signal?.throwIfAborted();
    const rgba=ctx.getImageData(0,y,w,Math.min(64,h-y)).data;
    for (let i=3;i<rgba.length;i+=4) {
      ink ||= rgba[i]>0;
      transparency ||= rgba[i]<255;
      if (ink && transparency) return true;
    }
  }
  return false;
}

export async function resizeGifArtwork(source,targetWidth,targetHeight,signal) {
  if (!GIF_RESIZE_SIZES.some(([w,h])=>w===targetWidth&&h===targetHeight)) throw dimensionsError();
  if (!(source instanceof Blob) || source.type!=='image/png' || !source.size) throw resizableArtworkError();
  if (source.size>GIF_ART_MAX_BYTES) throw resizeLimitError();
  const {width,height}=inspectGifPng(await readBlob(source,'readAsArrayBuffer',signal));
  const src=await readBlob(source,'readAsDataURL',signal);
  const img=new Image(), stop=()=>img.removeAttribute('src');
  signal?.addEventListener('abort',stop,{once:true});
  const canvas=document.createElement('canvas');
  try {
    img.src=src;
    try { await img.decode(); } catch { signal?.throwIfAborted();throw resizableArtworkError(); }
    signal?.throwIfAborted();
    if (img.naturalWidth!==width || img.naturalHeight!==height) throw resizableArtworkError();
    canvas.width=width;canvas.height=height;
    let ctx=canvas.getContext('2d',{willReadFrequently:true});
    if (!ctx) throw resizableArtworkError();
    ctx.drawImage(img,0,0);
    if (!retainsDesignAndAlpha(ctx,width,height,signal)) throw new Error('Gunakan desain PNG yang berisi gambar dan area transparan, bukan foto penuh atau template kosong.');
    canvas.width=targetWidth;canvas.height=targetHeight;
    ctx=canvas.getContext('2d',{willReadFrequently:true});
    if (!ctx) throw resizableArtworkError();
    ctx.imageSmoothingQuality='high';
    const {x,y,w,h}=fitGifArtwork(width,height,targetWidth,targetHeight);
    ctx.drawImage(img,x,y,w,h);
    if (!retainsDesignAndAlpha(ctx,targetWidth,targetHeight,signal)) throw new Error('Desain atau transparansi tidak terbaca pada ukuran ini.');
    const file=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(resizableArtworkError()),'image/png'));
    const output=inspectGifPng(await readBlob(file,'readAsArrayBuffer',signal));
    if (output.width!==targetWidth || output.height!==targetHeight) throw new Error('Ukuran hasil belum dapat dikonfirmasi.');
    const url=await readBlob(file,'readAsDataURL',signal);
    return {file,url,width:targetWidth,height:targetHeight,resizedFrom:{width,height}};
  } finally {
    signal?.removeEventListener('abort',stop);stop();
    canvas.width=canvas.height=1;
  }
}

export function checkedGifArtRows(rows){
  if(!Array.isArray(rows)||!rows.every(x=>typeof x?.id==='string' && !!x.id && typeof x.active==='boolean' && typeof x.name==='string' && typeof x.imageUrl==='string' && typeof x.slotJson==='string')||new Set(rows.map(x=>x.id)).size!==rows.length)throw new Error('Koleksi belum bisa dimuat.');
  return rows;
}
export function gifArtReceipt(row,id,draft,original){
  if(!row||row.id!==id||row.imageUrl!==draft.url||typeof row.updatedAt!=='string'||row.updatedAt.startsWith('0001-')||!Number.isFinite(Date.parse(row.updatedAt)))return false;
  if(original)return row.name===original.name && row.active===original.active && row.slotJson===original.slotJson &&
    row.createdAt===original.createdAt && (row.imageUrl===original.imageUrl || row.updatedAt!==original.updatedAt);
  return row.name==='Frame GIF' && row.active===true && row.slotJson==='[]' && !String(row.createdAt).startsWith('0001-') && Number.isFinite(Date.parse(row.createdAt));
}
export async function saveGifArtwork(base,token,id,original,draft){
  const form=new FormData();form.append('id',id);if(original)form.append('updatedAt',original.updatedAt);
  form.append('file',draft.file,'frame.png');
  const res=await fetch(base+GIF_ART_PATH,{method:original?'PUT':'POST',headers:{Authorization:'Bearer '+token},body:form,cache:'no-store',redirect:'error'});
  if(!res.ok)throw Object.assign(new Error(),{status:res.status});
  const body=await res.json();if(res.status!==200||!gifArtReceipt(body?.data,id,draft,original))throw new Error('unacknowledged');
  return body.data;
}
