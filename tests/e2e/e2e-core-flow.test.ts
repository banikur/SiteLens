import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import express from 'express';
import cookieParser from 'cookie-parser';
import { ensureTestDatabaseSchema, TEST_DATABASE_URL } from '../helpers/setup-test-db.ts';

process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';

import { getDb, closeDb } from '../../src/server/db/index.ts';
import {
  auditLogs,
  baselineSnapshots,
  checklistTemplates,
  correctiveActions,
  evidenceAttachments,
  inspectionAttempts,
  inspections,
  inspectionSchedules,
  plannedCurveOverrides,
  projects,
  roleAssignments,
  sessions,
  users,
  variationOrders,
  workNodes,
  workStages,
  workWorkflows,
} from '../../src/server/db/schema.ts';
import { attachSessionUser } from '../../src/server/auth/middleware.ts';
import { hashSecret, hashSessionToken } from '../../src/server/auth/crypto.ts';
import { seedLegacyRoleAssignments } from '../../src/server/auth/rbac.ts';
import { apiRouter } from '../../src/server/routes/api.ts';

function createTestApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());
  app.use(attachSessionUser);
  app.use('/api', apiRouter);
  return app;
}

const PRJ_ID = '11111111-1111-4111-8111-111111111111';
const TMPL_ID = '22222222-2222-4222-8222-222222222222';

const USER_PMO_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_ENG_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_INSP_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const USER_QA_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const TOKEN_PMO = 'token-e2e-pmo-12345678901234567890123';
const TOKEN_ENG = 'token-e2e-eng-12345678901234567890123';
const TOKEN_INSP = 'token-e2e-insp-1234567890123456789012';
const TOKEN_QA = 'token-e2e-qa-123456789012345678901234';

let server: http.Server;
let baseUrl: string;

async function seedTestData() {
  const db = getDb();
  if (!db) throw new Error('Database not connected');

  await db.delete(evidenceAttachments);
  await db.delete(inspectionAttempts);
  await db.delete(workStages);
  await db.delete(workWorkflows);
  await db.delete(variationOrders);
  await db.delete(baselineSnapshots);
  await db.delete(plannedCurveOverrides);
  await db.delete(workNodes);
  await db.delete(correctiveActions);
  await db.delete(inspections);
  await db.delete(inspectionSchedules);
  await db.delete(checklistTemplates);
  await db.delete(auditLogs);
  await db.delete(roleAssignments);
  await db.delete(sessions);
  await db.delete(users);
  await db.delete(projects);

  await db.insert(projects).values({
    id: PRJ_ID,
    code: 'PRJ-E2E',
    name: 'E2E Core Flow Project',
    client: 'E2E Client',
    location: 'Jakarta',
    status: 'active',
    zones: [{ id: 'z1', name: 'Zone 1', description: 'Main Zone', safetyLevel: 'Standard' }],
    leadManager: 'PMO Director',
  });

  const pwHash = await hashSecret('password123');
  await db.insert(users).values([
    {
      id: USER_PMO_ID,
      username: 'e2e_pmo',
      name: 'E2E PMO',
      email: 'pmo@e2e.test',
      passwordHash: pwHash,
      role: 'Project Director & Tenant Admin',
      title: 'PMO',
      assignedProjects: [],
      isActive: true,
    },
    {
      id: USER_ENG_ID,
      username: 'e2e_eng',
      name: 'E2E Site Engineer',
      email: 'eng@e2e.test',
      passwordHash: pwHash,
      role: 'Project / Site Engineer',
      title: 'Site Engineer',
      assignedProjects: [PRJ_ID],
      isActive: true,
    },
    {
      id: USER_INSP_ID,
      username: 'e2e_insp',
      name: 'E2E Field Inspector',
      email: 'insp@e2e.test',
      passwordHash: pwHash,
      role: 'Field / QC Inspector',
      title: 'QC Inspector',
      assignedProjects: [PRJ_ID],
      isActive: true,
    },
    {
      id: USER_QA_ID,
      username: 'e2e_qa',
      name: 'E2E QA Lead',
      email: 'qa@e2e.test',
      passwordHash: pwHash,
      role: 'QA/QC Lead / Owner Inspector',
      title: 'QA/QC Lead',
      assignedProjects: [PRJ_ID],
      isActive: true,
    },
  ]);

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.insert(sessions).values([
    { id: hashSessionToken(TOKEN_PMO), userId: USER_PMO_ID, expiresAt },
    { id: hashSessionToken(TOKEN_ENG), userId: USER_ENG_ID, expiresAt },
    { id: hashSessionToken(TOKEN_INSP), userId: USER_INSP_ID, expiresAt },
    { id: hashSessionToken(TOKEN_QA), userId: USER_QA_ID, expiresAt },
  ]);

  await db.insert(checklistTemplates).values({
    id: TMPL_ID,
    title: 'Concrete Pouring Master Checklist',
    category: 'Civil & Structural',
    description: 'Strict master checklist for concrete pour stage',
    isMasterTemplate: true,
    projectId: null,
    authorName: 'E2E PMO',
    authorRole: 'Project Director & Tenant Admin',
    sections: [
      {
        id: 'sec-rebar',
        title: 'Pre-Pour Checks',
        fields: [
          { id: 'f-rebar-ok', label: 'Rebar spacing verified', type: 'pass_fail', required: true },
          { id: 'f-slump-mm', label: 'Slump test (mm)', type: 'number', required: true },
        ],
      },
    ],
  });

  await seedLegacyRoleAssignments();
}

