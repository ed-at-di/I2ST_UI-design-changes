import { Component, ElementRef, HostListener, Input, ViewChild } from '@angular/core';
import { Info, LucideAngularModule } from 'lucide-angular';

let nextTooltipId = 0;

@Component({
  selector: 'app-info-note',
  standalone: true,
  imports: [LucideAngularModule],
  template: `
    <span #trigger class="infoTooltipTrigger" tabindex="0" role="img"
      aria-label="More information" [attr.aria-describedby]="tooltipId"
      (mouseenter)="hovered = true; show()" (mouseleave)="hovered = false; hide()"
      (focus)="focused = true; show()" (blur)="focused = false; hide()"
      (keydown.escape)="visible = false">
      <lucide-icon [img]="info" [size]="17" aria-hidden="true" />
    </span>
    <span #tooltip class="infoTooltipContent" role="tooltip" [id]="tooltipId"
      [class.visible]="visible" [style.left.px]="left" [style.top.px]="top">
      <span class="infoTooltipContentIcon" aria-hidden="true"><lucide-icon [img]="info" [size]="17" /></span>
      <span class="infoTooltipText">{{ text }}</span>
    </span>
  `,
  styles: `
    :host { display: inline-flex; vertical-align: middle; margin-left: 0.3125rem; }
    .infoTooltipTrigger { width: 1.1875rem; height: 1.1875rem; display: inline-grid; place-items: center; color: var(--color-info-icon); cursor: help; }
    .infoTooltipTrigger:focus-visible { outline: 0.125rem solid var(--color-primary-strong); outline-offset: 0.125rem; border-radius: 50%; }
    .infoTooltipContent { position: fixed; z-index: 20; width: min(19.375rem, 72vw); min-height: 2.1875rem; padding: 0.5rem 0.75rem 0.5rem 0.5625rem; display: flex; align-items: flex-start; gap: 0.5625rem; border: 0.0625rem solid var(--color-info-border); border-radius: 0.5625rem; background: var(--color-info-bg); box-shadow: 0 0.5rem 1.5rem var(--color-info-shadow); color: var(--color-info-text); font-size: 0.75rem; font-weight: 650; line-height: 1.45; opacity: 0; visibility: hidden; transform: translateY(-50%) scale(0.98); transform-origin: left center; transition: opacity 140ms ease, transform 140ms ease; pointer-events: none; text-transform: none; letter-spacing: normal; white-space: normal; overflow-wrap: anywhere; }
    .infoTooltipContent.visible { opacity: 1; visibility: visible; transform: translateY(-50%) scale(1); }
    .infoTooltipContentIcon { width: 1.25rem; height: 1.25rem; flex: 0 0 1.25rem; display: inline-grid; place-items: center; color: var(--color-info-icon); }
    .infoTooltipText { padding-top: 0.0625rem; }
    @media (prefers-reduced-motion: reduce) { .infoTooltipContent { transition: none; } }
  `,
})
export class InfoNoteComponent {
  @Input({ required: true }) text = '';
  @ViewChild('trigger', { static: true }) trigger!: ElementRef<HTMLElement>;
  @ViewChild('tooltip', { static: true }) tooltip!: ElementRef<HTMLElement>;
  readonly info = Info;
  readonly tooltipId = `creation-info-${++nextTooltipId}`;
  hovered = false;
  focused = false;
  visible = false;
  left = 0;
  top = 0;

  show(): void {
    const rect = this.trigger.nativeElement.getBoundingClientRect();
    const tooltip = this.tooltip.nativeElement;
    this.left = Math.max(8, Math.min(rect.left - 8, window.innerWidth - tooltip.offsetWidth - 8));
    const halfHeight = tooltip.offsetHeight / 2;
    this.top = Math.max(halfHeight + 8, Math.min(rect.top + rect.height / 2, window.innerHeight - halfHeight - 8));
    this.visible = true;
  }

  hide(): void { this.visible = this.hovered || this.focused; }

  @HostListener('window:resize')
  @HostListener('window:scroll')
  dismiss(): void { this.visible = false; }
}
