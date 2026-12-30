import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const sourcePath = new URL('../src/app/core/scenario-domain.ts', import.meta.url);
const source = fs.readFileSync(sourcePath, 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
  fileName: sourcePath.pathname,
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(compiled.outputText).toString('base64')}`;
const {
  scenarioDomainView,
  supportsMilitaryKnowledgeV2,
  supportsScenarioKnowledgeCatalog,
} = await import(moduleUrl);

assert.equal(supportsMilitaryKnowledgeV2('military-navy'), true);
assert.equal(supportsMilitaryKnowledgeV2('military-army'), true);
assert.equal(supportsMilitaryKnowledgeV2('military-air-force'), false);
assert.equal(supportsMilitaryKnowledgeV2('general-workplace'), false);
for (const profileId of [
  'general-workplace',
  'military-service',
  'va-civilian',
  'military-army',
  'military-navy',
  'military-marine-corps',
  'military-air-force',
  'military-space-force',
  'military-coast-guard',
]) {
  assert.equal(supportsScenarioKnowledgeCatalog(profileId), true, profileId);
}
assert.equal(supportsScenarioKnowledgeCatalog('unknown-profile'), false);

const military = scenarioDomainView({
  domainProfile: {
    id: 'military-army',
    label: 'Military - Army',
    service_branch: 'United States Army',
    knowledge_version: 'i2st_military_domain_knowledge_v1',
  },
  domainContext: {
    organization: 'a fictional sustainment battalion',
    organizational_unit: 'maintenance company',
    setting: 'motor pool maintenance bay',
    work_activity: 'equipment recovery',
    institutional_process: 'after-action review',
    participant_positions: {
      complainant: 'recovery vehicle operator',
      witness: 'maintenance control clerk',
      subject: 'section supervisor',
    },
    participant_identities: {
      complainant: { display_name: 'Jordan Blake', rank_title: 'Specialist', pay_grade: 'E-4', duty_position: 'recovery vehicle operator' },
      witness: { display_name: 'Casey Morgan', rank_title: 'Sergeant', pay_grade: 'E-5', duty_position: 'maintenance control clerk' },
      subject: { display_name: 'Taylor Reed', rank_title: 'Staff Sergeant', pay_grade: 'E-6', duty_position: 'section supervisor' },
    },
    terminology: ['motor pool', 'after-action review'],
  },
  preview: {
    setting: 'maintenance bay beside the unit dispatch desk',
    deadline: 'vehicle status due by 1100',
  },
});

assert.deepEqual(military, {
  profileId: 'military-army',
  operatingContext: 'Military - Army',
  serviceBranch: 'United States Army',
  organization: 'a fictional sustainment battalion',
  organizationalUnit: 'maintenance company',
  setting: 'maintenance bay beside the unit dispatch desk',
  workActivity: 'equipment recovery',
  institutionalProcess: 'after-action review',
  operationalNeed: 'vehicle status due by 1100',
  knowledgeVersion: 'i2st_military_domain_knowledge_v1',
  participants: [
    {
      role: 'Complainant',
      displayName: 'Jordan Blake',
      rankTitle: 'Specialist',
      payGrade: 'E-4',
      dutyPosition: 'recovery vehicle operator',
      position: 'recovery vehicle operator',
    },
    {
      role: 'Witness',
      displayName: 'Casey Morgan',
      rankTitle: 'Sergeant',
      payGrade: 'E-5',
      dutyPosition: 'maintenance control clerk',
      position: 'maintenance control clerk',
    },
    {
      role: 'Subject',
      displayName: 'Taylor Reed',
      rankTitle: 'Staff Sergeant',
      payGrade: 'E-6',
      dutyPosition: 'section supervisor',
      position: 'section supervisor',
    },
  ],
  terminology: ['motor pool', 'after-action review'],
});

const general = scenarioDomainView({
  authoring: {
    payload: {
      domainProfileId: 'general-workplace',
      domainProfile: { id: 'general-workplace', label: 'General workplace' },
    },
  },
});

assert.equal(general.profileId, 'general-workplace');
assert.equal(general.operatingContext, 'General workplace');
assert.equal(general.serviceBranch, '');

console.log('scenario domain projection: rich domain and identity assertions passed');
