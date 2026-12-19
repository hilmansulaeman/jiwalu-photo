import { useCallback, useEffect, useRef, useState } from 'react';
import { readMacDslrPreview } from './dslr.js';

const idle = { active: false, src: '', frame: null, error: '' };

export default function useMacDslrPreview() {
  const current = useRef(null);
  const [preview, setPreview] = useState(idle);

  const clear = useCallback(() => {
    const job = current.current;
    current.current = null;
    if (!job) return;
    clearTimeout(job.timer);
    job.controller.abort();
    if (job.url) URL.revokeObjectURL(job.url);
  }, []);

  const stop = useCallback(() => {
    // Stop the long HTTP stream and discard late frames. The server
    // interrupts gPhoto cooperatively; the shutter waits for child exit.
    clear();
    setPreview(idle);
  }, [clear]);

  const start = useCallback((port, credentials) => {
    if (current.current || document.hidden) return;
    const job = { controller: new AbortController(), timer: null, url: '', lease: Symbol('preview') };
    current.current = job;
    setPreview({ ...idle, active: true });
    async function frame() {
      try {
        await readMacDslrPreview(port, credentials, job.controller.signal, blob => {
          if (current.current !== job) return;
          const next = URL.createObjectURL(blob);
          if (job.url) URL.revokeObjectURL(job.url);
          job.url = next;
          setPreview({ active: true, src: next, frame: { blob, src: next, lease: job.lease }, error: '' });
        });
        if (current.current !== job || document.hidden) return;
        // Only a clean end marker renews the explicitly opened live
        // session. Each window is authorized again by the local server.
        job.timer = setTimeout(frame, 250);
      } catch (error) {
        if (current.current !== job) return;
        clear();
        setPreview({ ...idle, error: error.message || 'Live preview terhenti.' });
      }
    }
    frame();
  }, [clear]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      clear();
    };
  }, [clear, stop]);

  const isCurrentPreview = useCallback(frame => Boolean(frame && current.current?.lease === frame.lease && !document.hidden), []);
  return { ...preview, isCurrentPreview, start, stop };
}
