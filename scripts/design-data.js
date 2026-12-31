// Loaded before Angular only in the design configuration. Both HttpClient
// (withFetch) and the scenario services use this in-memory transport.
(() => {
  document.documentElement.dataset.designPreview = "true";
  const user = { id: 1, username: 'preview', previewStats: { completed: '12', duration: '14 min', weekly: '4' }, first_name: 'Alex', last_name: 'Morgan', is_enabled: true };
  let signedIn = true;
  const samples = [
    ['Watch rotation dispute', 'Jordan Lee', 'Complainant', 'Jordan reports an uneven distribution of overnight watches after a team change.'],
    ['Maintenance briefing', 'Sam Rivera', 'Witness', 'Sam attended a safety briefing where a colleague was repeatedly interrupted.'],
    ['Training opportunity', 'Casey Chen', 'Subject', 'Casey selected two team members for a course without posting the criteria.']
  ];
  const callsKey = 'design.calls';
  const calls = JSON.parse(sessionStorage.getItem(callsKey) || 'null') ?? samples.map(([title, name, role, text], i) => {
    const id = 'design-' + (i + 1);
    const roleKey = role.toLowerCase();
    const persona = { name, role };
    return {
      id, scenario_id: id, createdAt: new Date(Date.now() - i * 86400000).toISOString(),
      preview: { scenarioTitle: title, chatbotRole: role, personaDetails: 'Name: ' + name, sourceScenario: text },
      scenario: { scenario_id: id, title, role, persona, caseBible: {}, caseBibleValidation: { validation_status: 'accepted' },
        rolePersonas: { [roleKey]: persona }, v5Stages: [{ id, roleKey, roleLabel: role, persona }] }
    };
  });
  const edge = { id: 'watch', service_id: 'navy', occupation_family_id: 'operations' };
  const tables = { compatibility_edges: [edge], occupational_families: [{ id: 'operations', label: 'Operations' }] };
  const selection = { bundleId: edge.id, catalogVersion: 'preview' };
  for (const [table, key, label] of [
    ['settings','setting','Operations center'], ['activities','activity','Watch scheduling'],
    ['processes','process','Duty assignment'], ['pressures','pressure','Short staffing'], ['handoffs','handoff','Shift turnover']
  ]) {
    tables[table] = [{ id: key, label, service_id: 'navy' }];
    edge[key + '_ids'] = [key];
    selection[key + 'Id'] = key;
  }
  const catalog = {
    domainProfiles: [{ id: 'military-navy', label: 'U.S. Navy', short_description: 'Shipboard operations',
      service_branch: 'Navy', setting_types: ['Operations center'], activity_types: ['Watch scheduling'], process_terms: ['Duty assignment'] }],
    scenarioBuilder: { version: 'navy-catalog-v1', catalogVersion: 'preview', profileIds: ['military-navy'], tables }
  };
  function sourceFor(input) {
    return samples.find((_, i) => input.curriculumScenarioId === 'lesson-' + i) || samples[0];
  }

  function practicePoints(input) {
    const source = sourceFor(input);
    const factors = input.scenarioFactors?.join(', ') || source[0];
    const context = [input.scenarioComplexities?.join(', '), input.otherDetails].filter(Boolean).join('. ');
    const skills = input.kpas?.length ? input.kpas : [{ title: input.kpaTitle || 'Active listening' }];
    const prompts = [
      ['The speaker pauses after describing the concern.', 'Summarize what you heard and invite a correction.', 'The speaker confirms the summary or adds a missing detail.'],
      ['The speaker seems unsure about sharing names.', 'Acknowledge the hesitation and ask what would make it easier to continue.', 'The speaker names a concern or sets a boundary.'],
      ['The sequence of events is unclear.', 'Ask what happened immediately before and after the event.', 'The account distinguishes direct observations from assumptions.'],
      ['Two descriptions of the same event differ.', 'Describe the difference neutrally and ask for clarification.', 'The speaker explains the discrepancy or identifies what remains uncertain.'],
      ['The speaker asks what happens next.', 'Explain the next step and check what the speaker understood.', 'The speaker can describe the next step in their own words.'],
      ['The interview is ending.', 'Ask what else the speaker wants documented.', 'The speaker adds a final detail or confirms the account is complete.']
    ];
    const offset = input.decisionPoints?.[0]?.cue?.includes(prompts[0][0]) ? 3 : 0;
    return Array.from({ length: Math.min(6, Math.max(3, skills.length)) }, (_, i) => {
      const skill = skills[i % skills.length];
      const [cue, action, consequence] = prompts[(i + offset) % prompts.length];
      const focus = skill.behaviors?.[0]?.title;
      return {
        cue: [i === 0 && input.mode === 'existing' ? source[3] : '', cue,
          i === 0 ? 'Focus: ' + factors : '', i === 1 ? context : ''].filter(Boolean).join(' ').slice(0, 4000),
        learnerBehavior: [skill.title + ': ' + action, i === 0 ? input.performanceObjective : ''].filter(Boolean).join(' ').slice(0, 4000),
        consequence: focus ? focus + ': ' + consequence : consequence
      };
    });
  }

  const replies = ['It started last week, just after the schedule changed.', 'I raised it with my supervisor on Friday.', 'I would like the team to understand how decisions are made.'];
  const cases = JSON.parse(sessionStorage.getItem('design.cases') || '[]');
  const previous = JSON.parse(sessionStorage.getItem('design.practiceCase') || 'null');
  if (!cases.length && previous) cases.push(previous);
  let practice = cases.at(-1);
  function savePractice() {
    if (!cases.includes(practice)) cases.push(practice);
    sessionStorage.setItem('design.cases', JSON.stringify(cases));
    sessionStorage.removeItem('design.practiceCase');
  }
  function mood(turn) {
    const trust = Math.min(.85, .35 + turn * .12);
    return { emotionState: { joy: .12, trust, fear: .25, surprise: .14, sadness: .18, disgust: .06, anger: .13, anticipation: .28 },
      dominantEmotion: 'trust', avatarExpression: { emotion: 'trust', intensity: trust, reason: 'dominant', intensityHeld: false } };
  }
  const skills = ['Active listening', 'Rapport', 'Clarifying questions'];
  const actions = ['Summarizes the account', 'Acknowledges concerns', 'Checks the sequence of events'];
  const anchors = [1,2,3,4,5].map(rate => ({ rate, description: ['Missed', 'Emerging', 'Developing', 'Consistent', 'Exemplary'][rate-1] }));
  // Fixed example with exact citations. Never infer a real learner's performance.
  function sampleReview() {
    const dialogue = [
      ['avatar','I tried to flag an issue during the safety briefing, but I kept getting cut off.'],
      ['trainee','What happened when you raised the issue?'],
      ['avatar','Pat interrupted me twice. I felt embarrassed in front of the team.'],
      ['trainee','That sounds frustrating. What happened after the briefing?'],
      ['avatar','I went back to my station. Who else will hear about this?'],
      ['trainee','Before we finish, let me check my notes. Pat interrupted twice, and you went back to your station. Did I get that right?'],
      ['avatar','Yes, that’s right.']
    ];
    const rows = dialogue.map(([speaker,text],turn)=>({stage_id:'briefing',turn,speaker,text}));
    const result = review({id:'sample',scenario:{title:'Maintenance briefing'},stages:[{stage_id:'briefing',role_key:'Witness',rows}]});
    function criterion(id,title,score,status,turn,feedback) {
      const row = rows[turn];
      return { id,title,score,maximum:5,status,feedback,rate_anchors:anchors,
        evidence:row ? [{stage_id:row.stage_id,turn,speaker:row.speaker,quote:row.text}] : [] };
    }
    const met = 'demonstrated';
    const groups = [
      [1,'Active listening',4.5,[
        criterion(1,'Acknowledges the speaker’s feelings',4,met,3,'You recognized the frustration before asking about the timeline. Pause to check whether “frustrating” captures how the witness felt.'),
        criterion(2,'Checks understanding',5,met,5,'You summarized both details and asked the witness to confirm your account.')]],
      [2,'Rapport and trust',2.5,[
        criterion(3,'Invites an open account',5,met,1,'Your question invited the witness to explain the incident in their own words.'),
        criterion(4,'Addresses confidentiality concerns',0,'not_demonstrated',4,'The witness asked who would hear the information. You moved to your notes. Acknowledge the question and explain what you can verify about information sharing before continuing.')]],
      [3,'Clarifying questions',3,[
        criterion(5,'Establishes the sequence of events',3,met,3,'You asked about the next event. Ask when the second interruption occurred to fill the gap in the timeline.'),
        criterion(6,'Resolves conflicting accounts',null,'insufficient_opportunity',null,'There was only one account to consider.')]]
    ];
    result.report.rubric_assessment = {status:'complete',rubric:{name:'IMITATE · Interview skills',has_weighted_kpas:false},
      overall:{score:10/3,maximum:5},evaluated_behavior_count:5,calculation:{overall_method:'Average of evaluated KPAs'},
      kpas:groups.map(([id,title,score,behaviors])=>({id,title,score,maximum:5,behaviors}))};
    return result;
  }
  function review(item) {
    const rows = item.stages.flatMap(stage => stage.rows).filter(row => row.speaker === 'trainee');
    const evidence = rows.map(({stage_id, turn, speaker, text}) => ({ stage_id, turn, speaker, quote: text }));
    const selected = item.skills?.length ? item.skills : skills.map((title,i) => ({ id:i+1, title }));
    const kpas = selected.map(({id,title,behaviors},i) => {
      const score = [4,3,5][i%3];
      const entries = behaviors?.length ? behaviors : [{ id:i+1, title:actions[i%3] }];
      return { id, title, score, maximum:5, behaviors: entries.map((b,j) => ({
        ...b, score, maximum:5, rate_anchors:anchors, status:'complete',
        evidence:evidence.length ? [evidence[(i+j)%evidence.length]] : [],
        rationale:'Illustrative rating for design review only.'
      })) };
    });
    return { report_id:item.id, report: {
      scenario:item.scenario, analysis_status:'Sample feedback', transcript:{ stages:item.stages },
      rubric_assessment:{ status:'complete', rubric:{ name:'Sample interview skills', has_weighted_kpas:false },
        overall:{ score:kpas.reduce((n,k)=>n+k.score,0)/kpas.length, maximum:5 }, kpas,
        evaluated_behavior_count:kpas.flatMap(k=>k.behaviors).length,
        calculation:{ overall_method:'Illustrative scores only. The preview does not evaluate performance.' } },
      policy_analysis:{ status:'complete', summary:'Practice distinguishing direct observations from secondhand information.',
        learner_priorities:[{label:'Next practice', title:'Clarify the timeline', text:'Ask what changed before and after the event.'}],
        facets:[{ status:'Explore',title:'Firsthand knowledge',summary:'Separate observations from interpretations.',boundary:'Sample guidance only.' }],
        questions:[{ status:'Open',title:'What did the speaker observe directly?',short_answer:'Check the order of events.',
          synthesis:{ policy_meaning:'Keep observations and assumptions separate.',case_application:item.scenario.title,
            trainee_action:'Ask for one concrete example.',guardrail:'Avoid drawing conclusions about intent.' },
          evidence:evidence.slice(0,2),source_ids:['sample'] }],
        source_register:[{id:'sample',title:'Fictional interview guide',source_ref:'Practice example',source_excerpt:'Ask for a specific observation.',doc_id:'DEMO',source_page:1}] },
      system_limits:{ Preview:'Scripted responses and example scores only.', Storage:'Practice transcripts stay in this browser tab.' }
    }};
  }
  function prepare(input, builder) {
    let scenario = input.scenario;
    if (builder) {
      const v5Stages = input.personas.map((persona, i) => {
        const roleLabel = input.evaluation.roles[i];
        const roleKey = /witness|observer|collateral/i.test(roleLabel) ? 'witness'
          : /subject|respondent|direct manager|complaint is about/i.test(roleLabel) ? 'subject' : 'complainant';
        return { id: 'stage-' + i, roleLabel, roleKey, persona };
      });
      scenario = { ...scenario, scenario_id: 'preview-' + input.launchKey, v5Stages,
        rolePersonas: Object.fromEntries(v5Stages.map(s => [s.roleKey, s.persona])),
        caseBible: {}, caseBibleValidation: { validation_status: 'accepted' } };
    }
    if (scenario) {
      practice = { id: crypto.randomUUID(), scenario, stages: [], skills: input.evaluation?.kpas };
      if (builder) saveCall(scenario.scenario_id, { scenario, preview: { scenarioTitle:scenario.title,
        chatbotRole:scenario.v5Stages[0].roleLabel, sourceScenario:scenario.summary } });
    } else practice = cases.find(c => c.id === input.caseId);
    if (!practice) return Response.json({ detail:'Please start this call again.' }, {status:404});
    const stage = practice?.scenario.v5Stages.find(s => !input.caseLifecycleStageId || s.id === input.caseLifecycleStageId);
    if (!stage || (input.caseId && input.caseId !== practice.id)) return Response.json({ detail: 'Reopen the practice call.' }, { status: 404 });
    const avatar = { complainant: 'Thanks for meeting with me. I want to explain what happened.',
      witness: 'I can tell you what I saw that day.', subject: 'I understand you have questions. Where should we start?' }[stage.roleKey];
    const session_id = crypto.randomUUID();
    practice.stages.push({ session_id, stage_id: stage.id, role_key: stage.roleKey,
      rows: [{ turn: 0, speaker: 'avatar', text: avatar, stage_id: stage.id }] });
    savePractice();
    const packet = { ...practice.scenario, role:stage.roleLabel, persona:stage.persona, avatar_name:stage.persona.name || stage.roleLabel };
    return Response.json({ preparation_id: session_id, status: 'ready', launchScenario: practice.scenario,
      result: { session_id, caseId: practice.id, case_readiness: { ready: true }, scenario_packet: packet, avatar, avatarMessageId:1, ...mood(0) } });
  }
  function saveCall(id, record) {
    const i = calls.findIndex(c => c.id === id);
    const saved = { createdAt:new Date().toISOString(), ...calls[i], ...record, id, scenario_id:record.scenario_id || calls[i]?.scenario_id || id };
    if (i < 0) calls.unshift(saved); else calls[i] = saved;
    sessionStorage.setItem(callsKey, JSON.stringify(calls));
    return saved;
  }
  const original = window.fetch.bind(window);
  window.fetch = async (input, options = {}) => {
    const url = new URL(input.url || input, location.href);
    if (url.origin !== location.origin) throw new Error('External requests are disabled in design mode.');
    if (!/^\/(chatbot|ui-api|imitate-api)(\/|$)/.test(url.pathname)) return original(input, options);
    const path = url.pathname.replace(/^\/[^/]+(\/user\/[^/]+)?/, '');
    const json = value => Response.json(value);
    switch (path) {
      case '/isLoggedIn': return json({ isLoggedIn: signedIn, userProfile: user });
      case '/login': signedIn = true; return json(user);
      case '/logout': signedIn = false; return json({});
      case '/csrf-token': return json({ csrfToken: 'preview' });
      case '/me': return json({ role: { key: 'instructor', displayName: 'Instructor' }, capabilities: ['session.use','scenario.author','review.read_own'] });
      case '/health': return json({ status: 'ok' });
      case '/catalog/ui': return json(catalog);
      case '/created-scenarios': return json(saveCall(crypto.randomUUID(), JSON.parse(options.body)));
      case '/scenarios/generate': {
        const input = JSON.parse(options.body);
        const base = input.scenario || input;
        const role = base.role || 'Complainant';
        return json({ ...base, role, persona:base.persona || {name:'Jordan Lee',role}, caseBible:{}, caseBibleValidation:{validation_status:'accepted'} });
      }
      case '/scenarios/source/non-curriculum': return json({ data: calls });
      case '/scenarios/source/curriculum': return json({ data: samples.map(([title,,,scenario_text], i) =>
        ({ title, scenario_text, curriculum_scenario_id: 'lesson-' + i })) });
      case '/scenarios/evaluation/building-blocks': return json({ sceneSelection: selection });
      case '/scenarios/evaluation/decision-map':
        return json({ decisionPoints: practicePoints(JSON.parse(options.body)) });
      case '/scenarios/evaluation/structure': {
        const { target } = JSON.parse(options.body);
        const values = { bundleId: 'Watch team operations', settingId: 'Operations center',
          activityId: 'Scheduling the overnight watch', processId: 'Assigning duties across the team',
          pressureId: 'Two team members are unavailable', handoffId: 'Briefing the incoming watch supervisor' };
        return json({ sceneSelection: selection, buildingBlockValues: target === 'all' ? values : { [target]: values[target] } });
      }
      case '/scenarios/evaluation/scenario': {
        const input = JSON.parse(options.body);
        const [title,,,text] = sourceFor(input);
        const blocks = Object.values(input.buildingBlockValues || {}).filter(Boolean);
        return json({ scenario: { id: 'preview-draft', title: input.mode === 'existing' ? title : blocks[0] || title,
          summary: [text, input.otherDetails].filter(Boolean).join(' '), publicFacts: blocks.length ? blocks : [text] } });
      }
      case '/scenarios/persona': {
        const { evaluation, stageIndex } = JSON.parse(options.body);
        const role = evaluation.roles?.[stageIndex] || 'Participant';
        return json({ persona: { traits: { style: 'Reserved', emotion: 'Concerned', trust: 'Cautious',
          communication: 'Direct', concern: 'Being heard fairly' }, behaviorNotes: 'Offer details when asked a neutral follow-up.',
          personaNotes: role + ' in ' + sourceFor(evaluation)[0], voicePresentation: stageIndex % 2 ? 'Male' : 'Female' } });
      }
      case '/get-rating-systems-lookup': return json([{ id: 1, name: 'Interview skills' }]);
      case '/kpa-lookup': return json({ data: skills.map((title,i) =>
        ({ id: i+1, rating_system_id: 1, title })) });
      case '/behavior-lookup': return json([{ id: 1, rating_system_id: 1, kpa_id: Number(url.searchParams.get('kpa_id')), title: actions[Number(url.searchParams.get('kpa_id'))-1] || 'Checks for understanding', rate_anchors:anchors }]);
      case '/scenarios/launch': return prepare(JSON.parse(options.body), true);
      case '/session-preparations': return prepare(JSON.parse(options.body), false);
      case '/reviews/sample': return json(sampleReview());
      case '/reviews/generate': return json({ report_id: JSON.parse(options.body).caseId });
    }
    if (path.startsWith('/created-scenarios/')) {
      const id = decodeURIComponent(path.split('/').pop());
      if (options.method === 'PUT') return json(saveCall(id, JSON.parse(options.body)));
      const index = calls.findIndex(c => c.id === id);
      const removed = index < 0 ? [] : calls.splice(index,1);
      const linked = cases.filter(c => c.scenario.scenario_id === removed[0]?.scenario_id);
      for (const item of linked) cases.splice(cases.indexOf(item),1);
      sessionStorage.setItem('design.cases',JSON.stringify(cases));
      sessionStorage.setItem(callsKey,JSON.stringify(calls));
      return json({ scenarioId:id, caseIds:linked.map(c=>c.id), sessionIds:linked.flatMap(c=>c.stages.map(s=>s.session_id)) });
    }
    if (path.startsWith('/reviews/')) {
      const item = cases.find(c => path === '/reviews/' + c.id);
      return item ? json(review(item)) : Response.json({ detail:'Start a practice call in this tab to create a new review.' }, {status:404});
    }
    const match = path.match(/^\/sessions\/([^/]+)(\/turns)?$/);
    if (match) {
      practice = cases.find(c => c.stages.some(s => s.session_id === match[1]));
      const stage = practice?.stages.find(s => s.session_id === match[1]);
      if (!stage) return Response.json({ detail: 'Practice session expired.' }, { status: 404 });
      if (options.method === 'DELETE') {
        stage.closed = true;
        savePractice();
        return json({});
      }
      if (stage.closed) return Response.json({ detail:'This practice call has ended.' }, {status:404});
      if (!match[2]) return json({ ...mood((stage.rows.length-1)/2), messages: stage.rows.map((r,i) => ({ id:i+1, ...mood(r.turn), message: r.text, message_type: r.speaker === 'trainee' ? 0 : 1 })) });
      const turn = (stage.rows.length + 1) / 2;
      const lines = /maintenance briefing/i.test(practice.scenario.title)
        ? ['I was trying to explain a safety concern during the briefing.', 'I remember being interrupted twice before I could finish.', 'I wanted the team to hear the full concern.'] : replies;
      const avatar = lines[(turn - 1) % lines.length];
      stage.rows.push({ turn, speaker: 'trainee', text: JSON.parse(options.body).message, stage_id: stage.stage_id },
        { turn, speaker: 'avatar', text: avatar, stage_id: stage.stage_id });
      savePractice();
      return json({ avatar, avatarMessageId:stage.rows.length, ...mood(turn) });
    }
    // Fail visibly for future API additions rather than claiming a save succeeded.
    return Response.json({ detail: 'No preview fixture for ' + path }, { status: 501 });
  };
  const badge = document.createElement('aside');
  badge.textContent = 'Design preview · Sample data · Simulated mic';
  badge.style.cssText = 'position:fixed;bottom:4px;left:4px;z-index:99999;pointer-events:none;background:#172338;color:white;border-radius:4px;padding:3px 7px;font:11px system-ui';
  document.body.append(badge);
})();
