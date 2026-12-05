import { Router, type Request, type Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../db/index.ts';
import {
  checklistTemplates,
  inspectionSchedules,
  projects,
  users,
} from '../db/schema.ts';
import { requireAuth, requireProjectAccess } from '../auth/middleware.ts';
import { PERMISSIONS, requirePermission } from '../auth/rbac.ts';
import { logAudit } from './shared.ts';
import { computeNextRunAt, runDueInspectionSchedules } from '../services/scheduleRunner.ts';
import type { ScheduleFrequency } from '../../types/index.ts';

export const schedulesRouter = Router();

const VALID_FREQUENCIES: readonly ScheduleFrequency[] = ['daily', 'weekly', 'monthly'];

schedulesRouter.get(
  '/projects/:projectId/schedules',
  requireAuth,
  requireProjectAccess('projectId'),
  requirePermission([
    PERMISSIONS.SCHEDULE_MANAGE,
    PERMISSIONS.INSPECTION_ROUTINE,
    PERMISSIONS.PROJECT_VIEW,
  ]),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }

    const projectId = String(req.params.projectId || '');
    const rows = await db
      .select()
      .from(inspectionSchedules)
      .where(eq(inspectionSchedules.projectId, projectId as any))
      .orderBy(desc(inspectionSchedules.createdAt));

    res.json({ schedules: rows });
  }
);

schedulesRouter.post(
  '/projects/:projectId/schedules',
  requireAuth,
  requireProjectAccess('projectId'),
  requirePermission(PERMISSIONS.SCHEDULE_MANAGE),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db || !req.authUser) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }

    const projectId = String(req.params.projectId || '');
    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId as any))
      .limit(1);

    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const {
      templateId,
      title,
      frequency,
      dayOfWeek,
      dayOfMonth,
      assigneeId,
      siteZone,
      isActive = true,
    } = req.body ?? {};

    if (!title || typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'Schedule title is required.' });
      return;
    }

    if (!templateId || typeof templateId !== 'string' || !templateId.trim()) {
      res.status(400).json({ error: 'Checklist templateId is required.' });
      return;
    }

    if (!VALID_FREQUENCIES.includes(frequency)) {
      res.status(400).json({ error: 'frequency must be daily, weekly, or monthly.' });
      return;
    }

    const [template] = await db
      .select()
      .from(checklistTemplates)
      .where(eq(checklistTemplates.id, templateId.trim() as any))
      .limit(1);

    if (!template) {
      res.status(400).json({ error: 'Checklist template not found.' });
      return;
    }

    let resolvedAssigneeId: string | null = req.authUser.id;
    if (assigneeId !== undefined && assigneeId !== null && String(assigneeId).trim() !== '') {
      const [assignee] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, String(assigneeId).trim() as any))
        .limit(1);
      if (!assignee) {
        res.status(400).json({ error: 'Assignee user not found.' });
        return;
      }
      resolvedAssigneeId = assignee.id;
    }

    const parsedDow =
      frequency === 'weekly' && dayOfWeek !== undefined && dayOfWeek !== null
        ? Number(dayOfWeek)
        : null;
    if (parsedDow !== null && (!Number.isInteger(parsedDow) || parsedDow < 0 || parsedDow > 6)) {
      res.status(400).json({ error: 'dayOfWeek must be an integer between 0 (Sun) and 6 (Sat).' });
      return;
    }

    const parsedDom =
      frequency === 'monthly' && dayOfMonth !== undefined && dayOfMonth !== null
        ? Number(dayOfMonth)
        : null;
    if (parsedDom !== null && (!Number.isInteger(parsedDom) || parsedDom < 1 || parsedDom > 31)) {
      res.status(400).json({ error: 'dayOfMonth must be an integer between 1 and 31.' });
      return;
    }

    const nextRunAt = computeNextRunAt(
      { frequency, dayOfWeek: parsedDow, dayOfMonth: parsedDom },
      { timezone: project.timezone, workingDays: project.workingDays }
    );

    const [created] = await db
      .insert(inspectionSchedules)
      .values({
        projectId: project.id,
        templateId: template.id,
        title: title.trim().slice(0, 160),
        frequency,
        dayOfWeek: parsedDow,
        dayOfMonth: parsedDom,
        assigneeId: resolvedAssigneeId as any,
        siteZone: typeof siteZone === 'string' && siteZone.trim() ? siteZone.trim() : 'General',
        isActive: Boolean(isActive),
        nextRunAt,
        createdBy: req.authUser.id as any,
      })
      .returning();

    await logAudit(
      req.authUser.id,
      req.authUser.name,
      'CREATE_INSPECTION_SCHEDULE',
      'inspection_schedule',
      created.id,
      { projectId: project.id, frequency, templateId: template.id }
    );

    res.status(201).json({ schedule: created });
  }
);

