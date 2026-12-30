import { describe, expect, it } from 'vitest';
import { fitEmotionWheel } from './emotion-wheel-layout';

const sizes = [22, 31, 27, 47, 48, 45, 34, 76].map(width => ({ width, height: 14 }));

describe('responsive emotion wheel layout', () => {
  it.each([160, 220, 280, 360, 480, 576, 900])('fits measured labels and maximizes the circle at %s px', width => {
    const layout = fitEmotionWheel(width, sizes);
    expect(Math.min(...layout.labels.map(label => label.x - label.width / 2))).toBeCloseTo(6, 5);
    expect(width - Math.max(...layout.labels.map(label => label.x + label.width / 2))).toBeCloseTo(6, 5);
    expect(Math.min(...layout.labels.map(label => label.y - label.height / 2))).toBeCloseTo(4, 5);
    expect(layout.height - Math.max(...layout.labels.map(label => label.y + label.height / 2))).toBeCloseTo(4, 5);
    expect(layout.radius).toBeGreaterThan(0);
    for (const label of layout.labels) {
      const nearestX = Math.max(0, Math.abs(label.x - layout.centerX) - label.width / 2);
      const nearestY = Math.max(0, Math.abs(label.y - layout.centerY) - label.height / 2);
      expect(Math.hypot(nearestX, nearestY)).toBeCloseTo(layout.radius + 4, 5);
    }
  });

  it('grows the plot with its panel without growing text', () => {
    const narrow = fitEmotionWheel(240, sizes);
    const wide = fitEmotionWheel(576, sizes);
    expect(wide.radius).toBeGreaterThan(narrow.radius * 2);
    expect(wide.labels.map(label => label.width)).toEqual(narrow.labels.map(label => label.width));
  });
});
