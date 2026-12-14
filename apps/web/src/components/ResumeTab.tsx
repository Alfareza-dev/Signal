'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Maximize2,
  Minimize2,
  Printer,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AiExecutionOverrideMode,
  EmpathyQuadrant,
  MoscowCategory,
  ResearchVersion,
  WorkspaceSettings,
} from '@/types/problemhub';
import {
  getEffectiveExtractedPoints,
  getEffectiveMoscowItems,
} from '@/lib/workspaceDefaults';
import { AiActionControl } from './AiActionControl';
import {
  getQuadrantDisplayLabel,
  isFindingIncludedInAnalysis,
} from '@signal/shared';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import { SourceBadge } from './SourceBadge';
import { Badge, Button, DropdownMenu } from '@/components/ui';

interface ResumeTabProps {
  projectName: string;
  projectDescription: string;
  version: ResearchVersion;
  settings: WorkspaceSettings;
  aiMode?: AiExecutionOverrideMode;
  onAiModeChange?: (mode: AiExecutionOverrideMode) => void;
  isGeneratingAi?: boolean;
  onGenerateAi?: (mode: AiExecutionOverrideMode) => Promise<void>;
  onOpenSettings?: () => void;
  isReaderMode: boolean;
  onToggleReaderMode: () => void;
  onGoToMoscow?: () => void;
}

const QUADRANTS: { key: EmpathyQuadrant; label: string }[] = [
  { key: 'Says', label: getQuadrantDisplayLabel('Says') },
  { key: 'Thinks', label: getQuadrantDisplayLabel('Thinks') },
  { key: 'Feels', label: getQuadrantDisplayLabel('Feels') },
  { key: 'Does', label: getQuadrantDisplayLabel('Does') },
];

const MOSCOW_ORDER: {
  category: MoscowCategory;
  title: string;
  accentCls: string;
}[] = [
  {
    category: 'Must-Have',
    title: 'Must-Have',
    accentCls: 'border-l-4 border-l-rose-500 pl-3',
  },
  {
    category: 'Should-Have',
    title: 'Should-Have',
    accentCls: 'border-l-4 border-l-amber-500 pl-3',
  },
  {
    category: 'Could-Have',
    title: 'Could-Have',
    accentCls: 'border-l-2 border-l-zinc-400 pl-3',
  },
  {
    category: "Won't-Have",
    title: "Won't-Have",
    accentCls: 'border-l-2 border-l-zinc-300 pl-3',
  },
];

