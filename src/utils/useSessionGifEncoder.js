import { useCallback, useEffect, useRef, useState } from 'react';
import { SESSION_GIF_MAX_BYTES, isSessionGifData } from './sessionGifSampler.js';

const idle = {phase:'idle', src:'', message:''};
const messages = {
  live: {
    missing: 'Belum ada cukup cuplikan LIVE. Semua foto tetap tersedia.',
    failed: 'Cuplikan LIVE belum berhasil dibuat. Semua foto tetap tersedia.',
    hidden: 'Cuplikan LIVE dihentikan saat halaman tidak aktif.',
  },
  poses: {
    missing: 'GIF butuh tiga jepretan. Semua foto tetap tersedia.',
    failed: 'GIF tiga jepretan belum berhasil dibuat. Semua foto tetap tersedia.',
    hidden: 'GIF dihentikan saat halaman tidak aktif. Semua foto tetap tersedia.',
  },
};

export function useSessionGifEncoder(kind = 'live') {
  const text = messages[kind];
  const current = useRef(null);
  const [gif,setGif]=useState(idle);
  const dispose=useCallback(() => {
    const job=current.current;
    current.current=null;
    if (!job) return;
    clearTimeout(job.timeout);
    job.controller.abort();
    job.worker?.terminate();
    if (job.reader?.readyState===FileReader.LOADING) job.reader.abort();
  }, []);
  const clear=useCallback(() => {dispose();setGif(idle);},[dispose]);

  const encode=useCallback(async source=>{
    dispose();
    if (!source || document.hidden || typeof Worker !== 'function') {
      setGif({...idle,phase:'unavailable',message:text.missing});
      return;
    }

    const job={ controller:new AbortController() };
    current.current=job;
    setGif({...idle,phase:'encoding'});
    const fail=()=>{
      if (current.current!==job) return;
      dispose();
      setGif({...idle,phase:'unavailable',message:text.failed});
    };
    job.timeout=setTimeout(fail,16000);
    try {
      const clip = typeof source === 'function' ? await source(job.controller.signal) : source;
      if (current.current !== job) return;
      if (!clip || clip.frames.length < 2 || (kind === 'poses' && clip.frames.length !== 3)) {
        dispose();
        setGif({...idle,phase:'unavailable',message:text.missing});
        return;
      }
      job.worker=new Worker(new URL('./boothGif.worker.js', import.meta.url), {type:'module'});
      job.worker.onerror=fail;
      job.worker.onmessage=({data})=>{
        if (current.current!==job) return;
        const result=data?.result;
        if (!(result instanceof ArrayBuffer) || result.byteLength<20 || result.byteLength>SESSION_GIF_MAX_BYTES) {
          fail();return;
        }
        job.worker.terminate();
        job.worker=null;
        job.reader=new FileReader();
        job.reader.onerror=fail;
        job.reader.onload=()=>{
          if (current.current!==job) return;
          const src=job.reader.result;
          if (document.hidden || !isSessionGifData(src)) {fail();return;}
          dispose();
          setGif({...idle,phase:'ready',src});
        };
        job.reader.readAsDataURL(new Blob([result],{type:'image/gif'}));
      };
      job.worker.postMessage(clip,clip.frames.map(frame=>frame.rgba));
    } catch {fail();}
  },[dispose,kind,text]);

  useEffect(()=>{
    const onHidden=()=>{
      if (document.hidden && current.current) {
        dispose();
        setGif({...idle,phase:'unavailable',message:text.hidden});
      }
    };
    document.addEventListener('visibilitychange',onHidden);
    return ()=>{document.removeEventListener('visibilitychange',onHidden);dispose();};
  },[dispose,text]);

  return {gif,encode,clear};
}
