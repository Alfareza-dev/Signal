'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  GitBranch,
  HelpCircle,
  History,
  LayoutGrid,
  Loader2,
  PanelLeft,
  Plus,
  RefreshCw,
  Square,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Badge, DropdownMenu, InfoTooltip } from '@/components/ui';
import {
  AiBulkJobKind,
  AiBulkJobStateDto,
  AiExecutionOverrideMode,
  AutoPopulateEmpathyMapResponseDto,
  buildAuthorFrequencyMap,
  calculateFindingScore,
  classifyFindingHeuristic,
  deduplicateFindings,
  isFindingIncludedInAnalysis,
  isGenericNoiseFinding,
  KeywordChannelSyncReport,
  KeywordScopeTargetAccount,
  KeywordScopeType,
  RunLocalClusteringRequestDto,
  SynthesisImportSummaryDto,
  toSentimentLabel,
  UserProfileDto,
  UserRole,
} from '@signal/shared';
import {
  ApiHttpError,
  apiFetch,
  DATA_MODE,
  getAuthToken,
  setAuthToken,
  STORAGE_KEY_JWT,
} from '@/lib/apiClient';
import {
  extractApiErrorMessage,
  useCurrentUserQuery,
  useSaveSettingsMutation,
  useSaveThresholdMutation,
  useWorkspaceBootstrapQuery,
  WorkspaceBootstrapData,
} from '@/lib/signalRepository';
import { subscribeWorkspaceEvents } from '@/lib/realtime';
import {
  DEFAULT_SETTINGS,
  DEFAULT_THRESHOLD_CONFIG,
  getEffectiveExtractedPoints,
  getEffectiveMoscowItems,
  getTabDisplayLabel,
} from '@/lib/workspaceDefaults';
import {
  ActiveTab,
  ExtractedCandidatePoint,
  FarmingPreset,
  FarmingSchedule,
  Finding,
  FindingStatus,
  HumanTalkComment,
  KeywordEntry,
  LocalCluster,
  MonitoredAccount,
  MoscowItem,
  ProblemBrief,
  Project,
  ResearchVersion,
  SourcePlatform,
  StickyNote,
  ThresholdConfig,
  WorkspaceSettings,
} from '@/types/problemhub';
import { AdminView, Sidebar } from '@/components/Sidebar';
import { KeywordTab } from '@/components/KeywordTab';
import { ProjectBrandBar } from '@/components/ProjectBrandBar';
import { FindingsTab } from '@/components/FindingsTab';
import { EmpathyMapTab } from '@/components/EmpathyMapTab';
import { AISynthesisTab } from '@/components/AISynthesisTab';
import { HumanTalkTab } from '@/components/HumanTalkTab';
import { MoscowFinalTab } from '@/components/MoscowFinalTab';
import { ResumeTab } from '@/components/ResumeTab';
import { PenguinAnalystBar } from '@/components/PenguinAnalystBar';
import { PenguinActionType } from '@/utils/penguinInsights';
import { ThresholdPage } from '@/components/ThresholdPage';
import { SettingsPage, SettingsSectionId } from '@/components/SettingsPage';
import { FindingDrawer } from '@/components/FindingDrawer';
import {
  APP_TOUR_STORAGE_KEY,
  AppTourModal,
  AppTourMode,
  AppTourNavigationTarget,
} from '@/components/AppTourModal';
import {
  KeywordConfigUpdatePayload,
  KeywordDetailDrawer,
} from '@/components/KeywordDetailDrawer';
import { IntakeModal } from '@/components/IntakeModal';
import {
  NotificationCenterBell,
  useNotifications,
} from '@/components/NotificationProvider';
import {
  CreateProjectWizardPayload,
  NewProjectPage,
} from '@/components/NewProjectPage';
import { NewVersionModal } from '@/components/NewVersionModal';
import { VersionHistoryDrawer } from '@/components/VersionHistoryDrawer';
import { LoginScreen } from '@/components/LoginScreen';
import { ForceChangePasswordModal } from '@/components/ForceChangePasswordModal';
import { UsersManagementPage } from '@/components/UsersManagementPage';
import { ProfilePage } from '@/components/ProfilePage';
import { DotMatrixPenguin } from '@/components/DotMatrixPenguin';

const STORAGE_KEY_PROJECTS = 'signal_uxr_workspace_v4';
const STORAGE_KEY_ACTIVE_ID = 'signal_uxr_active_project_v1';
const STORAGE_KEY_AUTH = 'signal_uxr_auth_v2';
const STORAGE_KEY_SETTINGS = 'signal_uxr_settings_v1';
const STORAGE_KEY_THRESHOLD = 'signal_uxr_threshold_v1';
const STORAGE_KEY_ACCOUNTS = 'signal_uxr_accounts_v1';
const STORAGE_KEY_SIDEBAR_COLLAPSED = 'signal_uxr_sidebar_collapsed_v1';

const TABS: ActiveTab[] = [
  'Keyword',
  'Hasil Temuan',
  'Empathy Map',
  'AI Synthesis',
  'Human Talk',
  'MoSCoW',
  'Resume',
];

const TAB_TO_SLUG: Record<ActiveTab, string> = {
  Keyword: 'keyword',
  'Hasil Temuan': 'temuan',
  'Empathy Map': 'empathy-map',
  'AI Synthesis': 'ai-synthesis',
  'Human Talk': 'human-talk',
  MoSCoW: 'moscow',
  Resume: 'resume',
};

const SLUG_TO_TAB: Record<string, ActiveTab> = {
  keyword: 'Keyword',
  temuan: 'Hasil Temuan',
  'hasil-temuan': 'Hasil Temuan',
  'empathy-map': 'Empathy Map',
  'ai-synthesis': 'AI Synthesis',
  'human-talk': 'Human Talk',
  moscow: 'MoSCoW',
  resume: 'Resume',
};

const TAB_TOUR_ID: Record<ActiveTab, string> = {
  Keyword: 'tab-keyword',
  'Hasil Temuan': 'tab-findings',
  'Empathy Map': 'tab-empathy',
  'AI Synthesis': 'tab-synthesis',
  'Human Talk': 'tab-humantalk',
  MoSCoW: 'tab-moscow',
  Resume: 'tab-resume',
};

const ADMIN_TO_SLUG: Record<Exclude<AdminView, null>, string> = {
  threshold: 'threshold',
  settings: 'pengaturan',
  users: 'kelola-user',
  profile: 'profil',
};

const SLUG_TO_ADMIN: Record<string, Exclude<AdminView, null>> = {
  threshold: 'threshold',
  pengaturan: 'settings',
  settings: 'settings',
  'kelola-user': 'users',
  users: 'users',
  profil: 'profile',
  profile: 'profile',
};

const SETTINGS_SECTION_TO_SLUG: Record<SettingsSectionId, string> = {
  'ai-engine': 'ai-engine',
  'scraping-worker': 'sumber-data',
  'methodology-pdf': 'metodologi-riset',
  'workspace-data': 'backup-reset',
};

const SLUG_TO_SETTINGS_SECTION: Record<string, SettingsSectionId> = {
  'ai-engine': 'ai-engine',
  'sumber-data': 'scraping-worker',
  'scraping-worker': 'scraping-worker',
  'metodologi-riset': 'methodology-pdf',
  'methodology-pdf': 'methodology-pdf',
  'backup-reset': 'workspace-data',
  'workspace-data': 'workspace-data',
};

function slugifyName(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project'
  );
}

function buildWorkspacePath(params: {
  adminView: AdminView;
  settingsSection?: SettingsSectionId;
  isNewProject?: boolean;
  project?: Project;
  activeTab: ActiveTab;
}): string {
  if (params.adminView === 'profile') {
    return '/profil';
  }
  if (params.adminView === 'settings') {
    const sectionSlug =
      SETTINGS_SECTION_TO_SLUG[params.settingsSection || 'ai-engine'] ||
      'ai-engine';
    return `/konfigurasi/pengaturan/${sectionSlug}`;
  }
  if (params.adminView) {
    return `/konfigurasi/${ADMIN_TO_SLUG[params.adminView]}`;
  }
  if (params.isNewProject) {
    return '/projects/baru';
  }
  if (!params.project) return '/';
  const projSlug = slugifyName(params.project.name);
  const tabSlug = TAB_TO_SLUG[params.activeTab] || 'keyword';
  return `/p/${projSlug}/${tabSlug}`;
}

