import {
  AiProviderMode,
  classifyFindingHeuristic,
  CloudAiVendor,
  ClusteringScope,
  extractAuthorRating,
  Finding,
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
  {
    id: 'custom',
    label: 'Custom Endpoint',
    defaultModel: 'gpt-4o-mini',
    defaultBaseUrl: '',
    keyPlaceholder: 'sk-... atau token API',
    recommendedModels: ['gpt-4o-mini', 'deepseek-chat', 'llama-3.3-70b-versatile'],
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

export function getActiveAiEngineDisplay(settings?: WorkspaceSettings): {
  mode: AiProviderMode;
  shortBadge: string;
  needsCredentials: boolean;
} {
  if (!settings || settings.strictZeroAI) {
    return { mode: 'local_heuristic', shortBadge: 'AI Lokal', needsCredentials: false };
  }
  const mode: AiProviderMode =
    settings.aiConfig?.mode || settings.aiProviderMode || 'local_heuristic';
  if (mode === 'local_heuristic') {
    return { mode, shortBadge: 'AI Lokal', needsCredentials: false };
  }
  if (mode === 'local_ollama') {
    const model =
      settings.aiConfig?.model || settings.llmModelName?.trim() || 'qwen2.5:7b';
    const base =
      settings.aiConfig?.baseUrl || settings.ollamaBaseUrl?.trim() || '';
    return {
      mode,
      shortBadge: `Ollama · ${model}`,
      needsCredentials: !base,
    };
  }
  const vendor =
    settings.aiConfig?.cloudVendor || settings.cloudAiVendor || 'gemini';
  const vendorMeta =
    CLOUD_AI_VENDOR_OPTIONS.find((v) => v.id === vendor) ||
    CLOUD_AI_VENDOR_OPTIONS[0];
  const model =
    settings.aiConfig?.model || settings.llmModelName?.trim() || vendorMeta.defaultModel;
  const hasKey = Boolean(
    settings.aiConfig?.hasApiKey || settings.hasApiKey || settings.apiKey?.trim()
  );
  const baseUrl =
    settings.aiConfig?.baseUrl ?? settings.llmBaseUrl ?? vendorMeta.defaultBaseUrl;
  const needsCredentials =
    vendor === 'custom' ? !baseUrl?.trim() : !hasKey;
  return {
    mode,
    shortBadge: formatFriendlyAiModelName(model),
    needsCredentials,
  };
}

export function getAiModeTooltips(settings?: WorkspaceSettings): {
  local: string;
  external: string;
} {
  const ollamaUrl = (
    settings?.aiConfig?.mode === 'local_ollama'
      ? settings.aiConfig.baseUrl || settings.ollamaBaseUrl || ''
      : settings?.ollamaBaseUrl || ''
  ).trim();
  const hasLocalKey = Boolean(
    settings?.hasLocalApiKey || settings?.aiConfig?.hasLocalApiKey
  );
  const savedModel = (settings?.llmModelName || '').trim();
  const hasCustomOllama =
    settings?.aiProviderMode === 'local_ollama' ||
    hasLocalKey ||
    (Boolean(ollamaUrl) &&
      ollamaUrl !== 'http://localhost:11434' &&
      ollamaUrl !== 'http://localhost:11434/v1') ||
    (Boolean(savedModel) &&
      settings?.aiProviderMode !== 'cloud_token' &&
      !/^(signal-local-heuristic|gemini|gpt|claude|anthropic\/|openai\/|google\/)/i.test(
        savedModel
      ));

  const localModel =
    hasCustomOllama && savedModel
      ? savedModel
      : settings?.aiProviderMode === 'local_ollama'
      ? 'qwen2.5:7b'
      : 'AI Lokal Bawaan';

  const cloudVendor =
    settings?.aiConfig?.cloudVendor || settings?.cloudAiVendor || 'gemini';
  const vendorMeta =
    CLOUD_AI_VENDOR_OPTIONS.find((v) => v.id === cloudVendor) ||
    CLOUD_AI_VENDOR_OPTIONS[0];
  const extModel =
    (settings?.aiProviderMode !== 'local_ollama'
      ? settings?.aiConfig?.model || savedModel
      : '') || vendorMeta.defaultModel;
  const hasCloudKey = Boolean(
    settings?.aiConfig?.hasApiKey ||
      settings?.hasApiKey ||
      settings?.apiKey?.trim()
  );

  return {
    local: hasCustomOllama
      ? `AI Lokal · ${localModel}`
      : 'AI Lokal Bawaan (Tanpa Token)',
    external: hasCloudKey || cloudVendor === 'custom'
      ? `AI Eksternal · ${formatFriendlyAiModelName(extModel)}`
      : `AI Eksternal · ${formatFriendlyAiModelName(extModel)} (Atur API Key di Pengaturan)`,
  };
}

export function getSelectedAiModelBadge(
  settings: WorkspaceSettings | undefined,
  mode: 'local' | 'external'
): string {
  if (mode === 'external') {
    const cloudVendor =
      settings?.aiConfig?.cloudVendor || settings?.cloudAiVendor || 'gemini';
    const vendorMeta =
      CLOUD_AI_VENDOR_OPTIONS.find((v) => v.id === cloudVendor) ||
      CLOUD_AI_VENDOR_OPTIONS[0];
    const savedModel = (settings?.llmModelName || '').trim();
    const extModel =
      (settings?.aiProviderMode !== 'local_ollama'
        ? settings?.aiConfig?.model ||
          (savedModel && !savedModel.startsWith('signal-local') ? savedModel : '')
        : '') || vendorMeta.defaultModel;
    return formatFriendlyAiModelName(extModel);
  }
  if (settings?.aiProviderMode === 'local_ollama') {
    const model =
      settings?.aiConfig?.model || settings?.llmModelName?.trim() || 'qwen2.5:7b';
    return model.startsWith('signal-local') ? 'Ollama' : `Ollama · ${model}`;
  }
  return 'AI Lokal';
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
      description: 'Menyertakan tangkapan layar, video kendala, atau tautan pendukung.',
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
  aiMaxQuotesPerRun: 100,
  aiIncludeRawFindings: true,
  aiConfig: {
    mode: 'local_heuristic',
    cloudVendor: 'gemini',
    apiKey: '',
    hasApiKey: false,
    localApiKey: '',
    hasLocalApiKey: false,
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
    maxQuotesPerRun: 100,
    includeRawFindings: true,
  },
  llmProvider: 'gemini',
  apiKey: '',
  llmBaseUrl: '',
  llmModelName: 'gemini-2.5-flash',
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
  const scope = options?.scope || 'valid_only';
  const eligible = findings.filter((f) => {
    if (scope === 'valid_and_raw') {
      if (f.status === 'Noise / Archived') return false;
      if (f.status === 'Raw / Perlu Triage' && isGenericNoiseFinding(f)) {
        return false;
      }
      return true;
    }
    return (
      f.status === 'Pain Point' ||
      f.status === 'Workaround' ||
      f.status === 'Positif / Delighter'
    );
  });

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
        ? 'Workaround & Saran'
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
        ? `${entry.items.length} temuan (${entry.items.length - rawCount} valid, ${rawCount} raw) pada ${theme}.`
        : entry.items.length === 1
        ? 'Satu temuan terkelompok pada tema ini.'
        : `${painCount} Pain Point dan ${workaroundCount} Workaround dikelompokkan secara lokal.`;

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

export function getEffectiveMoscowItems(version: ResearchVersion): MoscowItem[] {
  const rawItems = version.moscowItems || [];
  if (rawItems.length === 0) return [];

  const pointById = new Map(
    (version.extractedPoints || []).map((pt) => [pt.id, pt])
  );
  const seenIds = new Set<string>();
  const result: MoscowItem[] = [];

  for (const item of rawItems) {
    if (!item.id || seenIds.has(item.id)) continue;
    seenIds.add(item.id);

    const linked = item.sourcePointId
      ? pointById.get(item.sourcePointId)
      : undefined;
    const evidenceIds = linked?.evidenceIds ?? item.evidenceIds ?? [];
    const evidenceCount =
      typeof linked?.evidenceIds?.length === 'number'
        ? linked.evidenceIds.length
        : typeof item.evidenceCount === 'number'
        ? item.evidenceCount
        : evidenceIds.length;
    const validationStatus =
      linked?.validationStatus ??
      item.validationStatus ??
      (item.sourcePointId ? undefined : 'manual');

    result.push({
      ...item,
      sourceType: normalizeMoscowSourceType(
        item.sourceType,
        item.sourcePointId
      ),
      evidenceIds,
      evidenceCount,
      validationStatus,
    });
  }

  return result;
}
