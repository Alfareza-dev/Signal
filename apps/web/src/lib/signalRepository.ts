'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AuthResponseDto,
  deduplicateFindings,
  Finding,
  LoginRequestDto,
  MonitoredAccount,
  MoscowCategory,
  MoscowItem,
  Project,
  ResearchVersion,
  ThresholdConfig,
  WorkspaceSettings,
} from '@signal/shared';
import {
  INITIAL_MONITORED_ACCOUNTS,
  DEFAULT_SETTINGS,
  DEFAULT_THRESHOLD_CONFIG,
  getEffectiveMoscowItems,
  INITIAL_PROJECTS,
} from '@/data/mockData';
import { apiFetch, DATA_MODE, DataMode, setAuthToken } from './apiClient';

export const STORAGE_KEYS = {
  projects: 'signal_uxr_workspace_v4',
  activeId: 'signal_uxr_active_project_v1',
  auth: 'signal_uxr_auth_v2',
  settings: 'signal_uxr_settings_v1',
  threshold: 'signal_uxr_threshold_v1',
  accounts: 'signal_uxr_accounts_v1',
} as const;

export interface WorkspaceBootstrapData {
  projects: Project[];
  activeProjectId: string;
  settings: WorkspaceSettings;
  thresholdConfig: ThresholdConfig;
  monitoredAccounts: MonitoredAccount[];
}

export function loadLocalWorkspaceData(): WorkspaceBootstrapData {
  let projects = INITIAL_PROJECTS;
  let activeProjectId = INITIAL_PROJECTS[0].id;
  let settings = DEFAULT_SETTINGS;
  let thresholdConfig = DEFAULT_THRESHOLD_CONFIG;
  let monitoredAccounts = INITIAL_MONITORED_ACCOUNTS;

  if (typeof window !== 'undefined') {
    try {
      const savedProjects = localStorage.getItem(STORAGE_KEYS.projects);
      const savedActiveId = localStorage.getItem(STORAGE_KEYS.activeId);
      if (savedProjects) {
        const parsed = JSON.parse(savedProjects) as Project[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          projects = parsed.map((p) => ({
            ...p,
            versions: (p.versions || []).map((v) => ({
              ...v,
              findings: deduplicateFindings(v.findings || []),
            })),
          }));
          if (savedActiveId && projects.some((p) => p.id === savedActiveId)) {
            activeProjectId = savedActiveId;
          } else {
            activeProjectId = projects[0].id;
          }
        }
      }

      const savedSettings = localStorage.getItem(STORAGE_KEYS.settings);
      if (savedSettings) {
        settings = {
          ...DEFAULT_SETTINGS,
          ...(JSON.parse(savedSettings) as Partial<WorkspaceSettings>),
        };
      }

      const savedThreshold = localStorage.getItem(STORAGE_KEYS.threshold);
      if (savedThreshold) {
        thresholdConfig = JSON.parse(savedThreshold) as ThresholdConfig;
      }

      const savedAccounts = localStorage.getItem(STORAGE_KEYS.accounts);
      if (savedAccounts) {
        monitoredAccounts = JSON.parse(savedAccounts) as MonitoredAccount[];
      }
    } catch {
      // Fallback to defaults
    }
  }

  return {
    projects,
    activeProjectId,
    settings,
    thresholdConfig,
    monitoredAccounts,
  };
}

export function createLocalResearchVersion(
  project: Project,
  params: {
    label: string;
    notes: string;
    mode: 'empty' | 'continue_keywords';
  }
): Project {
  const activeVersion =
    project.versions.find((v) => v.id === project.activeVersionId) ||
    project.versions[project.versions.length - 1];
  const nextNum = project.versions.length + 1;

  const copiedKeywords =
    params.mode === 'continue_keywords' && activeVersion
      ? (activeVersion.keywords || []).map((k) => ({
          ...k,
          id: `${k.id}-v${nextNum}`,
          totalScraped: 0,
        }))
      : [];

  const newVersion: ResearchVersion = {
    id: `v${nextNum}-${Date.now().toString().slice(-4)}`,
    label: params.label.trim() || `v${nextNum}`,
    keywordQuery:
      params.mode === 'continue_keywords' && activeVersion
        ? activeVersion.keywordQuery
        : project.name,
    createdAt: new Date().toISOString().slice(0, 10),
    notes: params.notes,
    schedule:
      params.mode === 'continue_keywords' && activeVersion?.schedule
        ? { ...activeVersion.schedule }
        : undefined,
    keywords: copiedKeywords,
    findings: [],
    clusters: [],
    extractedPoints: [],
    moscowItems: [],
    brief: null,
    finalReport: null,
  };

  return {
    ...project,
    activeVersionId: newVersion.id,
    versions: [...project.versions, newVersion],
  };
}

