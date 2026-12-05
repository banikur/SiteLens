import { eq, inArray } from 'drizzle-orm';
import { getDb } from '../db/index.ts';
import {
  checklistTemplates,
  inspections,
  inspectionSchedules,
  projects,
  users,
} from '../db/schema.ts';
import type { ScheduleFrequency } from '../../types/index.ts';

const DAY_CODES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const DEFAULT_WORKING_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DEFAULT_TIMEZONE = 'Asia/Jakarta';

export interface ScheduleRuleLike {
  frequency: ScheduleFrequency;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  lastRunAt?: Date | string | null;
  createdAt?: Date | string | null;
}

export interface ProjectScheduleConfig {
  timezone?: string | null;
  workingDays?: string[] | null;
}

export function getLocalDateParts(
  date: Date,
  timeZone: string = DEFAULT_TIMEZONE
): {
  dateStr: string;
  year: number;
  month: number;
  day: number;
  dayOfWeek: number;
  dayCode: string;
} {
  let resolvedTz = timeZone || DEFAULT_TIMEZONE;
  let formatted: Intl.DateTimeFormatPart[];
  try {
    formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: resolvedTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
    }).formatToParts(date);
  } catch {
    resolvedTz = DEFAULT_TIMEZONE;
    formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: resolvedTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
    }).formatToParts(date);
  }

  const getPart = (type: string) => formatted.find((p) => p.type === type)?.value ?? '';
  const year = Number(getPart('year'));
  const month = Number(getPart('month'));
  const day = Number(getPart('day'));
  const dateStr = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const weekdayStr = getPart('weekday').toLowerCase().slice(0, 3);
  const dayOfWeek = Math.max(0, DAY_CODES.indexOf(weekdayStr as (typeof DAY_CODES)[number]));
  const dayCode = DAY_CODES[dayOfWeek] ?? 'mon';

  return { dateStr, year, month, day, dayOfWeek, dayCode };
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return utc.toISOString().slice(0, 10);
}

export function getDateStrDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isWorkingDay(
  dateStr: string,
  workingDays: string[] | null | undefined = DEFAULT_WORKING_DAYS
): boolean {
  const normalized =
    Array.isArray(workingDays) && workingDays.length > 0
      ? workingDays.map((d) => String(d).trim().toLowerCase().slice(0, 3))
      : DEFAULT_WORKING_DAYS;
  const dayCode = DAY_CODES[getDateStrDayOfWeek(dateStr)];
  return normalized.includes(dayCode);
}

export function doesScheduleMatchDate(
  schedule: Pick<ScheduleRuleLike, 'frequency' | 'dayOfWeek' | 'dayOfMonth'>,
  dateStr: string,
  workingDays: string[] | null | undefined = DEFAULT_WORKING_DAYS
): boolean {
  if (!isWorkingDay(dateStr, workingDays)) {
    return false;
  }

  if (schedule.frequency === 'daily') {
    return true;
  }

  if (schedule.frequency === 'weekly') {
    const targetDow =
      typeof schedule.dayOfWeek === 'number' && schedule.dayOfWeek >= 0 && schedule.dayOfWeek <= 6
        ? schedule.dayOfWeek
        : 1; // Default Monday
    return getDateStrDayOfWeek(dateStr) === targetDow;
  }

  if (schedule.frequency === 'monthly') {
    const [y, m, d] = dateStr.split('-').map(Number);
    const lastDayOfMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const targetDom =
      typeof schedule.dayOfMonth === 'number' && schedule.dayOfMonth >= 1 && schedule.dayOfMonth <= 31
        ? Math.min(schedule.dayOfMonth, lastDayOfMonth)
        : 1;
    return d === targetDom;
  }

  return false;
}

export function getDueScheduledDates(
  schedule: ScheduleRuleLike,
  projectConfig: ProjectScheduleConfig,
  now: Date = new Date(),
  maxLookbackDays: number = 30
): string[] {
  const timeZone = projectConfig.timezone || DEFAULT_TIMEZONE;
  const workingDays = projectConfig.workingDays ?? DEFAULT_WORKING_DAYS;
  const todayLocal = getLocalDateParts(now, timeZone).dateStr;
  const earliestAllowed = addDaysToDateStr(todayLocal, -Math.max(0, maxLookbackDays));

  let startDateStr = todayLocal;
  if (schedule.lastRunAt) {
    const lastRunDate = new Date(schedule.lastRunAt);
    if (!Number.isNaN(lastRunDate.getTime())) {
      startDateStr = getLocalDateParts(lastRunDate, timeZone).dateStr;
    }
  } else if (schedule.createdAt) {
    const createdDate = new Date(schedule.createdAt);
    if (!Number.isNaN(createdDate.getTime())) {
      startDateStr = getLocalDateParts(createdDate, timeZone).dateStr;
    }
  }

  if (startDateStr < earliestAllowed) {
    startDateStr = earliestAllowed;
  }

  const dueDates: string[] = [];
  let cursor = startDateStr;
  let guard = 0;
  while (cursor <= todayLocal && guard <= maxLookbackDays + 1) {
    if (doesScheduleMatchDate(schedule, cursor, workingDays)) {
      dueDates.push(cursor);
    }
    cursor = addDaysToDateStr(cursor, 1);
    guard += 1;
  }

  return dueDates;
}

