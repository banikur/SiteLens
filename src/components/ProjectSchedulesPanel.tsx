import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  Plus,
  RefreshCw,
  Trash2,
  Edit2,
  PauseCircle,
  PlayCircle,
  X,
  Clock,
  MapPin,
  User as UserIcon,
} from 'lucide-react';
import type { ChecklistTemplate, Project, User } from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import {
  apiCreateProjectSchedule,
  apiDeleteProjectSchedule,
  apiGetProjectSchedules,
  apiUpdateProjectSchedule,
  type InspectionSchedule,
  type ScheduleFrequency,
} from '../services/schedulesApi';

interface ProjectSchedulesPanelProps {
  project: Project;
  templates: ChecklistTemplate[];
  users: User[];
  currentUser: User;
}

const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export const ProjectSchedulesPanel: React.FC<ProjectSchedulesPanelProps> = ({
  project,
  templates,
  users,
}) => {
  const { lang } = useLanguage();
  const isId = lang === 'id';

  const [schedules, setSchedules] = useState<InspectionSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<InspectionSchedule | null>(null);

  const [title, setTitle] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [frequency, setFrequency] = useState<ScheduleFrequency>('daily');
  const [dayOfWeek, setDayOfWeek] = useState<number>(1);
  const [dayOfMonth, setDayOfMonth] = useState<number>(1);
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [siteZone, setSiteZone] = useState<string>('');
  const [isActive, setIsActive] = useState<boolean>(true);

  const loadSchedules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiGetProjectSchedules(project.id);
      setSchedules(list);
    } catch (err: any) {
      setError(err?.message || (isId ? 'Gagal memuat jadwal rutin.' : 'Failed to load routine schedules.'));
    } finally {
      setLoading(false);
    }
  }, [project.id, isId]);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  const openCreateModal = () => {
    setEditingSchedule(null);
    setTitle('');
    setTemplateId(templates[0]?.id || '');
    setFrequency('daily');
    setDayOfWeek(1);
    setDayOfMonth(1);
    setAssigneeId('');
    setSiteZone(project.zones?.[0]?.name || project.location || '');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEditModal = (s: InspectionSchedule) => {
    setEditingSchedule(s);
    setTitle(s.title);
    setTemplateId(s.templateId);
    setFrequency(s.frequency);
    setDayOfWeek(s.dayOfWeek ?? 1);
    setDayOfMonth(s.dayOfMonth ?? 1);
    setAssigneeId(s.assigneeId || '');
    setSiteZone(s.siteZone || '');
    setIsActive(s.isActive);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !templateId) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        title: title.trim(),
        templateId,
        frequency,
        dayOfWeek: frequency === 'weekly' ? dayOfWeek : null,
        dayOfMonth: frequency === 'monthly' ? dayOfMonth : null,
        assigneeId: assigneeId || null,
        siteZone: siteZone.trim() || null,
        isActive,
      };
      if (editingSchedule) {
        const updated = await apiUpdateProjectSchedule(project.id, editingSchedule.id, payload);
        setSchedules((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      } else {
        const created = await apiCreateProjectSchedule(project.id, payload);
        setSchedules((prev) => [created, ...prev]);
      }
      setModalOpen(false);
    } catch (err: any) {
      setError(err?.message || (isId ? 'Gagal menyimpan jadwal.' : 'Failed to save schedule.'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (s: InspectionSchedule) => {
    try {
      const updated = await apiUpdateProjectSchedule(project.id, s.id, {
        isActive: !s.isActive,
      });
      setSchedules((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (err: any) {
      setError(err?.message || (isId ? 'Gagal memperbarui status jadwal.' : 'Failed to update schedule status.'));
    }
  };

  const handleDelete = async (s: InspectionSchedule) => {
    try {
      await apiDeleteProjectSchedule(project.id, s.id);
      setSchedules((prev) => prev.filter((item) => item.id !== s.id));
    } catch (err: any) {
      setError(err?.message || (isId ? 'Gagal menghapus jadwal.' : 'Failed to delete schedule.'));
    }
  };

  const formatFrequencyLabel = (s: InspectionSchedule) => {
    if (s.frequency === 'daily') return isId ? 'Harian (Hari Kerja)' : 'Daily (Working Days)';
    if (s.frequency === 'weekly') {
      const dayIdx = typeof s.dayOfWeek === 'number' ? s.dayOfWeek : 1;
      const dayName = (isId ? WEEKDAYS_ID : WEEKDAYS_EN)[dayIdx] || `Day ${dayIdx}`;
      return isId ? `Mingguan (${dayName})` : `Weekly (${dayName})`;
    }
    return isId ? `Bulanan (Tgl ${s.dayOfMonth ?? 1})` : `Monthly (Day ${s.dayOfMonth ?? 1})`;
  };

  const formatDateTime = (val?: string | null) => {
    if (!val) return '—';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return val;
    return d.toLocaleString(isId ? 'id-ID' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  };

  return (
    <div className="h-full overflow-y-auto pr-1 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-slate-800" />
            <span>{isId ? 'Jadwal Inspeksi Rutin' : 'Routine Inspection Schedules'}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isId
              ? 'Otomatis membuat draf inspeksi sesuai zona waktu & hari kerja proyek.'
              : 'Automatically generates scheduled inspection drafts per project timezone and working days.'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadSchedules()}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isId ? 'Segarkan' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-3 py-1.5 rounded-lg bg-[#0b0e14] hover:bg-slate-800 text-[#d4f038] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isId ? 'Buat Jadwal Rutin' : 'New Schedule'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {error}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-500">
            {isId ? 'Memuat jadwal rutin...' : 'Loading schedules...'}
          </div>
        ) : schedules.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <CalendarClock className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-xs text-slate-500">
              {isId
                ? 'Belum ada jadwal inspeksi rutin untuk proyek ini.'
                : 'No routine inspection schedules configured for this project yet.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {schedules.map((s) => {
              const tpl = templates.find((t) => t.id === s.templateId);
              const assignee = users.find((u) => u.id === s.assigneeId);
              return (
                <div
                  key={s.id}
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{s.title}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          s.isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-500 border-slate-200'
                        }`}
                      >
                        {s.isActive ? (isId ? 'Aktif' : 'Active') : isId ? 'Dijeda' : 'Paused'}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {formatFrequencyLabel(s)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                      <span>
                        Template: <strong className="text-slate-700">{tpl?.title || s.templateId}</strong>
                      </span>
                      {s.siteZone && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {s.siteZone}
                        </span>
                      )}
                      {assignee && (
                        <span className="inline-flex items-center gap-1">
                          <UserIcon className="w-3 h-3" />
                          {assignee.name}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {isId ? 'Berikutnya:' : 'Next run:'} {formatDateTime(s.nextRunAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(s)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      title={s.isActive ? (isId ? 'Jeda jadwal' : 'Pause') : isId ? 'Aktifkan' : 'Resume'}
                    >
                      {s.isActive ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                          <span>{isId ? 'Jeda' : 'Pause'}</span>
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                          <span>{isId ? 'Aktifkan' : 'Activate'}</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(s)}
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                      title={isId ? 'Edit jadwal' : 'Edit schedule'}
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(s)}
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 hover:border-rose-200 text-slate-500 hover:text-rose-600 cursor-pointer"
                      title={isId ? 'Hapus jadwal' : 'Delete schedule'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900">
                {editingSchedule
                  ? isId
                    ? 'Edit Jadwal Rutin'
                    : 'Edit Routine Schedule'
                  : isId
                    ? 'Buat Jadwal Inspeksi Rutin'
                    : 'Create Routine Schedule'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isId ? 'Judul Jadwal' : 'Schedule Title'}
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={isId ? 'Misal: Inspeksi K3 Harian Area Dermaga' : 'e.g. Daily Wharf HSE Walkdown'}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isId ? 'Master Template Checklist' : 'Master Checklist Template'}
                </label>
                <select
                  required
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
                >
                  <option value="" disabled>
                    {isId ? '-- Pilih Template --' : '-- Select Template --'}
                  </option>
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.title} ({tpl.category})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {isId ? 'Frekuensi' : 'Frequency'}
                  </label>
                  <select
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as ScheduleFrequency)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
                  >
                    <option value="daily">{isId ? 'Harian' : 'Daily'}</option>
                    <option value="weekly">{isId ? 'Mingguan' : 'Weekly'}</option>
                    <option value="monthly">{isId ? 'Bulanan' : 'Monthly'}</option>
                  </select>
                </div>

                {frequency === 'weekly' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {isId ? 'Hari' : 'Day of Week'}
                    </label>
                    <select
                      value={dayOfWeek}
                      onChange={(e) => setDayOfWeek(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
                    >
                      {(isId ? WEEKDAYS_ID : WEEKDAYS_EN).map((dayLabel, idx) => (
                        <option key={dayLabel} value={idx}>
                          {dayLabel}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {frequency === 'monthly' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {isId ? 'Tanggal (1-31)' : 'Day of Month (1-31)'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={dayOfMonth}
                      onChange={(e) => setDayOfMonth(Math.min(31, Math.max(1, Number(e.target.value) || 1)))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {isId ? 'Pelaksana (Opsional)' : 'Assignee (Optional)'}
                  </label>
                  <select
                    value={assigneeId}
                    onChange={(e) => setAssigneeId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
                  >
                    <option value="">{isId ? 'Belum ditentukan' : 'Unassigned'}</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {isId ? 'Zona / Area Site' : 'Site Zone'}
                  </label>
                  <input
                    type="text"
                    value={siteZone}
                    onChange={(e) => setSiteZone(e.target.value)}
                    placeholder={project.location || 'Zone A'}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span className="font-medium text-slate-700">
                  {isId ? 'Aktifkan jadwal ini' : 'Schedule is active'}
                </span>
              </label>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  {isId ? 'Batal' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#0b0e14] text-[#d4f038] font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? (isId ? 'Menyimpan...' : 'Saving...') : isId ? 'Simpan Jadwal' : 'Save Schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
