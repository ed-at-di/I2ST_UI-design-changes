import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const sourcePath = new URL('../src/app/core/chat/v5-case-contract.ts', import.meta.url);
const source = fs.readFileSync(sourcePath, 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
  fileName: sourcePath.pathname,
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(compiled.outputText).toString('base64')}`;
const contract = await import(moduleUrl);

const stages = [
  {
    id: 'stage-1', name: 'Report', chatbotRole: 'Complainant', chatbotRoleOther: '', chatbotBehaviorNotes: '',
    personaStyle: 'Frustrated Skeptic', personaStyleOther: '', personaEmotionalState: 'Frustrated', personaEmotionalStateOther: '',
    personaTrustLevel: 'Low trust', personaTrustLevelOther: '', personaCommunicationStyle: 'Direct and brief',
    personaCommunicationStyleOther: '', personaPrimaryConcern: 'Being dismissed', personaPrimaryConcernOther: '', personaNotes: '',
  },
  {
    id: 'stage-2', name: 'Observation', chatbotRole: 'Witness', chatbotRoleOther: '', chatbotBehaviorNotes: '',
    personaStyle: 'Cautious witness', personaStyleOther: '', personaEmotionalState: 'Guarded', personaEmotionalStateOther: '',
    personaTrustLevel: 'Cautiously cooperative', personaTrustLevelOther: '', personaCommunicationStyle: 'Hesitant and careful',
    personaCommunicationStyleOther: '', personaPrimaryConcern: 'Fair process', personaPrimaryConcernOther: '', personaNotes: '',
  },
];

const authored = contract.withV5StageContract({
  id: 'front-1',
  title: 'Scheduling concern',
  caseBible: { shared_scene: { location: 'Operations office' } },
  caseBibleValidation: { validation_status: 'accepted', issues: [] },
  preview: { operatingContext: 'Military - Army', serviceBranch: 'United States Army' },
  authoring: { authoring: { chatbotRole: 'Complainant', stageCount: 2, stages } },
}, stages);

contract.assertAcceptedV5Scenario(authored);
assert.deepEqual(authored.v5Stages.map((item) => item.roleKey), ['complainant', 'witness']);
assert.equal(authored.rolePersonas.witness.style, 'Cautious witness');

const firstPayload = contract.firstV5SessionPayload(authored);
assert.equal(firstPayload.caseLifecycleRole, 'complainant');
assert.equal(firstPayload.persistCaseLifecycle, true);
assert.equal(firstPayload.scenarioExpansion, 'off');
assert.equal(firstPayload.scenario.caseBible.shared_scene.location, 'Operations office');

const ready = {
  session_id: 'session-1',
  case_lifecycle: { case_id: 'case-1' },
  case_readiness: { ready: true },
  scenario_packet: {
    id: 'front-1',
    caseBible: authored.caseBible,
    caseBibleValidation: authored.caseBibleValidation,
  },
};
contract.assertReadyV5Session(ready);
assert.equal(contract.caseIdFromV5(ready), 'case-1');

const nextPayload = contract.nextV5SessionPayload('case-1', authored.v5Stages[1], authored.rolePersonas);
assert.equal(nextPayload.caseId, 'case-1');
assert.equal(nextPayload.caseLifecycleRole, 'witness');
assert.equal(nextPayload.rolePersona.primary_concern, 'Fair process');

assert.deepEqual(contract.v5TurnPayload({ caseId: 'case-1', roleKey: 'witness' }, '  Tell me more.  '), {
  message: 'Tell me more.',
  caseId: 'case-1',
  caseLifecycleRole: 'witness',
  persistCaseLifecycle: true,
});

const safe = contract.safeScenarioForBrowser(authored);
assert.equal('caseBible' in safe, false);
assert.equal(safe.authoring.payload.chatbotRole, 'Complainant');
assert.equal(safe.v5Stages.length, 2);
assert.equal(JSON.stringify(safe).includes('Operations office'), false);
assert.equal(safe.preview.operatingContext, 'Military - Army');
assert.equal(safe.preview.serviceBranch, 'United States Army');

assert.throws(
  () => contract.assertAcceptedV5Scenario({
    id: 'thin',
    caseBibleValidation: {
      validation_status: 'rejected',
      issues: [
        'missing scene location',
        { message: 'witness memory is incomplete' },
        'subject chronology conflicts',
        'unused fourth detail',
      ],
    },
  }),
  /4 preparation checks need attention: missing scene location; witness memory is incomplete; subject chronology conflicts \(\+1 more\)/,
);
assert.throws(
  () => contract.buildV5Stages([{ ...stages[0], chatbotRole: 'Mediator' }]),
  /not supported/,
);
console.log('v5 UI case contract: 20 assertions passed');
