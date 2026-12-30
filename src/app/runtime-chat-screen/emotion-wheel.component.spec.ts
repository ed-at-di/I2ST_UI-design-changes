import '@angular/compiler';
import { ChangeDetectorRef, ElementRef, Injector, NgZone, runInInjectionContext } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMOTIONS, emptyEmotionScores } from '@/core/scenario/case-emotion';
import { EmotionWheelComponent } from './emotion-wheel.component';
import { emotionPetal } from './emotion-wheel-shape';

function createWheel(): EmotionWheelComponent {
  const injector = Injector.create({
    providers: [
      { provide: ElementRef, useValue: new ElementRef(null) },
      { provide: NgZone, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn() } },
    ],
  });
  return runInInjectionContext(injector, () => new EmotionWheelComponent());
}

describe('EmotionWheelComponent', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('distinguishes not estimated from all-zero scores in the accessible description', () => {
    const component = createWheel();
    component.personName = 'Alex';
    component.ngOnChanges();
    expect(component.description).toBe('Emotion wheel for Alex: not estimated');
    expect(component.animated).toEqual(emptyEmotionScores());
    component.scores = emptyEmotionScores();
    component.ngOnChanges();
    expect(component.description).toContain('all strengths zero');
    expect(component.description).not.toContain('not estimated');
  });

  it('normalizes petals while keeping original strengths in the description', () => {
    const component = createWheel();
    component.scores = { ...emptyEmotionScores(), fear: .4, joy: .2 };
    component.ngOnChanges();
    expect(component.animated.fear).toBe(.9);
    expect(component.animated.joy).toBe(.45);
    expect(component.description).toContain('peak 40%');
    expect(component.description).toContain('Fear 40%, Joy 20%');
    expect(component.scores.fear).toBe(.4);
  });

  it('applies manual strengths immediately with a fixed scale', () => {
    const component = createWheel();
    component.scores = { ...emptyEmotionScores(), trust: .5 };
    component.fixedScale = true;
    component.ngOnChanges();
    expect(component.animated.trust).toBe(.45);
    expect(component.description).toContain('Fixed 0 to 100% scale');
  });

  it('draws zero at the rim by default and switches back immediately', () => {
    const component = createWheel();
    component.fixedScale = true;
    component.scores = emptyEmotionScores();
    component.ngOnChanges();
    expect(component.reversed).toBe(true);
    for (const [index, { key }] of EMOTIONS.entries()) {
      expect(component.valuePetal(key, index)).toBe(emotionPetal(1, index));
    }

    const [{ key: first }, { key: second }] = EMOTIONS;
    component.scores = { ...component.scores, [first]: 1, [second]: .5 };
    component.ngOnChanges();
    expect(component.valuePetal(first, 0)).toBe(emotionPetal(0, 0));
    expect(component.valuePetal(second, 1)).toBe(emotionPetal(.5, 1));

    component.reversed = false;
    expect(component.valuePetal(first, 0)).toBe(emotionPetal(.9, 0));
    component.reversed = true;
    expect(component.valuePetal(first, 0)).toBe(emotionPetal(0, 0));
  });

  it('honors reduced motion without scheduling animation', () => {
    const requestFrame = vi.fn();
    vi.stubGlobal('requestAnimationFrame', requestFrame);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const component = createWheel();
    component.scores = { ...emptyEmotionScores(), anger: .6 };
    component.ngOnChanges();
    expect(component.animated.anger).toBe(.9);
    expect(requestFrame).not.toHaveBeenCalled();
  });

  it('does not restart unchanged animations and cancels frames on teardown', () => {
    const requestFrame = vi.fn(() => 7);
    const cancelFrame = vi.fn();
    vi.stubGlobal('requestAnimationFrame', requestFrame);
    vi.stubGlobal('cancelAnimationFrame', cancelFrame);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    const component = createWheel();
    component.scores = { ...emptyEmotionScores(), joy: .3 };
    component.ngOnChanges();
    component.scores = { ...component.scores };
    component.ngOnChanges();
    expect(requestFrame).toHaveBeenCalledOnce();
    component.ngOnDestroy();
    expect(cancelFrame).toHaveBeenCalledWith(7);
  });
});
