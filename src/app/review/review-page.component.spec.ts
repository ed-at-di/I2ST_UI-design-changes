import '@angular/compiler';

import { ActivatedRoute, Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PolicyReviewService } from '../core/review/policy-review.service';
import { ReviewPageComponent } from './review-page.component';

function component(reportId = 'review-1', get = vi.fn().mockResolvedValue({ report: {} })) {
  const route = { snapshot: { paramMap: { get: () => reportId } } };
  return new ReviewPageComponent(
    route as unknown as ActivatedRoute,
    { navigateByUrl: vi.fn() } as unknown as Router,
    { get } as unknown as PolicyReviewService,
  );
}

function assessedPage() {
  const page = component();
  const first = { stage_id: 'complaint', turn: 1, speaker: 'trainee', text: 'Tell me more.' };
  const second = { stage_id: 'witness', turn: 1, speaker: 'trainee', text: 'What did you observe?' };
  page.envelope = { report: {
    transcript: { stages: [
      { stage_id: 'complaint', role_key: 'complainant', rows: [first] },
      { stage_id: 'witness', role_key: 'witness', rows: [second] },
    ] },
    rubric_assessment: { status: 'complete', overall: { score: 2.75, maximum: 5 }, rubric: { has_weighted_kpas: true },
      kpas: [
        { id: 1, title: 'Listening', score: 4, maximum: 5, behaviors: [
          { id: 7, title: 'Listen', score: 4, maximum: 5, rate_anchors: [{ rate: 4, description: 'Encourages detail.' }],
            evidence: [{ stage_id: 'complaint', turn: 1, speaker: 'trainee', quote: first.text }] },
        ] },
        { id: 2, title: 'Clarity', score: 2, maximum: 5, behaviors: [
          { id: 7, title: 'Clarify', score: 2, maximum: 5, evidence: [{ stage_id: 'witness', turn: 1, speaker: 'trainee', quote: second.text }] },
          { id: 8, title: 'Not observed', status: 'not_evaluated', maximum: 5 },
        ] },
      ] },
  } };
  return { page, first, second };
}

