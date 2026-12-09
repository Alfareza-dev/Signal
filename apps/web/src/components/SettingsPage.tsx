'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  FileText,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import {
  CLOUD_AI_VENDOR_OPTIONS,
  DEFAULT_SETTINGS,
} from '@/lib/workspaceDefaults';
import { apiFetch, DATA_MODE } from '@/lib/apiClient';
import {
  AiProviderMode,
  CloudAiVendor,
  ListLlmModelsResponseDto,
  LlmModelOptionDto,
  Project,
  SocialPlatformKey,
  SocialScraperAccountDto,
  SocialTestSessionResponseDto,
  SourcePlatform,
  TestLlmResponseDto,
  WorkspaceSettings,
} from '@/types/problemhub';
import { ConnectSocialAccountModal } from './ConnectSocialAccountModal';
import { SourceIcon } from './SourceBadge';
import { Dialog } from '@/components/ui';

interface SettingsPageProps {
  settings: WorkspaceSettings;
  projects: Project[];
  initialSection?: SettingsSectionId;
  isSaving?: boolean;
  onSaveSettings: (next: WorkspaceSettings) => void;
  onSyncSavedSettings?: (saved: WorkspaceSettings) => void;
  onImportBackup?: (payload: {
    projects: Project[];
    settings?: WorkspaceSettings;
    restoreSettings: boolean;
  }) => Promise<{ importedCount: number } | void> | { importedCount: number } | void;
}

export type SettingsSectionId =
  | 'ai-engine'
  | 'scraping-worker'
  | 'methodology-pdf'
  | 'workspace-data';

const SECTIONS: {
  id: SettingsSectionId;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'ai-engine',
    label: 'AI Engine',
    desc: 'Mode lokal, pengelompokan & model AI',
    icon: Cpu,
  },
  {
    id: 'scraping-worker',
    label: 'Sumber Data',
    desc: 'Platform publik, akun sosial & jadwal',
    icon: Globe,
  },
  {
    id: 'methodology-pdf',
    label: 'Metodologi Riset',
    desc: 'Aturan penyajian temuan & ambang akurasi',
    icon: FileText,
  },
  {
    id: 'workspace-data',
    label: 'Backup & Reset',
    desc: 'Ekspor JSON & pulihkan setelan',
    icon: Database,
  },
];

const DEFAULT_MODEL_HINTS: Record<string, string> = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
  claude: 'claude-sonnet-4-20250514',
  openrouter: 'anthropic/claude-3.5-sonnet',
  'custom-openai': 'gpt-4o-mini atau deepseek-chat',
};

function getVendorMeta(vendor: CloudAiVendor) {
  return (
    CLOUD_AI_VENDOR_OPTIONS.find((v) => v.id === vendor) ||
    CLOUD_AI_VENDOR_OPTIONS[0]
  );
}

function hydrateAiDraft(s: WorkspaceSettings): WorkspaceSettings {
  const mode: AiProviderMode =
    s.aiConfig?.mode || s.aiProviderMode || 'local_heuristic';
  const cloudVendor: CloudAiVendor =
    s.aiConfig?.cloudVendor || s.cloudAiVendor || 'gemini';
  const vendorMeta = getVendorMeta(cloudVendor);
  const maxQuotesPerRun =
    s.aiConfig?.maxQuotesPerRun || s.aiMaxQuotesPerRun || 100;
  const includeRawFindings =
    s.aiConfig?.includeRawFindings ?? s.aiIncludeRawFindings ?? true;
  const hasApiKey = Boolean(
    s.aiConfig?.hasApiKey ?? s.hasApiKey ?? (s.apiKey && s.apiKey.trim())
  );
  const hasLocalApiKey = Boolean(
    s.aiConfig?.hasLocalApiKey ??
      s.hasLocalApiKey ??
      (s.localApiKey && s.localApiKey.trim())
  );
  const baseUrl =
    mode === 'local_ollama'
      ? s.aiConfig?.baseUrl || s.ollamaBaseUrl || 'http://localhost:11434/v1'
      : s.aiConfig?.baseUrl ?? s.llmBaseUrl ?? vendorMeta.defaultBaseUrl;
  const model =
    mode === 'local_ollama'
      ? s.aiConfig?.model || s.llmModelName || 'qwen2.5:7b'
      : mode === 'cloud_token'
      ? s.aiConfig?.model || s.llmModelName || vendorMeta.defaultModel
      : 'signal-local-heuristic-v1';

  return {
    ...s,
    aiProviderMode: mode,
    cloudAiVendor: cloudVendor,
    hasApiKey,
    localApiKey: s.localApiKey || '',
    hasLocalApiKey,
    aiMaxQuotesPerRun: maxQuotesPerRun,
    aiIncludeRawFindings: includeRawFindings,
    aiConfig: {
      mode,
      cloudVendor,
      apiKey: s.apiKey || '',
      hasApiKey,
      localApiKey: s.localApiKey || '',
      hasLocalApiKey,
      baseUrl,
      model,
      maxQuotesPerRun,
      includeRawFindings,
    },
  };
}

