// Loaded before Angular only in the design configuration. Both HttpClient
// (withFetch) and the scenario services use this in-memory transport.
(() => {
  const user = { id: 1, username: 'preview', first_name: 'Alex', last_name: 'Morgan', is_enabled: true };
  let signedIn = true;
  const samples = [
    ['Watch rotation dispute', 'Jordan Lee', 'Complainant', 'Jordan reports an uneven distribution of overnight watches after a team change.'],
    ['Maintenance briefing', 'Sam Rivera', 'Witness', 'Sam attended a safety briefing where a colleague was repeatedly interrupted.'],
    ['Training opportunity', 'Casey Chen', 'Subject', 'Casey selected two team members for a course without posting the criteria.']
  ];
  const calls = samples.map(([title, name, role, text], i) => {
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
  const replies = ['It started last week, just after the schedule changed.', 'I raised it with my supervisor on Friday.', 'I would like the team to understand how decisions are made.'];
  let turn = 0;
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
      case '/scenarios/source/non-curriculum': return json({ data: calls });
      case '/scenarios/source/curriculum': return json({ data: samples.map(([title,,,scenario_text], i) =>
        ({ title, scenario_text, curriculum_scenario_id: 'lesson-' + i })) });
      case '/scenarios/evaluation/building-blocks': return json({ sceneSelection: selection });
      case '/get-rating-systems-lookup': return json([{ id: 1, name: 'Interview skills' }]);
      case '/kpa-lookup': return json({ data: ['Active listening','Rapport','Clarifying questions'].map((title,i) =>
        ({ id: i+1, rating_system_id: 1, title })) });
      case '/behavior-lookup': return json([{ id: 1, rating_system_id: 1, kpa_id: Number(url.searchParams.get('kpa_id')), title: 'Checks for understanding' }]);
      case '/session-preparations': {
        const { scenario } = JSON.parse(options.body);
        turn = 0;
        return json({ preparation_id: 'preview', status: 'ready', result: { session_id: 'demo', caseId: 'preview',
          case_readiness: { ready: true }, scenario_packet: scenario, avatar: 'Thanks for taking the time to talk with me.' } });
      }
      case '/sessions/demo/turns': return json({ avatar: replies[turn++ % replies.length] });
      case '/sessions/demo': if (options.method === 'DELETE') return json({}); break;
    }
    return Response.json({ detail: 'This action is unavailable in the local design preview.' }, { status: 501 });
  };
  const badge = document.createElement('aside');
  badge.textContent = 'Design preview · Sample data';
  badge.style.cssText = 'position:fixed;bottom:4px;left:4px;z-index:99999;pointer-events:none;background:#172338;color:white;border-radius:4px;padding:3px 7px;font:11px system-ui';
  document.body.append(badge);
})();
