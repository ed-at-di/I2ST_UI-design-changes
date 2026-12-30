import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaseEmotionDrafts, EmotionContext, EMOTIONS, EMOTION_REQUEST_TIMEOUT_MS, INITIAL_EMOTION_RETRY_DELAY_MS, emptyEmotionScores, emotionSummary, validEmotionState } from './case-emotion';

const state = (anger = .6) => ({ scores: { ...emptyEmotionScores(), anger }, reason: 'Case-supported uncertainty.', evidenceIds: ['incident'], evidenceLevel: 'inferred' as const });
const context = (key = 'case1', style = 'Reserved'): EmotionContext => ({ key, receipt: { signature: key }, personas: { witness: { style }, subject: { style: 'Direct' } } });
const response = (role = 'witness') => ({ version: 'case-emotion-v2', role, status: 'ready', baseline: state(.4), adjusted: state(), baselineReceipt: { signature: 'signed', data: { expires: Date.now() / 1000 + 3600 } } });
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('emotion draft session snapshots', () => {
  const resumeContext = (style = 'Reserved', notes = '', behavior_notes = ''): EmotionContext => ({
    key: 'case-receipt', receipt: { signature: 'case-receipt', data: { user: 'author', expires: Math.floor(Date.now() / 1000) + 7200 } },
    personas: { witness: { style, notes, behavior_notes } },
  });
  const resumeResponse = (body: any) => ({ ...response(body.role),
    adjusted: { ...state(), ...(body.authoredScores ? { scores: body.authoredScores, reason: 'Accepted manual description.' } : {}) },
    baselineReceipt: { signature: 'signed-baseline', data: { version: 'case-emotion-v2', user: 'author',
      role: body.role, fingerprint: 'a'.repeat(64), expires: Math.floor(Date.now() / 1000) + 3600, baseline: state(.4) } },
  });
  const mockRequest = () => vi.fn(async (_path: string, options: any) => resumeResponse(JSON.parse(options.body)));
  const serialized = (drafts: CaseEmotionDrafts) => JSON.parse(JSON.stringify(drafts.snapshot()));

  it.each(['initial', 'persona', 'manual'])('roundtrips a settled %s state without new requests', async kind => {
    const request = mockRequest();
    const drafts = new CaseEmotionDrafts(request);
    let context = resumeContext();
    drafts.sync(context); await drafts.estimate('witness');
    if (kind !== 'initial') {
      context = resumeContext('Warm'); drafts.sync(context); await drafts.estimate('witness');
    }
    if (kind === 'manual') { drafts.edit('witness', 'fear', .95); await drafts.refresh('witness'); }
    const accepted = structuredClone(drafts.currentState('witness', context));
    const snapshot = serialized(drafts);
    const nextRequest = mockRequest(); const restored = new CaseEmotionDrafts(nextRequest);
    expect(restored.restore(snapshot, context)).toBe(true);
    expect(restored.currentState('witness', context)).toEqual(accepted);
    expect(restored.entry('witness').baseline).toEqual(state(.4));
    expect(restored.entry('witness').baselineReceipt).toEqual(snapshot.entries.witness.baselineReceipt);
    expect(restored.revealStartedAt).toBe(drafts.revealStartedAt);
    restored.sync(context); restored.sync(context);
    restored.setVisible('witness', false); restored.setVisible('witness', true);
    await vi.advanceTimersByTimeAsync(10000);
    expect(nextRequest).not.toHaveBeenCalled();
    snapshot.entries.witness.adjusted.scores.anger = .99;
    expect(restored.entry('witness').adjusted?.scores.anger).toBe(.6);
  });

  it.each([false, true])('preserves applied/pending notes before child sync (manual state: %s)', async manual => {
    const drafts = new CaseEmotionDrafts(mockRequest());
    drafts.sync(resumeContext()); await drafts.estimate('witness');
    const applied = resumeContext('Reserved', 'Applied personal note', 'Applied behavior note');
    drafts.sync(applied); await drafts.applyNotes('witness');
    if (manual) { drafts.edit('witness', 'fear', .9); await drafts.refresh('witness'); }
    const accepted = structuredClone(drafts.currentState('witness', applied));
    const pending = resumeContext('Reserved', 'Not yet applied', 'Also pending');
    const request = mockRequest(); const restored = new CaseEmotionDrafts(request);
    expect(restored.restore(drafts.snapshot(pending), pending)).toBe(true);
    expect(restored.entry('witness').appliedNotes).toEqual({ notes: 'Applied personal note', behavior_notes: 'Applied behavior note' });
    expect(restored.entry('witness').notesPending).toBe(true);
    expect(restored.currentState('witness', pending)).toEqual(accepted);
    restored.sync(pending); await vi.advanceTimersByTimeAsync(10000);
    expect(request).not.toHaveBeenCalled();
    await restored.applyNotes('witness');
    expect(JSON.parse(request.mock.calls[0][1].body).persona).toEqual(pending.personas.witness);
    expect(restored.entry('witness').notesPending).toBe(false);
  });

  it('normalizes note property ordering without creating a pending note or repeating a request', async () => {
    const context = resumeContext(); const drafts = new CaseEmotionDrafts(mockRequest());
    drafts.sync(context); await drafts.estimate('witness');
    const snapshot = serialized(drafts); snapshot.entries.witness.appliedNotes = { behavior_notes: '', notes: '' };
    const request = mockRequest(); const restored = new CaseEmotionDrafts(request);
    expect(restored.restore(snapshot, context)).toBe(true); expect(restored.entry('witness').notesPending).toBe(false);
    restored.sync(context); await vi.advanceTimersByTimeAsync(1000);
    expect(restored.entry('witness').notesPending).toBe(false); expect(request).not.toHaveBeenCalled();
  });

  it('restores a partially settled group and retries only its unfinished person', async () => {
    const context = resumeContext(); context.personas.subject = { style: 'Direct' };
    const drafts = new CaseEmotionDrafts(mockRequest()); drafts.sync(context); await drafts.estimate('witness');
    const snapshot = serialized(drafts); drafts.clear();
    const request = mockRequest(); const restored = new CaseEmotionDrafts(request);
    expect(restored.restore(snapshot, context)).toBe(true);
    expect(restored.initialReady).toBe(false); expect(restored.initialReadyCount).toBe(1);
    expect(restored.currentState('witness', context)).toEqual(state());
    expect(restored.currentState('subject', context)).toBeNull();
    restored.sync(context); await vi.advanceTimersByTimeAsync(10000); expect(request).not.toHaveBeenCalled();
    await restored.estimate('subject');
    expect(request).toHaveBeenCalledTimes(1); expect(JSON.parse(request.mock.calls[0][1].body).role).toBe('subject');
    expect(restored.initialReady).toBe(true); expect(restored.currentState('witness', context)).toEqual(state());
  });

  it.each(['refresh', 'notes', 'persona'])('does not mark an interrupted %s as ready merely because older accepted values exist', async kind => {
    let context = resumeContext(); const request = mockRequest(); const drafts = new CaseEmotionDrafts(request);
    drafts.sync(context); await drafts.estimate('witness');
    if (kind === 'notes') { context = resumeContext('Reserved', 'Pending'); drafts.sync(context); }
    if (kind === 'persona') { context = resumeContext('Warm'); drafts.sync(context); }
    request.mockImplementationOnce(() => new Promise(() => {}));
    if (kind === 'notes') void drafts.applyNotes('witness'); else void drafts.refresh('witness');
    const snapshot = serialized(drafts); drafts.clear();
    const nextRequest = mockRequest(); const restored = new CaseEmotionDrafts(nextRequest);
    expect(restored.restore(snapshot, context)).toBe(true);
    expect(restored.entry('witness').adjusted).toEqual(state()); expect(restored.currentState('witness', context)).toBeNull();
    restored.sync(context); await vi.advanceTimersByTimeAsync(10000); expect(nextRequest).not.toHaveBeenCalled();
    if (kind === 'notes') await restored.applyNotes('witness'); else await restored.refresh('witness');
    expect(restored.currentState('witness', context)).toEqual(state()); expect(nextRequest).toHaveBeenCalledTimes(1);
    expect(restored.entry('witness').baseline).toEqual(state(.4));
  });

  it.each(['case', 'receipt-data', 'roles', 'persona', 'notes'])('rejects a snapshot for a different %s context', async mismatch => {
    const context = resumeContext(); const drafts = new CaseEmotionDrafts(mockRequest());
    drafts.sync(context); await drafts.estimate('witness');
    const other = structuredClone(context);
    if (mismatch === 'case') { other.key = 'another'; other.receipt.signature = 'another'; }
    if (mismatch === 'receipt-data') other.receipt.data.user = 'someone-else';
    if (mismatch === 'roles') other.personas.subject = { style: 'Direct' };
    if (mismatch === 'persona') other.personas.witness.style = 'Direct';
    if (mismatch === 'notes') other.personas.witness.notes = 'Unmatched saved notes';
    const request = mockRequest(); const restored = new CaseEmotionDrafts(request);
    expect(restored.restore(serialized(drafts), other)).toBe(false);
    expect(restored.snapshot()).toBeNull(); expect(restored.currentState('witness', other)).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it.each(['version', 'shape', 'roles', 'baseline', 'adjusted', 'signature', 'receipt-role', 'receipt-user',
    'receipt-version', 'fingerprint', 'expiry', 'missing-receipt', 'signed-baseline', 'persona', 'manual-scores',
    'orphan-description', 'notes', 'flags', 'reveal', 'attempts'])('rejects malformed saved %s atomically', async damage => {
    const context = resumeContext(); const drafts = new CaseEmotionDrafts(mockRequest());
    drafts.sync(context); await drafts.estimate('witness');
    const saved = serialized(drafts); const entry = saved.entries.witness;
    if (damage === 'version') saved.version++;
    if (damage === 'shape') saved.entries = [];
    if (damage === 'roles') saved.entries.subject = entry;
    if (damage === 'baseline') entry.baseline.scores.anger = 2;
    if (damage === 'adjusted') delete entry.adjusted.scores.fear;
    if (damage === 'signature') entry.baselineReceipt.signature = '';
    if (damage === 'receipt-role') entry.baselineReceipt.data.role = 'subject';
    if (damage === 'receipt-user') entry.baselineReceipt.data.user = 'other';
    if (damage === 'receipt-version') entry.baselineReceipt.data.version = 'old';
    if (damage === 'fingerprint') entry.baselineReceipt.data.fingerprint = 'unknown';
    if (damage === 'expiry') entry.baselineReceipt.data.expires = 'later';
    if (damage === 'missing-receipt') delete entry.baselineReceipt;
    if (damage === 'signed-baseline') entry.baselineReceipt.data.baseline.scores.anger = .8;
    if (damage === 'persona') entry.estimatedPersona.style = 'Other';
    if (damage === 'manual-scores') { entry.override = state(.9).scores; entry.manualDescription = state(); }
    if (damage === 'orphan-description') entry.manualDescription = state();
    if (damage === 'notes') entry.appliedNotes.notes = null;
    if (damage === 'flags') entry.interrupted = 'false';
    if (damage === 'reveal') saved.revealStartedAt = 'yesterday';
    if (damage === 'attempts') entry.initialAttempts = -1;
    const restored = new CaseEmotionDrafts(mockRequest());
    expect(restored.restore(saved, context)).toBe(false);
    expect(restored.initialReady).toBe(false); expect(restored.snapshot()).toBeNull();
  });

  it.each(['baseline', 'case'])('rejects an expired %s receipt and never exposes a ready state', async kind => {
    const context = resumeContext(); const drafts = new CaseEmotionDrafts(mockRequest());
    drafts.sync(context); await drafts.estimate('witness');
    const snapshot = serialized(drafts);
    vi.setSystemTime(Date.now() + (kind === 'baseline' ? 3600 : 7200) * 1000);
    const restored = new CaseEmotionDrafts(mockRequest());
    expect(restored.restore(snapshot, context)).toBe(false);
    expect(restored.currentState('witness', context)).toBeNull();
    expect(drafts.currentState('witness', context)).toBeNull();
  });

  it.each(['queued', 'request', 'hidden', 'failed'])('retains %s manual scores but requires a fresh matching description', async pending => {
    const context = resumeContext(); const request = mockRequest(); const drafts = new CaseEmotionDrafts(request);
    drafts.sync(context); await drafts.estimate('witness'); drafts.edit('witness', 'sadness', .95);
    if (pending === 'request') { request.mockImplementationOnce(() => new Promise(() => {})); void drafts.refresh('witness'); }
    if (pending === 'hidden') drafts.setVisible('witness', false);
    if (pending === 'failed') { request.mockRejectedValueOnce(new Error('Unavailable')); await drafts.refresh('witness'); }
    const snapshot = serialized(drafts);
    for (const key of ['pending', 'timer', 'manualTimer', 'controller', 'sequence']) expect(snapshot.entries.witness).not.toHaveProperty(key);
    drafts.clear();
    const nextRequest = mockRequest(); const restored = new CaseEmotionDrafts(nextRequest);
    expect(restored.restore(snapshot, context)).toBe(true);
    expect(restored.scores('witness')?.sadness).toBe(.95);
    expect(restored.currentState('witness', context)).toBeNull();
    expect(restored.entry('witness')).toMatchObject({ busy: false, applyingNotes: false, describingManual: false });
    restored.sync(context); await vi.advanceTimersByTimeAsync(10000); expect(nextRequest).not.toHaveBeenCalled();
    await restored.refresh('witness');
    expect(JSON.parse(nextRequest.mock.calls[0][1].body).authoredScores.sadness).toBe(.95);
    expect(restored.currentState('witness', context)?.scores.sadness).toBe(.95);
    expect(restored.entry('witness').baseline).toEqual(state(.4));
  });

  it.each(['queued-initial', 'initial', 'persona', 'notes', 'refresh'])('recovers interrupted %s work without losing manual scores or claiming completion', async kind => {
    let context = resumeContext(); const request = mockRequest(); const drafts = new CaseEmotionDrafts(request);
    drafts.sync(context);
    if (!['queued-initial', 'initial'].includes(kind)) await drafts.estimate('witness');
    if (kind === 'persona') { context = resumeContext('Warm'); drafts.sync(context); }
    if (kind === 'notes') { context = resumeContext('Reserved', 'Pending application'); drafts.sync(context); }
    request.mockImplementationOnce(() => new Promise(() => {}));
    if (kind !== 'queued-initial') {
      if (kind === 'notes') void drafts.applyNotes('witness'); else void drafts.estimate('witness', { replaceManual: true });
    }
    drafts.edit('witness', 'fear', .9);
    const snapshot = serialized(drafts); drafts.clear();
    const nextRequest = mockRequest(); const restored = new CaseEmotionDrafts(nextRequest);
    expect(restored.restore(snapshot, context)).toBe(true);
    expect(restored.currentState('witness', context)).toBeNull();
    expect(restored.scores('witness')?.fear).toBe(.9);
    restored.sync(context); await vi.advanceTimersByTimeAsync(10000); expect(nextRequest).not.toHaveBeenCalled();
    if (kind === 'initial' || kind === 'queued-initial') await restored.estimate('witness');
    else await restored.refresh('witness');
    await vi.advanceTimersByTimeAsync(1000);
    expect(restored.currentState('witness', context)?.scores.fear).toBe(.9);
    expect(restored.entry('witness').estimatedPersona?.style).toBe(context.personas.witness.style);
    if (kind === 'notes') {
      expect(restored.entry('witness').notesPending).toBe(true);
      expect(restored.entry('witness').appliedNotes.notes).toBe('');
    }
  });

  it('persists mutation callbacks for requests, failures, edits, reset, visibility and clear', async () => {
    const request = mockRequest(); let saved: any;
    const changed = vi.fn(() => { saved = drafts.snapshot(); }); const drafts = new CaseEmotionDrafts(request, changed);
    drafts.sync(resumeContext()); expect(saved.entries.witness.interrupted).toBe(true);
    await drafts.estimate('witness'); expect(saved.entries.witness.adjusted).toEqual(state());
    drafts.edit('witness', 'fear', .7); expect(saved.entries.witness.override.fear).toBe(.7);
    drafts.reset('witness'); expect(saved.entries.witness.override).toBeUndefined();
    drafts.setVisible('witness', false); expect(saved.entries.witness.visible).toBe(false);
    request.mockRejectedValueOnce(new Error('Unavailable')); await drafts.refresh('witness');
    expect(saved.entries.witness.error).toBe('Unavailable'); expect(saved.entries.witness.interrupted).toBe(false);
    drafts.clear(); expect(saved).toBeNull(); expect(changed).toHaveBeenCalled();
  });
});

describe('per-person emotion drafts', () => {
  it('selects only settled states for the current case and effective persona', async () => {
    const drafts = new CaseEmotionDrafts(async () => response());
    const original = context();
    expect(drafts.currentState('witness', original)).toBeNull();
    drafts.sync(original); await drafts.estimate('witness');
    expect(drafts.currentState('witness', original)).toEqual(state());
    expect(drafts.currentState('witness', context('new-case'))).toBeNull();
    expect(drafts.currentState('witness', context('case1', 'Cautious Professional'))).toBeNull();
    expect(drafts.currentState('missing', original)).toBeNull();
    expect(drafts.currentState('witness', null)).toBeNull();
    const notesDraft = { ...original, personas: { ...original.personas,
      witness: { ...original.personas.witness, notes: 'An unapplied note', behavior_notes: '' } } };
    expect(drafts.currentState('witness', notesDraft)).toEqual(state());
    const entry = drafts.entry('witness');
    entry.override = { ...state().scores, anger: .95 };
    expect(drafts.currentState('witness', original)).toBeNull();
    entry.manualDescription = { ...state(), scores: entry.override, reason: 'Current authored strengths.' };
    expect(drafts.currentState('witness', original)).toBe(entry.manualDescription);
    drafts.clear();
    expect(drafts.currentState('witness', original)).toBeNull();
  });

  it('keeps manual edits independent while initial estimates are queued', () => {
    const api = vi.fn(); const drafts = new CaseEmotionDrafts(api); drafts.sync(context());
    drafts.setVisible('witness', false); drafts.setVisible('witness', true);
    drafts.edit('witness', 'anger', .7);
    expect(drafts.scores('witness')?.anger).toBe(.7);
    expect(drafts.scores('subject')).toBeNull();
    expect(api).not.toHaveBeenCalled();
    drafts.reset('witness'); expect(drafts.scores('witness')).toBeNull();
  });

  it('automatically estimates each person once without repeats from resizing, navigation, or toggles', async () => {
    const api = vi.fn(async (_path, options) => response(JSON.parse(options.body).role));
    const drafts = new CaseEmotionDrafts(api);
    drafts.sync(context()); drafts.sync(context());
    await vi.advanceTimersByTimeAsync(1);
    expect(api).toHaveBeenCalledTimes(2);
    expect(drafts.entry('witness').adjusted).toBeTruthy();
    expect(drafts.entry('subject').adjusted).toBeTruthy();
    drafts.sync(context()); drafts.setVisible('witness', false); drafts.setVisible('witness', true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(api).toHaveBeenCalledTimes(2);
    drafts.sync(context('new-case'));
    await vi.advanceTimersByTimeAsync(1);
    expect(api).toHaveBeenCalledTimes(4);
  });

  it('does not loop on failed automatic requests and retains explicit retry', async () => {
    const api = vi.fn().mockRejectedValue(new Error('Unavailable'));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(context());
    await vi.advanceTimersByTimeAsync(1);
    drafts.sync(context()); drafts.setVisible('witness', false); drafts.setVisible('witness', true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(api).toHaveBeenCalledTimes(4);
    api.mockResolvedValue(response()); await drafts.estimate('witness');
    expect(api).toHaveBeenCalledTimes(5);
    expect(drafts.entry('witness').error).toBe('');
  });

  it('cancels queued estimates when the case is cleared or a person is hidden', async () => {
    const api = vi.fn(async (_path, options) => response(JSON.parse(options.body).role));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(context()); drafts.clear();
    await vi.advanceTimersByTimeAsync(1); expect(api).not.toHaveBeenCalled();
    drafts.sync(context()); drafts.setVisible('witness', false);
    await vi.advanceTimersByTimeAsync(1); expect(api).toHaveBeenCalledTimes(1);
    drafts.setVisible('witness', true);
    await vi.advanceTimersByTimeAsync(1); expect(api).toHaveBeenCalledTimes(2);
  });

  it('deduplicates in-flight calls and preserves manual edits made while waiting', async () => {
    let resolve!: (value: any) => void;
    const api = vi.fn(() => new Promise(done => { resolve = done; }));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(context());
    const first = drafts.estimate('witness'); const second = drafts.estimate('witness');
    drafts.edit('witness', 'fear', .8); resolve(response()); await Promise.all([first, second]);
    expect(api).toHaveBeenCalledTimes(1); expect(drafts.scores('witness')?.fear).toBe(.8);
    drafts.reset('witness'); expect(drafts.scores('witness')?.anger).toBe(.6);
    expect(drafts.entry('witness').baseline?.scores.anger).toBe(.4);
    expect(drafts.entry('witness')).not.toHaveProperty('view');
  });

  it.each(['case', 'persona'])('discards late results after %s changes', async changed => {
    let resolve!: (value: any) => void;
    const drafts = new CaseEmotionDrafts(() => new Promise(done => { resolve = done; })); drafts.sync(context());
    const pending = drafts.estimate('witness');
    drafts.sync(changed === 'case' ? context('case2') : context('case1', 'Confrontational'));
    resolve(response()); await pending; expect(drafts.entry('witness').baseline).toBeUndefined();
  });

  it('always follows persona selections with one debounced update and retains the case baseline', async () => {
    vi.useFakeTimers(); const api = vi.fn().mockResolvedValue(response());
    const onlyWitness = (style = 'Reserved') => ({ ...context('case1', style), personas: { witness: { style } } });
    const drafts = new CaseEmotionDrafts(api); drafts.sync(onlyWitness()); await drafts.estimate('witness');
    expect(drafts.entry('witness')).not.toHaveProperty('followPersona');
    drafts.sync(onlyWitness('Warm')); await vi.advanceTimersByTimeAsync(1000);
    expect(api).toHaveBeenCalledTimes(2); expect(drafts.entry('witness').stale).toBe(false);
    expect(JSON.parse(api.mock.calls[1][1].body).baselineReceipt.signature).toBe('signed');
    drafts.sync(onlyWitness('Skeptical')); drafts.sync(onlyWitness('Reserved again'));
    await vi.advanceTimersByTimeAsync(1000); expect(api).toHaveBeenCalledTimes(3);
    drafts.setVisible('witness', false); drafts.sync(onlyWitness('Changed while hidden'));
    await vi.advanceTimersByTimeAsync(1000); expect(api).toHaveBeenCalledTimes(3);
    drafts.clear();
  });

  it.each(['role', 'missing-axis', 'baseline', 'error'])('does not accept invalid or failed results: %s', async damage => {
    const api = vi.fn().mockResolvedValue(response()); const drafts = new CaseEmotionDrafts(api); drafts.sync(context());
    await drafts.estimate('witness'); drafts.edit('witness', 'sadness', .8);
    const bad: any = response();
    if (damage === 'role') bad.role = 'subject';
    if (damage === 'missing-axis') delete bad.adjusted.scores.fear;
    if (damage === 'baseline') bad.baseline = state(.9);
    if (damage === 'error') api.mockRejectedValue(new Error('Unavailable')); else api.mockResolvedValue(bad);
    await drafts.estimate('witness');
    expect(drafts.entry('witness').error).toBeTruthy(); expect(drafts.scores('witness')?.sadness).toBe(.8);
    expect(drafts.entry('witness').baseline?.scores.anger).toBe(.4);
  });

  it('accepts tentative estimates when emotional details are not stated', async () => {
    const drafts = new CaseEmotionDrafts(async () => response()); drafts.sync(context());
    await drafts.estimate('witness'); expect(drafts.scores('witness')?.anger).toBe(.6);
    expect(drafts.entry('witness').adjusted?.evidenceLevel).toBe('inferred');
    expect(drafts.entry('witness').error).toBe('');
  });

  it('validates numeric scores and formats explicit author choices', () => {
    expect(validEmotionState(state())).toBe(true);
    expect(validEmotionState({ ...state(), scores: { ...state().scores, fear: NaN } })).toBe(false);
    expect(emotionSummary({ ...emptyEmotionScores(), anger: .7, fear: .2 })).toBe('Anger 70%, Fear 20%');
  });

  it('accepts a fuller case-grounded paragraph and rejects oversized explanations', () => {
    expect(validEmotionState({ ...state(), reason: 'x'.repeat(600) })).toBe(true);
    expect(validEmotionState({ ...state(), reason: 'x'.repeat(601) })).toBe(false);
  });

  it('changes exactly one score at a time through repeated up/down edits of all eight axes', async () => {
    const drafts = new CaseEmotionDrafts(async () => response()); drafts.sync(context());
    await drafts.estimate('witness');
    const baseline = structuredClone(drafts.entry('witness').baseline);
    for (const { key } of EMOTIONS) for (const value of [.05, .95, .2, .7, 0, 1]) {
      const before = { ...drafts.scores('witness')! };
      drafts.edit('witness', key, value);
      expect(drafts.scores('witness')).toEqual({ ...before, [key]: value });
      expect(drafts.scores('subject')).toBeNull();
    }
    expect(drafts.entry('witness').baseline).toEqual(baseline);
  });
});

describe('coordinated initial reveal', () => {
  const group = (key = 'case1', roles = ['complainant', 'witness', 'subject']): EmotionContext => ({
    key, receipt: { signature: key }, personas: Object.fromEntries(roles.map(role => [role, {}])),
  });

  it.each([1, 2, 3])('waits for all %s valid states before revealing and retains the reveal across navigation', async count => {
    const roles = ['complainant', 'witness', 'subject'].slice(0, count);
    const releases: Record<string, (value: any) => void> = {};
    const api = vi.fn((_path, options) => new Promise(resolve => { releases[JSON.parse(options.body).role] = resolve; }));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(group('case1', roles));
    expect(drafts.initialReady).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    for (const [index, role] of [...roles].reverse().entries()) {
      releases[role](response(role)); await vi.advanceTimersByTimeAsync(0);
      expect(drafts.initialReadyCount).toBe(index + 1);
      expect(drafts.initialReady).toBe(index === roles.length - 1);
    }
    const revealed = drafts.revealStartedAt;
    drafts.sync(group('case1', roles)); await vi.advanceTimersByTimeAsync(2000);
    expect(drafts.revealStartedAt).toBe(revealed);
    expect(api).toHaveBeenCalledTimes(count);
  });

  it('retries only the failed person once, then offers explicit recovery without losing accepted states', async () => {
    const counts: Record<string, number> = {};
    const api = vi.fn(async (_path, options) => {
      const role = JSON.parse(options.body).role; counts[role] = (counts[role] || 0) + 1;
      if (role === 'witness' && counts[role] <= 2) throw new Error('Temporary failure');
      return response(role);
    });
    const drafts = new CaseEmotionDrafts(api); drafts.sync(group()); await vi.advanceTimersByTimeAsync(1);
    const complainant = drafts.entry('complainant').adjusted;
    expect(drafts.initialReadyCount).toBe(2); expect(drafts.initialReady).toBe(false);
    await vi.advanceTimersByTimeAsync(INITIAL_EMOTION_RETRY_DELAY_MS + 20000);
    expect(counts).toEqual({ complainant: 1, witness: 2, subject: 1 });
    expect(drafts.entry('witness').error).toBeTruthy(); expect(drafts.initialReady).toBe(false);
    await drafts.estimate('witness');
    expect(drafts.initialReady).toBe(true);
    expect(counts).toEqual({ complainant: 1, witness: 3, subject: 1 });
    expect(drafts.entry('complainant').adjusted).toBe(complainant);
  });

  it('automatically recovers a first failed response without publishing partial wheels', async () => {
    const api = vi.fn().mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValue(response('witness'));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(group('case1', ['witness']));
    await vi.advanceTimersByTimeAsync(1);
    expect(drafts.initialReady).toBe(false); expect(drafts.entry('witness').timer).toBeDefined();
    await vi.advanceTimersByTimeAsync(INITIAL_EMOTION_RETRY_DELAY_MS);
    expect(drafts.initialReady).toBe(true); expect(api).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403, 404, 422, 429])('does not automatically repeat HTTP %s failures', async status => {
    const api = vi.fn().mockRejectedValue(Object.assign(new Error('Action required'), { status }));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(group('case1', ['witness']));
    await vi.advanceTimersByTimeAsync(10000);
    expect(api).toHaveBeenCalledTimes(1); expect(drafts.initialReady).toBe(false);
    expect(drafts.entry('witness').timer).toBeUndefined();
  });

  it('rejects incomplete states without fabricating values and stops after the bounded retry', async () => {
    const invalid = response('witness'); delete (invalid.adjusted.scores as any).fear;
    const api = vi.fn().mockResolvedValue(invalid);
    const drafts = new CaseEmotionDrafts(api); drafts.sync(group('case1', ['witness']));
    await vi.advanceTimersByTimeAsync(10000);
    expect(api).toHaveBeenCalledTimes(2); expect(drafts.initialReady).toBe(false);
    expect(drafts.scores('witness')).toBeNull(); expect(drafts.entry('witness').error).toBeTruthy();
  });

  it('aborts a stalled request, retries once, and then stops with a timeout error', async () => {
    const signals: AbortSignal[] = [];
    const api = vi.fn((_path, options) => new Promise((_resolve, reject) => {
      signals.push(options.signal);
      options.signal.addEventListener('abort', () => reject(new Error('Aborted')));
    }));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(group('case1', ['witness']));
    await vi.advanceTimersByTimeAsync(EMOTION_REQUEST_TIMEOUT_MS * 2 + INITIAL_EMOTION_RETRY_DELAY_MS + 1);
    expect(signals).toHaveLength(2); expect(signals.every(signal => signal.aborted)).toBe(true);
    expect(drafts.entry('witness').busy).toBe(false);
    expect(drafts.entry('witness').error).toContain('timed out'); expect(drafts.initialReady).toBe(false);
    await vi.advanceTimersByTimeAsync(10000); expect(api).toHaveBeenCalledTimes(2);
  });

  it('cancels old requests and queued retries when switching cases', async () => {
    let release!: (value: any) => void;
    let signal!: AbortSignal;
    const api = vi.fn((_path, options) => new Promise(resolve => { release = resolve; signal = options.signal; }));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(group('old', ['witness']));
    const pending = drafts.estimate('witness');
    drafts.sync(group('new', ['subject'])); expect(signal.aborted).toBe(true);
    release(response('witness')); await pending;
    expect(drafts.initialReady).toBe(false); expect(drafts.initialReadyCount).toBe(0);
    drafts.clear(); await vi.advanceTimersByTimeAsync(10000); expect(api).toHaveBeenCalledTimes(1);
  });

  it('times out even when the request ignores cancellation and discards its late result', async () => {
    let release!: (value: any) => void;
    const api = vi.fn().mockImplementationOnce(() => new Promise(resolve => { release = resolve; }))
      .mockResolvedValue(response('witness'));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(group('case1', ['witness']));
    const pending = drafts.estimate('witness');
    await vi.advanceTimersByTimeAsync(EMOTION_REQUEST_TIMEOUT_MS); await pending;
    expect(drafts.entry('witness').busy).toBe(false);
    expect(drafts.entry('witness').error).toContain('timed out');
    await vi.advanceTimersByTimeAsync(INITIAL_EMOTION_RETRY_DELAY_MS);
    expect(drafts.initialReady).toBe(true); expect(api).toHaveBeenCalledTimes(2);
    const accepted = drafts.entry('witness').adjusted;
    release({ ...response('witness'), adjusted: state(.99) });
    await vi.advanceTimersByTimeAsync(0);
    expect(drafts.entry('witness').adjusted).toBe(accepted);
  });

  it('resets the group when the people change even if the context key stays the same', async () => {
    const api = vi.fn(async (_path, options) => response(JSON.parse(options.body).role));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(group('case1', ['witness']));
    await vi.advanceTimersByTimeAsync(1); expect(drafts.initialReady).toBe(true);
    drafts.sync(group('case1', ['witness', 'subject']));
    expect(drafts.initialReady).toBe(false); expect(drafts.initialReadyCount).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(drafts.initialReady).toBe(true); expect(drafts.personCount).toBe(2);
    expect(api).toHaveBeenCalledTimes(3);
  });

  it('keeps visible results when later persona refreshes fail and does not auto-retry them', async () => {
    const api = vi.fn().mockResolvedValue(response('witness'));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(group('case1', ['witness']));
    await drafts.estimate('witness'); const revealed = drafts.revealStartedAt;
    api.mockRejectedValue(new Error('Refresh failed')); await drafts.estimate('witness');
    await vi.advanceTimersByTimeAsync(10000);
    expect(api).toHaveBeenCalledTimes(2); expect(drafts.revealStartedAt).toBe(revealed);
    expect(drafts.initialReady).toBe(true); expect(drafts.scores('witness')?.anger).toBe(.6);
  });
});

describe('explicit note application', () => {
  const only = (notes = '', behavior_notes = '', style = 'Reserved'): EmotionContext => ({
    key: 'case1', receipt: { signature: 'case1' }, personas: { witness: { style, notes, behavior_notes } },
  });
  async function setup() {
    const api = vi.fn().mockResolvedValue(response());
    const drafts = new CaseEmotionDrafts(api); drafts.sync(only()); await drafts.estimate('witness');
    return { api, drafts };
  }

  it('does not submit typed notes until Apply, sends both fields, and avoids a duplicate refresh', async () => {
    const { api, drafts } = await setup();
    drafts.sync(only('Personal context', 'Speaks urgently'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(api).toHaveBeenCalledTimes(1);
    expect(drafts.entry('witness').notesPending).toBe(true);
    await drafts.applyNotes('witness');
    const body = JSON.parse(api.mock.calls[1][1].body);
    expect(body.persona).toEqual({ style: 'Reserved', notes: 'Personal context', behavior_notes: 'Speaks urgently' });
    expect(body.baselineReceipt.signature).toBe('signed');
    expect(body.previousPersona).toEqual({ style: 'Reserved', notes: '', behavior_notes: '' });
    expect(drafts.entry('witness').notesPending).toBe(false);
    drafts.sync(only('Personal context', 'Speaks urgently'));
    await drafts.applyNotes('witness'); await vi.advanceTimersByTimeAsync(2000);
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('sends the last accepted persona, not intermediate dropdown drafts', async () => {
    const { api, drafts } = await setup();
    drafts.sync(only('', '', 'Frustrated Skeptic')); drafts.sync(only('', '', 'Cautious Professional'));
    await vi.advanceTimersByTimeAsync(1000);
    const body = JSON.parse(api.mock.calls[1][1].body);
    expect(body.persona.style).toBe('Cautious Professional');
    expect(body.previousPersona.style).toBe('Reserved');
    expect(drafts.entry('witness').estimatedPersona?.style).toBe('Cautious Professional');
  });

  it('uses only applied notes during automatic selection updates and applies explicit removal', async () => {
    const { api, drafts } = await setup();
    drafts.sync(only('Pending draft', 'Pending behavior', 'Frustrated Skeptic'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(JSON.parse(api.mock.calls[1][1].body).persona).toEqual({ style: 'Frustrated Skeptic', notes: '', behavior_notes: '' });
    await drafts.applyNotes('witness');
    drafts.sync(only('', '', 'Frustrated Skeptic'));
    await vi.advanceTimersByTimeAsync(1000); expect(api).toHaveBeenCalledTimes(3);
    expect(drafts.entry('witness').notesPending).toBe(true);
    await drafts.applyNotes('witness');
    expect(JSON.parse(api.mock.calls[3][1].body).persona.notes).toBe('');
    expect(drafts.entry('witness').notesPending).toBe(false);
  });

  it.each([false, true])('replaces older manual edits but preserves edits made while applying: %s', async editWhileWaiting => {
    const { api, drafts } = await setup();
    drafts.edit('witness', 'anger', .9);
    drafts.sync(only('New notes'));
    let resolve!: (value: any) => void;
    api.mockImplementation(() => new Promise(done => { resolve = done; }));
    const pending = drafts.applyNotes('witness'); const duplicate = drafts.applyNotes('witness');
    if (editWhileWaiting) drafts.edit('witness', 'fear', .8);
    resolve(response()); await Promise.all([pending, duplicate]);
    expect(api).toHaveBeenCalledTimes(2);
    expect(drafts.scores('witness')?.anger).toBe(editWhileWaiting ? .9 : .6);
    expect(drafts.scores('witness')?.fear).toBe(editWhileWaiting ? .8 : 0);
    expect(drafts.entry('witness').baseline?.scores.anger).toBe(.4);
  });

  it('preserves the previous state on failure and leaves Apply available for retry', async () => {
    const { api, drafts } = await setup(); drafts.edit('witness', 'anger', .9);
    drafts.sync(only('New notes')); api.mockRejectedValue(new Error('Unavailable'));
    await drafts.applyNotes('witness');
    expect(drafts.scores('witness')?.anger).toBe(.9);
    expect(drafts.entry('witness').notesPending).toBe(true);
    expect(drafts.entry('witness').appliedNotes.notes).toBe('');
    expect(drafts.entry('witness').error).toBe('Unavailable');
  });

  it('discards note results after further typing and never carries notes into another case', async () => {
    const { api, drafts } = await setup();
    let resolve!: (value: any) => void;
    api.mockImplementation(() => new Promise(done => { resolve = done; }));
    drafts.sync(only('First draft')); const pending = drafts.applyNotes('witness');
    drafts.sync(only('Second draft')); resolve({ ...response(), adjusted: state(.99) }); await pending;
    expect(drafts.scores('witness')?.anger).toBe(.6);
    expect(drafts.entry('witness').notesPending).toBe(true);
    expect(drafts.entry('witness').busy).toBe(false);
    drafts.sync({ ...only(), key: 'new-case' });
    expect(drafts.entry('witness').appliedNotes.notes).toBe('');
    expect(drafts.entry('witness').notesPending).toBe(false);
  });

  it('replaces older manual edits after a debounced persona change, not newer ones', async () => {
    const { api, drafts } = await setup(); drafts.edit('witness', 'anger', .9);
    drafts.sync(only('', '', 'Frustrated Skeptic')); await vi.advanceTimersByTimeAsync(1000);
    expect(drafts.entry('witness').override).toBeUndefined();
    let resolve!: (value: any) => void;
    api.mockImplementation(() => new Promise(done => { resolve = done; }));
    drafts.sync(only('', '', 'Anxious Reporter')); await vi.advanceTimersByTimeAsync(1000);
    drafts.edit('witness', 'joy', .25); resolve(response()); await vi.advanceTimersByTimeAsync(0);
    expect(drafts.scores('witness')?.joy).toBe(.25);
  });
});
