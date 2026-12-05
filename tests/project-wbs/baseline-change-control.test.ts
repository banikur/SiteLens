import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import express from 'express';
import cookieParser from 'cookie-parser';
import { eq } from 'drizzle-orm';
import { ensureTestDatabaseSchema, TEST_DATABASE_URL } from '../helpers/setup-test-db.ts';

process.env.DATABASE_URL = TEST_DATABASE_URL;

import { getDb, closeDb } from '../../src/server/db/index.ts';
import {
  auditLogs,
  baselineSnapshots,
  correctiveActions,
  evidenceAttachments,
  inspectionAttempts,
  inspections,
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
import { projectControlRouter } from '../../src/server/routes/projectControl.ts';

function createTestApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());
  app.use(attachSessionUser);
  app.use('/api', projectControlRouter);
  return app;
}

const PRJ_A_ID = '11111111-1111-4111-8111-111111111111';
const PRJ_B_ID = '22222222-2222-4222-8222-222222222222';

const USER_ENG_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_INSP_A_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_ENG_B_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const USER_PMO_1_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const USER_PMO_2_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const TOKEN_ENG_A = 'token-eng-a-123456789012345678901234567890';
const TOKEN_INSP_A = 'token-insp-a-123456789012345678901234567890';
const TOKEN_ENG_B = 'token-eng-b-123456789012345678901234567890';
const TOKEN_PMO_1 = 'token-pmo-1-123456789012345678901234567890';
const TOKEN_PMO_2 = 'token-pmo-2-123456789012345678901234567890';

const NODE_A_ID = 'a1111111-1111-4111-8111-111111111111';
const NODE_B_ID = 'b1111111-1111-4111-8111-111111111111';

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
  await db.delete(workNodes);
  await db.delete(correctiveActions);
  await db.delete(inspections);
  await db.delete(auditLogs);
  await db.delete(roleAssignments);
  await db.delete(sessions);
  await db.delete(users);
  await db.delete(projects);

  await db.insert(projects).values([
    {
      id: PRJ_A_ID,
      code: 'PRJ-CTRL-A',
      name: 'Control Project Alpha',
      client: 'Client Alpha',
      location: 'Site A',
      status: 'active',
      zones: [{ id: 'z1', name: 'Zone A1', description: 'Zone A1', safetyLevel: 'Standard' }],
      leadManager: 'PMO 1',
    },
    {
      id: PRJ_B_ID,
      code: 'PRJ-CTRL-B',
      name: 'Control Project Beta',
      client: 'Client Beta',
      location: 'Site B',
      status: 'active',
      zones: [{ id: 'z2', name: 'Zone B1', description: 'Zone B1', safetyLevel: 'Standard' }],
      leadManager: 'PMO 1',
    },
  ]);

  const pwHash = await hashSecret('password123');

  await db.insert(users).values([
    {
      id: USER_ENG_A_ID,
      username: 'eng_a',
      name: 'Site Engineer A',
      email: 'eng_a@test.com',
      passwordHash: pwHash,
      role: 'Project / Site Engineer',
      title: 'Site Engineer',
      assignedProjects: [PRJ_A_ID],
      isActive: true,
    },
    {
      id: USER_INSP_A_ID,
      username: 'insp_a',
      name: 'Field Inspector A',
      email: 'insp_a@test.com',
      passwordHash: pwHash,
      role: 'Field / QC Inspector',
      title: 'Field Inspector',
      assignedProjects: [PRJ_A_ID],
      isActive: true,
    },
    {
      id: USER_ENG_B_ID,
      username: 'eng_b',
      name: 'Site Engineer B',
      email: 'eng_b@test.com',
      passwordHash: pwHash,
      role: 'Project / Site Engineer',
      title: 'Site Engineer',
      assignedProjects: [PRJ_B_ID],
      isActive: true,
    },
    {
      id: USER_PMO_1_ID,
      username: 'pmo_1',
      name: 'PMO Director 1',
      email: 'pmo_1@test.com',
      passwordHash: pwHash,
      role: 'Project Director & Tenant Admin',
      title: 'Project Director',
      assignedProjects: [],
      isActive: true,
    },
    {
      id: USER_PMO_2_ID,
      username: 'pmo_2',
      name: 'PMO Quality 2',
      email: 'pmo_2@test.com',
      passwordHash: pwHash,
      role: 'HSE / Quality Manager & Tenant Admin',
      title: 'Quality Manager',
      assignedProjects: [],
      isActive: true,
    },
  ]);

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.insert(sessions).values([
    { id: hashSessionToken(TOKEN_ENG_A), userId: USER_ENG_A_ID, expiresAt },
    { id: hashSessionToken(TOKEN_INSP_A), userId: USER_INSP_A_ID, expiresAt },
    { id: hashSessionToken(TOKEN_ENG_B), userId: USER_ENG_B_ID, expiresAt },
    { id: hashSessionToken(TOKEN_PMO_1), userId: USER_PMO_1_ID, expiresAt },
    { id: hashSessionToken(TOKEN_PMO_2), userId: USER_PMO_2_ID, expiresAt },
  ]);

  await db.insert(workNodes).values([
    {
      id: NODE_A_ID,
      projectId: PRJ_A_ID,
      wbsCode: '1.0',
      name: 'Pile Foundation A',
      weightPercent: '50.00',
      sortOrder: 1,
    },
    {
      id: NODE_B_ID,
      projectId: PRJ_B_ID,
      wbsCode: '1.0',
      name: 'Pile Foundation B',
      weightPercent: '100.00',
      sortOrder: 1,
    },
  ]);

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

