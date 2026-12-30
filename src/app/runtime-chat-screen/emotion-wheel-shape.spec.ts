import { describe, expect, it } from 'vitest';
import { EMOTIONS, emptyEmotionScores } from '@/core/scenario/case-emotion';
import { emotionPeak, emotionPetal, emotionPoint, relativeEmotionShape, fixedEmotionShape } from './emotion-wheel-shape';

describe('relative emotion flower geometry', () => {
  it('keeps other petals still when a manual slider changes the peak', () => {
    const scores = { ...emptyEmotionScores(), fear: .4, joy: .2 };
    for (const { key } of EMOTIONS) for (const value of [0, .05, .95, .2, 1]) {
      const before = fixedEmotionShape(scores);
      const after = fixedEmotionShape({ ...scores, [key]: value });
      EMOTIONS.forEach((emotion, index) => {
        if (emotion.key !== key) expect(emotionPetal(after[emotion.key], index)).toBe(emotionPetal(before[emotion.key], index));
      });
      expect(after[key]).toBe(value * .9);
    }
    expect(fixedEmotionShape(scores).joy / fixedEmotionShape(scores).fear).toBe(.5);
    expect(fixedEmotionShape(null)).toEqual(emptyEmotionScores());
  });

  it('places the peak at 90% of the radius while preserving exact proportions', () => {
    const scores = { ...emptyEmotionScores(), joy: .2, fear: .4, anger: .1 };
    const shape = relativeEmotionShape(scores);
    expect(shape.fear).toBe(.9);
    expect(shape.joy / shape.fear).toBe(.5);
    expect(shape.anger / shape.fear).toBe(.25);
    expect(shape.sadness).toBe(0);
    expect(emotionPeak(scores)).toBe(.4);
    expect(scores.joy).toBe(.2);
    expect(scores.fear).toBe(.4);
  });

  it.each([.001, .2, .4, .8, 1])('scales each person independently with a peak of %s', peak => {
    const shape = relativeEmotionShape({ ...emptyEmotionScores(), trust: peak, disgust: peak / 2 });
    expect(shape.trust).toBe(.9);
    expect(shape.disgust).toBe(.45);
  });

  it.each([null, emptyEmotionScores()])('leaves absent and all-zero scores empty', scores => {
    expect(relativeEmotionShape(scores)).toEqual(emptyEmotionScores());
    expect(emotionPeak(scores)).toBe(0);
    expect(emotionPetal(0, 2)).toBe('M 140 140 Q 140 140 140 140 Q 140 140 140 140 Z');
  });

  it('preserves every direction and scales control points without a minimum radius', () => {
    for (const [index] of EMOTIONS.entries()) {
      const tip = emotionPoint(82 * .9, index);
      expect(Math.hypot(tip.x - 140, tip.y - 140)).toBeCloseTo(82 * .9, 10);
      const full = emotionPetal(.9, index).match(/-?\d+(?:\.\d+)?/g)!.map(Number);
      const half = emotionPetal(.45, index).match(/-?\d+(?:\.\d+)?/g)!.map(Number);
      full.forEach((value, coordinate) => expect(half[coordinate] - 140).toBeCloseTo((value - 140) / 2, 10));
    }
  });

  it('retains the shape for proportionally identical states of different intensities', () => {
    const low = { ...emptyEmotionScores(), joy: .2, trust: .4 };
    const high = { ...emptyEmotionScores(), joy: .4, trust: .8 };
    expect(relativeEmotionShape(low)).toEqual(relativeEmotionShape(high));
    expect(emotionPeak(low)).toBe(.4);
    expect(emotionPeak(high)).toBe(.8);
  });
});
