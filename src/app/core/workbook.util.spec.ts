import '@angular/compiler';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import XLSX from 'xlsx-js-style';
import { api } from './api';
import { emptyEmotionScores } from './scenario/case-emotion';
import { ScenarioReviewSnapshot, writeScenarioWorkbook } from './workbook.util';

const writeFile = vi.hoisted(() => vi.fn());
vi.mock('./api', () => ({ api: vi.fn() }));
vi.mock('xlsx-js-style', async importOriginal => {
  const original = await importOriginal<typeof import('xlsx-js-style')>();
  return { default: { ...original.default, writeFile } };
});

function reviewSnapshot(): ScenarioReviewSnapshot {
  const scores = { ...emptyEmotionScores(), fear: .3, trust: .81 };
  return { participants: [
    { role: 'Witness', displayName: 'First Person',
      persona: { key: 'witness-persona', style: 'Cautious Professional', notes: 'Applied note', behavior_notes: 'Applied behavior' },
      state: { scores, reason: 'Current manual explanation', evidenceIds: ['incident'], evidenceLevel: 'inferred' },
      manualOverride: scores, unappliedNotes: { notes: '', behavior_notes: 'New unapplied behavior' } },
    { role: 'Subject', displayName: 'Second Person',
      persona: { style: 'Defensive Respondent', notes: '', behavior_notes: '' },
      state: { scores: { ...emptyEmotionScores(), anger: .67 }, reason: 'Current second-role explanation', evidenceIds: ['incident'], evidenceLevel: 'inferred' },
      manualOverride: null, unappliedNotes: null },
  ] };
}

function writtenRows(sheet: string): string[][] {
  const workbook = writeFile.mock.calls[0][0];
  return XLSX.utils.sheet_to_json(workbook.Sheets[sheet], { header: 1, defval: '' }) as string[][];
}

beforeEach(() => vi.clearAllMocks());

describe('public Review workbook export', () => {
  it('exports two current roles, manual strengths and separate applied and unapplied notes without mutating inputs', async () => {
    const scenario = { title: 'Accepted public case', summary: 'Unchanged public facts', persona: {} };
    const snapshot = reviewSnapshot();
    const before = structuredClone({ scenario, snapshot });
    await writeScenarioWorkbook(scenario, [], undefined, snapshot);
    expect(writeFile).toHaveBeenCalledOnce();
    expect(writeFile.mock.calls[0][0].SheetNames).toEqual(['Scenario Record', 'Current Review']);
    expect(writtenRows('Scenario Record')).toContainEqual(['Scenario Summary', 'Unchanged public facts']);
    const rows = writtenRows('Current Review');
    for (const row of [
      ['Participant', 'First Person'], ['Role', 'Witness'], ['style', 'Cautious Professional'],
      ['Applied persona notes', 'Applied note'], ['Applied behavior notes', 'Applied behavior'],
      ['Unapplied persona notes', 'Cleared draft'], ['Unapplied behavior notes', 'New unapplied behavior'],
      ['Starting state', 'Current manual explanation'], ['Strengths source', 'Manual strengths'], ['Trust', '81%'],
      ['Participant', 'Second Person'], ['Role', 'Alleged offender'], ['style', 'Defensive Respondent'],
      ['Starting state', 'Current second-role explanation'], ['Strengths source', 'Current assessment'], ['Anger', '67%'],
    ]) expect(rows).toContainEqual(row);
    expect(rows.some(row => row.includes('witness-persona'))).toBe(false);
    expect({ scenario, snapshot }).toEqual(before);
    expect(api).not.toHaveBeenCalled();
  });

  it('never exports an old explanation when manual strengths have no settled current description', async () => {
    const snapshot = reviewSnapshot();
    snapshot.participants[0].state = null;
    await writeScenarioWorkbook({ title: 'Accepted public case' }, [], undefined, snapshot);
    const rows = writtenRows('Current Review');
    expect(rows).toContainEqual(['Trust', '81%']);
    expect(rows).toContainEqual(['Starting state', 'Starting state not available.']);
    expect(rows).not.toContainEqual(['Starting state', 'Current manual explanation']);
  });

  it('leaves legacy workbook and transcript callers unchanged when no snapshot is supplied', async () => {
    await writeScenarioWorkbook({ title: 'Legacy case', persona: { style: 'Legacy style' } });
    expect(writeFile.mock.calls[0][0].SheetNames).toEqual(['Scenario Record']);
    expect(writtenRows('Scenario Record')).toContainEqual(['Persona Inputs', 'Style: Legacy style']);
    writeFile.mockClear();
    await writeScenarioWorkbook({ title: 'Chat case' }, [{ role: 'trainee', text: 'Existing transcript' }]);
    expect(writeFile.mock.calls[0][0].SheetNames).toEqual(['Scenario Record', 'Transcript']);
    expect(writtenRows('Transcript').some(row => row.includes('Existing transcript'))).toBe(true);
  });

});
