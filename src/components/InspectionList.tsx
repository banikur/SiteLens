import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  RefreshCw,
  FileSpreadsheet,
  FolderTree,
  ClipboardCheck,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  ArrowUpRight,
  CalendarClock,
  Play,
} from 'lucide-react';
import { InspectionRecord, Project } from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import { apiGetWbsInspections, type WbsInspectionItem } from '../services/api';
import { escapeCsvCell } from '../utils/sanitize';

interface InspectionListProps {
  projects: Project[];
  activeProjectId?: string;
  inspections?: InspectionRecord[];
  onExecuteScheduledDraft?: (inspection: InspectionRecord) => void;
  onOpenSiteWbs: (site: Project) => void;
}

type ScheduledInspectionRecord = InspectionRecord & {
  scheduleId?: string | null;
  scheduledDate?: string | null;
};

type StageStatusFilter =
  | 'all'
  | 'requested'
  | 'submitted'
  | 'in_progress'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'scheduled_drafts';

export const InspectionList: React.FC<InspectionListProps> = ({
  projects,
  activeProjectId,
  inspections = [],
  onExecuteScheduledDraft,
  onOpenSiteWbs,
}) => {
  const { lang } = useLanguage();
  const isId = lang === 'id';

  const [items, setItems] = useState<WbsInspectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [projectFilter, setProjectFilter] = useState<string>(activeProjectId || 'all');
  const [statusFilter, setStatusFilter] = useState<StageStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedNodes, setCollapsedNodes] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (activeProjectId) {
      setProjectFilter(activeProjectId);
    }
  }, [activeProjectId]);

  const loadQueue = async () => {
    setLoading(true);
    try {
      const res = await apiGetWbsInspections();
      setItems(res.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadQueue();
  }, []);

  const effectiveProjectFilter = activeProjectId || projectFilter;

  const scheduledDrafts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (inspections as ScheduledInspectionRecord[]).filter((insp) => {
      const isScheduled = Boolean(insp.scheduleId || insp.scheduledDate);
      if (!isScheduled) return false;
      if (effectiveProjectFilter !== 'all' && insp.projectId !== effectiveProjectFilter) return false;
      if (!q) return true;
      return (
        insp.templateTitle.toLowerCase().includes(q) ||
        insp.projectName.toLowerCase().includes(q) ||
        insp.siteZone.toLowerCase().includes(q) ||
        (insp.scheduledDate || '').toLowerCase().includes(q)
      );
    });
  }, [inspections, effectiveProjectFilter, searchQuery]);

  const filteredItems = useMemo(() => {
    if (statusFilter === 'scheduled_drafts') return [];
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (effectiveProjectFilter !== 'all' && item.projectId !== effectiveProjectFilter) return false;
      if (statusFilter !== 'all' && item.stageStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        item.wbsCode.toLowerCase().includes(q) ||
        item.workNodeName.toLowerCase().includes(q) ||
        item.stageName.toLowerCase().includes(q) ||
        item.projectName.toLowerCase().includes(q) ||
        item.projectCode.toLowerCase().includes(q) ||
        item.assignedRole.toLowerCase().includes(q)
      );
    });
  }, [items, effectiveProjectFilter, statusFilter, searchQuery]);

  const groupedNodes = useMemo(() => {
    const map = new Map<
      string,
      {
        workNodeId: string;
        wbsCode: string;
        workNodeName: string;
        projectId: string;
        projectName: string;
        projectCode: string;
        requiresChecklist: boolean;
        claimedProgressPercent: number;
        verifiedProgressPercent: number;
        stages: WbsInspectionItem[];
      }
    >();

    for (const item of filteredItems) {
      let group = map.get(item.workNodeId);
      if (!group) {
        group = {
          workNodeId: item.workNodeId,
          wbsCode: item.wbsCode,
          workNodeName: item.workNodeName,
          projectId: item.projectId,
          projectName: item.projectName,
          projectCode: item.projectCode,
          requiresChecklist: item.requiresChecklist,
          claimedProgressPercent: item.claimedProgressPercent,
          verifiedProgressPercent: item.verifiedProgressPercent,
          stages: [],
        };
        map.set(item.workNodeId, group);
      }
      group.stages.push(item);
    }

    return Array.from(map.values());
  }, [filteredItems]);

  const projectScopedItems = useMemo(() => {
    if (effectiveProjectFilter === 'all') return items;
    return items.filter((item) => item.projectId === effectiveProjectFilter);
  }, [items, effectiveProjectFilter]);

  const totalRfiPending = projectScopedItems.filter(
    (i) => i.stageStatus === 'requested' || i.stageStatus === 'submitted'
  ).length;
  const totalApproved = projectScopedItems.filter((i) => i.stageStatus === 'approved').length;
  const totalRejected = projectScopedItems.filter((i) => i.stageStatus === 'rejected').length;

  const toggleNode = (nodeId: string) => {
    setCollapsedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const renderStatusBadge = (status: WbsInspectionItem['stageStatus']) => {
    switch (status) {
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" />
            <span>{isId ? 'Disetujui' : 'Approved'}</span>
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
            <XCircle className="w-3 h-3" />
            <span>{isId ? 'Ditolak' : 'Rejected'}</span>
          </span>
        );
      case 'requested':
      case 'submitted':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
            <Clock className="w-3 h-3" />
            <span>
              {status === 'requested'
                ? isId ? 'RFI Diajukan' : 'RFI Requested'
                : isId ? 'Menunggu Verifikasi' : 'Submitted'}
            </span>
          </span>
        );
      case 'in_progress':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
            <AlertCircle className="w-3 h-3" />
            <span>{isId ? 'Sedang Diperiksa' : 'In Progress'}</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
            <span>{isId ? 'Menunggu' : 'Pending'}</span>
          </span>
        );
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Project Code',
      'Project Name',
      'WBS Code',
      'Work Node',
      'Stage Order',
      'Stage Name',
      'Type',
      'Status',
      'Assigned Role',
      'Attempts',
      'Claimed %',
      'Verified %',
    ];
    const rows = filteredItems.map((i) => [
      escapeCsvCell(i.projectCode),
      escapeCsvCell(i.projectName),
      escapeCsvCell(i.wbsCode),
      escapeCsvCell(i.workNodeName),
      escapeCsvCell(String(i.stageOrder)),
      escapeCsvCell(i.stageName),
      escapeCsvCell(i.stageType),
      escapeCsvCell(i.stageStatus),
      escapeCsvCell(i.assignedRole),
      escapeCsvCell(String(i.attemptsCount)),
      escapeCsvCell(`${i.claimedProgressPercent}%`),
      escapeCsvCell(`${i.verifiedProgressPercent}%`),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sitelens_wbs_inspections_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full overflow-y-auto pr-1 space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-slate-800" />
            <span>{isId ? 'Daftar Inspeksi per Node WBS' : 'WBS Node Inspection Queue'}</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {isId
              ? 'Daftar stage inspeksi, status RFI, dan riwayat verifikasi yang terhubung langsung ke tiap paket kerja WBS.'
              : 'Inspection stages, RFI status, and verification history derived directly from WBS work nodes.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadQueue()}
            disabled={loading}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isId ? 'Segarkan' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredItems.length === 0}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-slate-500 font-medium block">{isId ? 'Total Node WBS' : 'WBS Nodes'}</span>
          <span className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5 block">
            {groupedNodes.length}
          </span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-slate-500 font-medium block">{isId ? 'Menunggu Inspeksi / RFI' : 'Pending RFI / Review'}</span>
          <span className="text-2xl font-extrabold text-amber-600 tabular-nums mt-0.5 block">
            {totalRfiPending}
          </span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-slate-500 font-medium block">{isId ? 'Stage Disetujui' : 'Approved Stages'}</span>
          <span className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-0.5 block">
            {totalApproved}
          </span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-slate-500 font-medium block">{isId ? 'Perlu Perbaikan (Ditolak)' : 'Rejected / Rework'}</span>
          <span className="text-2xl font-extrabold text-rose-600 tabular-nums mt-0.5 block">
            {totalRejected}
          </span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isId
                ? 'Cari kode WBS, nama pekerjaan, stage, atau proyek...'
                : 'Search WBS code, work node, stage, or project...'
            }
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-800"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!activeProjectId && (
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white font-medium text-slate-800"
            >
              <option value="all">{isId ? 'Semua Site / Proyek' : 'All Sites / Projects'}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.code})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() =>
              setStatusFilter((prev) => (prev === 'scheduled_drafts' ? 'all' : 'scheduled_drafts'))
            }
            className={`px-2.5 py-2 rounded-lg border font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              statusFilter === 'scheduled_drafts'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            <span>{isId ? 'Draf Terjadwal' : 'Scheduled Drafts'}</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                statusFilter === 'scheduled_drafts'
                  ? 'bg-white/20 text-white'
                  : 'bg-indigo-50 text-indigo-700'
              }`}
            >
              {scheduledDrafts.length}
            </span>
          </button>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StageStatusFilter)}
            className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white font-medium text-slate-800"
          >
            <option value="all">{isId ? 'Status: Semua' : 'Status: All'}</option>
            <option value="scheduled_drafts">{isId ? 'Draf Terjadwal' : 'Scheduled Drafts'}</option>
            <option value="requested">{isId ? 'RFI Diajukan' : 'RFI Requested'}</option>
            <option value="submitted">{isId ? 'Menunggu Verifikasi' : 'Submitted'}</option>
            <option value="in_progress">{isId ? 'Sedang Diperiksa' : 'In Progress'}</option>
            <option value="pending">{isId ? 'Menunggu' : 'Pending'}</option>
            <option value="approved">{isId ? 'Disetujui' : 'Approved'}</option>
            <option value="rejected">{isId ? 'Ditolak' : 'Rejected'}</option>
          </select>
        </div>
      </div>

      {/* Routine Scheduled Drafts Section */}
      {(statusFilter === 'all' || statusFilter === 'scheduled_drafts') &&
        scheduledDrafts.length > 0 && (
          <div className="bg-white rounded-xl border border-indigo-200 shadow-xs overflow-hidden">
            <div className="px-4 py-2.5 bg-indigo-50/70 border-b border-indigo-100 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-950">
                <CalendarClock className="w-4 h-4 text-indigo-600" />
                <span>
                  {isId ? 'Draf Inspeksi Terjadwal (Otomatis)' : 'Routine Scheduled Inspection Drafts'}
                </span>
              </div>
              <span className="text-[11px] font-mono font-semibold text-indigo-700">
                {scheduledDrafts.length} {isId ? 'item' : 'item(s)'}
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {scheduledDrafts.map((draft) => (
                <div
                  key={draft.id}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">{draft.templateTitle}</span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                        <CalendarClock className="w-3 h-3" />
                        <span>{isId ? 'Terjadwal' : 'Scheduled'}</span>
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 uppercase">
                        {draft.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span>{draft.projectName}</span>
                      <span>• {draft.siteZone}</span>
                      {draft.scheduledDate && (
                        <span className="font-mono text-indigo-700">
                          • {isId ? 'Tanggal:' : 'Date:'} {draft.scheduledDate}
                        </span>
                      )}
                    </div>
                  </div>
                  {onExecuteScheduledDraft && (
                    <button
                      type="button"
                      onClick={() => onExecuteScheduledDraft(draft)}
                      className="px-3 py-1.5 rounded-lg bg-[#0b0e14] hover:bg-slate-800 text-[#d4f038] font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      <span>{isId ? 'Isi Ceklis' : 'Execute'}</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

      {/* Grouped per WBS Node Table */}
      {statusFilter !== 'scheduled_drafts' && (
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-500">
            {isId ? 'Memuat daftar inspeksi WBS...' : 'Loading WBS inspections...'}
          </div>
        ) : groupedNodes.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">
            {isId
              ? 'Belum ada stage inspeksi pada node WBS yang cocok dengan filter.'
              : 'No WBS inspection stages match the current filters.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {groupedNodes.map((node) => {
              const isCollapsed = collapsedNodes.has(node.workNodeId);
              const targetProject = projects.find((p) => p.id === node.projectId);
              return (
                <div key={node.workNodeId} className="bg-white">
                  <div className="px-4 py-3 bg-slate-50/80 hover:bg-slate-100/80 flex flex-wrap items-center justify-between gap-3 transition-colors">
                    <button
                      type="button"
                      onClick={() => toggleNode(node.workNodeId)}
                      className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                      <span className="px-2 py-0.5 rounded bg-slate-900 text-[#d4f038] font-mono text-[11px] font-bold shrink-0">
                        {node.wbsCode}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {node.workNodeName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {node.projectName} ({node.projectCode}) • {node.stages.length}{' '}
                          {isId ? 'tahapan' : 'stage(s)'}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-3 shrink-0 text-[11px]">
                      <div className="hidden sm:flex items-center gap-2 font-mono">
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                          Claimed {node.claimedProgressPercent}%
                        </span>
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Verified {node.verifiedProgressPercent}%
                        </span>
                      </div>
                      {targetProject && (
                        <button
                          type="button"
                          onClick={() => onOpenSiteWbs(targetProject)}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-900 hover:text-[#d4f038] hover:border-slate-900 text-slate-800 font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <FolderTree className="w-3.5 h-3.5" />
                          <span>{isId ? 'Buka WBS' : 'Open WBS'}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {!isCollapsed && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-white border-y border-slate-100 text-[11px] text-slate-500">
                          <tr>
                            <th className="py-2 px-4 pl-10">{isId ? 'Tahapan / Stage' : 'Stage'}</th>
                            <th className="py-2 px-3">{isId ? 'Peran Pelaksana' : 'Assigned Role'}</th>
                            <th className="py-2 px-3">{isId ? 'Percobaan' : 'Attempts'}</th>
                            <th className="py-2 px-4 text-right">{isId ? 'Status' : 'Status'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {node.stages.map((st) => (
                            <tr key={st.stageId} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-4 pl-10">
                                <div className="font-semibold text-slate-800">
                                  {st.stageOrder}. {st.stageName}
                                </div>
                                {st.lastRejectionReason && (
                                  <div className="text-[11px] text-rose-600 mt-0.5">
                                    {isId ? 'Catatan penolakan:' : 'Rejection note:'} {st.lastRejectionReason}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">{st.assignedRole}</td>
                              <td className="py-2.5 px-3 font-mono text-slate-600">
                                {st.attemptsCount}x
                              </td>
                              <td className="py-2.5 px-4 text-right">{renderStatusBadge(st.stageStatus)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}
    </div>
  );
};
