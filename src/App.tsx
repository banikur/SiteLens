import React, { useState, useEffect, useCallback, useContext, Suspense, lazy } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ChecklistTemplate,
  InspectionRecord,
  CorrectiveAction,
  Project,
  SCurveSummary,
  User,
  ActionStatus,
  WorkNode,
} from './types';
import {
  getStoredTemplates,
  saveTemplate,
  deleteTemplate,
  duplicateTemplate,
  getStoredInspections,
  saveInspection,
  deleteInspection,
  getStoredActions,
  saveAction,
  updateActionStatus,
  getStoredProjects,
  saveProject,
  getStoredUsers,
  getActiveUser,
  setActiveUser,
  resetDemoData,
  syncBuiltInDataLanguage,
} from './services/storage';
import { LanguageProvider, useLanguage } from './i18n/LanguageContext';
import { Language } from './i18n/translations';
import { usePermission, PERMISSIONS } from './hooks/usePermission';

import { Navigation, ActiveTab } from './components/Navigation';
import { Dashboard } from './components/Dashboard';
import { InspectionReviewModal } from './components/InspectionReviewModal';
import type { ProjectWorkspaceTab } from './components/ProjectsManager';

const ChecklistBuilder = lazy(() =>
  import('./components/ChecklistBuilder').then((m) => ({ default: m.ChecklistBuilder }))
);
const TemplateLibrary = lazy(() =>
  import('./components/TemplateLibrary').then((m) => ({ default: m.TemplateLibrary }))
);
const InspectionExecution = lazy(() =>
  import('./components/InspectionExecution').then((m) => ({ default: m.InspectionExecution }))
);
const InspectionList = lazy(() =>
  import('./components/InspectionList').then((m) => ({ default: m.InspectionList }))
);
const CorrectiveActions = lazy(() =>
  import('./components/CorrectiveActions').then((m) => ({ default: m.CorrectiveActions }))
);
const ProjectsManager = lazy(() =>
  import('./components/ProjectsManager').then((m) => ({ default: m.ProjectsManager }))
);
const TeamManagement = lazy(() =>
  import('./components/TeamManagement').then((m) => ({ default: m.TeamManagement }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const TenantComplianceView = lazy(() =>
  import('./components/TenantComplianceView').then((m) => ({ default: m.TenantComplianceView }))
);
const ProjectSetupStudio = lazy(() =>
  import('./components/ProjectSetupStudio').then((m) => ({ default: m.ProjectSetupStudio }))
);
const ProjectSchedulesPanel = lazy(() =>
  import('./components/ProjectSchedulesPanel').then((m) => ({ default: m.ProjectSchedulesPanel }))
);
const ProjectGovernancePanel = lazy(() =>
  import('./components/ProjectGovernancePanel').then((m) => ({ default: m.ProjectGovernancePanel }))
);
const SCurveChart = lazy(() =>
  import('./components/SCurveChart').then((m) => ({ default: m.SCurveChart }))
);

const ENABLE_COMPLIANCE = import.meta.env.VITE_ENABLE_COMPLIANCE === 'true';

const VALID_PROJECT_TABS: ProjectWorkspaceTab[] = [
  'dashboard',
  'wbs',
  'inspections',
  'capa',
  'schedules',
  'governance',
];

function resolveProjectWorkspaceRoute(pathname: string): {
  projectId: string | null;
  tab: ProjectWorkspaceTab;
} {
  const segs = pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  if (segs[0]?.toLowerCase() === 'projects' && segs[1]) {
    const projectId = decodeURIComponent(segs[1]);
    const rawTab = segs[2]?.toLowerCase() as ProjectWorkspaceTab | undefined;
    const tab = rawTab && VALID_PROJECT_TABS.includes(rawTab) ? rawTab : 'dashboard';
    return { projectId, tab };
  }
  return { projectId: null, tab: 'dashboard' };
}

const TAB_TO_PATH: Record<ActiveTab, string> = {
  dashboard: '/dashboard',
  projects: '/projects',
  inspections: '/inspections',
  team: '/team',
  settings: '/settings',
  builder: '/builder',
  templates: '/templates',
  actions: '/actions',
  compliance: '/compliance',
  analytics: '/dashboard',
};

function resolveTabFromPath(pathname: string): ActiveTab {
  const seg = pathname.replace(/^\/+|\/+$/g, '').split('/')[0]?.toLowerCase() || 'dashboard';
  if (seg in TAB_TO_PATH) return seg as ActiveTab;
  return 'dashboard';
}
import { AITemplateGeneratorModal } from './components/AITemplateGeneratorModal';
import { OcrScannerModal } from './components/OcrScannerModal';
import { AuthScreen } from './components/AuthScreen';
import { DemoTourModal } from './components/DemoTourModal';
import { SecuritySettingsModal } from './components/SecuritySettingsModal';
import { GlobalSearch } from './components/GlobalSearch';
import { AuthContext, AuthProvider } from './context/AuthContext';
import {
  AuthenticatedUser,
  fetchCurrentUser,
  fetchHealth,
  logoutSession,
} from './services/authClient';
import {
  apiDeleteInspection,
  apiDeleteTemplate,
  apiImportTemplates,
  apiReviewInspection,
  apiSaveAction,
  apiSaveProject,
  apiUpdateProject,
  apiSaveTemplate,
  apiSubmitInspection,
  apiUpdateActionStatus,
  apiGetProjectWbs,
  apiGetProjectSCurve,
  fetchAllAppData,
} from './services/api';
import {
  cacheReferenceData,
  getCachedReferenceData,
  getPendingSyncCount,
  queueOfflineInspection,
  syncOfflineQueue,
} from './services/offlineQueue';

function SiteLensWorkspace() {
  const { lang, t } = useLanguage();
  const authCtx = useContext(AuthContext);
  const { can, isLoading: isLoadingPerms } = usePermission();
  const location = useLocation();
  const navigate = useNavigate();
  const currentTab: ActiveTab = resolveTabFromPath(location.pathname);
  const { projectId: routeProjectId, tab: routeProjectTab } = resolveProjectWorkspaceRoute(
    location.pathname
  );
  const [selectedWorkspaceProject, setSelectedWorkspaceProject] = useState<Project | null>(null);

  useEffect(() => {
    authCtx?.setActiveProjectId(routeProjectId);
  }, [routeProjectId, authCtx]);
  const setCurrentTab = useCallback(
    (tab: ActiveTab) => {
      const target = TAB_TO_PATH[tab] || '/projects';
      if (location.pathname !== target) {
        navigate(target);
      }
    },
    [location.pathname, navigate]
  );

  useEffect(() => {
    if (location.pathname === '/' || location.pathname === '') {
      navigate('/projects', { replace: true });
      return;
    }
    if (!ENABLE_COMPLIANCE && currentTab === 'compliance') {
      navigate('/projects', { replace: true });
    }
  }, [location.pathname, currentTab, navigate]);

  const [initialStudioSite, setInitialStudioSite] = useState<Project | null>(null);

  // Core Data States
  const [templates, setTemplates] = useState<ChecklistTemplate[]>([]);
  const [inspections, setInspections] = useState<InspectionRecord[]>([]);
  const [actions, setActions] = useState<CorrectiveAction[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [currentUser, setCurrentUser] = useState<User>(getActiveUser());

  // Interactive Sub-views & Modals
  const [editingTemplate, setEditingTemplate] = useState<ChecklistTemplate | null>(null);
  const [executingTemplate, setExecutingTemplate] = useState<ChecklistTemplate | null>(null);
  const [selectedInspectionForReview, setSelectedInspectionForReview] =
    useState<InspectionRecord | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [ocrCloneModalOpen, setOcrCloneModalOpen] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [authUser, setAuthUser] = useState<AuthenticatedUser | null>(null);
  const [tourModalOpen, setTourModalOpen] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [securityPromptDismissed, setSecurityPromptDismissed] = useState<boolean>(() => {
    try {
      return typeof sessionStorage !== 'undefined' && sessionStorage.getItem('sitelens_security_prompt_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);

  useEffect(() => {
    let active = true;
    (async () => {
      const health = await fetchHealth();
      if (!active) return;
      if (health?.database === 'connected') {
        setAuthEnabled(true);
        const me = await fetchCurrentUser();
        if (!active) return;
        if (me) {
          setAuthUser(me);
          setCurrentUser(me);
        }
      }
      setAuthChecking(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const refreshAllData = async () => {
    if (authEnabled && authUser) {
      try {
        const data = await fetchAllAppData();
        setTemplates(data.templates);
        setInspections(data.inspections);
        setActions(data.actions);
        setProjects(data.projects);
        setUsers(data.users);
        await cacheReferenceData(data.templates, data.projects);
        setPendingSyncCount(await getPendingSyncCount());
        return;
      } catch (err) {
        console.error('Failed to fetch data from server, falling back to offline cache:', err);
        const cached = await getCachedReferenceData();
        if (cached.templates.length > 0) setTemplates(cached.templates);
        if (cached.projects.length > 0) setProjects(cached.projects);
        setPendingSyncCount(await getPendingSyncCount());
        return;
      }
    }
    setTemplates(getStoredTemplates());
    setInspections(getStoredInspections());
    setActions(getStoredActions());
    setProjects(getStoredProjects());
    setUsers(getStoredUsers());
    setCurrentUser(getActiveUser());
  };

  const handleSyncOfflineQueue = async () => {
    if (!authEnabled || !authUser || !navigator.onLine) return;
    const { synced } = await syncOfflineQueue();
    setPendingSyncCount(await getPendingSyncCount());
    if (synced > 0) {
      await refreshAllData();
    }
  };

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void handleSyncOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [authEnabled, authUser?.id]);

  // Load from Storage / API on mount and when auth or language changes
  useEffect(() => {
    if (authChecking) return;
    if (!authEnabled) {
      syncBuiltInDataLanguage(lang);
    }
    void refreshAllData();
  }, [lang, authChecking, authEnabled, authUser?.id]);

  // User Switcher Handler
  const handleSwitchUser = (userId: string) => {
    const updated = setActiveUser(userId);
    setCurrentUser(updated);
    if (authUser) {
      setAuthUser({
        ...updated,
        username: updated.id,
        hasPin: true,
        passkeysCount: 1,
      });
    }
  };

  // Reset Demo Data
  const handleResetDemoData = () => {
    if (confirm(t.nav.resetConfirm)) {
      resetDemoData(lang);
      refreshAllData();
      setEditingTemplate(null);
      setExecutingTemplate(null);
      setSelectedInspectionForReview(null);
      setCurrentTab('dashboard');
    }
  };

  // Template Handlers
  const handleSaveTemplate = async (template: ChecklistTemplate) => {
    if (authEnabled && authUser) {
      const saved = await apiSaveTemplate(template);
      setTemplates((prev) => {
        const idx = prev.findIndex((t) => t.id === saved.id);
        return idx >= 0 ? prev.map((t) => (t.id === saved.id ? saved : t)) : [saved, ...prev];
      });
    } else {
      const updated = saveTemplate(template);
      setTemplates(updated);
    }
    setEditingTemplate(null);
    setCurrentTab('templates');
  };

  const handleDuplicateTemplate = async (id: string) => {
    if (authEnabled && authUser) {
      const orig = templates.find((t) => t.id === id);
      if (!orig) return;
      const copy: ChecklistTemplate = {
        ...orig,
        id: `tmpl-${Date.now()}`,
        title: `${orig.title} (Copy)`,
        authorName: currentUser.name,
        authorRole: currentUser.role,
      };
      const saved = await apiSaveTemplate(copy);
      setTemplates((prev) => [saved, ...prev]);
      setEditingTemplate(saved);
      setCurrentTab('builder');
      return;
    }
    const { templates: updated, newTemplate } = duplicateTemplate(id);
    setTemplates(updated);
    if (newTemplate) {
      setEditingTemplate(newTemplate);
      setCurrentTab('builder');
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    if (authEnabled && authUser) {
      await apiDeleteTemplate(id);
      setTemplates((prev) => prev.filter((t) => t.id !== id));
      return;
    }
    const updated = deleteTemplate(id);
    setTemplates(updated);
  };

  const handleStartInspection = (template: ChecklistTemplate) => {
    setExecutingTemplate(template);
  };

  // Inspection Handlers
  const handleCompleteInspection = async (
    record: InspectionRecord,
    failedItemsCount: number
  ) => {
    let savedRecord = record;
    if (authEnabled && authUser) {
      if (!navigator.onLine) {
        savedRecord = await queueOfflineInspection(record, failedItemsCount);
        setInspections((prev) => [savedRecord, ...prev]);
        setPendingSyncCount(await getPendingSyncCount());
        setExecutingTemplate(null);
        setCurrentTab('inspections');
        return;
      }
      try {
        savedRecord = await apiSubmitInspection(record);
        setInspections((prev) => [savedRecord, ...prev]);
      } catch {
        savedRecord = await queueOfflineInspection(record, failedItemsCount);
        setInspections((prev) => [savedRecord, ...prev]);
        setPendingSyncCount(await getPendingSyncCount());
        setExecutingTemplate(null);
        setCurrentTab('inspections');
        return;
      }
    } else {
      const updated = saveInspection(record);
      setInspections(updated);
    }

    if (failedItemsCount > 0) {
      const newAction: CorrectiveAction = {
        id: `act-${Math.floor(100 + Math.random() * 900)}`,
        inspectionId: savedRecord.id,
        inspectionTitle: savedRecord.templateTitle,
        projectId: savedRecord.projectId,
        projectName: savedRecord.projectName,
        siteZone: savedRecord.siteZone,
        fieldLabel:
          lang === 'id'
            ? `Temuan ketidaksesuaian pada ${savedRecord.templateTitle}`
            : `Non-conformance flagged in ${savedRecord.templateTitle}`,
        issueDescription:
          savedRecord.notes ||
          (lang === 'id'
            ? `${failedItemsCount} poin pemeriksaan ditandai GAGAL saat inspeksi lapangan. Diperlukan tindakan perbaikan sebelum verifikasi ulang engineer.`
            : `${failedItemsCount} checkpoint(s) marked as FAIL during field inspection. Remedial rectification required before engineer re-inspection.`),
        severity: failedItemsCount >= 3 ? 'critical' : 'high',
        assignedToName:
          lang === 'id' ? 'Mandor Pelaksana Terkait' : 'Assigned Site Trade Lead',
        assignedToRole: 'Subcontractor Foreman',
        dueDate: new Date(Date.now() + 4 * 86400000).toISOString().split('T')[0],
        status: 'OPEN',
        createdAt: new Date().toISOString(),
        evidencePhotoUrl: savedRecord.evidencePhotos[0]?.url,
      };
      if (authEnabled && authUser) {
        const savedAction = await apiSaveAction(newAction);
        setActions((prev) => [savedAction, ...prev]);
      } else {
        const updatedActions = saveAction(newAction);
        setActions(updatedActions);
      }
    }

    setExecutingTemplate(null);
    setCurrentTab('inspections');
  };

  const handleDeleteInspection = async (id: string) => {
    if (authEnabled && authUser) {
      await apiDeleteInspection(id);
      setInspections((prev) => prev.filter((i) => i.id !== id));
      return;
    }
    const updated = deleteInspection(id);
    setInspections(updated);
  };

  // Verification & Sign-off Handlers
  const handleApproveInspection = async (id: string, notes: string) => {
    if (authEnabled && authUser) {
      try {
        const updatedRecord = await apiReviewInspection(id, 'approved', notes);
        setInspections((prev) => prev.map((i) => (i.id === id ? updatedRecord : i)));
        setSelectedInspectionForReview(null);
      } catch (err: any) {
        alert(err?.message || 'Approval failed.');
      }
      return;
    }

    const target = inspections.find((i) => i.id === id);
    if (!target) return;

    const updated = saveInspection({
      ...target,
      status: 'approved',
      reviewedBy: currentUser.name,
      reviewedRole: currentUser.role,
      reviewedAt: new Date().toLocaleString([], {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      reviewNotes:
        notes ||
        (lang === 'id'
          ? `Diverifikasi & disertifikasi sesuai standar oleh ${currentUser.name} (${currentUser.role}).`
          : `Verified & certified in compliance by ${currentUser.name} (${currentUser.role}).`),
    });

    setInspections(updated);
    setSelectedInspectionForReview(null);
  };

  const handleRejectInspection = async (id: string, notes: string) => {
    if (authEnabled && authUser) {
      try {
        const updatedRecord = await apiReviewInspection(id, 'rejected', notes);
        setInspections((prev) => prev.map((i) => (i.id === id ? updatedRecord : i)));
        setSelectedInspectionForReview(null);
      } catch (err: any) {
        alert(err?.message || 'Rejection failed.');
      }
      return;
    }

    const target = inspections.find((i) => i.id === id);
    if (!target) return;

    const updated = saveInspection({
      ...target,
      status: 'rejected',
      reviewedBy: currentUser.name,
      reviewedRole: currentUser.role,
      reviewedAt: new Date().toLocaleString([], {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      reviewNotes:
        notes ||
        (lang === 'id'
          ? `Ditolak dengan instruksi perbaikan oleh ${currentUser.name}.`
          : `Rejected with rectification directives issued by ${currentUser.name}.`),
    });

    setInspections(updated);
    setSelectedInspectionForReview(null);
  };

  // Action Items Handlers
  const handleUpdateActionStatus = async (
    id: string,
    status: ActionStatus,
    notes?: string
  ) => {
    if (authEnabled && authUser) {
      const updatedAction = await apiUpdateActionStatus(id, status, notes);
      setActions((prev) => prev.map((a) => (a.id === id ? updatedAction : a)));
      return;
    }
    const updated = updateActionStatus(id, status, notes);
    setActions(updated);
  };

  const handleAddAction = async (action: CorrectiveAction) => {
    if (authEnabled && authUser) {
      const saved = await apiSaveAction(action);
      setActions((prev) => [saved, ...prev]);
      return;
    }
    const updated = saveAction(action);
    setActions(updated);
  };

  // Project Handlers
  const handleAddProject = async (project: Project & { teamMembers?: Array<{ userId: string; roleId: string }> }) => {
    if (authEnabled && authUser) {
      const saved = await apiSaveProject(project);
      setProjects((prev) => [saved, ...prev]);
      return;
    }
    const updated = saveProject(project);
    setProjects(updated);
  };

  const handleUpdateProject = async (
    projectId: string,
    data: Partial<Project> & { teamMembers?: Array<{ userId: string; roleId: string }> }
  ) => {
    if (authEnabled && authUser) {
      const res = await apiUpdateProject(projectId, data);
      setProjects((prev) => prev.map((p) => (p.id === projectId ? { ...p, ...res.project } : p)));
      return;
    }
    setProjects((prev) => prev.map((p) => (p.id === projectId ? { ...p, ...data } : p)));
  };

  const pendingReviewsCount = inspections.filter(
    (i) => i.status === 'under_review'
  ).length;
  const openActionsCount = actions.filter(
    (a) => a.status === 'OPEN' || a.status === 'IN_PROGRESS' || a.status === 'PENDING_VERIFICATION'
  ).length;

  const activeWorkspaceProject = routeProjectId
    ? projects.find((p) => p.id === routeProjectId) ||
      (selectedWorkspaceProject?.id === routeProjectId ? selectedWorkspaceProject : null)
    : null;

  const [workspaceNodes, setWorkspaceNodes] = useState<WorkNode[]>([]);
  const [workspaceScurve, setWorkspaceScurve] = useState<SCurveSummary | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    if (!routeProjectId) return;
    try {
      const [wbsRes, scurveRes] = await Promise.all([
        apiGetProjectWbs(routeProjectId).catch(() => ({ nodes: [] })),
        apiGetProjectSCurve(routeProjectId).catch(() => ({ scurve: null })),
      ]);
      setWorkspaceNodes(wbsRes.nodes || []);
      setWorkspaceScurve((scurveRes as { scurve?: SCurveSummary | null }).scurve || null);
    } catch {
      // ignore workspace preload error
    }
  }, [routeProjectId]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const currentTabLabel = () => {
    if (executingTemplate) return t.nav.fieldExecution;
    if (editingTemplate || currentTab === 'builder')
      return t.nav.checklistDesigner;
    if (currentTab === 'compliance')
      return lang === 'id' ? 'Kepatuhan Ganda & Profil' : 'Dual-Compliance & Tenant Profile';
    return (t.nav as Record<string, string>)[currentTab] || currentTab;
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-300 text-xs font-medium">
        Loading SiteLens...
      </div>
    );
  }

  if (!authUser) {
    return (
      <AuthScreen
        onAuthenticated={(user) => {
          setAuthUser(user);
          setCurrentUser(user);
          authCtx?.setUser(user);
          void authCtx?.refreshPermissions();
          // Demo tour modal disabled temporarily for palette redesign
        }}
        onStartGuidedTour={() => {
          // Demo tour modal disabled temporarily for palette redesign
        }}
      />
    );
  }

  return (
    <div className="h-screen w-screen bg-slate-50 flex flex-col lg:flex-row text-slate-800 font-sans antialiased overflow-hidden">
      {/* SIDEBAR NAVIGATION */}
      <Navigation
        currentTab={currentTab}
        onSelectTab={(tab) => {
          setEditingTemplate(null);
          setExecutingTemplate(null);
          setCurrentTab(tab);
        }}
        activeUser={currentUser}
        allUsers={users}
        onSwitchUser={handleSwitchUser}
        onResetData={handleResetDemoData}
        onNewTemplate={() => {
          setEditingTemplate(null);
          setExecutingTemplate(null);
          setCurrentTab('builder');
        }}
        onOpenAIGenerator={() => setAiModalOpen(true)}
        pendingReviewsCount={pendingReviewsCount}
        openActionsCount={openActionsCount}
        totalTemplatesCount={templates.length}
        authEnabled={authEnabled}
        onOpenSecurity={() => setSecurityModalOpen(true)}
        onOpenTour={() => setTourModalOpen(true)}
        onLogout={async () => {
          try {
            await logoutSession();
          } catch { }
          setAuthUser(null);
          setSelectedWorkspaceProject(null);
          authCtx?.setUser(null);
          navigate('/projects', { replace: true });
        }}
        isOnline={isOnline}
        pendingSyncCount={pendingSyncCount}
        onSyncNow={() => void handleSyncOfflineQueue()}
      />

      {/* MAIN VIEW CONTAINER */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Bar Contract */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-6 shrink-0">
          {/* Zone 1: Contextual Breadcrumb */}
          <div className="flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap shrink-0">
            <span className="font-bold text-slate-900">SiteLens</span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-700 font-semibold">
              {currentTabLabel()}
            </span>
            {executingTemplate && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-mono text-slate-500 truncate max-w-xs">
                  {executingTemplate.title}
                </span>
              </>
            )}
          </div>

          {/* Zone 2: Global Search Bar & Command Palette */}
          <div className="flex-1 max-w-md mx-auto px-2">
            <GlobalSearch
              projects={projects}
              templates={templates}
              inspections={inspections}
              actions={actions}
              onNavigateTab={(tab) => {
                setCurrentTab(tab);
                setExecutingTemplate(null);
                setEditingTemplate(null);
              }}
              onSelectProject={(proj) => {
                navigate(`/projects/${encodeURIComponent(proj.id)}/dashboard`);
                setExecutingTemplate(null);
                setEditingTemplate(null);
              }}
              onSelectTemplate={(tmpl) => {
                setExecutingTemplate(tmpl);
              }}
              onSelectInspection={() => {
                setCurrentTab('inspections');
                setExecutingTemplate(null);
                setEditingTemplate(null);
              }}
              onSelectAction={() => {
                setCurrentTab('actions');
                setExecutingTemplate(null);
                setEditingTemplate(null);
              }}
            />
          </div>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
          {executingTemplate ? (
              <button
                onClick={() => setExecutingTemplate(null)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                {t.nav.exitInspection}
              </button>
            ) : editingTemplate || currentTab === 'builder' ? (
              <button
                onClick={() => {
                  setEditingTemplate(null);
                  setCurrentTab('templates');
                }}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                {t.nav.closeBuilder}
              </button>
            ) : !isLoadingPerms &&
              can(PERMISSIONS.INSPECTION_ROUTINE) &&
              !can(PERMISSIONS.MASTERPROJECT_MANAGE) &&
              templates.length > 0 ? (
              <button
                onClick={() => {
                  setExecutingTemplate(templates[0]);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap shadow-xs cursor-pointer"
              >
                {t.nav.quickPerform}
              </button>
            ) : null}
          </div>
        </header>

        {/* Dynamic Main Body Content */}
        <main className="p-3 sm:p-3.5 flex-1 min-h-0 overflow-hidden flex flex-col">
          {authEnabled &&
            authUser &&
            !authUser.hasPin &&
            (authUser.passkeysCount ?? 0) === 0 &&
            !securityPromptDismissed && (
              <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-amber-500/20 text-amber-700 font-bold shrink-0">
                    !
                  </span>
                  <span className="font-medium">
                    {lang === 'id'
                      ? 'Aktifkan PIN Cepat (4-6 digit) atau Sidik Jari / Passkey agar login lapangan lebih praktis.'
                      : 'Set up a Quick PIN (4-6 digits) or Fingerprint / Passkey for faster field sign-in.'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSecurityModalOpen(true)}
                    className="px-3 py-1 rounded-lg bg-slate-900 text-[#d4f038] font-bold hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {lang === 'id' ? 'Atur Sekarang' : 'Set Up Now'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSecurityPromptDismissed(true);
                      try {
                        sessionStorage.setItem('sitelens_security_prompt_dismissed', '1');
                      } catch {
                        // ignore storage error
                      }
                    }}
                    className="px-2 py-1 rounded-lg text-amber-800 hover:bg-amber-100 font-medium cursor-pointer"
                  >
                    {lang === 'id' ? 'Nanti' : 'Later'}
                  </button>
                </div>
              </div>
            )}
          <Suspense
            fallback={
              <div className="p-6 text-xs text-slate-500">
                {lang === 'id' ? 'Memuat halaman...' : 'Loading view...'}
              </div>
            }
          >
          {executingTemplate ? (
            <InspectionExecution
              template={executingTemplate}
              projects={projects}
              currentUser={currentUser}
              onComplete={handleCompleteInspection}
              onCancel={() => setExecutingTemplate(null)}
            />
          ) : currentTab === 'builder' || editingTemplate ? (
            <ChecklistBuilder
              initialTemplate={editingTemplate}
              currentUser={currentUser}
              onSave={handleSaveTemplate}
              onOpenAIGenerator={() => setAiModalOpen(true)}
              onCancel={() => {
                setEditingTemplate(null);
                setCurrentTab('templates');
              }}
            />
          ) : currentTab === 'dashboard' ? (
            <Dashboard
              templates={templates}
              inspections={inspections}
              actions={actions}
              projects={projects}
              currentUser={currentUser}
              onExecuteTemplate={handleStartInspection}
              onReviewInspection={(insp) => setSelectedInspectionForReview(insp)}
              onNavigateToTemplates={() => setCurrentTab('templates')}
              onNavigateToInspections={() => setCurrentTab('inspections')}
              onNavigateToActions={() => setCurrentTab('actions')}
              onNavigateToProjects={() => setCurrentTab('projects')}
              onOpenSiteWbs={(site) => {
                navigate(`/projects/${encodeURIComponent(site.id)}/wbs`);
              }}
              onNewTemplate={() => {
                setEditingTemplate(null);
                setCurrentTab('builder');
              }}
              onOpenAIGenerator={() => setAiModalOpen(true)}
            />
          ) : currentTab === 'templates' ? (
            <TemplateLibrary
              templates={templates}
              onExecute={handleStartInspection}
              onEdit={(tpl) => {
                setEditingTemplate(tpl);
                setCurrentTab('builder');
              }}
              onDuplicate={handleDuplicateTemplate}
              onDelete={handleDeleteTemplate}
              onCreateNew={() => {
                setEditingTemplate(null);
                setCurrentTab('builder');
              }}
              onOpenAIGenerator={() => setAiModalOpen(true)}
              onOpenOcr={() => setOcrCloneModalOpen(true)}
              onImportTemplates={async (imported) => {
                if (authEnabled && authUser) {
                  await apiImportTemplates(imported);
                  await refreshAllData();
                } else {
                  let updated = templates;
                  for (const tItem of imported) {
                    updated = saveTemplate(tItem);
                  }
                  setTemplates(updated);
                }
              }}
            />
          ) : currentTab === 'inspections' ? (
            <InspectionList
              projects={projects}
              inspections={inspections}
              onOpenSiteWbs={(site) => {
                navigate(`/projects/${encodeURIComponent(site.id)}/wbs`);
              }}
            />
          ) : currentTab === 'actions' ? (
            <CorrectiveActions
              actions={actions}
              projects={projects}
              onUpdateStatus={handleUpdateActionStatus}
              onAddAction={handleAddAction}
            />
          ) : currentTab === 'projects' && activeWorkspaceProject ? (
            <div className="h-full flex flex-col space-y-2.5 overflow-hidden">
              {/* Project Workspace Header & Sub-Tabs */}
              <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => navigate('/projects')}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer shrink-0"
                  >
                    ← {lang === 'id' ? 'Master Project' : 'Master Projects'}
                  </button>
                  <span className="px-2 py-0.5 rounded bg-[#0b0e14] text-[#d4f038] font-mono text-[11px] font-bold shrink-0">
                    {activeWorkspaceProject.code}
                  </span>
                  <span className="text-sm font-bold text-slate-900 truncate">
                    {activeWorkspaceProject.name}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1 text-xs">
                  {(
                    [
                      { id: 'dashboard', label: lang === 'id' ? 'Dashboard & Kurva S' : 'Dashboard & S-Curve' },
                      { id: 'wbs', label: lang === 'id' ? 'WBS & Setup' : 'WBS & Setup' },
                      { id: 'inspections', label: lang === 'id' ? 'Inspeksi & RFI' : 'Inspections & RFI' },
                      { id: 'capa', label: 'CAPA' },
                      { id: 'schedules', label: lang === 'id' ? 'Jadwal Rutin' : 'Routine Schedules' },
                      { id: 'governance', label: lang === 'id' ? 'Governance (Baseline & VO)' : 'Governance (Baseline & VO)' },
                    ] as { id: ProjectWorkspaceTab; label: string }[]
                  ).map((subTab) => {
                    const isActive = routeProjectTab === subTab.id;
                    return (
                      <button
                        key={subTab.id}
                        type="button"
                        onClick={() =>
                          navigate(`/projects/${encodeURIComponent(activeWorkspaceProject.id)}/${subTab.id}`)
                        }
                        className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#0b0e14] text-[#d4f038] shadow-xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                        }`}
                      >
                        {subTab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Project Workspace Body */}
              <div className="flex-1 min-h-0 overflow-hidden">
                {routeProjectTab === 'dashboard' ? (
                  <div className="h-full overflow-y-auto pr-1 space-y-4">
                    <Dashboard
                      activeProjectId={activeWorkspaceProject.id}
                      templates={templates}
                      inspections={inspections}
                      actions={actions}
                      projects={projects}
                      currentUser={currentUser}
                      onExecuteTemplate={handleStartInspection}
                      onReviewInspection={(insp) => setSelectedInspectionForReview(insp)}
                      onNavigateToTemplates={() => setCurrentTab('templates')}
                      onNavigateToInspections={() =>
                        navigate(`/projects/${encodeURIComponent(activeWorkspaceProject.id)}/inspections`)
                      }
                      onNavigateToActions={() =>
                        navigate(`/projects/${encodeURIComponent(activeWorkspaceProject.id)}/capa`)
                      }
                      onNavigateToProjects={() => navigate('/projects')}
                      onOpenSiteWbs={(site) =>
                        navigate(`/projects/${encodeURIComponent(site.id)}/wbs`)
                      }
                      onNewTemplate={() => {
                        setEditingTemplate(null);
                        setCurrentTab('builder');
                      }}
                      onOpenAIGenerator={() => setAiModalOpen(true)}
                    />
                    {workspaceScurve && (
                      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                        <SCurveChart
                          scurve={workspaceScurve}
                          nodes={workspaceNodes}
                          currentUser={currentUser}
                          onRefresh={() => void loadWorkspaceData()}
                        />
                      </div>
                    )}
                  </div>
                ) : routeProjectTab === 'wbs' ? (
                  <ProjectSetupStudio
                    project={activeWorkspaceProject}
                    currentUser={currentUser}
                    onBack={() => navigate('/projects')}
                  />
                ) : routeProjectTab === 'inspections' ? (
                  <InspectionList
                    projects={projects}
                    activeProjectId={activeWorkspaceProject.id}
                    inspections={inspections}
                    onOpenSiteWbs={(site) =>
                      navigate(`/projects/${encodeURIComponent(site.id)}/wbs`)
                    }
                  />
                ) : routeProjectTab === 'capa' ? (
                  <CorrectiveActions
                    actions={actions}
                    projects={projects}
                    activeProjectId={activeWorkspaceProject.id}
                    workNodes={workspaceNodes}
                    onUpdateStatus={handleUpdateActionStatus}
                    onAddAction={handleAddAction}
                  />
                ) : routeProjectTab === 'schedules' ? (
                  <ProjectSchedulesPanel
                    project={activeWorkspaceProject}
                    templates={templates}
                    users={users}
                    currentUser={currentUser}
                  />
                ) : (
                  <div className="h-full overflow-y-auto bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                    <ProjectGovernancePanel
                      project={activeWorkspaceProject}
                      nodes={workspaceNodes}
                      currentUser={currentUser}
                      onRefresh={() => void loadWorkspaceData()}
                    />
                  </div>
                )}
              </div>
            </div>
          ) : currentTab === 'projects' ? (
            <ProjectsManager
              projects={projects}
              currentUser={currentUser}
              users={users}
              onAddProject={handleAddProject}
              onUpdateProject={handleUpdateProject}
              initialStudioSite={initialStudioSite}
              onClearInitialStudioSite={() => setInitialStudioSite(null)}
              onOpenProjectWorkspace={(site, tab = 'dashboard') => {
                setSelectedWorkspaceProject(site);
                navigate(`/projects/${encodeURIComponent(site.id)}/${tab}`);
              }}
            />
          ) : ENABLE_COMPLIANCE && currentTab === 'compliance' ? (
            <TenantComplianceView currentUserRole={currentUser.role} />
          ) : currentTab === 'settings' ? (
            <SettingsView currentUser={currentUser} />
          ) : (
            <TeamManagement
              users={users}
              activeUser={currentUser}
              onSwitchUser={handleSwitchUser}
              onRefreshData={() => void refreshAllData()}
              projects={projects}
            />
          )}
          </Suspense>
        </main>
      </div>

      {/* INSPECTION REVIEW MODAL DIALOG */}
      <InspectionReviewModal
        inspection={selectedInspectionForReview}
        currentUser={currentUser}
        onClose={() => setSelectedInspectionForReview(null)}
        onApprove={handleApproveInspection}
        onReject={handleRejectInspection}
      />

      {/* AI CHECKLIST TEMPLATE GENERATOR MODAL */}
      <AITemplateGeneratorModal
        isOpen={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        currentUser={currentUser}
        onSaveToLibrary={(tpl) => {
          handleSaveTemplate(tpl);
        }}
        onOpenInBuilder={(tpl) => {
          setEditingTemplate(tpl);
          setExecutingTemplate(null);
          setCurrentTab('builder');
        }}
      />

      {/* OCR PAPER FORM CLONE MODAL (CLIENT-SIDE JS OCR) */}
      <OcrScannerModal
        isOpen={ocrCloneModalOpen}
        mode="clone_template"
        currentUser={currentUser}
        onClose={() => setOcrCloneModalOpen(false)}
        onTemplateCloned={(clonedTpl) => {
          setEditingTemplate(clonedTpl);
          setExecutingTemplate(null);
          setCurrentTab('builder');
        }}
      />
      {/* SECURITY & BIOMETRICS MODAL */}
      <SecuritySettingsModal
        isOpen={securityModalOpen}
        user={authUser}
        onClose={() => setSecurityModalOpen(false)}
        onUpdated={(updates) => {
          setAuthUser((prev) => (prev ? { ...prev, ...updates } : prev));
        }}
      />

      {/* DEMO GUIDED TOUR MODAL (DISABLED TEMPORARILY FOR REDESIGN) */}
      {false && (
        <DemoTourModal
          isOpen={tourModalOpen}
          onClose={() => setTourModalOpen(false)}
          onSelectTab={(tab) => {
            setEditingTemplate(null);
            setExecutingTemplate(null);
            setCurrentTab(tab);
          }}
          onSwitchUser={handleSwitchUser}
          allUsers={users}
          onOpenProjectStudio={() => {
            setCurrentTab('projects');
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <SiteLensWorkspace />
      </AuthProvider>
    </LanguageProvider>
  );
}
