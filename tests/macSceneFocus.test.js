import { describe, expect, it } from 'vitest';
import { markMacFocusAccepted, newMacFocusMeter, observeMacFocus } from '../src/utils/macSceneFocus.js';

const tiles = Array.from({ length: 12 }, (_, i) => i % 2 ? 25 : -25);
const soft = { mean: 126, contrast: 29, edge: 3, tiles };
const crisp = { ...soft, edge: 22 };
const blank = { mean: 123, contrast: 3, edge: 1, tiles: Array(12).fill(0) };
const other = { ...soft, tiles: tiles.map(x => -x) };
const third = { ...soft, tiles: Array.from({ length: 12 }, (_, i) => i < 6 ? -35 : 35) };
const rig = () => {
  const meter = newMacFocusMeter();
  let time = 0;
  const feed = (count, sample, allow = true) => {
    return Array.from({length: count}, (_, i) => observeMacFocus(meter, typeof sample === 'function' ? sample(i) : sample, time += 450, allow));
  };
  return { meter, feed, wait: ms => { time += ms; }, clock: () => time };
};
const focusCount = results => results.filter(result => result.focus).length;

describe('local autofocus meter', () => {
  it('does nothing in a flat view, on sharp initial frames, during motion, or when inactive', () => {
    expect(focusCount(rig().feed(80, blank))).toBe(0);
    expect(focusCount(rig().feed(20, crisp))).toBe(0);
    expect(focusCount(rig().feed(50, i => i % 2 ? soft : other))).toBe(0);
    expect(focusCount(rig().feed(20, soft, false))).toBe(0);
  });

  it('gives a stable already-soft subject one attempt, and caps changing subjects through cooldown', () => {
    const { feed, meter, wait } = rig();
    expect(focusCount(feed(3, soft))).toBe(0);
    expect(focusCount(feed(6, soft))).toBe(1);
    expect(focusCount(feed(7, other))).toBe(0); // changed but still cooling down
    wait(25000);
    expect(focusCount(feed(10, other))).toBe(1);
    wait(25000);
    expect(focusCount(feed(30, third))).toBe(0);
    expect(meter.attempts).toBe(2);
  });

  it('waits for sustained blur, suppresses repeats for the same scene, and detects an arriving subject', () => {
    const blur = rig();
    blur.feed(8, crisp);
    expect(focusCount(blur.feed(2, soft))).toBe(0);
    expect(focusCount(blur.feed(1, soft))).toBe(1);
    blur.wait(30000);
    expect(focusCount(blur.feed(20, soft))).toBe(0);
    const subject = rig();
    subject.feed(8, blank);
    expect(focusCount(subject.feed(3, other))).toBe(0);
    expect(focusCount(subject.feed(7, other))).toBe(1);
  });

  it('marks a recently requested AF frame ready only if detailed, steady, and from the same current scene', () => {
    const test = rig();
    test.feed(6, soft);
    markMacFocusAccepted(test.meter, test.clock());
    expect(test.feed(4, soft).some(v => v.ready)).toBe(false);
    expect(test.feed(4, crisp).some(v => v.ready)).toBe(true);
    expect(test.feed(1, other)[0].ready).toBe(false);
    test.wait(9000);
    expect(test.feed(4, crisp).some(v => v.ready)).toBe(false);
  });
});
