import {
  ActiveTab,
  EmpathyQuadrant,
  MonitoredAccount,
  ResearchVersion,
  ThresholdConfig,
  WorkspaceSettings,
} from '@/types/problemhub';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  classifyFindingHeuristic,
  getMoscowDisplayLabel,
  getQuadrantDisplayLabel,
  isFindingIncludedInAnalysis,
} from '@signal/shared';
import {
  getEffectiveExtractedPoints,
  getEffectiveMoscowItems,
} from '@/lib/workspaceDefaults';
import type { PenguinMood } from '@/components/AnimatedPenguinCharacter';

export type PenguinActionType =
  | 'open_intake'
  | 'go_findings_raw'
  | 'go_findings_all'
  | 'go_findings_keyword'
  | 'go_empathy'
  | 'auto_populate_empathy'
  | 'go_ai_synthesis'
  | 'go_human_talk'
  | 'go_moscow'
  | 'go_resume'
  | 'toggle_reader_mode';

export interface PenguinInsight {
  id: string;
  mood: PenguinMood;
  statusLabel: string;
  parts: { text: string; bold?: boolean }[];
  ctaLabel?: string;
  actionType?: PenguinActionType;
  actionPayload?: string;
}

export function generateTabInsights(
  activeTab: ActiveTab,
  version: ResearchVersion,
  settings: WorkspaceSettings,
  thresholdConfig: ThresholdConfig,
  monitoredAccounts: MonitoredAccount[] = [],
  syncingCount = 0
): PenguinInsight[] {
  const keywords = version.keywords || [];
  const findings = version.findings || [];
  const stickyNotes = version.stickyNotes || [];
  const extractedPoints = getEffectiveExtractedPoints(version);
  const humanComments = version.humanComments || [];
  const monitoredHandles = Array.from(
    new Set(
      [
        ...monitoredAccounts.flatMap((a) => [a.handle, a.displayName || '']),
        ...keywords.flatMap((kw) =>
          (kw.targetAccounts || []).flatMap((t) => [
            t.identifier || '',
            t.displayName || '',
          ])
        ),
      ]
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
  const authorFreqMap = buildAuthorFrequencyMap(findings);

  const rawCount = findings.filter((f) => f.status === 'Raw / Perlu Triage').length;
  const painCount = findings.filter((f) => f.status === 'Pain Point').length;
  const workCount = findings.filter((f) => f.status === 'Workaround').length;
  const posCount = findings.filter(
    (f) => f.status === 'Positif / Delighter'
  ).length;
  const noiseCount = findings.filter((f) => f.status === 'Noise / Archived').length;
  const validCount = findings.filter((f) =>
    isFindingIncludedInAnalysis(f)
  ).length;
  // Findings that carry a sentiment label; "included in analysis" alone is not a label.
  const labeledCount = painCount + workCount + posCount;

  const mentionCount = findings.filter(
    (f) =>
      f.status !== 'Noise / Archived' &&
      calculateFindingScore(
        f,
        thresholdConfig,
        monitoredHandles,
        authorFreqMap
      ).isMentionCollection
  ).length;

  // 1. TAB KEYWORD
  if (activeTab === 'Keyword') {
    if (syncingCount > 0) {
      return [
        {
          id: 'kw-syncing',
          mood: 'curious',
          statusLabel: 'ANALISIS SIGNAL · MENARIK DATA AKTIF',
          parts: [
            { text: 'Sedang menarik dan menilai data dari ' },
            { text: `${syncingCount} keyword aktif`, bold: true },
            {
              text: '. Hasil temuan akan muncul otomatis di tab Hasil Temuan begitu selesai.',
            },
          ],
        },
      ];
    }

    if (keywords.length === 0) {
      return [
        {
          id: 'kw-empty',
          mood: 'idle',
          statusLabel: 'ANALISIS SIGNAL · MENUNGGU DATA',
          parts: [
            { text: 'Belum ada keyword aktif di versi ' },
            { text: version.label, bold: true },
            { text: '. Mulai dengan menambah keyword pertama untuk menarik suara pengguna.' },
          ],
        },
      ];
    }

    if (findings.length === 0) {
      return [
        {
          id: 'kw-awaiting-findings',
          mood: 'idle',
          statusLabel: 'ANALISIS SIGNAL · MENUNGGU DATA',
          parts: [
            { text: `${keywords.length} keyword aktif`, bold: true },
            { text: ' siap ditarik datanya di versi ' },
            { text: version.label, bold: true },
            { text: '. Tekan Tarik Semua Data di atas atau tambah keyword baru.' },
          ],
          ctaLabel: 'Tambah Keyword',
          actionType: 'open_intake',
        },
      ];
    }

    const insights: PenguinInsight[] = [];
    const topPainKw = [...keywords]
      .map((kw) => ({
        kw,
        pain: findings.filter(
          (f) => f.keywordId === kw.id && f.status === 'Pain Point'
        ).length,
      }))
      .sort((a, b) => b.pain - a.pain)[0];
    const painPct = Math.round((painCount / Math.max(1, findings.length)) * 100);

    if (rawCount > 0) {
      insights.push({
        id: 'kw-raw',
        mood: 'alert',
        statusLabel: 'ANALISIS SIGNAL · PERLU LABEL SENTIMEN',
        parts: [
          ...(painCount > 0
            ? [
                { text: `${rawCount} temuan perlu label sentimen. Pain Point sejauh ini ` },
                { text: `${painPct}% dari semua temuan`, bold: true },
              ]
            : [{ text: `${rawCount} temuan perlu label sentimen sebelum bisa dianalisis` }]),
          ...(topPainKw && topPainKw.pain > 0
            ? [
                { text: ' pada keyword ' },
                { text: topPainKw.kw.query, bold: true },
                { text: '.' },
              ]
            : [{ text: '.' }]),
        ],
        ctaLabel: `Labeli ${rawCount} Temuan`,
        actionType: 'go_findings_raw',
      });
    }

    insights.push({
      id: 'kw-quality',
      mood: 'curious',
      statusLabel: 'ANALISIS SIGNAL · KUALITAS DATA',
      parts: [
        { text: `${validCount} temuan valid`, bold: true },
        { text: ' dan ' },
        { text: `${noiseCount} noise`, bold: true },
        { text: ', dengan ' },
        { text: `${mentionCount} penyebutan`, bold: true },
        { text: ' akun Deteksi Mention.' },
      ],
      ctaLabel: 'Buka Hasil Temuan',
      actionType: 'go_findings_keyword',
    });

    if (rawCount === 0 && validCount > 0) {
      insights.unshift({
        id: 'kw-ready',
        mood: 'ready',
        statusLabel: 'ANALISIS SIGNAL · SIAP DILANJUTKAN',
        parts: [
          { text: 'Semua ' },
          { text: `${validCount} temuan valid`, bold: true },
          { text: ' sudah ditriage. Lanjutkan ke ' },
          { text: 'Empathy Map', bold: true },
          { text: ' atau AI Synthesis.' },
        ],
        ctaLabel: 'Lanjut ke Empathy Map',
        actionType: 'go_empathy',
      });
    }

    return insights;
  }

  // 2. TAB HASIL TEMUAN
  if (activeTab === 'Hasil Temuan') {
    if (findings.length === 0) {
      return [
        {
          id: 'fnd-empty',
          mood: 'idle',
          statusLabel: 'ANALISIS SIGNAL · BELUM ADA TEMUAN',
          parts: [
            { text: 'Belum ada temuan di versi ' },
            { text: version.label, bold: true },
            { text: '. Tarik data dari tab Keyword atau tambah temuan manual.' },
          ],
          ctaLabel: 'Tambah Keyword',
          actionType: 'open_intake',
        },
      ];
    }

    const scored = findings
      .filter((f) => f.status !== 'Noise / Archived')
      .map((f) => ({
        f,
        score: calculateFindingScore(
          f,
          thresholdConfig,
          monitoredHandles,
          authorFreqMap
        ).totalScore,
      }))
      .sort((a, b) => b.score - a.score);
    const topFinding = scored[0];
    const unmappedCount = findings.filter(
      (f) =>
        isFindingIncludedInAnalysis(f) &&
        !f.quadrant &&
        (!settings.separateJournalFromEmpathy ||
          f.source !== 'Jurnal (OpenAlex)')
    ).length;

    const dominantLabel =
      painCount >= workCount && painCount >= posCount
        ? `Pain Point (${painCount})`
        : workCount >= posCount
        ? `Workaround (${workCount})`
        : `Positif (${posCount})`;

    const rawFindingsList = findings.filter(
      (f) => f.status === 'Raw / Perlu Triage'
    );
    const indicatedPainCount = rawFindingsList.filter((f) => {
      if (f.suggestedStatus === 'Pain Point') return true;
      if (f.suggestedStatus) return false;
      return (
        classifyFindingHeuristic({
          quote: f.quote,
          author: f.author,
          source: f.source,
          noiseKeywords: thresholdConfig.noiseKeywords,
        }).suggestedStatus === 'Pain Point'
      );
    }).length;

    const sentimentParts: Array<{ text: string; bold?: boolean }> =
      labeledCount === 0 && rawCount > 0
        ? [
            { text: `${rawCount} temuan perlu label sentimen`, bold: true },
            ...(indicatedPainCount > 0
              ? [
                  { text: ' (terdeteksi ' },
                  { text: `${indicatedPainCount} indikasi Pain Point`, bold: true },
                  { text: ')' },
                ]
              : []),
            ...(topFinding
              ? [
                  { text: '. Temuan dengan skor tertinggi adalah ' },
                  { text: `${topFinding.f.id} (${topFinding.score} poin)`, bold: true },
                  { text: '.' },
                ]
              : [{ text: '.' }]),
          ]
        : [
            { text: 'Sentimen didominasi ' },
            { text: dominantLabel, bold: true },
            ...(topFinding
              ? [
                  { text: '. Temuan dengan skor tertinggi adalah ' },
                  { text: `${topFinding.f.id} (${topFinding.score} poin)`, bold: true },
                  { text: '.' },
                ]
              : [{ text: '.' }]),
          ];

    const insights: PenguinInsight[] = [
      {
        id: 'fnd-sentiment',
        mood: rawCount > 0 ? 'alert' : 'curious',
        statusLabel:
          rawCount > 0
            ? 'ANALISIS SIGNAL · PERLU LABEL SENTIMEN'
            : 'ANALISIS SIGNAL · RINGKASAN SENTIMEN',
        parts: sentimentParts,
        ctaLabel:
          rawCount > 0
            ? `Filter ${rawCount} Perlu Label`
            : 'Petakan ke Empathy Map',
        actionType: rawCount > 0 ? 'go_findings_raw' : 'go_empathy',
      },
      {
        id: 'fnd-unmapped',
        mood: unmappedCount > 0 ? 'curious' : 'ready',
        statusLabel: 'ANALISIS SIGNAL · EMPATHY MAP',
        parts:
          unmappedCount > 0
            ? [
                { text: 'Masih ada ' },
                { text: `${unmappedCount} temuan aktif`, bold: true },
                { text: ' belum masuk ke kuadran Empathy Map.' },
              ]
            : [
                { text: 'Seluruh temuan aktif sudah terpetakan ke ' },
                { text: 'Empathy Map', bold: true },
                { text: '.' },
              ],
        ctaLabel: 'Buka Empathy Map',
        actionType: 'go_empathy',
      },
    ];
    return insights;
  }

  // 3. TAB EMPATHY MAP
  if (activeTab === 'Empathy Map') {
    const active = findings.filter((f) => isFindingIncludedInAnalysis(f));
    const userVoice = settings.separateJournalFromEmpathy
      ? active.filter((f) => f.source !== 'Jurnal (OpenAlex)')
      : active;
    const academicCount = active.filter(
      (f) => f.source === 'Jurnal (OpenAlex)'
    ).length;

    const quads: EmpathyQuadrant[] = ['Says', 'Thinks', 'Feels', 'Does'];
    const counts = quads.map((q) => ({
      q,
      count:
        userVoice.filter((f) => f.quadrant === q).length +
        stickyNotes.filter((s) => s.quadrant === q).length,
    }));
    const sorted = [...counts].sort((a, b) => a.count - b.count);
    const emptiest = sorted[0];
    const densest = sorted[sorted.length - 1];

    return [
      {
        id: 'emp-balance',
        mood: emptiest.count === 0 ? 'alert' : 'ready',
        statusLabel:
          emptiest.count === 0
            ? 'ANALISIS SIGNAL · KESEIMBANGAN EMPATHY MAP'
            : 'ANALISIS SIGNAL · EMPATHY MAP SEIMBANG',
        parts:
          densest.count === 0
            ? [
                { text: 'Keempat kuadran Empathy Map masih kosong. Gunakan ' },
                { text: 'Auto-Isi dengan AI', bold: true },
                { text: ' atau Tambah manual untuk mulai memetakan suara pengguna.' },
              ]
            : [
                { text: 'Bagian ' },
                {
                  text: `${getQuadrantDisplayLabel(emptiest.q)} (${emptiest.count})`,
                  bold: true,
                },
                { text: ' paling sedikit terisi dibanding ' },
                {
                  text: `${getQuadrantDisplayLabel(densest.q)} (${densest.count})`,
                  bold: true,
                },
                { text: '. Pastikan pemetaan tidak berat sebelah ke satu sudut pandang.' },
              ],
        ctaLabel:
          densest.count === 0
            ? userVoice.length === 0
              ? 'Buka Hasil Temuan'
              : 'Auto-Isi dari Hasil Temuan'
            : academicCount > 0 && settings.separateJournalFromEmpathy
            ? 'Lihat Validasi Jurnal'
            : 'Lanjut ke AI Synthesis',
        actionType:
          densest.count === 0
            ? userVoice.length === 0
              ? 'go_findings_all'
              : 'auto_populate_empathy'
            : 'go_ai_synthesis',
      },
      {
        id: 'emp-academic',
        mood: 'curious',
        statusLabel: 'ANALISIS SIGNAL · VALIDASI LITERATUR',
        parts: [
          { text: 'Terdapat ' },
          { text: `${academicCount} literatur OpenAlex`, bold: true },
          {
            text: settings.separateJournalFromEmpathy
              ? ' yang dipisahkan di bagian bawah agar 4 kuadran tetap murni suara pengguna.'
              : ' yang ikut digabungkan ke pemetaan kuadran.',
          },
        ],
        ctaLabel: 'Lanjut ke AI Synthesis',
        actionType: 'go_ai_synthesis',
      },
    ];
  }

  // 4. TAB AI SYNTHESIS
  if (activeTab === 'AI Synthesis') {
    const activeAnalysis = findings.filter((f) =>
      isFindingIncludedInAnalysis(f)
    );
    const activeAnalysisIds = new Set(activeAnalysis.map((f) => f.id));
    const readyCount = activeAnalysis.length;
    const activeClusters = (version.clusters || []).filter((c) =>
      c.findingIds.some((id) => activeAnalysisIds.has(id))
    );
    const isStale = Boolean(version.isAiStale) && activeClusters.length > 0;

    if (readyCount === 0 || activeClusters.length === 0) {
      return [
        {
          id: 'ai-no-cluster',
          mood: readyCount > 0 ? 'curious' : 'idle',
          statusLabel:
            readyCount > 0
              ? 'ANALISIS SIGNAL · AI SYNTHESIS'
              : 'ANALISIS SIGNAL · MENUNGGU BAHAN ANALISA',
          parts:
            readyCount > 0
              ? [
                  { text: 'Tersedia ' },
                  { text: `${readyCount} bahan analisa aktif`, bold: true },
                  {
                    text: ' siap dianalisis. Klik Generate Sintesis AI atau jalankan Clustering Lokal terlebih dahulu.',
                  },
                ]
              : [
                  {
                    text: 'Belum ada temuan yang dicentang “Sertakan ke Analisa” di tab Hasil Temuan.',
                  },
                ],
          ctaLabel:
            readyCount > 0 ? 'Buka Human Talk' : 'Buka Hasil Temuan',
          actionType: readyCount > 0 ? 'go_human_talk' : 'go_findings_all',
        },
      ];
    }

    if (isStale) {
      return [
        {
          id: 'ai-stale',
          mood: 'alert',
          statusLabel: 'ANALISIS SIGNAL · DATA BERUBAH',
          parts: [
            { text: 'Daftar temuan valid berubah sejak clustering terakhir. Jalankan ulang ' },
            { text: 'Clustering Lokal', bold: true },
            { text: ' agar topik terbaru ikut masuk.' },
          ],
          ctaLabel: 'Buka Human Talk',
          actionType: 'go_human_talk',
        },
      ];
    }

    const briefThemes =
      Array.isArray(version.brief?.clusterThemes) &&
      version.brief.clusterThemes.length > 0
        ? version.brief.clusterThemes
        : extractedPoints
            .filter((p) => p.validationStatus !== 'rejected')
            .map((p) => (p.editedTitle || p.title || '').trim())
            .filter(Boolean);
    const resolvedThemes =
      briefThemes.length > 0
        ? briefThemes
        : activeClusters.map((c) => c.theme).filter(Boolean);
    const themeSummary =
      resolvedThemes.slice(0, 2).join(', ') || 'Ringkasan masalah';

    return [
      {
        id: 'ai-ready',
        mood: version.brief ? 'ready' : 'curious',
        statusLabel: version.brief
          ? 'ANALISIS SIGNAL · SINTESIS SELESAI'
          : 'ANALISIS SIGNAL · EKSTRAKSI',
        parts: version.brief
          ? [
              { text: 'Topik terkuat: ' },
              {
                text: `${themeSummary}${
                  version.brief.impactLevel
                    ? ` (${version.brief.impactLevel})`
                    : ''
                }`,
                bold: true,
              },
              { text: '. Lanjutkan tinjauan poin di tab Human Talk.' },
            ]
          : [
              { text: 'Terbentuk ' },
              { text: `${activeClusters.length} topik`, bold: true },
              { text: '. Pilih topik relevan lalu klik Generate Sintesis AI.' },
            ],
        ctaLabel: 'Buka Human Talk',
        actionType: 'go_human_talk',
      },
    ];
  }

  // 5. TAB HUMAN TALK
  if (activeTab === 'Human Talk') {
    const pendingPoints = extractedPoints.filter(
      (p) => p.validationStatus === 'pending'
    );
    const agreedCount = extractedPoints.filter(
      (p) =>
        p.validationStatus === 'accurate' ||
        p.validationStatus === 'edited' ||
        p.validationStatus === 'manual'
    ).length;
    const rejectedCount = extractedPoints.filter(
      (p) => p.validationStatus === 'rejected'
    ).length;
    const topPending = [...pendingPoints].sort(
      (a, b) => b.evidenceIds.length - a.evidenceIds.length
    )[0];

    if (extractedPoints.length === 0) {
      return [
        {
          id: 'ht-empty',
          mood: 'idle',
          statusLabel: 'ANALISIS SIGNAL · BELUM ADA POIN',
          parts: [
            { text: 'Belum ada poin kandidat. Buat ringkasan dari ' },
            { text: 'AI Synthesis', bold: true },
            { text: ' atau buat poin manual.' },
          ],
          ctaLabel: 'Kembali ke AI Synthesis',
          actionType: 'go_ai_synthesis',
        },
      ];
    }

    return [
      {
        id: 'ht-progress',
        mood: pendingPoints.length > 0 ? 'curious' : 'ready',
        statusLabel:
          pendingPoints.length > 0
            ? 'ANALISIS SIGNAL · PERLU TINJAUAN'
            : 'ANALISIS SIGNAL · SIAP KE MOSCOW',
        parts:
          pendingPoints.length > 0
            ? [
                { text: `${pendingPoints.length} poin`, bold: true },
                { text: ' menunggu keputusan.' },
                ...(topPending
                  ? [
                      { text: ' Tinjau poin prioritas “' },
                      {
                        text: (topPending.editedTitle || topPending.title).trim(),
                        bold: true,
                      },
                      { text: '” sebelum menyusun prioritas MoSCoW.' },
                    ]
                  : [{ text: ' Tinjau poin sebelum menyusun prioritas MoSCoW.' }]),
              ]
            : [
                { text: 'Seluruh ' },
                { text: `${extractedPoints.length} poin`, bold: true },
                {
                  text: ` telah ditinjau (${agreedCount} disepakati, ${rejectedCount} ditolak). Lanjutkan penyusunan urutan di `,
                },
                { text: 'MoSCoW', bold: true },
                { text: '.' },
              ],
        ctaLabel: 'Lanjut ke MoSCoW',
        actionType: 'go_moscow',
      },
    ];
  }

  // 6. TAB MOSCOW
  if (activeTab === 'MoSCoW') {
    const items = getEffectiveMoscowItems(version);
    const mustCount = items.filter((i) => i.category === 'Must-Have').length;
    const couldCount = items.filter((i) => i.category === 'Could-Have').length;
    const wontCount = items.filter((i) => i.category === "Won't-Have").length;
    const pendingCount = items.filter(
      (i) => i.validationStatus === 'pending'
    ).length;
    const mustPct =
      items.length > 0 ? Math.round((mustCount / items.length) * 100) : 0;

    if (items.length === 0) {
      return [
        {
          id: 'msc-empty',
          mood: 'idle',
          statusLabel: 'ANALISIS SIGNAL · PAPAN KOSONG',
          parts: [
            { text: 'Belum ada poin prioritas pada versi ' },
            { text: version.label, bold: true },
            {
              text: '. Validasi poin di Human Talk atau tambah poin langsung di kolom.',
            },
          ],
          ctaLabel: 'Cek Human Talk',
          actionType: 'go_human_talk',
        },
      ];
    }

    if (mustCount === 0) {
      return [
        {
          id: 'msc-no-must',
          mood: 'alert',
          statusLabel: 'ANALISIS SIGNAL · PRIORITAS INTI BELUM ADA',
          parts: [
            { text: 'Dari ' },
            { text: `${items.length} poin`, bold: true },
            {
              text: ` di papan, belum ada satu pun di ${getMoscowDisplayLabel('Must-Have')}. Pindahkan minimal 1 poin paling kritis ke Must-Have (wajib segera) agar target rilis jelas.`,
            },
          ],
          ctaLabel: 'Buka Human Talk',
          actionType: 'go_human_talk',
        },
      ];
    }

    if (pendingCount > 0) {
      return [
        {
          id: 'msc-pending-validation',
          mood: 'curious',
          statusLabel: 'ANALISIS SIGNAL · PERLU VALIDASI TIM',
          parts: [
            { text: 'Masih ada ' },
            { text: `${pendingCount} poin kandidat AI`, bold: true },
            {
              text: ' berstatus Perlu Validasi. Konfirmasi poin tersebut di Human Talk sebelum mengunci keputusan akhir di Resume.',
            },
          ],
          ctaLabel: 'Validasi di Human Talk',
          actionType: 'go_human_talk',
        },
      ];
    }

    const noScopeBoundary =
      items.length >= 5 && couldCount === 0 && wontCount === 0;
    const isScopeCreep = (items.length >= 2 && mustPct > 60) || noScopeBoundary;
    return [
      {
        id: 'msc-balance',
        mood: isScopeCreep ? 'alert' : 'ready',
        statusLabel: isScopeCreep
          ? 'ANALISIS SIGNAL · RISIKO SCOPE CREEP'
          : items.length < 3
          ? 'ANALISIS SIGNAL · PAPAN AWAL'
          : 'ANALISIS SIGNAL · DISTRIBUSI SEHAT',
        parts: noScopeBoundary
          ? [
              { text: 'Semua ' },
              { text: `${items.length} poin`, bold: true },
              {
                text: " menumpuk di Must-Have / Should-Have tanpa batas cakupan. Geser sebagian ke Could-Have atau Won't-Have agar target realistis.",
              },
            ]
          : isScopeCreep
          ? [
              { text: 'Sebanyak ' },
              {
                text: `${mustPct}% poin (${mustCount}/${items.length})`,
                bold: true,
              },
              {
                text: ' menumpuk di Must-Have. Pindahkan sebagian ke Should-Have agar beban rilis tetap realistis.',
              },
            ]
          : items.length < 3
          ? [
              { text: 'Baru ' },
              { text: `${items.length} poin prioritas`, bold: true },
              {
                text: ' di papan. Tambahkan poin lain atau validasi kandidat di Human Talk agar distribusi prioritas bisa dinilai.',
              },
            ]
          : [
              { text: 'Distribusi prioritas seimbang dengan ' },
              { text: `${mustCount} Must-Have (${mustPct}%)`, bold: true },
              { text: ' dari total ' },
              { text: `${items.length} poin`, bold: true },
              { text: ' tervalidasi. Lihat ringkasannya di Resume.' },
            ],
        ctaLabel: 'Lihat Resume',
        actionType: 'go_resume',
      },
    ];
  }

  // 7. TAB RESUME
  const moscowItems = getEffectiveMoscowItems(version);
  const mustCount = moscowItems.filter((i) => i.category === 'Must-Have').length;
  const aiPts = extractedPoints.filter((p) => p.validationStatus !== 'manual');
  const accPts = aiPts.filter((p) => p.validationStatus === 'accurate').length;
  const accPct =
    aiPts.length > 0 ? Math.round((accPts / aiPts.length) * 100) : 0;

  return [
    {
      id: 'res-ready',
      mood: 'ready',
      statusLabel: 'ANALISIS SIGNAL · RESUME RISET',
      parts: [
        { text: 'Versi ' },
        { text: version.label, bold: true },
        { text: ' merangkum ' },
        { text: `${keywords.length} keyword`, bold: true },
        { text: ', ' },
        { text: `${validCount} temuan valid`, bold: true },
        // Accuracy only means something once AI points were reviewed in Human Talk.
        ...(aiPts.length > 0
          ? [{ text: ', akurasi ' }, { text: `${accPct}%`, bold: true }]
          : []),
        { text: ', dan ' },
        { text: `${mustCount} prioritas Must-Have`, bold: true },
        { text: '.' },
      ],
      ctaLabel: 'Aktifkan Mode Baca Penuh',
      actionType: 'toggle_reader_mode',
    },
  ];
}
