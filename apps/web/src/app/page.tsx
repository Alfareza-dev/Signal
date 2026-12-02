'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import {
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  History,
  LayoutGrid,
  Plus,
  PanelLeft,
  RefreshCw,
} from 'lucide-react';
import { Badge, Button, DropdownMenu } from '@/components/ui';
import { deduplicateFindings } from '@signal/shared';
import { DATA_MODE, setAuthToken } from '@/lib/apiClient';
import {
  useSaveSettingsMutation,
  useSaveThresholdMutation,
  useWorkspaceBootstrapQuery,
} from '@/lib/signalRepository';
import {
  DEFAULT_SETTINGS,
  DEFAULT_THRESHOLD_CONFIG,
  INITIAL_MONITORED_ACCOUNTS,
  INITIAL_PROJECTS,
  generateMockIntakeFindings,
} from '@/data/mockData';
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
  StickyNote,
  ThresholdConfig,
  WorkspaceSettings,
} from '@/types/problemhub';
import { AdminView, Sidebar } from '@/components/Sidebar';
import { KeywordTab } from '@/components/KeywordTab';
import { FindingsTab } from '@/components/FindingsTab';
import { EmpathyMapTab } from '@/components/EmpathyMapTab';
import { AISynthesisTab } from '@/components/AISynthesisTab';
import { HumanTalkTab } from '@/components/HumanTalkTab';
import { MoscowFinalTab } from '@/components/MoscowFinalTab';
import { ResumeTab } from '@/components/ResumeTab';
import { PenguinAnalystBar } from '@/components/PenguinAnalystBar';
import { PenguinActionType } from '@/utils/penguinInsights';
import { ThresholdPage } from '@/components/ThresholdPage';
import { MonitoredAccountsView } from '@/components/MonitoredAccountsView';
import { SettingsPage } from '@/components/SettingsPage';
import { FindingDrawer } from '@/components/FindingDrawer';
import { IntakeModal } from '@/components/IntakeModal';
import { NewProjectModal } from '@/components/NewProjectModal';
import { NewVersionModal } from '@/components/NewVersionModal';
import { VersionHistoryDrawer } from '@/components/VersionHistoryDrawer';
import { LoginScreen } from '@/components/LoginScreen';

const STORAGE_KEY_PROJECTS = 'signal_uxr_workspace_v4';
const STORAGE_KEY_ACTIVE_ID = 'signal_uxr_active_project_v1';
const STORAGE_KEY_AUTH = 'signal_uxr_auth_v2';
const STORAGE_KEY_SETTINGS = 'signal_uxr_settings_v1';
const STORAGE_KEY_THRESHOLD = 'signal_uxr_threshold_v1';
const STORAGE_KEY_ACCOUNTS = 'signal_uxr_accounts_v1';

const TABS: ActiveTab[] = [
  'Keyword',
  'Hasil Temuan',
  'Empathy Map',
  'AI Synthesis',
  'Human Talk',
  'MoSCoW',
  'Resume',
];

