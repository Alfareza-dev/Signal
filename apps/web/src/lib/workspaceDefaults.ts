import {
  AiProviderMode,
  classifyFindingHeuristic,
  CloudAiVendor,
  ClusteringScope,
  extractAuthorRating,
  Finding,
  isFindingIncludedInAnalysis,
  isGenericNoiseFinding,
  LocalCluster,
  MoscowItem,
  ResearchVersion,
  ThresholdConfig,
  WorkspaceSettings,
} from '@signal/shared';

export const CLOUD_AI_VENDOR_OPTIONS: {
  id: CloudAiVendor;
  label: string;
  defaultModel: string;
  defaultBaseUrl: string;
  keyPlaceholder: string;
  recommendedModels: string[];
}[] = [
  {
    id: 'custom',
    label: 'Custom Endpoint (OpenAI-Compatible)',
    defaultModel: '',
    defaultBaseUrl: '',
    keyPlaceholder: 'sk-... atau token API',
    recommendedModels: [],
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultModel: 'gemini-2.5-flash',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyPlaceholder: 'AIzaSy...',
    recommendedModels: [
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-2.0-flash',
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    defaultBaseUrl: 'https://api.openai.com/v1',
    keyPlaceholder: 'sk-proj-...',
    recommendedModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    defaultModel: 'claude-sonnet-4-20250514',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    keyPlaceholder: 'sk-ant-api03-...',
    recommendedModels: [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultModel: 'anthropic/claude-3.5-sonnet',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    keyPlaceholder: 'sk-or-v1-...',
    recommendedModels: [
      'anthropic/claude-3.5-sonnet',
      'google/gemini-2.5-flash',
      'openai/gpt-4o-mini',
    ],
  },
];

export function formatFriendlyAiModelName(rawModel?: string): string {
  const m = (rawModel || '').trim();
  if (!m) return 'AI';
  const clean = m.split('/').pop() || m;
  if (clean === 'gemini-2.5-flash') return 'Gemini 2.5 Flash';
  if (clean === 'gemini-2.5-pro') return 'Gemini 2.5 Pro';
  if (clean === 'gemini-2.0-flash') return 'Gemini 2.0 Flash';
  if (clean === 'gpt-4o-mini') return 'GPT-4o Mini';
  if (clean === 'gpt-4.1-mini') return 'GPT-4.1 Mini';
  if (clean === 'gpt-4o') return 'GPT-4o';
  if (clean.startsWith('claude-sonnet-4')) return 'Claude Sonnet 4';
  if (clean.startsWith('claude-3-7-sonnet')) return 'Claude 3.7 Sonnet';
  if (clean.startsWith('claude-3-5-haiku')) return 'Claude 3.5 Haiku';
  return clean;
}

export function isLocalStubModelId(model?: string | null): boolean {
  const m = (model || '').trim();
  return m.startsWith('signal-local') || m.includes('paraphrase-multilingual-MiniLM');
}

function resolveActualExternalConfig(settings?: WorkspaceSettings): {
  vendor: CloudAiVendor;
  model: string;
  baseUrl: string;
  hasKey: boolean;
  isConfigured: boolean;
} {
  const vendor: CloudAiVendor =
    settings?.aiConfig?.cloudVendor || settings?.cloudAiVendor || 'custom';
  const vendorMeta =
    CLOUD_AI_VENDOR_OPTIONS.find((v) => v.id === vendor) ||
    CLOUD_AI_VENDOR_OPTIONS[0];
  const rawModel = (
    settings?.aiConfig?.model ||
    settings?.llmModelName ||
    ''
  ).trim();
  const model = rawModel && !isLocalStubModelId(rawModel) ? rawModel : '';
  const baseUrl = (
    settings?.aiConfig?.baseUrl ??
    settings?.llmBaseUrl ??
    vendorMeta.defaultBaseUrl ??
    ''
  ).trim();
  const hasKey = Boolean(
    settings?.aiConfig?.hasApiKey ||
      settings?.hasApiKey ||
      settings?.apiKey?.trim()
  );
  const isConfigured =
    vendor === 'custom'
      ? Boolean(baseUrl && model)
      : Boolean(hasKey && model);

  return { vendor, model, baseUrl, hasKey, isConfigured };
}

export function getActiveAiEngineDisplay(settings?: WorkspaceSettings): {
  mode: AiProviderMode;
  shortBadge: string;
  needsCredentials: boolean;
} {
  if (!settings || settings.strictZeroAI) {
    return {
      mode: 'local_heuristic',
      shortBadge: 'paraphrase-multilingual-MiniLM-L12-v2',
      needsCredentials: false,
    };
  }
  const rawMode = (settings.aiConfig?.mode || settings.aiProviderMode || 'local_heuristic') as string;
  const mode: AiProviderMode =
    rawMode === 'cloud_token' || rawMode === 'local_ollama'
      ? 'cloud_token'
      : 'local_heuristic';

  if (mode === 'local_heuristic') {
    return {
      mode: 'local_heuristic',
      shortBadge: 'paraphrase-multilingual-MiniLM-L12-v2',
      needsCredentials: false,
    };
  }

  const ext = resolveActualExternalConfig(settings);
  return {
    mode: 'cloud_token',
    shortBadge: ext.isConfigured ? ext.model : 'Atur API di Pengaturan',
    needsCredentials: !ext.isConfigured,
  };
}

export function getAiModeTooltips(settings?: WorkspaceSettings): {
  local: string;
  external: string;
} {
  const ext = resolveActualExternalConfig(settings);
  return {
    local: 'AI Lokal — sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 (384-dim, Gratis)',
    external: ext.isConfigured
      ? `AI Eksternal · ${ext.model}`
      : 'Atur API di Pengaturan > AI Engine',
  };
}

export function getSelectedAiModelBadge(
  settings: WorkspaceSettings | undefined,
  mode: 'local' | 'external'
): { label: string; isUnconfigured: boolean } {
  if (mode === 'local') {
    return { label: 'paraphrase-multilingual-MiniLM-L12-v2', isUnconfigured: false };
  }
  const ext = resolveActualExternalConfig(settings);
  if (!ext.isConfigured) {
    return { label: 'Atur API di Pengaturan', isUnconfigured: true };
  }
  return { label: ext.model, isUnconfigured: false };
}

export const DEFAULT_THRESHOLD_CONFIG: ThresholdConfig = {
  enabled: true,
  autoArchiveBelowThreshold: false,
  scoreThreshold: 10,
  parameters: [
    {
      id: 'param-keyword',
      type: 'keyword',
      title: 'Kata kunci masalah kritis',
      description: 'Tambahkan poin saat teks memuat kata kunci friksi atau kendala utama.',
      points: 5,
      active: true,
      keywords: ['gagal', 'error', 'otp', 'lemot', 'mahal', 'susah', 'stuck', 'batal'],
    },
    {
      id: 'param-interactions',
      type: 'interactions',
      title: 'Jumlah interaksi tinggi',
      description: 'Bobot tambahan jika total interaksi (likes, shares, komentar) melewati batas minimum.',
      points: 4,
      active: true,
      minInteractions: 500,
    },
    {
      id: 'param-verified',
      type: 'verified',
      title: 'Status verifikasi akun',
      description: 'Poin tambahan untuk akun terverifikasi atau pengulas aktif.',
      points: 3,
      active: true,
    },
    {
      id: 'param-media',
      type: 'media',
      title: 'Lampiran bukti visual',
      description: 'Menyertakan tangkapan layar, video kendala, atau link pendukung.',
      points: 2,
      active: true,
    },
    {
      id: 'param-direct-tag',
      type: 'direct_tag',
      title: 'Penyebutan Akun / Aplikasi Terdaftar',
      description: 'Menyebut username atau aplikasi yang terdaftar pada menu Deteksi Mention.',
      points: 5,
      active: true,
    },
    {
      id: 'param-repeat',
      type: 'repeat_reporter',
      title: 'Pelapor berulang',
      description: 'Penulis yang menyampaikan lebih dari satu laporan pada versi riset ini.',
      points: 2,
      active: false,
    },
  ],
  noiseKeywords: [],
};

export const DEFAULT_SETTINGS: WorkspaceSettings = {
  strictZeroAI: false,
  localClusteringModel: 'minilm-l12-v2',
  clusteringSimilarityThreshold: 0.52,
  clusteringConcurrency: 1,
  aiProviderMode: 'local_heuristic',
  cloudAiVendor: 'gemini',
  hasApiKey: false,
  localApiKey: '',
  hasLocalApiKey: false,
  aiIncludeRawFindings: true,
  aiMaxQuotesPerRun: 0,
  aiConfig: {
    mode: 'local_heuristic',
    cloudVendor: 'custom',
    apiKey: '',
    hasApiKey: false,
    localApiKey: '',
    hasLocalApiKey: false,
    baseUrl: '',
    model: '',
    maxQuotesPerRun: 0,
    includeRawFindings: true,
  },
  llmProvider: 'custom-openai',
  apiKey: '',
  llmBaseUrl: '',
  llmModelName: '',
  ollamaBaseUrl: 'http://localhost:11434/v1',
  temperature: 0.2,
  synthesisLanguage: 'id',
  strictStructuredJson: true,
  monthlyTokenCap: 100000,
  quotaWarningPct: 80,
  blockOnQuotaFull: false,
  maxQuotesPerCall: 35,
  maxOutputTokens: 1500,
  enableCache: true,
  cacheTtl: '30d',
  cacheHits: 0,
  enabledSources: {
    twitter: true,
    instagram: true,
    tiktok: true,
    threads: true,
    facebook: true,
    playStore: true,
    openAlex: true,
  },
  sessionCookies: {},
  maxItemsPerScrape: 50,
  requestDelayMs: 800,
  maxRetries: 3,
  proxyEndpoint: '',
  rotateUserAgent: true,
  schedulerTimezone: 'Asia/Jakarta',
  schedulerDefaultTime: '09:00',
  separateJournalFromEmpathy: true,
  autoHighlightKeywords: true,
  humanTalkAccuracyTarget: 80,
  pdfPaperSize: 'A4',
  pdfSections: {
    keywords: true,
    empathySummary: true,
    humanTalkAccuracy: true,
    researchNotes: true,
    evidenceQuotes: true,
  },
};

export function parseCsvFindings(
  rawCsvText: string,
  nextCodeStart: number,
  keywordId: string,
  keywordLabel: string
): Finding[] {
  const today = new Date().toISOString().slice(0, 10);
  const lines = rawCsvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  return lines
    .map((line, idx): Finding | null => {
      const parts = line.includes('|') ? line.split('|') : line.split(',');
      const quote = (parts[0] || line).trim().replace(/^["']|["']$/g, '');
      if (!quote) return null;
      const author = (parts[1] || 'Responden CSV').trim();
      return {
        id: `FND-${nextCodeStart + idx}`,
        keywordId,
        keywordLabel,
        quote,
        author,
        source: 'CSV / Manual',
        referenceUrl: 'local://csv',
        createdAt: today,
        status: 'Raw / Perlu Triage',
        labels: [],
      };
    })
    .filter((item): item is Finding => item !== null);
}

export function buildLocalClusters(
  findings: Finding[],
  options?: { scope?: ClusteringScope }
): LocalCluster[] {
  const _scope = options?.scope || 'valid_only';
  const eligible = findings.filter((f) => isFindingIncludedInAnalysis(f));

  const map = new Map<
    string,
    { lane: 'pain' | 'workaround' | 'positive'; items: Finding[] }
  >();

  for (const f of eligible) {
    const h = classifyFindingHeuristic({
      quote: f.quote,
      author: f.author,
      source: f.source,
    });
    const rating = extractAuthorRating(f.author);
    const lane: 'pain' | 'workaround' | 'positive' =
      f.status === 'Positif / Delighter'
        ? 'positive'
        : f.status === 'Workaround'
        ? 'workaround'
        : f.status === 'Pain Point'
        ? 'pain'
        : f.suggestedStatus === 'Positif / Delighter' || h.lane === 'positive' || (rating !== null && rating >= 4 && h.lane !== 'pain')
        ? 'positive'
        : f.suggestedStatus === 'Workaround' || h.lane === 'workaround'
        ? 'workaround'
        : 'pain';

    const prefix =
      lane === 'positive'
        ? 'Apresiasi'
        : lane === 'workaround'
        ? 'Solusi Sementara'
        : 'Kendala';
    const rawTopic = f.labels[0] || f.keywordLabel || 'Topik Umum';
    const theme = rawTopic.startsWith(prefix)
      ? rawTopic
      : `${prefix}: ${rawTopic}`;
    const existing = map.get(`${lane}:${theme}`) || { lane, items: [] };
    existing.items.push(f);
    map.set(`${lane}:${theme}`, existing);
  }

  const clusters: LocalCluster[] = [];
  let idx = 1;
  for (const [key, entry] of map.entries()) {
    const theme = key.slice(key.indexOf(':') + 1);
    const painCount = entry.items.filter((i) => i.status === 'Pain Point').length;
    const workaroundCount = entry.items.filter((i) => i.status === 'Workaround').length;
    const rawCount = entry.items.filter((i) => i.status === 'Raw / Perlu Triage').length;
    const description =
      rawCount > 0
        ? `${entry.items.length} temuan (${entry.items.length - rawCount} valid, ${rawCount} perlu label) pada ${theme}.`
        : entry.items.length === 1
        ? 'Satu temuan terkelompok pada tema ini.'
        : `${painCount} Kendala dan ${workaroundCount} Solusi Sementara dikelompokkan secara lokal.`;

    clusters.push({
      id: `CLU-${idx++}`,
      theme,
      description,
      findingIds: entry.items.map((i) => i.id),
      frequency: entry.items.length,
      selected: entry.lane !== 'positive' && idx <= 5,
    });
  }

  return clusters.sort((a, b) => b.frequency - a.frequency);
}

export function normalizeMoscowSourceType(
  sourceType?: string,
  sourcePointId?: string
): 'Sintesis AI' | 'Diskusi Tim' | 'Manual' {
  if (
    sourceType === 'Sintesis AI' ||
    sourceType === 'Rekomendasi' ||
    sourceType === 'Cluster'
  ) {
    return 'Sintesis AI';
  }
  if (
    sourceType === 'Diskusi Tim' ||
    (sourceType === 'Manual' && Boolean(sourcePointId))
  ) {
    return 'Diskusi Tim';
  }
  return 'Manual';
}

export function getTabDisplayLabel(tab: string): string {
  switch (tab) {
    case 'Empathy Map':
      return 'Peta Empati';
    case 'AI Synthesis':
      return 'Topik & Ringkasan AI';
    case 'Human Talk':
      return 'Tinjau & Diskusi';
    case 'MoSCoW':
      return 'Prioritas Rencana';
    case 'Resume':
      return 'Laporan Akhir';
    default:
      return tab;
  }
}

export function getEffectiveExtractedPoints(
  version: ResearchVersion
): NonNullable<ResearchVersion['extractedPoints']> {
  const rawPoints = version.extractedPoints || [];
  if (rawPoints.length === 0) return [];

  const hasFindingsArray = Array.isArray(version.findings);
  if (!hasFindingsArray) return rawPoints;

  const activeAnalysisIds = new Set(
    version.findings
      .filter((f) => isFindingIncludedInAnalysis(f))
      .map((f) => f.id)
  );

  const result: NonNullable<ResearchVersion['extractedPoints']> = [];
  for (const pt of rawPoints) {
    const rawEvidence = Array.isArray(pt.evidenceIds) ? pt.evidenceIds : [];
    if (rawEvidence.length > 0) {
      const remaining = rawEvidence.filter((id) => activeAnalysisIds.has(id));
      if (remaining.length === 0) continue;
      result.push({ ...pt, evidenceIds: remaining });
    } else if (pt.validationStatus === 'manual') {
      result.push(pt);
    }
  }
  return result;
}

export function getEffectiveMoscowItems(version: ResearchVersion): MoscowItem[] {
  const rawItems = version.moscowItems || [];
  if (rawItems.length === 0) return [];

  const hasFindingsArray = Array.isArray(version.findings);
  const activeAnalysisIds = hasFindingsArray
    ? new Set(
        version.findings
          .filter((f) => isFindingIncludedInAnalysis(f))
          .map((f) => f.id)
      )
    : null;

  const effectivePoints = getEffectiveExtractedPoints(version);
  const pointById = new Map(effectivePoints.map((pt) => [pt.id, pt]));
  const rawPointIds = new Set(
    (version.extractedPoints || []).map((pt) => pt.id)
  );
  const seenIds = new Set<string>();
  const result: MoscowItem[] = [];

  for (const item of rawItems) {
    if (!item.id || seenIds.has(item.id)) continue;
    seenIds.add(item.id);

    if (item.sourcePointId && hasFindingsArray) {
      // Skip points whose underlying evidence findings were all archived/unchecked
      if (rawPointIds.has(item.sourcePointId) && !pointById.has(item.sourcePointId)) {
        continue;
      }
      const linkedRaw = (version.extractedPoints || []).find(
        (p) => p.id === item.sourcePointId
      );
      if (linkedRaw?.validationStatus === 'rejected') {
        continue;
      }
    }

    const linked = item.sourcePointId
      ? pointById.get(item.sourcePointId)
      : undefined;
    const rawEvidenceIds = linked?.evidenceIds ?? item.evidenceIds ?? [];
    const evidenceIds = activeAnalysisIds
      ? rawEvidenceIds.filter((id) => activeAnalysisIds.has(id))
      : rawEvidenceIds;
    const evidenceCount = evidenceIds.length;
    const validationStatus =
      linked?.validationStatus ??
      item.validationStatus ??
      (item.sourcePointId ? undefined : 'manual');

    const normalizedSource = normalizeMoscowSourceType(
      item.sourceType,
      item.sourcePointId
    );
    if (
      hasFindingsArray &&
      activeAnalysisIds &&
      activeAnalysisIds.size === 0 &&
      !item.sourcePointId &&
      normalizedSource === 'Sintesis AI'
    ) {
      continue;
    }

    result.push({
      ...item,
      sourceType: normalizedSource,
      evidenceIds,
      evidenceCount,
      validationStatus,
    });
  }

  return result;
}
