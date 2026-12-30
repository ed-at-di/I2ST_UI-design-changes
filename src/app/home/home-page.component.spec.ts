import '@angular/compiler';

import { Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

import { AuthService } from '../core/auth/auth.service';
import { ChatSessionService } from '../core/chat/chat-session.service';
import { CreatedScenarioRecord } from '../core/models';
import { CreatedScenariosService } from '../core/scenario/created-scenarios.service';
import appVersionConfig from '../config/app-version.json';
import { HomePageComponent } from './home-page.component';
import { ScenarioDraftService } from '../scenario/create-new/scenario-draft.service';

const scenarioRecord = (overrides: Partial<CreatedScenarioRecord> = {}): CreatedScenarioRecord => ({
  id: 'scenario-42',
  createdAt: '2026-08-31T00:00:00Z',
  preview: {
    chatbotRole: 'Operations Officer',
    sourceScenario: 'Joint planning meeting - Scenario 4',
    scenarioTitle: 'Joint Planning',
  },
  ratingSystem: null,
  scenario: {},
  ...overrides,
} as CreatedScenarioRecord);

function createComponent(options: { list?: () => Promise<CreatedScenarioRecord[]> } = {}) {
  const router = {
    navigate: vi.fn().mockResolvedValue(true),
    navigateByUrl: vi.fn().mockResolvedValue(true),
  };
  const authService = {
    currentUser: { first_name: 'Ada', last_name: 'Lovelace', username: 'ada' },
    authorization: { role: 'admin', displayName: 'Administrator', capabilities: ['role_assignment.manage'] },
  };
  const chatSession = {
    startSession: vi.fn().mockResolvedValue(true),
    session: { scenario_id: 'session-scenario-42' },
    error: '',
    forgetDeletedCall: vi.fn(),
  };
  const createdScenarios = {
    list: vi.fn(options.list || (() => Promise.resolve([]))),
    resolveLaunchScenario: vi.fn().mockResolvedValue({ scenario_id: 'scenario-42' }),
    deleteCall: vi.fn().mockResolvedValue({ scenarioId: 'scenario-42', sessionIds: ['attempt'], caseIds: ['case'] }),
  };
  const drafts = { read: vi.fn().mockReturnValue(null), clear: vi.fn(), route: vi.fn().mockReturnValue('/scenario/existing/details'), stepLabel: vi.fn().mockReturnValue('Step 3 of 6 \u00b7 Details') };
  const component = new HomePageComponent(
    router as unknown as Router,
    authService as unknown as AuthService,
    chatSession as unknown as ChatSessionService,
    createdScenarios as unknown as CreatedScenariosService,
    drafts as unknown as ScenarioDraftService,
  );

  return { component, router, chatSession, createdScenarios, drafts, authService };
}

describe('HomePageComponent', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('uses SAMPLE call groups instead of the assigned-scenario table and retains the guarded launch action', () => {
    const template = readFileSync(new URL('./home-page.component.html', import.meta.url), 'utf8');
    expect(template).toContain('Assigned Calls');
    expect(template).toContain('Upcoming character calls grouped by scenario.');
    expect(template).toContain('class="assignedCallGroup"');
    expect(template).toContain('class="assignedCallGroupHeading"');
    expect(template).toContain('class="assignedCallRow"');
    expect(template).toContain('Call 1');
    expect(template).toContain('Launch Call');
    expect(template).toContain('(click)="onLaunchScenario(record)"');
    expect(template).toContain('[disabled]="launchingScenarioId !== null || deletingScenarioId !== null"');
    expect(template).toContain('*ngIf="isAdmin"');
    expect(template).toContain('Admin Delete');
    expect(template).toContain('Loading calls...');
    expect(template).toContain('No calls are currently assigned.');
    expect(template).not.toContain('<table');
    expect(template).not.toContain('Assigned by');
  });

  it('loads the last draft and resumes its exact creation route without launching a session', () => {
    const { component, drafts, router, chatSession } = createComponent();
    const draft = { mode: 'existing', step: 1, title: 'Saved source title', role: 'Witness' };
    drafts.read.mockReturnValue(draft);
    component.ngOnInit();
    expect(component.draft).toEqual(draft);
    expect(component.draftStepLabel).toBe('Step 3 of 6 \u00b7 Details');
    component.resumeDraft();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/scenario/existing/details');
    expect(chatSession.startSession).not.toHaveBeenCalled();
  });

  it('only exposes Admin Delete to the admin role and blocks non-admin invocations', async () => {
    const { component, authService, createdScenarios } = createComponent();
    expect(component.isAdmin).toBe(true);
    authService.authorization.role = 'developer';
    expect(component.isAdmin).toBe(false);
    await component.onAdminDelete(scenarioRecord());
    expect(createdScenarios.deleteCall).not.toHaveBeenCalled();
  });

  it('does nothing when permanent deletion confirmation is cancelled', async () => {
    const { component, createdScenarios } = createComponent();
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal('window', { confirm });
    await component.onAdminDelete(scenarioRecord());
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('cannot be undone'));
    expect(createdScenarios.deleteCall).not.toHaveBeenCalled();
  });

  it('deletes only the selected call after confirmation and clears linked local sessions', async () => {
    const { component, chatSession, createdScenarios } = createComponent();
    vi.stubGlobal('window', { confirm: vi.fn().mockReturnValue(true) });
    component.createdScenarios = [scenarioRecord(), scenarioRecord({ id: 'keep' })];
    await component.onAdminDelete(component.createdScenarios[0]);
    expect(createdScenarios.deleteCall).toHaveBeenCalledWith('scenario-42');
    expect(component.createdScenarios.map(record => record.id)).toEqual(['keep']);
    expect(chatSession.forgetDeletedCall).toHaveBeenCalledWith({
      scenarioId: 'scenario-42', sessionIds: ['attempt'], caseIds: ['case'],
    });
    expect(component.deletingScenarioId).toBeNull();
  });

  it('retains the call and reports explicit delete failures without clearing sessions', async () => {
    const { component, chatSession, createdScenarios } = createComponent();
    vi.stubGlobal('window', { confirm: vi.fn().mockReturnValue(true) });
    component.createdScenarios = [scenarioRecord()];
    createdScenarios.deleteCall.mockRejectedValue(new Error('Call busy. Please retry.'));
    await component.onAdminDelete(component.createdScenarios[0]);
    expect(component.createdScenarios).toHaveLength(1);
    expect(component.error).toBe('Call busy. Please retry.');
    expect(chatSession.forgetDeletedCall).not.toHaveBeenCalled();
    expect(component.deletingScenarioId).toBeNull();
  });

  it('blocks launch and repeated delete while a deletion request is pending', async () => {
    const { component, createdScenarios, chatSession } = createComponent();
    vi.stubGlobal('window', { confirm: vi.fn().mockReturnValue(true) });
    let resolve!: (value: { scenarioId: string; sessionIds: string[]; caseIds: string[] }) => void;
    createdScenarios.deleteCall.mockReturnValue(new Promise(done => { resolve = done; }));
    const deleting = component.onAdminDelete(scenarioRecord());
    expect(component.deletingScenarioId).toBe('scenario-42');
    await component.onAdminDelete(scenarioRecord());
    await component.onLaunchScenario(scenarioRecord());
    expect(chatSession.startSession).not.toHaveBeenCalled();
    expect(createdScenarios.deleteCall).toHaveBeenCalledOnce();
    resolve({ scenarioId: 'scenario-42', sessionIds: [], caseIds: [] });
    await deleting;
  });

  it('distinguishes a successful server delete from a local cleanup failure', async () => {
    const { component, chatSession } = createComponent();
    vi.stubGlobal('window', { confirm: vi.fn().mockReturnValue(true) });
    component.createdScenarios = [scenarioRecord()];
    chatSession.forgetDeletedCall.mockImplementation(() => { throw new Error('Storage unavailable'); });
    await component.onAdminDelete(component.createdScenarios[0]);
    expect(component.createdScenarios).toEqual([]);
    expect(component.error).toContain('The call was deleted, but local session cleanup failed');
  });

  it('deletes only the local draft and hides the card without navigating', () => {
    const { component, drafts, router } = createComponent();
    drafts.read.mockReturnValue({ title: 'Draft' });
    component.ngOnInit();
    component.deleteDraft();
    expect(drafts.clear).toHaveBeenCalledOnce();
    expect(component.draft).toBeNull();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('surfaces read/delete errors and does not start over when storage cannot be cleared', () => {
    const { component, drafts, router } = createComponent();
    drafts.read.mockImplementation(() => { throw new Error('Draft invalid'); });
    component.ngOnInit();
    expect(component.draftError).toBe('Draft invalid');
    drafts.clear.mockImplementation(() => { throw new Error('Storage blocked'); });
    component.onCreateNewScenario();
    expect(component.draftError).toBe('Storage blocked');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });
  it('loads assigned scenarios without initializing the retired builder', () => {
    const { component, createdScenarios } = createComponent();
    component.ngOnInit();
    expect(createdScenarios.list).toHaveBeenCalledOnce();
  });
  it('loads assigned scenarios and exposes the created-scenario count', async () => {
    const record = scenarioRecord();
    const { component, createdScenarios } = createComponent({ list: () => Promise.resolve([record]) });

    await component.loadCreatedScenarios();

    expect(createdScenarios.list).toHaveBeenCalledOnce();
    expect(component.createdScenarios).toEqual([record]);
    expect(component.stats[0]).toEqual({ value: '1', label: 'Scenarios Created' });
    expect(component.userDisplayName).toBe('Ada Lovelace');
    expect(component.userRoleDisplay).toBe('Administrator');
    expect(component.appVersion).toBe(appVersionConfig.version);
  });

  it('shows a usable error and stops loading when scenario retrieval fails', async () => {
    const { component } = createComponent({ list: () => Promise.reject(new Error('Scenario service unavailable')) });

    await component.loadCreatedScenarios();

    expect(component.loading).toBe(false);
    expect(component.error).toBe('Scenario service unavailable');
  });

  it('opens the Create New mockup without launching a backend session', () => {
    const { component, router, drafts } = createComponent();

    component.onCreateNewScenario();

    expect(router.navigateByUrl).toHaveBeenCalledWith('/scenario/new/kpa-focus');
    expect(drafts.clear).toHaveBeenCalledOnce();

  });

  it('opens Create from Existing at Source', () => {
    const { component, router } = createComponent();
    component.onCreateFromExisting();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/scenario/existing/source');
  });

  it('resolves and starts the selected assigned scenario before opening its chat route', async () => {
    const { component, router, chatSession, createdScenarios } = createComponent();
    const record = scenarioRecord();
    await component.onLaunchScenario(record);
    const resolvedScenario = await createdScenarios.resolveLaunchScenario.mock.results[0].value;
    expect(createdScenarios.resolveLaunchScenario).toHaveBeenCalledWith(record);
    expect(chatSession.startSession).toHaveBeenCalledWith(resolvedScenario);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/chat/session-scenario-42');
    expect(component.launchingScenarioId).toBeNull();
  });

  it('shows launch failures and does not navigate without a started session', async () => {
    const { component, router, chatSession } = createComponent();
    chatSession.startSession.mockResolvedValue(false);
    chatSession.error = 'Session preparation failed';

    await component.onLaunchScenario(scenarioRecord());

    expect(component.error).toBe('Session preparation failed');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('keeps call launch errors explicit when chat navigation fails', async () => {
    const { component, router } = createComponent();
    router.navigateByUrl.mockResolvedValueOnce(false);
    await component.onLaunchScenario(scenarioRecord());
    expect(component.error).toContain('Select Launch Call');
    expect(component.launchingScenarioId).toBeNull();
  });

  it('ignores a second assigned-case click while navigation is pending', async () => {
    const { component, router } = createComponent();
    let finish!: (value: boolean) => void;
    router.navigateByUrl.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const first = component.onLaunchScenario(scenarioRecord());
    await component.onLaunchScenario(scenarioRecord({ id: 'second' }));
    finish(true);
    await first;
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/chat/session-scenario-42');
  });

  it('derives readable summaries with safe fallbacks for incomplete records', () => {
    const { component } = createComponent();

    expect(component.sourceSummary(scenarioRecord())).toBe('Joint planning meeting');
    expect(component.sourceSummary(scenarioRecord({ preview: { scenarioTitle: 'Fallback title' } as CreatedScenarioRecord['preview'] }))).toBe('Fallback title');
    expect(component.personaSummary(scenarioRecord({ preview: { personaDetails: 'Role: Planner\nStyle: Direct' } as CreatedScenarioRecord['preview'] }))).toBe('Planner - Direct');
  });
});
