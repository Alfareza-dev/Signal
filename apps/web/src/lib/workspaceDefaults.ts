import {
  classifyFindingHeuristic,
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
      title: 'Sebutan langsung ke target pantauan',
      description: 'Menyebut handle resmi produk atau kompetitor yang dipantau.',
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
  llmProvider: 'claude',
  apiKey: '',
  llmBaseUrl: '',
  llmModelName: '',
  ollamaBaseUrl: 'http://localhost:11434',
  temperature: 0.2,
  synthesisLanguage: 'id',
  strictStructuredJson: true,
  monthlyTokenCap: 100000,
  quotaWarningPct: 80,
  blockOnQuotaFull: true,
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

export function getEffectiveMoscowItems(version: ResearchVersion): MoscowItem[] {
  const existingItems = version.moscowItems || [];
  const manualItems = existingItems.filter((i) => i.sourceType === 'Manual');

  const allPoints = (version.extractedPoints || []).filter(
    (p) => p.validationStatus !== 'rejected'
  );
  const validatedPoints = allPoints.filter(
    (p) =>
      p.validationStatus === 'accurate' ||
      p.validationStatus === 'edited' ||
      p.validationStatus === 'manual'
  );
  const activePoints = validatedPoints.length > 0 ? validatedPoints : allPoints;

  if (activePoints.length > 0) {
    const existingByPointId = new Map<string, MoscowItem>();
    for (const item of existingItems) {
      const key = item.sourcePointId || item.id.replace(/^msc-/, '');
      existingByPointId.set(key, item);
    }

    const syncedFromHumanTalk: MoscowItem[] = activePoints.map((p) => {
      const prev = existingByPointId.get(p.id);
      const category = p.moscowRevisionApplied
        ? p.suggestedMoscow
        : prev?.category || p.suggestedMoscow;
      return {
        id: prev?.id || `msc-${p.id}`,
        sourcePointId: p.id,
        title: p.editedTitle || p.title,
        sourceType: p.validationStatus === 'manual' ? 'Manual' : 'Rekomendasi',
        category,
        notes: p.editedDescription || p.description,
        decisionNote: p.decisionNote,
      };
    });

    return [...syncedFromHumanTalk, ...manualItems];
  }

  if (manualItems.length > 0) {
    return manualItems;
  }

  if (version.clusters.length > 0) {
    return version.clusters.map((c, idx) => ({
      id: `msc-${c.id}`,
      title: c.theme,
      sourceType: 'Cluster',
      category:
        idx === 0 ? 'Must-Have' : idx === 1 ? 'Should-Have' : 'Could-Have',
      notes: `${c.frequency} kutipan pendukung`,
    }));
  }

  return [];
}
