import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { routes } from './app.routes';
import { authGuard } from './core/auth/auth.guard';
import { BlankTrainingPageComponent } from './scenario/blank-training-page.component';
import { CreateNewPageComponent } from './scenario/create-new/create-new-page.component';

describe('Scenario creation routes', () => {
  it('opens the authenticated Create New mockup', () => {
    expect(routes.find(route => route.path === 'scenario/new/:step')).toMatchObject({
      component: CreateNewPageComponent,
      canActivate: [authGuard],
    });
    expect(routes.find(route => route.path === 'scenario/new')).toMatchObject({
      redirectTo: 'scenario/new/kpa-focus',
    });
  });
  it('opens the authenticated existing scenario flow at Source', () => {
    expect(routes.find(route => route.path === 'scenario/existing/:step')).toMatchObject({
      component: CreateNewPageComponent,
      data: { creationMode: 'existing' },
      canActivate: [authGuard],
    });
    expect(routes.find(route => route.path === 'scenario/existing')).toMatchObject({
      redirectTo: 'scenario/existing/source',
    });
  });
  it.each(['scenario', 'scenario/existing/:id/:step'])(
    'renders the empty training screen at %s', path => {
      expect(routes.find(route => route.path === path)).toMatchObject({
        component: BlankTrainingPageComponent,
        canActivate: [authGuard],
      });
    },
  );

  it('keeps chat and saved-review routes active', () => {
    expect(routes.find(route => route.path === 'chat/:scenarioId')).toBeDefined();
    expect(routes.find(route => route.path === 'review/:reportId')).toBeDefined();
  });
});
