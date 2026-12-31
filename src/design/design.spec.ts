import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setAuthenticatedApiUserId, clearCsrfToken } from '../app/core/api';
import { ChatSessionService } from '../app/core/chat/chat-session.service';
import { CreatedScenariosService } from '../app/core/scenario/created-scenarios.service';
import { DomainCatalogService } from '../app/core/scenario/domain-catalog.service';
import { EvaluationAuthoringService } from '../app/core/scenario/evaluation-authoring.service';
import { PersonaAuthoringService } from '../app/core/scenario/persona-authoring.service';
import { PolicyReviewService } from '../app/core/review/policy-review.service';
import { ReviewPageComponent } from '../app/review/review-page.component';
import { SpeechToTextService } from './speech-to-text.service';
import { TextToSpeechService } from './text-to-speech.service';

beforeEach(() => {
  const store = new Map<string,string>();
  vi.stubGlobal('sessionStorage', { getItem:(k:string)=>store.get(k), setItem:(k:string,v:string)=>store.set(k,v), removeItem:(k:string)=>store.delete(k) });
  vi.stubGlobal('location',new URL('http://localhost:4210/'));
  vi.stubGlobal('document',{cookie:'', documentElement:{dataset:{}}, createElement:()=>({style:{}}),body:{append(){}}});
  vi.stubGlobal('window',{fetch:()=>{throw Error('Unexpected network request');}});
  new Function(readFileSync('scripts/design-data.js','utf8'))();
  vi.stubGlobal('fetch',window.fetch);
  setAuthenticatedApiUserId(1);
});
afterEach(()=>{ clearCsrfToken(); setAuthenticatedApiUserId(null); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('loads identity, catalogs and source material locally',async()=>{
  for(const path of ['/imitate-api/isLoggedIn','/imitate-api/login','/chatbot/user/1/me',
    '/imitate-api/get-rating-systems-lookup','/imitate-api/kpa-lookup','/imitate-api/behavior-lookup?kpa_id=1',
    '/chatbot/user/1/scenarios/source/curriculum','/chatbot/user/1/scenarios/evaluation/building-blocks','/imitate-api/logout']){
    const response=await fetch(path);
    expect(response.ok,path).toBe(true);
    expect(await response.json()).toBeDefined();
  }
  expect((await new DomainCatalogService().list())[0].id).toBe('military-navy');
});

it('creates an interview, advances calls and keeps the first review after another launch',async()=>{
  const chat=new ChatSessionService();
  const calls=new CreatedScenariosService();
  const evaluation=new EvaluationAuthoringService();
  const input={mode:'new' as const,curriculumScenarioId:'',domainProfileId:'military-navy',performanceObjective:'Listen',
    roles:['Complainant','Witness','Subject'],scenarioFactors:['Age'],scenarioComplexities:[],otherDetails:'',
    ratingSystemId:1,ratingSystemName:'Interviews',kpas:[{id:1,title:'Rapport',behaviors:[]}],decisionPoints:[]};
  const decisionPoints=await evaluation.decisions(input);
  expect(decisionPoints[0].cue).toContain('Age');
  const plan={...input,decisionPoints,...await evaluation.planStructure(input)};
  const scenario=await evaluation.scenario(plan);
  const personas=await Promise.all(input.roles.map((role,stageIndex)=>new PersonaAuthoringService().generate({
    evaluation:plan,scenario,stageIndex,traits:{style:'',emotion:'',trust:'',communication:'',concern:''},behaviorNotes:'',personaNotes:''})));
  expect(await chat.startBuilderSession({evaluation:plan,scenario,personas,launchKey:'test'}),chat.error).toBe(true);
  for(const [i,role] of input.roles.entries()){
    if(i) expect(await chat.advanceToNextStage(),chat.error).toBe(true);
    expect(chat.session?.roleKey).toBe(role.toLowerCase());
    chat.input='What happened?';
    await chat.sendTurn();
    expect(chat.messages.at(-1)?.role).toBe('avatar');
    expect(chat.session?.emotionState?.trust).toBeGreaterThan(0);
  }
  const id=await chat.endSessionWithReview();
  expect(id).toBeTruthy();
  const records=await calls.list();
  expect(records).toHaveLength(4);
  expect(await chat.startSession(await calls.resolveLaunchScenario(records[1])),chat.error).toBe(true);
  const page=new ReviewPageComponent({snapshot:{paramMap:{get:()=>id}}} as never,{} as never,new PolicyReviewService());
  await page.ngOnInit();
  expect(page.assessmentComplete).toBe(true);
  expect(page.calls).toHaveLength(3);
  expect(page.transcript).toHaveLength(9);
  expect(page.questions.length).toBeGreaterThan(0);
  expect(await chat.endSession()).toBe(true);
  const copy=await calls.create(records[1]);
  await calls.update(copy.id,records[2]);
  expect((await calls.deleteCall(copy.id)).scenarioId).toBe(copy.id);
  expect(await calls.list()).toHaveLength(4);
});

it('simulates voice controls without a microphone or speech backend',()=>{
  vi.useFakeTimers();
  const mic=new SpeechToTextService();
  const transcript=vi.fn();
  mic.start('',transcript,vi.fn(),vi.fn(),vi.fn());
  vi.advanceTimersByTime(1500);
  expect(transcript).toHaveBeenCalledOnce();
  const playback=new TextToSpeechService();
  playback.setEnabled(true);
  playback.speak({role:'avatar',text:'Hello'});
  expect(playback.speaking).toBe(true);
  vi.advanceTimersByTime(3000);
  expect(playback.speaking).toBe(false);
});

it('links the sample assessment to exact dialogue and distinguishes missed and unscored criteria', async () => {
  const page = new ReviewPageComponent({snapshot:{paramMap:{get:()=> 'sample'}}} as never, {} as never, new PolicyReviewService());
  await page.ngOnInit();
  expect(page.assessmentKpas).toHaveLength(3);
  expect(page.selectedEvidence[0]['turn']).toBe(3);
  expect(page.needsPractice(page.selectedBehavior!)).toBe(true);
  vi.stubGlobal('document', {getElementById: () => null});
  const [, rapport, questions] = page.assessmentKpas;
  page.toggleKpa('2');
  expect([...page.expanded]).toEqual(['1','2']);
  page.inspect(rapport, rapport['behaviors'][1]);
  expect(page.outcome(page.selectedBehavior!)).toBe('Missed opportunity');
  expect(page.selectedEvidence[0]['speaker']).toBe('avatar');
  expect(page.needsPractice(page.selectedBehavior!)).toBe(true);
  page.inspect(questions, questions['behaviors'][1]);
  expect(page.needsPractice(page.selectedBehavior!)).toBe(false);
  expect(page.selectedEvidence).toEqual([]);
  expect(page.needsPractice(rapport['behaviors'][0])).toBe(false);
});

it('drills into IMITATE ratings, ranks three scored behaviors and filters timeline evidence', async () => {
  const page = new ReviewPageComponent({snapshot:{paramMap:{get:()=> 'sample'}}} as never, {} as never,new PolicyReviewService());
  await page.ngOnInit();
  expect(page.bars.map(b=>b['score'])).toEqual([4.5,2.5,3]);
  expect(page.leaders.map(e=>e.behavior['score'])).toEqual([0,3,4]);
  page.rankOrder='desc';
  expect(page.leaders.map(e=>e.behavior['score'])).toEqual([5,5,4]);
  page.chooseBar(page.bars[1]);
  expect(page.bars.map(b=>b['score'])).toEqual([5,0]);
  page.timelineArea='2';
  page.timelineBehavior='4';
  expect(page.timeline.map(e=>e.row['turn'])).toEqual([4]);
  vi.stubGlobal('document', {getElementById: () => null});
  page.chooseBar(page.bars[1]);
  expect(page.selectedBehavior?.['score']).toBe(0);
  const event = page.timeline[0];
  page.jump(event.row, event.links[0].area, event.links[0].behavior);
  expect(page.rowHighlighted(event.row)).toBe(true);
  expect(page.selectedEvidence).toEqual([event.row]);
  page.includeUnrated=true;
  expect(page.timeline.map(e=>e.row['turn'])).toEqual([0,2,4,6]);
  expect(page.overall['score']).toBe(10/3);
});