export function updateLocalFindingTriage(
  version: ResearchVersion,
  findingId: string,
  updates: Partial<Finding>
): ResearchVersion {
  const target = version.findings.find((f) => f.id === findingId);
  if (!target) return version;

  const isSynthesisSignal = (status?: Finding['status']) =>
    status === 'Pain Point' ||
    status === 'Workaround' ||
    status === 'Positif / Delighter';

  const statusChangedToValid =
    updates.status !== undefined &&
    updates.status !== target.status &&
    (isSynthesisSignal(target.status) || isSynthesisSignal(updates.status));

  return {
    ...version,
    isAiStale: statusChangedToValid ? true : version.isAiStale,
    findings: version.findings.map((f) =>
      f.id === findingId ? { ...f, ...updates } : f
    ),
  };
}

export function applyLocalHumanTalkResolution(
  version: ResearchVersion,
  pointId: string,
  resolution: {
    editedTitle?: string;
    editedDescription?: string;
    suggestedMoscow?: MoscowCategory;
    decisionNote?: string;
  }
): { version: ResearchVersion; moscowItems: MoscowItem[] } {
  const updatedPoints = (version.extractedPoints || []).map((pt) => {
    if (pt.id !== pointId) return pt;
    return {
      ...pt,
      editedTitle: resolution.editedTitle ?? pt.editedTitle,
      editedDescription: resolution.editedDescription ?? pt.editedDescription,
      suggestedMoscow: resolution.suggestedMoscow ?? pt.suggestedMoscow,
      decisionNote: resolution.decisionNote ?? pt.decisionNote,
      moscowRevisionApplied:
        resolution.suggestedMoscow !== undefined
          ? true
          : pt.moscowRevisionApplied,
      validationStatus:
        resolution.editedTitle || resolution.editedDescription
          ? ('edited' as const)
          : ('accurate' as const),
    };
  });

  const tempVersion: ResearchVersion = {
    ...version,
    extractedPoints: updatedPoints,
  };
  const effectiveMoscow = getEffectiveMoscowItems(tempVersion);

  return {
    version: {
      ...tempVersion,
      moscowItems: effectiveMoscow,
    },
    moscowItems: effectiveMoscow,
  };
}

export async function fetchWorkspaceBootstrapData(
  mode: DataMode = DATA_MODE
): Promise<WorkspaceBootstrapData> {
  if (mode === 'api') {
    const [projects, settings, thresholdConfig, monitoredAccounts] =
      await Promise.all([
        apiFetch<Project[]>('/projects'),
        apiFetch<WorkspaceSettings>('/settings'),
        apiFetch<ThresholdConfig>('/thresholds'),
        apiFetch<MonitoredAccount[]>('/monitored-accounts'),
      ]);
    return {
      projects: projects.length > 0 ? projects : INITIAL_PROJECTS,
      activeProjectId: projects[0]?.id || INITIAL_PROJECTS[0].id,
      settings: { ...DEFAULT_SETTINGS, ...settings },
      thresholdConfig,
      monitoredAccounts,
    };
  }

  return loadLocalWorkspaceData();
}

export async function loginWorkspaceSession(
  payload: LoginRequestDto,
  mode: DataMode = DATA_MODE
): Promise<{ name: string; email: string }> {
  if (mode === 'api') {
    const res = await apiFetch<AuthResponseDto>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(res.accessToken);
    return { name: res.user.name, email: res.user.email };
  }

  return {
    name: 'UX Researcher',
    email: payload.email.trim() || 'researcher@signal.local',
  };
}

export function useWorkspaceBootstrapQuery(enabled: boolean = true) {
  return useQuery({
    queryKey: ['workspace', DATA_MODE],
    enabled,
    queryFn: () => fetchWorkspaceBootstrapData(DATA_MODE),
  });
}

export function useLoginMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: LoginRequestDto) =>
      loginWorkspaceSession(payload, DATA_MODE),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workspace'] });
    },
  });
}

export function useSaveSettingsMutation() {
  return useMutation({
    mutationFn: async (next: WorkspaceSettings) => {
      if (DATA_MODE === 'api') {
        return apiFetch<WorkspaceSettings>('/settings', {
          method: 'PATCH',
          body: JSON.stringify(next),
        });
      }
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(next));
      }
      return next;
    },
  });
}

export function useSaveThresholdMutation() {
  return useMutation({
    mutationFn: async (next: ThresholdConfig) => {
      if (DATA_MODE === 'api') {
        return apiFetch<ThresholdConfig>('/thresholds', {
          method: 'PATCH',
          body: JSON.stringify(next),
        });
      }
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.threshold, JSON.stringify(next));
      }
      return next;
    },
  });
}
