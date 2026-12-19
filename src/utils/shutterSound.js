const SHUTTER_SECONDS = 0.082;
const MAX_RESUME_DELAY_MS = 280;

function makeClick(context) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.ceil(rate * SHUTTER_SECONDS), rate);
  const samples = buffer.getChannelData(0);
  let bits = 5041;
  let previous = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const echo = t - 0.024;
    bits = (Math.imul(1664525, bits) + 1013904223) >>> 0;
    const noise = bits / 0x80000000 - 1;
    const tick = (noise - previous * 0.78) * Math.exp(-t / 0.0029) * 0.24;
    const body = Math.sin(2 * Math.PI * 530 * t) * Math.exp(-t / 0.0068) * 0.23;
    const returnClick = echo >= 0
      ? (noise * 0.24 + Math.sin(2 * Math.PI * 890 * echo) * 0.14) * Math.exp(-echo / 0.0035)
      : 0;
    const fade = Math.min(1, t / 0.00055, (SHUTTER_SECONDS - t) / 0.008);
    samples[i] = (tick + body + returnClick) * Math.max(0, fade);
    previous = noise;
  }
  return buffer;
}

export function createShutterSound() {
  let context;
  let buffer;
  let resume;

  function arm() {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      if (!context) context = new AudioContext();
      if (!buffer) buffer = makeClick(context);
      if (context.state !== 'running' && context.state !== 'closed' && !resume) {
        // Invoke resume here, in the caller's click handler. No audible
        // node is created until a photo is actually accepted.
        const pending = Promise.resolve(context.resume()).catch(() => {});
        resume = pending;
        pending.then(() => { if (resume === pending) resume = undefined; });
      }
    } catch {
      // Audio output is optional; the booth must still take the photo.
    }
  }

  function play() {
    const output = context;
    if (!output || !buffer || document.hidden) return;
    function sound() {
      if (context !== output || output.state !== 'running' || document.hidden) return;
      try {
        const source = output.createBufferSource();
        source.buffer = buffer;
        source.connect(output.destination);
        source.onended = () => source.disconnect();
        source.start();
      } catch {
        // A blocked or unavailable audio device is not a capture error.
      }
    }
    if (output.state === 'running') sound();
    else if (resume) {
      const acceptedAt = performance.now();
      resume.then(() => {
        if (performance.now() - acceptedAt <= MAX_RESUME_DELAY_MS) sound();
      });
    }
  }

  function dispose() {
    const old = context;
    context = buffer = resume = undefined;
    if (old) {
      try { Promise.resolve(old.close()).catch(() => {}); } catch { /* no output to close */ }
    }
  }

  return { arm, play, dispose };
}
