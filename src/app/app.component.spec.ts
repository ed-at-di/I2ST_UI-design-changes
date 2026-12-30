import '@angular/compiler';

import { NavigationEnd, Router } from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppComponent } from './app.component';
import { ScenarioDraftService } from './scenario/create-new/scenario-draft.service';

const DOD_BANNER_ACKNOWLEDGED_KEY = 'i2st.dod-banner.acknowledged';

type StorageState = {
  getItem: ReturnType<typeof vi.fn>;
  setItem: ReturnType<typeof vi.fn>;
};

function createComponent(storage: StorageState) {
  vi.stubGlobal('sessionStorage', storage);
  vi.stubGlobal('window', { localStorage: storage });
  const router = { url: '/login', events: [] };
  const drafts = { progress: new BehaviorSubject<{ mode: 'new' | 'existing'; visitedSteps: number[] } | null>(null) };
  const component = new AppComponent(router as unknown as Router, drafts as ScenarioDraftService);

  return { component, router, drafts };
}

describe('AppComponent DoD banner', () => {
  let storage: StorageState;

  beforeEach(() => {
    storage = {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
    };
  });

  it('shows the banner before login when the current session has not acknowledged it', () => {
    const { component } = createComponent(storage);

    expect(component.showDodBanner).toBe(true);
  });

  it('hides the banner only after OK acknowledges the current session', () => {
    const { component } = createComponent(storage);

    component.acknowledgeBanner();

    expect(storage.setItem).toHaveBeenCalledWith(DOD_BANNER_ACKNOWLEDGED_KEY, 'true');
    expect(component.showDodBanner).toBe(false);
  });

  it('does not show the banner again when the current session already acknowledged it', () => {
    storage.getItem.mockImplementation((key: string) =>
      key === DOD_BANNER_ACKNOWLEDGED_KEY ? 'true' : null,
    );
    const { component } = createComponent(storage);

    expect(component.showDodBanner).toBe(false);
  });

  it('matches SAMPLE with six New steps, seven Existing steps and visited-step navigation', () => {
    const { component, router, drafts } = createComponent(storage);
    const events = new Subject<NavigationEnd>();
    Object.assign(router, { events, url: '/scenario/existing/source', navigateByUrl: vi.fn() });
    vi.stubGlobal('document', { documentElement: { dataset: {} } });
    component.ngOnInit();
    expect(component.wizardStep).toBe(0);
    expect(component.wizardSteps.map(step => step.label)).toEqual(['Source', 'Assessment', 'Practice Opportunities', 'Scenario Builder', 'Generate Scenario', 'Characters', 'Review']);
    events.next(new NavigationEnd(1, '/scenario/existing/review', '/scenario/existing/review'));
    expect(component.wizardStep).toBe(6);
    component.goToWizardStep(0);
    expect(router).toHaveProperty('navigateByUrl');
    expect((router as unknown as Router).navigateByUrl).toHaveBeenCalledWith('/scenario/existing/source');
    events.next(new NavigationEnd(2, '/scenario/new/kpa-focus', '/scenario/new/kpa-focus'));
    expect(component.wizardStep).toBe(0);
    expect(component.wizardSteps.map(step => step.label)).toEqual(['Assessment', 'Practice Opportunities', 'Scenario Builder', 'Generate Scenario', 'Characters', 'Review']);
    router.url = '/scenario/new/kpa-focus';
    drafts.progress.next({ mode: 'new', visitedSteps: [1, 2, 3] });
    component.goToWizardStep(1);
    expect((router as unknown as Router).navigateByUrl).toHaveBeenLastCalledWith('/scenario/new/decision-map');
    component.goToWizardStep(2);
    expect((router as unknown as Router).navigateByUrl).toHaveBeenLastCalledWith('/scenario/new/details');
    const navigationCount = vi.mocked((router as unknown as Router).navigateByUrl).mock.calls.length;
    component.goToWizardStep(4);
    expect((router as unknown as Router).navigateByUrl).toHaveBeenCalledTimes(navigationCount);
    vi.unstubAllGlobals();
  });
});
