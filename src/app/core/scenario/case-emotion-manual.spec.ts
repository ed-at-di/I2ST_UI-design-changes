import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaseEmotionDrafts, EMOTIONS, MANUAL_DESCRIPTION_DELAY_MS, emptyEmotionScores } from './case-emotion';

const state = () => ({ scores: { ...emptyEmotionScores(), anger: .4 }, reason: 'Case-grounded initial description.',
  evidenceIds: ['incident'], evidenceLevel: 'inferred' as const });
const context = (style = 'Reserved', notes = '') => ({ key: 'case-one', receipt: { signature: 'case' },
  personas: { witness: { style, notes, behavior_notes: '' } } });
function result(body: any) {
  return { version: 'case-emotion-v2', role: body.role, status: 'ready', baseline: state(),
    adjusted: { ...state(), ...(body.authoredScores ? { scores: body.authoredScores, reason: 'Current authored description.' } : {}) },
    baselineReceipt: { signature: 'signed', data: { expires: Date.now() / 1000 + 3600 } } };
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('manual state description', () => {
  it.each(EMOTIONS.map(row => row.key))('describes exact %s extrema without moving another slider', async key => {
    const api = vi.fn(async (_path, options) => result(JSON.parse(options.body)));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(context()); await drafts.estimate('witness');
    const baseline = structuredClone(drafts.entry('witness').baseline);
    for (const value of [1, 0]) {
      const before = { ...drafts.scores('witness')! };
      drafts.edit('witness', key, value);
      expect(drafts.scores('witness')).toEqual({ ...before, [key]: value });
      expect(drafts.reason('witness')).toBe('');
      await vi.advanceTimersByTimeAsync(MANUAL_DESCRIPTION_DELAY_MS);
      expect(JSON.parse(api.mock.calls.at(-1)![1].body).authoredScores).toEqual({ ...before, [key]: value });
      expect(drafts.scores('witness')).toEqual({ ...before, [key]: value });
      expect(drafts.reason('witness')).toBe('Current authored description.');
      expect(drafts.entry('witness').baseline).toEqual(baseline);
    }
    expect(api).toHaveBeenCalledTimes(3);
  });

  it('coalesces quick changes, cancels late prose and never crosses people', async () => {
    const api = vi.fn(async (_path, options) => result(JSON.parse(options.body)));
    const drafts = new CaseEmotionDrafts(api);
    drafts.sync({ ...context(), personas: { witness: {}, subject: {} } });
    await vi.advanceTimersByTimeAsync(1);
    const other = structuredClone(drafts.entry('subject'));
    let release!: (value: any) => void;
    api.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    drafts.edit('witness', 'sadness', .3);
    await vi.advanceTimersByTimeAsync(MANUAL_DESCRIPTION_DELAY_MS);
    const old = JSON.parse(api.mock.calls.at(-1)![1].body);
    const signal = api.mock.calls.at(-1)![1].signal;
    for (const value of [.1, .2, .7, 1]) {
      drafts.edit('witness', 'sadness', value);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(signal.aborted).toBe(true);
    release(result(old)); await vi.advanceTimersByTimeAsync(0);
    expect(drafts.reason('witness')).toBe('');
    await vi.advanceTimersByTimeAsync(MANUAL_DESCRIPTION_DELAY_MS);
    expect(api).toHaveBeenCalledTimes(4);
    expect(JSON.parse(api.mock.calls.at(-1)![1].body).authoredScores.sadness).toBe(1);
    expect(drafts.entry('subject')).toEqual(other);
    expect(drafts.scores('witness')!.sadness).toBe(1);
  });

  it('does not let a pending persona estimate overwrite a later manual edit', async () => {
    const api = vi.fn(async (_path, options) => result(JSON.parse(options.body)));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(context()); await drafts.estimate('witness');
    let release!: (value: any) => void;
    api.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    drafts.sync(context('Frustrated Skeptic'));
    await vi.advanceTimersByTimeAsync(900);
    drafts.edit('witness', 'sadness', 1);
    release(result({ role: 'witness' })); await vi.advanceTimersByTimeAsync(0);
    expect(drafts.scores('witness')!.sadness).toBe(1);
    await vi.advanceTimersByTimeAsync(MANUAL_DESCRIPTION_DELAY_MS);
    const latest = JSON.parse(api.mock.calls.at(-1)![1].body);
    expect(latest.persona.style).toBe('Frustrated Skeptic');
    expect(latest.authoredScores.sadness).toBe(1);
    expect(drafts.reason('witness')).toBe('Current authored description.');
  });

  it('persona changes replace older manual choices and invalidate their in-flight paragraph', async () => {
    const api = vi.fn(async (_path, options) => result(JSON.parse(options.body)));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(context()); await drafts.estimate('witness');
    let release!: (value: any) => void;
    api.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    drafts.edit('witness', 'fear', 1); await vi.advanceTimersByTimeAsync(MANUAL_DESCRIPTION_DELAY_MS);
    const old = JSON.parse(api.mock.calls.at(-1)![1].body);
    drafts.sync(context('Warm'));
    release(result(old)); await vi.advanceTimersByTimeAsync(900);
    expect(drafts.entry('witness').override).toBeUndefined();
    expect(drafts.entry('witness').manualDescription).toBeUndefined();
    expect(drafts.reason('witness')).toBe('Case-grounded initial description.');
  });

  it('only includes applied notes and lets newer notes cancel a pending manual description', async () => {
    const api = vi.fn(async (_path, options) => result(JSON.parse(options.body)));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(context()); await drafts.estimate('witness');
    drafts.sync(context('Reserved', 'Worried about a disputed handoff.'));
    drafts.edit('witness', 'fear', 1); await vi.advanceTimersByTimeAsync(MANUAL_DESCRIPTION_DELAY_MS);
    expect(JSON.parse(api.mock.calls.at(-1)![1].body).persona.notes).toBe('');
    await drafts.applyNotes('witness');
    expect(JSON.parse(api.mock.calls.at(-1)![1].body).persona.notes).toBe('Worried about a disputed handoff.');
    expect(drafts.entry('witness').override).toBeUndefined();
    drafts.edit('witness', 'fear', .8); await vi.advanceTimersByTimeAsync(MANUAL_DESCRIPTION_DELAY_MS);
    expect(JSON.parse(api.mock.calls.at(-1)![1].body).persona.notes).toBe('Worried about a disputed handoff.');
  });

  it.each([true, false])('keeps the manual portrayal when newer draft notes cancel Apply (paragraph ready: %s)', async described => {
    const api = vi.fn(async (_path, options) => result(JSON.parse(options.body)));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(context()); await drafts.estimate('witness');
    drafts.edit('witness', 'sadness', .9);
    if (described) await vi.advanceTimersByTimeAsync(MANUAL_DESCRIPTION_DELAY_MS);
    const scores = { ...drafts.scores('witness')! };
    const baseline = structuredClone(drafts.entry('witness').baseline);
    drafts.sync(context('Reserved', 'First note draft.'));
    let release!: (value: any) => void;
    api.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const pending = drafts.applyNotes('witness');
    const old = JSON.parse(api.mock.calls.at(-1)![1].body);
    const signal = api.mock.calls.at(-1)![1].signal;
    const before = api.mock.calls.length;
    drafts.sync(context('Reserved', 'Second note draft, not applied.'));
    expect(signal.aborted).toBe(true);
    release(result(old)); await pending;
    expect(drafts.scores('witness')).toEqual(scores);
    expect(drafts.entry('witness').baseline).toEqual(baseline);
    expect(drafts.entry('witness').appliedNotes.notes).toBe('');
    expect(drafts.entry('witness').notesPending).toBe(true);
    if (described) expect(drafts.reason('witness')).toBe('Current authored description.');
    await vi.advanceTimersByTimeAsync(10000);
    expect(drafts.reason('witness')).toBe('Current authored description.');
    expect(api).toHaveBeenCalledTimes(before + (described ? 0 : 1));
    if (!described) {
      const restored = JSON.parse(api.mock.calls.at(-1)![1].body);
      expect(restored.authoredScores).toEqual(scores);
      expect(restored.persona.notes).toBe('');
    }
  });

  it.each(['failed', 'changed-scores'])('keeps scores, hides stale prose and allows explicit retry after %s', async failure => {
    const api = vi.fn(async (_path, options) => result(JSON.parse(options.body)));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(context()); await drafts.estimate('witness');
    if (failure === 'failed') api.mockRejectedValueOnce(new Error('Provider unavailable'));
    else api.mockImplementationOnce(async (_path, options) => result({ ...JSON.parse(options.body), authoredScores: state().scores }));
    drafts.edit('witness', 'sadness', 1); await vi.advanceTimersByTimeAsync(10000);
    expect(api).toHaveBeenCalledTimes(2);
    expect(drafts.scores('witness')!.sadness).toBe(1);
    expect(drafts.reason('witness')).toBe('');
    expect(drafts.entry('witness').error).not.toBe('');
    await drafts.refresh('witness');
    expect(drafts.reason('witness')).toBe('Current authored description.');
    expect(drafts.scores('witness')!.sadness).toBe(1);
  });

  it('clearing or resetting cancels scheduled description work', async () => {
    const api = vi.fn(async (_path, options) => result(JSON.parse(options.body)));
    const drafts = new CaseEmotionDrafts(api); drafts.sync(context()); await drafts.estimate('witness');
    drafts.edit('witness', 'joy', 1); drafts.reset('witness');
    await vi.advanceTimersByTimeAsync(1000); expect(api).toHaveBeenCalledTimes(1);
    expect(drafts.reason('witness')).toBe('Case-grounded initial description.');
    drafts.edit('witness', 'joy', 1); drafts.clear();
    await vi.advanceTimersByTimeAsync(1000); expect(api).toHaveBeenCalledTimes(1);
  });
});