async function req(method: string, path: string, token?: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (token) headers['Cookie'] = `sitelens_session=${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = {};
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, body: json };
}

test('E2E Smoke - Setup -> WBS -> RFI -> Dynamic Checklist -> CAPA 99% Lockout -> Four-Eyes -> S-Curve', async (t) => {
  await ensureTestDatabaseSchema();
  await seedTestData();

  const app = createTestApp();
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as any;
  baseUrl = `http://127.0.0.1:${addr.port}`;

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDb();
  });

  let nodeId = '';
  let stageId = '';
  let capaId = '';

  await t.test('1. WBS Node & Strict Master Template Stage creation', async () => {
    const start = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    const end = new Date().toISOString().slice(0, 10);

    const nodeRes = await req('POST', `/api/projects/${PRJ_ID}/wbs/nodes`, TOKEN_PMO, {
      wbsCode: '1.0',
      name: 'Footing Concrete Pour',
      weightPercent: 100,
      plannedStartDate: start,
      plannedEndDate: end,
    });
    assert.equal(nodeRes.status, 201);
    nodeId = nodeRes.body.node.id;

    // Creating stage without templateId must fail (400)
    const missingTplRes = await req('POST', `/api/projects/${PRJ_ID}/wbs/nodes/${nodeId}/stages`, TOKEN_PMO, {
      name: 'Pre-Pour Hold Point',
      stageType: 'hold',
    });
    assert.equal(missingTplRes.status, 400);

    // Creating stage with valid templateId snapshots checklistSchema
    const stageRes = await req('POST', `/api/projects/${PRJ_ID}/wbs/nodes/${nodeId}/stages`, TOKEN_PMO, {
      name: 'Pre-Pour Hold Point',
      stageType: 'hold',
      templateId: TMPL_ID,
    });
    assert.equal(stageRes.status, 201);
    stageId = stageRes.body.stage.id;
    assert.equal(stageRes.body.stage.templateId, TMPL_ID);
    assert.equal(stageRes.body.stage.checklistSchema.length, 1);
  });

  await t.test('2. RFI Request & Dynamic Checklist Submit validation', async () => {
    const rfiRes = await req('POST', `/api/stages/${stageId}/request`, TOKEN_ENG, {});
    assert.equal(rfiRes.status, 201);
    assert.equal(rfiRes.body.stage.status, 'requested');
    assert.equal(rfiRes.body.attempt.status, 'requested');

    // Missing required checklist answers -> 400
    const badSubmit = await req('POST', `/api/stages/${stageId}/submit`, TOKEN_INSP, {
      answers: { 'f-rebar-ok': 'PASS' }, // missing required f-slump-mm
      signatureCanvasUrl: 'data:image/png;base64,sig123',
    });
    assert.equal(badSubmit.status, 400);

    // Valid answers -> succeeds
    const goodSubmit = await req('POST', `/api/stages/${stageId}/submit`, TOKEN_INSP, {
      answers: { 'f-rebar-ok': 'PASS', 'f-slump-mm': 100 },
      signatureCanvasUrl: 'data:image/png;base64,sig123',
    });
    assert.ok(goodSubmit.status === 200 || goodSubmit.status === 201);
    assert.equal(goodSubmit.body.stage.status, 'submitted');
  });

  await t.test('3. Four-Eyes Approval & CAPA 99% Lockout on S-Curve', async () => {
    // Raise open critical CAPA linked to WBS node
    const capaRes = await req('POST', '/api/actions', TOKEN_INSP, {
      projectId: PRJ_ID,
      nodeId,
      fieldLabel: 'Rebar Cover Defect',
      issueDescription: 'Insufficient concrete cover at west edge',
      severity: 'critical',
      assignedToName: 'Subcon A',
      assignedToRole: 'Action Owner / Subcontractor',
    });
    assert.equal(capaRes.status, 201);
    capaId = capaRes.body.action.id;

    // Self-approval by submitter (Inspector) or requester (Engineer) blocked (403)
    const inspApprove = await req('POST', `/api/stages/${stageId}/review`, TOKEN_INSP, {
      decision: 'approved',
    });
    assert.equal(inspApprove.status, 403);

    const engApprove = await req('POST', `/api/stages/${stageId}/review`, TOKEN_ENG, {
      decision: 'approved',
    });
    assert.equal(engApprove.status, 403);

    // Independent QA/QC Lead approves
    const qaApprove = await req('POST', `/api/stages/${stageId}/review`, TOKEN_QA, {
      decision: 'approved',
    });
    assert.equal(qaApprove.status, 200);
    assert.equal(qaApprove.body.stage.status, 'approved');

    // S-Curve should be capped at 99% while critical CAPA is OPEN
    const scurveLocked = await req('GET', `/api/projects/${PRJ_ID}/scurve`, TOKEN_QA);
    assert.equal(scurveLocked.status, 200);
    assert.equal(scurveLocked.body.scurve.currentVerifiedPercent, 99);

    // Close the CAPA -> S-Curve unlocks to 100%
    const closeCapa = await req('PATCH', `/api/actions/${capaId}`, TOKEN_QA, {
      status: 'CLOSED',
      resolutionNotes: 'Spacers reinstalled and verified',
    });
    assert.equal(closeCapa.status, 200);

    const scurveUnlocked = await req('GET', `/api/projects/${PRJ_ID}/scurve`, TOKEN_QA);
    assert.equal(scurveUnlocked.status, 200);
    assert.equal(scurveUnlocked.body.scurve.currentVerifiedPercent, 100);
  });
});
