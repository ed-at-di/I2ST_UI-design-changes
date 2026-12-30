import { CommonModule } from '@angular/common';
import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, inject, Input, NgZone, OnChanges, OnDestroy, QueryList, ViewChildren } from '@angular/core';
import { EMOTIONS, EmotionKey, EmotionScores, emptyEmotionScores, emotionSummary } from '@/core/scenario/case-emotion';
import { fitEmotionWheel } from './emotion-wheel-layout';
import { OUTWARD_PETAL_SCALE, emotionPeak, emotionPetal, emotionPoint, fixedEmotionShape, relativeEmotionShape } from './emotion-wheel-shape';

@Component({
  selector: 'app-emotion-wheel',
  standalone: true,
  imports: [CommonModule],
  template: `
    <svg [attr.viewBox]="'0 0 ' + layout.width + ' ' + layout.height" role="img"
      [attr.aria-label]="description" [attr.aria-busy]="busy">
      <title>{{ description }}</title>
      <g [attr.transform]="plotTransform">
        <circle *ngFor="let radius of [20.5, 41, 61.5, 82]" cx="140" cy="140" [attr.r]="radius" class="guide"></circle>
        <g *ngFor="let emotion of emotions; let i = index">
          <path [attr.d]="petal(1, i)" [attr.fill]="emotion.color" class="emptyPetal"></path>
          <line x1="140" y1="140" [attr.x2]="point(82, i).x" [attr.y2]="point(82, i).y" class="spoke"></line>
          <path [attr.d]="valuePetal(emotion.key, i)" [attr.fill]="emotion.color" class="valuePetal"
            [class.unknown]="!scores" [class.expression]="emotion.key === expressionEmotion">
            <title>{{ emotion.label }}: {{ scores ? percent(scores[emotion.key]) + '%' : 'not estimated' }}{{ emotion.key === expressionEmotion ? ' · Avatar expression' : '' }}</title>
          </path>
        </g>
        <circle cx="140" cy="140" r="3" class="center"></circle>
      </g>
      <text class="emotionLabel" *ngFor="let emotion of emotions; let i = index"
        text-anchor="middle" dominant-baseline="central">
        <tspan [attr.x]="layout.labels[i].x" [attr.y]="layout.labels[i].y - 8">{{ emotion.label }}</tspan>
        <tspan class="percentage" [attr.x]="layout.labels[i].x" [attr.y]="layout.labels[i].y + 8">{{ scores ? percent(scores[emotion.key]) + '%' : '' }}</tspan>
      </text>
      <!-- Reserve the same space for unknown, zero and full strengths. -->
      <text #emotionLabel *ngFor="let emotion of emotions" visibility="hidden" aria-hidden="true"
        text-anchor="middle" dominant-baseline="central">
        <tspan x="0" y="-8">{{ emotion.label }}</tspan><tspan class="percentage" x="0" y="8">100%</tspan>
      </text>
    </svg>
    <label class="reverseScale">
      <input #reverseToggle type="checkbox" aria-label="Reverse emotion wheel scale"
        [checked]="reversed" (change)="reversed = reverseToggle.checked">
      R
    </label>`,
  styles: [`
    :host { display: block; width: min(100%, 20rem); min-width: 0; margin: 0 auto; }
    svg { display: block; width: 100%; height: auto; overflow: hidden; }
    .guide, .spoke { stroke: var(--color-border); fill: none; stroke-width: .04375rem; opacity: .35; vector-effect: non-scaling-stroke; }
    .emptyPetal { opacity: .08; }
    .valuePetal { opacity: .82; transition: opacity 160ms; }
    .valuePetal:hover { opacity: 1; }
    .valuePetal.unknown { opacity: 0; }
    .valuePetal.expression { stroke: currentColor; stroke-width: 2; vector-effect: non-scaling-stroke; }
    text { font-size: .8125rem; font-family: inherit; fill: var(--color-text-muted); }
    .percentage { font-variant-numeric: tabular-nums; }
    .center { fill: var(--color-border); }
    .reverseScale { display: flex; align-items: center; gap: .25rem; width: fit-content; min-height: 1.5rem; margin-inline-start: auto; padding-inline: .25rem; color: var(--color-text-muted); font-size: .6875rem; cursor: pointer; }
    .reverseScale input { margin: 0; accent-color: var(--color-text-muted); cursor: inherit; }
    @media (prefers-reduced-motion: reduce) { .valuePetal { transition: none; } }
  `],
})
export class EmotionWheelComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() scores: EmotionScores | null = null;
  @Input() expressionEmotion: EmotionKey | null = null;
  @Input() personName = '';
  @Input() busy = false;
  @Input() fixedScale = false;
  @Input() revealAt: number | null = null;
  readonly emotions = EMOTIONS.map(emotion => ({ ...emotion, color: `var(--color-emotion-${emotion.key})` }));
  readonly point = emotionPoint;
  readonly petal = emotionPetal;
  @ViewChildren('emotionLabel', { read: ElementRef }) private labels!: QueryList<ElementRef<SVGTextElement>>;
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly zone = inject(NgZone);
  private readonly changes = inject(ChangeDetectorRef);
  layout = fitEmotionWheel(320, EMOTIONS.map(() => ({ width: 78, height: 32 })));
  animated = emptyEmotionScores();
  reversed = true;
  private frame = 0;
  private layoutFrame = 0;
  private observer?: ResizeObserver;
  private measuredKey = '';
  private destroyed = false;
  private animationKey = '';

  get plotTransform(): string {
    return `translate(${this.layout.centerX} ${this.layout.centerY}) scale(${this.layout.radius / 82}) translate(-140 -140)`;
  }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.observer = new ResizeObserver(() => this.queueLayout());
      this.observer.observe(this.host.nativeElement);
      document.fonts.ready.then(() => { if (!this.destroyed) this.queueLayout(); });
      this.queueLayout();
    });
  }

  private queueLayout(): void {
    cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = requestAnimationFrame(() => {
      if (this.destroyed) return;
      const width = this.host.nativeElement.getBoundingClientRect().width;
      if (!width) return;
      const sizes = this.labels.map(label => {
        const box = label.nativeElement.getBBox();
        return { width: box.width, height: box.height };
      });
      const key = JSON.stringify([width, sizes]);
      if (key === this.measuredKey) return;
      this.measuredKey = key;
      this.zone.run(() => {
        this.layout = fitEmotionWheel(width, sizes);
        this.changes.markForCheck();
      });
    });
  }

  percent(value: number): number { return Math.round(value * 100); }

  valuePetal(key: EmotionKey, index: number): string {
    const strength = this.animated[key];
    const radius = this.reversed && this.scores ? 1 - strength / OUTWARD_PETAL_SCALE : strength;
    return this.petal(radius, index);
  }

  get description(): string {
    const scale = this.fixedScale ? 'Fixed 0 to 100% scale. '
      : this.scores ? `Relative shape, peak ${this.percent(emotionPeak(this.scores))}%. ` : '';
    return `${scale}Emotion wheel for ${this.personName}: ${this.scores ? emotionSummary(this.scores) || 'all strengths zero' : 'not estimated'}`;
  }

  ngOnChanges(): void {
    const key = JSON.stringify([this.scores, this.fixedScale, this.revealAt]);
    if (key === this.animationKey) return;
    this.animationKey = key;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame);
    const target = this.fixedScale ? fixedEmotionShape(this.scores) : relativeEmotionShape(this.scores);
    if (this.fixedScale || typeof requestAnimationFrame !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.animated = { ...target };
      return;
    }
    const revealAt = this.revealAt;
    const firstReveal = revealAt !== null && Date.now() - revealAt < 1000;
    const start = firstReveal ? emptyEmotionScores() : { ...this.animated };
    const began = firstReveal ? revealAt : Date.now();
    const duration = firstReveal ? 1000 : 280;
    const tick = () => {
      if (this.destroyed) return;
      const progress = Math.max(0, Math.min(1, (Date.now() - began) / duration));
      const eased = 1 - Math.pow(1 - progress, 3);
      this.animated = Object.fromEntries(EMOTIONS.map(({ key }) => [key, start[key] + (target[key] - start[key]) * eased])) as EmotionScores;
      this.changes.markForCheck();
      if (progress < 1) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.observer?.disconnect();
    if (typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.frame);
      cancelAnimationFrame(this.layoutFrame);
    }
  }
}