function parseWorkspaceSegments(segments: string[]): {
  adminView?: Exclude<AdminView, null>;
  settingsSection?: SettingsSectionId;
  isNewProject?: boolean;
  projectSlug?: string;
  tab?: ActiveTab;
} {
  if (!segments || segments.length === 0) return {};
  const [first, second, third] = segments.map((s) => decodeURIComponent(s));

  if (first === 'profil' || first === 'profile') {
    return { adminView: 'profile' };
  }

  if ((first === 'projects' && second === 'baru') || first === 'project-baru') {
    return { isNewProject: true };
  }

  if (first === 'konfigurasi' && second && SLUG_TO_ADMIN[second]) {
    const adminView = SLUG_TO_ADMIN[second];
    if (adminView === 'settings' && third) {
      const matchedSection = SLUG_TO_SETTINGS_SECTION[third.toLowerCase()];
      if (matchedSection) {
        return { adminView, settingsSection: matchedSection };
      }
    }
    return { adminView };
  }

  if (first === 'p' && second) {
    const tab = third && SLUG_TO_TAB[third] ? SLUG_TO_TAB[third] : 'Keyword';
    return { projectSlug: second.toLowerCase(), tab };
  }

  if (SLUG_TO_TAB[first]) {
    return { tab: SLUG_TO_TAB[first] };
  }

  return {};
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface SignalWorkspaceAppProps {
  initialSlug?: string[];
}

export function SignalWorkspaceApp({
  initialSlug = [],
}: SignalWorkspaceAppProps) {
  const queryClient = useQueryClient();
  const initialSlugKey = initialSlug.join('/');
  const parsedInitialRoute = useMemo(
    () => parseWorkspaceSegments(initialSlugKey ? initialSlugKey.split('/') : []),
    [initialSlugKey]
  );

  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ActiveTab>(
    parsedInitialRoute.tab || 'Keyword'
  );
  const [selectedKeywordId, setSelectedKeywordId] = useState<string | 'All'>(
    'All'
  );
  const [findingsStatusFilter, setFindingsStatusFilter] = useState<
    'All' | FindingStatus
  >('All');
  const [findingsMentionOnly, setFindingsMentionOnly] = useState(false);
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [findingsSearchQuery, setFindingsSearchQuery] = useState('');
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(
    null
  );
  const [selectedKeywordDetailId, setSelectedKeywordDetailId] = useState<
    string | null
  >(null);
  const [isIntakeOpen, setIsIntakeOpen] = useState(false);
  const [isCreatingProject, setIsCreatingProject] = useState<boolean>(
    Boolean(parsedInitialRoute.isNewProject)
  );
  const [isNewVersionOpen, setIsNewVersionOpen] = useState(false);
  const [isVersionHistoryOpen, setIsVersionHistoryOpen] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [tourMode, setTourMode] = useState<AppTourMode>('onboarding');
  const tourReturnSnapshotRef = useRef<{
    activeAdminView: AdminView;
    settingsSection: SettingsSectionId;
    activeTab: ActiveTab;
    isCreatingProject: boolean;
    isMobileSidebarOpen: boolean;
    isSidebarCollapsed: boolean;
  } | null>(null);
  const [isReclustering, setIsReclustering] = useState(false);
  const reclusterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isReaderMode, setIsReaderMode] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [settings, setSettings] = useState<WorkspaceSettings>(DEFAULT_SETTINGS);
  const [thresholdConfig, setThresholdConfig] = useState<ThresholdConfig>(
    DEFAULT_THRESHOLD_CONFIG
  );
  const [monitoredAccounts, setMonitoredAccounts] = useState<
    MonitoredAccount[]
  >([]);
  const [activeAdminView, setActiveAdminView] = useState<AdminView>(
    parsedInitialRoute.adminView || null
  );
  const [settingsSection, setSettingsSection] =
    useState<SettingsSectionId>(
      parsedInitialRoute.settingsSection || 'ai-engine'
    );
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userId, setUserId] = useState('');
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userRole, setUserRole] = useState<UserRole>('member');
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [hasAppliedInitialSlug, setHasAppliedInitialSlug] = useState(false);
  const [newFindingIds, setNewFindingIds] = useState<Set<string>>(new Set());
  const [syncingKeywordIds, setSyncingKeywordIds] = useState<Set<string>>(
    new Set()
  );
  const [keywordDeltas, setKeywordDeltas] = useState<Record<string, number>>(
    {}
  );
  const cancelledKeywordIdsRef = useRef<Set<string>>(new Set());
  const prevUserIdRef = useRef<string>('');
  const { notify, setWorkspaceScope, registerActionHandlers } =
    useNotifications();

  const currentUserQuery = useCurrentUserQuery(isHydrated && isAuthenticated);
  const bootstrapQuery = useWorkspaceBootstrapQuery(
    isHydrated &&
      isAuthenticated &&
      !mustChangePassword &&
      (DATA_MODE === 'local' || Boolean(userId)),
    userId
  );
  const saveSettingsMutation = useSaveSettingsMutation();
  const saveThresholdMutation = useSaveThresholdMutation();
  const saveSettingsPendingRef = useRef(false);
  const saveThresholdPendingRef = useRef(false);
  saveSettingsPendingRef.current = saveSettingsMutation.isPending;
  saveThresholdPendingRef.current = saveThresholdMutation.isPending;

  const showToast = useCallback(
    (
      message: string,
      actionLabel?: string,
      onAction?: () => void,
      type: 'info' | 'success' | 'warning' | 'error' = 'info'
    ) => {
      notify({ type, message, actionLabel, onAction });
    },
    [notify]
  );

  const reportChannelSyncIssues = useCallback(
    (queryLabel: string, reports: KeywordChannelSyncReport[] = []) => {
      const socialSet = new Set<string>([
        'X / Twitter',
        'Instagram',
        'TikTok',
        'Threads',
        'Facebook',
      ]);
      const unconfiguredSources: KeywordChannelSyncReport['source'][] = [];
      const sessionExpiredSources: KeywordChannelSyncReport['source'][] = [];
      const rateLimitedSources: KeywordChannelSyncReport['source'][] = [];
      const timeoutSources: KeywordChannelSyncReport['source'][] = [];

      const pushUnique = (
        list: KeywordChannelSyncReport['source'][],
        source: KeywordChannelSyncReport['source']
      ) => {
        if (!list.includes(source)) list.push(source);
      };

      for (const rep of reports) {
        if (rep.status === 'skipped_unauthenticated') {
          pushUnique(unconfiguredSources, rep.source);
        } else if (rep.status === 'session_expired') {
          pushUnique(sessionExpiredSources, rep.source);
        } else if (rep.status === 'rate_limited' || rep.status === 'error') {
          pushUnique(rateLimitedSources, rep.source);
        } else if (rep.status === 'timeout') {
          pushUnique(timeoutSources, rep.source);
        }
      }

      if (sessionExpiredSources.length > 0) {
        const hasSocial = sessionExpiredSources.some((s) => socialSet.has(s));
        notify({
          type: 'error',
          title:
            sessionExpiredSources.length === 1
              ? `Sesi ${sessionExpiredSources[0]} Berakhir`
              : `${sessionExpiredSources.length} Sesi Akun Berakhir`,
          source: sessionExpiredSources.join(', '),
          message: `Sesi login berakhir pada ${sessionExpiredSources.join(', ')}. Silakan hubungkan ulang di Pengaturan Sumber Data.`,
          actionLabel: hasSocial ? 'Buka Pengaturan Sumber Data' : undefined,
          actionTarget: hasSocial ? 'settings_channels' : undefined,
        });
      }

      if (unconfiguredSources.length > 0) {
        const hasSocial = unconfiguredSources.some((s) => socialSet.has(s));
        notify({
          type: 'warning',
          title:
            unconfiguredSources.length === 1
              ? `${unconfiguredSources[0]} Dilewati`
              : `${unconfiguredSources.length} Platform Dilewati`,
          source: unconfiguredSources.join(', '),
          message: `${unconfiguredSources.length} platform dilewati (${unconfiguredSources.join(', ')}) karena belum ada akun aktif di Pengaturan Sumber Data.`,
          actionLabel: hasSocial ? 'Buka Pengaturan Sumber Data' : undefined,
          actionTarget: hasSocial ? 'settings_channels' : undefined,
        });
      }

      if (rateLimitedSources.length > 0) {
        const hasSocial = rateLimitedSources.some((s) => socialSet.has(s));
        notify({
          type: 'warning',
          title:
            rateLimitedSources.length === 1
              ? `Kendala ${rateLimitedSources[0]}`
              : `Kendala ${rateLimitedSources.length} Platform`,
          source: rateLimitedSources.join(', '),
          message: `Kendala penarikan pada ${rateLimitedSources.join(', ')}. Akun atau akses sedang dibatasi sementara oleh platform.`,
          actionLabel: hasSocial ? 'Buka Pengaturan Sumber Data' : undefined,
          actionTarget: hasSocial ? 'settings_channels' : undefined,
        });
      }

      if (timeoutSources.length > 0) {
        notify({
          type: 'warning',
          title:
            timeoutSources.length === 1
              ? `Batas Waktu ${timeoutSources[0]}`
              : `Batas Waktu ${timeoutSources.length} Platform`,
          source: timeoutSources.join(', '),
          message: `Batas waktu penarikan terlampaui pada ${timeoutSources.join(', ')} (${queryLabel}).`,
        });
      }
    },
    [notify]
  );

  useEffect(() => {
    setWorkspaceScope(userId ? `user_${userId}` : 'guest');
  }, [userId, setWorkspaceScope]);

  useEffect(() => {
    registerActionHandlers({
      settings_channels: () => {
        setSettingsSection('scraping-worker');
        setActiveAdminView('settings');
      },
      settings_ai: () => {
        setSettingsSection('ai-engine');
        setActiveAdminView('settings');
      },
      findings: () => {
        setActiveAdminView(null);
        setActiveTab('Hasil Temuan');
      },
      users: () => {
        if (userRole === 'super_admin') {
          setActiveAdminView('users');
        }
      },
    });
  }, [registerActionHandlers, userRole]);

  const reportScrapeOutcome = useCallback(
    (params: {
      label: string;
      reports?: KeywordChannelSyncReport[];
      addedFindings: Finding[];
      allVersionFindings: Finding[];
      skipChannelIssues?: boolean;
    }) => {
      const {
        label,
        reports = [],
        addedFindings,
        allVersionFindings,
        skipChannelIssues = false,
      } = params;
      if (!skipChannelIssues) {
        reportChannelSyncIssues(label, reports);
      }

      const skippedChannels = reports.filter(
        (r) =>
          r.status === 'skipped_unauthenticated' ||
          r.status === 'session_expired' ||
          r.status === 'rate_limited' ||
          r.status === 'error'
      ).length;
      const timedOutChannels = reports.filter((r) => r.status === 'timeout').length;

      const filteredNoiseCount = reports.reduce((acc, rep) => {
        const match = rep.message?.match(
          /(\d+)\s+(?:kutipan di luar konteks kata kunci|hasil\s+(?:melenceng|tidak relevan|noise))\s+disaring otomatis/i
        );
        return acc + (match ? Number(match[1]) : 0);
      }, 0);

      const summaryParts: string[] = [];
      if (addedFindings.length > 0) {
        summaryParts.push(
          `${addedFindings.length} kutipan baru tersimpan untuk "${label}".`
        );
      } else {
        summaryParts.push(
          `Penarikan data "${label}" selesai tanpa kutipan baru.`
        );
      }
      if (timedOutChannels > 0) {
        summaryParts.push(`${timedOutChannels} sumber mencapai batas waktu.`);
      }
      if (skippedChannels > 0) {
        summaryParts.push(`${skippedChannels} sumber dilewati.`);
      }
      if (filteredNoiseCount > 0) {
        summaryParts.push(
          `${filteredNoiseCount} kutipan di luar konteks disaring.`
        );
      }

      notify({
        type: addedFindings.length > 0 ? 'success' : 'info',
        title:
          addedFindings.length > 0
            ? 'Penarikan Data Selesai'
            : 'Penarikan Data Selesai (Nihil Baru)',
        source: 'Penarikan Data',
        message: summaryParts.join(' '),
        actionLabel: addedFindings.length > 0 ? 'Lihat Temuan' : undefined,
        actionTarget: addedFindings.length > 0 ? 'findings' : undefined,
      });

      if (addedFindings.length > 0) {
        const authorFreqMap = buildAuthorFrequencyMap(allVersionFindings);
        const monitoredHandles = monitoredAccounts.map((a) => a.handle);
        const priorityMatches = addedFindings.filter((f) => {
          const score = calculateFindingScore(
            f,
            thresholdConfig,
            monitoredHandles,
            authorFreqMap
          );
          return score.passedThreshold || score.isMentionCollection;
        });
        if (priorityMatches.length > 0) {
          notify({
            type: 'warning',
            title: `${priorityMatches.length} Temuan Prioritas / Mention Baru`,
            source: 'Triage & Prioritas',
            message: `${priorityMatches.length} temuan baru pada "${label}" memenuhi skor threshold atau menyebut akun Deteksi Mention.`,
            actionLabel: 'Tinjau Temuan',
            actionTarget: 'findings',
          });
        }
      }
    },
    [monitoredAccounts, notify, reportChannelSyncIssues, thresholdConfig]
  );

  // Sync authenticated user profile from API (only clear token on 401/403)
  useEffect(() => {
    if (DATA_MODE === 'api' && currentUserQuery.data) {
      const me = currentUserQuery.data;
      if (prevUserIdRef.current && prevUserIdRef.current !== me.id) {
        setProjects([]);
        setActiveProjectId('');
        setSettings(DEFAULT_SETTINGS);
        setThresholdConfig(DEFAULT_THRESHOLD_CONFIG);
        setMonitoredAccounts([]);
        setActiveAiJobs({});
        notifiedAiJobsRef.current.clear();
        setSelectedFindingId(null);
        setSelectedKeywordDetailId(null);
        setActiveAdminView(null);
        setIsCreatingProject(false);
        setHasAppliedInitialSlug(false);
        queryClient.clear();
        void queryClient.invalidateQueries({ queryKey: ['auth-me'] });
      }
      prevUserIdRef.current = me.id;
      setUserId(me.id);
      setUserName(me.name);
      setUserEmail(me.email);
      setUserRole(me.role);
      setMustChangePassword(Boolean(me.mustChangePassword));
    } else if (DATA_MODE === 'api' && currentUserQuery.isError) {
      const err = currentUserQuery.error;
      const status = err instanceof ApiHttpError ? err.status : 0;
      if (status === 401 || status === 403) {
        setAuthToken(null);
        setProjects([]);
        setActiveProjectId('');
        setSettings(DEFAULT_SETTINGS);
        setThresholdConfig(DEFAULT_THRESHOLD_CONFIG);
        setMonitoredAccounts([]);
        setActiveAiJobs({});
        notifiedAiJobsRef.current.clear();
        setSelectedFindingId(null);
        setSelectedKeywordDetailId(null);
        setActiveAdminView(null);
        setIsCreatingProject(false);
        setHasAppliedInitialSlug(false);
        setUserId('');
        setUserName('');
        setUserEmail('');
        setUserRole('member');
        queryClient.clear();
        setIsAuthenticated(false);
        setMustChangePassword(false);
      } else {
        notify({
          type: 'error',
          title: 'Koneksi API Bermasalah',
          message: extractApiErrorMessage(
            err,
            'Gagal memverifikasi sesi ke server API Signal.'
          ),
        });
      }
    }
  }, [currentUserQuery.data, currentUserQuery.isError, currentUserQuery.error, notify, queryClient]);

  const resolvedInitialRoute = useMemo(() => {
    if (typeof window !== 'undefined') {
      const segs = window.location.pathname.split('/').filter(Boolean);
      if (segs.length > 0) {
        return parseWorkspaceSegments(segs);
      }
    }
    return parsedInitialRoute;
  }, [parsedInitialRoute]);

  // Hydrate workspace data from PostgreSQL API
  useEffect(() => {
    if (DATA_MODE === 'api' && bootstrapQuery.data) {
      const incomingProjects = bootstrapQuery.data.projects;
      setProjects(incomingProjects);
      if (!saveSettingsPendingRef.current) {
        setSettings(bootstrapQuery.data.settings);
      }
      if (!saveThresholdPendingRef.current) {
        setThresholdConfig(bootstrapQuery.data.thresholdConfig);
      }
      setMonitoredAccounts(bootstrapQuery.data.monitoredAccounts);

      const currentRoute =
        typeof window !== 'undefined'
          ? parseWorkspaceSegments(
              window.location.pathname.split('/').filter(Boolean)
            )
          : resolvedInitialRoute;

      if (!hasAppliedInitialSlug) {
        if (currentRoute.adminView) {
          setActiveAdminView(currentRoute.adminView);
          if (currentRoute.settingsSection) {
            setSettingsSection(currentRoute.settingsSection);
          }
        } else if (currentRoute.tab) {
          setActiveTab(currentRoute.tab);
        }
      }

      setActiveProjectId((prevId) => {
        if (!hasAppliedInitialSlug && currentRoute.projectSlug) {
          const matched = incomingProjects.find(
            (p) =>
              slugifyName(p.name) === currentRoute.projectSlug ||
              p.id.toLowerCase() === currentRoute.projectSlug
          );
          if (matched) return matched.id;
        }
        if (prevId && incomingProjects.some((p) => p.id === prevId)) {
          return prevId;
        }
        return bootstrapQuery.data.activeProjectId || incomingProjects[0]?.id || '';
      });
      if (!hasAppliedInitialSlug) {
        setHasAppliedInitialSlug(true);
      }
    }
  }, [bootstrapQuery.data, hasAppliedInitialSlug, resolvedInitialRoute]);

  // Hydrate auth (and local-mode storage only when DATA_MODE === 'local')
  useEffect(() => {
    try {
      const scopedSidebarKey = userId
        ? `${STORAGE_KEY_SIDEBAR_COLLAPSED}_${userId}`
        : STORAGE_KEY_SIDEBAR_COLLAPSED;
      const savedCollapsed = localStorage.getItem(scopedSidebarKey);
      if (savedCollapsed !== null) {
        setIsSidebarCollapsed(savedCollapsed === 'true');
      }
      const hasSessionJwt = Boolean(sessionStorage.getItem(STORAGE_KEY_JWT));
      const savedAuth = hasSessionJwt
        ? sessionStorage.getItem(STORAGE_KEY_AUTH) ||
          localStorage.getItem(STORAGE_KEY_AUTH)
        : localStorage.getItem(STORAGE_KEY_AUTH) ||
          sessionStorage.getItem(STORAGE_KEY_AUTH);

      if (DATA_MODE === 'api') {
        // Clear any leftover legacy localStorage mock projects so user never confuses them with DB
        localStorage.removeItem(STORAGE_KEY_PROJECTS);

        const hasToken = Boolean(getAuthToken());
        if (hasToken) {
          setIsAuthenticated(true);
          if (savedAuth) {
            const parsedAuth = JSON.parse(savedAuth) as {
              userId?: string;
              userName?: string;
              userEmail?: string;
              userRole?: UserRole;
              mustChangePassword?: boolean;
            };
            if (parsedAuth.userId) setUserId(parsedAuth.userId);
            if (parsedAuth.userName) setUserName(parsedAuth.userName);
            if (parsedAuth.userEmail) setUserEmail(parsedAuth.userEmail);
            if (parsedAuth.userRole) setUserRole(parsedAuth.userRole);
            if (parsedAuth.mustChangePassword !== undefined) {
              setMustChangePassword(Boolean(parsedAuth.mustChangePassword));
            }
          }
        } else {
          localStorage.removeItem(STORAGE_KEY_AUTH);
          sessionStorage.removeItem(STORAGE_KEY_AUTH);
          setIsAuthenticated(false);
        }
      } else {
        const savedProjects = localStorage.getItem(STORAGE_KEY_PROJECTS);
        const savedActiveId = localStorage.getItem(STORAGE_KEY_ACTIVE_ID);

        if (savedProjects) {
          const parsed = JSON.parse(savedProjects) as Project[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            const normalized = parsed.map((p) => ({
              ...p,
              versions: (p.versions || []).map((v) => ({
                ...v,
                findings: deduplicateFindings(v.findings || []),
              })),
            }));
            setProjects(normalized);
            if (
              parsedInitialRoute.projectSlug &&
              normalized.some(
                (p) => slugifyName(p.name) === parsedInitialRoute.projectSlug
              )
            ) {
              const matched = normalized.find(
                (p) => slugifyName(p.name) === parsedInitialRoute.projectSlug
              )!;
              setActiveProjectId(matched.id);
            } else if (
              savedActiveId &&
              normalized.some((p) => p.id === savedActiveId)
            ) {
              setActiveProjectId(savedActiveId);
            } else {
              setActiveProjectId(normalized[0].id);
            }
          }
        }

        if (savedAuth) {
          const parsedAuth = JSON.parse(savedAuth) as {
            isAuthenticated: boolean;
            userId?: string;
            userName?: string;
            userEmail?: string;
            userRole?: UserRole;
            mustChangePassword?: boolean;
          };
          setIsAuthenticated(parsedAuth.isAuthenticated);
          if (parsedAuth.userId) setUserId(parsedAuth.userId);
          if (parsedAuth.userName) setUserName(parsedAuth.userName);
          if (parsedAuth.userEmail) setUserEmail(parsedAuth.userEmail);
          if (parsedAuth.userRole) setUserRole(parsedAuth.userRole);
          if (parsedAuth.mustChangePassword !== undefined) {
            setMustChangePassword(Boolean(parsedAuth.mustChangePassword));
          }
        }

        const savedSettings = localStorage.getItem(STORAGE_KEY_SETTINGS);
        if (savedSettings) {
          setSettings({
            ...DEFAULT_SETTINGS,
            ...(JSON.parse(savedSettings) as Partial<WorkspaceSettings>),
          });
        }
        const savedThreshold = localStorage.getItem(STORAGE_KEY_THRESHOLD);
        if (savedThreshold) {
          setThresholdConfig(JSON.parse(savedThreshold) as ThresholdConfig);
        }
        const savedAccounts = localStorage.getItem(STORAGE_KEY_ACCOUNTS);
        if (savedAccounts) {
          setMonitoredAccounts(
            JSON.parse(savedAccounts) as MonitoredAccount[]
          );
        }
        setHasAppliedInitialSlug(true);
      }
    } catch {
      // Ignore malformed browser storage
    } finally {
      setIsHydrated(true);
    }
  }, [parsedInitialRoute.projectSlug]);

  useEffect(() => {
    if (!isHydrated) return;
    try {
      const scopedSidebarKey = userId
        ? `${STORAGE_KEY_SIDEBAR_COLLAPSED}_${userId}`
        : STORAGE_KEY_SIDEBAR_COLLAPSED;
      localStorage.setItem(scopedSidebarKey, String(isSidebarCollapsed));
    } catch {
      // Ignore malformed browser storage
    }
  }, [isHydrated, isSidebarCollapsed, userId]);

  // Persist auth metadata (and local-only workspace state in local mode)
  useEffect(() => {
    if (!isHydrated) return;
    try {
      const authPayload = JSON.stringify({
        isAuthenticated,
        userId,
        userName,
        userEmail,
        userRole,
        mustChangePassword,
      });

      if (DATA_MODE === 'api') {
        if (!isAuthenticated) {
          localStorage.removeItem(STORAGE_KEY_AUTH);
          sessionStorage.removeItem(STORAGE_KEY_AUTH);
        } else if (sessionStorage.getItem(STORAGE_KEY_JWT)) {
          sessionStorage.setItem(STORAGE_KEY_AUTH, authPayload);
          localStorage.removeItem(STORAGE_KEY_AUTH);
        } else if (localStorage.getItem(STORAGE_KEY_JWT)) {
          localStorage.setItem(STORAGE_KEY_AUTH, authPayload);
          sessionStorage.removeItem(STORAGE_KEY_AUTH);
        }
      } else {
        localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(projects));
        localStorage.setItem(STORAGE_KEY_ACTIVE_ID, activeProjectId);
        localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
        localStorage.setItem(
          STORAGE_KEY_THRESHOLD,
          JSON.stringify(thresholdConfig)
        );
        localStorage.setItem(
          STORAGE_KEY_ACCOUNTS,
          JSON.stringify(monitoredAccounts)
        );
        localStorage.setItem(STORAGE_KEY_AUTH, authPayload);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [
    projects,
    activeProjectId,
    settings,
    thresholdConfig,
    monitoredAccounts,
    isAuthenticated,
    userId,
    userName,
    userEmail,
    userRole,
    mustChangePassword,
    isHydrated,
  ]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  // Sync URL bar cleanly with active project / tab / konfigurasi view
  useEffect(() => {
    if (!isHydrated || !isAuthenticated || mustChangePassword) return;
    if (DATA_MODE === 'api' && !hasAppliedInitialSlug) return;
    if (activeAdminView === 'users' && userRole !== 'super_admin') {
      setActiveAdminView(null);
      return;
    }

    const nextPath = buildWorkspacePath({
      adminView: activeAdminView,
      settingsSection,
      isNewProject: isCreatingProject,
      project: activeProject,
      activeTab,
    });

    if (
      typeof window !== 'undefined' &&
      window.location.pathname !== nextPath
    ) {
      if (
        window.location.pathname === '/project-baru' ||
        window.location.pathname === '/konfigurasi/deteksi-mention' ||
        window.location.pathname === '/konfigurasi/target-pantauan' ||
        window.location.pathname === '/konfigurasi/akun-pantauan' ||
        window.location.pathname === '/konfigurasi/accounts' ||
        window.location.pathname === '/konfigurasi/pengaturan' ||
        window.location.pathname === '/konfigurasi/settings' ||
        window.location.pathname === '/konfigurasi/profil' ||
        window.location.pathname === '/profile'
      ) {
        window.history.replaceState(null, '', nextPath);
      } else {
        window.history.pushState(null, '', nextPath);
      }
    }
  }, [
    isHydrated,
    isAuthenticated,
    mustChangePassword,
    hasAppliedInitialSlug,
    activeAdminView,
    settingsSection,
    isCreatingProject,
    activeProject,
    activeTab,
    userRole,
  ]);

  // Support browser Back / Forward buttons cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const segs = window.location.pathname
        .split('/')
        .filter(Boolean);
      const parsed = parseWorkspaceSegments(segs);
      if (parsed.isNewProject) {
        setIsCreatingProject(true);
        setActiveAdminView(null);
      } else if (parsed.adminView) {
        setIsCreatingProject(false);
        setActiveAdminView(parsed.adminView);
        if (parsed.settingsSection) {
          setSettingsSection(parsed.settingsSection);
        }
      } else {
        setIsCreatingProject(false);
        setActiveAdminView(null);
        if (parsed.projectSlug) {
          const matched = projects.find(
            (p) =>
              slugifyName(p.name) === parsed.projectSlug ||
              p.id.toLowerCase() === parsed.projectSlug
          );
          if (matched) setActiveProjectId(matched.id);
        }
        if (parsed.tab) setActiveTab(parsed.tab);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [projects]);

  const activeVersion = useMemo(
    () =>
      activeProject?.versions.find(
        (v) => v.id === activeProject.activeVersionId
      ) || activeProject?.versions[0],
    [activeProject]
  );

  const selectedFinding = useMemo(
    () =>
      activeVersion?.findings.find((f) => f.id === selectedFindingId) || null,
    [activeVersion, selectedFindingId]
  );

  const allProjectLabels = useMemo(() => {
    const set = new Set<string>();
    for (const f of activeVersion?.findings || []) {
      for (const l of f.labels) {
        set.add(l);
      }
    }
    return Array.from(set);
  }, [activeVersion]);

  const findingsCount = activeVersion?.findings.length ?? 0;
  const empathyMapCount = useMemo(
    () =>
      (activeVersion?.findings || []).filter(
        (f) => Boolean(f.quadrant) && isFindingIncludedInAnalysis(f)
      ).length,
    [activeVersion]
  );
  const aiReadyCount = useMemo(
    () =>
      (activeVersion?.findings || []).filter(
        (f) => Boolean(f.quadrant) && isFindingIncludedInAnalysis(f)
      ).length,
    [activeVersion]
  );

  const nextCodeStart = useMemo(() => {
    let maxNum = 100;
    for (const p of projects) {
      for (const v of p.versions) {
        for (const f of v.findings) {
          const match = f.id.match(/FND-(\d+)/);
          if (match) {
            const n = parseInt(match[1], 10);
            if (n > maxNum) maxNum = n;
          }
        }
      }
    }
    return maxNum + 1;
  }, [projects]);

  const refreshProjectsFromApi = useCallback(async (): Promise<Project[]> => {
    const fresh = await apiFetch<Project[]>('/projects');
    setProjects(fresh);
    setActiveProjectId((prevId) => {
      if (prevId && fresh.some((p) => p.id === prevId)) return prevId;
      return fresh[0]?.id || '';
    });
    queryClient.setQueryData<WorkspaceBootstrapData | undefined>(
      ['workspace', DATA_MODE, userId || 'anon'],
      (prev) => (prev ? { ...prev, projects: fresh } : prev)
    );
    return fresh;
  }, [queryClient, userId]);

  const refreshSettingsFromApi = useCallback(async (): Promise<void> => {
    if (saveSettingsPendingRef.current) return;
    const freshSettings = await apiFetch<WorkspaceSettings>('/settings');
    if (saveSettingsPendingRef.current) return;
    const merged = { ...DEFAULT_SETTINGS, ...freshSettings };
    setSettings(merged);
    queryClient.setQueryData<WorkspaceBootstrapData | undefined>(
      ['workspace', DATA_MODE, userId || 'anon'],
      (prev) => (prev ? { ...prev, settings: merged } : prev)
    );
  }, [queryClient, userId]);

  const [activeAiJobs, setActiveAiJobs] = useState<
    Record<string, AiBulkJobStateDto>
  >({});
  const [cancellingAiJobId, setCancellingAiJobId] = useState<string | null>(
    null
  );
  const [recentlyAiUpdatedMap, setRecentlyAiUpdatedMap] = useState<
    Record<string, string[]>
  >({});
  const notifiedAiJobsRef = useRef<Set<string>>(new Set());
  const recentlyUpdatedTimersRef = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});

  const applyIncomingAiJob = useCallback(
    (incoming: AiBulkJobStateDto, triggerRefresh = false) => {
      const key = `${incoming.versionId}:${incoming.kind}`;
      let batchesAdvanced = false;
      setActiveAiJobs((prev) => {
        const existing = prev[key];
        if (
          existing &&
          incoming.completedBatches > existing.completedBatches
        ) {
          batchesAdvanced = true;
        }
        return { ...prev, [key]: incoming };
      });

      if (
        Array.isArray(incoming.recentlyUpdatedItemIds) &&
        incoming.recentlyUpdatedItemIds.length > 0
      ) {
        const updatedIds = incoming.recentlyUpdatedItemIds;
        setRecentlyAiUpdatedMap((prev) => ({
          ...prev,
          [key]: updatedIds,
        }));
        if (recentlyUpdatedTimersRef.current[key]) {
          clearTimeout(recentlyUpdatedTimersRef.current[key]);
        }
        recentlyUpdatedTimersRef.current[key] = setTimeout(() => {
          setRecentlyAiUpdatedMap((prev) => {
            if (!prev[key]) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
          });
        }, 4500);
      } else if (incoming.status === 'cancelled' || incoming.status === 'failed') {
        if (recentlyUpdatedTimersRef.current[key]) {
          clearTimeout(recentlyUpdatedTimersRef.current[key]);
        }
        setRecentlyAiUpdatedMap((prev) => {
          if (!prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }

      if (
        (triggerRefresh || batchesAdvanced || incoming.status !== 'running') &&
        DATA_MODE === 'api'
      ) {
        void refreshProjectsFromApi().catch(() => undefined);
      }

      if (
        (incoming.status === 'completed' ||
          incoming.status === 'failed' ||
          incoming.status === 'cancelled') &&
        !notifiedAiJobsRef.current.has(incoming.jobId)
      ) {
        notifiedAiJobsRef.current.add(incoming.jobId);
        if (incoming.status === 'completed') {
          if (incoming.kind === 'empathy_auto_populate') {
            notify({
              type: 'success',
              title: 'Auto-Isi Empathy Map Selesai',
              source: 'Empathy Map',
              message: incoming.message,
            });
          } else if (incoming.kind === 'synthesis_generate') {
            notify({
              type: 'success',
              title: 'AI Synthesis Selesai',
              source: 'AI Synthesis',
              message:
                incoming.message ||
                'AI Synthesis, Human Talk, MoSCoW, & Resume berhasil diperbarui.',
            });
          } else {
            showToast(incoming.message || 'Auto-Triage AI selesai');
          }
        } else if (incoming.status === 'cancelled') {
          showToast(incoming.message || 'Proses AI dibatalkan');
        } else {
          notify({
            type: 'error',
            title:
              incoming.kind === 'empathy_auto_populate'
                ? 'Auto-Isi Empathy Map Gagal'
                : incoming.kind === 'synthesis_generate'
                ? 'AI Synthesis Gagal'
                : 'Auto-Triage AI Gagal',
            source:
              incoming.kind === 'empathy_auto_populate'
                ? 'Empathy Map'
                : incoming.kind === 'synthesis_generate'
                ? 'AI Synthesis'
                : 'Hasil Temuan',
            message: incoming.error || incoming.message,
            ...(incoming.kind !== 'findings_auto_triage'
              ? {
                  actionLabel: 'Cek Pengaturan AI',
                  actionTarget: 'settings_ai' as const,
                }
              : {}),
          });
        }
      }
    },
    [notify, refreshProjectsFromApi, showToast]
  );

  const handleCancelAiJob = useCallback(
    async (job: AiBulkJobStateDto) => {
      if (DATA_MODE !== 'api') return;
      setCancellingAiJobId(job.jobId);
      try {
        const cancelled = await apiFetch<AiBulkJobStateDto>(
          `/versions/${job.versionId}/ai-jobs/${job.jobId}/cancel`,
          { method: 'POST' }
        );
        applyIncomingAiJob(cancelled, true);
      } catch (err) {
        notify({
          type: 'error',
          title: 'Gagal Membatalkan AI',
          message: extractApiErrorMessage(
            err,
            'Tidak dapat membatalkan proses AI saat ini.'
          ),
        });
      } finally {
        setCancellingAiJobId((prev) => (prev === job.jobId ? null : prev));
      }
    },
    [applyIncomingAiJob, notify]
  );

  const handleDismissAiJob = useCallback((job: AiBulkJobStateDto) => {
    const key = `${job.versionId}:${job.kind}`;
    setActiveAiJobs((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  // Realtime workspace synchronization via SSE + focus/visibility refresh
  useEffect(() => {
    if (
      DATA_MODE !== 'api' ||
      !isHydrated ||
      !isAuthenticated ||
      mustChangePassword
    ) {
      return;
    }

    let projectsDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let settingsDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (projectsDebounceTimer) clearTimeout(projectsDebounceTimer);
      projectsDebounceTimer = setTimeout(() => {
        void refreshProjectsFromApi().catch(() => undefined);
      }, 250);
    };
    const scheduleSettingsRefresh = () => {
      if (settingsDebounceTimer) clearTimeout(settingsDebounceTimer);
      settingsDebounceTimer = setTimeout(() => {
        void refreshSettingsFromApi().catch(() => undefined);
      }, 150);
    };

    const unsubscribe = subscribeWorkspaceEvents((event) => {
      if (event.type === 'settings-updated') {
        scheduleSettingsRefresh();
      } else if (event.type === 'ai-job-progress' && event.job) {
        applyIncomingAiJob(event.job, true);
      } else {
        if (event.type === 'cluster-reclustering') {
          setIsReclustering(true);
          if (reclusterTimerRef.current) clearTimeout(reclusterTimerRef.current);
          reclusterTimerRef.current = setTimeout(() => {
            setIsReclustering(false);
          }, 15000);
        } else if (event.type === 'cluster-updated') {
          if (reclusterTimerRef.current) clearTimeout(reclusterTimerRef.current);
          setIsReclustering(false);
        }
        scheduleRefresh();
      }
    });

    const onVisibilityOrFocus = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        scheduleRefresh();
        scheduleSettingsRefresh();
      }
    };

    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    return () => {
      if (projectsDebounceTimer) clearTimeout(projectsDebounceTimer);
      if (settingsDebounceTimer) clearTimeout(settingsDebounceTimer);
      unsubscribe();
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    };
  }, [
    isHydrated,
    isAuthenticated,
    mustChangePassword,
    userId,
    refreshProjectsFromApi,
    refreshSettingsFromApi,
    applyIncomingAiJob,
  ]);

  const activeVersionIdForJobs = activeVersion?.id || '';

  // Restore any active background AI jobs on version load/reload
  useEffect(() => {
    if (
      DATA_MODE !== 'api' ||
      !isHydrated ||
      !isAuthenticated ||
      mustChangePassword ||
      !activeVersionIdForJobs
    ) {
      return;
    }
    let cancelled = false;
    void apiFetch<AiBulkJobStateDto[]>(
      `/versions/${activeVersionIdForJobs}/ai-jobs/active`
    )
      .then((jobs) => {
        if (cancelled || !Array.isArray(jobs)) return;
        for (const job of jobs) {
          applyIncomingAiJob(job, false);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    activeVersionIdForJobs,
    isHydrated,
    isAuthenticated,
    mustChangePassword,
    applyIncomingAiJob,
  ]);

  const runningVersionAiJobs = useMemo(
    () =>
      Object.values(activeAiJobs).filter(
        (j) =>
          j.versionId === activeVersionIdForJobs &&
          (j.status === 'running' || j.status === 'queued')
      ),
    [activeAiJobs, activeVersionIdForJobs]
  );

  // Fallback status polling while any AI job is active (anti-SSE-drop safety net)
  useEffect(() => {
    if (
      DATA_MODE !== 'api' ||
      !isHydrated ||
      !isAuthenticated ||
      mustChangePassword ||
      runningVersionAiJobs.length === 0
    ) {
      return;
    }
    const timer = setInterval(() => {
      for (const job of runningVersionAiJobs) {
        void apiFetch<AiBulkJobStateDto>(
          `/versions/${job.versionId}/ai-jobs/${job.jobId}`
        )
          .then((fresh) => {
            applyIncomingAiJob(fresh, false);
          })
          .catch(() => undefined);
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [
    runningVersionAiJobs,
    isHydrated,
    isAuthenticated,
    mustChangePassword,
    applyIncomingAiJob,
  ]);

  const getVersionAiJob = (kind: AiBulkJobKind): AiBulkJobStateDto | null => {
    if (!activeVersionIdForJobs) return null;
    return activeAiJobs[`${activeVersionIdForJobs}:${kind}`] ?? null;
  };
  const findingsTriageAiJob = getVersionAiJob('findings_auto_triage');
  const empathyAiJob = getVersionAiJob('empathy_auto_populate');
  const synthesisAiJob = getVersionAiJob('synthesis_generate');

  // Lightweight fallback polling ONLY while any keyword has active or queued background scrape
  const hasAnyRunningKeyword = useMemo(
    () =>
      projects.some((p) =>
        p.versions.some((v) =>
          (v.keywords || []).some(
            (k) => k.syncStatus === 'running' || k.syncStatus === 'queued'
          )
        )
      ),
    [projects]
  );

  useEffect(() => {
    if (
      DATA_MODE !== 'api' ||
      !isHydrated ||
      !isAuthenticated ||
      mustChangePassword ||
      !hasAnyRunningKeyword
    ) {
      return;
    }
    const timer = setInterval(() => {
      void refreshProjectsFromApi().catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [
    isHydrated,
    isAuthenticated,
    mustChangePassword,
    hasAnyRunningKeyword,
    refreshProjectsFromApi,
  ]);

  const persistTourCompleted = useCallback(() => {
    if (typeof window === 'undefined' || !userId) return;
    try {
      window.localStorage.setItem(`${APP_TOUR_STORAGE_KEY}_${userId}`, '1');
    } catch {
      // ignore storage failure
    }
  }, [userId]);

  const openTour = useCallback(
    (explicitMode?: AppTourMode) => {
      tourReturnSnapshotRef.current = {
        activeAdminView,
        settingsSection,
        activeTab,
        isCreatingProject,
        isMobileSidebarOpen,
        isSidebarCollapsed,
      };
      const resolvedMode: AppTourMode =
        explicitMode ??
        (activeProject &&
        activeVersion &&
        activeAdminView === null &&
        !isCreatingProject
          ? 'workspace'
          : 'onboarding');
      setTourMode(resolvedMode);
      setIsTourOpen(true);
    },
    [
      activeAdminView,
      settingsSection,
      activeTab,
      isCreatingProject,
      isMobileSidebarOpen,
      isSidebarCollapsed,
      activeProject,
      activeVersion,
    ]
  );

  const handleTourNavigateStep = useCallback(
    (target: AppTourNavigationTarget) => {
      setIsReaderMode(false);
      setIsCreatingProject(false);
      setActiveAdminView(target.adminView);
      if (target.settingsSection) {
        setSettingsSection(target.settingsSection);
      }
      if (target.tab) {
        setActiveTab(target.tab);
      }
      if (typeof window !== 'undefined') {
        const isMobileViewport = window.innerWidth < 768;
        if (target.openSidebar) {
          if (isMobileViewport) {
            setIsMobileSidebarOpen(true);
          } else {
            setIsSidebarCollapsed(false);
          }
        } else if (isMobileViewport) {
          setIsMobileSidebarOpen(false);
        }
      }
    },
    []
  );

  const handleTourCloseRestore = useCallback(() => {
    setIsTourOpen(false);
    persistTourCompleted();
    const snap = tourReturnSnapshotRef.current;
    tourReturnSnapshotRef.current = null;
    if (snap) {
      setActiveAdminView(snap.activeAdminView);
      setSettingsSection(snap.settingsSection);
      setActiveTab(snap.activeTab);
      setIsCreatingProject(snap.isCreatingProject);
      setIsMobileSidebarOpen(snap.isMobileSidebarOpen);
      setIsSidebarCollapsed(snap.isSidebarCollapsed);
    }
  }, [persistTourCompleted]);

  const handleTourComplete = useCallback(() => {
    setIsTourOpen(false);
    persistTourCompleted();
    const snap = tourReturnSnapshotRef.current;
    tourReturnSnapshotRef.current = null;
    if (snap) {
      setIsMobileSidebarOpen(snap.isMobileSidebarOpen);
      setIsSidebarCollapsed(snap.isSidebarCollapsed);
    } else {
      setIsMobileSidebarOpen(false);
    }
  }, [persistTourCompleted]);

  const handleTourStartNewProject = useCallback(() => {
    setIsTourOpen(false);
    persistTourCompleted();
    tourReturnSnapshotRef.current = null;
    setIsMobileSidebarOpen(false);
    setActiveAdminView(null);
    setIsReaderMode(false);
    setIsCreatingProject(true);
  }, [persistTourCompleted]);

  useEffect(() => {
    if (!isHydrated || !isAuthenticated || mustChangePassword || !userId) return;
    if (DATA_MODE === 'api' && !hasAppliedInitialSlug) return;
    if (typeof window === 'undefined') return;
    try {
      const tourKey = `${APP_TOUR_STORAGE_KEY}_${userId}`;
      const done = window.localStorage.getItem(tourKey);
      if (!done) {
        openTour(
          projects.length > 0 && activeProject ? 'workspace' : 'onboarding'
        );
      }
    } catch {
      // Ignore storage access failure
    }
  }, [
    isHydrated,
    isAuthenticated,
    mustChangePassword,
    userId,
    hasAppliedInitialSlug,
    projects.length,
    activeProject,
    openTour,
  ]);

  const markReclusteringActive = useCallback(() => {
    setIsReclustering(true);
    if (reclusterTimerRef.current) clearTimeout(reclusterTimerRef.current);
    reclusterTimerRef.current = setTimeout(() => {
      setIsReclustering(false);
    }, 15000);
  }, []);

  const handleSelectProject = (projectId: string) => {
    setIsCreatingProject(false);
    setActiveAdminView(null);
    setActiveProjectId(projectId);
    setSelectedFindingId(null);
    setFindingsSearchQuery('');
    setIsReaderMode(false);
  };

  const updateActiveVersion = (
    updater: (ver: ResearchVersion) => ResearchVersion
  ) => {
    if (!activeProject || !activeVersion) return;
    setProjects((prev) =>
      prev.map((proj) => {
        if (proj.id !== activeProject.id) return proj;
        return {
          ...proj,
          versions: proj.versions.map((v) =>
            v.id === activeVersion.id ? updater(v) : v
          ),
        };
      })
    );
  };

  const handleUpdateFinding = (
    findingId: string,
    updates: Partial<Finding>
  ) => {
    const targetFinding = activeVersion?.findings.find(
      (f) => f.id === findingId
    );
    const normalizedUpdates: Partial<Finding> = { ...updates };
    if (updates.status !== undefined) {
      if (updates.status === 'Noise / Archived') {
        normalizedUpdates.isIncludedInAnalysis = false;
      } else if (updates.sentimentLabel === undefined) {
        normalizedUpdates.sentimentLabel = toSentimentLabel(updates.status);
      }
    }
    const inclusionChanged =
      normalizedUpdates.isIncludedInAnalysis !== undefined &&
      Boolean(targetFinding?.isIncludedInAnalysis) !==
        Boolean(normalizedUpdates.isIncludedInAnalysis);

    updateActiveVersion((ver) => {
      const nextFindings = ver.findings.map((f) =>
        f.id === findingId ? { ...f, ...normalizedUpdates } : f
      );
      const nextClusters =
        normalizedUpdates.isIncludedInAnalysis === false
          ? ver.clusters
              .map((c) => {
                const filteredIds = c.findingIds.filter(
                  (id) => id !== findingId
                );
                return {
                  ...c,
                  findingIds: filteredIds,
                  frequency: filteredIds.length,
                };
              })
              .filter((c) => c.isManual || c.frequency > 0)
          : ver.clusters;
      return {
        ...ver,
        findings: nextFindings,
        clusters: nextClusters,
      };
    });

    if (DATA_MODE === 'api' && activeVersion) {
      const payload: Record<string, unknown> = {};
      if (normalizedUpdates.quote !== undefined) {
        payload.quote = normalizedUpdates.quote;
      }
      if (normalizedUpdates.status !== undefined) {
        payload.status = normalizedUpdates.status;
      }
      if (normalizedUpdates.sentimentLabel !== undefined) {
        payload.sentimentLabel = normalizedUpdates.sentimentLabel;
      }
      if (normalizedUpdates.isIncludedInAnalysis !== undefined) {
        payload.isIncludedInAnalysis = normalizedUpdates.isIncludedInAnalysis;
      }
      if (normalizedUpdates.labels !== undefined) {
        payload.labels = normalizedUpdates.labels;
      }
      if ('quadrant' in normalizedUpdates) {
        payload.empathyQuadrant = normalizedUpdates.quadrant ?? null;
        payload.empathySource = normalizedUpdates.quadrant
          ? normalizedUpdates.empathySource ?? 'manual'
          : null;
      }
      if (inclusionChanged) {
        markReclusteringActive();
      }
      const targetId = targetFinding?.dbId || findingId;
      void apiFetch<{ reclusterQueued?: boolean }>(
        `/findings/${encodeURIComponent(targetId)}?versionId=${encodeURIComponent(activeVersion.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      )
        .then((res) => {
          if (inclusionChanged && res && res.reclusterQueued === false) {
            if (reclusterTimerRef.current) clearTimeout(reclusterTimerRef.current);
            setIsReclustering(false);
          }
        })
        .catch((err) => {
          if (reclusterTimerRef.current) clearTimeout(reclusterTimerRef.current);
          setIsReclustering(false);
          notify({
            type: 'error',
            title: 'Gagal Menyimpan Temuan',
            message: extractApiErrorMessage(
              err,
              `Gagal menyimpan perubahan ${findingId} ke server`
            ),
          });
        });
    }

    if (normalizedUpdates.quadrant && activeTab === 'Hasil Temuan') {
      showToast(
        `${findingId} dipetakan ke Kuadran ${normalizedUpdates.quadrant}`,
        'Buka Empathy Map',
        () => setActiveTab('Empathy Map'),
        'success'
      );
    } else if (normalizedUpdates.status === 'Raw / Perlu Triage') {
      showToast(`${findingId} dikembalikan ke Perlu Label Sentimen`);
    } else if (normalizedUpdates.status === 'Noise / Archived') {
      showToast(`${findingId} diarsipkan`);
    }
  };

  const pollKeywordUntilIdle = useCallback(
    async (
      keywordId: string,
      maxAttempts = 20
    ): Promise<KeywordEntry | null> => {
      let latest: KeywordEntry | null = null;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        await sleep(1500);
        try {
          const kw = await apiFetch<KeywordEntry>(`/keywords/${keywordId}`);
          latest = kw;
          setProjects((prev) =>
            prev.map((proj) => ({
              ...proj,
              versions: proj.versions.map((ver) =>
                (ver.keywords || []).some((k) => k.id === keywordId)
                  ? {
                      ...ver,
                      keywords: (ver.keywords || []).map((k) =>
                        k.id === keywordId
                          ? {
                              ...k,
                              syncStatus: kw.syncStatus ?? k.syncStatus,
                              syncStartedAt:
                                kw.syncStartedAt ?? k.syncStartedAt,
                            }
                          : k
                      ),
                    }
                  : ver
              ),
            }))
          );
          if (kw.syncStatus !== 'running' && kw.syncStatus !== 'queued') {
            break;
          }
        } catch {
          break;
        }
      }
      await refreshProjectsFromApi();
      return latest;
    },
    [refreshProjectsFromApi]
  );

  const handleExecuteLiveIntake = async ({
    sourceTab,
    query,
    operator,
    sources,
    schedule,
    targetPerChannel,
    timeoutSeconds,
    rawCsvText,
    scopeType,
    targetAccounts,
    postUrls,
    maxRating,
    dateRangeDays,
    excludeKeywords,
    keywordFilter,
    onStep,
  }: {
    sourceTab: 'all' | 'social' | 'openalex' | 'csv';
    query: string;
    operator: 'AND' | 'OR';
    sources: SourcePlatform[];
    schedule?: FarmingSchedule;
    targetPerChannel: number;
    timeoutSeconds: number;
    rawCsvText: string;
    scopeType?: KeywordScopeType;
    targetAccounts?: KeywordScopeTargetAccount[];
    postUrls?: string[];
    maxRating?: number | null;
    dateRangeDays?: 7 | 30 | 90 | null;
    excludeKeywords?: string[];
    keywordFilter?: string;
    onStep: (step: number) => void;
  }) => {
    if (!activeVersion) return;

    if (sourceTab === 'csv') {
      const lines = rawCsvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      onStep(1);
      for (const line of lines) {
        const parts = line.includes('|') ? line.split('|') : line.split(',');
        const quote = (parts[0] || line).trim().replace(/^["']|["']$/g, '');
        const author = (parts[1] || 'Responden CSV').trim();
        if (!quote) continue;
        await apiFetch(`/versions/${activeVersion.id}/findings`, {
          method: 'POST',
          body: JSON.stringify({
            quote,
            author,
            source: 'CSV / Manual',
            keywordLabel: query.trim() || 'Upload CSV Manual',
          }),
        });
      }
      onStep(2);
      await refreshProjectsFromApi();
      onStep(3);
      setActiveTab('Hasil Temuan');
      showToast(
        `Berhasil mengimpor ${lines.length} baris CSV`,
        undefined,
        undefined,
        'success'
      );
      return;
    }

    const prevIds = new Set((activeVersion.findings || []).map((f) => f.id));
    onStep(1);

    const createdKw = await apiFetch<{ id: string; query: string }>(
      `/versions/${activeVersion.id}/keywords`,
      {
        method: 'POST',
        body: JSON.stringify({
          query,
          operator,
          sources,
          schedule: schedule as unknown as Record<string, unknown> | undefined,
          targetPerChannel,
          timeoutSeconds,
          scopeType,
          targetAccounts,
          postUrls,
          maxRating,
          dateRangeDays,
          excludeKeywords,
          keywordFilter,
        }),
      }
    );

    setSyncingKeywordIds((prev) => new Set(prev).add(createdKw.id));

    try {
      onStep(2);
      const syncRes = await apiFetch<{
        queued?: boolean;
        workerOffline?: boolean;
        warning?: string;
        lastSyncReport?: KeywordChannelSyncReport[];
      }>(`/keywords/${createdKw.id}/sync`, {
        method: 'POST',
      });

      let syncReports: KeywordChannelSyncReport[] =
        syncRes.lastSyncReport || [];
      let freshProjects: Project[];
      if (syncRes.queued) {
        const pollAttempts = Math.ceil(
          Math.max(45, sources.length * timeoutSeconds + 45) / 1.5
        );
        const polledKw = await pollKeywordUntilIdle(createdKw.id, pollAttempts);
        if (polledKw?.lastSyncReport) syncReports = polledKw.lastSyncReport;
        freshProjects = await apiFetch<Project[]>('/projects');
        setProjects(freshProjects);
      } else {
        if (syncRes.workerOffline && syncRes.warning) {
          notify({
            type: 'warning',
            title: 'Layanan Penarikan Data Tidak Aktif',
            source: 'Penarikan Data',
            message: syncRes.warning,
            actionLabel: 'Buka Pengaturan Sumber Data',
            actionTarget: 'settings_channels',
          });
        }
        freshProjects = await refreshProjectsFromApi();
      }

      const ver = freshProjects
        .flatMap((p) => p.versions)
        .find((v) => v.id === activeVersion.id);
      const addedFindings = (ver?.findings || []).filter(
        (f) => !prevIds.has(f.id)
      );
      const addedIds = addedFindings.map((f) => f.id);

      onStep(3);
      setSelectedKeywordId(createdKw.id);
      setActiveTab('Hasil Temuan');

      if (addedIds.length > 0) {
        const addedSet = new Set(addedIds);
        setNewFindingIds(addedSet);
        setTimeout(() => {
          setNewFindingIds((prev) => {
            const next = new Set(prev);
            for (const id of addedSet) next.delete(id);
            return next;
          });
        }, 8000);
      }

      reportScrapeOutcome({
        label: createdKw.query || query,
        reports: syncReports,
        addedFindings,
        allVersionFindings: ver?.findings || [],
      });
    } finally {
      setSyncingKeywordIds((prev) => {
        const next = new Set(prev);
        next.delete(createdKw.id);
        return next;
      });
    }
  };

  // Local-mode fallback intake
  const handleAddFindings = (
    newFindings: Finding[],
    meta?: {
      keywordId: string;
      keywordQuery: string;
      operator: 'AND' | 'OR';
      sources: string[];
      schedule?: FarmingSchedule;
      targetPerChannel?: number;
      timeoutSeconds?: number;
    }
  ) => {
    updateActiveVersion((ver) => {
      const existingKeywords = ver.keywords || [];
      let nextKeywords = existingKeywords;

      if (meta) {
        const existingIdx = existingKeywords.findIndex(
          (k) => k.id === meta.keywordId
        );
        if (existingIdx >= 0) {
          nextKeywords = existingKeywords.map((k, idx) =>
            idx === existingIdx
              ? { ...k, totalScraped: k.totalScraped + newFindings.length }
              : k
          );
        } else {
          const newEntry: KeywordEntry = {
            id: meta.keywordId,
            query: meta.keywordQuery,
            operator: meta.operator,
            sources: meta.sources,
            targetPerChannel: meta.targetPerChannel ?? 25,
            timeoutSeconds: meta.timeoutSeconds ?? 60,
            createdAt: new Date().toISOString().slice(0, 10),
            schedule: meta.schedule,
            totalScraped: newFindings.length,
          };
          nextKeywords = [...existingKeywords, newEntry];
        }
      }

      return {
        ...ver,
        keywordQuery: meta?.keywordQuery || ver.keywordQuery,
        schedule: meta?.schedule ?? ver.schedule,
        keywords: nextKeywords,
        findings: deduplicateFindings([...newFindings, ...ver.findings]),
      };
    });
    const addedIds = new Set(newFindings.map((f) => f.id));
    setNewFindingIds(addedIds);
    setTimeout(() => {
      setNewFindingIds((prev) => {
        const next = new Set(prev);
        for (const id of addedIds) next.delete(id);
        return next;
      });
    }, 8000);
    if (meta?.keywordId) {
      setSelectedKeywordId(meta.keywordId);
    }
    setActiveTab('Hasil Temuan');
    showToast(
      `Berhasil menambahkan ${newFindings.length} temuan baru ke ${activeVersion?.label || 'versi aktif'}`
    );
  };

  const handleReScrapeKeyword = async (
    kw: KeywordEntry,
    clearRaw = false
  ) => {
    if (!activeProject || !activeVersion) return;
    if (
      syncingKeywordIds.has(kw.id) ||
      kw.syncStatus === 'running' ||
      kw.syncStatus === 'queued'
    ) {
      showToast(
        kw.syncStatus === 'queued'
          ? `Keyword "${kw.query}" sudah masuk antrean penarikan.`
          : `Keyword "${kw.query}" sedang mengambil data.`
      );
      return;
    }

    cancelledKeywordIdsRef.current.delete(kw.id);
    const optimisticStartedAt = new Date().toISOString();
    updateActiveVersion((ver) => ({
      ...ver,
      keywords: (ver.keywords || []).map((k) =>
        k.id === kw.id
          ? { ...k, syncStatus: 'queued', syncStartedAt: optimisticStartedAt }
          : k
      ),
    }));
    setSyncingKeywordIds((prev) => new Set(prev).add(kw.id));

    if (DATA_MODE === 'api') {
      try {
        const prevIds = new Set(activeVersion.findings.map((f) => f.id));
        const res = await apiFetch<{
          queued?: boolean;
          alreadyRunning?: boolean;
          workerOffline?: boolean;
          warning?: string;
          syncStatus?: KeywordEntry['syncStatus'];
          lastSyncReport?: KeywordChannelSyncReport[];
        }>(`/keywords/${kw.id}/sync`, {
          method: 'POST',
          body: JSON.stringify({ clearRaw }),
        });

        let reports: KeywordChannelSyncReport[] = res.lastSyncReport || [];
        let fresh: Project[];
        if (res.queued) {
          if (res.syncStatus === 'running' || res.syncStatus === 'queued') {
            updateActiveVersion((ver) => ({
              ...ver,
              keywords: (ver.keywords || []).map((k) =>
                k.id === kw.id ? { ...k, syncStatus: res.syncStatus } : k
              ),
            }));
          }
          const pollAttempts = Math.ceil(
            Math.max(
              45,
              Math.max(1, kw.sources?.length || 1) * (kw.timeoutSeconds ?? 60) + 45
            ) / 1.5
          );
          const polledKw = await pollKeywordUntilIdle(kw.id, pollAttempts);
          if (polledKw?.lastSyncReport) reports = polledKw.lastSyncReport;
          fresh = await apiFetch<Project[]>('/projects');
          setProjects(fresh);
        } else {
          if (res.workerOffline && res.warning) {
            notify({
              type: 'warning',
              title: 'Layanan Penarikan Data Tidak Aktif',
              source: 'Penarikan Data',
              message: res.warning,
              actionLabel: 'Buka Pengaturan Sumber Data',
              actionTarget: 'settings_channels',
            });
          }
          fresh = await refreshProjectsFromApi();
        }

        const ver = fresh
          .flatMap((p) => p.versions)
          .find((v) => v.id === activeVersion.id);
        const addedFindings = (ver?.findings || []).filter(
          (f) => !prevIds.has(f.id)
        );

        setKeywordDeltas((prev) => ({
          ...prev,
          [kw.id]: addedFindings.length,
        }));
        setTimeout(() => {
          setKeywordDeltas((prev) => {
            const copy = { ...prev };
            delete copy[kw.id];
            return copy;
          });
        }, 4000);

        const wasCancelled =
          cancelledKeywordIdsRef.current.has(kw.id) ||
          reports.some((r) => r.status === 'cancelled');

        if (!wasCancelled) {
          reportScrapeOutcome({
            label: kw.query,
            reports,
            addedFindings,
            allVersionFindings: ver?.findings || [],
          });
        }
      } catch (err) {
        await refreshProjectsFromApi().catch(() => undefined);
        notify({
          type: 'error',
          title: 'Pengambilan Data Keyword Gagal',
          message: extractApiErrorMessage(
            err,
            'Gagal mengambil data keyword dari server'
          ),
        });
      } finally {
        setSyncingKeywordIds((prev) => {
          const next = new Set(prev);
          next.delete(kw.id);
          return next;
        });
      }
      return;
    }

    setSyncingKeywordIds((prev) => {
      const next = new Set(prev);
      next.delete(kw.id);
      return next;
    });
    showToast(
      'Penarikan data sumber eksternal memerlukan koneksi server API Signal.',
      undefined,
      undefined,
      'warning'
    );
  };

  const handleSaveKeywordConfig = async (
    keywordId: string,
    payload: KeywordConfigUpdatePayload
  ) => {
    updateActiveVersion((ver) => ({
      ...ver,
      keywords: (ver.keywords || []).map((k) =>
        k.id === keywordId
          ? {
              ...k,
              query: payload.query,
              operator: payload.operator,
              sources: payload.sources,
              schedule: payload.schedule,
              targetPerChannel: payload.targetPerChannel,
              timeoutSeconds: payload.timeoutSeconds,
            }
          : k
      ),
    }));

    if (DATA_MODE === 'api') {
      await apiFetch(`/keywords/${keywordId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          query: payload.query,
          operator: payload.operator,
          sources: payload.sources,
          schedule: payload.schedule as unknown as Record<string, unknown>,
          targetPerChannel: payload.targetPerChannel,
          timeoutSeconds: payload.timeoutSeconds,
        }),
      });
      await refreshProjectsFromApi();
    }

    notify({
      type: 'success',
      title: 'Konfigurasi Keyword Disimpan',
      source: 'Keyword',
      message: `Konfigurasi keyword "${payload.query}" berhasil disimpan.`,
    });
  };

  const handleSaveAndRescrapeKeyword = async (
    keywordId: string,
    payload: KeywordConfigUpdatePayload,
    clearRaw: boolean
  ) => {
    await handleSaveKeywordConfig(keywordId, payload);
    const updatedKw: KeywordEntry = {
      id: keywordId,
      query: payload.query,
      operator: payload.operator,
      sources: payload.sources,
      schedule: payload.schedule,
      targetPerChannel: payload.targetPerChannel,
      timeoutSeconds: payload.timeoutSeconds,
      createdAt:
        activeVersion?.keywords.find((k) => k.id === keywordId)?.createdAt ||
        new Date().toISOString().slice(0, 10),
      totalScraped:
        activeVersion?.keywords.find((k) => k.id === keywordId)?.totalScraped ||
        0,
    };
    await handleReScrapeKeyword(updatedKw, clearRaw);
  };

  const handleRetryKeywordSource = async (
    keywordId: string,
    source: SourcePlatform
  ) => {
    if (!activeVersion) return;
    const kw = (activeVersion.keywords || []).find((k) => k.id === keywordId);
    if (!kw) return;

    if (DATA_MODE !== 'api') {
      showToast(
        'Penarikan ulang sumber eksternal memerlukan koneksi server API Signal.',
        undefined,
        undefined,
        'warning'
      );
      return;
    }

    cancelledKeywordIdsRef.current.delete(keywordId);
    setSyncingKeywordIds((prev) => new Set(prev).add(keywordId));

    try {
      const prevIds = new Set(activeVersion.findings.map((f) => f.id));
      const res = await apiFetch<{
        queued?: boolean;
        workerOffline?: boolean;
        warning?: string;
        lastSyncReport?: KeywordChannelSyncReport[];
      }>(`/keywords/${keywordId}/retry-source`, {
        method: 'POST',
        body: JSON.stringify({ source }),
      });

      let reports: KeywordChannelSyncReport[] = res.lastSyncReport || [];
      let fresh: Project[];
      if (res.queued) {
        const pollAttempts = Math.ceil(
          Math.max(45, (kw.timeoutSeconds ?? 60) + 45) / 1.5
        );
        const polledKw = await pollKeywordUntilIdle(keywordId, pollAttempts);
        if (polledKw?.lastSyncReport) reports = polledKw.lastSyncReport;
        fresh = await apiFetch<Project[]>('/projects');
        setProjects(fresh);
      } else {
        if (res.workerOffline && res.warning) {
          notify({
            type: 'warning',
            title: 'Layanan Penarikan Data Tidak Aktif',
            source: 'Penarikan Data',
            message: res.warning,
            actionLabel: 'Buka Pengaturan Sumber Data',
            actionTarget: 'settings_channels',
          });
        }
        fresh = await refreshProjectsFromApi();
      }

      const ver = fresh
        .flatMap((p) => p.versions)
        .find((v) => v.id === activeVersion.id);
      const addedFindings = (ver?.findings || []).filter(
        (f) => !prevIds.has(f.id)
      );

      const wasCancelled =
        cancelledKeywordIdsRef.current.has(keywordId) ||
        reports.some((r) => r.status === 'cancelled');

      if (!wasCancelled) {
        const targetReports = reports.filter((r) => r.source === source);
        reportScrapeOutcome({
          label: `${kw.query} (${source})`,
          reports: targetReports.length > 0 ? targetReports : reports,
          addedFindings,
          allVersionFindings: ver?.findings || [],
        });
      }
    } catch (err) {
      notify({
        type: 'error',
        title: `Coba Lagi ${source} Gagal`,
        message: extractApiErrorMessage(
          err,
          `Gagal mencoba ulang penarikan data dari ${source}.`
        ),
      });
    } finally {
      setSyncingKeywordIds((prev) => {
        const next = new Set(prev);
        next.delete(keywordId);
        return next;
      });
    }
  };

  const handleDeleteKeyword = async (keywordId: string) => {
    updateActiveVersion((ver) => ({
      ...ver,
      keywords: (ver.keywords || []).filter((k) => k.id !== keywordId),
      findings: ver.findings.filter((f) => f.keywordId !== keywordId),
    }));
    if (selectedKeywordId === keywordId) {
      setSelectedKeywordId('All');
    }
    if (selectedKeywordDetailId === keywordId) {
      setSelectedKeywordDetailId(null);
    }

    if (DATA_MODE === 'api') {
      try {
        await apiFetch(`/keywords/${keywordId}`, { method: 'DELETE' });
        await refreshProjectsFromApi();
      } catch (err) {
        notify({
          type: 'error',
          title: 'Gagal Menghapus Keyword',
          message: extractApiErrorMessage(err, 'Gagal menghapus keyword di server'),
        });
        return;
      }
    }
    showToast('Keyword beserta temuannya dihapus dari versi ini');
  };

  const handleStopKeyword = async (keywordId: string) => {
    cancelledKeywordIdsRef.current.add(keywordId);
    setSyncingKeywordIds((prev) => {
      const next = new Set(prev);
      next.delete(keywordId);
      return next;
    });
    updateActiveVersion((ver) => ({
      ...ver,
      keywords: (ver.keywords || []).map((k) =>
        k.id === keywordId ? { ...k, syncStatus: 'idle' } : k
      ),
    }));

    if (DATA_MODE === 'api') {
      try {
        await apiFetch(`/keywords/${keywordId}/stop`, { method: 'POST' });
        await refreshProjectsFromApi();
      } catch (err) {
        notify({
          type: 'error',
          title: 'Gagal Menghentikan Penarikan Data',
          message: extractApiErrorMessage(
            err,
            'Gagal membatalkan penarikan data keyword'
          ),
        });
        return;
      }
    }
    notify({
      type: 'info',
      title: 'Penarikan Data Dihentikan',
      source: 'Penarikan Data',
      message: 'Penarikan data keyword dihentikan.',
    });
  };

  const handleStopAllKeywords = async () => {
    if (!activeProject || !activeVersion) return;
    for (const k of activeVersion.keywords || []) {
      cancelledKeywordIdsRef.current.add(k.id);
    }
    setSyncingKeywordIds(new Set());
    updateActiveVersion((ver) => ({
      ...ver,
      keywords: (ver.keywords || []).map((k) => ({ ...k, syncStatus: 'idle' })),
    }));

    if (DATA_MODE === 'api') {
      try {
        await apiFetch(`/projects/${activeProject.id}/keywords/stop-all`, {
          method: 'POST',
        });
        await refreshProjectsFromApi();
      } catch (err) {
        notify({
          type: 'error',
          title: 'Gagal Menghentikan Penarikan Data',
          message: extractApiErrorMessage(
            err,
            'Gagal membatalkan penarikan data pada project ini'
          ),
        });
        return;
      }
    }
    notify({
      type: 'info',
      title: 'Penarikan Data Dihentikan',
      source: 'Penarikan Data',
      message:
        'Seluruh penarikan data yang berjalan pada project ini telah dihentikan.',
    });
  };

  const runVersionSyncAll = async (
    versionId: string,
    allKeywords: KeywordEntry[],
    existingFindings: Finding[]
  ) => {
    if (allKeywords.length === 0) return;

    const kwIds = new Set(allKeywords.map((k) => k.id));
    for (const id of kwIds) cancelledKeywordIdsRef.current.delete(id);

    const baseNow = Date.now();
    const orderIndexById = new Map(allKeywords.map((k, idx) => [k.id, idx]));
    setProjects((prev) =>
      prev.map((proj) => ({
        ...proj,
        versions: proj.versions.map((ver) =>
          ver.id === versionId
            ? {
                ...ver,
                keywords: (ver.keywords || []).map((k) =>
                  kwIds.has(k.id)
                    ? {
                        ...k,
                        syncStatus: 'queued',
                        syncStartedAt: new Date(
                          baseNow + (orderIndexById.get(k.id) ?? 0)
                        ).toISOString(),
                      }
                    : k
                ),
              }
            : ver
        ),
      }))
    );

    if (DATA_MODE === 'api') {
      try {
        const prevIds = new Set(existingFindings.map((f) => f.id));
        const syncRes = await apiFetch<{
          queued?: boolean;
          workerOffline?: boolean;
          warning?: string;
        }>(`/versions/${versionId}/sync-all`, {
          method: 'POST',
        });

        let fresh: Project[] = [];
        if (syncRes.queued) {
          const maxKwTimeoutSec = Math.max(
            ...allKeywords.map((k) => k.timeoutSeconds || 60),
            60
          );
          const maxAttempts = Math.min(
            200,
            Math.max(24, Math.ceil((allKeywords.length * maxKwTimeoutSec + 20) / 1.5))
          );
          for (let attempt = 0; attempt < maxAttempts; attempt++) {
            await sleep(1500);
            fresh = await apiFetch<Project[]>('/projects');
            setProjects(fresh);
            const targetVer = fresh
              .flatMap((p) => p.versions)
              .find((v) => v.id === versionId);
            const stillActive = (targetVer?.keywords || []).some(
              (k) => k.syncStatus === 'running' || k.syncStatus === 'queued'
            );
            if (!stillActive) break;
          }
          void queryClient.invalidateQueries({ queryKey: ['workspace'] });
        } else {
          if (syncRes.workerOffline && syncRes.warning) {
            notify({
              type: 'warning',
              title: 'Layanan Penarikan Data Tidak Aktif',
              source: 'Penarikan Data',
              message: syncRes.warning,
              actionLabel: 'Buka Pengaturan Sumber Data',
              actionTarget: 'settings_channels',
            });
          }
          fresh = await refreshProjectsFromApi();
        }

        const targetVer = fresh
          .flatMap((p) => p.versions)
          .find((v) => v.id === versionId);
        const addedFindings = (targetVer?.findings || []).filter(
          (f) => !prevIds.has(f.id)
        );
        const addedIds = addedFindings.map((f) => f.id);

        if (addedIds.length > 0) {
          setNewFindingIds((prev) => {
            const next = new Set(prev);
            addedIds.forEach((id) => next.add(id));
            return next;
          });
          setTimeout(() => {
            setNewFindingIds((prev) => {
              const next = new Set(prev);
              addedIds.forEach((id) => next.delete(id));
              return next;
            });
          }, 8000);
        }

        const anyCancelled = (targetVer?.keywords || []).some((k) =>
          cancelledKeywordIdsRef.current.has(k.id)
        );
        if (!anyCancelled) {
          const aggregatedReports: KeywordChannelSyncReport[] = [];
          for (const kw of targetVer?.keywords || []) {
            aggregatedReports.push(...(kw.lastSyncReport || []));
          }

          reportChannelSyncIssues(
            `${allKeywords.length} keyword`,
            aggregatedReports
          );

          reportScrapeOutcome({
            label: `${allKeywords.length} keyword`,
            reports: aggregatedReports,
            addedFindings,
            allVersionFindings: targetVer?.findings || [],
            skipChannelIssues: true,
          });
        }
      } catch (err) {
        await refreshProjectsFromApi().catch(() => undefined);
        notify({
          type: 'error',
          title: 'Tarik Semua Data Gagal',
          message: extractApiErrorMessage(
            err,
            'Gagal menarik data semua keyword'
          ),
        });
      } finally {
        setSyncingKeywordIds(new Set());
      }
      return;
    }

    setSyncingKeywordIds(new Set());
    showToast(
      'Penarikan data sumber eksternal memerlukan koneksi server API Signal.',
      undefined,
      undefined,
      'warning'
    );
  };

  const handleReScrape = async () => {
    if (!activeProject || !activeVersion) return;
    const hasInFlight =
      syncingKeywordIds.size > 0 ||
      (activeVersion.keywords || []).some(
        (k) => k.syncStatus === 'running' || k.syncStatus === 'queued'
      );
    if (hasInFlight) return;
    const allKeywords = activeVersion.keywords || [];
    if (allKeywords.length === 0) {
      setIsIntakeOpen(true);
      return;
    }
    await runVersionSyncAll(
      activeVersion.id,
      allKeywords,
      activeVersion.findings
    );
  };

  const handleSelectVersion = (versionId: string) => {
    if (!activeProject) return;
    setProjects((prev) =>
      prev.map((proj) =>
        proj.id === activeProject.id
          ? { ...proj, activeVersionId: versionId }
          : proj
      )
    );
    if (DATA_MODE === 'api') {
      void apiFetch(`/projects/${activeProject.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ activeVersionId: versionId }),
      }).catch(() => undefined);
    }
    setSelectedFindingId(null);
    setFindingsSearchQuery('');
    setIsReaderMode(false);
    const target = activeProject.versions.find((v) => v.id === versionId);
    if (target) {
      showToast(`Beralih ke versi ${target.label}`);
    }
  };

  const handleCreateVersion = async ({
    label,
    notes,
    mode,
  }: {
    label: string;
    notes: string;
    mode: 'empty' | 'continue_keywords';
  }) => {
    if (!activeProject || !activeVersion) return;

    if (DATA_MODE === 'api') {
      try {
        await apiFetch(`/projects/${activeProject.id}/versions`, {
          method: 'POST',
          body: JSON.stringify({ label, notes, mode }),
        });
        await refreshProjectsFromApi();
        setSelectedFindingId(null);
        setActiveTab('Keyword');
        showToast(`Versi ${label} berhasil dibuat & diaktifkan`);
      } catch (err) {
        const msg = extractApiErrorMessage(err, 'Gagal membuat versi baru.');
        notify({
          type: 'error',
          title: 'Gagal Membuat Versi',
          source: 'Versi Riset',
          message: msg,
        });
        throw err;
      }
      return;
    }

    const nextNum = activeProject.versions.length + 1;
    const copiedKeywords =
      mode === 'continue_keywords'
        ? (activeVersion.keywords || []).map((k) => ({ ...k, totalScraped: 0 }))
        : [];
    const newVersion: ResearchVersion = {
      id: `v${nextNum}-${Date.now().toString().slice(-4)}`,
      label: label || `v${nextNum}`,
      keywordQuery:
        mode === 'continue_keywords'
          ? activeVersion.keywordQuery
          : '',
      createdAt: new Date().toISOString().slice(0, 10),
      notes,
      schedule:
        mode === 'continue_keywords' && activeVersion.schedule
          ? { ...activeVersion.schedule }
          : undefined,
      keywords: copiedKeywords,
      findings: [],
      clusters: [],
      brief: null,
      finalReport: null,
    };

    setProjects((prev) =>
      prev.map((proj) =>
        proj.id === activeProject.id
          ? {
              ...proj,
              activeVersionId: newVersion.id,
              versions: [...proj.versions, newVersion],
            }
          : proj
      )
    );
    setSelectedFindingId(null);
    setActiveTab('Keyword');
    showToast(`Versi ${newVersion.label} berhasil dibuat & diaktifkan`);
  };

  const handleUpdateVersion = (
    versionId: string,
    updates: { label: string; notes: string }
  ) => {
    if (!activeProject) return;
    setProjects((prev) =>
      prev.map((proj) =>
        proj.id === activeProject.id
          ? {
              ...proj,
              versions: proj.versions.map((v) =>
                v.id === versionId ? { ...v, ...updates } : v
              ),
            }
          : proj
      )
    );
    if (DATA_MODE === 'api') {
      void apiFetch(`/versions/${versionId}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      }).catch(() => undefined);
    }
    showToast(`Versi "${updates.label}" diperbarui`);
  };

  const handleDeleteVersion = async (versionId: string) => {
    if (!activeProject || activeProject.versions.length <= 1) return;
    if (DATA_MODE === 'api') {
      try {
        await apiFetch(`/versions/${versionId}`, { method: 'DELETE' });
        await refreshProjectsFromApi();
        showToast('Versi dihapus dari project');
      } catch (err) {
        void refreshProjectsFromApi();
        notify({
          type: 'error',
          title: 'Gagal Menghapus Versi',
          source: 'Versi Riset',
          message: extractApiErrorMessage(
            err,
            'Gagal menghapus versi di server.'
          ),
        });
        throw err;
      }
      return;
    }

    setProjects((prev) =>
      prev.map((proj) => {
        if (proj.id !== activeProject.id || proj.versions.length <= 1) {
          return proj;
        }
        const remaining = proj.versions.filter((v) => v.id !== versionId);
        const nextActiveId =
          proj.activeVersionId === versionId
            ? remaining[remaining.length - 1].id
            : proj.activeVersionId;
        return {
          ...proj,
          activeVersionId: nextActiveId,
          versions: remaining,
        };
      })
    );
    showToast('Versi dihapus dari project');
  };

  const handleSaveProjectBrand = async (value: string) => {
    if (!activeProject) return;
    const projectId = activeProject.id;
    const previous = activeProject.brandKeywords || '';
    setProjects((prev) =>
      prev.map((proj) =>
        proj.id === projectId ? { ...proj, brandKeywords: value } : proj
      )
    );
    if (DATA_MODE === 'api') {
      try {
        await apiFetch(`/projects/${projectId}`, {
          method: 'PATCH',
          body: JSON.stringify({ brandKeywords: value }),
        });
      } catch {
        setProjects((prev) =>
          prev.map((proj) =>
            proj.id === projectId ? { ...proj, brandKeywords: previous } : proj
          )
        );
        showToast('Gagal menyimpan brand. Coba lagi.');
        return;
      }
    }
    showToast(
      value
        ? 'Brand disimpan. Berlaku untuk penarikan data berikutnya.'
        : 'Brand dikosongkan.'
    );
  };

  const handleSavePreset = (preset: FarmingPreset) => {
    if (!activeProject) return;
    const nextPresets = [preset, ...(activeProject.farmingPresets || [])];
    setProjects((prev) =>
      prev.map((proj) =>
        proj.id === activeProject.id
          ? { ...proj, farmingPresets: nextPresets }
          : proj
      )
    );
    if (DATA_MODE === 'api') {
      void apiFetch(`/projects/${activeProject.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ farmingPresets: nextPresets }),
      }).catch(() => undefined);
    }
    showToast(`Preset "${preset.name}" disimpan ke Koleksi Farming`);
  };

  const handleUpdateClusters = (clusters: LocalCluster[]) => {
    updateActiveVersion((ver) => ({ ...ver, clusters }));
  };

  // Real API Local Clustering (MiniLM-L12-v2 ONNX on @signal/worker)
  const handleExecuteLocalClustering = async (
    options?: RunLocalClusteringRequestDto
  ) => {
    if (!activeVersion) return;
    try {
      const res = await apiFetch<{ queued?: boolean }>(
        `/versions/${activeVersion.id}/clusters/run`,
        {
          method: 'POST',
          body: JSON.stringify({
            similarityThreshold: options?.similarityThreshold,
            scope: options?.scope,
          }),
        }
      );
      if (res.queued) {
        for (let i = 0; i < 18; i++) {
          await sleep(1500);
          const fresh = await apiFetch<Project[]>('/projects');
          const ver = fresh
            .flatMap((p) => p.versions)
            .find((v) => v.id === activeVersion.id);
          if (i >= 1 && ver && !ver.isAiStale) {
            setProjects(fresh);
            showToast(
              `Clustering semantik lokal selesai (${ver.clusters.length} klaster terbentuk)`
            );
            return;
          }
        }
      }
      const fresh = await refreshProjectsFromApi();
      const ver = fresh
        .flatMap((p) => p.versions)
        .find((v) => v.id === activeVersion.id);
      showToast(
        `Clustering selesai (${ver?.clusters.length ?? 0} klaster terbentuk)`
      );
    } catch (err) {
      notify({
        type: 'error',
        title: 'Clustering Lokal Gagal',
        message: extractApiErrorMessage(
          err,
          'Gagal menjalankan clustering lokal'
        ),
      });
    }
  };

  const handleBulkUpdateFindingsStatus = async (
    findingIds: string[],
    status: FindingStatus
  ) => {
    if (!activeVersion || findingIds.length === 0) return;
    const idSet = new Set(findingIds);
    const sentimentLabel =
      status === 'Noise / Archived' ? undefined : toSentimentLabel(status);
    updateActiveVersion((ver) => ({
      ...ver,
      findings: ver.findings.map((f) =>
        idSet.has(f.id)
          ? {
              ...f,
              status,
              ...(status === 'Noise / Archived'
                ? { isIncludedInAnalysis: false }
                : { sentimentLabel }),
            }
          : f
      ),
      clusters:
        status === 'Noise / Archived'
          ? ver.clusters
              .map((c) => {
                const filteredIds = c.findingIds.filter((id) => !idSet.has(id));
                return {
                  ...c,
                  findingIds: filteredIds,
                  frequency: filteredIds.length,
                };
              })
              .filter((c) => c.isManual || c.frequency > 0)
          : ver.clusters,
    }));

    if (DATA_MODE === 'api') {
      try {
        if (status === 'Noise / Archived') markReclusteringActive();
        const res = await apiFetch<{ reclusterQueued?: boolean }>(
          `/versions/${activeVersion.id}/findings/bulk-status`,
          {
            method: 'POST',
            body: JSON.stringify({ findingIds, status }),
          }
        );
        if (!res?.reclusterQueued) {
          if (reclusterTimerRef.current) clearTimeout(reclusterTimerRef.current);
          setIsReclustering(false);
        }
        await refreshProjectsFromApi();
      } catch (err) {
        if (reclusterTimerRef.current) clearTimeout(reclusterTimerRef.current);
        setIsReclustering(false);
        await refreshProjectsFromApi().catch(() => undefined);
        notify({
          type: 'error',
          title: 'Aksi Massal Gagal',
          message: extractApiErrorMessage(
            err,
            'Gagal memperbarui status beberapa temuan'
          ),
        });
        return;
      }
    }
    showToast(
      status === 'Noise / Archived'
        ? `${findingIds.length} temuan diarsipkan`
        : `${findingIds.length} temuan diberi label ${status}`
    );
  };

  const handleBulkUpdateFindingsAnalysis = async (
    findingIds: string[],
    isIncludedInAnalysis: boolean
  ) => {
    if (!activeVersion || findingIds.length === 0) return;
    const idSet = new Set(findingIds);
    updateActiveVersion((ver) => ({
      ...ver,
      findings: ver.findings.map((f) =>
        idSet.has(f.id)
          ? {
              ...f,
              isIncludedInAnalysis,
              ...(isIncludedInAnalysis && f.status === 'Noise / Archived'
                ? { status: 'Raw / Perlu Triage' as FindingStatus }
                : {}),
            }
          : f
      ),
      clusters: !isIncludedInAnalysis
        ? ver.clusters
            .map((c) => {
              const filteredIds = c.findingIds.filter((id) => !idSet.has(id));
              return {
                ...c,
                findingIds: filteredIds,
                frequency: filteredIds.length,
              };
            })
            .filter((c) => c.isManual || c.frequency > 0)
        : ver.clusters,
    }));

    if (DATA_MODE === 'api') {
      try {
        markReclusteringActive();
        const res = await apiFetch<{ reclusterQueued?: boolean }>(
          `/versions/${activeVersion.id}/findings/bulk-analysis`,
          {
            method: 'POST',
            body: JSON.stringify({ findingIds, isIncludedInAnalysis }),
          }
        );
        if (!res?.reclusterQueued) {
          if (reclusterTimerRef.current) clearTimeout(reclusterTimerRef.current);
          setIsReclustering(false);
        }
        await refreshProjectsFromApi();
      } catch (err) {
        if (reclusterTimerRef.current) clearTimeout(reclusterTimerRef.current);
        setIsReclustering(false);
        await refreshProjectsFromApi().catch(() => undefined);
        notify({
          type: 'error',
          title: 'Aksi Massal Gagal',
          message: extractApiErrorMessage(
            err,
            'Gagal memperbarui status bahan analisa'
          ),
        });
        return;
      }
    }
    showToast(
      isIncludedInAnalysis
        ? `${findingIds.length} temuan disertakan ke bahan analisa`
        : `${findingIds.length} temuan dikeluarkan dari bahan analisa`
    );
  };

  const handleAutoTriageFindings = async (
    mode: 'apply_suggestions' | 'archive_generic_noise' | 'ai_classify'
  ) => {
    if (!activeVersion) return;

    if (DATA_MODE === 'api') {
      try {
        const res = await apiFetch<{
          updatedCount?: number;
          jobId?: string;
          job?: AiBulkJobStateDto;
        }>(`/versions/${activeVersion.id}/findings/auto-triage`, {
          method: 'POST',
          body: JSON.stringify({
            mode,
            ...(mode === 'ai_classify' ? { providerMode: 'external' } : {}),
          }),
        });
        if (res.job) {
          applyIncomingAiJob(res.job, false);
          return;
        }
        await refreshProjectsFromApi();
        const count = res.updatedCount ?? 0;
        showToast(
          mode === 'archive_generic_noise'
            ? `${count} temuan noise generik dipindahkan ke Noise`
            : `${count} saran kategori AI lokal dikonfirmasi`
        );
      } catch (err) {
        notify({
          type: 'error',
          title: 'Auto-Triage Gagal',
          message: extractApiErrorMessage(
            err,
            'Gagal menerapkan saran AI'
          ),
        });
      }
      return;
    }

    let localUpdated = 0;
    updateActiveVersion((ver) => ({
      ...ver,
      findings: ver.findings.map((f) => {
        if (f.status !== 'Raw / Perlu Triage') return f;
        const s = f.suggestedStatus
          ? {
              suggestedStatus: f.suggestedStatus,
              confidence: f.suggestionConfidence ?? 0.85,
            }
          : classifyFindingHeuristic({
              quote: f.quote,
              author: f.author,
              source: f.source,
            });
        if (mode === 'archive_generic_noise') {
          if (
            (s.suggestedStatus === 'Noise / Archived' &&
              s.confidence >= 0.85) ||
            isGenericNoiseFinding(f)
          ) {
            localUpdated += 1;
            return { ...f, status: 'Noise / Archived' };
          }
          return f;
        }
        if (
          s.suggestedStatus !== 'Raw / Perlu Triage' &&
          s.confidence >= 0.72
        ) {
          localUpdated += 1;
          return { ...f, status: s.suggestedStatus };
        }
        return f;
      }),
    }));
    showToast(
      mode === 'archive_generic_noise'
        ? `${localUpdated} temuan noise generik dipindahkan ke Noise`
        : `${localUpdated} saran kategori lokal dikonfirmasi`
    );
  };

  const handleTriageCluster = async (
    clusterId: string,
    status: FindingStatus
  ) => {
    if (!activeVersion) return;
    const targetCluster = activeVersion.clusters.find(
      (c) => c.id === clusterId
    );
    if (!targetCluster) return;
    const memberIds = new Set(targetCluster.findingIds);

    updateActiveVersion((ver) => ({
      ...ver,
      findings: ver.findings.map((f) =>
        memberIds.has(f.id) ? { ...f, status } : f
      ),
      clusters:
        status === 'Noise / Archived'
          ? ver.clusters.filter((c) => c.id !== clusterId)
          : status === 'Positif / Delighter'
          ? ver.clusters.map((c) =>
              c.id === clusterId ? { ...c, selected: false } : c
            )
          : ver.clusters,
    }));

    if (DATA_MODE === 'api') {
      try {
        const res = await apiFetch<{ updatedCount: number }>(
          `/clusters/${clusterId}/triage`,
          {
            method: 'POST',
            body: JSON.stringify({ status }),
          }
        );
        await refreshProjectsFromApi();
        showToast(`${res.updatedCount} temuan klaster ditandai ${status}`);
      } catch (err) {
        await refreshProjectsFromApi().catch(() => undefined);
        notify({
          type: 'error',
          title: 'Triage Klaster Gagal',
          message: extractApiErrorMessage(
            err,
            'Gagal menerapkan status massal pada klaster'
          ),
        });
      }
      return;
    }

    showToast(`${targetCluster.findingIds.length} temuan klaster ditandai ${status}`);
  };

  const handleAutoPopulateEmpathyMap = async (
    overrideMode?: AiExecutionOverrideMode,
    replaceExistingAiDrafts?: boolean
  ): Promise<AutoPopulateEmpathyMapResponseDto | void> => {
    if (!activeProject || !activeVersion) return;
    const modeToUse = overrideMode ?? aiExecutionMode;

    if (DATA_MODE === 'local') {
      const includeRaw =
        settings.aiConfig?.includeRawFindings ??
        settings.aiIncludeRawFindings ??
        true;
      const rawLimit =
        settings.aiConfig?.maxQuotesPerRun ?? settings.aiMaxQuotesPerRun ?? 0;
      const limit =
        modeToUse === 'local' || rawLimit === 0
          ? Number.MAX_SAFE_INTEGER
          : rawLimit;
      const unmapped = activeVersion.findings.filter(
        (f) =>
          (!f.quadrant ||
            (replaceExistingAiDrafts && f.empathySource !== 'manual')) &&
          f.status !== 'Noise / Archived' &&
          (!settings.separateJournalFromEmpathy ||
            f.source !== 'Jurnal (OpenAlex)')
      );
      const valid = unmapped.filter(
        (f) =>
          f.status === 'Pain Point' ||
          f.status === 'Workaround' ||
          f.status === 'Positif / Delighter'
      );
      const targets = (valid.length > 0 ? valid : includeRaw ? unmapped : []).slice(
        0,
        limit
      );
      const counts = { says: 0, thinks: 0, feels: 0, does: 0 };
      const mappedById = new Map<string, Finding['quadrant']>();
      for (const f of targets) {
        const lower = f.quote.toLowerCase();
        const q: Finding['quadrant'] =
          f.status === 'Workaround' ||
          /(terpaksa|akalin|pindah ke|coba\s+|sudah\s+(?:coba|uninstall|hapus)|share\s+tips|minta\s+(?:tips|saran)|uninstall|ganti\s+)/i.test(
            lower
          )
            ? 'Does'
            : /(kesal|kecewa|frustrasi|cemas|marah|puas|tolong\s+lah)/i.test(lower) ||
              /[😭😢😡🤬😤😩😫😔😞😰😨💔🙏]/u.test(f.quote)
            ? 'Feels'
            : /(seharusnya|harusnya|mestinya|berharap|menurut|kenapa|kok\s+bisa|apakah|kira-kira)/i.test(
                lower
              )
            ? 'Thinks'
            : 'Says';
        mappedById.set(f.id, q);
        if (q === 'Says') counts.says += 1;
        else if (q === 'Thinks') counts.thinks += 1;
        else if (q === 'Feels') counts.feels += 1;
        else counts.does += 1;
      }
      updateActiveVersion((ver) => ({
        ...ver,
        findings: ver.findings.map((f) =>
          mappedById.has(f.id)
            ? { ...f, quadrant: mappedById.get(f.id), empathySource: 'ai' }
            : f
        ),
      }));
      return {
        versionId: activeVersion.id,
        mode: 'local_heuristic',
        model: 'signal-local-heuristic-v1',
        totalAnalyzed: targets.length,
        totalAdded: targets.length,
        counts,
        message: `${targets.length} kutipan dipetakan otomatis.`,
      };
    }

    try {
      const res = await apiFetch<AutoPopulateEmpathyMapResponseDto>(
        `/versions/${activeVersion.id}/empathy-map/auto-populate`,
        {
          method: 'POST',
          body: JSON.stringify({
            providerMode: modeToUse,
            ...(replaceExistingAiDrafts
              ? { replaceExistingAiDrafts: true, remapAiMapped: true }
              : {}),
          }),
        }
      );
      if (res.job) {
        applyIncomingAiJob(res.job, false);
        return res;
      }
      await refreshProjectsFromApi();
      notify({
        type: res.totalAdded > 0 ? 'success' : 'info',
        title:
          res.totalAdded > 0
            ? 'Auto-Isi Empathy Map Selesai'
            : 'Tidak Ada Temuan Baru',
        source: 'Empathy Map',
        message: res.message,
      });
      return res;
    } catch (err) {
      const message = extractApiErrorMessage(
        err,
        'Gagal menjalankan Auto-Isi Empathy Map.'
      );
      notify({
        type: 'error',
        title: 'Auto-Isi Empathy Map Gagal',
        source: 'Empathy Map',
        message,
        actionLabel: 'Cek Pengaturan AI',
        actionTarget: 'settings_ai',
      });
      throw err;
    }
  };

  const handleClearEmpathyAiDrafts = async (): Promise<void> => {
    if (!activeProject || !activeVersion) return;
    if (DATA_MODE === 'local') {
      updateActiveVersion((ver) => ({
        ...ver,
        findings: ver.findings.map((f) =>
          f.empathySource !== 'manual' && f.quadrant
            ? {
                ...f,
                quadrant: undefined,
                empathySource: undefined,
                empathyInsight: undefined,
                empathyCleanedQuote: undefined,
              }
            : f
        ),
      }));
      showToast('Draf AI di Empathy Map dibersihkan');
      return;
    }

    try {
      const res = await apiFetch<{ clearedCount: number }>(
        `/versions/${activeVersion.id}/empathy-map/ai-drafts`,
        { method: 'DELETE' }
      );
      await refreshProjectsFromApi();
      showToast(
        res.clearedCount > 0
          ? `${res.clearedCount} draf AI di Empathy Map dibersihkan`
          : 'Tidak ada draf AI untuk dihapus'
      );
    } catch (err) {
      notify({
        type: 'error',
        title: 'Gagal Menghapus Draf AI',
        source: 'Empathy Map',
        message: extractApiErrorMessage(
          err,
          'Gagal membersihkan draf AI pada Empathy Map.'
        ),
      });
      throw err;
    }
  };

  const [aiExecutionMode, setAiExecutionMode] =
    useState<AiExecutionOverrideMode>('external');
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);

  useEffect(() => {
    setAiExecutionMode('external');
  }, [settings.aiProviderMode]);

  const handleExecuteSynthesis = async (
    selectedClusterIds: string[],
    overrideMode?: AiExecutionOverrideMode
  ) => {
    if (!activeProject || !activeVersion) return;
    const modeToUse = overrideMode ?? aiExecutionMode;
    setIsGeneratingAi(true);
    try {
      const res = await apiFetch<{
        queued?: boolean;
        jobId?: string;
        job?: AiBulkJobStateDto;
        cached?: boolean;
      }>(`/versions/${activeVersion.id}/synthesis/generate`, {
        method: 'POST',
        body: JSON.stringify({
          clusterIds: selectedClusterIds,
          providerMode: modeToUse,
        }),
      });
      if (res?.job) {
        applyIncomingAiJob(res.job, false);
        return;
      }
      await refreshProjectsFromApi();
      notify({
        type: 'success',
        title: 'AI Synthesis Selesai',
        source: 'AI Synthesis',
        message:
          'AI Synthesis, Human Talk, MoSCoW, & Resume berhasil diperbarui.',
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'AI Synthesis Gagal',
        source: 'AI Synthesis',
        message: extractApiErrorMessage(
          err,
          'Gagal menjalankan ekstraksi sintesis AI'
        ),
        actionLabel: 'Cek Pengaturan AI',
        actionTarget: 'settings_ai',
      });
      throw err;
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleImportSynthesisJson = async (file: File) => {
    if (!activeProject || !activeVersion) return;
    let parsedJson: unknown;
    try {
      const rawText = await file.text();
      parsedJson = JSON.parse(rawText);
    } catch {
      notify({
        type: 'error',
        title: 'File JSON Tidak Valid',
        source: 'Import Analisa',
        message: `File "${file.name}" bukan format JSON yang valid.`,
      });
      throw new Error('File JSON tidak valid.');
    }

    try {
      const summary = await apiFetch<SynthesisImportSummaryDto>(
        `/versions/${activeVersion.id}/synthesis/import-json`,
        {
          method: 'POST',
          body: JSON.stringify(parsedJson),
        }
      );
      await refreshProjectsFromApi();
      const summaryMsg = `${summary.totalProcessedFindings} temuan diperbarui (${summary.empathyMappedCount} Empathy Map, ${summary.clustersCount} klaster, ${summary.moscowItemsCount} MoSCoW, ${summary.humanTalkNotesCount} catatan Human Talk).`;
      showToast('Import hasil analisa JSON berhasil');
      notify({
        type: 'success',
        title: 'Import Hasil Analisa Berhasil',
        source: 'Import Analisa',
        message: summaryMsg,
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Import Hasil Analisa Gagal',
        source: 'Import Analisa',
        message: extractApiErrorMessage(
          err,
          'Gagal mengimpor JSON hasil analisa ke server.'
        ),
      });
      throw err;
    }
  };

  const handleSaveSettings = (
    newSettings: WorkspaceSettings
  ): Promise<WorkspaceSettings | null> => {
    return new Promise<WorkspaceSettings | null>((resolve) => {
      saveSettingsMutation.mutate(newSettings, {
        onSuccess: (saved) => {
          const merged = { ...DEFAULT_SETTINGS, ...saved };
          setSettings(merged);
          queryClient.setQueryData<WorkspaceBootstrapData | undefined>(
            ['workspace', DATA_MODE, userId || 'anon'],
            (prev) => (prev ? { ...prev, settings: merged } : prev)
          );
          notify({
            type: 'success',
            title: 'Pengaturan Disimpan',
            source: 'Pengaturan',
            message: 'Pengaturan riset berhasil disimpan ke server.',
          });
          resolve(merged);
        },
        onError: (err) => {
          notify({
            type: 'error',
            title: 'Gagal Menyimpan Pengaturan',
            source: 'Pengaturan',
            message: extractApiErrorMessage(err, 'Gagal menyimpan pengaturan.'),
          });
          resolve(null);
        },
      });
    });
  };

  const handleImportBackup = async ({
    projects: importedProjects,
    settings: importedSettings,
    restoreSettings,
  }: {
    projects: Project[];
    settings?: WorkspaceSettings;
    restoreSettings: boolean;
  }) => {
    if (DATA_MODE === 'api') {
      try {
        const res = await apiFetch<{
          importedCount: number;
          projects: Project[];
          settings?: WorkspaceSettings;
        }>('/projects/import-backup', {
          method: 'POST',
          body: JSON.stringify({
            projects: importedProjects,
            settings: restoreSettings ? importedSettings : undefined,
            restoreSettings,
          }),
        });
        const fresh = await refreshProjectsFromApi();
        if (res.projects?.[0]?.id) {
          setActiveProjectId(res.projects[0].id);
        } else if (fresh[0]?.id) {
          setActiveProjectId(fresh[0].id);
        }
        if (restoreSettings && res.settings) {
          setSettings(res.settings);
        }
        setSelectedKeywordId('All');
        setSelectedFindingId(null);
        setFindingsSearchQuery('');
        notify({
          type: 'success',
          title: 'Cadangan Berhasil Dipulihkan',
          source: 'Backup & Reset',
          message: `${res.importedCount} project${restoreSettings ? ' dan konfigurasi workspace' : ''} berhasil disimpan ke database.`,
        });
        showToast(`${res.importedCount} project berhasil dipulihkan`);
        return { importedCount: res.importedCount };
      } catch (err) {
        const message = extractApiErrorMessage(
          err,
          'Gagal memulihkan cadangan data ke database.'
        );
        notify({
          type: 'error',
          title: 'Gagal Memulihkan Cadangan',
          source: 'Backup & Reset',
          message,
        });
        throw new Error(message);
      }
    }

    const existingNames = new Set(
      projects.map((p) => p.name.trim().toLowerCase())
    );
    const normalized = importedProjects.map((p, idx) => {
      let nextName = p.name.trim() || `Project Impor ${idx + 1}`;
      if (existingNames.has(nextName.toLowerCase())) {
        nextName = `${nextName} (Hasil Impor)`;
      }
      existingNames.add(nextName.toLowerCase());
      return {
        ...p,
        id: `imp-${Date.now()}-${idx}`,
        name: nextName,
        versions: (p.versions || []).map((v) => ({
          ...v,
          findings: deduplicateFindings(v.findings || []),
        })),
      };
    });
    setProjects((prev) => [...prev, ...normalized]);
    if (normalized[0]?.id) {
      setActiveProjectId(normalized[0].id);
    }
    if (restoreSettings && importedSettings) {
      setSettings(importedSettings);
      saveSettingsMutation.mutate(importedSettings);
    }
    setSelectedKeywordId('All');
    setSelectedFindingId(null);
    setFindingsSearchQuery('');
    showToast(`${normalized.length} project berhasil dipulihkan dari file JSON`);
    return { importedCount: normalized.length };
  };

  const handleCreateProject = async (payload: CreateProjectWizardPayload) => {
    const {
      name,
      description,
      brandKeywords,
      initialKeywords,
      sources,
      autoSync,
      targetPerChannel,
      scopeType,
      targetAccounts,
      postUrls,
      maxRating,
      dateRangeDays,
      excludeKeywords,
    } = payload;

    if (DATA_MODE === 'api') {
      try {
        const created = await apiFetch<Project>('/projects', {
          method: 'POST',
          body: JSON.stringify({ name, description, brandKeywords }),
        });

        const targetVersionId =
          created.activeVersionId || created.versions?.[0]?.id;
        let createdKeywords: KeywordEntry[] = [];

        if (targetVersionId && initialKeywords.length > 0) {
          createdKeywords = await Promise.all(
            initialKeywords.map((query) =>
              apiFetch<KeywordEntry>(
                `/versions/${targetVersionId}/keywords`,
                {
                  method: 'POST',
                  body: JSON.stringify({
                    query,
                    operator: 'OR',
                    sources,
                    targetPerChannel,
                    timeoutSeconds: 60,
                    scopeType,
                    targetAccounts,
                    postUrls,
                    maxRating,
                    dateRangeDays,
                    excludeKeywords,
                    keywordFilter: query,
                  }),
                }
              )
            )
          );
        }

        const fresh = await refreshProjectsFromApi();
        const target = fresh.find((p) => p.id === created.id) || created;
        setIsCreatingProject(false);
        setActiveAdminView(null);
        setActiveProjectId(target.id);
        setActiveTab('Keyword');
        setSelectedFindingId(null);

        if (targetVersionId && autoSync && createdKeywords.length > 0) {
          showToast(
            `Project "${target.name}" dibuat · Menarik data untuk ${createdKeywords.length} keyword...`
          );
          void runVersionSyncAll(targetVersionId, createdKeywords, []);
        } else {
          showToast(`Project "${target.name}" berhasil dibuat`);
        }
      } catch (err) {
        const msg = extractApiErrorMessage(err, 'Gagal membuat project baru.');
        notify({
          type: 'error',
          title: 'Gagal Membuat Project',
          source: 'Project',
          message: msg,
        });
        throw new Error(msg);
      }
      return;
    }

    const nowDate = new Date().toISOString().slice(0, 10);
    const initialVersionId = `v1-${Date.now().toString().slice(-4)}`;
    const localKeywords: KeywordEntry[] = initialKeywords.map((q, idx) => ({
      id: `kw-${Date.now()}-${idx}`,
      query: q,
      operator: 'OR',
      sources,
      targetPerChannel,
      timeoutSeconds: 60,
      createdAt: nowDate,
      totalScraped: 0,
      scopeType,
      targetAccounts,
      postUrls,
      maxRating,
      dateRangeDays,
      excludeKeywords,
      keywordFilter: q,
    }));

    const newProj: Project = {
      id: `proj-${Date.now()}`,
      name,
      description,
      brandKeywords: brandKeywords || '',
      createdAt: nowDate,
      activeVersionId: initialVersionId,
      farmingPresets: [],
      versions: [
        {
          id: initialVersionId,
          label: 'v1',
          keywordQuery: initialKeywords.join(' · '),
          createdAt: nowDate,
          notes: description || 'Versi awal riset',
          keywords: localKeywords,
          findings: [],
          clusters: [],
          brief: null,
          finalReport: null,
        },
      ],
    };
    setProjects((prev) => [...prev, newProj]);
    setIsCreatingProject(false);
    setActiveAdminView(null);
    setActiveProjectId(newProj.id);
    setActiveTab('Keyword');
    setSelectedFindingId(null);
    showToast(`Project "${name}" berhasil dibuat`);
  };

  const handleLogin = (user: UserProfileDto, rememberDevice: boolean = true) => {
    prevUserIdRef.current = user.id;
    setProjects([]);
    setActiveProjectId('');
    setSettings(DEFAULT_SETTINGS);
    setThresholdConfig(DEFAULT_THRESHOLD_CONFIG);
    setMonitoredAccounts([]);
    setActiveAiJobs({});
    notifiedAiJobsRef.current.clear();
    setSelectedFindingId(null);
    setSelectedKeywordDetailId(null);
    setHasAppliedInitialSlug(false);
    queryClient.clear();

    const targetRoute =
      typeof window !== 'undefined'
        ? parseWorkspaceSegments(
            window.location.pathname.split('/').filter(Boolean)
          )
        : parsedInitialRoute;

    if (targetRoute.isNewProject) {
      setIsCreatingProject(true);
      setActiveAdminView(null);
    } else if (targetRoute.adminView) {
      setIsCreatingProject(false);
      setActiveAdminView(targetRoute.adminView);
    } else {
      setIsCreatingProject(false);
      setActiveAdminView(null);
      if (targetRoute.tab) {
        setActiveTab(targetRoute.tab);
      }
    }

    if (DATA_MODE === 'local' && typeof window !== 'undefined') {
      const authPayload = JSON.stringify({
        isAuthenticated: true,
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        userRole: user.role,
        mustChangePassword: Boolean(user.mustChangePassword),
      });
      if (rememberDevice) {
        localStorage.setItem(STORAGE_KEY_AUTH, authPayload);
        sessionStorage.removeItem(STORAGE_KEY_AUTH);
      } else {
        sessionStorage.setItem(STORAGE_KEY_AUTH, authPayload);
        localStorage.removeItem(STORAGE_KEY_AUTH);
      }
    }

    setUserId(user.id);
    setUserName(user.name);
    setUserEmail(user.email);
    setUserRole(user.role);
    setMustChangePassword(Boolean(user.mustChangePassword));
    setIsAuthenticated(true);
  };

  const handleLogout = () => {
    const activeJwt = DATA_MODE === 'api' ? getAuthToken() : null;
    if (activeJwt) {
      const apiBase =
        process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
      void fetch(`${apiBase}/auth/sessions`, {
        headers: { Authorization: `Bearer ${activeJwt}` },
      })
        .then((r) => (r.ok ? r.json() : []))
        .then((sessions: Array<{ id: string; isCurrent?: boolean }>) => {
          const curr = Array.isArray(sessions)
            ? sessions.find((s) => s.isCurrent)
            : null;
          if (curr?.id) {
            return fetch(`${apiBase}/auth/sessions/${curr.id}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${activeJwt}` },
            });
          }
          return undefined;
        })
        .catch(() => undefined);
    }
    prevUserIdRef.current = '';
    setAuthToken(null);
    localStorage.removeItem(STORAGE_KEY_AUTH);
    sessionStorage.removeItem(STORAGE_KEY_AUTH);
    if (userId) {
      sessionStorage.removeItem(`signal_settings_draft_${userId}`);
      sessionStorage.removeItem(`signal_threshold_draft_${userId}`);
    }
    setProjects([]);
    setActiveProjectId('');
    setSettings(DEFAULT_SETTINGS);
    setThresholdConfig(DEFAULT_THRESHOLD_CONFIG);
    setMonitoredAccounts([]);
    setActiveAiJobs({});
    notifiedAiJobsRef.current.clear();
    setSelectedFindingId(null);
    setSelectedKeywordDetailId(null);
    setHasAppliedInitialSlug(false);
    setActiveAdminView(null);
    setIsCreatingProject(false);
    setIsReaderMode(false);
    setIsTourOpen(false);
    setMustChangePassword(false);
    setUserId('');
    setUserName('');
    setUserEmail('');
    setUserRole('member');
    setWorkspaceScope('guest');
    queryClient.clear();
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
    setIsAuthenticated(false);
  };

  const handleDeleteProject = async (projectId: string) => {
    const remaining = projects.filter((p) => p.id !== projectId);
    setProjects(remaining);
    if (activeProjectId === projectId) {
      setActiveProjectId(remaining[0]?.id || '');
      setSelectedFindingId(null);
      setFindingsSearchQuery('');
    }
    if (DATA_MODE === 'api') {
      try {
        await apiFetch(`/projects/${projectId}`, { method: 'DELETE' });
        await refreshProjectsFromApi();
      } catch {
        showToast('Gagal menghapus project di server');
        return;
      }
    }
    showToast('Project dihapus dari workspace');
  };

  if (!isHydrated) {
    return <div className="min-h-dvh w-full bg-[#F4EFE2]" />;
  }

  if (!isAuthenticated) {
    return <LoginScreen onLogin={handleLogin} />;
  }

  if (mustChangePassword) {
    return (
      <ForceChangePasswordModal
        userEmail={userEmail}
        userName={userName}
        onPasswordChanged={(updatedUser) => {
          setMustChangePassword(false);
          setUserName(updatedUser.name);
          setUserRole(updatedUser.role);
          showToast('Password berhasil diperbarui. Selamat datang di Signal.');
        }}
        onLogout={handleLogout}
      />
    );
  }

  if (DATA_MODE === 'api' && bootstrapQuery.isLoading && !bootstrapQuery.data) {
    return (
      <div className="min-h-dvh w-full bg-[#F4EFE2] flex flex-col items-center justify-center gap-3 text-[#121224]">
        <DotMatrixPenguin mode="morphing" size={36} />
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#5B5A6E]">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1A1AFF]" />
          <span>Memuat ruang kerja Signal dari server...</span>
        </div>
      </div>
    );
  }

  if (DATA_MODE === 'api' && bootstrapQuery.isError && !bootstrapQuery.data) {
    return (
      <div className="min-h-dvh w-full bg-[#F4EFE2] flex items-center justify-center p-6 text-[#121224]">
        <div className="max-w-md w-full bg-[#FCFBF7] rounded-xl border border-[#DFD7C5] shadow-[0_16px_40px_rgba(18,18,36,0.14)] p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-rose-700">
            <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <h1 className="disp text-base font-bold text-[#121224]">
              Gagal memuat ruang kerja
            </h1>
          </div>
          <p className="text-xs text-[#5B5A6E] leading-relaxed">
            {extractApiErrorMessage(
              bootstrapQuery.error,
              'Koneksi ke server API Signal terputus. Pastikan layanan API aktif lalu muat ulang.'
            )}
          </p>
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void bootstrapQuery.refetch()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold shadow-sm cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Coba Lagi</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] text-[#121224] text-xs font-semibold border border-[#DFD7C5] cursor-pointer transition-colors"
            >
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const hasActiveProject = Boolean(activeProject && activeVersion);
  const hasRunningKeywords =
    syncingKeywordIds.size > 0 ||
    (activeVersion?.keywords || []).some(
      (k) => k.syncStatus === 'running' || k.syncStatus === 'queued'
    );
  const showFullReader =
    isReaderMode &&
    activeAdminView === null &&
    hasActiveProject &&
    activeTab === 'Resume';

  const renderVersionDropdown = (compact = false) => {
    if (!activeProject || !activeVersion) return null;
    return (
      <DropdownMenu
        trigger={(open, toggle) => (
          <button
            type="button"
            onClick={toggle}
            aria-label={`Pilih versi riset (${activeVersion.label})`}
            className={`inline-flex items-center gap-1.5 sm:gap-2 rounded-full bg-[#FCFBF7] hover:bg-[#DCDBFF]/50 border border-[#DFD7C5] hover:border-[#C7BDA8] text-xs font-semibold text-[#121224] transition-colors cursor-pointer ${
              compact ? 'px-2.5 py-1.5 min-h-[36px]' : 'px-3 py-1'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5 text-[#1A1AFF] shrink-0" />
            <span
              className={`truncate ${
                compact ? 'max-w-[90px]' : 'max-w-[180px]'
              }`}
            >
              {activeVersion.label}
            </span>
            <Badge
              variant="neutral"
              className="font-mono text-[10px] px-1.5 py-0 tabular-nums"
            >
              {findingsCount}
            </Badge>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[#52525B] transition-transform shrink-0 ${
                open ? 'rotate-180' : ''
              }`}
            />
          </button>
        )}
      >
        {(close) => (
          <div className="w-72 divide-y divide-[#DFD7C5]">
            <div className="p-1.5 max-h-64 overflow-y-auto space-y-0.5">
              <p className="px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[#5B5A6E]">
                Pilih Versi ({activeProject.versions.length})
              </p>
              {activeProject.versions.map((ver) => {
                const isCurr = ver.id === activeVersion.id;
                const kwCount = ver.keywords?.length ?? 0;
                const dataCount = ver.findings.length;
                return (
                  <button
                    key={ver.id}
                    type="button"
                    onClick={() => {
                      handleSelectVersion(ver.id);
                      close();
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isCurr
                        ? 'bg-[#EAE5D6] text-[#121224]'
                        : 'hover:bg-[#F4EFE2] text-[#5B5A6E]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-[#121224] truncate">
                          {ver.label}
                        </span>
                        <span className="text-[10.5px] font-mono text-[#5B5A6E]">
                          {ver.createdAt}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-[#5B5A6E]">
                        {kwCount} kw · {dataCount} data
                      </p>
                    </div>
                    {isCurr && (
                      <Check className="w-3.5 h-3.5 text-[#1D28F2] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
            <div className="p-1.5 bg-[#EFE9DA] space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  close();
                  setIsNewVersionOpen(true);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-semibold text-[#121224] hover:bg-[#F4EFE2] flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#5B5A6E]" />
                <span>Buat Versi Baru</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  close();
                  setIsVersionHistoryOpen(true);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-medium text-[#5B5A6E] hover:text-[#121224] hover:bg-[#F4EFE2] flex items-center gap-2 cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>Kelola &amp; Riwayat Versi</span>
              </button>
            </div>
          </div>
        )}
      </DropdownMenu>
    );
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-dvh w-full overflow-hidden bg-[#F4EFE2] text-[#121224] print-reset-shell">
        {!showFullReader && (
          <Sidebar
            projects={projects}
            activeProjectId={activeProject?.id || ''}
            activeAdminView={activeAdminView}
            isCreatingProject={isCreatingProject}
            sidebarSearch={sidebarSearch}
            userName={userName}
            userEmail={userEmail}
            userRole={userRole}
            isSyncing={hasRunningKeywords}
            isDesktopCollapsed={isSidebarCollapsed}
            isMobileOpen={isMobileSidebarOpen}
            onToggleCollapse={() => setIsSidebarCollapsed((v) => !v)}
            onCloseMobile={() => setIsMobileSidebarOpen(false)}
            onSidebarSearchChange={setSidebarSearch}
            onSelectProject={handleSelectProject}
            onSelectAdminView={(view) => {
              setIsCreatingProject(false);
              setActiveAdminView(view);
              setIsReaderMode(false);
            }}
            onOpenNewProjectModal={() => {
              setActiveAdminView(null);
              setIsReaderMode(false);
              setIsCreatingProject(true);
            }}
            onDeleteProject={handleDeleteProject}
            onLogout={handleLogout}
          />
        )}

        <main className="flex-1 flex flex-col min-w-0 bg-[#F4EFE2] overflow-hidden print-reset-main">
          {!showFullReader && (
            <header className="relative z-30 border-b border-[#DFD7C5] bg-[#EFE9DA] shrink-0 print:hidden">
              <div className="h-15 px-4 sm:px-6 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        typeof window !== 'undefined' &&
                        window.innerWidth < 768
                      ) {
                        setIsMobileSidebarOpen((v) => !v);
                      } else {
                        setIsSidebarCollapsed((v) => !v);
                      }
                    }}
                    title={isSidebarCollapsed ? 'Buka Sidebar' : 'Sembunyikan Sidebar'}
                    aria-label="Buka atau tutup bilah navigasi"
                    aria-expanded={!isSidebarCollapsed || isMobileSidebarOpen}
                    className="p-2 -ml-1.5 min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center rounded-xl text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] transition-colors cursor-pointer shrink-0"
                  >
                    <PanelLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <span className="hidden sm:inline text-[#5B5A6E] font-medium">
                    {activeAdminView === 'profile'
                      ? 'Akun'
                      : activeAdminView
                      ? 'Konfigurasi'
                      : 'Projects'}
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="hidden sm:inline w-4 h-4 text-[#5B5A6E] shrink-0"
                  />
                  <span className="font-bold text-[#121224] disp truncate flex items-center gap-2">
                    <LayoutGrid
                      aria-hidden="true"
                      className="w-4 h-4 text-[#5B5A6E] shrink-0"
                    />
                    <span className="truncate">
                      {activeAdminView === 'threshold'
                        ? 'Aturan & Bobot Penilaian'
                        : activeAdminView === 'settings'
                        ? 'Pengaturan Riset'
                        : activeAdminView === 'users'
                        ? 'Kelola User'
                        : activeAdminView === 'profile'
                        ? 'Profil & Keamanan Akun'
                        : isCreatingProject
                        ? 'Project Baru'
                        : activeProject?.name || 'Ruang Kerja Riset'}
                    </span>
                  </span>

                  {!isCreatingProject && activeAdminView === null && activeProject && activeVersion && (
                    <div className="hidden md:flex items-center gap-2 ml-2 pl-2.5 border-l border-[#DFD7C5]">
                      {renderVersionDropdown(false)}

                      {activeVersion.schedule?.enabled && (
                        <Badge
                          variant="warning"
                          className="hidden 2xl:inline-flex text-[10.5px]"
                          title={`Auto-Farming ${activeVersion.schedule.frequency} pukul ${activeVersion.schedule.time}`}
                        >
                          <CalendarClock className="w-3 h-3" />
                          <span>
                            {activeVersion.schedule.frequency} ·{' '}
                            {activeVersion.schedule.time}
                          </span>
                        </Badge>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isCreatingProject && activeAdminView === null && activeProject && activeVersion ? (
                    !(
                      activeTab === 'Keyword' &&
                      (activeVersion.keywords?.length ?? 0) === 0
                    ) && (
                      <>
                        {hasRunningKeywords ? (
                          <button
                            type="button"
                            onClick={handleStopAllKeywords}
                            title="Hentikan seluruh penarikan data yang sedang berjalan"
                            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FDF2F2] text-[#991B1B] border border-[#E5B8B8] hover:bg-[#FCE6E6] text-xs font-semibold transition-colors cursor-pointer shrink-0"
                          >
                            <Square className="w-3 h-3 fill-current" />
                            <span>Hentikan Semua</span>
                          </button>
                        ) : (
                          <div className="hidden sm:inline-flex relative group/sync-all shrink-0">
                            <button
                              type="button"
                              onClick={handleReScrape}
                              title="Mode default: menambahkan temuan baru untuk semua keyword tanpa menimpa hasil sebelumnya."
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] hover:border-[#C7BDA8] text-[#121224] text-xs font-semibold transition-colors cursor-pointer shrink-0"
                            >
                              <RefreshCw
                                aria-hidden="true"
                                className="w-3.5 h-3.5 text-[#5B5A6E]"
                              />
                              <span>Tarik Semua Data</span>
                              <span className="hidden lg:inline text-[10px] font-medium text-[#5B5A6E] bg-[#F1ECE0] px-1.5 py-0.5 rounded">
                                Tambah Baru
                              </span>
                            </button>
                            <span
                              role="tooltip"
                              className="pointer-events-none opacity-0 group-hover/sync-all:opacity-100 group-focus-within/sync-all:opacity-100 transition-opacity duration-150 absolute top-full right-0 mt-1.5 z-30 w-64 rounded-lg bg-[#FCFBF7] text-[#121224] border border-[#DFD7C5] shadow-[0_8px_20px_rgba(18,18,36,0.12)] px-2.5 py-1.5 text-[11px] leading-snug font-medium"
                            >
                              Mode default menambahkan data baru tanpa menimpa
                              atau menghapus temuan sebelumnya.
                            </span>
                          </div>
                        )}
                        <button
                          type="button"
                          data-tour="keyword-primary-action"
                          onClick={() => setIsIntakeOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Tambah Keyword</span>
                        </button>
                      </>
                    )
                  ) : !isCreatingProject && activeAdminView === null ? (
                    <button
                      type="button"
                      data-tour="header-new-project-btn"
                      onClick={() => {
                        setActiveAdminView(null);
                        setIsReaderMode(false);
                        setIsCreatingProject(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Project Baru</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => openTour()}
                    title="Buka panduan penggunaan Signal"
                    aria-label="Panduan"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] text-xs font-semibold text-[#121224] transition-colors cursor-pointer shrink-0"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-[#1D28F2]" aria-hidden="true" />
                    <span className="hidden sm:inline">Panduan</span>
                  </button>
                  <NotificationCenterBell />
                </div>
              </div>

              {!isCreatingProject && activeAdminView === null && activeProject && activeVersion && (
                <div className="flex items-center border-t border-[#DFD7C5]">
                  <div className="md:hidden shrink-0 pl-3 pr-2 py-1.5 border-r border-[#DFD7C5]/70">
                    {renderVersionDropdown(true)}
                  </div>
                  <div className="flex-1 min-w-0 px-3 sm:px-6 py-2 flex items-center gap-2 overflow-x-auto">
                    {TABS.map((tab) => {
                    const isActive = activeTab === tab;
                    const badgeCount =
                      tab === 'Keyword'
                        ? (activeVersion.keywords?.length ?? 0)
                        : tab === 'Hasil Temuan'
                        ? findingsCount
                        : tab === 'Empathy Map'
                        ? empathyMapCount
                        : tab === 'AI Synthesis'
                        ? aiReadyCount
                        : tab === 'Human Talk'
                        ? getEffectiveExtractedPoints(activeVersion).length || null
                        : tab === 'MoSCoW'
                        ? getEffectiveMoscowItems(activeVersion).length || null
                        : null;

                    return (
                      <button
                        key={tab}
                        data-tour={TAB_TOUR_ID[tab]}
                        onClick={() => setActiveTab(tab)}
                        className={`relative px-3.5 py-1.5 rounded-full text-[13px] transition-colors cursor-pointer inline-flex items-center gap-1.5 border whitespace-nowrap ${
                          isActive
                            ? 'text-white font-semibold border-[#1D28F2]'
                            : 'text-[#4A4754] font-medium border-transparent hover:text-[#121224] hover:bg-[#E7E0D0]/60'
                        }`}
                      >
                        {isActive && (
                          <motion.div
                            layoutId="active-main-tab"
                            transition={{
                              type: 'spring',
                              stiffness: 380,
                              damping: 32,
                            }}
                            className="absolute inset-0 rounded-full bg-[#1D28F2] shadow-xs"
                          />
                        )}
                        <span className="relative z-10 inline-flex items-center gap-1">
                          <span>{getTabDisplayLabel(tab)}</span>
                          {tab === 'Empathy Map' && (
                            <InfoTooltip
                              text="Kelompokkan suara pengguna: ucapan, pikiran, perasaan, dan tindakan"
                              position="bottom"
                            />
                          )}
                          {tab === 'Human Talk' && (
                            <InfoTooltip
                              text="Tinjau keakuratan poin hasil AI dan diskusikan bersama tim"
                              position="bottom"
                            />
                          )}
                          {tab === 'MoSCoW' && (
                            <InfoTooltip
                              text="Urutkan prioritas: Must-Have (wajib segera), Should-Have (penting berikutnya), Could-Have (opsional), hingga Won't-Have (ditunda)"
                              position="bottom"
                            />
                          )}
                        </span>
                        {badgeCount !== null && (
                          <span
                            className={`relative z-10 font-mono text-[11px] px-1.5 py-0.5 rounded-full tabular-nums leading-none ${
                              isActive
                                ? 'bg-white/20 text-white font-semibold'
                                : 'bg-[#EAE5D6] text-[#121224] font-medium'
                            }`}
                          >
                            {badgeCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  </div>
                </div>
              )}
            </header>
          )}

          {activeAdminView === null && !isCreatingProject && activeVersion && (
            <PenguinAnalystBar
              userId={userId}
              activeTab={activeTab}
              version={activeVersion}
              settings={settings}
              thresholdConfig={thresholdConfig}
              monitoredAccounts={monitoredAccounts}
              isReaderMode={isReaderMode}
              syncingCount={
                (activeVersion.keywords || []).filter((kw) => {
                  const st = kw.syncStatus as string | undefined;
                  return (
                    syncingKeywordIds.has(kw.id) ||
                    st === 'running' ||
                    st === 'queued'
                  );
                }).length
              }
              onAction={(actionType: PenguinActionType) => {
                if (actionType === 'open_intake') setIsIntakeOpen(true);
                else if (actionType === 'go_findings_raw') {
                  setSelectedKeywordId('All');
                  setFindingsStatusFilter('Raw / Perlu Triage');
                  setActiveTab('Hasil Temuan');
                } else if (
                  actionType === 'go_findings_keyword' ||
                  actionType === 'go_findings_all'
                ) {
                  if (actionType === 'go_findings_all') {
                    setSelectedKeywordId('All');
                  }
                  setFindingsStatusFilter('All');
                  setActiveTab('Hasil Temuan');
                } else if (actionType === 'go_empathy') {
                  setActiveTab('Empathy Map');
                } else if (actionType === 'auto_populate_empathy') {
                  setActiveTab('Empathy Map');
                  void handleAutoPopulateEmpathyMap().catch(() => undefined);
                } else if (actionType === 'go_ai_synthesis') {
                  setActiveTab('AI Synthesis');
                } else if (actionType === 'go_human_talk') {
                  setActiveTab('Human Talk');
                } else if (actionType === 'go_moscow') {
                  setActiveTab('MoSCoW');
                } else if (actionType === 'go_resume') {
                  setActiveTab('Resume');
                } else if (actionType === 'toggle_reader_mode') {
                  setIsReaderMode((v) => !v);
                }
              }}
            />
          )}

          {/* Tab / Admin View Body */}
          <div className="flex-1 min-h-0 overflow-hidden bg-[#F4EFE2]">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeAdminView || activeTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="h-full"
              >
                {activeAdminView === 'threshold' ? (
                  <ThresholdPage
                    userId={userId}
                    config={thresholdConfig}
                    monitoredAccounts={monitoredAccounts}
                    isSaving={saveThresholdMutation.isPending}
                    onUpdateConfig={(next) => {
                      const prevConfig = thresholdConfig;
                      const enforced = { ...next, enabled: true };
                      setThresholdConfig(enforced);
                      saveThresholdMutation.mutate(enforced, {
                        onSuccess: (savedThreshold) => {
                          const synced = savedThreshold || enforced;
                          setThresholdConfig(synced);
                          queryClient.setQueryData<
                            WorkspaceBootstrapData | undefined
                          >(['workspace', DATA_MODE, userId || 'anon'], (prev) =>
                            prev ? { ...prev, thresholdConfig: synced } : prev
                          );
                          if (DATA_MODE === 'api') {
                            void refreshProjectsFromApi();
                          }
                        },
                        onError: (err) => {
                          setThresholdConfig(prevConfig);
                          notify({
                            type: 'error',
                            title: 'Gagal Menyimpan Threshold',
                            source: 'Threshold',
                            message: extractApiErrorMessage(
                              err,
                              'Gagal menyimpan konfigurasi threshold.'
                            ),
                          });
                        },
                      });
                    }}
                  />
                ) : activeAdminView === 'settings' ? (
                  <SettingsPage
                    userId={userId}
                    settings={settings}
                    projects={projects}
                    initialSection={settingsSection}
                    onSectionChange={setSettingsSection}
                    isSaving={saveSettingsMutation.isPending}
                    onSaveSettings={handleSaveSettings}
                    onSyncSavedSettings={(nextSettings) => {
                      setSettings(nextSettings);
                      queryClient.setQueryData<
                        WorkspaceBootstrapData | undefined
                      >(['workspace', DATA_MODE, userId || 'anon'], (curr) =>
                        curr ? { ...curr, settings: nextSettings } : curr
                      );
                    }}
                    onImportBackup={handleImportBackup}
                  />
                ) : activeAdminView === 'users' && userRole === 'super_admin' ? (
                  <UsersManagementPage
                    currentUserId={userId}
                    onEditProfile={() => setActiveAdminView('profile')}
                  />
                ) : activeAdminView === 'profile' ? (
                  <ProfilePage
                    user={{
                      id: userId,
                      name: userName,
                      email: userEmail,
                      role: userRole,
                      mustChangePassword,
                      createdAt: currentUserQuery.data?.createdAt,
                    }}
                    onProfileUpdated={(updated) => {
                      setUserName(updated.name);
                      setUserRole(updated.role);
                      setMustChangePassword(Boolean(updated.mustChangePassword));
                      if (typeof window !== 'undefined') {
                        for (const store of [
                          window.localStorage,
                          window.sessionStorage,
                        ]) {
                          const raw = store.getItem(STORAGE_KEY_AUTH);
                          if (!raw) continue;
                          try {
                            const parsed = JSON.parse(raw);
                            store.setItem(
                              STORAGE_KEY_AUTH,
                              JSON.stringify({
                                ...parsed,
                                userName: updated.name,
                                userRole: updated.role,
                                mustChangePassword: Boolean(
                                  updated.mustChangePassword
                                ),
                              })
                            );
                          } catch {
                            // Ignore malformed storage
                          }
                        }
                      }
                    }}
                  />
                ) : isCreatingProject ? (
                  <NewProjectPage
                    userId={userId}
                    settings={settings}
                    onBack={() => setIsCreatingProject(false)}
                    onCreateProject={handleCreateProject}
                    onRefreshConfig={async (
                      platformKey,
                      cookieMarker,
                      updatedSettings
                    ) => {
                      if (updatedSettings) {
                        setSettings(updatedSettings);
                      } else {
                        setSettings((prev) => ({
                          ...prev,
                          sessionCookies: {
                            ...(prev.sessionCookies || {}),
                            [platformKey]: cookieMarker,
                          },
                        }));
                      }
                      if (DATA_MODE === 'api') {
                        const freshSettings = await apiFetch<WorkspaceSettings>(
                          '/settings'
                        ).catch(() => null);
                        if (freshSettings) setSettings(freshSettings);
                        void queryClient.invalidateQueries({
                          queryKey: ['workspace'],
                        });
                      }
                    }}
                  />
                ) : !activeProject || !activeVersion ? (
                  <div className="h-full overflow-y-auto p-6 flex items-center justify-center">
                    <div className="max-w-lg w-full bg-[#FCFBF7] rounded-xl border border-[#DFD7C5] shadow-[0_12px_32px_rgba(18,18,36,0.08)] p-7 space-y-5">
                      <div className="w-11 h-11 rounded-2xl bg-[#DCDBFF] border border-[#C6C4F7] flex items-center justify-center text-[#1D28F2]">
                        <FolderKanban className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <div className="space-y-2">
                        <h1 className="disp text-xl font-bold text-[#121224]">
                          Belum ada project riset di workspace ini
                        </h1>
                        <p className="text-xs text-[#5B5A6E] leading-relaxed">
                          Mulai inisiatif baru untuk menarik keluhan pengguna dari Play Store, X, Instagram, TikTok, Threads, Facebook, jurnal OpenAlex, atau CSV, lalu olah hingga keputusan prioritas MoSCoW.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          data-tour="empty-new-project-btn"
                          onClick={() => {
                            setActiveAdminView(null);
                            setIsReaderMode(false);
                            setIsCreatingProject(true);
                          }}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                          <span>Buat Project Pertama</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsSection('scraping-worker');
                            setActiveAdminView('settings');
                          }}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] text-[#121224] text-xs font-semibold border border-[#DFD7C5] transition-colors cursor-pointer"
                        >
                          <span>Atur Sumber Data</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {activeTab === 'Keyword' && activeProject && (
                      <ProjectBrandBar
                        brandKeywords={activeProject.brandKeywords || ''}
                        onSave={handleSaveProjectBrand}
                      />
                    )}
                    {activeTab === 'Keyword' && (
                      <KeywordTab
                        version={activeVersion}
                        thresholdConfig={thresholdConfig}
                        monitoredAccounts={monitoredAccounts}
                        settings={settings}
                        syncingKeywordIds={syncingKeywordIds}
                        keywordDeltas={keywordDeltas}
                        onOpenIntakeModal={() => setIsIntakeOpen(true)}
                        onReScrapeKeyword={handleReScrapeKeyword}
                        onStopKeyword={handleStopKeyword}
                        onDeleteKeyword={handleDeleteKeyword}
                        onSelectKeywordDetail={(kwId) => {
                          setSelectedKeywordDetailId(kwId);
                        }}
                        onSelectStatusFilter={(status) => {
                          setSelectedKeywordId('All');
                          setFindingsStatusFilter(status);
                          setActiveTab('Hasil Temuan');
                        }}
                      />
                    )}

                    {activeTab === 'Hasil Temuan' && (
                      <FindingsTab
                        versionId={activeVersion.id}
                        versionLabel={activeVersion.label}
                        projectName={activeProject.name}
                        projectDescription={activeProject.description}
                        findings={activeVersion.findings}
                        keywords={activeVersion.keywords || []}
                        selectedKeywordId={selectedKeywordId}
                        statusFilter={findingsStatusFilter}
                        mentionOnly={findingsMentionOnly}
                        onMentionOnlyChange={setFindingsMentionOnly}
                        nextCodeStart={nextCodeStart}
                        newFindingIds={newFindingIds}
                        empathyMapCount={empathyMapCount}
                        searchQuery={findingsSearchQuery}
                        thresholdConfig={thresholdConfig}
                        monitoredAccounts={monitoredAccounts}
                        autoHighlightKeywords={settings.autoHighlightKeywords}
                        separateJournalFromEmpathy={
                          settings.separateJournalFromEmpathy
                        }
                        onSelectKeywordId={setSelectedKeywordId}
                        onStatusFilterChange={setFindingsStatusFilter}
                        onSearchQueryChange={setFindingsSearchQuery}
                        onUpdateFinding={handleUpdateFinding}
                        onBulkUpdateFindingsStatus={
                          handleBulkUpdateFindingsStatus
                        }
                        onBulkUpdateFindingsAnalysis={
                          handleBulkUpdateFindingsAnalysis
                        }
                        isReclustering={isReclustering}
                        activeAiJob={findingsTriageAiJob}
                        recentlyAiUpdatedIds={
                          recentlyAiUpdatedMap[
                            `${activeVersion.id}:findings_auto_triage`
                          ] || []
                        }
                        cancellingAiJobId={cancellingAiJobId}
                        onCancelAiJob={handleCancelAiJob}
                        onDismissAiJob={handleDismissAiJob}
                        onOpenSettings={() => setActiveAdminView('settings')}
                        hasExternalAi={Boolean(
                          settings.hasApiKey ||
                            settings.aiConfig?.hasApiKey ||
                            settings.apiKey?.trim() ||
                            (settings.cloudAiVendor === 'custom' &&
                              settings.llmBaseUrl?.trim())
                        )}
                        onAutoTriageFindings={handleAutoTriageFindings}
                        onImportSynthesisJson={
                          DATA_MODE === 'api'
                            ? handleImportSynthesisJson
                            : undefined
                        }
                        onAddManualFinding={(newFnd) => {
                          const versionId = activeVersion.id;
                          updateActiveVersion((ver) => ({
                            ...ver,
                            findings: [newFnd, ...ver.findings],
                          }));
                          if (DATA_MODE === 'api') {
                            void apiFetch(`/versions/${versionId}/findings`, {
                              method: 'POST',
                              body: JSON.stringify({
                                keywordId:
                                  newFnd.keywordId &&
                                  newFnd.keywordId !== 'kw-manual'
                                    ? newFnd.keywordId
                                    : undefined,
                                keywordLabel: newFnd.keywordLabel || undefined,
                                quote: newFnd.quote,
                                author: newFnd.author,
                                source: newFnd.source,
                                referenceUrl: newFnd.referenceUrl,
                                status: newFnd.status,
                                labels: newFnd.labels,
                                empathyQuadrant: newFnd.quadrant,
                              }),
                            })
                              .then(() => {
                                showToast(`${newFnd.id} ditambahkan secara manual`);
                                return refreshProjectsFromApi();
                              })
                              .catch((err) => {
                                void refreshProjectsFromApi();
                                notify({
                                  type: 'error',
                                  title: 'Gagal Menambah Temuan',
                                  source: 'Hasil Temuan',
                                  message: extractApiErrorMessage(
                                    err,
                                    'Gagal menyimpan temuan manual ke server.'
                                  ),
                                });
                              });
                          } else {
                            showToast(`${newFnd.id} ditambahkan secara manual`);
                          }
                        }}
                        onSelectFinding={(f) => setSelectedFindingId(f.id)}
                        onOpenIntakeModal={() => setIsIntakeOpen(true)}
                        onGoToEmpathyMap={() => setActiveTab('Empathy Map')}
                      />
                    )}

                    {activeTab === 'Empathy Map' && (
                      <EmpathyMapTab
                        findings={activeVersion.findings}
                        keywords={activeVersion.keywords || []}
                        stickyNotes={activeVersion.stickyNotes || []}
                        separateJournalFromEmpathy={
                          settings.separateJournalFromEmpathy
                        }
                        settings={settings}
                        aiMode={aiExecutionMode}
                        activeAiJob={empathyAiJob}
                        cancellingAiJobId={cancellingAiJobId}
                        onCancelAiJob={handleCancelAiJob}
                        onDismissAiJob={handleDismissAiJob}
                        onOpenSettings={() => setActiveAdminView('settings')}
                        onAiModeChange={setAiExecutionMode}
                        onAutoPopulate={handleAutoPopulateEmpathyMap}
                        onClearAiDrafts={handleClearEmpathyAiDrafts}
                        onUpdateFinding={handleUpdateFinding}
                        onUpdateStickyNotes={(notes: StickyNote[]) => {
                          updateActiveVersion((ver) => ({
                            ...ver,
                            stickyNotes: notes,
                          }));
                          if (DATA_MODE === 'api') {
                            void apiFetch(`/versions/${activeVersion.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ stickyNotes: notes }),
                            }).catch((err) => {
                              void refreshProjectsFromApi();
                              notify({
                                type: 'error',
                                title: 'Gagal Menyimpan Sticky Note',
                                source: 'Empathy Map',
                                message: extractApiErrorMessage(
                                  err,
                                  'Gagal menyimpan perubahan catatan tempel.'
                                ),
                              });
                            });
                          }
                        }}
                        onSelectFinding={(f) => setSelectedFindingId(f.id)}
                        onGoToFindings={() => {
                          setSelectedKeywordId('All');
                          setFindingsStatusFilter('All');
                          setActiveTab('Hasil Temuan');
                        }}
                        onGoToAISynthesis={() => setActiveTab('AI Synthesis')}
                      />
                    )}

                    {activeTab === 'AI Synthesis' && (
                      <AISynthesisTab
                        projectName={`${activeProject.name} (${activeVersion.label})`}
                        findings={activeVersion.findings}
                        clusters={activeVersion.clusters}
                        brief={activeVersion.brief}
                        extractedPoints={getEffectiveExtractedPoints(activeVersion)}
                        settings={settings}
                        onUpdateClusters={handleUpdateClusters}
                        onUpdateBriefAndPoints={(
                          brief: ProblemBrief | null,
                          points: ExtractedCandidatePoint[]
                        ) =>
                          updateActiveVersion((ver) => ({
                            ...ver,
                            brief,
                            extractedPoints: points,
                          }))
                        }
                        onExecuteLocalClustering={
                          DATA_MODE === 'api'
                            ? handleExecuteLocalClustering
                            : undefined
                        }
                        aiMode={aiExecutionMode}
                        activeAiJob={synthesisAiJob}
                        cancellingAiJobId={cancellingAiJobId}
                        onCancelAiJob={handleCancelAiJob}
                        onDismissAiJob={handleDismissAiJob}
                        onAiModeChange={setAiExecutionMode}
                        onExecuteSynthesis={
                          DATA_MODE === 'api'
                            ? handleExecuteSynthesis
                            : undefined
                        }
                        onImportSynthesisJson={
                          DATA_MODE === 'api'
                            ? handleImportSynthesisJson
                            : undefined
                        }
                        onCreateManualClusterApi={
                          DATA_MODE === 'api'
                            ? async (payload) => {
                                try {
                                  await apiFetch(
                                    `/versions/${activeVersion.id}/clusters`,
                                    {
                                      method: 'POST',
                                      body: JSON.stringify(payload),
                                    }
                                  );
                                  await refreshProjectsFromApi();
                                  showToast('Cluster manual berhasil disimpan');
                                } catch (err) {
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Membuat Cluster',
                                    source: 'AI Synthesis',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal menyimpan cluster manual.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onToggleClusterSelectedApi={
                          DATA_MODE === 'api'
                            ? async (id, selected) => {
                                try {
                                  await apiFetch(`/clusters/${id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ selected }),
                                  });
                                } catch (err) {
                                  void refreshProjectsFromApi();
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Mengubah Pilihan Cluster',
                                    source: 'AI Synthesis',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal memperbarui status cluster.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onUpdateClusterFindingIdsApi={
                          DATA_MODE === 'api'
                            ? async (id, findingIds) => {
                                try {
                                  await apiFetch(`/clusters/${id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ findingIds }),
                                  });
                                  await refreshProjectsFromApi();
                                } catch (err) {
                                  void refreshProjectsFromApi();
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Memperbarui Kutipan Cluster',
                                    source: 'AI Synthesis',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal memperbarui daftar kutipan cluster.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onDeleteClusterApi={
                          DATA_MODE === 'api'
                            ? async (id) => {
                                try {
                                  await apiFetch(`/clusters/${id}`, {
                                    method: 'DELETE',
                                  });
                                  await refreshProjectsFromApi();
                                } catch (err) {
                                  void refreshProjectsFromApi();
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Menghapus Cluster',
                                    source: 'AI Synthesis',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal menghapus cluster.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onTriageCluster={handleTriageCluster}
                        onSendClusterToHumanTalk={async (cluster) => {
                          if (DATA_MODE === 'api') {
                            try {
                              await apiFetch(
                                `/versions/${activeVersion.id}/points`,
                                {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    title: cluster.theme,
                                    description:
                                      cluster.description ||
                                      `${cluster.frequency} kutipan terkait.`,
                                    suggestedMoscow: 'Should-Have',
                                    evidenceIds: cluster.findingIds,
                                  }),
                                }
                              );
                              await refreshProjectsFromApi();
                              showToast(
                                `"${cluster.theme}" dikirim ke Human Talk & MoSCoW`
                              );
                            } catch (err) {
                              notify({
                                type: 'error',
                                title: 'Gagal Mengirim Klaster',
                                source: 'AI Synthesis',
                                message: extractApiErrorMessage(
                                  err,
                                  'Gagal mengirim klaster ke Human Talk.'
                                ),
                              });
                              throw err;
                            }
                            return;
                          }
                          const ptId = `EXT-CLU-${Date.now().toString().slice(-4)}`;
                          const newPoint: ExtractedCandidatePoint = {
                            id: ptId,
                            title: cluster.theme,
                            description:
                              cluster.description ||
                              `${cluster.frequency} kutipan terkait.`,
                            suggestedMoscow: 'Should-Have',
                            evidenceIds: cluster.findingIds,
                            validationStatus: 'manual',
                          };
                          const newMoscow: MoscowItem = {
                            id: `msc-${ptId}`,
                            sourcePointId: ptId,
                            title: cluster.theme,
                            sourceType: 'Diskusi Tim',
                            category: 'Should-Have',
                            notes: newPoint.description,
                            evidenceIds: cluster.findingIds,
                            evidenceCount: cluster.findingIds.length,
                            validationStatus: 'manual',
                          };
                          updateActiveVersion((ver) => ({
                            ...ver,
                            extractedPoints: [
                              newPoint,
                              ...(ver.extractedPoints || []),
                            ],
                            moscowItems: [
                              newMoscow,
                              ...(ver.moscowItems || []),
                            ],
                          }));
                          showToast(
                            `"${cluster.theme}" dikirim ke Human Talk dan MoSCoW`
                          );
                        }}
                        onOpenSettings={() => setActiveAdminView('settings')}
                        onGoToFindings={() => {
                          setSelectedKeywordId('All');
                          setFindingsStatusFilter('All');
                          setActiveTab('Hasil Temuan');
                        }}
                        onGoToEmpathyMap={() => setActiveTab('Empathy Map')}
                        onGoToHumanTalk={() => setActiveTab('Human Talk')}
                      />
                    )}

                    {activeTab === 'Human Talk' && (
                      <HumanTalkTab
                        extractedPoints={getEffectiveExtractedPoints(activeVersion)}
                        humanComments={activeVersion.humanComments || []}
                        findings={activeVersion.findings}
                        settings={settings}
                        aiMode={aiExecutionMode}
                        onAiModeChange={setAiExecutionMode}
                        isGeneratingAi={isGeneratingAi}
                        onGenerateAi={
                          DATA_MODE === 'api'
                            ? (mode) => handleExecuteSynthesis([], mode).catch(() => undefined)
                            : undefined
                        }
                        onOpenSettings={() => setActiveAdminView('settings')}
                        onUpdateExtractedPoints={(
                          points: ExtractedCandidatePoint[]
                        ) =>
                          updateActiveVersion((ver) => {
                            if (DATA_MODE === 'api') {
                              return { ...ver, extractedPoints: points };
                            }
                            const existingMoscow = ver.moscowItems || [];
                            const byPointId = new Map(
                              existingMoscow
                                .filter((m) => Boolean(m.sourcePointId))
                                .map((m) => [m.sourcePointId!, m])
                            );
                            const standalone = existingMoscow.filter(
                              (m) => !m.sourcePointId
                            );
                            const syncedFromPoints: MoscowItem[] = points
                              .filter((p) => p.validationStatus !== 'rejected')
                              .map((p) => {
                                const prev = byPointId.get(p.id);
                                return {
                                  id: prev?.id || `msc-${p.id}`,
                                  sourcePointId: p.id,
                                  title: p.editedTitle || p.title,
                                  sourceType:
                                    p.validationStatus === 'manual'
                                      ? 'Diskusi Tim'
                                      : 'Sintesis AI',
                                  category: p.moscowRevisionApplied
                                    ? p.suggestedMoscow
                                    : prev?.category || p.suggestedMoscow,
                                  notes: p.editedDescription || p.description,
                                  decisionNote: p.decisionNote,
                                  impactLevel: prev?.impactLevel,
                                  effortLevel: prev?.effortLevel,
                                  evidenceIds: p.evidenceIds,
                                  evidenceCount: p.evidenceIds.length,
                                  validationStatus: p.validationStatus,
                                };
                              });
                            return {
                              ...ver,
                              extractedPoints: points,
                              moscowItems: [...syncedFromPoints, ...standalone],
                            };
                          })
                        }
                        onUpdateHumanComments={(comments: HumanTalkComment[]) =>
                          updateActiveVersion((ver) => ({
                            ...ver,
                            humanComments: comments,
                          }))
                        }
                        onCreatePointApi={
                          DATA_MODE === 'api'
                            ? async (payload) => {
                                try {
                                  const created = await apiFetch<{ id: string }>(
                                    `/versions/${activeVersion.id}/points`,
                                    {
                                      method: 'POST',
                                      body: JSON.stringify(payload),
                                    }
                                  );
                                  await refreshProjectsFromApi();
                                  showToast('Poin kandidat baru berhasil disimpan');
                                  return created.id;
                                } catch (err) {
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Menambah Poin',
                                    source: 'Human Talk',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal menyimpan poin kandidat baru.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onUpdatePointApi={
                          DATA_MODE === 'api'
                            ? async (pointId, payload) => {
                                try {
                                  await apiFetch(`/points/${pointId}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify(payload),
                                  });
                                  await refreshProjectsFromApi();
                                } catch (err) {
                                  void refreshProjectsFromApi();
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Memperbarui Poin',
                                    source: 'Human Talk',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal memperbarui status poin.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onSendMessageApi={
                          DATA_MODE === 'api'
                            ? async (pointId, payload) => {
                                try {
                                  await apiFetch(`/points/${pointId}/messages`, {
                                    method: 'POST',
                                    body: JSON.stringify(payload),
                                  });
                                  await refreshProjectsFromApi();
                                } catch (err) {
                                  notify({
                                    type: 'error',
                                    title:
                                      payload.messageType === 'ai_chat'
                                        ? 'Respon AI Gagal'
                                        : 'Gagal Menyimpan Catatan',
                                    source: 'Human Talk',
                                    message: extractApiErrorMessage(
                                      err,
                                      payload.messageType === 'ai_chat'
                                        ? 'Gagal menghubungi layanan AI.'
                                        : 'Gagal menyimpan catatan poin.'
                                    ),
                                    ...(payload.messageType === 'ai_chat'
                                      ? {
                                          actionLabel: 'Cek Pengaturan AI',
                                          actionTarget: 'settings_ai',
                                        }
                                      : {}),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onUpdateCommentApi={
                          DATA_MODE === 'api'
                            ? async (pointId, messageId, text) => {
                                try {
                                  await apiFetch(
                                    `/points/${pointId}/messages/${messageId}`,
                                    {
                                      method: 'PATCH',
                                      body: JSON.stringify({ text }),
                                    }
                                  );
                                  await refreshProjectsFromApi();
                                } catch (err) {
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Memperbarui Catatan',
                                    source: 'Human Talk',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal menyimpan perubahan catatan.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onDeleteCommentApi={
                          DATA_MODE === 'api'
                            ? async (pointId, messageId) => {
                                try {
                                  await apiFetch(
                                    `/points/${pointId}/messages/${messageId}`,
                                    { method: 'DELETE' }
                                  );
                                  await refreshProjectsFromApi();
                                } catch (err) {
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Menghapus Catatan',
                                    source: 'Human Talk',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal menghapus catatan poin.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onApplyRevisionApi={
                          DATA_MODE === 'api'
                            ? async (pointId, messageId) => {
                                try {
                                  await apiFetch(
                                    `/points/${pointId}/messages/${messageId}/apply`,
                                    { method: 'POST' }
                                  );
                                  await refreshProjectsFromApi();
                                  showToast(
                                    'Revisi AI diterapkan & diperbarui di MoSCoW'
                                  );
                                } catch (err) {
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Menerapkan Revisi AI',
                                    source: 'Human Talk',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal menerapkan revisi dari percakapan AI.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onToggleCommentResolveApi={
                          DATA_MODE === 'api'
                            ? async (pointId, messageId, resolved) => {
                                try {
                                  await apiFetch(
                                    `/points/${pointId}/messages/${messageId}`,
                                    {
                                      method: 'PATCH',
                                      body: JSON.stringify({ resolved }),
                                    }
                                  );
                                  await refreshProjectsFromApi();
                                } catch (err) {
                                  void refreshProjectsFromApi();
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Memperbarui Status Diskusi',
                                    source: 'Human Talk',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal mengubah status diskusi.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onAppendResearchNote={(noteLine: string) => {
                          const nextNotes = activeVersion.researchNotes?.trim()
                            ? `${activeVersion.researchNotes.trim()}\n• ${noteLine}`
                            : `• ${noteLine}`;
                          updateActiveVersion((ver) => ({
                            ...ver,
                            researchNotes: nextNotes,
                          }));
                          if (DATA_MODE === 'api') {
                            void apiFetch(`/versions/${activeVersion.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({
                                researchNotes: nextNotes,
                              }),
                            })
                              .then(() => {
                                showToast(
                                  'Simpulan ditambahkan ke Catatan Riset versi ini (tampil di MoSCoW & Resume).'
                                );
                              })
                              .catch((err) => {
                                void refreshProjectsFromApi();
                                notify({
                                  type: 'error',
                                  title: 'Gagal Menyimpan Catatan',
                                  source: 'Human Talk',
                                  message: extractApiErrorMessage(
                                    err,
                                    'Gagal menambahkan kesimpulan ke catatan riset.'
                                  ),
                                });
                              });
                          } else {
                            showToast(
                              'Simpulan ditambahkan ke Catatan Riset versi ini (tampil di MoSCoW & Resume).'
                            );
                          }
                        }}
                        onGoToMoscow={() => setActiveTab('MoSCoW')}
                      />
                    )}

                    {activeTab === 'MoSCoW' && (
                      <MoscowFinalTab
                        version={activeVersion}
                        settings={settings}
                        aiMode={aiExecutionMode}
                        onAiModeChange={setAiExecutionMode}
                        isGeneratingAi={isGeneratingAi}
                        onGenerateAi={
                          DATA_MODE === 'api'
                            ? (mode) => handleExecuteSynthesis([], mode).catch(() => undefined)
                            : undefined
                        }
                        onOpenSettings={() => setActiveAdminView('settings')}
                        onUpdateMoscowItems={(items: MoscowItem[]) =>
                          updateActiveVersion((ver) => ({
                            ...ver,
                            moscowItems: items,
                          }))
                        }
                        onAddItemApi={
                          DATA_MODE === 'api'
                            ? async (payload) => {
                                try {
                                  await apiFetch(
                                    `/versions/${activeVersion.id}/moscow`,
                                    {
                                      method: 'POST',
                                      body: JSON.stringify(payload),
                                    }
                                  );
                                  await refreshProjectsFromApi();
                                } catch (err) {
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Menambah Poin Prioritas',
                                    source: 'MoSCoW',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal menambahkan poin prioritas.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onUpdateItemApi={
                          DATA_MODE === 'api'
                            ? async (id, payload) => {
                                try {
                                  await apiFetch(`/moscow/${id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify(payload),
                                  });
                                  await refreshProjectsFromApi();
                                } catch (err) {
                                  void refreshProjectsFromApi();
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Memperbarui Poin',
                                    source: 'MoSCoW',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal memperbarui poin prioritas.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onDeleteItemApi={
                          DATA_MODE === 'api'
                            ? async (id) => {
                                try {
                                  await apiFetch(`/moscow/${id}`, {
                                    method: 'DELETE',
                                  });
                                  await refreshProjectsFromApi();
                                } catch (err) {
                                  void refreshProjectsFromApi();
                                  notify({
                                    type: 'error',
                                    title: 'Gagal Menghapus Poin',
                                    source: 'MoSCoW',
                                    message: extractApiErrorMessage(
                                      err,
                                      'Gagal menghapus poin prioritas.'
                                    ),
                                  });
                                  throw err;
                                }
                              }
                            : undefined
                        }
                        onUpdateResearchNotes={(notes: string) => {
                          updateActiveVersion((ver) => ({
                            ...ver,
                            researchNotes: notes,
                          }));
                          if (DATA_MODE === 'api') {
                            void apiFetch(`/versions/${activeVersion.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ researchNotes: notes }),
                            }).catch((err) => {
                              void refreshProjectsFromApi();
                              notify({
                                type: 'error',
                                title: 'Gagal Menyimpan Catatan Riset',
                                source: 'MoSCoW',
                                message: extractApiErrorMessage(
                                  err,
                                  'Gagal menyimpan catatan riset.'
                                ),
                              });
                            });
                          }
                        }}
                        onGoToResume={() => setActiveTab('Resume')}
                      />
                    )}

                    {activeTab === 'Resume' && (
                      <ResumeTab
                        projectName={activeProject.name}
                        projectDescription={activeProject.description}
                        version={activeVersion}
                        settings={settings}
                        aiMode={aiExecutionMode}
                        onAiModeChange={setAiExecutionMode}
                        isGeneratingAi={isGeneratingAi}
                        onGenerateAi={
                          DATA_MODE === 'api'
                            ? (mode) => handleExecuteSynthesis([], mode).catch(() => undefined)
                            : undefined
                        }
                        onOpenSettings={() => setActiveAdminView('settings')}
                        isReaderMode={isReaderMode}
                        onToggleReaderMode={() => setIsReaderMode((v) => !v)}
                        onGoToMoscow={() => setActiveTab('MoSCoW')}
                      />
                    )}
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        <FindingDrawer
          finding={selectedFinding}
          allProjectLabels={allProjectLabels}
          onClose={() => setSelectedFindingId(null)}
          onUpdateFinding={handleUpdateFinding}
        />

        {activeProject && activeVersion && (
          <>
            <KeywordDetailDrawer
              keyword={
                (activeVersion.keywords || []).find(
                  (k) => k.id === selectedKeywordDetailId
                ) || null
              }
              findingsCount={
                activeVersion.findings.filter(
                  (f) => f.keywordId === selectedKeywordDetailId
                ).length
              }
              settings={settings}
              isSyncing={
                selectedKeywordDetailId
                  ? syncingKeywordIds.has(selectedKeywordDetailId)
                  : false
              }
              onClose={() => setSelectedKeywordDetailId(null)}
              onViewFindings={(kwId) => {
                setSelectedKeywordId(kwId);
                setFindingsStatusFilter('All');
                setActiveTab('Hasil Temuan');
              }}
              onSaveConfig={handleSaveKeywordConfig}
              onSaveAndRescrape={handleSaveAndRescrapeKeyword}
              onRetrySource={handleRetryKeywordSource}
              onStopKeyword={handleStopKeyword}
              onOpenSettings={() => {
                setSettingsSection('scraping-worker');
                setActiveAdminView('settings');
              }}
            />

            <IntakeModal
              isOpen={isIntakeOpen}
              projectName={`${activeProject.name} (${activeVersion.label})`}
              nextCodeStart={nextCodeStart}
              enabledSources={settings.enabledSources}
              settings={settings}
              maxItemsPerScrape={settings.maxItemsPerScrape}
              farmingPresets={activeProject.farmingPresets || []}
              onClose={() => setIsIntakeOpen(false)}
              onOpenSettings={() => {
                setSettingsSection('scraping-worker');
                setActiveAdminView('settings');
              }}
              onAddFindings={handleAddFindings}
              onExecuteLiveIntake={
                DATA_MODE === 'api' ? handleExecuteLiveIntake : undefined
              }
              onSavePreset={handleSavePreset}
            />

            <NewVersionModal
              isOpen={isNewVersionOpen}
              onClose={() => setIsNewVersionOpen(false)}
              nextLabel={`v${activeProject.versions.length + 1}`}
              projectName={activeProject.name}
              activeVersionLabel={activeVersion.label}
              activeKeywordsCount={(activeVersion.keywords || []).length}
              onCreateVersion={handleCreateVersion}
            />

            <VersionHistoryDrawer
              isOpen={isVersionHistoryOpen}
              onClose={() => setIsVersionHistoryOpen(false)}
              projectName={activeProject.name}
              versions={activeProject.versions}
              activeVersionId={activeVersion.id}
              onSelectVersion={handleSelectVersion}
              onUpdateVersion={handleUpdateVersion}
              onDeleteVersion={handleDeleteVersion}
              onOpenNewVersionModal={() => setIsNewVersionOpen(true)}
            />
          </>
        )}

        <AppTourModal
          isOpen={isTourOpen}
          mode={tourMode}
          onClose={handleTourCloseRestore}
          onComplete={handleTourComplete}
          onStartNewProject={handleTourStartNewProject}
          onNavigateStep={handleTourNavigateStep}
        />
      </div>
    </MotionConfig>
  );
}