export function ResumeTab({
  projectName,
  projectDescription,
  version,
  settings,
  aiMode = 'local',
  onAiModeChange,
  isGeneratingAi = false,
  onGenerateAi,
  onOpenSettings,
  isReaderMode,
  onToggleReaderMode,
  onGoToMoscow,
}: ResumeTabProps) {
  const [isAppendixOpen, setIsAppendixOpen] = useState(false);
  const [exportSections, setExportSections] = useState({
    keywords: true,
    empathySummary: true,
    humanTalkAccuracy: true,
    researchNotes: true,
    evidenceQuotes: true,
  });
  const [copiedMd, setCopiedMd] = useState(false);

  useEffect(() => {
    if (!isReaderMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onToggleReaderMode();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isReaderMode, onToggleReaderMode]);

  const keywords = version.keywords || [];
  const findings = version.findings || [];
  const stickyNotes = version.stickyNotes || [];
  const pdfSections = exportSections;
  const activeExportCount = Object.values(exportSections).filter(Boolean).length;

  const validFindings = useMemo(
    () => findings.filter((f) => isFindingIncludedInAnalysis(f)),
    [findings]
  );

  const painCount = validFindings.filter(
    (f) => f.sentimentLabel === 'pain' || f.status === 'Pain Point'
  ).length;
  const workCount = validFindings.filter(
    (f) => f.sentimentLabel === 'workaround' || f.status === 'Workaround'
  ).length;
  const posCount = validFindings.filter(
    (f) =>
      f.sentimentLabel === 'positive' || f.status === 'Positif / Delighter'
  ).length;
  const sentimentTotal = Math.max(1, painCount + workCount + posCount);

  const aiPoints = getEffectiveExtractedPoints(version).filter(
    (p) => p.validationStatus !== 'manual'
  );
  const accurateCount = aiPoints.filter(
    (p) => p.validationStatus === 'accurate'
  ).length;
  const accuracyPct =
    aiPoints.length > 0
      ? Math.round((accurateCount / aiPoints.length) * 100)
      : 0;

  const moscowItems = useMemo(() => getEffectiveMoscowItems(version), [version]);

  const userVoiceFindings = useMemo(
    () =>
      settings.separateJournalFromEmpathy
        ? validFindings.filter((f) => f.source !== 'Jurnal (OpenAlex)')
        : validFindings,
    [validFindings, settings.separateJournalFromEmpathy]
  );

  const academicFindings = useMemo(
    () => validFindings.filter((f) => f.source === 'Jurnal (OpenAlex)'),
    [validFindings]
  );

  const fallbackSummary = useMemo(() => {
    if (validFindings.length === 0) {
      return 'Belum ada temuan aktif yang dirangkum. Tarik data dari tab Keyword lalu centang “Sertakan menjadi bahan analisa” di Hasil Temuan.';
    }
    if (version.brief?.problemStatement) {
      return version.brief.problemStatement;
    }
    return `Dari ${validFindings.length} temuan aktif pada ${keywords.length} keyword riset, tercatat ${painCount} Pain Point, ${workCount} Workaround, dan ${posCount} Positif. Jalankan AI Synthesis untuk menyusun laporan terstruktur.`;
  }, [
    version.brief,
    validFindings.length,
    keywords.length,
    painCount,
    workCount,
    posCount,
  ]);

  const todayFormatted = useMemo(
    () =>
      new Date().toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    []
  );

  const buildMarkdownReport = () => {
    const appendixParts: string[] = [];
    if (pdfSections.keywords && keywords.length > 0) {
      appendixParts.push(
        `### Daftar Keyword (${keywords.length})\n` +
          keywords
            .map((kw) => {
              const count = findings.filter((f) => f.keywordId === kw.id).length;
              return `- \`${kw.query}\` (${count} data)`;
            })
            .join('\n')
      );
    }
    if (pdfSections.evidenceQuotes && validFindings.length > 0) {
      appendixParts.push(
        `### Lampiran Bukti Kutipan (${Math.min(12, validFindings.length)}/${validFindings.length})\n` +
          validFindings
            .slice(0, 12)
            .map((f) => `- **${f.id}** (${f.source}): “${f.quote}”`)
            .join('\n')
      );
    }

    return [
      `# Resume Riset: ${projectName} (${version.label})`,
      `Tanggal: ${todayFormatted}`,
      `Deskripsi: ${projectDescription}`,
      ``,
      `## Metrik Kunci`,
      `- Keyword: ${keywords.length}`,
      `- Bahan Analisa Aktif: ${validFindings.length}`,
      ...(pdfSections.humanTalkAccuracy
        ? [`- Akurasi Human Talk: ${accurateCount}/${aiPoints.length} (${accuracyPct}%)`]
        : []),
      `- Poin Prioritas MoSCoW: ${moscowItems.length}`,
      ``,
      `## 01 · Intisari Masalah`,
      fallbackSummary,
      ``,
      `## 02 · Keputusan Prioritas MoSCoW`,
      ...MOSCOW_ORDER.map((col) => {
        const items = moscowItems
          .filter((i) => i.category === col.category)
          .map((i) => `- **${i.title}**${i.notes ? `: ${i.notes}` : ''}`);
        return `### ${col.title}\n${items.join('\n') || '- Belum ada poin'}`;
      }),
      ...(pdfSections.empathySummary
        ? [
            ``,
            `## 03 · Intisari Suara Pengguna (Empathy Map)`,
            ...QUADRANTS.map((q) => {
              const items = userVoiceFindings
                .filter((f) => f.quadrant === q.key)
                .slice(0, 3)
                .map((f) => `- [${f.id}] "${f.quote}"`);
              const stickies = stickyNotes
                .filter((s) => s.quadrant === q.key)
                .slice(0, 3)
                .map((s) => `- [Manual] ${s.text}`);
              return `### ${q.label}\n${[...items, ...stickies].join('\n') || '- Kosong'}`;
            }),
          ]
        : []),
      ...(pdfSections.researchNotes && version.researchNotes?.trim()
        ? [``, `## 04 · Catatan & Konteks Riset`, version.researchNotes.trim()]
        : []),
      ...(appendixParts.length > 0
        ? [``, `## 05 · Lampiran Data & Bukti`, ...appendixParts]
        : []),
    ].join('\n');
  };

  const handleCopyMarkdown = async () => {
    const md = buildMarkdownReport();
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMd(true);
      window.setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      handleExportMarkdown();
    }
  };

  const handleExportMarkdown = () => {
    const slug = projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const md = buildMarkdownReport();

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `signal-resume-${slug || 'project'}-${version.label}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const appendixCount =
    keywords.length + academicFindings.length + validFindings.length;

  return (
    <div className="h-full overflow-y-auto bg-[#F4EFE2] print:bg-[#FBF8F0] print:overflow-visible">
      <style>{`@media print { @page { size: A4 portrait; margin: 12mm; } }`}</style>
      <motion.div
        layout
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-4 print:p-0 print:max-w-none"
      >
        {/* A. Minimalist Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            {isReaderMode ? (
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                onClick={onToggleReaderMode}
              >
                Kembali ke Workspace
              </Button>
            ) : (
              <span className="text-xs font-medium text-[#5B5A6E]">
                Ringkasan Versi{' '}
                <span className="font-mono font-semibold text-[#121224]">
                  {version.label}
                </span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onGenerateAi && (
              <AiActionControl
                settings={settings}
                mode={aiMode}
                onModeChange={onAiModeChange}
                onExecute={onGenerateAi}
                onOpenSettings={onOpenSettings}
                buttonLabel="Generate / Perbarui"
                loadingLabel="Memperbarui…"
                isLoading={isGeneratingAi}
                size="sm"
                variant="secondary"
              />
            )}
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={
                isReaderMode ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )
              }
              onClick={onToggleReaderMode}
            >
              {isReaderMode ? 'Keluar Mode Baca' : 'Mode Baca Penuh'}
            </Button>

            <DropdownMenu
              align="right"
              trigger={(open, toggle) => (
                <Button
                  variant="secondary"
                  size="sm"
                  leadingIcon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                  trailingIcon={<ChevronDown className="w-3.5 h-3.5" />}
                  onClick={toggle}
                  aria-expanded={open}
                >
                  Opsi Export ({activeExportCount}/5)
                </Button>
              )}
            >
              {(close) => (
                <div className="w-72 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#DFD7C5]">
                    <span className="text-xs font-bold text-[#121224]">
                      Bagian pada Export &amp; PDF
                    </span>
                    {activeExportCount < 5 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExportSections({
                            keywords: true,
                            empathySummary: true,
                            humanTalkAccuracy: true,
                            researchNotes: true,
                            evidenceQuotes: true,
                          })
                        }
                        className="text-[11px] font-semibold text-[#1D28F2] hover:underline cursor-pointer"
                      >
                        Pilih Semua
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {(
                      [
                        { key: 'keywords', label: 'Daftar Keyword' },
                        { key: 'empathySummary', label: 'Ringkasan Empathy Map' },
                        {
                          key: 'humanTalkAccuracy',
                          label: 'Skor Akurasi Human Talk',
                        },
                        { key: 'researchNotes', label: 'Catatan Riset' },
                        {
                          key: 'evidenceQuotes',
                          label: 'Lampiran Bukti Kutipan (FND-xxx)',
                        },
                      ] as const
                    ).map((item) => (
                      <label
                        key={item.key}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[#F4EFE2] cursor-pointer text-xs text-[#121224] transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={exportSections[item.key]}
                          onChange={(e) =>
                            setExportSections((prev) => ({
                              ...prev,
                              [item.key]: e.target.checked,
                            }))
                          }
                          className="accent-[#1D28F2] w-3.5 h-3.5 shrink-0"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-[#DFD7C5] flex items-center justify-between gap-2 text-[11px] text-[#5B5A6E]">
                    <span>Format kertas PDF: A4</span>
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        window.print();
                      }}
                      className="font-semibold text-[#1D28F2] hover:underline cursor-pointer"
                    >
                      Cetak PDF →
                    </button>
                  </div>
                </div>
              )}
            </DropdownMenu>

            <Button
              variant="secondary"
              size="sm"
              leadingIcon={
                copiedMd ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )
              }
              onClick={handleCopyMarkdown}
            >
              {copiedMd ? 'Tersalin' : 'Salin Markdown'}
            </Button>

            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<Download className="w-3.5 h-3.5" />}
              onClick={handleExportMarkdown}
            >
              Download (.md)
            </Button>

            <Button
              variant="primary"
              size="sm"
              leadingIcon={<Printer className="w-3.5 h-3.5" />}
              onClick={() => window.print()}
            >
              Cetak / Simpan PDF
            </Button>
          </div>
        </div>

        {/* B. Centered Editorial Document Canvas */}
        <article className="bg-[#FCFBF7] print:bg-white border border-[#DFD7C5] rounded-xl px-8 py-10 md:px-12 space-y-8 shadow-[0_2px_12px_rgba(18,18,36,0.05)] print:border-0 print:rounded-none print:shadow-none print:px-0 print:py-0">
          {/* 1. Header Dokumen Editorial */}
          <header className="space-y-4 pb-6 border-b-[2px] border-dotted border-[#B9B6CC]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#1A1AFF]">
                  RESUME RISET · {version.label}
                </span>
                <span className="text-[#B9B6CC]">·</span>
                <span className="font-mono text-[10.5px] text-[#5B5A6E]">
                  {todayFormatted}
                </span>
              </div>
              <DotMatrixPenguin mode="filled" size={22} />
            </div>

            <div className="space-y-1.5">
              <h1 className="disp text-2xl sm:text-3xl font-bold tracking-tight text-[#121224]">
                {projectName}
              </h1>
              {projectDescription && (
                <p className="text-sm text-[#5B5A6E] leading-relaxed">
                  {projectDescription}
                </p>
              )}
            </div>

            {/* 4 Metrik Kunci Inline */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs">
              <div>
                <span className="text-[#5B5A6E]">Keyword: </span>
                <span className="font-mono font-bold text-[#121224] tabular-nums">
                  {keywords.length}
                </span>
              </div>
              <div>
                <span className="text-[#5B5A6E]">Temuan Valid: </span>
                <span className="font-mono font-bold text-[#121224] tabular-nums">
                  {validFindings.length}
                </span>
              </div>
              <div
                className={
                  pdfSections.humanTalkAccuracy ? '' : 'hidden'
                }
              >
                <span className="text-[#5B5A6E]">Akurasi Validasi: </span>
                <span className="font-mono font-bold text-[#121224] tabular-nums">
                  {aiPoints.length > 0 ? `${accuracyPct}%` : '-'}
                </span>
              </div>
              <div>
                <span className="text-[#5B5A6E]">Poin Prioritas: </span>
                <span className="font-mono font-bold text-[#121224] tabular-nums">
                  {moscowItems.length}
                </span>
              </div>
            </div>
          </header>

          {/* 2. 01 · Intisari Masalah (Executive Summary) */}
          <section className="space-y-3 print-avoid-break">
            <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#5B5A6E]">
              01 · Intisari Masalah
            </h2>
            <p className="text-sm leading-relaxed text-[#121224]">
              {fallbackSummary}
            </p>

            {/* Thin Sentiment Proportion Line + Impact Matrix */}
            <div className="pt-1 space-y-2">
              <div className="w-full h-1.5 rounded-full bg-[#EAE5D6] overflow-hidden flex">
                <div
                  className="h-full bg-rose-500"
                  style={{ width: `${(painCount / sentimentTotal) * 100}%` }}
                />
                <div
                  className="h-full bg-amber-400"
                  style={{ width: `${(workCount / sentimentTotal) * 100}%` }}
                />
                <div
                  className="h-full bg-emerald-500"
                  style={{ width: `${(posCount / sentimentTotal) * 100}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B5A6E]">
                <div className="flex items-center gap-4">
                  <span>Pain Point: {painCount}</span>
                  <span>Workaround: {workCount}</span>
                  <span>Positif: {posCount}</span>
                </div>
                {version.brief && (
                  <div className="font-mono text-[11px] text-[#121224]">
                    Impact: R {version.brief.impactMatrix?.reach ?? 0} · S{' '}
                    {version.brief.impactMatrix?.severity ?? 0} · V{' '}
                    {version.brief.impactMatrix?.virality ?? 0} (
                    {version.brief.impactLevel})
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 3. 02 · Keputusan Prioritas MoSCoW */}
          <section className="space-y-3.5 pt-2 border-t border-[#DFD7C5] print-avoid-break">
            <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#5B5A6E]">
              02 · Keputusan Prioritas MoSCoW
            </h2>

            {moscowItems.length === 0 ? (
              <p className="text-xs text-[#5B5A6E] italic">
                Belum ada poin prioritas MoSCoW pada versi ini.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {MOSCOW_ORDER.map((col) => {
                  const items = moscowItems.filter(
                    (i) => i.category === col.category
                  );
                  if (items.length === 0) return null;
                  return (
                    <div key={col.category} className={`space-y-2 ${col.accentCls}`}>
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold text-[#121224]">
                          {col.title}
                        </h3>
                        <span className="font-mono text-[10.5px] text-[#5B5A6E]">
                          {items.length}
                        </span>
                      </div>
                      <ul className="space-y-1.5">
                        {items.map((item) => {
                          const isQuickWin =
                            item.impactLevel === 'High' &&
                            item.effortLevel === 'Small';
                          const isPending =
                            item.validationStatus === 'pending';
                          return (
                            <li
                              key={item.id}
                              className="text-xs text-[#121224] leading-snug"
                            >
                              <span className="font-medium">{item.title}</span>
                              {isQuickWin && (
                                <span className="ml-1.5 inline-block px-1.5 py-0.2 rounded bg-[#EEF0FF] border border-[#CFD6FF] text-[10px] font-semibold text-[#1D28F2]">
                                  Quick Win
                                </span>
                              )}
                              {isPending && (
                                <span className="ml-1.5 inline-block px-1.5 py-0.2 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                                  Perlu Validasi
                                </span>
                              )}
                              {(item.evidenceCount ?? 0) > 0 && (
                                <span className="ml-1.5 text-[10.5px] font-mono text-[#5B5A6E]">
                                  ({item.evidenceCount} kutipan)
                                </span>
                              )}
                              {item.notes && (
                                <span className="text-[#5B5A6E]">
                                  {': '}
                                  {item.notes}
                                </span>
                              )}
                              {item.decisionNote && (
                                <span className="block text-[11px] text-[#5B5A6E] mt-0.5 pl-2 border-l border-[#DFD7C5]">
                                  Keputusan: {item.decisionNote}
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 4. 03 · Intisari Suara Pengguna (Empathy Map) */}
          <section
            className={`space-y-3.5 pt-2 border-t border-[#DFD7C5] print-avoid-break ${
              pdfSections.empathySummary ? '' : 'hidden'
            }`}
          >
            <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#5B5A6E]">
              03 · Intisari Suara Pengguna (Empathy Map)
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {QUADRANTS.map((q) => {
                const qFindings = userVoiceFindings.filter(
                  (f) => f.quadrant === q.key
                );
                const qStickies = stickyNotes.filter(
                  (s) => s.quadrant === q.key
                );
                const combined = [
                  ...qFindings.map((f) => ({
                    id: f.id,
                    text: `“${f.quote}”`,
                  })),
                  ...qStickies.map((s) => ({
                    id: s.id,
                    text: s.text,
                  })),
                ];
                const topThree = combined.slice(0, 3);
                const remaining = Math.max(0, combined.length - 3);

                return (
                  <div
                    key={q.key}
                    className="p-3.5 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-[#121224]">
                        {q.label}
                      </h3>
                      <span className="font-mono text-[10.5px] text-[#5B5A6E]">
                        {combined.length}
                      </span>
                    </div>
                    {topThree.length === 0 ? (
                      <p className="text-[11px] text-[#5B5A6E] italic">
                        Belum ada kutipan.
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {topThree.map((entry) => (
                          <li
                            key={entry.id}
                            className="text-[11.5px] text-[#5B5A6E] leading-relaxed"
                          >
                            {entry.text}
                          </li>
                        ))}
                      </ul>
                    )}
                    {remaining > 0 && (
                      <p className="text-[10.5px] font-mono text-[#5B5A6E]">
                        +{remaining} lainnya
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 5. 04 · Catatan & Konteks Riset */}
          {(version.researchNotes?.trim() || (!isReaderMode && onGoToMoscow)) && (
            <section
              className={`space-y-2.5 pt-2 border-t border-[#DFD7C5] print-avoid-break ${
                !pdfSections.researchNotes
                  ? 'hidden'
                  : version.researchNotes?.trim()
                  ? ''
                  : 'print:hidden'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#5B5A6E]">
                  04 · Catatan &amp; Konteks Riset
                </h2>
                {onGoToMoscow && (
                  <button
                    type="button"
                    onClick={onGoToMoscow}
                    className="text-[11px] font-semibold text-[#1D28F2] hover:underline cursor-pointer print:hidden"
                  >
                    Edit di MoSCoW
                  </button>
                )}
              </div>
              {version.researchNotes?.trim() ? (
                <div className="border-l-2 border-[#1D28F2] bg-[#F4EFE2]/70 p-4 rounded-r-lg text-xs text-[#121224] leading-relaxed whitespace-pre-wrap">
                  {version.researchNotes.trim()}
                </div>
              ) : (
                <p className="text-xs text-[#5B5A6E] italic print:hidden">
                  Belum ada catatan riset untuk versi ini. Tambahkan simpulan dari Human Talk atau tulis langsung di MoSCoW.
                </p>
              )}
            </section>
          )}

          {/* 6. 05 · Lampiran Data & Bukti (Collapsible Accordion) */}
          <section
            className={`pt-2 border-t border-[#DFD7C5] ${
              pdfSections.keywords || pdfSections.evidenceQuotes
                ? ''
                : 'hidden'
            }`}
          >
            <button
              type="button"
              onClick={() => setIsAppendixOpen((v) => !v)}
              className="w-full flex items-center justify-between py-2 text-left text-xs font-semibold text-[#5B5A6E] hover:text-[#121224] transition-colors cursor-pointer print:hidden"
            >
              <span>
                Lihat Lampiran: Daftar Keyword, Validasi Literatur &amp; Bukti Kutipan ({appendixCount} data)
              </span>
              {isAppendixOpen ? (
                <ChevronUp className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" />
              )}
            </button>

            <AnimatePresence initial={false}>
              {isAppendixOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden print:hidden"
                >
                  <div className="space-y-5 pt-3">
                    {pdfSections.keywords && keywords.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-[#121224]">
                          Daftar Keyword Riset ({keywords.length})
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {keywords.map((kw) => {
                            const count = findings.filter(
                              (f) => f.keywordId === kw.id
                            ).length;
                            return (
                              <div
                                key={kw.id}
                                className="p-2.5 rounded-lg bg-[#F4EFE2]/70 border border-[#DFD7C5] flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="font-mono font-semibold text-[#121224] truncate">
                                  {kw.query}
                                </span>
                                <Badge
                                  variant="outline"
                                  className="font-mono shrink-0"
                                >
                                  {count} data
                                </Badge>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {academicFindings.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-[#121224] flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5 text-[#5B5A6E]" />
                          <span>
                            Validasi Literatur Akademik ({academicFindings.length})
                          </span>
                        </p>
                        <div className="space-y-1.5">
                          {academicFindings.map((f) => (
                            <div
                              key={f.id}
                              className="p-2.5 rounded-lg bg-[#F4EFE2]/70 border border-[#DFD7C5] text-xs"
                            >
                              <span className="font-mono font-bold text-[#5B5A6E] mr-2">
                                {f.id}
                              </span>
                              <span className="text-[#121224]">
                                “{f.quote}”
                              </span>
                              <span className="text-[#5B5A6E] ml-1.5">
                                ({f.author})
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {pdfSections.evidenceQuotes && validFindings.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-[#121224]">
                          Bukti Kutipan Pengguna ({validFindings.length})
                        </p>
                        <div className="space-y-1.5">
                          {validFindings.slice(0, 12).map((f) => (
                            <div
                              key={f.id}
                              className="p-2.5 rounded-lg bg-[#F4EFE2]/70 border border-[#DFD7C5] flex items-center justify-between gap-3 text-xs"
                            >
                              <p className="text-[#121224] flex-1">
                                <span className="font-mono font-bold text-[#5B5A6E] mr-2">
                                  {f.id}
                                </span>
                                “{f.quote}”
                              </p>
                              <SourceBadge source={f.source} />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="hidden print:block space-y-5 pt-3">
              <h2 className="hidden print:block font-mono text-[11px] font-bold uppercase tracking-wider text-[#5B5A6E]">
                05 · Lampiran Data &amp; Bukti
              </h2>

              {/* Keywords */}
              {pdfSections.keywords && keywords.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#121224]">
                    Daftar Keyword Riset ({keywords.length})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {keywords.map((kw) => {
                      const count = findings.filter(
                        (f) => f.keywordId === kw.id
                      ).length;
                      return (
                        <div
                          key={kw.id}
                          className="p-2.5 rounded-lg bg-[#F4EFE2]/70 border border-[#DFD7C5] flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-mono font-semibold text-[#121224] truncate">
                            {kw.query}
                          </span>
                          <Badge variant="outline" className="font-mono shrink-0">
                            {count} data
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Academic Literature */}
              {academicFindings.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#121224] flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-[#5B5A6E]" />
                    <span>Validasi Literatur Akademik ({academicFindings.length})</span>
                  </p>
                  <div className="space-y-1.5">
                    {academicFindings.map((f) => (
                      <div
                        key={f.id}
                        className="p-2.5 rounded-lg bg-[#F4EFE2]/70 border border-[#DFD7C5] text-xs"
                      >
                        <span className="font-mono font-bold text-[#5B5A6E] mr-2">
                          {f.id}
                        </span>
                        <span className="text-[#121224]">“{f.quote}”</span>
                        <span className="text-[#5B5A6E] ml-1.5">
                          ({f.author})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Evidence Quotes */}
              {pdfSections.evidenceQuotes && validFindings.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#121224]">
                    Bukti Kutipan Pengguna ({validFindings.length})
                  </p>
                  <div className="space-y-1.5">
                    {validFindings.slice(0, 12).map((f) => (
                      <div
                        key={f.id}
                        className="p-2.5 rounded-lg bg-[#F4EFE2]/70 border border-[#DFD7C5] flex items-center justify-between gap-3 text-xs"
                      >
                        <p className="text-[#121224] flex-1">
                          <span className="font-mono font-bold text-[#5B5A6E] mr-2">
                            {f.id}
                          </span>
                          “{f.quote}”
                        </p>
                        <SourceBadge source={f.source} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        </article>
      </motion.div>
    </div>
  );
}