test('HTTP Integration - Baseline Snapshots & Variation Orders Change Control', async (t) => {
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

  await t.test('1. Baseline Snapshots: freeze increments version and lists in descending order', async () => {
    const emptyRes = await req('GET', `/api/projects/${PRJ_A_ID}/baselines`, TOKEN_ENG_A);
    assert.equal(emptyRes.status, 200);
    assert.deepEqual(emptyRes.body.baselines, []);

    const v1Res = await req('POST', `/api/projects/${PRJ_A_ID}/baselines`, TOKEN_PMO_1, {
      label: 'Initial R-0 Baseline',
      curvePoints: [
        { weekIndex: 1, targetCumulative: 25 },
        { weekIndex: 2, targetCumulative: 100 },
      ],
    });
    assert.equal(v1Res.status, 201);
    assert.equal(v1Res.body.baseline.version, 1);
    assert.equal(v1Res.body.baseline.label, 'Initial R-0 Baseline');
    assert.equal(v1Res.body.baseline.curvePoints.length, 2);

    const v2Res = await req('POST', `/api/projects/${PRJ_A_ID}/baselines`, TOKEN_PMO_1, {});
    assert.equal(v2Res.status, 201);
    assert.equal(v2Res.body.baseline.version, 2);
    assert.equal(v2Res.body.baseline.label, 'Baseline v2');

    const listRes = await req('GET', `/api/projects/${PRJ_A_ID}/baselines`, TOKEN_ENG_A);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.baselines.length, 2);
    assert.equal(listRes.body.baselines[0].version, 2);
    assert.equal(listRes.body.baselines[1].version, 1);
  });

  await t.test('2. Permissions: unauthorized roles cannot freeze baselines or decide/create VOs', async () => {
    const inspFreeze = await req('POST', `/api/projects/${PRJ_A_ID}/baselines`, TOKEN_INSP_A, {
      label: 'Unauthorized Freeze',
    });
    assert.equal(inspFreeze.status, 403);

    const engFreeze = await req('POST', `/api/projects/${PRJ_A_ID}/baselines`, TOKEN_ENG_A, {
      label: 'Engineer Freeze',
    });
    assert.equal(engFreeze.status, 403);

    const inspCreateVo = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders`, TOKEN_INSP_A, {
      title: 'Unauthorized VO',
      description: 'Should fail',
    });
    assert.equal(inspCreateVo.status, 403);
  });

  let vo1Id = '';
  let vo2Id = '';

  await t.test('3. Variation Orders: create validates payload, sets provisional status, and increments VO number', async () => {
    const missingFields = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders`, TOKEN_ENG_A, {
      title: 'Only Title',
    });
    assert.equal(missingFields.status, 400);

    const badType = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders`, TOKEN_ENG_A, {
      title: 'Bad Type VO',
      description: 'Invalid voType',
      voType: 'invalid_type',
    });
    assert.equal(badType.status, 400);

    const crossProjectNode = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders`, TOKEN_ENG_A, {
      title: 'Cross Project Node VO',
      description: 'Target node belongs to Project B',
      targetNodeId: NODE_B_ID,
    });
    assert.equal(crossProjectNode.status, 404);

    const createVo1 = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders`, TOKEN_ENG_A, {
      title: 'Add Extra Pile Depth',
      description: 'Soil report requires +4m pile depth',
      voType: 'weight_rebalance',
      allowWorkBeforeApproval: true,
      targetNodeId: NODE_A_ID,
      proposedChanges: { newWeightPercent: 65 },
    });
    assert.equal(createVo1.status, 201);
    vo1Id = createVo1.body.variationOrder.id;
    assert.equal(createVo1.body.variationOrder.voNumber, 'VO-001');
    assert.equal(createVo1.body.variationOrder.status, 'pending_approval');

    const db = getDb()!;
    const [nodeAfterVo] = await db.select().from(workNodes).where(eq(workNodes.id, NODE_A_ID));
    assert.equal(nodeAfterVo.isUnplanned, true);
    assert.equal(nodeAfterVo.provisionalStatus, 'pending_vo');

    const createVo2 = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders`, TOKEN_PMO_1, {
      title: 'Reduce Finishing Scope',
      description: 'Client removed east wing cladding',
      voType: 'scope_reduction',
      allowWorkBeforeApproval: false,
    });
    assert.equal(createVo2.status, 201);
    vo2Id = createVo2.body.variationOrder.id;
    assert.equal(createVo2.body.variationOrder.voNumber, 'VO-002');
  });

  await t.test('4. Variation Orders Decide: four-eyes, approve updates WBS node, reject, and conflict on re-decide', async () => {
    const engDecide = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders/${vo1Id}/decide`, TOKEN_ENG_A, {
      decision: 'approved',
    });
    assert.equal(engDecide.status, 403);

    // Self-approval blocked by Four-Eyes principle (PMO_1 created VO-002)
    const selfApprove = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders/${vo2Id}/decide`, TOKEN_PMO_1, {
      decision: 'approved',
    });
    assert.equal(selfApprove.status, 403);

    const badDecision = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders/${vo1Id}/decide`, TOKEN_PMO_1, {
      decision: 'maybe',
    });
    assert.equal(badDecision.status, 400);

    // PMO_1 approves VO-001 (created by ENG_A)
    const approveVo1 = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders/${vo1Id}/decide`, TOKEN_PMO_1, {
      decision: 'approved',
      decisionNotes: 'Approved per geotechnical memo',
    });
    assert.equal(approveVo1.status, 200);
    assert.equal(approveVo1.body.variationOrder.status, 'approved');
    assert.equal(approveVo1.body.variationOrder.approvedBy, USER_PMO_1_ID);
    assert.equal(approveVo1.body.variationOrder.decisionNotes, 'Approved per geotechnical memo');

    const db = getDb()!;
    const [nodeAfterApprove] = await db.select().from(workNodes).where(eq(workNodes.id, NODE_A_ID));
    assert.equal(nodeAfterApprove.provisionalStatus, 'confirmed');
    assert.equal(Number(nodeAfterApprove.weightPercent), 65);

    // Re-deciding an approved VO returns 409
    const redecide = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders/${vo1Id}/decide`, TOKEN_PMO_2, {
      decision: 'rejected',
    });
    assert.equal(redecide.status, 409);

    // PMO_2 rejects VO-002 (created by PMO_1)
    const rejectVo2 = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders/${vo2Id}/decide`, TOKEN_PMO_2, {
      decision: 'rejected',
      decisionNotes: 'Insufficient justification',
    });
    assert.equal(rejectVo2.status, 200);
    assert.equal(rejectVo2.body.variationOrder.status, 'rejected');
    assert.equal(rejectVo2.body.variationOrder.approvedBy, USER_PMO_2_ID);
  });

  await t.test('5. Project Isolation: Project B user cannot access Project A baselines or variation orders', async () => {
    const getBaselines = await req('GET', `/api/projects/${PRJ_A_ID}/baselines`, TOKEN_ENG_B);
    assert.equal(getBaselines.status, 403);

    const postBaseline = await req('POST', `/api/projects/${PRJ_A_ID}/baselines`, TOKEN_ENG_B, {
      label: 'Cross-project baseline',
    });
    assert.equal(postBaseline.status, 403);

    const getVos = await req('GET', `/api/projects/${PRJ_A_ID}/variation-orders`, TOKEN_ENG_B);
    assert.equal(getVos.status, 403);

    const createVo = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders`, TOKEN_ENG_B, {
      title: 'Cross-project VO',
      description: 'Should be blocked',
    });
    assert.equal(createVo.status, 403);

    const decideVo = await req('POST', `/api/projects/${PRJ_A_ID}/variation-orders/${vo1Id}/decide`, TOKEN_ENG_B, {
      decision: 'approved',
    });
    assert.equal(decideVo.status, 403);
  });
});

