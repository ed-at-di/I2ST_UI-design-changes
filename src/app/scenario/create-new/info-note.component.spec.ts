import '@angular/compiler';
import { ElementRef } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { InfoNoteComponent } from './info-note.component';

function createNote(left = 200, top = 100) {
  vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 800 });
  const component = new InfoNoteComponent();
  component.trigger = new ElementRef({
    getBoundingClientRect: () => ({ left, top, height: 19 }),
  } as HTMLElement);
  component.tooltip = new ElementRef({ offsetWidth: 310, offsetHeight: 52 } as HTMLElement);
  return component;
}

afterEach(() => vi.unstubAllGlobals());

describe('Creation information tooltips', () => {
  it('starts hidden and opens centered on the icon like SAMPLE', () => {
    const note = createNote();
    expect(note.visible).toBe(false);
    note.show();
    expect(note.visible).toBe(true);
    expect(note.left).toBe(192);
    expect(note.top).toBe(109.5);
  });

  it('keeps the popover inside the viewport near either edge', () => {
    const right = createNote(990, 790);
    right.show();
    expect(right.left).toBe(682);
    expect(right.top).toBe(766);
    const left = createNote(0, 0);
    left.show();
    expect(left.left).toBe(8);
    expect(left.top).toBe(34);
  });

  it('stays open while the icon has hover or focus and dismisses on viewport changes', () => {
    const note = createNote();
    note.hovered = true;
    note.hide();
    expect(note.visible).toBe(true);
    note.hovered = false;
    note.focused = true;
    note.hide();
    expect(note.visible).toBe(true);
    note.focused = false;
    note.hide();
    expect(note.visible).toBe(false);
    note.show();
    note.dismiss();
    expect(note.visible).toBe(false);
  });

  it('gives each tooltip a unique accessible description and supports Escape', () => {
    expect(new InfoNoteComponent().tooltipId).not.toBe(new InfoNoteComponent().tooltipId);
    const source = readFileSync(new URL('./info-note.component.ts', import.meta.url), 'utf8');
    expect(source).toContain('[attr.aria-describedby]="tooltipId"');
    expect(source).toContain('role="tooltip"');
    expect(source).toContain('(keydown.escape)="visible = false"');
    expect(source).toContain('prefers-reduced-motion');
  });

  it('replaces every native information title, including dynamic persona help', () => {
    const template = readFileSync(new URL('./create-new-page.component.html', import.meta.url), 'utf8');
    expect(template).not.toContain('class="infoMark"');
    expect(template).toMatch(/Rubric\* <app-info-note\b/);
    expect(template).toMatch(/Scenario Domain\* <app-info-note\b/);
    expect(template).toContain('<app-info-note [text]="field.info"');
  });
});
