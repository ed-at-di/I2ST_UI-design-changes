import '@angular/compiler';

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({ api: vi.fn() }));

import { api } from '../api';
import { ChatSessionService } from './chat-session.service';
import { BuilderLaunchInput } from '../scenario/builder-launch';

const apiMock = vi.mocked(api);
let storage: Storage;

function storageMock(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: vi.fn(() => values.clear()),
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    key: vi.fn((index: number) => [...values.keys()][index] ?? null),
    removeItem: vi.fn((key: string) => values.delete(key)),
    setItem: vi.fn((key: string, value: string) => values.set(key, value)),
  };
}

describe('ChatSessionService', () => {
  beforeEach(() => {
    apiMock.mockReset();
    storage = storageMock();
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: storage,
    });
  });

  function activeSession(): ChatSessionService {
    const service = new ChatSessionService();
    service.session = { session_id: 'session-1', scenario_id: 'scenario-1', caseId: 'case-1' };
    service.scenario = { title: 'Saved Navy scenario' };
    service.messages = [{ role: 'avatar', text: 'I was there during the handoff.' }];
    return service;
  }

  const launchInput: BuilderLaunchInput = {
    launchKey: '0123456789abcdef0123456789abcdef',
    evaluation: {
      mode: 'new', curriculumScenarioId: '', domainProfileId: 'general-workplace',
      performanceObjective: 'Clarify facts.', ratingSystemId: 10, kpaId: 1, kpaTitle: 'Communication',
      behaviors: [{ id: '101', title: 'Listen', description: '' }], roles: ['Witness', 'Subject'],
      scenarioFactors: ['Age'], scenarioComplexities: [], otherDetails: '', decisionPoints: [],
    },
    scenario: { id: 'evaluation-1', title: 'Public draft', summary: 'A pending change.', publicFacts: ['A change was requested.'] },
    personas: Array.from({ length: 2 }, () => ({
      traits: { style: 'Cautious', emotion: 'Guarded', trust: 'Mixed', communication: 'Direct', concern: 'Fair process' },
      behaviorNotes: 'Speak carefully.', personaNotes: '', voicePresentation: 'Female',
    })),
  };
  const stages = ['witness', 'subject'].map((roleKey, index) => ({
    id: `stage-${index + 1}`, roleKey, roleLabel: roleKey, persona: { style: 'Cautious' },
  }));
  const launchScenario = { v5Stages: stages, rolePersonas: { witness: stages[0].persona, subject: stages[1].persona } };
  const prepared = {
    avatarConfiguration: {
      version: 1, scenarioId: 'new-scenario', roleKey: 'witness', displayName: 'Alex', personaKey: 'careful',
      identity: { serviceBranch: 'Army', rankTitle: 'Sergeant', payGrade: 'E-5' },
      attributes: { gender: 'FEMALE', branchRank: 'ARMY_SERGEANT', skinTone: 'DARK', eyeColor: 'BROWN', skinAge: 'OLD' },
      unresolvedAttributes: [], notices: [],
    },
    speechAssignment: { assignmentId: 7, gender: 'Female', voiceName: 'en-US-AshleyNeural' },
    savedScenarioId: 'saved-parent',
    session_id: 'new-session', case_id: 'new-case', case_readiness: { ready: true },
    avatar: 'I can explain what I saw.', latency_ms: 100,
    avatarMessageId: 321,
    scenario_packet: {
      scenario_id: 'new-scenario', title: 'Prepared scenario',
      caseBibleValidation: { validation_status: 'accepted' }, caseBible: { privateMemory: 'Must not be browser-persisted' },
    },
  };

  it('launches a fresh builder chat through preparation, preserves stage order and excludes private persisted data', async () => {
    const service = activeSession();
    apiMock.mockResolvedValueOnce({
      preparation_id: 'prep-new', status: 'ready', launchScenario, result: prepared,
    });
    await expect(service.startBuilderSession(launchInput)).resolves.toBe(true);
    expect(apiMock).toHaveBeenCalledWith('/scenarios/launch', { method: 'POST', body: JSON.stringify(launchInput) });
    expect(service.session).toMatchObject({
      session_id: 'new-session', scenario_id: 'new-scenario', caseId: 'new-case',
      roleKey: 'witness', stageId: 'stage-1', stageCount: 2,
      speechAssignment: prepared.speechAssignment, savedScenarioId: 'saved-parent',
      avatarConfiguration: prepared.avatarConfiguration,
    });
    expect(service.hasNextStage).toBe(true);
    expect(service.nextStageLabel).toBe('subject');
    expect(service.messages[0].text).toBe(prepared.avatar);
    expect(service.messages[0].id).toBe(321);
    expect(storage.getItem('imitate.chatSession')).not.toContain('privateMemory');
    expect(service.scenario?.['caseBible']).toBeUndefined();
    expect(service.busy).toBe(false);
  });

  it('polls the existing protected preparation endpoint until accepted', async () => {
    const service = new ChatSessionService();
    apiMock.mockResolvedValueOnce({ preparation_id: 'prep-new', status: 'queued', launchScenario })
      .mockResolvedValueOnce({ preparation_id: 'prep-new', status: 'ready', result: prepared });
    await expect(service.startBuilderSession(launchInput)).resolves.toBe(true);
    expect(apiMock).toHaveBeenNthCalledWith(2, '/session-preparations/prep-new');
    expect(service.session?.session_id).toBe('new-session');
  });

  it('reports an invalid avatar contract instead of installing an incompatible appearance', async () => {
    const service = new ChatSessionService();
    apiMock.mockResolvedValueOnce({
      preparation_id: 'prep-new', status: 'ready', launchScenario,
      result: { ...prepared, avatarConfiguration: { ...prepared.avatarConfiguration, version: 99 } },
    });
    await expect(service.startBuilderSession(launchInput)).resolves.toBe(false);
    expect(service.error).toContain('avatar configuration is invalid');
    expect(service.session).toBeNull();
  });

  it.each([
    { preparation_id: 'prep', status: 'error', launchScenario, error: 'Case preparation rejected' },
    { preparation_id: 'prep', status: 'ready', launchScenario, result: { ...prepared, case_readiness: { ready: false } } },
    { preparation_id: 'prep', status: 'ready', launchScenario, result: {
      ...prepared, scenario_packet: { ...prepared.scenario_packet, caseBibleValidation: { validation_status: 'rejected' } },
    } },
    { preparation_id: 'prep', status: 'ready', launchScenario: { v5Stages: [] }, result: prepared },
    { preparation_id: '', status: 'queued', launchScenario },
  ])('retains the old active conversation when launch is not ready: %j', async response => {
    const service = activeSession();
    const messages = [...service.messages];
    apiMock.mockResolvedValueOnce(response);
    await expect(service.startBuilderSession(launchInput)).resolves.toBe(false);
    expect(service.session?.session_id).toBe('session-1');
    expect(service.messages).toEqual(messages);
    expect(service.error).not.toBe('');
    expect(service.busy).toBe(false);
  });

  it('does not issue duplicate builder launches while another chat operation is busy', async () => {
    const service = activeSession();
    service.busy = true;
    await expect(service.startBuilderSession(launchInput)).resolves.toBe(false);
    expect(apiMock).not.toHaveBeenCalled();
    expect(service.error).toContain('in progress');
  });

  it('starts the next declared stage using only the prepared case identity and posture', async () => {
    const service = new ChatSessionService();
    apiMock.mockResolvedValueOnce({ preparation_id: 'first', status: 'ready', launchScenario, result: prepared });
    await service.startBuilderSession(launchInput);
    apiMock.mockResolvedValueOnce({
      preparation_id: 'second', status: 'ready',
      result: { ...prepared, session_id: 'subject-session' },
    }).mockResolvedValueOnce({});
    await expect(service.advanceToNextStage()).resolves.toBe(true);
    const secondBody = JSON.parse(apiMock.mock.calls[1][1]?.body as string);
    expect(secondBody).toMatchObject({ caseId: 'new-case', caseLifecycleRole: 'subject', caseLifecycleStageId: 'stage-2' });
    expect(secondBody.scenario).toBeUndefined();
    expect(service.session?.stageIndex).toBe(1);
  });

  it('requests a server review before ending the session and returns its saved ID', async () => {
    const service = activeSession();
    apiMock.mockResolvedValueOnce({ report_id: 'review-1' }).mockResolvedValueOnce({});

    await expect(service.endSessionWithReview()).resolves.toBe('review-1');

    expect(apiMock).toHaveBeenNthCalledWith(1, '/reviews/generate', {
      method: 'POST',
      body: JSON.stringify({ caseId: 'case-1', sessionId: 'session-1' }),
    });
    expect(apiMock).toHaveBeenNthCalledWith(2, '/sessions/session-1', { method: 'DELETE' });
    expect(service.session).toBeNull();
    expect(service.messages).toEqual([]);
    expect(service.busy).toBe(false);
  });

  it('retains the conversation for retry when generation fails', async () => {
    const service = activeSession();
    apiMock.mockRejectedValueOnce(new Error('Retrieval unavailable'));

    await expect(service.endSessionWithReview()).resolves.toBe('');

    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(service.session?.session_id).toBe('session-1');
    expect(service.messages).toHaveLength(1);
    expect(service.error).toBe('Retrieval unavailable');
    expect(service.busy).toBe(false);

    apiMock.mockResolvedValueOnce({ report_id: 'review-retry' }).mockResolvedValueOnce({});
    await expect(service.endSessionWithReview()).resolves.toBe('review-retry');
  });

  it('does not discard a session when the response has no saved report ID', async () => {
    const service = activeSession();
    apiMock.mockResolvedValueOnce({});

    await expect(service.endSessionWithReview()).resolves.toBe('');

    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(service.session?.session_id).toBe('session-1');
    expect(service.error).toBe('v5 did not return a review report ID.');
  });

  it('does not request a duplicate review while another operation is busy', async () => {
    const service = activeSession();
    service.busy = true;

    await expect(service.endSessionWithReview()).resolves.toBe('');

    expect(apiMock).not.toHaveBeenCalled();
    expect(service.session?.session_id).toBe('session-1');
  });

  it('ends cleanly when policy review is unsupported for the scenario corpus', async () => {
    const service = new ChatSessionService();
    service.scenario = { title: 'General workplace scenario' };
    service.session = {
      session_id: 'session-1',
      scenario_id: 'scenario-1',
      caseId: 'case-1',
    };
    service.messages = [{ role: 'avatar', text: 'I can talk about what happened.' }];
    const unsupported = Object.assign(new Error('Policy review is not available'), {
      status: 409,
      code: 'unsupported_policy_review',
    });
    apiMock
      .mockRejectedValueOnce(unsupported)
      .mockResolvedValueOnce({ status: 'ended' });

    await expect(service.endSessionWithReview()).resolves.toBe('');

    expect(apiMock).toHaveBeenNthCalledWith(1, '/reviews/generate', {
      method: 'POST',
      body: JSON.stringify({ caseId: 'case-1', sessionId: 'session-1' }),
    });
    expect(apiMock).toHaveBeenNthCalledWith(2, '/sessions/session-1', { method: 'DELETE' });
    expect(service.session).toBeNull();
    expect(service.scenario).toBeNull();
    expect(service.error).toBe('');
    expect(service.status).toBe('Session ended. Policy review is not available because this scenario has no mapped service policy corpus.');
  });

  it('hydrates stored conversation messages from the protected session endpoint after refresh', async () => {
    storage.setItem('imitate.chatSession', JSON.stringify({
      scenario: { title: 'Saved Navy scenario' },
      session: { session_id: 'session-1', scenario_id: 'scenario-1' },
      messages: [{ role: 'avatar', text: 'Outdated browser copy' }],
      health: { ok: true, sessions: 1 },
      status: 'Chat ready',
    }));
    apiMock.mockResolvedValueOnce({
      session_id: 'session-1',
      speechAssignment: { assignmentId: 8, gender: 'Male', voiceName: 'en-US-BrandonNeural' },
      avatarConfiguration: prepared.avatarConfiguration,
      messages: [
        { message_type: 1, message: 'How can I help?', created_at: '2026-10-09T12:00:00Z' },
        { message_type: 0, message: 'Please describe the event.', created_at: '2026-10-09T12:01:00Z' },
        { message_type: 1, message: 'It happened during the handoff.', replyNotice: 'detail_filtered', created_at: '2026-10-09T12:02:00Z' },
      ],
    });

    const service = new ChatSessionService();

    await vi.waitFor(() => expect(service.messages).toHaveLength(3));
    expect(service.session?.speechAssignment).toEqual({ assignmentId: 8, gender: 'Male', voiceName: 'en-US-BrandonNeural' });
    expect(service.session?.avatarConfiguration).toEqual(prepared.avatarConfiguration);
    expect(apiMock).toHaveBeenCalledWith('/sessions/session-1');
    expect(JSON.parse(storage.getItem('imitate.chatSessionsByScenario') || '{}')).toMatchObject({
      'scenario-1': { session: { session_id: 'session-1' } },
    });
    expect(service.messages).toEqual([
      { role: 'avatar', text: 'How can I help?', createdAt: '2026-10-09T12:00:00Z' },
      { role: 'trainee', text: 'Please describe the event.', createdAt: '2026-10-09T12:01:00Z' },
      { role: 'avatar', text: 'It happened during the handoff.', createdAt: '2026-10-09T12:02:00Z', replyNotice: 'detail_filtered' },
    ]);
  });

  it('restores the active transcript when the same saved scenario is relaunched', async () => {
    const service = activeSession();
    const emotion = {
      emotionState: { trust: .50, fear: .48 },
      dominantEmotion: 'trust',
      avatarExpression: { emotion: 'fear', intensity: .48, reason: 'held', intensityHeld: false },
    };
    apiMock.mockResolvedValueOnce({
      session_id: 'session-1',
      ...emotion,
      messages: [
        { message_type: 1, message: 'Let us continue where we left off.', created_at: '2026-10-09T12:03:00Z',
          ...emotion },
      ],
    });

    await expect(service.startSession({ scenario_id: 'scenario-1' })).resolves.toBe(true);

    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(apiMock).toHaveBeenCalledWith('/sessions/session-1');
    expect(service.session?.session_id).toBe('session-1');
    expect(service.session).toMatchObject(emotion);
    expect(service.messages).toEqual([
      { role: 'avatar', text: 'Let us continue where we left off.', createdAt: '2026-10-09T12:03:00Z',
        ...emotion },
    ]);
  });

  it('restores a previously launched scenario after another chat replaces the active session', async () => {
    storage.setItem('imitate.chatSessionsByScenario', JSON.stringify({
      'scenario-1': {
        scenario: { title: 'Saved Navy scenario' },
        session: { session_id: 'session-1', scenario_id: 'scenario-1' },
        messages: [{ role: 'avatar', text: 'Previous browser copy' }],
        health: { ok: true, sessions: 1 },
        status: 'Chat ready',
      },
    }));
    const service = new ChatSessionService();
    service.session = { session_id: 'session-2', scenario_id: 'scenario-2' };
    service.scenario = { title: 'Other scenario' };
    apiMock.mockResolvedValueOnce({
      session_id: 'session-1',
      messages: [{ id: 432, message_type: 1, message: 'Persisted first chat', created_at: '2026-10-09T12:04:00Z' }],
    });

    await expect(service.startSession({ scenario_id: 'scenario-1' })).resolves.toBe(true);

    expect(apiMock).toHaveBeenCalledWith('/sessions/session-1');
    expect(service.session?.session_id).toBe('session-1');
    expect(service.messages[0]?.text).toBe('Persisted first chat');
    expect(service.messages[0]?.id).toBe(432);
  });

  it('forgets every deleted call attempt without clearing unrelated cached sessions', () => {
    const service = activeSession();
    service.session = { ...service.session!, savedScenarioId: 'saved-parent' };
    storage.setItem('imitate.chatSessionsByScenario', JSON.stringify({
      first: { session: { session_id: 'session-1', scenario_id: 'first', savedScenarioId: 'saved-parent' } },
      second: { session: { session_id: 'retry', scenario_id: 'second', caseId: 'deleted-case' } },
      keep: { session: { session_id: 'other', scenario_id: 'keep', savedScenarioId: 'other-parent' } },
    }));
    service.forgetDeletedCall({ scenarioId: 'saved-parent', sessionIds: ['session-1', 'retry'], caseIds: ['deleted-case'] });
    expect(service.session).toBeNull();
    expect(service.messages).toEqual([]);
    expect(Object.keys(JSON.parse(storage.getItem('imitate.chatSessionsByScenario')!))).toEqual(['keep']);
  });

  it('preserves an unrelated active call when another saved call is deleted', () => {
    const service = activeSession();
    const session = service.session;
    service.forgetDeletedCall({ scenarioId: 'other-parent', sessionIds: ['other-attempt'], caseIds: ['other-case'] });
    expect(service.session).toBe(session);
    expect(service.messages).not.toEqual([]);
  });
});
