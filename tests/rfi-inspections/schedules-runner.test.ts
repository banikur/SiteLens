import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import express from 'express';
import cookieParser from 'cookie-parser';
import { eq } from 'drizzle-orm';
import { ensureTestDatabaseSchema, TEST_DATABASE_URL } from '../helpers/setup-test-db.ts';

process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';

import { getDb, closeDb } from '../../src/server/db/index.ts';
import {
  auditLogs,
  checklistTemplates,
  correctiveActions,
  evidenceAttachments,
  inspectionAttempts,
  inspections,
  inspectionSchedules,
  projects,
  roleAssignments,
  sessions,
  users,
  workNodes,
  workStages,
  workWorkflows,
} from '../../src/server/db/schema.ts';
import { attachSessionUser } from '../../src/server/auth/middleware.ts';
import { hashSecret, hashSessionToken } from '../../src/server/auth/crypto.ts';
import { seedLegacyRoleAssignments } from '../../src/server/auth/rbac.ts';
import { schedulesRouter } from '../../src/server/routes/schedules.ts';
import {
  computeNextRunAt,
  doesScheduleMatchDate,
  getDueScheduledDates,
  getLocalDateParts,
  isWorkingDay,
  runDueInspectionSchedules,
} from '../../src/server/services/scheduleRunner.ts';

function createTestApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());
  app.use(attachSessionUser);
  app.use('/api', schedulesRouter);
  return app;
}

const PRJ_A_ID = '11111111-1111-4111-8111-111111111111';
const PRJ_B_ID = '22222222-2222-4222-8222-222222222222';
const TMPL_ID = '33333333-3333-4333-8333-333333333333';

const USER_QA_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_INSP_A_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_QA_B_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const TOKEN_QA_A = 'token-qa-a-sched-12345678901234567890';
const TOKEN_INSP_A = 'token-insp-a-sched-12345678901234567890';
const TOKEN_QA_B = 'token-qa-b-sched-12345678901234567890';

let server: http.Server;
let baseUrl: string;

