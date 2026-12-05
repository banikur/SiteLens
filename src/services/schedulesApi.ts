import { ApiHttpError } from './api';

export type ScheduleFrequency = 'daily' | 'weekly' | 'monthly';

export interface InspectionSchedule {
  id: string;
  projectId: string;
  templateId: string;
  title: string;
  frequency: ScheduleFrequency;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  assigneeId?: string | null;
  siteZone?: string | null;
  isActive: boolean;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface CreateScheduleInput {
  templateId: string;
  title: string;
  frequency: ScheduleFrequency;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  assigneeId?: string | null;
  siteZone?: string | null;
  isActive?: boolean;
}

export interface UpdateScheduleInput {
  templateId?: string;
  title?: string;
  frequency?: ScheduleFrequency;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  assigneeId?: string | null;
  siteZone?: string | null;
  isActive?: boolean;
}

async function scheduleJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiHttpError(
      (data as { error?: string }).error || `Request failed (${res.status})`,
      res.status
    );
  }
  return data as T;
}

export async function apiGetProjectSchedules(projectId: string): Promise<InspectionSchedule[]> {
  const data = await scheduleJson<{ schedules?: InspectionSchedule[] } | InspectionSchedule[]>(
    `/api/projects/${encodeURIComponent(projectId)}/schedules`
  );
  if (Array.isArray(data)) return data;
  return data.schedules || [];
}

export async function apiCreateProjectSchedule(
  projectId: string,
  payload: CreateScheduleInput
): Promise<InspectionSchedule> {
  const data = await scheduleJson<{ schedule?: InspectionSchedule } | InspectionSchedule>(
    `/api/projects/${encodeURIComponent(projectId)}/schedules`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return 'schedule' in data && data.schedule ? data.schedule : (data as InspectionSchedule);
}

export async function apiUpdateProjectSchedule(
  projectId: string,
  scheduleId: string,
  payload: UpdateScheduleInput
): Promise<InspectionSchedule> {
  const data = await scheduleJson<{ schedule?: InspectionSchedule } | InspectionSchedule>(
    `/api/projects/${encodeURIComponent(projectId)}/schedules/${encodeURIComponent(scheduleId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  return 'schedule' in data && data.schedule ? data.schedule : (data as InspectionSchedule);
}

export async function apiDeleteProjectSchedule(
  projectId: string,
  scheduleId: string
): Promise<void> {
  await scheduleJson<{ ok?: boolean; deleted?: boolean }>(
    `/api/projects/${encodeURIComponent(projectId)}/schedules/${encodeURIComponent(scheduleId)}`,
    {
      method: 'DELETE',
    }
  );
}