function AccountRowActionMenu({
  disabled,
  reloginLabel,
  deleteLabel,
  onEditUsername,
  onRelogin,
  onDelete,
}: {
  disabled?: boolean;
  reloginLabel: string;
  deleteLabel: string;
  onEditUsername?: () => void;
  onRelogin: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        menuRef.current?.contains(e.target as Node) ||
        btnRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleClose = () => setOpen(false);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const handleToggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = btnRef.current?.getBoundingClientRect();
    if (rect) {
      const openUp = window.innerHeight - rect.bottom < 140;
      const menuHeight = onEditUsername ? 120 : 84;
      setCoords({
        top: openUp ? rect.top - menuHeight : rect.bottom + 6,
        right: Math.max(12, window.innerWidth - rect.right),
      });
    }
    setOpen(true);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={handleToggle}
        title="Aksi lainnya"
        aria-label="Aksi lainnya"
        aria-expanded={open}
        className="w-7 h-7 rounded-lg border border-[#D5CBB8] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-[#5B5A6E] hover:text-[#121224] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 shrink-0"
      >
        <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      {open && coords && (
        <div
          ref={menuRef}
          style={{ top: coords.top, right: coords.right }}
          className="fixed z-50 w-44 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_12px_28px_rgba(18,18,36,0.14)] py-1 overflow-hidden"
        >
          {onEditUsername && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onEditUsername();
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium text-[#121224] hover:bg-[#EFE9DA] flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 text-[#5B5A6E]" />
              <span>Ubah Username</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onRelogin();
            }}
            className="w-full px-3 py-2 text-left text-xs font-medium text-[#121224] hover:bg-[#EFE9DA] flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5 text-[#5B5A6E]" />
            <span>{reloginLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
            className="w-full px-3 py-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-50 flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{deleteLabel}</span>
          </button>
        </div>
      )}
    </>
  );
}

export function SettingsPage({
  settings,
  projects,
  initialSection,
  isSaving = false,
  onSaveSettings,
  onSyncSavedSettings,
  onImportBackup,
}: SettingsPageProps) {
  const [draft, setDraft] = useState<WorkspaceSettings>(() =>
    hydrateAiDraft(settings)
  );
  const prevSettingsRef = useRef<WorkspaceSettings>(settings);

  useEffect(() => {
    const prev = prevSettingsRef.current;
    prevSettingsRef.current = settings;
    const { sessionCookies: prevCookies, ...prevRest } = prev;
    const { sessionCookies: nextCookies, ...nextRest } = settings;
    const onlySessionChanged =
      JSON.stringify(prevRest) === JSON.stringify(nextRest) &&
      JSON.stringify(prevCookies) !== JSON.stringify(nextCookies);

    if (onlySessionChanged) {
      setDraft((curr) => ({ ...curr, sessionCookies: nextCookies }));
    } else {
      setDraft(hydrateAiDraft(settings));
    }
  }, [settings]);

  useEffect(() => {
    if (DATA_MODE !== 'api') return;
    let active = true;
    apiFetch<SocialScraperAccountDto[]>('/settings/social-accounts')
      .then((rows) => {
        if (active && Array.isArray(rows)) {
          setSocialAccounts(rows);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const [activeSection, setActiveSection] =
    useState<SettingsSectionId>(initialSection || 'ai-engine');

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
    }
  }, [initialSection]);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showLocalApiKey, setShowLocalApiKey] = useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [pendingImportBackup, setPendingImportBackup] = useState<{
    fileName: string;
    exportedAt: string | null;
    versionCount: number;
    hasSettings: boolean;
    projects: Project[];
    settings?: WorkspaceSettings;
  } | null>(null);
  const [restoreSettingsOnImport, setRestoreSettingsOnImport] = useState(true);
  const [isImportingBackup, setIsImportingBackup] = useState(false);
  const [socialConnectTarget, setSocialConnectTarget] = useState<{
    platform: SocialPlatformKey;
    accountId?: string;
    label?: string;
  } | null>(null);
  const [socialAccounts, setSocialAccounts] = useState<
    SocialScraperAccountDto[]
  >([]);
  const [socialActionLoading, setSocialActionLoading] = useState<
    Record<string, 'testing' | 'toggling' | 'renaming' | 'disconnecting' | null>
  >({});
  const [socialCardStatus, setSocialCardStatus] = useState<
    Record<string, { ok: boolean; message: string } | null>
  >({});
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editingAccountLabel, setEditingAccountLabel] = useState('');
  const [pingResult, setPingResult] = useState<{
    status: 'idle' | 'testing' | 'ok' | 'error' | 'local-fallback';
    latencyMs?: number;
    message?: string;
  }>({ status: 'idle' });
  const [availableModels, setAvailableModels] = useState<LlmModelOptionDto[]>(
    []
  );
  const [modelsStatus, setModelsStatus] = useState<{
    state: 'idle' | 'loading' | 'ok' | 'error';
    message?: string;
  }>({ state: 'idle' });
  const [manualModelMode, setManualModelMode] = useState(false);
  const [showCustomCloudUrl, setShowCustomCloudUrl] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const normalizedOriginal = useMemo(
    () => hydrateAiDraft(settings),
    [settings]
  );

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(normalizedOriginal),
    [draft, normalizedOriginal]
  );

  const activeAiMode: AiProviderMode =
    draft.aiConfig?.mode || draft.aiProviderMode || 'local_heuristic';
  const activeCloudVendor: CloudAiVendor =
    draft.aiConfig?.cloudVendor || draft.cloudAiVendor || 'gemini';
  const activeVendorMeta = getVendorMeta(activeCloudVendor);
  const activeMaxQuotes =
    draft.aiConfig?.maxQuotesPerRun || draft.aiMaxQuotesPerRun || 100;
  const activeIncludeRaw =
    draft.aiConfig?.includeRawFindings ?? draft.aiIncludeRawFindings ?? true;
  const activeHasStoredKey = Boolean(
    draft.hasApiKey || draft.aiConfig?.hasApiKey || settings.hasApiKey
  );
  const activeHasStoredLocalKey = Boolean(
    draft.hasLocalApiKey ||
      draft.aiConfig?.hasLocalApiKey ||
      settings.hasLocalApiKey
  );

  const updateAiField = (
    patch: Partial<{
      mode: AiProviderMode;
      cloudVendor: CloudAiVendor;
      apiKey: string;
      localApiKey: string;
      baseUrl: string;
      model: string;
      maxQuotesPerRun: 50 | 100 | 200;
      includeRawFindings: boolean;
    }>
  ) => {
    setPingResult({ status: 'idle' });
    setDraft((prev) => {
      const nextMode = patch.mode ?? prev.aiProviderMode ?? 'local_heuristic';
      const nextVendor = patch.cloudVendor ?? prev.cloudAiVendor ?? 'gemini';
      const vendorMeta = getVendorMeta(nextVendor);

      let nextModel =
        patch.model !== undefined
          ? patch.model
          : prev.aiConfig?.model ?? prev.llmModelName ?? '';
      let nextBaseUrl =
        patch.baseUrl !== undefined
          ? patch.baseUrl
          : prev.aiConfig?.baseUrl ?? '';

      if (patch.cloudVendor && patch.cloudVendor !== prev.cloudAiVendor) {
        nextModel = vendorMeta.defaultModel;
        nextBaseUrl = vendorMeta.defaultBaseUrl;
      } else if (patch.mode && patch.mode !== prev.aiProviderMode) {
        if (patch.mode === 'local_ollama') {
          nextBaseUrl = prev.ollamaBaseUrl || 'http://localhost:11434/v1';
          nextModel =
            prev.llmModelName && !prev.llmModelName.includes('gemini') && !prev.llmModelName.includes('gpt') && !prev.llmModelName.includes('claude')
              ? prev.llmModelName
              : 'qwen2.5:7b';
        } else if (patch.mode === 'cloud_token') {
          nextBaseUrl = prev.llmBaseUrl || vendorMeta.defaultBaseUrl;
          nextModel =
            prev.llmModelName && prev.llmModelName !== 'qwen2.5:7b'
              ? prev.llmModelName
              : vendorMeta.defaultModel;
        }
      }

      const nextApiKey = patch.apiKey !== undefined ? patch.apiKey : prev.apiKey;
      const nextHasKey =
        patch.apiKey !== undefined
          ? Boolean(patch.apiKey.trim())
          : Boolean(prev.hasApiKey || prev.aiConfig?.hasApiKey);
      const nextLocalApiKey =
        patch.localApiKey !== undefined
          ? patch.localApiKey
          : prev.localApiKey || '';
      const nextHasLocalKey =
        patch.localApiKey !== undefined
          ? Boolean(patch.localApiKey.trim())
          : Boolean(prev.hasLocalApiKey || prev.aiConfig?.hasLocalApiKey);
      const nextMaxQuotes = patch.maxQuotesPerRun ?? prev.aiMaxQuotesPerRun ?? 100;
      const nextIncludeRaw =
        patch.includeRawFindings ?? prev.aiIncludeRawFindings ?? true;

      const legacyProvider: WorkspaceSettings['llmProvider'] =
        nextVendor === 'anthropic'
          ? 'claude'
          : nextVendor === 'custom'
          ? 'custom-openai'
          : nextVendor;

      return {
        ...prev,
        strictZeroAI: false,
        aiProviderMode: nextMode,
        cloudAiVendor: nextVendor,
        hasApiKey: nextHasKey,
        localApiKey: nextLocalApiKey,
        hasLocalApiKey: nextHasLocalKey,
        aiMaxQuotesPerRun: nextMaxQuotes,
        aiIncludeRawFindings: nextIncludeRaw,
        apiKey: nextApiKey,
        llmProvider: legacyProvider,
        llmModelName: nextModel,
        ...(nextMode === 'local_ollama'
          ? { ollamaBaseUrl: nextBaseUrl }
          : nextMode === 'cloud_token'
          ? { llmBaseUrl: nextBaseUrl }
          : {}),
        aiConfig: {
          mode: nextMode,
          cloudVendor: nextVendor,
          apiKey: nextApiKey,
          hasApiKey: nextHasKey,
          localApiKey: nextLocalApiKey,
          hasLocalApiKey: nextHasLocalKey,
          baseUrl: nextBaseUrl,
          model: nextModel,
          maxQuotesPerRun: nextMaxQuotes,
          includeRawFindings: nextIncludeRaw,
        },
      };
    });
  };

  useEffect(() => {
    if (!isDirty || typeof window === 'undefined') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const totalVersionsCount = useMemo(
    () => projects.reduce((sum, p) => sum + p.versions.length, 0),
    [projects]
  );

  const estimatedStorageKb = useMemo(() => {
    try {
      const payload = JSON.stringify({ projects, settings: draft });
      return Math.max(1, Math.round(payload.length / 1024));
    } catch {
      return 42;
    }
  }, [projects, draft]);

  const handleTestConnection = async () => {
    setPingResult({ status: 'testing' });

    const currentBaseUrl =
      activeAiMode === 'local_ollama'
        ? draft.aiConfig?.baseUrl || draft.ollamaBaseUrl || 'http://localhost:11434/v1'
        : draft.aiConfig?.baseUrl ?? draft.llmBaseUrl ?? activeVendorMeta.defaultBaseUrl;
    const currentModel =
      activeAiMode === 'local_ollama'
        ? draft.aiConfig?.model || draft.llmModelName || 'qwen2.5:7b'
        : activeAiMode === 'cloud_token'
        ? draft.aiConfig?.model || draft.llmModelName || activeVendorMeta.defaultModel
        : 'signal-local-heuristic-v1';

    if (activeAiMode === 'local_ollama' && !currentBaseUrl.trim()) {
      setPingResult({
        status: 'error',
        latencyMs: 0,
        message: 'Server URL Ollama wajib diisi (contoh: http://localhost:11434/v1).',
      });
      return;
    }

    if (activeAiMode === 'cloud_token') {
      if (activeCloudVendor === 'custom' && !currentBaseUrl.trim()) {
        setPingResult({
          status: 'error',
          latencyMs: 0,
          message: 'Endpoint Base URL wajib diisi untuk Custom Endpoint.',
        });
        return;
      }
      if (
        activeCloudVendor !== 'custom' &&
        !draft.apiKey?.trim() &&
        !activeHasStoredKey
      ) {
        setPingResult({
          status: 'error',
          latencyMs: 0,
          message: `API Key ${activeVendorMeta.label} belum diisi.`,
        });
        return;
      }
    }

    try {
      const res = await apiFetch<TestLlmResponseDto>('/config/ai/test', {
        method: 'POST',
        body: JSON.stringify({
          mode: activeAiMode,
          cloudVendor: activeCloudVendor,
          apiKey: draft.apiKey,
          localApiKey: draft.localApiKey,
          baseUrl: currentBaseUrl,
          model: currentModel,
          temperature: 0.2,
          strictStructuredJson: true,
        }),
      });

      setPingResult({
        status: res.ok ? 'ok' : 'error',
        latencyMs: res.latencyMs,
        message: res.message,
      });
    } catch (err) {
      if (DATA_MODE === 'local') {
        setPingResult({
          status: 'local-fallback',
          message:
            activeAiMode === 'local_heuristic'
              ? 'AI Lokal Bawaan siap berjalan otomatis pada mode lokal.'
              : 'Mode luring aktif. Jalankan server API Signal untuk menguji koneksi ke Ollama / Cloud AI.',
        });
      } else {
        setPingResult({
          status: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Gagal menghubungi endpoint /api/v1/config/ai/test.',
        });
      }
    }
  };

  const handleFetchModels = async () => {
    const currentBaseUrl =
      activeAiMode === 'local_ollama'
        ? draft.aiConfig?.baseUrl || draft.ollamaBaseUrl || 'http://localhost:11434/v1'
        : draft.aiConfig?.baseUrl ?? draft.llmBaseUrl ?? activeVendorMeta.defaultBaseUrl;

    if (activeAiMode === 'local_ollama' && !currentBaseUrl.trim()) {
      setModelsStatus({
        state: 'error',
        message: 'Isi Server URL Ollama terlebih dahulu.',
      });
      return;
    }

    if (activeAiMode === 'cloud_token') {
      if (activeCloudVendor === 'custom' && !currentBaseUrl.trim()) {
        setModelsStatus({
          state: 'error',
          message: 'Isi Endpoint Base URL terlebih dahulu untuk mengambil daftar model.',
        });
        return;
      }
      if (
        activeCloudVendor !== 'custom' &&
        activeCloudVendor !== 'openrouter' &&
        !draft.apiKey?.trim() &&
        !activeHasStoredKey
      ) {
        setModelsStatus({
          state: 'error',
          message: `Isi API Key ${activeVendorMeta.label} terlebih dahulu.`,
        });
        return;
      }
    }

    setModelsStatus({ state: 'loading' });
    try {
      const res = await apiFetch<ListLlmModelsResponseDto>(
        '/settings/llm-models',
        {
          method: 'POST',
          body: JSON.stringify({
            mode: activeAiMode,
            cloudVendor: activeCloudVendor,
            apiKey: draft.apiKey,
            localApiKey: draft.localApiKey,
            baseUrl: currentBaseUrl,
          }),
        }
      );

      if (res.ok && res.models.length > 0) {
        setAvailableModels(res.models);
        setManualModelMode(false);
        setModelsStatus({
          state: 'ok',
          message: res.message || `${res.models.length} model tersedia.`,
        });
      } else {
        setAvailableModels([]);
        setModelsStatus({
          state: 'error',
          message: res.message || 'Tidak ada model ditemukan dari endpoint.',
        });
      }
    } catch (err) {
      setModelsStatus({
        state: 'error',
        message:
          DATA_MODE === 'local'
            ? 'Mode luring aktif. Jalankan server API Signal untuk mengambil daftar model.'
            : err instanceof Error
            ? err.message
            : 'Gagal mengambil daftar model dari server.',
      });
    }
  };

  const handleExportBackup = () => {
    const backupPayload = {
      exportedAt: new Date().toISOString(),
      app: 'Signal UXR Workspace v2.1',
      settings: draft,
      projects,
    };
    const blob = new Blob([JSON.stringify(backupPayload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `signal-uxr-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportFeedback(null);
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as {
        exportedAt?: unknown;
        projects?: unknown;
        settings?: unknown;
      };

      const isValidProjects =
        parsed &&
        typeof parsed === 'object' &&
        Array.isArray(parsed.projects) &&
        parsed.projects.length > 0 &&
        parsed.projects.every(
          (p) =>
            p &&
            typeof p === 'object' &&
            typeof (p as Project).name === 'string' &&
            (p as Project).name.trim().length > 0 &&
            Array.isArray((p as Project).versions)
        );

      if (!isValidProjects) {
        setImportFeedback({
          type: 'error',
          message:
            'Format file JSON tidak valid. Pastikan file berasal dari Ekspor Cadangan Signal dan memuat daftar project beserta versinya.',
        });
        return;
      }

      const incomingProjects = parsed.projects as Project[];
      const versionCount = incomingProjects.reduce(
        (sum, p) => sum + (Array.isArray(p.versions) ? p.versions.length : 0),
        0
      );
      const hasSettings =
        parsed.settings !== null &&
        typeof parsed.settings === 'object' &&
        !Array.isArray(parsed.settings);
      const mergedSettings = hasSettings
        ? {
            ...DEFAULT_SETTINGS,
            ...(parsed.settings as Partial<WorkspaceSettings>),
          }
        : undefined;

      setRestoreSettingsOnImport(hasSettings);
      setPendingImportBackup({
        fileName: file.name,
        exportedAt:
          typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
        versionCount,
        hasSettings,
        projects: incomingProjects,
        settings: mergedSettings,
      });
    } catch {
      setImportFeedback({
        type: 'error',
        message: 'Gagal membaca file JSON. Pastikan file valid dan tidak rusak.',
      });
    }
  };

  const dirtySections = useMemo<Record<SettingsSectionId, boolean>>(() => {
    return {
      'ai-engine':
        draft.strictZeroAI !== normalizedOriginal.strictZeroAI ||
        draft.aiProviderMode !== normalizedOriginal.aiProviderMode ||
        draft.cloudAiVendor !== normalizedOriginal.cloudAiVendor ||
        draft.aiMaxQuotesPerRun !== normalizedOriginal.aiMaxQuotesPerRun ||
        draft.aiIncludeRawFindings !== normalizedOriginal.aiIncludeRawFindings ||
        draft.apiKey !== normalizedOriginal.apiKey ||
        (draft.localApiKey || '') !== (normalizedOriginal.localApiKey || '') ||
        draft.ollamaBaseUrl !== normalizedOriginal.ollamaBaseUrl ||
        (draft.llmBaseUrl || '') !== (normalizedOriginal.llmBaseUrl || '') ||
        (draft.llmModelName || '') !== (normalizedOriginal.llmModelName || '') ||
        draft.synthesisLanguage !== normalizedOriginal.synthesisLanguage,
      'scraping-worker':
        JSON.stringify(draft.enabledSources) !==
          JSON.stringify(settings.enabledSources) ||
        JSON.stringify(draft.sessionCookies || {}) !==
          JSON.stringify(settings.sessionCookies || {}) ||
        draft.maxItemsPerScrape !== settings.maxItemsPerScrape ||
        draft.requestDelayMs !== settings.requestDelayMs ||
        draft.maxRetries !== settings.maxRetries ||
        draft.proxyEndpoint !== settings.proxyEndpoint ||
        draft.rotateUserAgent !== settings.rotateUserAgent ||
        draft.schedulerTimezone !== settings.schedulerTimezone ||
        draft.schedulerDefaultTime !== settings.schedulerDefaultTime,
      'methodology-pdf':
        draft.separateJournalFromEmpathy !==
          settings.separateJournalFromEmpathy ||
        draft.autoHighlightKeywords !== settings.autoHighlightKeywords,
      'workspace-data': false,
    };
  }, [draft, settings]);

  const handleSelectTab = (id: SettingsSectionId) => {
    setActiveSection(id);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeEndpointValue = draft.llmBaseUrl || '';

  const handleEndpointChange = (value: string) => {
    setPingResult({ status: 'idle' });
    setAvailableModels([]);
    setModelsStatus({ state: 'idle' });
    setDraft((p) => ({ ...p, llmBaseUrl: value }));
  };

  return (
    <div
      ref={scrollContainerRef}
      className="h-full overflow-y-auto bg-[#F4EFE2]"
    >
      {/* Top Clean Header */}
      <div className="sticky top-0 z-20 bg-[#EFE9DA]/95 backdrop-blur border-b border-[#DFD7C5]">
        <div className="max-w-6xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F4EFE2] border border-[#DFD7C5] font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#121224]">
              <Sliders className="w-3 h-3 text-[#1D28F2]" />
              Konfigurasi Sistem
            </span>
            <h1 className="disp text-xl font-bold tracking-tight text-[#121224]">
              Pengaturan Workspace
            </h1>
            <p className="text-xs text-[#5B5A6E]">
              Kelola koneksi AI, sumber data, dan aturan metodologi riset.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isDirty && (
              <button
                type="button"
                onClick={() => {
                  setDraft(settings);
                  setPingResult({ status: 'idle' });
                }}
                className="px-3.5 py-2 rounded-xl bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
              >
                Batalkan
              </button>
            )}
            <button
              type="button"
              disabled={!isDirty || isSaving}
              onClick={() => onSaveSettings(draft)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] disabled:bg-[#F4EFE2] disabled:text-[#5B5A6E] disabled:border-[#DFD7C5] text-white text-xs font-semibold border border-transparent transition-all cursor-pointer disabled:cursor-not-allowed"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Perubahan</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Spacious Single-Column + Top Horizontal Tab Layout */}
      <div className="max-w-5xl mx-auto px-6 py-6 pb-12 space-y-5">
        {/* Horizontal Tab Navigation + Inline Status Pill */}
        <div className="bg-[#FCFBF7] rounded-2xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <nav
            aria-label="Kategori Pengaturan"
            className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0"
          >
            {SECTIONS.map((sec) => {
              const Icon = sec.icon;
              const active = activeSection === sec.id;
              const sectionDirty = dirtySections[sec.id];
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => handleSelectTab(sec.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#1D28F2] text-white shadow-xs'
                      : 'text-[#4A4754] hover:text-[#121224] hover:bg-[#F4EFE2]'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 ${
                      active ? 'text-white' : 'text-[#5B5A6E]'
                    }`}
                  />
                  <span>{sec.label}</span>
                  {!active && sectionDirty && (
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0 bg-amber-500/80"
                      title="Belum disimpan"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Main Settings Cards Container */}
        <div className="min-w-0">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeSection}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-5"
            >
              {/* ========================================================= */}
              {/* SECTION 1: AI ENGINE & MODEL ROUTING                      */}
              {/* ========================================================= */}
              {activeSection === 'ai-engine' && (
                <section className="bg-[#FCFBF7] rounded-2xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-6 space-y-6">
                  <div className="border-b border-[#DFD7C5] pb-3.5">
                    <h2 className="text-sm font-bold text-[#121224]">
                      Mesin AI &amp; Analisis Otomatis
                    </h2>
                    <p className="text-xs text-[#5B5A6E] mt-0.5">
                      Pilih mesin AI untuk Auto-Isi Empathy Map, AI Synthesis, dan diskusi Human Talk.
                    </p>
                  </div>

                  {/* 1. Pemilih 3 Mode Mesin AI */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-[#121224]">
                      Mode Mesin AI
                    </label>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {(
                        [
                          {
                            id: 'local_heuristic' as AiProviderMode,
                            title: 'AI Lokal Bawaan',
                            badge: 'Gratis · Tanpa Token',
                            badgeCls:
                              'bg-emerald-50 border-emerald-200 text-emerald-800',
                            desc: 'Klasifikasi aturan bahasa Indonesia secara instan tanpa API Key.',
                          },
                          {
                            id: 'local_ollama' as AiProviderMode,
                            title: 'AI Lokal (Ollama)',
                            badge: 'Self-Hosted',
                            badgeCls:
                              'bg-[#F4EFE2] border-[#DFD7C5] text-[#4A4754]',
                            desc: 'Jalankan model open-source di perangkat atau server sendiri.',
                          },
                          {
                            id: 'cloud_token' as AiProviderMode,
                            title: 'AI Token (Cloud API)',
                            badge: 'Akurasi Tertinggi',
                            badgeCls:
                              'bg-[#EEF0FF] border-[#CFD6FF] text-[#1D28F2]',
                            desc: 'Gunakan Gemini, OpenAI, Claude, OpenRouter, atau endpoint kustom.',
                          },
                        ] as const
                      ).map((opt) => {
                        const selected = activeAiMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setAvailableModels([]);
                              setModelsStatus({ state: 'idle' });
                              setManualModelMode(false);
                              updateAiField({ mode: opt.id });
                            }}
                            className={`text-left p-4 rounded-xl border transition-all cursor-pointer space-y-2 ${
                              selected
                                ? 'border-[#1D28F2] bg-[#EEF0FF]/70 ring-2 ring-[#1D28F2]/15'
                                : 'border-[#DFD7C5] bg-[#F4EFE2]/60 hover:bg-[#F4EFE2]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-bold text-[#121224]">
                                {opt.title}
                              </span>
                              <span
                                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                                  selected
                                    ? 'border-[#1D28F2] bg-[#1D28F2]'
                                    : 'border-[#B9B2A2] bg-[#FCFBF7]'
                                }`}
                              >
                                {selected && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-white" />
                                )}
                              </span>
                            </div>
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md border text-[10.5px] font-semibold ${opt.badgeCls}`}
                            >
                              {opt.badge}
                            </span>
                            <p className="text-[11.5px] text-[#5B5A6E] leading-relaxed">
                              {opt.desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2. Form Konfigurasi Dinamis Sesuai Mode */}
                  {activeAiMode === 'local_heuristic' && (
                    <div className="p-4 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] flex items-start gap-3">
                      <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <div className="space-y-1 text-xs">
                        <p className="font-semibold text-[#121224]">
                          Berjalan langsung di server tanpa API Key eksternal
                        </p>
                        <p className="text-[#5B5A6E] leading-relaxed">
                          Pemetaan Empathy Map dan ekstraksi sintesis menggunakan mesin klasifikasi frasa, emosi, dan aksi lokal. Seluruh data riset tetap tersimpan di workspace Anda.
                        </p>
                      </div>
                    </div>
                  )}

                  {activeAiMode === 'local_ollama' && (
                    <div className="p-4 rounded-xl bg-[#F4EFE2]/70 border border-[#DFD7C5] space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-[#121224] mb-1.5">
                            <Link2 className="w-3.5 h-3.5 text-[#5B5A6E]" />
                            <span>Server URL Ollama</span>
                          </label>
                          <input
                            type="text"
                            value={
                              draft.aiConfig?.baseUrl ??
                              draft.ollamaBaseUrl ??
                              'http://localhost:11434/v1'
                            }
                            onChange={(e) => {
                              setAvailableModels([]);
                              setModelsStatus({ state: 'idle' });
                              updateAiField({ baseUrl: e.target.value });
                            }}
                            placeholder="http://localhost:11434/v1"
                            className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                          />
                          <p className="text-[11px] text-[#5B5A6E] mt-1">
                            Endpoint OpenAI-compatible Ollama lokal, vLLM, LiteLLM, atau VPS.
                          </p>
                        </div>

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <label className="block text-xs font-semibold text-[#121224]">
                              Nama Model
                            </label>
                            {availableModels.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setManualModelMode((v) => !v)}
                                className="text-[11px] font-semibold text-[#1D28F2] hover:underline cursor-pointer"
                              >
                                {manualModelMode ? 'Pilih dari daftar' : 'Ketik manual'}
                              </button>
                            )}
                          </div>
                          <div className="flex gap-2">
                            {availableModels.length > 0 && !manualModelMode ? (
                              <div className="relative flex-1 min-w-0">
                                <select
                                  value={
                                    draft.aiConfig?.model ??
                                    draft.llmModelName ??
                                    'qwen2.5:7b'
                                  }
                                  onChange={(e) =>
                                    updateAiField({ model: e.target.value })
                                  }
                                  className="w-full appearance-none px-3.5 py-2.5 pr-10 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none cursor-pointer"
                                >
                                  {availableModels.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.id}
                                    </option>
                                  ))}
                                </select>
                                <ChevronDown
                                  aria-hidden="true"
                                  className="w-4 h-4 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#6B645C]"
                                />
                              </div>
                            ) : (
                              <input
                                type="text"
                                value={
                                  draft.aiConfig?.model ??
                                  draft.llmModelName ??
                                  'qwen2.5:7b'
                                }
                                onChange={(e) =>
                                  updateAiField({ model: e.target.value })
                                }
                                placeholder="qwen2.5:7b"
                                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                              />
                            )}
                            <button
                              type="button"
                              onClick={handleFetchModels}
                              disabled={modelsStatus.state === 'loading'}
                              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-semibold text-[#121224] shrink-0 cursor-pointer transition-colors disabled:opacity-60"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 text-[#5B5A6E] ${
                                  modelsStatus.state === 'loading'
                                    ? 'animate-spin text-[#1D28F2]'
                                    : ''
                                }`}
                              />
                              <span>Muat Model</span>
                            </button>
                          </div>
                          {modelsStatus.state !== 'idle' && modelsStatus.message && (
                            <p
                              className={`text-[11px] font-medium mt-1 ${
                                modelsStatus.state === 'error'
                                  ? 'text-rose-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {modelsStatus.message}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="max-w-md">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-[#121224]">
                            <KeyRound className="w-3.5 h-3.5 text-[#5B5A6E]" />
                            <span>API Key (Opsional)</span>
                          </label>
                          {activeHasStoredLocalKey && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10.5px] font-semibold text-emerald-800">
                              <CheckCircle2 className="w-3 h-3" />
                              Tersimpan
                            </span>
                          )}
                        </div>
                        <div className="relative">
                          <input
                            type={showLocalApiKey ? 'text' : 'password'}
                            value={draft.localApiKey || ''}
                            onChange={(e) =>
                              updateAiField({ localApiKey: e.target.value })
                            }
                            placeholder="Kosongkan jika tanpa autentikasi, atau isi token Bearer..."
                            className="w-full px-3.5 py-2.5 pr-9 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowLocalApiKey((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                            aria-label="Tampilkan atau sembunyikan API key lokal"
                          >
                            {showLocalApiKey ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        <p className="text-[11px] text-[#5B5A6E] mt-1">
                          Diperlukan jika endpoint self-hosted (proxy Ollama, LiteLLM, vLLM, atau gateway OpenCode) memakai token Bearer.
                        </p>
                      </div>
                    </div>
                  )}

                  {activeAiMode === 'cloud_token' && (
                    <div className="p-4 rounded-xl bg-[#F4EFE2]/70 border border-[#DFD7C5] space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                            Penyedia AI
                          </label>
                          <div className="relative">
                            <select
                              value={activeCloudVendor}
                              onChange={(e) => {
                                setAvailableModels([]);
                                setModelsStatus({ state: 'idle' });
                                setManualModelMode(false);
                                updateAiField({
                                  cloudVendor: e.target.value as CloudAiVendor,
                                });
                              }}
                              className="w-full appearance-none px-3.5 py-2.5 pr-10 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-medium text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none cursor-pointer"
                            >
                              {CLOUD_AI_VENDOR_OPTIONS.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.label}
                                </option>
                              ))}
                            </select>
                            <ChevronDown
                              aria-hidden="true"
                              className="w-4 h-4 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#6B645C]"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <label className="block text-xs font-semibold text-[#121224]">
                              Model
                            </label>
                            <button
                              type="button"
                              onClick={() => setManualModelMode((v) => !v)}
                              className="text-[11px] font-semibold text-[#1D28F2] hover:underline cursor-pointer"
                            >
                              {manualModelMode ? 'Pilih rekomendasi' : 'Ketik manual'}
                            </button>
                          </div>
                          <div className="flex gap-2">
                            {!manualModelMode ? (
                              <div className="relative flex-1 min-w-0">
                                <select
                                  value={
                                    draft.aiConfig?.model ??
                                    draft.llmModelName ??
                                    activeVendorMeta.defaultModel
                                  }
                                  onChange={(e) =>
                                    updateAiField({ model: e.target.value })
                                  }
                                  className="w-full appearance-none px-3.5 py-2.5 pr-10 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none cursor-pointer"
                                >
                                  {(availableModels.length > 0
                                    ? availableModels.map((m) => m.id)
                                    : activeVendorMeta.recommendedModels
                                  ).map((modelId) => (
                                    <option key={modelId} value={modelId}>
                                      {modelId}
                                    </option>
                                  ))}
                                  {(draft.aiConfig?.model || draft.llmModelName) &&
                                    !(
                                      availableModels.length > 0
                                        ? availableModels.map((m) => m.id)
                                        : activeVendorMeta.recommendedModels
                                    ).includes(
                                      draft.aiConfig?.model ||
                                        draft.llmModelName ||
                                        ''
                                    ) && (
                                      <option
                                        value={
                                          draft.aiConfig?.model ||
                                          draft.llmModelName ||
                                          ''
                                        }
                                      >
                                        {draft.aiConfig?.model ||
                                          draft.llmModelName}
                                      </option>
                                    )}
                                </select>
                                <ChevronDown
                                  aria-hidden="true"
                                  className="w-4 h-4 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#6B645C]"
                                />
                              </div>
                            ) : (
                              <input
                                type="text"
                                value={
                                  draft.aiConfig?.model ??
                                  draft.llmModelName ??
                                  activeVendorMeta.defaultModel
                                }
                                onChange={(e) =>
                                  updateAiField({ model: e.target.value })
                                }
                                placeholder={
                                  DEFAULT_MODEL_HINTS[activeCloudVendor] ||
                                  activeVendorMeta.defaultModel
                                }
                                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                              />
                            )}
                            <button
                              type="button"
                              onClick={handleFetchModels}
                              disabled={modelsStatus.state === 'loading'}
                              title="Muat daftar model langsung dari penyedia"
                              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-semibold text-[#121224] shrink-0 cursor-pointer transition-colors disabled:opacity-60"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 text-[#5B5A6E] ${
                                  modelsStatus.state === 'loading'
                                    ? 'animate-spin text-[#1D28F2]'
                                    : ''
                                }`}
                              />
                              <span className="hidden sm:inline">Muat</span>
                            </button>
                          </div>
                          {modelsStatus.state !== 'idle' &&
                            modelsStatus.message && (
                              <p
                                className={`text-[11px] font-medium mt-1 ${
                                  modelsStatus.state === 'error'
                                    ? 'text-rose-700'
                                    : 'text-emerald-700'
                                }`}
                              >
                                {modelsStatus.message}
                              </p>
                            )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#121224]">
                              <KeyRound className="w-3.5 h-3.5 text-[#5B5A6E]" />
                              <span>API Key</span>
                            </label>
                            {activeHasStoredKey && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10.5px] font-semibold text-emerald-800">
                                <CheckCircle2 className="w-3 h-3" />
                                Tersimpan
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <input
                              type={showApiKey ? 'text' : 'password'}
                              value={draft.apiKey}
                              onChange={(e) =>
                                updateAiField({ apiKey: e.target.value })
                              }
                              placeholder={activeVendorMeta.keyPlaceholder}
                              className="w-full px-3.5 py-2.5 pr-9 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setShowApiKey((v) => !v)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                              aria-label="Tampilkan atau sembunyikan API key"
                            >
                              {showApiKey ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                          <p className="text-[11px] text-[#5B5A6E] mt-1">
                            Terenkripsi di server. Biarkan apa adanya jika tidak ingin mengubah kunci.
                          </p>
                        </div>

                        {activeCloudVendor === 'custom' || showCustomCloudUrl ? (
                          <div>
                            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#121224] mb-1.5">
                              <Link2 className="w-3.5 h-3.5 text-[#5B5A6E]" />
                              <span>
                                Endpoint Base URL{' '}
                                {activeCloudVendor === 'custom' && (
                                  <span className="text-rose-600">*</span>
                                )}
                              </span>
                            </label>
                            <input
                              type="text"
                              value={
                                draft.aiConfig?.baseUrl ??
                                draft.llmBaseUrl ??
                                activeVendorMeta.defaultBaseUrl
                              }
                              onChange={(e) =>
                                updateAiField({ baseUrl: e.target.value })
                              }
                              placeholder={
                                activeVendorMeta.defaultBaseUrl ||
                                'https://api.groq.com/openai/v1'
                              }
                              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                            />
                            <p className="text-[11px] text-[#5B5A6E] mt-1">
                              URL dasar hingga /v1 (OpenAI-compatible).
                            </p>
                          </div>
                        ) : (
                          <div className="pt-6">
                            <button
                              type="button"
                              onClick={() => setShowCustomCloudUrl(true)}
                              className="text-[11.5px] font-semibold text-[#1D28F2] hover:underline cursor-pointer"
                            >
                              + Atur Endpoint Base URL Kustom (Opsional)
                            </button>
                            <p className="text-[11px] text-[#5B5A6E] mt-1">
                              Default memakai endpoint resmi {activeVendorMeta.label}.
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 3. Kontrol Sumber & Batas Analisis */}
                  <div className="pt-4 border-t border-[#DFD7C5] grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                        Sumber Data Analisis
                      </label>
                      <div className="grid grid-cols-1 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateAiField({ includeRawFindings: false })
                          }
                          className={`px-3 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer ${
                            !activeIncludeRaw
                              ? 'border-[#1D28F2] bg-[#EEF0FF] text-[#1D28F2] font-semibold'
                              : 'border-[#DFD7C5] bg-[#FCFBF7] text-[#4A4754] hover:bg-[#F4EFE2]'
                          }`}
                        >
                          Temuan Valid saja
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateAiField({ includeRawFindings: true })
                          }
                          className={`px-3 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer ${
                            activeIncludeRaw
                              ? 'border-[#1D28F2] bg-[#EEF0FF] text-[#1D28F2] font-semibold'
                              : 'border-[#DFD7C5] bg-[#FCFBF7] text-[#4A4754] hover:bg-[#F4EFE2]'
                          }`}
                        >
                          Valid + Raw jika Valid kosong
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                        Batas Kutipan per Proses
                      </label>
                      <div className="inline-flex rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] p-1 gap-1">
                        {([50, 100, 200] as const).map((limitVal) => (
                          <button
                            key={limitVal}
                            type="button"
                            onClick={() =>
                              updateAiField({ maxQuotesPerRun: limitVal })
                            }
                            className={`px-3.5 py-1.5 rounded-lg font-mono text-xs font-semibold transition-colors cursor-pointer ${
                              activeMaxQuotes === limitVal
                                ? 'bg-[#1D28F2] text-white'
                                : 'text-[#4A4754] hover:text-[#121224] hover:bg-[#EFE9DA]'
                            }`}
                          >
                            {limitVal}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-[#5B5A6E] mt-1.5">
                        Maksimal kutipan yang diproses dalam satu klik analisis.
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                        Bahasa Output Sintesis
                      </label>
                      <div className="relative">
                        <select
                          value={draft.synthesisLanguage}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              synthesisLanguage: e.target.value as 'id' | 'en',
                            }))
                          }
                          className="w-full appearance-none px-3.5 py-2.5 pr-10 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-medium text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none cursor-pointer"
                        >
                          <option value="id">Bahasa Indonesia</option>
                          <option value="en">English</option>
                        </select>
                        <ChevronDown
                          aria-hidden="true"
                          className="w-4 h-4 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#6B645C]"
                        />
                      </div>
                      <p className="text-[11px] text-[#5B5A6E] mt-1.5">
                        Sitasi <code className="font-mono text-[#121224]">FND-xxx</code> ditautkan otomatis.
                      </p>
                    </div>
                  </div>

                  {/* Feedback Hasil Uji Koneksi */}
                  {pingResult.status === 'ok' && (
                    <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                      <span className="inline-flex items-center gap-2 font-medium">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Terhubung · {pingResult.message}</span>
                      </span>
                      {pingResult.latencyMs !== undefined && (
                        <span className="font-mono font-bold">
                          {pingResult.latencyMs} ms
                        </span>
                      )}
                    </div>
                  )}

                  {pingResult.status === 'error' && (
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                      <span className="inline-flex items-center gap-2 font-medium">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>Gagal · {pingResult.message}</span>
                      </span>
                      {Boolean(pingResult.latencyMs) && (
                        <span className="font-mono font-bold shrink-0">
                          {pingResult.latencyMs} ms
                        </span>
                      )}
                    </div>
                  )}

                  {pingResult.status === 'local-fallback' && (
                    <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>{pingResult.message}</span>
                    </div>
                  )}

                  {/* 4. Baris Aksi & Uji Koneksi */}
                  <div className="pt-4 border-t border-[#DFD7C5] flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={handleTestConnection}
                      disabled={pingResult.status === 'testing'}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#D5CCB8] text-xs font-semibold text-[#121224] cursor-pointer transition-colors disabled:opacity-60"
                    >
                      <Wifi className="w-3.5 h-3.5 text-[#1D28F2]" />
                      <span>
                        {pingResult.status === 'testing'
                          ? 'Menguji Koneksi...'
                          : 'Uji Koneksi AI'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => onSaveSettings(draft)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold cursor-pointer transition-colors disabled:opacity-60"
                    >
                      {isSaving ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Menyimpan...</span>
                        </>
                      ) : (
                        <>
                          <Save className="w-3.5 h-3.5" />
                          <span>Simpan Pengaturan AI</span>
                        </>
                      )}
                    </button>
                  </div>
                </section>
              )}

              {/* ========================================================= */}
              {/* SECTION 2: SCRAPING, SUMBER INTAKE & WORKER               */}
              {/* ========================================================= */}
              {activeSection === 'scraping-worker' && (
                <>
                  <section className="bg-[#FCFBF7] rounded-2xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-6 space-y-4">
                    <div className="border-b border-[#DFD7C5] pb-3.5">
                      <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                        <Globe className="w-4 h-4 text-[#1D28F2]" />
                        <span>Sumber Data &amp; Platform</span>
                      </h2>
                      <p className="text-xs text-[#5B5A6E] mt-0.5">
                        Aktifkan atau nonaktifkan platform penarikan data untuk riset.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(
                        [
                          {
                            key: 'playStore',
                            label: 'Google Play Store',
                            source: 'Play Store' as SourcePlatform,
                            route: 'Publik',
                            ready: true,
                          },
                          {
                            key: 'openAlex',
                            label: 'Jurnal Ilmiah OpenAlex',
                            source: 'Jurnal (OpenAlex)' as SourcePlatform,
                            route: 'Publik',
                            ready: true,
                          },
                          {
                            key: 'twitter',
                            label: 'X / Twitter',
                            source: 'X / Twitter' as SourcePlatform,
                            route: draft.sessionCookies?.twitter
                              ? 'Terhubung'
                              : 'Perlu Login',
                            ready: Boolean(draft.sessionCookies?.twitter),
                          },
                          {
                            key: 'instagram',
                            label: 'Instagram',
                            source: 'Instagram' as SourcePlatform,
                            route: draft.sessionCookies?.instagram
                              ? 'Terhubung'
                              : 'Perlu Login',
                            ready: Boolean(draft.sessionCookies?.instagram),
                          },
                          {
                            key: 'tiktok',
                            label: 'TikTok',
                            source: 'TikTok' as SourcePlatform,
                            route: draft.sessionCookies?.tiktok
                              ? 'Terhubung'
                              : 'Perlu Login',
                            ready: Boolean(draft.sessionCookies?.tiktok),
                          },
                          {
                            key: 'threads',
                            label: 'Threads',
                            source: 'Threads' as SourcePlatform,
                            route: draft.sessionCookies?.threads
                              ? 'Terhubung'
                              : 'Perlu Login',
                            ready: Boolean(draft.sessionCookies?.threads),
                          },
                          {
                            key: 'facebook',
                            label: 'Facebook',
                            source: 'Facebook' as SourcePlatform,
                            route: draft.sessionCookies?.facebook
                              ? 'Terhubung'
                              : 'Perlu Login',
                            ready: Boolean(draft.sessionCookies?.facebook),
                          },
                        ] as const
                      ).map((src) => {
                        const enabled = draft.enabledSources[src.key] !== false;
                        return (
                          <div
                            key={src.key}
                            className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[#DFD7C5] bg-[#F4EFE2]"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-[#FCFBF7] border border-[#DFD7C5] flex items-center justify-center shrink-0">
                                <SourceIcon source={src.source} className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#121224] truncate">
                                  {src.label}
                                </p>
                                <span
                                  className={`inline-block mt-1 font-mono text-[10px] px-2 py-0.5 rounded-md border ${
                                    src.ready
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                      : 'bg-[#FBF8F0] border-[#DFD7C5] text-[#5B5A6E]'
                                  }`}
                                >
                                  {src.route}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={enabled}
                              onClick={() =>
                                setDraft((p) => ({
                                  ...p,
                                  enabledSources: {
                                    ...p.enabledSources,
                                    [src.key]: !enabled,
                                  },
                                }))
                              }
                              className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                                enabled ? 'bg-[#1D28F2]' : 'bg-[#D5CBB8]'
                              }`}
                            >
                              <span
                                className={`inline-block h-5 w-5 rounded-full bg-[#FCFBF7] shadow transform transition-transform ${
                                  enabled ? 'translate-x-5' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <section className="bg-[#FCFBF7] rounded-2xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-6 space-y-4">
                    <div className="border-b border-[#DFD7C5] pb-3.5">
                      <h3 className="text-sm font-bold text-[#121224]">
                        Koneksi Akun Media Sosial
                      </h3>
                      <p className="text-xs text-[#5B5A6E] mt-0.5">
                        Diperlukan untuk menarik diskusi dan komentar dari X, Instagram, TikTok, Threads, dan Facebook.
                      </p>
                    </div>

                    <div className="space-y-3">
                      {(
                        [
                          {
                            key: 'twitter' as SocialPlatformKey,
                            label: 'X / Twitter',
                            source: 'X / Twitter' as SourcePlatform,
                          },
                          {
                            key: 'instagram' as SocialPlatformKey,
                            label: 'Instagram',
                            source: 'Instagram' as SourcePlatform,
                          },
                          {
                            key: 'tiktok' as SocialPlatformKey,
                            label: 'TikTok',
                            source: 'TikTok' as SourcePlatform,
                          },
                          {
                            key: 'threads' as SocialPlatformKey,
                            label: 'Threads',
                            source: 'Threads' as SourcePlatform,
                          },
                          {
                            key: 'facebook' as SocialPlatformKey,
                            label: 'Facebook',
                            source: 'Facebook' as SourcePlatform,
                          },
                        ] as const
                      ).map((card) => {
                        const platformAccounts = socialAccounts.filter(
                          (acc) => acc.platform === card.key
                        );
                        const activeCount = platformAccounts.filter(
                          (acc) =>
                            acc.active &&
                            acc.status === 'active' &&
                            acc.hasSession
                        ).length;
                        const hasLegacySession = Boolean(
                          draft.sessionCookies?.[card.key]?.trim()
                        );
                        const hasAnyRegistered =
                          (DATA_MODE === 'api' && platformAccounts.length > 0) ||
                          hasLegacySession;
                        const resolvedActiveCount =
                          DATA_MODE === 'api' && platformAccounts.length > 0
                            ? activeCount
                            : hasLegacySession
                            ? 1
                            : 0;
                        const loadingState = socialActionLoading[card.key];
                        const feedbackState = socialCardStatus[card.key];

                        const statusMeta = (
                          acc: SocialScraperAccountDto
                        ): {
                          label: string;
                          cls: string;
                        } => {
                          if (!acc.active || acc.status === 'disabled') {
                            return {
                              label: 'Nonaktif',
                              cls: 'bg-[#EAE3D2] border-[#D5CBB8] text-[#6B645C]',
                            };
                          }
                          if (acc.status === 'active' && acc.hasSession) {
                            return {
                              label: 'Aktif',
                              cls: 'bg-emerald-50 border-emerald-200 text-emerald-700',
                            };
                          }
                          if (acc.status === 'rate_limited') {
                            return {
                              label: 'Dibatasi',
                              cls: 'bg-amber-50 border-amber-200 text-amber-700',
                            };
                          }
                          return {
                            label: 'Perlu Login',
                            cls: 'bg-rose-50 border-rose-200 text-rose-700',
                          };
                        };

                        return (
                          <div
                            key={card.key}
                            className="p-4 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] flex items-center justify-center shrink-0">
                                  <SourceIcon source={card.source} className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                  <p className="font-semibold text-sm text-[#121224] truncate">
                                    {card.label}
                                  </p>
                                  <p
                                    className={`text-xs truncate ${
                                      resolvedActiveCount > 0
                                        ? 'text-emerald-700 font-medium'
                                        : 'text-[#6B645C]'
                                    }`}
                                  >
                                    {hasAnyRegistered
                                      ? `${resolvedActiveCount} akun aktif`
                                      : 'Belum terhubung'}
                                  </p>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  setSocialCardStatus((prev) => ({
                                    ...prev,
                                    [card.key]: null,
                                  }));
                                  setSocialConnectTarget({
                                    platform: card.key,
                                  });
                                }}
                                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-xl transition-colors cursor-pointer shrink-0 ${
                                  hasAnyRegistered
                                    ? 'border border-[#D5CBB8] bg-[#FCFBF7] hover:border-[#1D28F2] text-[#121224]'
                                    : 'bg-[#1D28F2] hover:bg-[#1620C9] text-white'
                                }`}
                              >
                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Hubungkan Akun</span>
                              </button>
                            </div>

                            {feedbackState && (
                              <div
                                className={`mt-3 px-3 py-2 rounded-lg border text-[11px] leading-snug flex items-center justify-between gap-2 ${
                                  feedbackState.ok
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                    : 'bg-rose-50 border-rose-200 text-rose-900'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {feedbackState.ok ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  ) : (
                                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                  )}
                                  <span className="truncate">{feedbackState.message}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSocialCardStatus((prev) => ({
                                      ...prev,
                                      [card.key]: null,
                                    }))
                                  }
                                  aria-label="Tutup pemberitahuan"
                                  className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            )}

                            {DATA_MODE === 'api' && platformAccounts.length > 0 ? (
                              <div
                                className={`mt-3 pt-3 border-t border-[#E6DEC8] space-y-2 ${
                                  platformAccounts.length > 3
                                    ? 'max-h-[220px] overflow-y-auto pr-1'
                                    : ''
                                }`}
                              >
                                {platformAccounts.map((acc) => {
                                  const badge = statusMeta(acc);
                                  const rowLoading = socialActionLoading[acc.id];
                                  const isEditingThis = editingAccountId === acc.id;

                                  const submitRename = async () => {
                                    const nextLabel = editingAccountLabel
                                      .trim()
                                      .replace(/\s+/g, ' ');
                                    if (!nextLabel || nextLabel === acc.label) {
                                      setEditingAccountId(null);
                                      return;
                                    }
                                    setSocialActionLoading((p) => ({
                                      ...p,
                                      [acc.id]: 'renaming',
                                    }));
                                    setSocialCardStatus((prev) => ({
                                      ...prev,
                                      [card.key]: null,
                                    }));
                                    try {
                                      const updated =
                                        await apiFetch<SocialScraperAccountDto>(
                                          `/settings/social-accounts/${acc.id}`,
                                          {
                                            method: 'PATCH',
                                            body: JSON.stringify({
                                              label: nextLabel,
                                            }),
                                          }
                                        );
                                      setSocialAccounts((prev) =>
                                        prev.map((row) =>
                                          row.id === acc.id ? updated : row
                                        )
                                      );
                                      setEditingAccountId(null);
                                    } catch (err) {
                                      setSocialCardStatus((prev) => ({
                                        ...prev,
                                        [card.key]: {
                                          ok: false,
                                          message:
                                            err instanceof Error
                                              ? err.message
                                              : 'Gagal mengubah username akun.',
                                        },
                                      }));
                                    } finally {
                                      setSocialActionLoading((p) => ({
                                        ...p,
                                        [acc.id]: null,
                                      }));
                                    }
                                  };

                                  return (
                                    <div
                                      key={acc.id}
                                      className="flex items-center justify-between gap-3 rounded-xl bg-[#F4EFE2]/70 border border-[#E6DEC8] px-3.5 py-2.5"
                                    >
                                      <div className="min-w-0 flex-1">
                                        {isEditingThis ? (
                                          <form
                                            onSubmit={(e) => {
                                              e.preventDefault();
                                              void submitRename();
                                            }}
                                            className="flex items-center gap-1.5"
                                          >
                                            <input
                                              type="text"
                                              autoFocus
                                              disabled={rowLoading === 'renaming'}
                                              value={editingAccountLabel}
                                              onChange={(e) =>
                                                setEditingAccountLabel(e.target.value)
                                              }
                                              onKeyDown={(e) => {
                                                if (e.key === 'Escape') {
                                                  setEditingAccountId(null);
                                                }
                                              }}
                                              placeholder="@username"
                                              className="w-44 max-w-full px-2.5 py-1 rounded-lg border border-[#1D28F2] bg-[#FCFBF7] text-xs text-[#121224] focus:outline-none"
                                            />
                                            <button
                                              type="submit"
                                              disabled={
                                                rowLoading === 'renaming' ||
                                                !editingAccountLabel.trim()
                                              }
                                              className="px-2.5 py-1 rounded-lg bg-[#1D28F2] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                            >
                                              {rowLoading === 'renaming'
                                                ? '...'
                                                : 'Simpan'}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setEditingAccountId(null)}
                                              className="px-2 py-1 rounded-lg border border-[#D5CBB8] bg-[#FCFBF7] text-[11px] font-medium text-[#5B5A6E] cursor-pointer"
                                            >
                                              Batal
                                            </button>
                                          </form>
                                        ) : (
                                          <>
                                            <div className="flex items-center gap-2 min-w-0">
                                              <span className="font-medium text-xs text-[#121224] truncate">
                                                {acc.label}
                                              </span>
                                              <span
                                                className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold shrink-0 ${badge.cls}`}
                                              >
                                                {badge.label}
                                              </span>
                                            </div>
                                            {acc.lastError && (
                                              <p className="text-[11px] text-rose-700 truncate mt-0.5">
                                                {acc.lastError}
                                              </p>
                                            )}
                                          </>
                                        )}
                                      </div>

                                      <div className="flex items-center gap-2 shrink-0">
                                        <button
                                          type="button"
                                          title="Cek apakah sesi akun masih aktif"
                                          disabled={
                                            Boolean(rowLoading) || !acc.hasSession
                                          }
                                          onClick={async () => {
                                            setSocialActionLoading((p) => ({
                                              ...p,
                                              [acc.id]: 'testing',
                                            }));
                                            setSocialCardStatus((prev) => ({
                                              ...prev,
                                              [card.key]: null,
                                            }));
                                            try {
                                              const res =
                                                await apiFetch<SocialTestSessionResponseDto>(
                                                  `/settings/social-test/${card.key}?accountId=${encodeURIComponent(acc.id)}`,
                                                  { method: 'POST' }
                                                );
                                              setSocialCardStatus((prev) => ({
                                                ...prev,
                                                [card.key]: {
                                                  ok: res.ok,
                                                  message: res.message,
                                                },
                                              }));
                                              const freshAccounts =
                                                await apiFetch<
                                                  SocialScraperAccountDto[]
                                                >(
                                                  '/settings/social-accounts'
                                                ).catch(() => null);
                                              if (freshAccounts) {
                                                setSocialAccounts(freshAccounts);
                                              }
                                            } catch (err) {
                                              setSocialCardStatus((prev) => ({
                                                ...prev,
                                                [card.key]: {
                                                  ok: false,
                                                  message:
                                                    err instanceof Error
                                                      ? err.message
                                                      : 'Gagal memeriksa sesi.',
                                                },
                                              }));
                                            } finally {
                                              setSocialActionLoading((p) => ({
                                                ...p,
                                                [acc.id]: null,
                                              }));
                                            }
                                          }}
                                          className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg border border-[#D5CBB8] bg-[#FCFBF7] text-[#121224] hover:border-[#1D28F2] hover:text-[#1D28F2] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                          {rowLoading === 'testing' ? (
                                            <>
                                              <RefreshCw
                                                className="w-3.5 h-3.5 animate-spin"
                                                aria-hidden="true"
                                              />
                                              <span>Mengecek...</span>
                                            </>
                                          ) : (
                                            <>
                                              <Wifi
                                                className="w-3.5 h-3.5"
                                                aria-hidden="true"
                                              />
                                              <span>Cek Koneksi</span>
                                            </>
                                          )}
                                        </button>

                                        <button
                                          type="button"
                                          role="switch"
                                          aria-checked={acc.active}
                                          aria-label={
                                            acc.active
                                              ? `Nonaktifkan ${acc.label}`
                                              : `Aktifkan ${acc.label}`
                                          }
                                          title={
                                            acc.active
                                              ? 'Akun aktif (klik untuk jeda)'
                                              : 'Akun nonaktif (klik untuk aktifkan)'
                                          }
                                          disabled={Boolean(rowLoading)}
                                          onClick={async () => {
                                            setSocialActionLoading((p) => ({
                                              ...p,
                                              [acc.id]: 'toggling',
                                            }));
                                            try {
                                              const nextActive = !acc.active;
                                              const updated =
                                                await apiFetch<SocialScraperAccountDto>(
                                                  `/settings/social-accounts/${acc.id}`,
                                                  {
                                                    method: 'PATCH',
                                                    body: JSON.stringify({
                                                      active: nextActive,
                                                    }),
                                                  }
                                                );
                                              setSocialAccounts((prev) =>
                                                prev.map((row) =>
                                                  row.id === acc.id
                                                    ? updated
                                                    : row
                                                )
                                              );
                                              const latest =
                                                await apiFetch<WorkspaceSettings>(
                                                  '/settings'
                                                ).catch(() => null);
                                              if (latest) {
                                                setDraft(latest);
                                                onSyncSavedSettings?.(latest);
                                              }
                                            } catch (err) {
                                              setSocialCardStatus((prev) => ({
                                                ...prev,
                                                [card.key]: {
                                                  ok: false,
                                                  message:
                                                    err instanceof Error
                                                      ? err.message
                                                      : 'Gagal memperbarui status akun.',
                                                },
                                              }));
                                            } finally {
                                              setSocialActionLoading((p) => ({
                                                ...p,
                                                [acc.id]: null,
                                              }));
                                            }
                                          }}
                                          className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer disabled:opacity-50 ${
                                            acc.active
                                              ? 'bg-[#1D28F2]'
                                              : 'bg-[#D5CBB8]'
                                          }`}
                                        >
                                          <span
                                            className={`inline-block h-4 w-4 rounded-full bg-[#FCFBF7] shadow transform transition-transform ${
                                              acc.active
                                                ? 'translate-x-4'
                                                : 'translate-x-0'
                                            }`}
                                          />
                                        </button>

                                        <AccountRowActionMenu
                                          disabled={Boolean(rowLoading)}
                                          onEditUsername={() => {
                                            setEditingAccountId(acc.id);
                                            setEditingAccountLabel(acc.label);
                                          }}
                                          reloginLabel={
                                            acc.hasSession
                                              ? 'Login Ulang'
                                              : 'Hubungkan'
                                          }
                                          deleteLabel="Hapus"
                                          onRelogin={() => {
                                            setSocialCardStatus((prev) => ({
                                              ...prev,
                                              [card.key]: null,
                                            }));
                                            setSocialConnectTarget({
                                              platform: card.key,
                                              accountId: acc.id,
                                              label: acc.label,
                                            });
                                          }}
                                          onDelete={async () => {
                                            setSocialActionLoading((p) => ({
                                              ...p,
                                              [acc.id]: 'disconnecting',
                                            }));
                                            setSocialCardStatus((prev) => ({
                                              ...prev,
                                              [card.key]: null,
                                            }));
                                            try {
                                              await apiFetch(
                                                `/settings/social-accounts/${acc.id}`,
                                                { method: 'DELETE' }
                                              );
                                              setSocialAccounts((prev) =>
                                                prev.filter(
                                                  (row) => row.id !== acc.id
                                                )
                                              );
                                              const latest =
                                                await apiFetch<WorkspaceSettings>(
                                                  '/settings'
                                                ).catch(() => null);
                                              if (latest) {
                                                setDraft(latest);
                                                onSyncSavedSettings?.(latest);
                                              }
                                            } catch (err) {
                                              setSocialCardStatus((prev) => ({
                                                ...prev,
                                                [card.key]: {
                                                  ok: false,
                                                  message:
                                                    err instanceof Error
                                                      ? err.message
                                                      : 'Gagal menghapus akun.',
                                                },
                                              }));
                                            } finally {
                                              setSocialActionLoading((p) => ({
                                                ...p,
                                                [acc.id]: null,
                                              }));
                                            }
                                          }}
                                        />
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : hasLegacySession ? (
                              <div className="mt-3 pt-3 border-t border-[#E6DEC8] space-y-2">
                                <div className="flex items-center justify-between gap-3 rounded-xl bg-[#F4EFE2]/70 border border-[#E6DEC8] px-3.5 py-2.5">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="font-medium text-xs text-[#121224] truncate">
                                      Akun Terhubung
                                    </span>
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold bg-emerald-50 border-emerald-200 text-emerald-700 shrink-0">
                                      Aktif
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      title="Cek apakah sesi akun masih aktif"
                                      disabled={Boolean(loadingState)}
                                      onClick={async () => {
                                        setSocialActionLoading((prev) => ({
                                          ...prev,
                                          [card.key]: 'testing',
                                        }));
                                        setSocialCardStatus((prev) => ({
                                          ...prev,
                                          [card.key]: null,
                                        }));
                                        try {
                                          if (DATA_MODE === 'local') {
                                            setSocialCardStatus((prev) => ({
                                              ...prev,
                                              [card.key]: {
                                                ok: true,
                                                message:
                                                  'Koneksi akun tersimpan secara lokal di browser.',
                                              },
                                            }));
                                          } else {
                                            const res =
                                              await apiFetch<SocialTestSessionResponseDto>(
                                                `/settings/social-test/${card.key}`,
                                                { method: 'POST' }
                                              );
                                            setSocialCardStatus((prev) => ({
                                              ...prev,
                                              [card.key]: {
                                                ok: res.ok,
                                                message: res.message,
                                              },
                                            }));
                                          }
                                        } catch (err) {
                                          setSocialCardStatus((prev) => ({
                                            ...prev,
                                            [card.key]: {
                                              ok: false,
                                              message:
                                                err instanceof Error
                                                  ? err.message
                                                  : 'Gagal memeriksa sesi.',
                                            },
                                          }));
                                        } finally {
                                          setSocialActionLoading((prev) => ({
                                            ...prev,
                                            [card.key]: null,
                                          }));
                                        }
                                      }}
                                      className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg border border-[#D5CBB8] bg-[#FCFBF7] text-[#121224] hover:border-[#1D28F2] hover:text-[#1D28F2] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                      {loadingState === 'testing' ? (
                                        <>
                                          <RefreshCw
                                            className="w-3.5 h-3.5 animate-spin"
                                            aria-hidden="true"
                                          />
                                          <span>Mengecek...</span>
                                        </>
                                      ) : (
                                        <>
                                          <Wifi
                                            className="w-3.5 h-3.5"
                                            aria-hidden="true"
                                          />
                                          <span>Cek Koneksi</span>
                                        </>
                                      )}
                                    </button>

                                    <AccountRowActionMenu
                                      disabled={Boolean(loadingState)}
                                      reloginLabel="Login Ulang"
                                      deleteLabel="Hapus"
                                      onRelogin={() => {
                                        setSocialCardStatus((prev) => ({
                                          ...prev,
                                          [card.key]: null,
                                        }));
                                        setSocialConnectTarget({
                                          platform: card.key,
                                        });
                                      }}
                                      onDelete={async () => {
                                        setSocialActionLoading((prev) => ({
                                          ...prev,
                                          [card.key]: 'disconnecting',
                                        }));
                                        setSocialCardStatus((prev) => ({
                                          ...prev,
                                          [card.key]: null,
                                        }));
                                        try {
                                          if (DATA_MODE === 'api') {
                                            const res = await apiFetch<{
                                              settings?: WorkspaceSettings;
                                            }>(
                                              `/settings/social-disconnect/${card.key}`,
                                              { method: 'POST' }
                                            );
                                            if (res.settings) {
                                              setDraft((p) => ({
                                                ...p,
                                                sessionCookies:
                                                  res.settings!.sessionCookies,
                                              }));
                                              onSyncSavedSettings?.(res.settings);
                                            } else {
                                              setDraft((p) => ({
                                                ...p,
                                                sessionCookies: {
                                                  ...(p.sessionCookies || {}),
                                                  [card.key]: '',
                                                },
                                              }));
                                            }
                                          } else {
                                            setDraft((p) => ({
                                              ...p,
                                              sessionCookies: {
                                                ...(p.sessionCookies || {}),
                                                [card.key]: '',
                                              },
                                            }));
                                          }
                                        } catch (err) {
                                          setSocialCardStatus((prev) => ({
                                            ...prev,
                                            [card.key]: {
                                              ok: false,
                                              message:
                                                err instanceof Error
                                                  ? err.message
                                                  : `Gagal memutuskan koneksi ${card.label}.`,
                                            },
                                          }));
                                        } finally {
                                          setSocialActionLoading((prev) => ({
                                            ...prev,
                                            [card.key]: null,
                                          }));
                                        }
                                      }}
                                    />
                                  </div>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <section className="bg-[#FCFBF7] rounded-2xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-6 space-y-4">
                    <div className="border-b border-[#DFD7C5] pb-3.5">
                      <h3 className="text-sm font-bold text-[#121224]">
                        Jadwal Penarikan Otomatis
                      </h3>
                      <p className="text-xs text-[#5B5A6E] mt-0.5">
                        Atur zona waktu dan jam pelaksanaan penarikan data harian.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Zona Waktu Jadwal
                        </label>
                        <div className="relative">
                          <select
                            value={draft.schedulerTimezone}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                schedulerTimezone: e.target.value,
                              }))
                            }
                            className="w-full appearance-none px-3.5 py-2.5 pr-10 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-medium text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none cursor-pointer"
                          >
                            <option value="Asia/Jakarta">Asia/Jakarta (WIB)</option>
                            <option value="Asia/Makassar">Asia/Makassar (WITA)</option>
                            <option value="Asia/Jayapura">Asia/Jayapura (WIT)</option>
                            <option value="UTC">UTC</option>
                          </select>
                          <ChevronDown
                            aria-hidden="true"
                            className="w-4 h-4 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#6B645C]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Jam Penarikan Harian
                        </label>
                        <input
                          type="time"
                          value={draft.schedulerDefaultTime}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              schedulerDefaultTime: e.target.value,
                            }))
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                        />
                      </div>
                    </div>
                  </section>

                  <details className="group bg-[#FCFBF7] rounded-2xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] overflow-hidden">
                    <summary className="list-none cursor-pointer px-6 py-4 flex items-center justify-between gap-3 select-none hover:bg-[#F4EFE2]/50 transition-colors">
                      <div>
                        <h3 className="text-sm font-bold text-[#121224]">
                          Pengaturan Lanjutan
                        </h3>
                        <p className="text-xs text-[#5B5A6E] mt-0.5">
                          Parameter teknis jeda permintaan, batas coba ulang, dan server proxy opsional.
                        </p>
                      </div>
                      <ChevronDown
                        aria-hidden="true"
                        className="w-4 h-4 text-[#6B645C] transition-transform duration-200 group-open:rotate-180 shrink-0"
                      />
                    </summary>

                    <div className="px-6 pb-6 pt-4 border-t border-[#DFD7C5] space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                            Jeda Permintaan (ms)
                          </label>
                          <input
                            type="number"
                            min={200}
                            step={100}
                            value={draft.requestDelayMs}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                requestDelayMs: Math.max(
                                  200,
                                  Number(e.target.value) || 1500
                                ),
                              }))
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                          />
                          <p className="text-[11px] text-[#6B645C] mt-1">
                            Jeda antar halaman agar tidak dibatasi platform.
                          </p>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                            Batas Coba Ulang
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={10}
                            value={draft.maxRetries}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                maxRetries: Math.min(
                                  10,
                                  Math.max(0, Number(e.target.value) || 0)
                                ),
                              }))
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Server Proxy (Opsional)
                        </label>
                        <input
                          type="text"
                          value={draft.proxyEndpoint}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              proxyEndpoint: e.target.value,
                            }))
                          }
                          placeholder="http://user:pass@proxy.internal:8080"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                        />
                      </div>
                    </div>
                  </details>
                </>
              )}

              {activeSection === 'methodology-pdf' && (
                <section className="bg-[#FCFBF7] rounded-2xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-6 space-y-5">
                  <div className="border-b border-[#DFD7C5] pb-3.5">
                    <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#1D28F2]" />
                      <span>Metodologi Riset</span>
                    </h2>
                    <p className="text-xs text-[#5B5A6E] mt-0.5">
                      Atur penyajian kutipan riset pada Empathy Map dan Hasil Temuan.
                    </p>
                  </div>

                  <div className="space-y-3">
                    <label className="flex items-center justify-between gap-3 p-4 rounded-xl border border-[#DFD7C5] bg-[#F4EFE2] cursor-pointer">
                      <div>
                        <p className="text-xs font-semibold text-[#121224]">
                          Pisahkan Jurnal Ilmiah dari Empathy Map
                        </p>
                        <p className="text-[11.5px] text-[#5B5A6E] mt-0.5">
                          Jaga 4 kuadran Empathy Map hanya berisi suara pengguna langsung.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={draft.separateJournalFromEmpathy}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            separateJournalFromEmpathy: e.target.checked,
                          }))
                        }
                        className="accent-[#1D28F2] w-4 h-4 shrink-0"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-3 p-4 rounded-xl border border-[#DFD7C5] bg-[#F4EFE2] cursor-pointer">
                      <div>
                        <p className="text-xs font-semibold text-[#121224]">
                          Sorot Kata Kunci pada Kartu Temuan
                        </p>
                        <p className="text-[11.5px] text-[#5B5A6E] mt-0.5">
                          Tandai kata kunci pemicu skor langsung pada kutipan di tab Hasil Temuan.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={draft.autoHighlightKeywords}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            autoHighlightKeywords: e.target.checked,
                          }))
                        }
                        className="accent-[#1D28F2] w-4 h-4 shrink-0"
                      />
                    </label>
                  </div>
                </section>
              )}

              {/* ========================================================= */}
              {/* SECTION 5: BACKUP & PEMELIHARAAN                          */}
              {/* ========================================================= */}
              {activeSection === 'workspace-data' && (
                <>
                  <section className="bg-[#FCFBF7] rounded-2xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-6 space-y-4">
                    <div className="border-b border-[#DFD7C5] pb-3.5">
                      <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                        <Database className="w-4 h-4 text-[#1D28F2]" />
                        <span>Cadangan Data Workspace</span>
                      </h2>
                      <p className="text-xs text-[#5B5A6E] mt-0.5">
                        Unduh atau pulihkan salinan seluruh project dan konfigurasi workspace dalam format JSON.
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-[#121224]">
                          Ringkasan Data Workspace Aktif
                        </p>
                        <p className="text-[11.5px] text-[#5B5A6E] font-mono">
                          {projects.length} Project · {totalVersionsCount} Versi · ~
                          {estimatedStorageKb} KB
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".json,application/json"
                          hidden
                          onChange={handleImportFileChange}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FCFBF7] hover:border-[#1D28F2] hover:text-[#1D28F2] border border-[#D5CBB8] text-[#121224] text-xs font-semibold cursor-pointer transition-colors"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Impor Cadangan</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleExportBackup}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold shadow-sm cursor-pointer transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Ekspor Cadangan</span>
                        </button>
                      </div>
                    </div>

                    {importFeedback && (
                      <div
                        className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs ${
                          importFeedback.type === 'success'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                        }`}
                      >
                        {importFeedback.type === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                        )}
                        <span>{importFeedback.message}</span>
                      </div>
                    )}
                  </section>

                  <section className="bg-[#FDF6F6] rounded-2xl border border-[#E5B8B8] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-6 space-y-3">
                    <div className="border-b border-[#E5B8B8]/70 pb-3 flex items-center gap-2 text-[#991B1B]">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <h3 className="text-sm font-bold">
                        Zona Berbahaya · Reset Data Workspace
                      </h3>
                    </div>
                    <p className="text-xs text-[#5B5A6E]">
                      Kembalikan pengaturan AI, sumber data, dan metodologi riset ke setelan bawaan tanpa menghapus data project.
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setIsResetConfirmOpen(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FCFBF7] hover:bg-rose-100 border border-[#E5B8B8] text-xs font-semibold text-[#991B1B] cursor-pointer transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset Data Workspace</span>
                      </button>
                    </div>
                  </section>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <ConnectSocialAccountModal
        isOpen={socialConnectTarget !== null}
        platform={socialConnectTarget?.platform ?? null}
        targetAccount={
          socialConnectTarget
            ? {
                id: socialConnectTarget.accountId,
                label: socialConnectTarget.label,
              }
            : null
        }
        onClose={() => setSocialConnectTarget(null)}
        onConnected={async (
          platformKey,
          cookieMarker,
          updatedSettings,
          updatedAccounts
        ) => {
          if (updatedSettings) {
            setDraft((prev) => ({
              ...prev,
              sessionCookies: updatedSettings.sessionCookies,
            }));
            onSyncSavedSettings?.(updatedSettings);
          } else {
            setDraft((prev) => ({
              ...prev,
              sessionCookies: {
                ...(prev.sessionCookies || {}),
                [platformKey]: cookieMarker,
              },
            }));
          }
          if (updatedAccounts) {
            setSocialAccounts(updatedAccounts);
          } else if (DATA_MODE === 'api') {
            const freshAccounts = await apiFetch<SocialScraperAccountDto[]>(
              '/settings/social-accounts'
            ).catch(() => null);
            if (freshAccounts) setSocialAccounts(freshAccounts);
          }
          setSocialCardStatus((prev) => ({
            ...prev,
            [platformKey]: null,
          }));
        }}
      />

      <Dialog
        open={pendingImportBackup !== null}
        onClose={() => {
          if (!isImportingBackup) setPendingImportBackup(null);
        }}
        maxWidthClass="max-w-md"
        title="Pulihkan Cadangan Data?"
        subtitle={`Pratinjau file "${pendingImportBackup?.fileName ?? ''}" sebelum dipulihkan.`}
        footer={
          <>
            <button
              type="button"
              disabled={isImportingBackup}
              onClick={() => setPendingImportBackup(null)}
              className="px-4 h-9 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] cursor-pointer disabled:opacity-50 transition-colors"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isImportingBackup}
              onClick={async () => {
                if (!pendingImportBackup) return;
                setIsImportingBackup(true);
                try {
                  const shouldRestoreSettings =
                    Boolean(pendingImportBackup.hasSettings) &&
                    restoreSettingsOnImport;
                  const result = await onImportBackup?.({
                    projects: pendingImportBackup.projects,
                    settings: pendingImportBackup.settings,
                    restoreSettings: shouldRestoreSettings,
                  });
                  if (shouldRestoreSettings && pendingImportBackup.settings) {
                    setDraft(pendingImportBackup.settings);
                  }
                  const importedCount =
                    result?.importedCount ??
                    pendingImportBackup.projects.length;
                  setImportFeedback({
                    type: 'success',
                    message: `Berhasil memulihkan ${importedCount} project dari "${pendingImportBackup.fileName}".`,
                  });
                  setPendingImportBackup(null);
                } catch (err) {
                  setImportFeedback({
                    type: 'error',
                    message:
                      err instanceof Error
                        ? err.message
                        : 'Gagal memulihkan cadangan data ke server.',
                  });
                  setPendingImportBackup(null);
                } finally {
                  setIsImportingBackup(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-xs font-semibold text-white cursor-pointer disabled:opacity-60 transition-colors"
            >
              {isImportingBackup && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>
                {isImportingBackup ? 'Memulihkan...' : 'Pulihkan Sekarang'}
              </span>
            </button>
          </>
        }
      >
        <div className="space-y-3.5">
          <div className="p-3.5 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5B5A6E]">Jumlah Project</span>
              <span className="font-mono font-semibold text-[#121224]">
                {pendingImportBackup?.projects.length ?? 0} Project
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5B5A6E]">Jumlah Versi</span>
              <span className="font-mono font-semibold text-[#121224]">
                {pendingImportBackup?.versionCount ?? 0} Versi
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5B5A6E]">Tanggal Ekspor</span>
              <span className="font-mono font-semibold text-[#121224]">
                {pendingImportBackup?.exportedAt
                  ? new Date(pendingImportBackup.exportedAt).toLocaleString(
                      'id-ID',
                      {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }
                    )
                  : 'Tidak tercatat'}
              </span>
            </div>
          </div>

          <label
            className={`flex items-start gap-2.5 p-3 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] text-xs ${
              pendingImportBackup?.hasSettings
                ? 'cursor-pointer'
                : 'opacity-50 cursor-not-allowed'
            }`}
          >
            <input
              type="checkbox"
              disabled={!pendingImportBackup?.hasSettings || isImportingBackup}
              checked={
                Boolean(pendingImportBackup?.hasSettings) &&
                restoreSettingsOnImport
              }
              onChange={(e) => setRestoreSettingsOnImport(e.target.checked)}
              className="mt-0.5 accent-[#1D28F2] w-4 h-4 shrink-0"
            />
            <div>
              <p className="font-semibold text-[#121224]">
                Pulihkan Konfigurasi Workspace
              </p>
              <p className="text-[11px] text-[#5B5A6E] mt-0.5">
                {pendingImportBackup?.hasSettings
                  ? 'Perbarui pengaturan AI Engine, Sumber Data, dan Metodologi Riset sesuai file.'
                  : 'File cadangan ini tidak menyertakan konfigurasi workspace.'}
              </p>
            </div>
          </label>

          <p className="text-[11.5px] text-[#5B5A6E] leading-relaxed">
            Project dengan nama yang sama akan dibuat sebagai salinan baru agar data yang sedang aktif tetap aman.
          </p>
        </div>
      </Dialog>

      <Dialog
        open={isResetConfirmOpen}
        onClose={() => setIsResetConfirmOpen(false)}
        maxWidthClass="max-w-md"
        title="Reset Data Workspace?"
        subtitle="Seluruh parameter AI, sumber data, dan aturan metodologi riset dikembalikan ke setelan awal."
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsResetConfirmOpen(false)}
              className="px-4 h-9 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] cursor-pointer transition-colors"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(DEFAULT_SETTINGS);
                onSaveSettings(DEFAULT_SETTINGS);
                setIsResetConfirmOpen(false);
              }}
              className="px-4 h-9 rounded-xl bg-rose-700 hover:bg-rose-800 text-xs font-semibold text-white cursor-pointer transition-colors"
            >
              Ya, Reset Standar
            </button>
          </>
        }
      >
        <p className="text-xs text-[#5B5A6E] leading-relaxed">
          Project dan temuan riset Anda tetap aman. Hanya setelan konfigurasi workspace yang kembali ke standar awal.
        </p>
      </Dialog>
    </div>
  );
}
