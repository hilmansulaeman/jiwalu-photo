// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import useMacDslrPreview from '../src/utils/useMacDslrPreview.js';
import { readMacDslrPreview } from '../src/utils/dslr.js';

vi.mock('../src/utils/dslr.js', () => ({ readMacDslrPreview: vi.fn() }));

let root;
let host;
let documentHidden;
let makeUrl;
let revokeUrl;
let initialCreate;
let initialRevoke;

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

function Controls() {
  const view = useMacDslrPreview();
  return <>
    <button onClick={() => view.start('example-camera', { sessionToken: 'mock-session' })}>Start</button>
    <button onClick={() => view.stop({ drain: true })}>Shutter prep</button>
    <p>{view.active ? 'active' : 'idle'}</p>
    {view.src && <img src={view.src} alt="preview-fixture" />}
    {view.error && <p role="alert">{view.error}</p>}
  </>;
}

async function render() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Controls />));
}

async function click(label) {
  const button = [...host.querySelectorAll('button')].find(b => b.textContent === label);
  await act(async () => button.click());
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  documentHidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  readMacDslrPreview.mockReset();
  initialCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  initialRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  makeUrl = vi.fn().mockReturnValueOnce('blob:mock-frame-1').mockReturnValueOnce('blob:mock-frame-2');
  revokeUrl = vi.fn();
  Object.defineProperties(URL, {
    createObjectURL: { value: makeUrl, configurable: true },
    revokeObjectURL: { value: revokeUrl, configurable: true },
  });
});

afterEach(async () => {
  if (root) {
    await act(async () => root.unmount());
    root = null;
  }
  host?.remove();
  if (initialCreate) Object.defineProperty(URL, 'createObjectURL', initialCreate);
  else delete URL.createObjectURL;
  if (initialRevoke) Object.defineProperty(URL, 'revokeObjectURL', initialRevoke);
  else delete URL.revokeObjectURL;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});


describe('Opt-in continuous USB framing lifecycle', () => {
  it('starts only once per opt-in, renders multiple frames and renews only after clean completion', async () => {
    const end = deferred();
    let pushFrame;
    readMacDslrPreview.mockImplementationOnce((_id, _auth, _signal, push) => {
      pushFrame = push;
      return end.promise;
    }).mockReturnValueOnce(new Promise(() => {}));
    await render();
    expect(readMacDslrPreview).not.toHaveBeenCalled();
    await click('Start'); await click('Start');
    await act(async () => vi.advanceTimersByTime(8000));
    expect(readMacDslrPreview).toHaveBeenCalledTimes(1);
    expect(readMacDslrPreview.mock.calls[0][1]).toEqual({ sessionToken: 'mock-session' });
    await act(async () => pushFrame(new Blob(['first'], { type: 'image/jpeg' })));
    expect(host.querySelector('img').getAttribute('src')).toBe('blob:mock-frame-1');
    await act(async () => pushFrame(new Blob(['second'], { type: 'image/jpeg' })));
    expect(host.querySelector('img').getAttribute('src')).toBe('blob:mock-frame-2');
    expect(revokeUrl).toHaveBeenCalledWith('blob:mock-frame-1');
    expect(readMacDslrPreview).toHaveBeenCalledTimes(1);
    await act(async () => end.resolve());
    await act(async () => vi.advanceTimersByTime(249));
    expect(readMacDslrPreview).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTime(1));
    expect(readMacDslrPreview).toHaveBeenCalledTimes(2);
    await click('Shutter prep');
    expect(host.querySelector('img')).toBeNull();
    expect(revokeUrl).toHaveBeenCalledWith('blob:mock-frame-2');
  });

  it('aborts the open request before a shutter and discards late frames or clean end', async () => {
    const end = deferred();
    let pushFrame;
    readMacDslrPreview.mockImplementationOnce((_id, _auth, _signal, push) => {
      pushFrame = push;
      return end.promise;
    });
    await render();
    await click('Start'); await click('Shutter prep');
    expect(readMacDslrPreview.mock.calls[0][2].aborted).toBe(true);
    await act(async () => { pushFrame(new Blob(['late'], { type: 'image/jpeg' })); end.resolve(); });
    await act(async () => vi.advanceTimersByTime(4000));
    expect(readMacDslrPreview).toHaveBeenCalledTimes(1);
    expect(host.querySelector('img')).toBeNull();
  });

  it('aborts on hiding or unmount, and never restarts on visible or after errors', async () => {
    const pending = deferred();
    readMacDslrPreview.mockReturnValueOnce(pending.promise)
      .mockRejectedValueOnce(new Error('USB fixture busy')).mockReturnValueOnce(pending.promise);
    await render();
    await click('Start');
    const first = readMacDslrPreview.mock.calls[0][2];
    documentHidden.mockReturnValue(true);
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(first.aborted).toBe(true);
    documentHidden.mockReturnValue(false);
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    await act(async () => vi.advanceTimersByTime(2000));
    expect(readMacDslrPreview).toHaveBeenCalledTimes(1);
    await click('Start');
    expect(host.querySelector('[role="alert"]').textContent).toBe('USB fixture busy');
    await act(async () => vi.advanceTimersByTime(2000));
    expect(readMacDslrPreview).toHaveBeenCalledTimes(2);
    await click('Start');
    const last = readMacDslrPreview.mock.calls[2][2];
    await act(async () => root.unmount());
    root = null;
    expect(last.aborted).toBe(true);
  });
});

describe('Bounded preview packet reader', () => {
  function simulatedStream(chunks) {
    return {
      read: vi.fn(async () => chunks.length ? { value: Uint8Array.from(chunks.shift()), done: false } : { done: true }),
      cancel: vi.fn().mockResolvedValue(undefined),
      releaseLock: vi.fn(),
    };
  }
  it('parses split prefixes and multiple JPEG frames without retaining prior packets', async () => {
    const { consumeMacPreview } = await vi.importActual('../src/utils/dslr.js');
    const reader = simulatedStream([[0, 0], [0,4,255], [216,255,217,0,0,0,5,255,216], [4,255,217,0,0,0,0]]);
    const got = vi.fn();
    await consumeMacPreview(reader, new AbortController().signal, got);
    expect(got.mock.calls.map(([blob]) => [blob.type, blob.size])).toEqual([['image/jpeg', 4], ['image/jpeg', 5]]);
    expect(reader.cancel).toHaveBeenCalledOnce();
    expect(reader.releaseLock).toHaveBeenCalledOnce();
  });

  it.each([
    [[[0, 32, 0, 1]], 'Ukuran frame'],
    [[[0, 0, 0, 4, 255, 216, 255, 217]], 'terputus'],
    [[[0, 0, 0, 0]], 'Ukuran frame'],
  ])('refuses invalid length or unchecked EOF %#', async (chunks, message) => {
    const { consumeMacPreview } = await vi.importActual('../src/utils/dslr.js');
    const reader = simulatedStream(chunks);
    await expect(consumeMacPreview(reader, new AbortController().signal, vi.fn())).rejects.toThrow(message);
    expect(reader.cancel).toHaveBeenCalledOnce();
  });
});