async function seedTestData() {
  const db = getDb();
  if (!db) throw new Error('Database not connected');

  await db.delete(evidenceAttachments);
  await db.delete(inspectionAttempts);
  await db.delete(workStages);
  await db.delete(workWorkflows);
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

  await db.insert(projects).values([
    {
      id: PRJ_A_ID,
      code: 'PRJ-SCH-A',
      name: 'Schedule Project Alpha',
      client: 'Client Alpha',
      location: 'Jakarta',
      status: 'active',
      timezone: 'Asia/Jakarta',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
      zones: [{ id: 'z1', name: 'Zone A1', description: 'Zone A1', safetyLevel: 'Standard' }],
      leadManager: 'QA Lead A',
    },
    {
      id: PRJ_B_ID,
      code: 'PRJ-SCH-B',
      name: 'Schedule Project Beta',
      client: 'Client Beta',
      location: 'Site B',
      status: 'active',
      timezone: 'Asia/Makassar',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      zones: [{ id: 'z2', name: 'Zone B1', description: 'Zone B1', safetyLevel: 'Standard' }],
      leadManager: 'QA Lead B',
    },
  ]);

  const pwHash = await hashSecret('password123');

  await db.insert(users).values([
    {
      id: USER_QA_A_ID,
      username: 'qa_sched_a',
      name: 'QA Lead A',
      email: 'qa_a@test.com',
      passwordHash: pwHash,
      role: 'QA/QC Lead / Owner Inspector',
      title: 'QA Lead',
      assignedProjects: [PRJ_A_ID],
      isActive: true,
    },
    {
      id: USER_INSP_A_ID,
      username: 'insp_sched_a',
      name: 'Field Inspector A',
      email: 'insp_a@test.com',
      passwordHash: pwHash,
      role: 'Field / QC Inspector',
      title: 'Field Inspector',
      assignedProjects: [PRJ_A_ID],
      isActive: true,
    },
    {
      id: USER_QA_B_ID,
      username: 'qa_sched_b',
      name: 'QA Lead B',
      email: 'qa_b@test.com',
      passwordHash: pwHash,
      role: 'QA/QC Lead / Owner Inspector',
      title: 'QA Lead',
      assignedProjects: [PRJ_B_ID],
      isActive: true,
    },
  ]);

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.insert(sessions).values([
    { id: hashSessionToken(TOKEN_QA_A), userId: USER_QA_A_ID, expiresAt },
    { id: hashSessionToken(TOKEN_INSP_A), userId: USER_INSP_A_ID, expiresAt },
    { id: hashSessionToken(TOKEN_QA_B), userId: USER_QA_B_ID, expiresAt },
  ]);

  await db.insert(checklistTemplates).values({
    id: TMPL_ID,
    title: 'Daily HSE Walkdown',
    category: 'Safety & HSE',
    description: 'Routine daily safety inspection',
    isMasterTemplate: true,
    projectId: null,
    authorName: 'System',
    authorRole: 'Project Director & Tenant Admin',
    sections: [
      {
        id: 'sec-1',
        title: 'PPE Check',
        fields: [
          { id: 'f-1', label: 'Hard hats worn', type: 'pass_fail', required: true },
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

test('Unit - scheduleRunner pure timezone, working days, and catch-up backfill', async (t) => {
  await t.test('1. getLocalDateParts respects project timezone across UTC midnight', () => {
    const utcInstant = new Date('2026-12-05T20:00:00.000Z');
    const jakarta = getLocalDateParts(utcInstant, 'Asia/Jakarta'); // UTC+7 -> 2026-12-06 03:00 (Sunday)
    const utc = getLocalDateParts(utcInstant, 'UTC'); // 2026-12-05 20:00 (Saturday)

    assert.equal(jakarta.dateStr, '2026-12-06');
    assert.equal(jakarta.dayCode, 'sun');
    assert.equal(utc.dateStr, '2026-12-05');
    assert.equal(utc.dayCode, 'sat');
  });

  await t.test('2. isWorkingDay and doesScheduleMatchDate enforce working days, weekly, and monthly clamping', () => {
    const monToSat = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    assert.equal(isWorkingDay('2026-12-05', monToSat), true); // Saturday
    assert.equal(isWorkingDay('2026-12-06', monToSat), false); // Sunday

    // Weekly on Monday (dayOfWeek = 1)
    assert.equal(doesScheduleMatchDate({ frequency: 'weekly', dayOfWeek: 1 }, '2026-12-07', monToSat), true);
    assert.equal(doesScheduleMatchDate({ frequency: 'weekly', dayOfWeek: 1 }, '2026-12-08', monToSat), false);

    // Monthly dayOfMonth = 31 clamps to Feb 28 in non-leap year 2026
    assert.equal(
      doesScheduleMatchDate({ frequency: 'monthly', dayOfMonth: 31 }, '2026-02-28', monToSat),
      true
    );
    assert.equal(
      doesScheduleMatchDate({ frequency: 'monthly', dayOfMonth: 31 }, '2026-02-27', monToSat),
      false
    );
  });

  await t.test('3. getDueScheduledDates backfills missed working days and skips non-working Sundays', () => {
    // Friday 2026-12-04 -> Tuesday 2026-12-08 in Asia/Jakarta
    // Working days (Mon-Sat): Fri 04, Sat 05, (skip Sun 06), Mon 07, Tue 08
    const due = getDueScheduledDates(
      {
        frequency: 'daily',
        lastRunAt: new Date('2026-12-04T02:00:00.000Z'),
      },
      {
        timezone: 'Asia/Jakarta',
        workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
      },
      new Date('2026-12-08T05:00:00.000Z')
    );
    assert.deepEqual(due, ['2026-12-04', '2026-12-05', '2026-12-07', '2026-12-08']);
  });

  await t.test('4. computeNextRunAt skips Sunday for daily Mon-Sat schedule', () => {
    // Saturday 2026-12-05 -> next working day is Monday 2026-12-07
    const next = computeNextRunAt(
      { frequency: 'daily' },
      { timezone: 'Asia/Jakarta', workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] },
      new Date('2026-12-05T05:00:00.000Z')
    );
    assert.ok(next);
    assert.equal(next.toISOString().slice(0, 10), '2026-12-07');
  });
});

test('HTTP Integration - Schedules CRUD, Runner Idempotency, Backfill & Isolation', async (t) => {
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

  let scheduleId = '';

  await t.test('1. Permissions & Validation on /api/projects/:projectId/schedules', async () => {
    const inspCreate = await req('POST', `/api/projects/${PRJ_A_ID}/schedules`, TOKEN_INSP_A, {
      templateId: TMPL_ID,
      title: 'Unauthorized Schedule',
      frequency: 'daily',
    });
    assert.equal(inspCreate.status, 403);

    const badFreq = await req('POST', `/api/projects/${PRJ_A_ID}/schedules`, TOKEN_QA_A, {
      templateId: TMPL_ID,
      title: 'Bad Freq',
      frequency: 'hourly',
    });
    assert.equal(badFreq.status, 400);

    const missingTemplate = await req('POST', `/api/projects/${PRJ_A_ID}/schedules`, TOKEN_QA_A, {
      title: 'Missing Template',
      frequency: 'daily',
    });
    assert.equal(missingTemplate.status, 400);
  });

  await t.test('2. Create, List, and Patch Routine Inspection Schedule', async () => {
    const createRes = await req('POST', `/api/projects/${PRJ_A_ID}/schedules`, TOKEN_QA_A, {
      templateId: TMPL_ID,
      title: 'Daily Zone A1 Safety Walk',
      frequency: 'daily',
      assigneeId: USER_INSP_A_ID,
      siteZone: 'Zone A1',
    });
    assert.equal(createRes.status, 201);
    scheduleId = createRes.body.schedule.id;
    assert.equal(createRes.body.schedule.frequency, 'daily');
    assert.equal(createRes.body.schedule.isActive, true);

    const listRes = await req('GET', `/api/projects/${PRJ_A_ID}/schedules`, TOKEN_INSP_A);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.schedules.length, 1);

    const patchRes = await req('PATCH', `/api/projects/${PRJ_A_ID}/schedules/${scheduleId}`, TOKEN_QA_A, {
      title: 'Daily Zone A1 HSE Walk',
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.schedule.title, 'Daily Zone A1 HSE Walk');
  });

  await t.test('3. Runner Idempotency & Catch-Up Backfill in DB', async () => {
    const db = getDb()!;
    // Simulate schedule last ran on Friday 2026-12-04
    await db
      .update(inspectionSchedules)
      .set({ lastRunAt: new Date('2026-12-04T02:00:00.000Z') })
      .where(eq(inspectionSchedules.id, scheduleId as any));

    const runNowInstant = new Date('2026-12-08T05:00:00.000Z'); // Tuesday in Jakarta
    const firstRun = await runDueInspectionSchedules(runNowInstant, PRJ_A_ID);
    assert.equal(firstRun.processedSchedules, 1);
    assert.equal(firstRun.createdInspections, 4); // Fri 04, Sat 05, Mon 07, Tue 08
    assert.equal(firstRun.skippedDuplicates, 0);

    // Second run with same timestamp must create 0 duplicates
    const secondRun = await runDueInspectionSchedules(runNowInstant, PRJ_A_ID);
    assert.equal(secondRun.processedSchedules, 1);
    assert.equal(secondRun.createdInspections, 0);
    assert.equal(secondRun.skippedDuplicates, 1); // Today's date (2026-12-08) skipped via unique index

    // Even if lastRunAt is manually rolled back, unique index (schedule_id, scheduled_date) prevents duplicates
    await db
      .update(inspectionSchedules)
      .set({ lastRunAt: new Date('2026-12-04T02:00:00.000Z') })
      .where(eq(inspectionSchedules.id, scheduleId as any));

    const replayRun = await runDueInspectionSchedules(runNowInstant, PRJ_A_ID);
    assert.equal(replayRun.createdInspections, 0);
    assert.equal(replayRun.skippedDuplicates, 4);

    const createdRows = await db
      .select()
      .from(inspections)
      .where(eq(inspections.scheduleId, scheduleId as any));
    assert.equal(createdRows.length, 4);
    assert.ok(createdRows.every((r) => r.status === 'draft'));
  });

  await t.test('4. Project Isolation & Delete Schedule', async () => {
    const crossGet = await req('GET', `/api/projects/${PRJ_A_ID}/schedules`, TOKEN_QA_B);
    assert.equal(crossGet.status, 403);

    const crossRun = await req('POST', `/api/projects/${PRJ_A_ID}/schedules/run-now`, TOKEN_QA_B);
    assert.equal(crossRun.status, 403);

    const delRes = await req('DELETE', `/api/projects/${PRJ_A_ID}/schedules/${scheduleId}`, TOKEN_QA_A);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.success, true);
  });
});

