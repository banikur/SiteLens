import { Router, type Request, type Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../db/index.ts';
import {
  auditLogs,
  baselineSnapshots,
  nationalHolidays,
  projectCalendars,
  variationOrders,
  workNodes,
} from '../db/schema.ts';
import { requireAuth, requireProjectAccess } from '../auth/middleware.ts';
import { PERMISSIONS, requirePermission } from '../auth/rbac.ts';
import { syncNationalHolidaysFromTanggalans } from '../services/holidayService.ts';

export const projectControlRouter = Router();

async function writeAuditLog(
  actorId: string,
  actorName: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, any> = {}
) {
  const db = getDb();
  if (!db) return;
  await db.insert(auditLogs).values({
    actorId: actorId as any,
    actorName,
    action,
    entityType,
    entityId,
    metadata,
  });
}

// ---------------- NATIONAL HOLIDAYS & PROJECT WORKING CALENDAR ----------------

projectControlRouter.get('/holidays', requireAuth, async (req: Request, res: Response) => {
  const db = getDb();
  if (!db) {
    res.status(503).json({ error: 'Database not configured.' });
    return;
  }
  const year = Number(req.query.year) || new Date().getFullYear();
  const rows = await db.select().from(nationalHolidays).where(eq(nationalHolidays.year, year));
  res.json({ year, holidays: rows });
});

projectControlRouter.post(
  '/holidays',
  requireAuth,
  requirePermission([PERMISSIONS.ADMIN_SETTINGS, PERMISSIONS.PROJECT_EDIT]),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db || !req.authUser) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }
    const { holidayDate, name, isNational } = req.body ?? {};
    if (typeof holidayDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(holidayDate)) {
      res.status(400).json({ error: 'holidayDate must be YYYY-MM-DD.' });
      return;
    }
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Holiday name is required.' });
      return;
    }
    const year = Number(holidayDate.slice(0, 4));
    const [saved] = await db
      .insert(nationalHolidays)
      .values({
        holidayDate,
        name: name.trim().slice(0, 120),
        year,
        isNational: typeof isNational === 'boolean' ? isNational : true,
        source: 'manual',
      })
      .onConflictDoUpdate({
        target: nationalHolidays.holidayDate,
        set: { name: name.trim().slice(0, 120), year, isNational: typeof isNational === 'boolean' ? isNational : true, source: 'manual' },
      })
      .returning();

    await writeAuditLog(req.authUser.id, req.authUser.name, 'UPSERT_HOLIDAY', 'national_holiday', holidayDate, { name: saved.name });
    res.status(201).json({ holiday: saved });
  }
);

projectControlRouter.delete(
  '/holidays/:date',
  requireAuth,
  requirePermission([PERMISSIONS.ADMIN_SETTINGS, PERMISSIONS.PROJECT_EDIT]),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db || !req.authUser) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }
    const dateParam = req.params.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      res.status(400).json({ error: 'Invalid date format (YYYY-MM-DD).' });
      return;
    }
    await db.delete(nationalHolidays).where(eq(nationalHolidays.holidayDate, dateParam));
    await writeAuditLog(req.authUser.id, req.authUser.name, 'DELETE_HOLIDAY', 'national_holiday', dateParam);
    res.json({ success: true });
  }
);

projectControlRouter.post(
  '/holidays/sync',
  requireAuth,
  requirePermission([PERMISSIONS.ADMIN_SETTINGS, PERMISSIONS.PROJECT_EDIT]),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db || !req.authUser) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }
    const year = Number(req.body?.year) || new Date().getFullYear();
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      res.status(400).json({ error: 'Invalid year (must be between 2000 and 2100).' });
      return;
    }
    try {
      const holidays = await syncNationalHolidaysFromTanggalans(year);
      await writeAuditLog(req.authUser.id, req.authUser.name, 'HOLIDAYS_SYNCED', 'national_holidays', String(year), {
        count: holidays.length,
        source: 'tanggalans.com',
      });
      res.json({ year, holidays, count: holidays.length });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Gagal mengambil data hari libur dari tanggalans.com.' });
    }
  }
);

projectControlRouter.get(
  '/projects/:projectId/calendar',
  requireAuth,
  requireProjectAccess('projectId'),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }
    const projectId = String(req.params.projectId);
    const [cal] = await db
      .select()
      .from(projectCalendars)
      .where(eq(projectCalendars.projectId, projectId as any))
      .limit(1);

    res.json({
      calendar: cal || {
        projectId,
        workStartHour: '08:00',
        workEndHour: '17:00',
        saturdayMode: 'non_working',
        sundayMode: 'non_working',
        holidayOverrides: {},
      },
    });
  }
);

