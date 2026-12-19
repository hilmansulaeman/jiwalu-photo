export function installShutterAudioMock(vi, { delayed = false, outputFails = false } = {}) {
  const starts = vi.fn();
  const resumeCall = vi.fn();
  const closeCall = vi.fn();
  const buffers = [];
  let resumeNow;
  const createContext = vi.fn();
  class AudioContextFixture {
    constructor() {
      createContext();
      this.state = 'suspended';
      this.sampleRate = 48000;
      this.destination = {};
    }
    resume() {
      resumeCall();
      if (!delayed) {
        this.state = 'running';
        return Promise.resolve();
      }
      return new Promise(resolve => { resumeNow = () => { this.state = 'running'; resolve(); }; });
    }
    close() {
      closeCall();
      this.state = 'closed';
      return Promise.resolve();
    }
    createBuffer(channels, size, rate) {
      const samples = new Float32Array(size);
      buffers.push({ channels, samples, rate });
      return { getChannelData: () => samples };
    }
    createBufferSource() {
      if (outputFails) throw new Error('Fixture audio unavailable');
      return { start: starts, connect() {}, disconnect() {} };
    }
  }
  vi.stubGlobal('AudioContext', AudioContextFixture);
  return { starts, resumeCall, closeCall, createContext, buffers, resolveResume: () => resumeNow?.() };
}