schedulesRouter.patch(
  '/projects/:projectId/schedules/:scheduleId',
  requireAuth,
  requireProjectAccess('projectId'),
  requirePermission(PERMISSIONS.SCHEDULE_MANAGE),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db || !req.authUser) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }

    const projectId = String(req.params.projectId || '');
    const scheduleId = String(req.params.scheduleId || '');

    const [existing] = await db
      .select()
      .from(inspectionSchedules)
      .where(
        and(
          eq(inspectionSchedules.id, scheduleId as any),
          eq(inspectionSchedules.projectId, projectId as any)
        )
      )
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Schedule not found in this project.' });
      return;
    }

    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId as any))
      .limit(1);

    const body = req.body ?? {};
    const updates: Partial<typeof inspectionSchedules.$inferInsert> = {};

    if (typeof body.title === 'string' && body.title.trim()) {
      updates.title = body.title.trim().slice(0, 160);
    }

    if (body.templateId !== undefined) {
      if (typeof body.templateId !== 'string' || !body.templateId.trim()) {
        res.status(400).json({ error: 'Invalid templateId.' });
        return;
      }
      const [tpl] = await db
        .select({ id: checklistTemplates.id })
        .from(checklistTemplates)
        .where(eq(checklistTemplates.id, body.templateId.trim() as any))
        .limit(1);
      if (!tpl) {
        res.status(400).json({ error: 'Checklist template not found.' });
        return;
      }
      updates.templateId = tpl.id;
    }

    const nextFrequency: ScheduleFrequency = body.frequency ?? existing.frequency;
    if (!VALID_FREQUENCIES.includes(nextFrequency)) {
      res.status(400).json({ error: 'frequency must be daily, weekly, or monthly.' });
      return;
    }
    if (body.frequency !== undefined) {
      updates.frequency = nextFrequency;
    }

    if (body.dayOfWeek !== undefined) {
      if (body.dayOfWeek === null) {
        updates.dayOfWeek = null;
      } else {
        const dow = Number(body.dayOfWeek);
        if (!Number.isInteger(dow) || dow < 0 || dow > 6) {
          res.status(400).json({ error: 'dayOfWeek must be an integer between 0 and 6.' });
          return;
        }
        updates.dayOfWeek = dow;
      }
    }

    if (body.dayOfMonth !== undefined) {
      if (body.dayOfMonth === null) {
        updates.dayOfMonth = null;
      } else {
        const dom = Number(body.dayOfMonth);
        if (!Number.isInteger(dom) || dom < 1 || dom > 31) {
          res.status(400).json({ error: 'dayOfMonth must be an integer between 1 and 31.' });
          return;
        }
        updates.dayOfMonth = dom;
      }
    }

    if (body.assigneeId !== undefined) {
      if (body.assigneeId === null || body.assigneeId === '') {
        updates.assigneeId = null;
      } else {
        const [assignee] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, String(body.assigneeId).trim() as any))
          .limit(1);
        if (!assignee) {
          res.status(400).json({ error: 'Assignee user not found.' });
          return;
        }
        updates.assigneeId = assignee.id;
      }
    }

    if (typeof body.siteZone === 'string' && body.siteZone.trim()) {
      updates.siteZone = body.siteZone.trim();
    }

    if (typeof body.isActive === 'boolean') {
      updates.isActive = body.isActive;
    }

    updates.nextRunAt = computeNextRunAt(
      {
        frequency: nextFrequency,
        dayOfWeek: updates.dayOfWeek !== undefined ? updates.dayOfWeek : existing.dayOfWeek,
        dayOfMonth: updates.dayOfMonth !== undefined ? updates.dayOfMonth : existing.dayOfMonth,
      },
      { timezone: project?.timezone, workingDays: project?.workingDays }
    );

    const [updated] = await db
      .update(inspectionSchedules)
      .set(updates)
      .where(eq(inspectionSchedules.id, existing.id))
      .returning();

    await logAudit(
      req.authUser.id,
      req.authUser.name,
      'UPDATE_INSPECTION_SCHEDULE',
      'inspection_schedule',
      existing.id,
      updates
    );

    res.json({ schedule: updated });
  }
);

schedulesRouter.delete(
  '/projects/:projectId/schedules/:scheduleId',
  requireAuth,
  requireProjectAccess('projectId'),
  requirePermission(PERMISSIONS.SCHEDULE_MANAGE),
  async (req: Request, res: Response) => {
    const db = getDb();
    if (!db || !req.authUser) {
      res.status(503).json({ error: 'Database not configured.' });
      return;
    }

    const projectId = String(req.params.projectId || '');
    const scheduleId = String(req.params.scheduleId || '');

    const [existing] = await db
      .select()
      .from(inspectionSchedules)
      .where(
        and(
          eq(inspectionSchedules.id, scheduleId as any),
          eq(inspectionSchedules.projectId, projectId as any)
        )
      )
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Schedule not found in this project.' });
      return;
    }

    await db.delete(inspectionSchedules).where(eq(inspectionSchedules.id, existing.id));

    await logAudit(
      req.authUser.id,
      req.authUser.name,
      'DELETE_INSPECTION_SCHEDULE',
      'inspection_schedule',
      existing.id,
      { projectId, title: existing.title }
    );

    res.json({ success: true, id: existing.id });
  }
);

schedulesRouter.post(
  '/projects/:projectId/schedules/run-now',
  requireAuth,
  requireProjectAccess('projectId'),
  requirePermission(PERMISSIONS.SCHEDULE_MANAGE),
  async (req: Request, res: Response) => {
    const projectId = String(req.params.projectId || '');
    const result = await runDueInspectionSchedules(new Date(), projectId);
    res.json(result);
  }
);
