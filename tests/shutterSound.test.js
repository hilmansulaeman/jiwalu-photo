// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createShutterSound } from '../src/utils/shutterSound.js';
import { installShutterAudioMock } from './shutterAudioMock.js';

afterEach(() => vi.unstubAllGlobals());

describe('Local shutter feedback', () => {
  it('unlocks silently and emits one short bounded mono click per accepted call', () => {
    const audio = installShutterAudioMock(vi);
    const shutter = createShutterSound();
    shutter.play();
    expect(audio.createContext).not.toHaveBeenCalled();
    shutter.arm();
    expect(audio.resumeCall).toHaveBeenCalledOnce();
    expect(audio.starts).not.toHaveBeenCalled();
    shutter.play(); shutter.play();
    expect(audio.starts).toHaveBeenCalledTimes(2);
    expect(audio.buffers).toHaveLength(1);
    const { channels, samples, rate } = audio.buffers[0];
    expect(channels).toBe(1);
    expect(samples.length / rate).toBeCloseTo(.082);
    expect(Math.max(...samples.map(Math.abs))).toBeGreaterThan(.15);
    expect(Math.max(...samples.map(Math.abs))).toBeLessThan(.75);
    expect(Math.abs(samples[0])).toBe(0);
    shutter.dispose();
    shutter.play();
    expect(audio.closeCall).toHaveBeenCalledOnce();
    expect(audio.starts).toHaveBeenCalledTimes(2);
  });

  it('rejects delayed playback after the view is disposed, and ignores unavailable output', async () => {
    const audio = installShutterAudioMock(vi, { delayed: true });
    const shutter = createShutterSound();
    shutter.arm(); shutter.arm(); shutter.play();
    expect(audio.resumeCall).toHaveBeenCalledOnce();
    shutter.dispose();
    audio.resolveResume();
    await Promise.resolve(); await Promise.resolve();
    expect(audio.starts).not.toHaveBeenCalled();

    const failed = installShutterAudioMock(vi, { outputFails: true });
    const unavailable = createShutterSound();
    unavailable.arm();
    expect(() => unavailable.play()).not.toThrow();
    expect(failed.starts).not.toHaveBeenCalled();
    unavailable.dispose();
  });
});
