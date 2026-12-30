import '@angular/compiler';

import { Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { ErrorStateService } from '../core/error-state.service';
import { ErrorPageComponent } from './error-page.component';

function createComponent(message = 'Rendered screen failed') {
  const errorState = { message };
  const router = {
    navigateByUrl: vi.fn().mockResolvedValue(true),
  };
  const component = new ErrorPageComponent(
    errorState as ErrorStateService,
    router as unknown as Router,
  );

  return { component, router };
}

describe('ErrorPageComponent', () => {
  it('exposes the latest error message for display', () => {
    const { component } = createComponent('White screen render failure');

    expect(component.errorMessage).toBe('White screen render failure');
  });

  it('navigates back home when requested', async () => {
    const { component, router } = createComponent();

    await component.goHome();

    expect(router.navigateByUrl).toHaveBeenCalledWith('/home');
  });

  it('reloads the browser when retrying', () => {
    const { component } = createComponent();
    const reload = vi.fn();
    vi.stubGlobal('window', { location: { reload } });

    try {
      component.reload();

      expect(reload).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});