projectControlRouter.put(
  '/projects/:projectId/calendar',
  requireAuth,
  requireProjectAccess('projectId'),
  requirePermission([PERMISSIONS.PROJECT_EDIT, PERMISSIONS.SCHEDULE_MANAGE]),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db || !req.authUser) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }
    const projectId = String(req.params.projectId);
    const {
      workStartHour = '08:00',
      workEndHour = '17:00',
      saturdayMode = 'non_working',
      sundayMode = 'non_working',
      holidayOverrides = {},
    } = req.body ?? {};

    const ALLOWED_WEEKEND_MODES = new Set(['non_working', 'half_day', 'full_working']);
    const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!TIME_RE.test(String(workStartHour)) || !TIME_RE.test(String(workEndHour))) {
      res.status(400).json({ error: 'workStartHour and workEndHour must be HH:MM.' });
      return;
    }
    if (!ALLOWED_WEEKEND_MODES.has(String(saturdayMode)) || !ALLOWED_WEEKEND_MODES.has(String(sundayMode))) {
      res.status(400).json({ error: 'Invalid saturdayMode or sundayMode.' });
      return;
    }
    const sanitizedOverrides: Record<string, 'working' | 'non_working'> = {};
    if (holidayOverrides && typeof holidayOverrides === 'object' && !Array.isArray(holidayOverrides)) {
      for (const [k, v] of Object.entries(holidayOverrides)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && (v === 'working' || v === 'non_working')) {
          sanitizedOverrides[k] = v;
        }
      }
    }

    const [calendar] = await db
      .insert(projectCalendars)
      .values({
        projectId: projectId as any,
        workStartHour: String(workStartHour),
        workEndHour: String(workEndHour),
        saturdayMode,
        sundayMode,
        holidayOverrides: sanitizedOverrides,
      })
      .onConflictDoUpdate({
        target: projectCalendars.projectId,
        set: {
          workStartHour: String(workStartHour),
          workEndHour: String(workEndHour),
          saturdayMode,
          sundayMode,
          holidayOverrides: sanitizedOverrides,
          updatedAt: new Date(),
        },
      })
      .returning();

    await writeAuditLog(req.authUser.id, req.authUser.name, 'PROJECT_CALENDAR_UPDATED', 'project', projectId, {
      workStartHour,
      workEndHour,
      saturdayMode,
      sundayMode,
    });

    res.json({ calendar });
  }
);

// ---------------- BASELINE SNAPSHOTS ----------------

projectControlRouter.get(
  '/projects/:projectId/baselines',
  requireAuth,
  requireProjectAccess('projectId'),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }
    const projectId = String(req.params.projectId);
    const baselines = await db
      .select()
      .from(baselineSnapshots)
      .where(eq(baselineSnapshots.projectId, projectId as any))
      .orderBy(desc(baselineSnapshots.version));
    res.json({ baselines });
  }
);

projectControlRouter.post(
  '/projects/:projectId/baselines',
  requireAuth,
  requireProjectAccess('projectId'),
  requirePermission([PERMISSIONS.WBS_FREEZE_BASELINE, PERMISSIONS.SCURVE_OVERRIDE]),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db || !req.authUser) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }
    const projectId = String(req.params.projectId);
    const { label, curvePoints } = req.body ?? {};
    const existing = await db
      .select({ version: baselineSnapshots.version })
      .from(baselineSnapshots)
      .where(eq(baselineSnapshots.projectId, projectId as any))
      .orderBy(desc(baselineSnapshots.version))
      .limit(1);

    const nextVersion = existing.length > 0 ? existing[0].version + 1 : 1;
    const [baseline] = await db
      .insert(baselineSnapshots)
      .values({
        projectId: projectId as any,
        version: nextVersion,
        label: String(label || `Baseline v${nextVersion}`),
        curvePoints: Array.isArray(curvePoints) ? curvePoints : [],
        createdBy: req.authUser.id as any,
      })
      .returning();

    await writeAuditLog(req.authUser.id, req.authUser.name, 'BASELINE_CREATED', 'project', projectId, {
      baselineId: baseline.id,
      version: nextVersion,
    });

    res.status(201).json({ baseline });
  }
);

// ---------------- VARIATION ORDERS (NON-BLOCKING FIELD EXECUTION) ----------------

projectControlRouter.get(
  '/projects/:projectId/variation-orders',
  requireAuth,
  requireProjectAccess('projectId'),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }
    const projectId = String(req.params.projectId);
    const items = await db
      .select()
      .from(variationOrders)
      .where(eq(variationOrders.projectId, projectId as any))
      .orderBy(desc(variationOrders.createdAt));
    res.json({ variationOrders: items });
  }
);