export default function SignalWorkspace() {
  const [projects, setProjects] = useState<Project[]>(INITIAL_PROJECTS);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    INITIAL_PROJECTS[0].id
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('Keyword');
  const [selectedKeywordId, setSelectedKeywordId] = useState<string | 'All'>(
    'All'
  );
  const [findingsStatusFilter, setFindingsStatusFilter] = useState<
    'All' | FindingStatus
  >('All');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [findingsSearchQuery, setFindingsSearchQuery] = useState('');
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(
    null
  );
  const [isIntakeOpen, setIsIntakeOpen] = useState(false);
  const [isNewProjectOpen, setIsNewProjectOpen] = useState(false);
  const [isNewVersionOpen, setIsNewVersionOpen] = useState(false);
  const [isVersionHistoryOpen, setIsVersionHistoryOpen] = useState(false);
  const [isReaderMode, setIsReaderMode] = useState(false);
  const [settings, setSettings] = useState<WorkspaceSettings>(DEFAULT_SETTINGS);
  const [thresholdConfig, setThresholdConfig] = useState<ThresholdConfig>(
    DEFAULT_THRESHOLD_CONFIG
  );
  const [monitoredAccounts, setMonitoredAccounts] = useState<
    MonitoredAccount[]
  >(INITIAL_MONITORED_ACCOUNTS);
  const [activeAdminView, setActiveAdminView] = useState<AdminView>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(true);
  const [userName, setUserName] = useState('UX Researcher');
  const [userEmail, setUserEmail] = useState('researcher@signal.local');
  const [isHydrated, setIsHydrated] = useState(false);
  const [newFindingIds, setNewFindingIds] = useState<Set<string>>(new Set());
  const [syncingKeywordIds, setSyncingKeywordIds] = useState<Set<string>>(
    new Set()
  );
  const [keywordDeltas, setKeywordDeltas] = useState<Record<string, number>>(
    {}
  );
  const [toast, setToast] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bootstrapQuery = useWorkspaceBootstrapQuery(
    isHydrated && isAuthenticated
  );
  const saveSettingsMutation = useSaveSettingsMutation();
  const saveThresholdMutation = useSaveThresholdMutation();

  useEffect(() => {
    if (DATA_MODE === 'api' && bootstrapQuery.data) {
      setProjects(bootstrapQuery.data.projects);
      setActiveProjectId(bootstrapQuery.data.activeProjectId);
      setSettings(bootstrapQuery.data.settings);
      setThresholdConfig(bootstrapQuery.data.thresholdConfig);
      setMonitoredAccounts(bootstrapQuery.data.monitoredAccounts);
    }
  }, [bootstrapQuery.data]);

  // Load persisted state from localStorage on mount
  useEffect(() => {
    try {
      const savedProjects = localStorage.getItem(STORAGE_KEY_PROJECTS);
      const savedActiveId = localStorage.getItem(STORAGE_KEY_ACTIVE_ID);
      const savedAuth = localStorage.getItem(STORAGE_KEY_AUTH);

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
          if (savedActiveId && normalized.some((p) => p.id === savedActiveId)) {
            setActiveProjectId(savedActiveId);
          } else {
            setActiveProjectId(normalized[0].id);
          }
        }
      }

      if (savedAuth) {
        const parsedAuth = JSON.parse(savedAuth) as {
          isAuthenticated: boolean;
          userName?: string;
          userEmail?: string;
        };
        setIsAuthenticated(parsedAuth.isAuthenticated);
        if (parsedAuth.userName) setUserName(parsedAuth.userName);
        if (parsedAuth.userEmail) setUserEmail(parsedAuth.userEmail);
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
        setMonitoredAccounts(JSON.parse(savedAccounts) as MonitoredAccount[]);
      }
    } catch {
      // Fallback to INITIAL_PROJECTS if localStorage is unavailable or malformed
    } finally {
      setIsHydrated(true);
    }
  }, []);

  // Persist to localStorage whenever state changes
  useEffect(() => {
    if (!isHydrated) return;
    try {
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
      localStorage.setItem(
        STORAGE_KEY_AUTH,
        JSON.stringify({ isAuthenticated, userName, userEmail })
      );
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
    userName,
    userEmail,
    isHydrated,
  ]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  const activeVersion = useMemo(
    () =>
      activeProject.versions.find(
        (v) => v.id === activeProject.activeVersionId
      ) || activeProject.versions[0],
    [activeProject]
  );

  const selectedFinding = useMemo(
    () =>
      activeVersion.findings.find((f) => f.id === selectedFindingId) || null,
    [activeVersion, selectedFindingId]
  );

  const allProjectLabels = useMemo(() => {
    const set = new Set<string>();
    for (const f of activeVersion.findings) {
      for (const l of f.labels) {
        set.add(l);
      }
    }
    return Array.from(set);
  }, [activeVersion]);

  const findingsCount = activeVersion.findings.length;
  const empathyMapCount = useMemo(
    () =>
      activeVersion.findings.filter(
        (f) => f.quadrant && f.status !== 'Noise / Archived'
      ).length,
    [activeVersion]
  );
  const aiReadyCount = useMemo(
    () =>
      activeVersion.findings.filter(
        (f) => f.status === 'Pain Point' || f.status === 'Workaround'
      ).length,
    [activeVersion]
  );

  const showToast = (
    message: string,
    actionLabel?: string,
    onAction?: () => void
  ) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, actionLabel, onAction });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 3000);
  };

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

  const handleSelectProject = (projectId: string) => {
    setActiveProjectId(projectId);
    setSelectedFindingId(null);
    setFindingsSearchQuery('');
    setIsReaderMode(false);
  };

  const updateActiveVersion = (
    updater: (ver: ResearchVersion) => ResearchVersion
  ) => {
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
    updateActiveVersion((ver) => ({
      ...ver,
      findings: ver.findings.map((f) =>
        f.id === findingId ? { ...f, ...updates } : f
      ),
    }));

    if (updates.quadrant && activeTab === 'Hasil Temuan') {
      showToast(
        `${findingId} dipetakan ke Kuadran ${updates.quadrant}`,
        'Lihat Empathy Map →',
        () => {
          setActiveTab('Empathy Map');
          setToast(null);
        }
      );
    } else if (updates.status === 'Raw / Perlu Triage') {
      showToast(`${findingId} dikembalikan ke Raw / Perlu Triage`);
    }
  };

  const handleAddFindings = (
    newFindings: Finding[],
    meta?: {
      keywordId: string;
      keywordQuery: string;
      operator: 'AND' | 'OR';
      sources: string[];
      schedule?: FarmingSchedule;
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
      `Berhasil menambahkan ${newFindings.length} temuan baru ke ${activeVersion.label}`
    );
  };

  const handleReScrapeKeyword = (kw: KeywordEntry) => {
    setSyncingKeywordIds((prev) => new Set(prev).add(kw.id));
    setTimeout(() => {
      const cleanKeyword =
        kw.query.replace(/["()]/g, '').split(/\s+(?:AND|OR)\s+/i)[0] ||
        activeProject.name;
      const generated = generateMockIntakeFindings(
        'all',
        cleanKeyword.trim(),
        '',
        nextCodeStart,
        settings.enabledSources,
        kw.id,
        kw.query,
        settings.maxItemsPerScrape
      );
      updateActiveVersion((ver) => ({
        ...ver,
        keywords: (ver.keywords || []).map((k) =>
          k.id === kw.id
            ? { ...k, totalScraped: k.totalScraped + generated.length }
            : k
        ),
        findings: deduplicateFindings([...generated, ...ver.findings]),
      }));
      setSyncingKeywordIds((prev) => {
        const next = new Set(prev);
        next.delete(kw.id);
        return next;
      });
      setKeywordDeltas((prev) => ({ ...prev, [kw.id]: generated.length }));
      setTimeout(() => {
        setKeywordDeltas((prev) => {
          const copy = { ...prev };
          delete copy[kw.id];
          return copy;
        });
      }, 4000);
      showToast(`+${generated.length} temuan baru ditambahkan untuk "${kw.query}"`);
    }, 650);
  };

  const handleDeleteKeyword = (keywordId: string) => {
    updateActiveVersion((ver) => ({
      ...ver,
      keywords: (ver.keywords || []).filter((k) => k.id !== keywordId),
      findings: ver.findings.filter((f) => f.keywordId !== keywordId),
    }));
    if (selectedKeywordId === keywordId) {
      setSelectedKeywordId('All');
    }
    showToast('Keyword beserta temuannya dihapus dari versi ini');
  };

  const handleReScrape = () => {
    const allKeywords = activeVersion.keywords || [];
    if (allKeywords.length === 0) {
      setIsIntakeOpen(true);
      return;
    }

    const kwIds = new Set(allKeywords.map((k) => k.id));
    setSyncingKeywordIds(kwIds);

    setTimeout(() => {
      let cursorCode = nextCodeStart;
      const allGenerated: Finding[] = [];
      const addedCountByKw: Record<string, number> = {};

      for (const kw of allKeywords) {
        const cleanKeyword =
          kw.query.replace(/["()]/g, '').split(/\s+(?:AND|OR)\s+/i)[0] ||
          activeProject.name;
        const generated = generateMockIntakeFindings(
          'all',
          cleanKeyword.trim(),
          '',
          cursorCode,
          settings.enabledSources,
          kw.id,
          kw.query,
          settings.maxItemsPerScrape
        );
        cursorCode += generated.length;
        allGenerated.push(...generated);
        addedCountByKw[kw.id] = generated.length;
      }

      updateActiveVersion((ver) => ({
        ...ver,
        keywords: (ver.keywords || []).map((k) => ({
          ...k,
          totalScraped: k.totalScraped + (addedCountByKw[k.id] || 0),
        })),
        findings: deduplicateFindings([...allGenerated, ...ver.findings]),
      }));

      setSyncingKeywordIds(new Set());
      setKeywordDeltas(addedCountByKw);
      setTimeout(() => setKeywordDeltas({}), 4000);

      const addedIds = new Set(allGenerated.map((f) => f.id));
      setNewFindingIds(addedIds);
      setTimeout(() => {
        setNewFindingIds((prev) => {
          const next = new Set(prev);
          for (const id of addedIds) next.delete(id);
          return next;
        });
      }, 8000);

      showToast(
        `Berhasil menyinkronkan ${allKeywords.length} keyword aktif (+${allGenerated.length} temuan)`
      );
    }, 650);
  };

  const handleSelectVersion = (versionId: string) => {
    setProjects((prev) =>
      prev.map((proj) =>
        proj.id === activeProject.id
          ? { ...proj, activeVersionId: versionId }
          : proj
      )
    );
    setSelectedFindingId(null);
    setFindingsSearchQuery('');
    setIsReaderMode(false);
    const target = activeProject.versions.find((v) => v.id === versionId);
    if (target) {
      showToast(`Beralih ke versi ${target.label}`);
    }
  };

  const handleCreateVersion = ({
    label,
    notes,
    mode,
  }: {
    label: string;
    notes: string;
    mode: 'empty' | 'continue_keywords';
  }) => {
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
          : activeProject.name,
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
    showToast(`Versi "${updates.label}" diperbarui`);
  };

  const handleDeleteVersion = (versionId: string) => {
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

  const handleSavePreset = (preset: FarmingPreset) => {
    setProjects((prev) =>
      prev.map((proj) =>
        proj.id === activeProject.id
          ? {
              ...proj,
              farmingPresets: [preset, ...(proj.farmingPresets || [])],
            }
          : proj
      )
    );
    showToast(`Preset "${preset.name}" disimpan ke Koleksi Farming`);
  };

  const handleUpdateClusters = (clusters: LocalCluster[]) => {
    updateActiveVersion((ver) => ({ ...ver, clusters }));
  };

  const handleSaveSettings = (newSettings: WorkspaceSettings) => {
    setSettings(newSettings);
    saveSettingsMutation.mutate(newSettings);
    showToast('Pengaturan workspace berhasil disimpan');
  };

  const handleImportBackup = ({
    projects: importedProjects,
    settings: importedSettings,
  }: {
    projects: Project[];
    settings: WorkspaceSettings;
  }) => {
    const normalized = importedProjects.map((p) => ({
      ...p,
      versions: (p.versions || []).map((v) => ({
        ...v,
        findings: deduplicateFindings(v.findings || []),
      })),
    }));
    setProjects(normalized);
    setActiveProjectId(normalized[0].id);
    setSettings(importedSettings);
    saveSettingsMutation.mutate(importedSettings);
    setSelectedKeywordId('All');
    setSelectedFindingId(null);
    setFindingsSearchQuery('');
    showToast('Backup workspace berhasil dipulihkan dari file JSON');
  };

  const handleClearAICache = () => {
    setProjects((prev) =>
      prev.map((proj) => ({
        ...proj,
        versions: proj.versions.map((v) => ({
          ...v,
          brief: null,
          finalReport: null,
        })),
      }))
    );
    setSettings((prev) => ({ ...prev, cacheHits: 0 }));
    showToast('Cache AI lintas project berhasil dibersihkan');
  };

  const totalTokensUsed = useMemo(
    () =>
      projects.reduce(
        (sum, p) =>
          sum +
          p.versions.reduce((vSum, v) => {
            const humanTalkTokens = (v.humanComments || []).reduce(
              (cSum, c) =>
                cSum +
                (c.tokensUsed || 0) +
                c.replies.reduce((rSum, r) => rSum + (r.tokensUsed || 0), 0),
              0
            );
            const actionCommentTokens = (v.actionItems || []).reduce(
              (aSum, act) =>
                aSum +
                act.comments.reduce(
                  (cmSum, c) => cmSum + (c.tokensUsed || 0),
                  0
                ),
              0
            );
            return (
              vSum +
              (v.brief?.tokensUsed || 0) +
              (v.finalReport?.tokensUsed || 0) +
              humanTalkTokens +
              actionCommentTokens
            );
          }, 0),
        0
      ),
    [projects]
  );

  const handleCreateProject = (name: string, description: string) => {
    const initialVersionId = `v1-${Date.now().toString().slice(-4)}`;
    const newProj: Project = {
      id: `proj-${Date.now()}`,
      name,
      description,
      createdAt: new Date().toISOString().slice(0, 10),
      activeVersionId: initialVersionId,
      farmingPresets: [],
      versions: [
        {
          id: initialVersionId,
          label: 'v1',
          keywordQuery: name,
          createdAt: new Date().toISOString().slice(0, 10),
          notes: description || 'Versi awal riset',
          keywords: [],
          findings: [],
          clusters: [],
          brief: null,
          finalReport: null,
        },
      ],
    };
    setProjects((prev) => [...prev, newProj]);
    setActiveProjectId(newProj.id);
    setActiveTab('Keyword');
    setSelectedFindingId(null);
  };

  const handleLogin = (name: string, email: string) => {
    setUserName(name);
    setUserEmail(email);
    setActiveAdminView(null);
    setIsAuthenticated(true);
  };

  const handleLogout = () => {
    setAuthToken(null);
    setSelectedFindingId(null);
    setActiveAdminView(null);
    setIsReaderMode(false);
    setIsAuthenticated(false);
  };

  const handleResetDemoData = () => {
    try {
      localStorage.removeItem(STORAGE_KEY_PROJECTS);
      localStorage.removeItem(STORAGE_KEY_ACTIVE_ID);
      localStorage.removeItem(STORAGE_KEY_SETTINGS);
      localStorage.removeItem(STORAGE_KEY_THRESHOLD);
      localStorage.removeItem(STORAGE_KEY_ACCOUNTS);
    } catch {
      // Ignore storage errors
    }
    setProjects(INITIAL_PROJECTS);
    setActiveProjectId(INITIAL_PROJECTS[0].id);
    setSettings(DEFAULT_SETTINGS);
    setThresholdConfig(DEFAULT_THRESHOLD_CONFIG);
    setMonitoredAccounts(INITIAL_MONITORED_ACCOUNTS);
    setActiveAdminView(null);
    setIsReaderMode(false);
    setActiveTab('Keyword');
    setSelectedKeywordId('All');
    setSelectedFindingId(null);
    setFindingsSearchQuery('');
    showToast('Workspace berhasil dikembalikan ke data demo awal');
  };

  const handleDeleteProject = (projectId: string) => {
    setProjects((prev) => {
      if (prev.length <= 1) return prev;
      const remaining = prev.filter((p) => p.id !== projectId);
      if (activeProjectId === projectId && remaining.length > 0) {
        setActiveProjectId(remaining[0].id);
        setSelectedFindingId(null);
        setFindingsSearchQuery('');
      }
      return remaining;
    });
  };

  if (!isHydrated) {
    return <div className="min-h-screen w-screen bg-white" />;
  }

  if (!isAuthenticated) {
    return <LoginScreen onLogin={handleLogin} />;
  }

  const showFullReader =
    isReaderMode && activeAdminView === null && activeTab === 'Resume';

  return (
    <MotionConfig reducedMotion="user">
    <div className="flex h-screen w-screen overflow-hidden bg-white text-[#111111] print-reset-shell">
      {/* Left Floating Sidebar */}
      {!showFullReader && (
        <Sidebar
          projects={projects}
          activeProjectId={activeProject.id}
          activeAdminView={activeAdminView}
          sidebarSearch={sidebarSearch}
          userName={userName}
          userEmail={userEmail}
          isSyncing={syncingKeywordIds.size > 0}
          onSidebarSearchChange={setSidebarSearch}
          onSelectProject={handleSelectProject}
          onSelectAdminView={(view) => {
            setActiveAdminView(view);
            setIsReaderMode(false);
          }}
          onOpenNewProjectModal={() => setIsNewProjectOpen(true)}
          onDeleteProject={handleDeleteProject}
          onLogout={handleLogout}
        />
      )}

      {/* Main Editorial Canvas */}
      <main className="flex-1 flex flex-col min-w-0 bg-[#F4EFE2] overflow-hidden print-reset-main">
        {/* Top Header */}
        {!showFullReader && (
        <header className="border-b-[1.5px] border-[#121224] bg-[#FBF8F0] shrink-0 print:hidden">
          {/* Breadcrumb & Primary Action */}
          <div className="h-15 px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-sm min-w-0">
              <PanelLeft className="w-4 h-4 text-[#5B5A6E] shrink-0" />
              <span className="text-[#5B5A6E] font-medium">
                {activeAdminView ? 'Konfigurasi' : 'Projects'}
              </span>
              <ChevronRight className="w-4 h-4 text-[#5B5A6E] shrink-0" />
              <span className="font-bold text-[#121224] disp truncate flex items-center gap-2">
                <LayoutGrid className="w-4 h-4 text-[#5B5A6E] shrink-0" />
                <span className="truncate">
                  {activeAdminView === 'threshold'
                    ? 'Threshold & Parameter'
                    : activeAdminView === 'accounts'
                    ? 'Akun Pantauan'
                    : activeAdminView === 'settings'
                    ? 'Pengaturan Workspace'
                    : activeProject.name}
                </span>
              </span>

              {/* Version Switcher Dropdown */}
              {activeAdminView === null && (
                <div className="hidden md:flex items-center gap-2 ml-2 pl-2.5 border-l-[1.5px] border-[#B9B6CC]">
                  <DropdownMenu
                    trigger={(open, toggle) => (
                      <button
                        type="button"
                        onClick={toggle}
                        className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FBF8F0] hover:bg-[#EDEBFF] border-[1.2px] border-[#121224] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
                      >
                        <GitBranch className="w-3.5 h-3.5 text-[#1A1AFF]" />
                        <span className="truncate max-w-[180px]">
                          {activeVersion.label}
                        </span>
                        <Badge
                          variant="neutral"
                          className="font-mono text-[10px] px-1.5 py-0 tabular-nums"
                        >
                          {findingsCount}
                        </Badge>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-[#52525B] transition-transform ${
                            open ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    )}
                  >
                    {(close) => (
                      <div className="w-72 divide-y divide-[#E4E4E7]">
                        <div className="p-1.5 max-h-64 overflow-y-auto space-y-0.5">
                          <p className="px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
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
                                    ? 'bg-zinc-100 text-[#111111]'
                                    : 'hover:bg-zinc-50 text-[#52525B]'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs font-semibold text-[#111111] truncate">
                                      {ver.label}
                                    </span>
                                    <span className="text-[10.5px] font-mono text-[#71717A]">
                                      {ver.createdAt}
                                    </span>
                                  </div>
                                  <p className="text-[11px] font-mono text-[#71717A]">
                                    {kwCount} kw · {dataCount} data
                                  </p>
                                </div>
                                {isCurr && (
                                  <Check className="w-3.5 h-3.5 text-[#0000FF] shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                        <div className="p-1.5 bg-[#FAFAFA] space-y-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              close();
                              setIsNewVersionOpen(true);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-semibold text-[#111111] hover:bg-zinc-100 flex items-center gap-2 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#52525B]" />
                            <span>Buat Versi Baru</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              close();
                              setIsVersionHistoryOpen(true);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-medium text-[#52525B] hover:text-[#111111] hover:bg-zinc-100 flex items-center gap-2 cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5" />
                            <span>Kelola &amp; Riwayat Versi</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </DropdownMenu>

                  {activeVersion.schedule?.enabled && (
                    <Badge
                      variant="warning"
                      className="hidden 2xl:inline-flex text-[10.5px]"
                      title={`Auto-Farming ${activeVersion.schedule.frequency} pukul ${activeVersion.schedule.time}`}
                    >
                      <CalendarClock className="w-3 h-3" />
                      <span>
                        {activeVersion.schedule.frequency} · {activeVersion.schedule.time}
                      </span>
                    </Badge>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeAdminView === null && (
                <>
                  <button
                    type="button"
                    onClick={handleReScrape}
                    disabled={syncingKeywordIds.size > 0}
                    title={`Sync ulang data untuk semua keyword`}
                    className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-zinc-50 border border-[#E4E4E7] text-[#18181B] text-xs font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-[#52525B] ${
                        syncingKeywordIds.size > 0 ? 'animate-spin text-[#0000FF]' : ''
                      }`}
                    />
                    <span>
                      {syncingKeywordIds.size > 0 ? 'Menyinkronkan...' : 'Sync Semua'}
                    </span>
                  </button>
                  <button
                    onClick={() => setIsIntakeOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Keyword</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* 7 Navigation Tabs (hidden when viewing Konfigurasi pages) */}
          {activeAdminView === null && (
            <div className="px-6 py-2 flex items-center gap-2 overflow-x-auto border-t-[1.5px] border-[#121224]/15">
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
                    ? (activeVersion.extractedPoints?.length ?? 0) || null
                    : tab === 'MoSCoW'
                    ? (activeVersion.moscowItems?.length ?? 0) || null
                    : null;

                return (
                  <button
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    className={`relative px-3.5 py-1.5 rounded-full text-[13px] transition-colors cursor-pointer inline-flex items-center gap-1.5 border-[1.5px] whitespace-nowrap ${
                      isActive
                        ? 'text-[#FBF8F0] font-semibold border-[#121224]'
                        : 'text-[#121224] font-medium border-transparent hover:border-[#121224]'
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
                        className="absolute inset-0 rounded-full bg-[#121224]"
                      />
                    )}
                    <span className="relative z-10">{tab}</span>
                    {badgeCount !== null && (
                      <span
                        className={`relative z-10 font-mono text-[11px] px-1.5 py-0.5 rounded-full tabular-nums leading-none ${
                          isActive
                            ? 'bg-[#1A1AFF] text-[#FBF8F0] font-semibold'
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
          )}
        </header>
        )}

        {/* Penguin Analyst Bar (below active tab, hidden in Full Reader & Print) */}
        {activeAdminView === null && (
          <PenguinAnalystBar
            activeTab={activeTab}
            version={activeVersion}
            settings={settings}
            thresholdConfig={thresholdConfig}
            monitoredAccounts={monitoredAccounts}
            isReaderMode={isReaderMode}
            onAction={(actionType: PenguinActionType) => {
              if (actionType === 'open_intake') setIsIntakeOpen(true);
              else if (actionType === 'go_findings_raw') {
                setSelectedKeywordId('All');
                setFindingsStatusFilter('Raw / Perlu Triage');
                setActiveTab('Hasil Temuan');
              } else if (actionType === 'go_findings_keyword') {
                setFindingsStatusFilter('All');
                setActiveTab('Hasil Temuan');
              } else if (actionType === 'go_empathy') {
                setActiveTab('Empathy Map');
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
              config={thresholdConfig}
              onUpdateConfig={(next) => {
                setThresholdConfig(next);
                saveThresholdMutation.mutate(next);
              }}
            />
          ) : activeAdminView === 'accounts' ? (
            <MonitoredAccountsView
              accounts={monitoredAccounts}
              onUpdateAccounts={setMonitoredAccounts}
            />
          ) : activeAdminView === 'settings' ? (
            <SettingsPage
              settings={settings}
              projects={projects}
              totalTokensUsed={totalTokensUsed}
              onSaveSettings={handleSaveSettings}
              onImportBackup={handleImportBackup}
              onClearAICache={handleClearAICache}
              onResetDemoData={handleResetDemoData}
            />
          ) : (
            <>
              {activeTab === 'Keyword' && (
                <KeywordTab
                  version={activeVersion}
                  thresholdConfig={thresholdConfig}
                  monitoredAccounts={monitoredAccounts}
                  totalTokensUsed={totalTokensUsed}
                  syncingKeywordIds={syncingKeywordIds}
                  keywordDeltas={keywordDeltas}
                  onOpenIntakeModal={() => setIsIntakeOpen(true)}
                  onReScrapeKeyword={handleReScrapeKeyword}
                  onDeleteKeyword={handleDeleteKeyword}
                  onSelectKeywordDetail={(kwId) => {
                    setSelectedKeywordId(kwId);
                    setFindingsStatusFilter('All');
                    setActiveTab('Hasil Temuan');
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
                  findings={activeVersion.findings}
                  keywords={activeVersion.keywords || []}
                  selectedKeywordId={selectedKeywordId}
                  statusFilter={findingsStatusFilter}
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
                  onAddManualFinding={(newFnd) => {
                    updateActiveVersion((ver) => ({
                      ...ver,
                      findings: [newFnd, ...ver.findings],
                    }));
                    showToast(`${newFnd.id} ditambahkan secara manual`);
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
                  onUpdateFinding={handleUpdateFinding}
                  onUpdateStickyNotes={(notes: StickyNote[]) =>
                    updateActiveVersion((ver) => ({
                      ...ver,
                      stickyNotes: notes,
                    }))
                  }
                  onSelectFinding={(f) => setSelectedFindingId(f.id)}
                  onGoToAISynthesis={() => setActiveTab('AI Synthesis')}
                />
              )}

              {activeTab === 'AI Synthesis' && (
                <AISynthesisTab
                  projectName={`${activeProject.name} (${activeVersion.label})`}
                  findings={activeVersion.findings}
                  clusters={activeVersion.clusters}
                  brief={activeVersion.brief}
                  extractedPoints={activeVersion.extractedPoints || []}
                  settings={settings}
                  totalTokensUsed={totalTokensUsed}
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
                  onOpenSettings={() => setActiveAdminView('settings')}
                  onGoToHumanTalk={() => setActiveTab('Human Talk')}
                />
              )}

              {activeTab === 'Human Talk' && (
                <HumanTalkTab
                  extractedPoints={activeVersion.extractedPoints || []}
                  humanComments={activeVersion.humanComments || []}
                  findings={activeVersion.findings}
                  settings={settings}
                  totalTokensUsed={totalTokensUsed}
                  onOpenSettings={() => setActiveAdminView('settings')}
                  onUpdateExtractedPoints={(points: ExtractedCandidatePoint[]) =>
                    updateActiveVersion((ver) => ({
                      ...ver,
                      extractedPoints: points,
                    }))
                  }
                  onUpdateHumanComments={(comments: HumanTalkComment[]) =>
                    updateActiveVersion((ver) => ({
                      ...ver,
                      humanComments: comments,
                    }))
                  }
                  onAppendResearchNote={(noteLine: string) => {
                    updateActiveVersion((ver) => ({
                      ...ver,
                      researchNotes: ver.researchNotes?.trim()
                        ? `${ver.researchNotes.trim()}\n• ${noteLine}`
                        : `• ${noteLine}`,
                    }));
                    showToast('Kesimpulan diskusi ditambahkan ke Research Notes');
                  }}
                  onGoToMoscow={() => setActiveTab('MoSCoW')}
                />
              )}

              {activeTab === 'MoSCoW' && (
                <MoscowFinalTab
                  version={activeVersion}
                  onUpdateMoscowItems={(items: MoscowItem[]) =>
                    updateActiveVersion((ver) => ({
                      ...ver,
                      moscowItems: items,
                    }))
                  }
                  onUpdateResearchNotes={(notes: string) =>
                    updateActiveVersion((ver) => ({
                      ...ver,
                      researchNotes: notes,
                    }))
                  }
                  onGoToResume={() => setActiveTab('Resume')}
                />
              )}

              {activeTab === 'Resume' && (
                <ResumeTab
                  projectName={activeProject.name}
                  projectDescription={activeProject.description}
                  version={activeVersion}
                  settings={settings}
                  isReaderMode={isReaderMode}
                  onToggleReaderMode={() => setIsReaderMode((v) => !v)}
                />
              )}
            </>
          )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* Right Side Drawer */}
      <FindingDrawer
        finding={selectedFinding}
        allProjectLabels={allProjectLabels}
        onClose={() => setSelectedFindingId(null)}
        onUpdateFinding={handleUpdateFinding}
      />

      {/* Modals */}
      <IntakeModal
        isOpen={isIntakeOpen}
        projectName={`${activeProject.name} (${activeVersion.label})`}
        nextCodeStart={nextCodeStart}
        enabledSources={settings.enabledSources}
        maxItemsPerScrape={settings.maxItemsPerScrape}
        farmingPresets={activeProject.farmingPresets || []}
        onClose={() => setIsIntakeOpen(false)}
        onAddFindings={handleAddFindings}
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

      {/* Bottom-Right Instant Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-2.5 rounded-lg bg-gray-900 text-white text-xs shadow-lg border border-gray-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={toast.onAction}
              className="text-[#6C7CF5] hover:text-white font-semibold underline-offset-2 hover:underline cursor-pointer shrink-0"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}

      <NewProjectModal
        isOpen={isNewProjectOpen}
        onClose={() => setIsNewProjectOpen(false)}
        onCreateProject={handleCreateProject}
      />
    </div>
    </MotionConfig>
  );
}