describe('ReviewPageComponent', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('navigates to the cited speaker when both speakers share a turn number', () => {
    const scrollIntoView = vi.fn();
    const getElementById = vi.fn().mockReturnValue({ scrollIntoView });
    vi.stubGlobal('document', { getElementById });
    const page = component();

    page.showTurn(2, 'avatar');

    expect(getElementById).toHaveBeenCalledWith('review-turn-2-avatar');
    expect(page.highlightedRowId).toBe('review-turn-2-avatar');
    expect(page.turnElementId(2, 'trainee')).not.toBe(page.highlightedRowId);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
  });

  it('uses stage identity when turn numbers repeat across the case', () => {
    const getElementById = vi.fn().mockReturnValue({ scrollIntoView: vi.fn() });
    vi.stubGlobal('document', { getElementById });
    const page = component();

    page.showTurn(1, 'trainee', 'corroboration');

    expect(getElementById).toHaveBeenCalledWith('review-turn-corroboration-1-trainee');
    expect(page.highlightedRowId).toBe('review-turn-corroboration-1-trainee');
  });

  it('scales rubric values for progress graphics', () => {
    const page = component();

    expect(page.scorePercent(4, 5)).toBe(80);
    expect(page.scorePercent(7, 5)).toBe(100);
    expect(page.scorePercent('not evaluated', 5)).toBe(0);
  });

  it('loads the saved server report by its route identifier', async () => {
    const saved = { report: { scenario: { title: 'Saved Navy case' }, transcript: { rows: [] } } };
    const get = vi.fn().mockResolvedValue(saved);
    const page = component('review-owned', get);

    await page.ngOnInit();

    expect(get).toHaveBeenCalledWith('review-owned');
    expect(page.scenario['title']).toBe('Saved Navy case');
    expect(page.loading).toBe(false);
  });

  it('does not fetch a report when the route identifier is missing', async () => {
    const get = vi.fn();
    const page = component('', get);

    await page.ngOnInit();

    expect(get).not.toHaveBeenCalled();
    expect(page.error).toBe('Review report ID is missing.');
    expect(page.loading).toBe(false);
  });

  it('shows retrieval failures without manufacturing a review', async () => {
    const page = component('missing', vi.fn().mockRejectedValue(new Error('Review not found')));

    await page.ngOnInit();

    expect(page.error).toBe('Review not found');
    expect(page.report).toEqual({});
    expect(page.loading).toBe(false);
  });

  it('selects the assessment view for a complete rubric report', async () => {
    const page = component('complete', vi.fn().mockResolvedValue({
      report: { rubric_assessment: { status: 'complete', overall: { score: 4 } } },
    }));

    await page.ngOnInit();

    expect(page.activeTab).toBe('assessment');
    expect(page.assessmentComplete).toBe(true);
  });

  it('drills down with scoped IDs and links exact evidence across calls with repeated turns', () => {
    vi.stubGlobal('document', { getElementById: vi.fn().mockReturnValue({ scrollIntoView: vi.fn() }) });
    const { page, first, second } = assessedPage();
    page.selectChartItem(page.assessmentKpas[1]);
    page.selectChartItem(page.chartItems[0]);
    expect(page.selectedBehavior?.['title']).toBe('Clarify');
    expect(page.rowHighlighted(first)).toBe(false);
    expect(page.rowHighlighted(second)).toBe(true);
    expect(page.highlightedRowId).toBe('review-turn-witness-1-trainee');
    page.selectExcerpt(first);
    expect(page.linkedBehaviors.map(link => [link.kpaId, link.behavior['title']])).toEqual([['1', 'Listen']]);
    page.showLinkedBehavior('1', page.linkedBehaviors[0].behavior);
    expect(page.selectedAnchor).toBe('Encourages detail.');
    expect(page.rowHighlighted(first)).toBe(true);
  });

  it('does not link paraphrases, ambiguous legacy citations or manufacture missing scores', () => {
    const { page, first, second } = assessedPage();
    const behavior = page.assessmentKpas[0]['behaviors'][0];
    behavior['evidence'][0]['quote'] = 'Tell me more';
    page.selectExcerpt(first);
    expect(page.linkedBehaviors).toEqual([]);
    behavior['evidence'] = [{ turn: 1, speaker: 'trainee', quote: first.text }];
    second['text'] = first.text;
    expect(page.linkedBehaviors).toEqual([]);
    page.showTurn(1, 'trainee');
    expect(page.evidenceError).toContain('multiple responses');
    expect(page.scoreLabel(null)).toBe('Not evaluated');
    expect(page.rankedBehaviors.map(item => item['title'])).toEqual(['Listen', 'Clarify']);
  });

  it.each([true, false])('uses the saved overall value without recomputing weighted=%s and filters calls without inventing per-call grades', weighted => {
    const { page, second } = assessedPage();
    page.assessment['rubric']['has_weighted_kpas'] = weighted;
    page.selectCall('witness');
    expect(page.visibleTranscript).toEqual([second]);
    expect(page.activeCall?.label).toBe('Call 2');
    expect(page.assessment['overall']['score']).toBe(2.75);
    page.selectCall(null);
    expect(page.visibleTranscript).toHaveLength(2);
    expect(page.assessment['overall']['score']).toBe(2.75);
  });

  it('shows missed-opportunity context from the exact call without treating it as demonstrated behavior', () => {
    const getElementById = vi.fn().mockReturnValue({ scrollIntoView: vi.fn() });
    vi.stubGlobal('document', { getElementById });
    const { page, first } = assessedPage();
    const context = { stage_id: 'witness', turn: 1, speaker: 'avatar', text: 'Can you explain the next steps?' };
    page.report['transcript']['stages'][1]['rows'].push(context);
    const missed = {
      id: 9, title: 'Explain next steps', status: 'not_demonstrated', score: 0, maximum: 5,
      feedback: 'The character asked for next steps, but none were explained. Explain the process before closing.',
      evidence: [{ stage_id: 'witness', turn: 1, speaker: 'avatar', quote: context.text }],
    };
    page.assessmentKpas[1]['behaviors'].push(missed);

    page.showLinkedBehavior('2', missed);

    expect(page.behaviorStatus(page.selectedBehavior!)).toBe('Not demonstrated');
    expect(page.selectedBehavior?.['feedback']).toBe(missed.feedback);
    expect(page.hasBehaviorScore(missed)).toBe(true);
    expect(page.selectedEvidence).toEqual([context]);
    expect(page.rowHighlighted(context)).toBe(true);
    expect(page.rowHighlighted(first)).toBe(false);
    expect(getElementById).toHaveBeenCalledWith('review-turn-witness-1-avatar');
    expect(page.opportunity?.['title']).toBe('Explain next steps');
  });

  it('keeps insufficient opportunity distinct from legacy unassessed outcomes and suppresses unsupported evidence', () => {
    const { page, first } = assessedPage();
    const unassessed = page.assessmentKpas[1]['behaviors'][1];
    expect(page.behaviorStatus(unassessed)).toBe('Not evaluated');
    const limitation: Record<string, unknown> = {
      ...unassessed, status: 'insufficient_opportunity', score: null,
      feedback: 'Text cannot establish eye contact.', evidence: [],
    };
    page.assessmentKpas[1]['behaviors'][1] = limitation;
    page.selectKpa('2');
    page.selectChartItem(limitation);
    expect(page.behaviorStatus(page.selectedBehavior!)).toBe('Insufficient opportunity');
    expect(page.selectedBehavior?.['feedback']).toBe(limitation.feedback);
    expect(page.selectedEvidence).toEqual([]);
    expect(page.highlightedRowId).toBe('');
    expect(page.evidenceError).toBe('');
    expect(page.rankedBehaviors.map(item => item['title'])).toEqual(['Listen', 'Clarify']);

    limitation.score = 5;
    limitation.evidence = page.assessmentKpas[0]['behaviors'][0]['evidence'];
    expect(page.hasBehaviorScore(limitation)).toBe(false);
    expect(page.selectedEvidence).toEqual([]);
    expect(page.rowHighlighted(first)).toBe(false);
    page.selectExcerpt(first);
    expect(page.linkedBehaviors.map(link => link.behavior['title'])).toEqual(['Listen']);
  });

  it('reports partially invalid citations and displays only exact transcript matches', () => {
    vi.stubGlobal('document', { getElementById: vi.fn().mockReturnValue({ scrollIntoView: vi.fn() }) });
    const { page, first } = assessedPage();
    const behavior = page.assessmentKpas[0]['behaviors'][0];
    behavior['evidence'].push({ stage_id: 'witness', turn: 1, speaker: 'trainee', quote: 'An invented quote' });
    page.selectKpa('1');
    page.selectChartItem(behavior);
    expect(page.selectedEvidence).toEqual([first]);
    expect(page.evidenceError).toContain('Some saved citations');
  });

  it('opens assessment limitations even when no behavior received a score', async () => {
    const { page: fixture } = assessedPage();
    fixture.assessment['status'] = 'not_evaluated';
    fixture.assessment['overall']['score'] = null;
    fixture.assessmentKpas.forEach(kpa => kpa['behaviors'].forEach((behavior: Record<string, unknown>) => {
      Object.assign(behavior, { status: 'insufficient_opportunity', score: null, evidence: [], feedback: 'No assessable opportunity.' });
    }));
    const page = component('limited', vi.fn().mockResolvedValue(fixture.envelope));

    await page.ngOnInit();

    expect(page.activeTab).toBe('assessment');
    expect(page.assessmentComplete).toBe(false);
    expect(page.rankedBehaviors).toEqual([]);
    page.selectKpa('1');
    page.selectChartItem(page.chartItems[0]);
    expect(page.selectedBehavior?.['feedback']).toBe('No assessable opportunity.');
    expect(page.selectedEvidence).toEqual([]);
  });
});