projectControlRouter.post(
  '/projects/:projectId/variation-orders',
  requireAuth,
  requireProjectAccess('projectId'),
  requirePermission([PERMISSIONS.WBS_REQUEST_CHANGE, PERMISSIONS.WBS_EDIT_STRUCTURE]),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db || !req.authUser) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }
    const projectId = String(req.params.projectId);
    const {
      title,
      description,
      voType = 'scope_addition',
      allowWorkBeforeApproval = true,
      targetNodeId = null,
      proposedChanges = {},
    } = req.body ?? {};

    if (!title || !description) {
      res.status(400).json({ error: 'title and description are required.' });
      return;
    }
    const ALLOWED_VO_TYPES = new Set(['scope_addition', 'scope_reduction', 'schedule_revision', 'weight_rebalance']);
    if (!ALLOWED_VO_TYPES.has(String(voType))) {
      res.status(400).json({ error: 'Invalid voType.' });
      return;
    }
    if (targetNodeId) {
      const [targetNode] = await db
        .select({ id: workNodes.id })
        .from(workNodes)
        .where(and(eq(workNodes.id, targetNodeId as any), eq(workNodes.projectId, projectId as any)))
        .limit(1);
      if (!targetNode) {
        res.status(404).json({ error: 'Target WBS node not found in this project.' });
        return;
      }
    }

    const existingCount = await db
      .select({ id: variationOrders.id })
      .from(variationOrders)
      .where(eq(variationOrders.projectId, projectId as any));
    const voNumber = `VO-${String(existingCount.length + 1).padStart(3, '0')}`;

    const [vo] = await db
      .insert(variationOrders)
      .values({
        projectId: projectId as any,
        voNumber,
        title: String(title),
        description: String(description),
        voType,
        status: 'pending_approval',
        allowWorkBeforeApproval: Boolean(allowWorkBeforeApproval),
        targetNodeId: targetNodeId ? (targetNodeId as any) : null,
        proposedChanges,
        requestedBy: req.authUser.id as any,
      })
      .returning();

    if (allowWorkBeforeApproval && targetNodeId) {
      await db
        .update(workNodes)
        .set({ isUnplanned: true, provisionalStatus: 'pending_vo', updatedAt: new Date() })
        .where(and(eq(workNodes.id, targetNodeId as any), eq(workNodes.projectId, projectId as any)));
    }

    await writeAuditLog(req.authUser.id, req.authUser.name, 'VARIATION_ORDER_CREATED', 'variation_order', vo.id, {
      projectId,
      voNumber,
      allowWorkBeforeApproval,
    });

    res.status(201).json({ variationOrder: vo });
  }
);

projectControlRouter.post(
  '/projects/:projectId/variation-orders/:voId/decide',
  requireAuth,
  requireProjectAccess('projectId'),
  requirePermission([PERMISSIONS.WBS_APPROVE_CHANGE, PERMISSIONS.WBS_FREEZE_BASELINE]),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db || !req.authUser) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }
    const projectId = String(req.params.projectId);
    const voId = String(req.params.voId);
    const { decision, decisionNotes } = req.body ?? {};

    if (decision !== 'approved' && decision !== 'rejected') {
      res.status(400).json({ error: 'decision must be approved or rejected.' });
      return;
    }

    const [vo] = await db
      .select()
      .from(variationOrders)
      .where(and(eq(variationOrders.id, voId as any), eq(variationOrders.projectId, projectId as any)))
      .limit(1);

    if (!vo) {
      res.status(404).json({ error: 'Variation order not found.' });
      return;
    }

    if (vo.status !== 'pending_approval') {
      res.status(409).json({ error: `Variation order sudah berstatus '${vo.status}' dan tidak dapat diputuskan ulang.` });
      return;
    }

    if (vo.requestedBy === req.authUser.id) {
      res.status(403).json({
        error: 'Four-eyes principle: pengaju Variation Order tidak dapat menyetujui pengajuannya sendiri.',
      });
      return;
    }

    const [updated] = await db
      .update(variationOrders)
      .set({
        status: decision,
        approvedBy: req.authUser.id as any,
        decidedAt: new Date(),
        decisionNotes: decisionNotes ? String(decisionNotes) : null,
      })
      .where(eq(variationOrders.id, vo.id))
      .returning();

    if (decision === 'approved' && vo.targetNodeId) {
      const updates: Record<string, any> = {
        provisionalStatus: 'confirmed',
        updatedAt: new Date(),
      };
      if (vo.proposedChanges?.newWeightPercent !== undefined) {
        updates.weightPercent = String(vo.proposedChanges.newWeightPercent);
      }
      if (vo.proposedChanges?.plannedStartDate) {
        updates.plannedStartDate = new Date(vo.proposedChanges.plannedStartDate);
      }
      if (vo.proposedChanges?.plannedEndDate) {
        updates.plannedEndDate = new Date(vo.proposedChanges.plannedEndDate);
      }
      await db
        .update(workNodes)
        .set(updates)
        .where(and(eq(workNodes.id, vo.targetNodeId as any), eq(workNodes.projectId, projectId as any)));
    }

    await writeAuditLog(
      req.authUser.id,
      req.authUser.name,
      `VARIATION_ORDER_${decision.toUpperCase()}`,
      'variation_order',
      vo.id,
      {
        projectId,
        voNumber: vo.voNumber,
        decision,
      }
    );

    res.json({ variationOrder: updated });
  }
);