export function computeNextRunAt(
  schedule: Pick<ScheduleRuleLike, 'frequency' | 'dayOfWeek' | 'dayOfMonth'>,
  projectConfig: ProjectScheduleConfig,
  fromDate: Date = new Date()
): Date | null {
  const timeZone = projectConfig.timezone || DEFAULT_TIMEZONE;
  const workingDays = projectConfig.workingDays ?? DEFAULT_WORKING_DAYS;
  const todayLocal = getLocalDateParts(fromDate, timeZone).dateStr;

  for (let offset = 1; offset <= 370; offset++) {
    const candidate = addDaysToDateStr(todayLocal, offset);
    if (doesScheduleMatchDate(schedule, candidate, workingDays)) {
      return new Date(`${candidate}T00:00:00.000Z`);
    }
  }

  return null;
}

export async function runDueInspectionSchedules(
  now: Date = new Date(),
  projectIdFilter?: string
): Promise<{
  processedSchedules: number;
  createdInspections: number;
  skippedDuplicates: number;
}> {
  const db = getDb();
  if (!db) {
    return { processedSchedules: 0, createdInspections: 0, skippedDuplicates: 0 };
  }

  const activeSchedules = await db
    .select()
    .from(inspectionSchedules)
    .where(eq(inspectionSchedules.isActive, true));

  const targetSchedules = projectIdFilter
    ? activeSchedules.filter((s) => s.projectId === projectIdFilter)
    : activeSchedules;

  if (targetSchedules.length === 0) {
    return { processedSchedules: 0, createdInspections: 0, skippedDuplicates: 0 };
  }

  const projectIds = [...new Set(targetSchedules.map((s) => s.projectId))];
  const templateIds = [...new Set(targetSchedules.map((s) => s.templateId))];
  const userIds = [
    ...new Set(
      targetSchedules
        .flatMap((s) => [s.assigneeId, s.createdBy])
        .filter((id): id is string => Boolean(id))
    ),
  ];

  const [projectRows, templateRows, userRows] = await Promise.all([
    db.select().from(projects).where(inArray(projects.id, projectIds as any)),
    db.select().from(checklistTemplates).where(inArray(checklistTemplates.id, templateIds as any)),
    userIds.length > 0
      ? db.select().from(users).where(inArray(users.id, userIds as any))
      : Promise.resolve([]),
  ]);

  const projectMap = new Map(projectRows.map((p) => [p.id, p]));
  const templateMap = new Map(templateRows.map((t) => [t.id, t]));
  const userMap = new Map(userRows.map((u) => [u.id, u]));

  let processedSchedules = 0;
  let createdInspections = 0;
  let skippedDuplicates = 0;

  for (const schedule of targetSchedules) {
    const project = projectMap.get(schedule.projectId);
    const template = templateMap.get(schedule.templateId);
    if (!project || !template) continue;

    const inspector =
      (schedule.assigneeId ? userMap.get(schedule.assigneeId) : undefined) ||
      (schedule.createdBy ? userMap.get(schedule.createdBy) : undefined);

    if (!inspector) continue;

    const dueDates = getDueScheduledDates(
      schedule,
      { timezone: project.timezone, workingDays: project.workingDays },
      now
    );

    processedSchedules += 1;

    for (const scheduledDate of dueDates) {
      const inserted = await db
        .insert(inspections)
        .values({
          templateId: template.id,
          templateTitle: template.title,
          category: template.category,
          projectId: project.id,
          projectName: project.name,
          siteZone: schedule.siteZone || 'General',
          inspectorId: inspector.id,
          inspectorName: inspector.name,
          inspectorRole: inspector.role,
          scheduleId: schedule.id,
          scheduledDate,
          status: 'draft',
          answers: {},
          evidencePhotos: [],
          scorePercent: 0,
          passedCount: 0,
          failedCount: 0,
          nonApplicableCount: 0,
          notes: `Routine Schedule: ${schedule.title} (${scheduledDate})`,
        })
        .onConflictDoNothing()
        .returning({ id: inspections.id });

      if (inserted.length > 0) {
        createdInspections += 1;
      } else {
        skippedDuplicates += 1;
      }
    }

    const nextRunAt = computeNextRunAt(
      schedule,
      { timezone: project.timezone, workingDays: project.workingDays },
      now
    );

    await db
      .update(inspectionSchedules)
      .set({
        lastRunAt: dueDates.length > 0 ? now : schedule.lastRunAt,
        nextRunAt,
      })
      .where(eq(inspectionSchedules.id, schedule.id));
  }

  return { processedSchedules, createdInspections, skippedDuplicates };
}

export function startScheduleRunner(intervalMs: number = 60 * 60 * 1000): () => void {
  if (process.env.NODE_ENV === 'test') {
    return () => {};
  }

  const initialTimer = setTimeout(() => {
    runDueInspectionSchedules().catch((err) => {
      console.error('[ScheduleRunner] Initial run failed:', err);
    });
  }, 5000);
  initialTimer.unref?.();

  const intervalTimer = setInterval(() => {
    runDueInspectionSchedules().catch((err) => {
      console.error('[ScheduleRunner] Scheduled run failed:', err);
    });
  }, intervalMs);
  intervalTimer.unref?.();

  return () => {
    clearTimeout(initialTimer);
    clearInterval(intervalTimer);
  };
}
