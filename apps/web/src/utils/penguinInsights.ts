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
} from '@signal/shared';
import { getEffectiveMoscowItems } from '@/lib/workspaceDefaults';
import type { PenguinMood } from '@/components/AnimatedPenguinCharacter';

export type PenguinActionType =
  | 'open_intake'
  | 'go_findings_raw'
  | 'go_findings_keyword'
  | 'go_empathy'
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
  ctaLabel: string;
  actionType: PenguinActionType;
  actionPayload?: string;
}

export function generateTabInsights(
  activeTab: ActiveTab,
  version: ResearchVersion,
  settings: WorkspaceSettings,
  thresholdConfig: ThresholdConfig,
  monitoredAccounts: MonitoredAccount[] = []
): PenguinInsight[] {
  const keywords = version.keywords || [];
  const findings = version.findings || [];
  const stickyNotes = version.stickyNotes || [];
  const extractedPoints = version.extractedPoints || [];
  const humanComments = version.humanComments || [];
  const monitoredHandles = monitoredAccounts.map((a) => a.handle);
  const authorFreqMap = buildAuthorFrequencyMap(findings);

  const rawCount = findings.filter((f) => f.status === 'Raw / Perlu Triage').length;
  const painCount = findings.filter((f) => f.status === 'Pain Point').length;
  const workCount = findings.filter((f) => f.status === 'Workaround').length;
  const posCount = findings.filter(
    (f) => f.status === 'Positif / Delighter'
  ).length;
  const noiseCount = findings.filter((f) => f.status === 'Noise / Archived').length;
  const validCount = painCount + workCount + posCount;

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
    if (keywords.length === 0 || findings.length === 0) {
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
          ctaLabel: 'Tambah Keyword Pertama',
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
        statusLabel: 'ANALISIS SIGNAL · PERLU PERHATIAN',
        parts: [
          { text: 'Ada ' },
          { text: `${rawCount} temuan Raw`, bold: true },
          { text: ' menunggu dipilah. Keluhan paling dominan saat ini adalah ' },
          { text: `Pain Point (${painPct}%)`, bold: true },
          ...(topPainKw && topPainKw.pain > 0
            ? [
                { text: ' dari keyword ' },
                { text: topPainKw.kw.query, bold: true },
                { text: '.' },
              ]
            : [{ text: '.' }]),
        ],
        ctaLabel: `Mulai Triage ${rawCount} Raw`,
        actionType: 'go_findings_raw',
      });
    }

    insights.push({
      id: 'kw-quality',
      mood: 'curious',
      statusLabel: 'ANALISIS SIGNAL · KUALITAS SINYAL',
      parts: [
        { text: 'Tercatat ' },
        { text: `${validCount} temuan valid`, bold: true },
        { text: ' berbanding ' },
        { text: `${noiseCount} noise`, bold: true },
        { text: ', dengan ' },
        { text: `${mentionCount} item`, bold: true },
        { text: ' lolos radar Mention Collection.' },
      ],
      ctaLabel: 'Buka Hasil Temuan',
      actionType: 'go_findings_keyword',
    });

    if (rawCount === 0 && validCount > 0) {
      insights.unshift({
        id: 'kw-ready',
        mood: 'ready',
        statusLabel: 'ANALISIS SIGNAL · SIAP LANJUT',
        parts: [
          { text: 'Seluruh ' },
          { text: `${validCount} temuan valid`, bold: true },
          { text: ' sudah bersih dari antrean Raw. Siap dipetakan ke ' },
          { text: 'Empathy Map', bold: true },
          { text: ' atau diklusterkan di AI Synthesis.' },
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
          statusLabel: 'ANALISIS SIGNAL · KANVAS KOSONG',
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
        f.status !== 'Noise / Archived' &&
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

    const insights: PenguinInsight[] = [
      {
        id: 'fnd-sentiment',
        mood: rawCount > 0 ? 'alert' : 'curious',
        statusLabel:
          rawCount > 0
            ? 'ANALISIS SIGNAL · PERLU TRIAGE'
            : 'ANALISIS SIGNAL · RINGKASAN SENTIMEN',
        parts: [
          { text: 'Sentimen didominasi ' },
          { text: dominantLabel, bold: true },
          ...(topFinding
            ? [
                { text: '. Sinyal dengan skor tertinggi adalah ' },
                { text: `${topFinding.f.id} (${topFinding.score} poin)`, bold: true },
                { text: '.' },
              ]
            : [{ text: '.' }]),
        ],
        ctaLabel:
          rawCount > 0
            ? `Filter ${rawCount} Raw`
            : 'Petakan ke Empathy Map',
        actionType: rawCount > 0 ? 'go_findings_raw' : 'go_empathy',
      },
      {
        id: 'fnd-unmapped',
        mood: unmappedCount > 0 ? 'curious' : 'ready',
        statusLabel: 'ANALISIS SIGNAL · KESIAPAN EMPATHY MAP',
        parts:
          unmappedCount > 0
            ? [
                { text: 'Masih ada ' },
                { text: `${unmappedCount} temuan aktif`, bold: true },
                { text: ' yang belum dipetakan ke kuadran Empathy Map.' },
              ]
            : [
                { text: 'Semua temuan aktif sudah terpetakan rapi ke ' },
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
    const active = findings.filter((f) => f.status !== 'Noise / Archived');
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
            ? 'ANALISIS SIGNAL · KESEIMBANGAN KUADRAN'
            : 'ANALISIS SIGNAL · EMPATHY MAP SEIMBANG',
        parts:
          densest.count === 0
            ? [
                { text: 'Keempat kuadran masih kosong. Klik ' },
                { text: 'Tambah', bold: true },
                { text: ' pada kuadran mana pun untuk mengambil kutipan dari Hasil Temuan.' },
              ]
            : [
                { text: 'Kuadran ' },
                { text: `${emptiest.q} (${emptiest.count})`, bold: true },
                { text: ' paling sedikit terisi dibanding ' },
                { text: `${densest.q} (${densest.count})`, bold: true },
                { text: '. Pastikan empati tidak bias ke satu sudut pandang.' },
              ],
        ctaLabel: 'Lanjut ke AI Synthesis',
        actionType: 'go_ai_synthesis',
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
    const cleanFindings = findings.filter(
      (f) => f.status === 'Pain Point' || f.status === 'Workaround'
    );
    const isStale =
      version.clusters.length > 0 &&
      version.clusters
        .filter((c) => !c.isManual)
        .flatMap((c) => c.findingIds)
        .sort()
        .join(',') !==
        cleanFindings
          .map((f) => f.id)
          .sort()
          .join(',');

    if (version.clusters.length === 0) {
      return [
        {
          id: 'ai-no-cluster',
          mood: 'idle',
          statusLabel: 'ANALISIS SIGNAL · SIAP CLUSTERING',
          parts: [
            { text: 'Tersedia ' },
            { text: `${cleanFindings.length} temuan Pain/Workaround`, bold: true },
            { text: '. Jalankan Clustering Lokal (0 token) untuk mengelompokkan pola keluhan.' },
          ],
          ctaLabel: settings.strictZeroAI
            ? 'Tambah Poin di Human Talk'
            : 'Review di Human Talk',
          actionType: 'go_human_talk',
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
          ctaLabel: 'Review di Human Talk',
          actionType: 'go_human_talk',
        },
      ];
    }

    return [
      {
        id: 'ai-ready',
        mood: version.brief ? 'ready' : 'curious',
        statusLabel: version.brief
          ? 'ANALISIS SIGNAL · SINTESIS SIAP'
          : 'ANALISIS SIGNAL · SIAP EKSTRAKSI',
        parts: version.brief
          ? [
              { text: 'Topik terkuat: ' },
              {
                text: `${version.brief.clusterThemes.slice(0, 2).join(', ')} (${version.brief.impactLevel})`,
                bold: true,
              },
              { text: '. Lanjutkan validasi akurasi bersama Anda di Human Talk.' },
            ]
          : [
              { text: 'Terbentuk ' },
              { text: `${version.clusters.length} cluster`, bold: true },
              { text: '. Pilih cluster relevan lalu klik Ekstrak & Sintesis AI.' },
            ],
        ctaLabel: 'Review di Human Talk',
        actionType: 'go_human_talk',
      },
    ];
  }

  // 5. TAB HUMAN TALK
  if (activeTab === 'Human Talk') {
    const aiPoints = extractedPoints.filter(
      (p) => p.validationStatus !== 'manual'
    );
    const pendingPoints = extractedPoints.filter(
      (p) => p.validationStatus === 'pending'
    );
    const accurateCount = aiPoints.filter(
      (p) => p.validationStatus === 'accurate'
    ).length;
    const accuracyPct =
      aiPoints.length > 0
        ? Math.round((accurateCount / aiPoints.length) * 100)
        : 0;
    const openThreads = humanComments.filter((c) => !c.resolved).length;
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
            { text: 'Belum ada poin kandidat untuk direview. Ekstrak dari ' },
            { text: 'AI Synthesis', bold: true },
            { text: ' atau klik Tambah Poin manual.' },
          ],
          ctaLabel: 'Kembali ke AI Synthesis',
          actionType: 'go_ai_synthesis',
        },
      ];
    }

    return [
      {
        id: 'ht-progress',
        mood:
          pendingPoints.length > 0 || openThreads > 0 ? 'curious' : 'ready',
        statusLabel:
          pendingPoints.length > 0
            ? 'ANALISIS SIGNAL · PROGRES VALIDASI'
            : 'ANALISIS SIGNAL · VALIDASI SELESAI',
        parts:
          pendingPoints.length > 0
            ? [
                { text: 'Masih ada ' },
                { text: `${pendingPoints.length} poin belum direview`, bold: true },
                { text: ` (Akurasi AI saat ini ${accuracyPct}% vs target ${settings.humanTalkAccuracyTarget}%).` },
                ...(topPending
                  ? [
                      { text: ' Disarankan cek ' },
                      {
                        text: `${topPending.id} (${topPending.evidenceIds.length} bukti)`,
                        bold: true,
                      },
                      { text: ' terlebih dahulu.' },
                    ]
                  : []),
              ]
            : [
                { text: 'Seluruh poin sudah direview dengan akurasi ' },
                { text: `${accuracyPct}%`, bold: true },
                { text: ' dan ' },
                { text: `${openThreads} diskusi terbuka`, bold: true },
                { text: '. Siap dikunci di MoSCoW.' },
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
    const mustPct =
      items.length > 0 ? Math.round((mustCount / items.length) * 100) : 0;

    if (items.length === 0) {
      return [
        {
          id: 'msc-empty',
          mood: 'idle',
          statusLabel: 'ANALISIS SIGNAL · PAPAN KOSONG',
          parts: [
            { text: 'Belum ada item prioritas pada versi ' },
            { text: version.label, bold: true },
            { text: '. Validasi poin di Human Talk atau tambah item langsung di kolom.' },
          ],
          ctaLabel: 'Cek Human Talk',
          actionType: 'go_human_talk',
        },
      ];
    }

    const isScopeCreep = items.length >= 3 && mustPct > 60;
    return [
      {
        id: 'msc-balance',
        mood: isScopeCreep ? 'alert' : 'ready',
        statusLabel: isScopeCreep
          ? 'ANALISIS SIGNAL · RISIKO SCOPE CREEP'
          : 'ANALISIS SIGNAL · DISTRIBUSI SEHAT',
        parts: isScopeCreep
          ? [
              { text: 'Sebanyak ' },
              { text: `${mustPct}% item (${mustCount}/${items.length})`, bold: true },
              { text: ' menumpuk di Must-Have. Pertimbangkan memindahkan sebagian ke Should-Have agar sprint realistis.' },
            ]
          : [
              { text: 'Distribusi prioritas terlihat seimbang dengan ' },
              { text: `${mustCount} Must-Have`, bold: true },
              { text: ' dari total ' },
              { text: `${items.length} item`, bold: true },
              { text: '. Siap dirangkum di Resume.' },
            ],
        ctaLabel: 'Lihat Resume Akhir',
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
      statusLabel: 'ANALISIS SIGNAL · SIAP PRESENTASI',
      parts: [
        { text: 'Ringkasan ' },
        { text: version.label, bold: true },
        { text: ' merangkum ' },
        { text: `${keywords.length} keyword`, bold: true },
        { text: ', ' },
        { text: `${validCount} temuan valid`, bold: true },
        { text: ', akurasi ' },
        { text: `${accPct}%`, bold: true },
        { text: ', dan ' },
        { text: `${mustCount} prioritas Must-Have`, bold: true },
        { text: '.' },
      ],
      ctaLabel: 'Aktifkan Mode Baca Penuh',
      actionType: 'toggle_reader_mode',
    },
  ];
}
