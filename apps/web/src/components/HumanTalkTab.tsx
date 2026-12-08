'use client';

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  MessageSquare,
  NotebookPen,
  Pencil,
  Plus,
  StickyNote,
  X,
  XCircle,
} from 'lucide-react';
import {
  ExtractedCandidatePoint,
  Finding,
  HumanTalkComment,
  HumanTalkRevision,
  HumanValidationStatus,
  MoscowCategory,
  WorkspaceSettings,
} from '@/types/problemhub';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  Tabs,
  Textarea,
} from '@/components/ui';

interface HumanTalkTabProps {
  extractedPoints: ExtractedCandidatePoint[];
  humanComments: HumanTalkComment[];
  findings?: Finding[];
  settings: WorkspaceSettings;
  totalTokensUsed: number;
  onOpenSettings: () => void;
  onUpdateExtractedPoints: (points: ExtractedCandidatePoint[]) => void;
  onUpdateHumanComments: (comments: HumanTalkComment[]) => void;
  onCreatePointApi?: (payload: {
    title: string;
    description: string;
    suggestedMoscow: MoscowCategory;
    evidenceIds?: string[];
  }) => Promise<string | void>;
  onUpdatePointApi?: (
    pointId: string,
    payload: Record<string, unknown>
  ) => Promise<void>;
  onSendMessageApi?: (
    pointId: string,
    payload: { messageType: 'note' | 'ai_chat'; text: string }
  ) => Promise<void>;
  onApplyRevisionApi?: (pointId: string, messageId: string) => Promise<void>;
  onToggleCommentResolveApi?: (
    pointId: string,
    messageId: string,
    resolved: boolean
  ) => Promise<void>;
  onAppendResearchNote: (noteLine: string) => void;
  onGoToMoscow: () => void;
}

const QUICK_PROMPTS_ID = [
  'Kenapa prioritas ini?',
  'Pertajam solusi',
  'Pecah jadi fitur',
  'Cek bukti',
];

const QUICK_PROMPTS_EN = [
  'Why this priority?',
  'Sharpen solution statement',
  'Split into new feature idea',
  'Check linked evidence',
];

export function HumanTalkTab({
  extractedPoints,
  humanComments,
  findings = [],
  settings,
  totalTokensUsed,
  onOpenSettings,
  onUpdateExtractedPoints,
  onUpdateHumanComments,
  onCreatePointApi,
  onUpdatePointApi,
  onSendMessageApi,
  onApplyRevisionApi,
  onToggleCommentResolveApi,
  onAppendResearchNote,
  onGoToMoscow,
}: HumanTalkTabProps) {
  const [aiError, setAiError] = useState<string | null>(null);
  const [isSavingPoint, setIsSavingPoint] = useState(false);
  const [applyingRevisionId, setApplyingRevisionId] = useState<string | null>(
    null
  );
  const [selectedPointId, setSelectedPointId] = useState<string | null>(
    extractedPoints[0]?.id || null
  );
  const [expandedEvidenceIds, setExpandedEvidenceIds] = useState<Set<string>>(
    new Set()
  );
  const [editingPointId, setEditingPointId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editMoscow, setEditMoscow] = useState<MoscowCategory>('Must-Have');

  const [isAddingManual, setIsAddingManual] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualDesc, setManualDesc] = useState('');
  const [manualMoscow, setManualMoscow] =
    useState<MoscowCategory>('Should-Have');

  const [panelFilter, setPanelFilter] = useState<
    'all' | 'ai_discussion' | 'note'
  >('all');
  const [draftMessage, setDraftMessage] = useState('');
  const [isAIThinking, setIsAIThinking] = useState(false);
  const [syncedPointBanner, setSyncedPointBanner] = useState<string | null>(
    null
  );

  const accuracyTarget = settings.humanTalkAccuracyTarget ?? 80;
  const tokenUsagePct = Math.min(
    100,
    Math.round((totalTokensUsed / Math.max(1, settings.monthlyTokenCap)) * 100)
  );
  const isQuotaWarning = tokenUsagePct >= settings.quotaWarningPct;
  const isQuotaBlocked =
    settings.blockOnQuotaFull && totalTokensUsed >= settings.monthlyTokenCap;
  const isAIDisabled = settings.strictZeroAI || isQuotaBlocked;

  const quickPrompts =
    settings.synthesisLanguage === 'en' ? QUICK_PROMPTS_EN : QUICK_PROMPTS_ID;

  const effectiveSelectedId =
    selectedPointId && extractedPoints.some((p) => p.id === selectedPointId)
      ? selectedPointId
      : extractedPoints[0]?.id || null;

  const selectedPoint =
    extractedPoints.find((p) => p.id === effectiveSelectedId) || null;

  const pointCodeById = useMemo(() => {
    const map = new Map<string, string>();
    extractedPoints.forEach((pt, idx) => {
      map.set(pt.id, `PT-${String(idx + 1).padStart(2, '0')}`);
    });
    return map;
  }, [extractedPoints]);

  const selectedPointCode = effectiveSelectedId
    ? pointCodeById.get(effectiveSelectedId) || 'PT-01'
    : null;

  const accuracyStats = useMemo(() => {
    const aiPoints = extractedPoints.filter(
      (p) => p.validationStatus !== 'manual'
    );
    const accurateCount = aiPoints.filter(
      (p) => p.validationStatus === 'accurate'
    ).length;
    const totalAi = aiPoints.length;
    const scorePct =
      totalAi > 0 ? Math.round((accurateCount / totalAi) * 100) : 0;
    return { totalAi, accurateCount, scorePct };
  }, [extractedPoints]);

  const getPointDiscussionState = (pt: ExtractedCandidatePoint) => {
    if (pt.validationStatus === 'rejected') {
      return { label: 'Ditolak', variant: 'danger' as const };
    }
    const threads = humanComments.filter((c) => c.pointId === pt.id);
    const hasOpen = threads.some((c) => !c.resolved);
    if (hasOpen) {
      return { label: 'Sedang Dibahas', variant: 'warning' as const };
    }
    if (
      pt.validationStatus === 'accurate' ||
      pt.validationStatus === 'edited' ||
      pt.validationStatus === 'manual'
    ) {
      return { label: 'Disepakati', variant: 'success' as const };
    }
    return { label: 'Belum Dibahas', variant: 'neutral' as const };
  };

  const toggleEvidence = (pointId: string) => {
    setExpandedEvidenceIds((prev) => {
      const next = new Set(prev);
      if (next.has(pointId)) next.delete(pointId);
      else next.add(pointId);
      return next;
    });
  };

  const handleSetValidation = (
    pointId: string,
    status: HumanValidationStatus
  ) => {
    onUpdateExtractedPoints(
      extractedPoints.map((p) =>
        p.id === pointId ? { ...p, validationStatus: status } : p
      )
    );
    void onUpdatePointApi?.(pointId, { validationStatus: status });
  };

  const handleRejectAndClose = (pointId: string) => {
    onUpdateExtractedPoints(
      extractedPoints.map((p) =>
        p.id === pointId ? { ...p, validationStatus: 'rejected' } : p
      )
    );
    onUpdateHumanComments(
      humanComments.map((c) =>
        c.pointId === pointId ? { ...c, resolved: true } : c
      )
    );
    void onUpdatePointApi?.(pointId, { validationStatus: 'rejected' });
  };

  const startEditing = (pt: ExtractedCandidatePoint) => {
    setEditingPointId(pt.id);
    setEditTitle(pt.editedTitle || pt.title);
    setEditDesc(pt.editedDescription || pt.description);
    setEditMoscow(pt.suggestedMoscow);
  };

  const saveEditing = (pointId: string) => {
    if (!editTitle.trim()) return;
    const target = extractedPoints.find((p) => p.id === pointId);
    const nextStatus =
      target?.validationStatus === 'manual' ? 'manual' : 'edited';
    onUpdateExtractedPoints(
      extractedPoints.map((p) =>
        p.id === pointId
          ? {
              ...p,
              title: editTitle.trim(),
              description: editDesc.trim(),
              editedTitle: editTitle.trim(),
              editedDescription: editDesc.trim(),
              suggestedMoscow: editMoscow,
              moscowRevisionApplied: true,
              validationStatus: nextStatus,
            }
          : p
      )
    );
    void onUpdatePointApi?.(pointId, {
      title: editTitle.trim(),
      description: editDesc.trim(),
      editedTitle: editTitle.trim(),
      editedDescription: editDesc.trim(),
      suggestedMoscow: editMoscow,
      moscowRevisionApplied: true,
      validationStatus: nextStatus,
    });
    setEditingPointId(null);
  };

  const handleAddManualPoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim() || isSavingPoint) return;
    const desc =
      manualDesc.trim() || 'Poin ditambahkan manual oleh peneliti.';

    if (onCreatePointApi) {
      setIsSavingPoint(true);
      setAiError(null);
      try {
        const newId = await onCreatePointApi({
          title: manualTitle.trim(),
          description: desc,
          suggestedMoscow: manualMoscow,
          evidenceIds: [],
        });
        if (newId) setSelectedPointId(newId);
        setManualTitle('');
        setManualDesc('');
        setIsAddingManual(false);
      } catch (err) {
        setAiError(
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan poin kandidat baru.'
        );
      } finally {
        setIsSavingPoint(false);
      }
      return;
    }

    const newPt: ExtractedCandidatePoint = {
      id: `EXT-MAN-${Date.now().toString().slice(-4)}`,
      title: manualTitle.trim(),
      description: desc,
      validationStatus: 'manual',
      suggestedMoscow: manualMoscow,
      evidenceIds: [],
    };
    onUpdateExtractedPoints([newPt, ...extractedPoints]);
    setSelectedPointId(newPt.id);
    setManualTitle('');
    setManualDesc('');
    setIsAddingManual(false);
  };

  const visibleEntries = useMemo(() => {
    return humanComments.filter((c) => {
      if (effectiveSelectedId && c.pointId !== effectiveSelectedId) return false;
      const entryKind =
        c.kind || (c.replies.some((r) => r.isAI) ? 'ai_discussion' : 'note');
      if (panelFilter !== 'all' && entryKind !== panelFilter) return false;
      return true;
    });
  }, [humanComments, effectiveSelectedId, panelFilter]);

  const handleSaveNote = async () => {
    if (!draftMessage.trim() || !effectiveSelectedId) return;
    const text = draftMessage.trim();
    setDraftMessage('');

    if (onSendMessageApi) {
      try {
        await onSendMessageApi(effectiveSelectedId, {
          messageType: 'note',
          text,
        });
      } catch (err) {
        setAiError(
          err instanceof Error ? err.message : 'Gagal menyimpan catatan ke server'
        );
      }
      return;
    }

    const noteEntry: HumanTalkComment = {
      id: `NOTE-${Date.now()}`,
      pointId: effectiveSelectedId,
      author: 'Anda',
      kind: 'note',
      text,
      timestamp: new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      resolved: false,
      tokensUsed: 0,
      replies: [],
    };
    onUpdateHumanComments([noteEntry, ...humanComments]);
  };

  const handleAskAI = async (overridePrompt?: string) => {
    const promptText = (overridePrompt ?? draftMessage).trim();
    if (!promptText || !selectedPoint || isAIDisabled || isAIThinking) return;

    const targetPoint = selectedPoint;
    if (!overridePrompt) setDraftMessage('');
    setAiError(null);
    setIsAIThinking(true);

    if (onSendMessageApi) {
      try {
        await onSendMessageApi(targetPoint.id, {
          messageType: 'ai_chat',
          text: promptText,
        });
      } catch (err) {
        setAiError(
          err instanceof Error
            ? err.message
            : 'Gagal menghubungi Signal AI. Periksa pengaturan AI Engine lalu coba lagi.'
        );
      } finally {
        setIsAIThinking(false);
      }
      return;
    }

    setIsAIThinking(false);
    setAiError(
      'Diskusi Signal AI membutuhkan koneksi aktif ke server API dan kredensial LLM di Pengaturan.'
    );
  };

  const handleApplyAndResolve = async (
    commentId: string,
    replyId: string,
    revision: HumanTalkRevision
  ) => {
    if (!effectiveSelectedId || applyingRevisionId === replyId) return;

    if (onApplyRevisionApi) {
      setApplyingRevisionId(replyId);
      setAiError(null);
      try {
        await onApplyRevisionApi(effectiveSelectedId, replyId);
        setSyncedPointBanner(effectiveSelectedId);
      } catch (err) {
        setAiError(
          err instanceof Error
            ? err.message
            : 'Gagal menerapkan revisi AI ke MoSCoW.'
        );
      } finally {
        setApplyingRevisionId(null);
      }
      return;
    }

    onUpdateExtractedPoints(
      extractedPoints.map((pt) =>
        pt.id === effectiveSelectedId
          ? {
              ...pt,
              title: revision.title ?? pt.title,
              description: revision.description ?? pt.description,
              suggestedMoscow: revision.suggestedMoscow ?? pt.suggestedMoscow,
              decisionNote: revision.decisionSummary ?? pt.decisionNote,
              moscowRevisionApplied: Boolean(revision.suggestedMoscow),
              validationStatus:
                pt.validationStatus === 'manual' ? 'manual' : 'edited',
            }
          : pt
      )
    );
    onUpdateHumanComments(
      humanComments.map((c) =>
        c.pointId === effectiveSelectedId
          ? {
              ...c,
              resolved: true,
              replies:
                c.id === commentId
                  ? c.replies.map((r) =>
                      r.id === replyId && r.suggestedRevision
                        ? {
                            ...r,
                            suggestedRevision: {
                              ...r.suggestedRevision,
                              applied: true,
                            },
                          }
                        : r
                    )
                  : c.replies,
            }
          : c
      )
    );
    setSyncedPointBanner(effectiveSelectedId);
  };

  const handleCreatePointFromAI = async (
    commentId: string,
    replyId: string,
    idea: NonNullable<HumanTalkRevision['newPointIdea']>
  ) => {
    if (isSavingPoint) return;
    if (onCreatePointApi) {
      setIsSavingPoint(true);
      setAiError(null);
      try {
        const createdId = await onCreatePointApi({
          title: idea.title,
          description: idea.description,
          suggestedMoscow: idea.suggestedMoscow,
          evidenceIds: selectedPoint?.evidenceIds || [],
        });
        if (createdId) {
          setSelectedPointId(createdId);
          setSyncedPointBanner(createdId);
        }
      } catch (err) {
        setAiError(
          err instanceof Error
            ? err.message
            : 'Gagal membuat poin baru dari diskusi AI.'
        );
      } finally {
        setIsSavingPoint(false);
      }
      return;
    }
    const newPt: ExtractedCandidatePoint = {
      id: `EXT-AI-${Date.now().toString().slice(-4)}`,
      title: idea.title,
      description: idea.description,
      suggestedMoscow: idea.suggestedMoscow,
      evidenceIds: selectedPoint?.evidenceIds || [],
      validationStatus: 'accurate',
      decisionNote: `Poin baru dari diskusi ${selectedPointCode || 'Human Talk'}`,
    };
    onUpdateExtractedPoints([newPt, ...extractedPoints]);
    onUpdateHumanComments(
      humanComments.map((c) =>
        c.id === commentId
          ? {
              ...c,
              resolved: true,
              replies: c.replies.map((r) =>
                r.id === replyId && r.suggestedRevision
                  ? {
                      ...r,
                      suggestedRevision: {
                        ...r.suggestedRevision,
                        applied: true,
                      },
                    }
                  : r
              ),
            }
          : c
      )
    );
    setSelectedPointId(newPt.id);
    setSyncedPointBanner(newPt.id);
  };

  const handleToggleResolve = async (commentId: string) => {
    const target = humanComments.find((c) => c.id === commentId);
    if (!target) return;
    const nextResolved = !target.resolved;
    const prevComments = humanComments;
    onUpdateHumanComments(
      humanComments.map((c) =>
        c.id === commentId ? { ...c, resolved: nextResolved } : c
      )
    );
    if (onToggleCommentResolveApi) {
      try {
        await onToggleCommentResolveApi(target.pointId, target.id, nextResolved);
      } catch (err) {
        onUpdateHumanComments(prevComments);
        setAiError(
          err instanceof Error
            ? err.message
            : 'Gagal memperbarui status diskusi.'
        );
      }
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#F4EFE2] overflow-y-auto animate-fade-slide">
      {/* Clean Header */}
      <div className="px-6 py-4 border-b border-[#DFD7C5] bg-[#EFE9DA]/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-base font-bold text-[#121224]">
              Review &amp; Validasi AI
            </h2>
            <Badge
              variant={
                accuracyStats.scorePct >= accuracyTarget
                  ? 'success'
                  : accuracyStats.scorePct >= Math.max(50, accuracyTarget - 20)
                  ? 'warning'
                  : 'danger'
              }
            >
              Skor Akurasi AI: {accuracyStats.accurateCount}/
              {accuracyStats.totalAi} Poin ({accuracyStats.scorePct}% · Target{' '}
              {accuracyTarget}%)
            </Badge>
          </div>
          <p className="text-xs text-[#5B5A6E]">
            Tinjau akurasi poin AI, tambah catatan koreksi, atau diskusikan langsung sebelum dibawa ke MoSCoW.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            leadingIcon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => setIsAddingManual((v) => !v)}
          >
            Tambah Poin
          </Button>
        </div>
      </div>

      {aiError && (
        <div className="mx-6 mt-3 px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{aiError}</span>
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="underline font-bold cursor-pointer shrink-0"
          >
            Atur Koneksi AI Engine
          </button>
        </div>
      )}
      {isQuotaWarning && !settings.strictZeroAI && (
        <div className="px-6 py-2 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 text-xs text-amber-800 shrink-0">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            Pemakaian token lintas project mencapai {tokenUsagePct}% (
            {totalTokensUsed.toLocaleString('id-ID')} /{' '}
            {settings.monthlyTokenCap.toLocaleString('id-ID')}).
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="underline font-semibold cursor-pointer shrink-0"
          >
            Kelola Kuota
          </button>
        </div>
      )}

      {/* 2-Column Layout: Left 62% Points | Right 38% Human <-> AI Discussion */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[62%_38%] items-start">
        {/* Left Column: AI Extraction Points */}
        <div className="p-6 space-y-3 lg:border-r border-[#DFD7C5]">
          {isAddingManual && (
            <Card className="p-4 space-y-3">
              <form onSubmit={handleAddManualPoint} className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#121224]">
                    Tambah Poin / Solusi Manual
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsAddingManual(false)}
                    className="text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <Input
                  type="text"
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="Judul poin masalah atau ide fitur..."
                />
                <Textarea
                  rows={2}
                  value={manualDesc}
                  onChange={(e) => setManualDesc(e.target.value)}
                  placeholder="Penjelasan singkat..."
                  className="resize-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <Select
                    value={manualMoscow}
                    onChange={(e) =>
                      setManualMoscow(e.target.value as MoscowCategory)
                    }
                  >
                    <option value="Must-Have">Must-Have</option>
                    <option value="Should-Have">Should-Have</option>
                    <option value="Could-Have">Could-Have</option>
                    <option value="Won't-Have">Won&apos;t-Have</option>
                  </Select>
                  <Button type="submit" variant="primary" size="sm">
                    Simpan Poin
                  </Button>
                </div>
              </form>
            </Card>
          )}

          {extractedPoints.length === 0 ? (
            <Card className="p-8 text-center text-xs text-[#5B5A6E]">
              Belum ada poin sintesis. Jalankan ekstraksi di AI Synthesis atau tambah poin manual.
            </Card>
          ) : (
            extractedPoints.map((pt) => {
              const ptCode = pointCodeById.get(pt.id) || 'PT-01';
              const isSelected = pt.id === effectiveSelectedId;
              const isEditing = editingPointId === pt.id;
              const pointMsgCount = humanComments.filter(
                (c) => c.pointId === pt.id
              ).length;
              const isEvidenceExpanded = expandedEvidenceIds.has(pt.id);
              const linkedFindings = findings.filter((f) =>
                pt.evidenceIds.includes(f.id)
              );
              const discussionState = getPointDiscussionState(pt);

              return (
                <div
                  key={pt.id}
                  onClick={() => setSelectedPointId(pt.id)}
                  className={`p-4 rounded-xl border transition-all duration-150 cursor-pointer space-y-3 ${
                    isSelected
                      ? 'border-[#1D28F2] bg-[#F4F6FF]/60 ring-1 ring-[#1D28F2]/20 shadow-sm'
                      : 'bg-[#FCFBF7] border-[#DFD7C5] hover:border-[#C7BDA8]'
                  } ${
                    syncedPointBanner === pt.id
                      ? 'ring-2 ring-emerald-400/50 bg-emerald-50/30'
                      : ''
                  } ${pt.validationStatus === 'rejected' ? 'opacity-65' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#EFE9DA] border border-[#DFD7C5] text-[#121224]">
                        {ptCode}
                      </span>
                      <Badge
                        variant={
                          pt.validationStatus !== 'manual'
                            ? 'neutral'
                            : 'outline'
                        }
                      >
                        {pt.validationStatus !== 'manual'
                          ? 'Ekstraksi AI'
                          : 'Manual'}
                      </Badge>
                      <Badge variant="outline">{pt.suggestedMoscow}</Badge>
                      <Badge variant={discussionState.variant}>
                        {discussionState.label}
                      </Badge>
                    </div>
                  </div>

                  {isEditing ? (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="space-y-2 p-3 rounded-lg bg-[#FCFBF7] border border-[#DFD7C5]"
                    >
                      <Input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                      />
                      <Textarea
                        rows={2}
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                      />
                      <div className="flex items-center justify-between gap-2">
                        <Select
                          value={editMoscow}
                          onChange={(e) =>
                            setEditMoscow(e.target.value as MoscowCategory)
                          }
                        >
                          <option value="Must-Have">Must-Have</option>
                          <option value="Should-Have">Should-Have</option>
                          <option value="Could-Have">Could-Have</option>
                          <option value="Won't-Have">Won&apos;t-Have</option>
                        </Select>
                        <div className="flex gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingPointId(null)}
                          >
                            Batal
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => saveEditing(pt.id)}
                          >
                            Simpan Koreksi
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <h4
                        className={`text-sm font-bold text-[#121224] ${
                          pt.validationStatus === 'rejected'
                            ? 'line-through'
                            : ''
                        }`}
                      >
                        {pt.editedTitle || pt.title}
                      </h4>
                      <p className="text-xs text-[#5B5A6E] leading-relaxed">
                        {pt.editedDescription || pt.description}
                      </p>

                      {pt.decisionNote && (
                        <p className="text-[11px] text-[#121224] bg-[#F4EFE2] border-l-2 border-[#1D28F2] px-2.5 py-1 rounded-r-md">
                          Keputusan: {pt.decisionNote}
                        </p>
                      )}

                      {pt.evidenceIds.length > 0 && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="pt-1 space-y-2"
                        >
                          <button
                            type="button"
                            onClick={() => toggleEvidence(pt.id)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#EFE9DA] hover:bg-[#DFD7C5] border border-[#DFD7C5] text-[11px] font-mono font-medium text-[#121224] transition-colors cursor-pointer"
                          >
                            <span>
                              {pt.evidenceIds.length} Bukti ·{' '}
                              {pt.evidenceIds.slice(0, 3).join(', ')}
                              {pt.evidenceIds.length > 3 ? '…' : ''}
                            </span>
                            {isEvidenceExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>

                          {isEvidenceExpanded && (
                            <div className="space-y-1.5 pl-3 border-l-2 border-[#DFD7C5]">
                              {linkedFindings.length > 0 ? (
                                linkedFindings.map((f) => (
                                  <div
                                    key={f.id}
                                    className="p-2.5 rounded-lg bg-[#FCFBF7] border border-[#DFD7C5] text-[11.5px] space-y-0.5"
                                  >
                                    <span className="font-mono font-bold text-[#5B5A6E] mr-1.5">
                                      {f.id}
                                    </span>
                                    <span className="text-[#121224]">
                                      “{f.quote}”
                                    </span>
                                  </div>
                                ))
                              ) : (
                                <p className="text-[11px] text-[#5B5A6E] italic">
                                  Referensi ID: {pt.evidenceIds.join(', ')}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Validation Actions + Diskusi AI */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DFD7C5]"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSetValidation(pt.id, 'accurate')}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                          pt.validationStatus === 'accurate'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-[#FCFBF7] text-[#121224] border-[#DFD7C5] hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-200'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Akurat</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => startEditing(pt)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                          isEditing || pt.validationStatus === 'edited'
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-[#FCFBF7] text-[#121224] border-[#DFD7C5] hover:bg-amber-50 hover:text-amber-800 hover:border-amber-200'
                        }`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSetValidation(pt.id, 'rejected')}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                          pt.validationStatus === 'rejected'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-[#FCFBF7] text-[#121224] border-[#DFD7C5] hover:bg-rose-50 hover:text-rose-800 hover:border-rose-200'
                        }`}
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Tidak Relevan</span>
                      </button>
                    </div>

                    <Button
                      variant={isSelected ? 'soft' : 'ghost'}
                      size="sm"
                      leadingIcon={<MessageSquare className="w-3 h-3" />}
                      onClick={() => setSelectedPointId(pt.id)}
                    >
                      <span>Diskusi AI</span>
                      {pointMsgCount > 0 && (
                        <Badge
                          variant="outline"
                          className="ml-1 px-1.5 py-0 text-[10px] font-mono"
                        >
                          {pointMsgCount}
                        </Badge>
                      )}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right Column: Thread-First + Sticky Bottom Composer */}
        <div className="bg-[#F4EFE2] flex flex-col h-[calc(100vh-230px)] min-h-[540px] sticky top-4 border-t lg:border-t-0 border-[#DFD7C5] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#DFD7C5] bg-[#EFE9DA]/60 space-y-2 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <DotMatrixPenguin
                  mode={isAIDisabled ? 'outline' : 'filled'}
                  size={18}
                />
                {selectedPointCode && (
                  <Badge variant="outline" className="font-mono text-[10px] shrink-0">
                    {selectedPointCode}
                  </Badge>
                )}
                <span className="text-xs font-bold text-[#121224] truncate">
                  {selectedPoint
                    ? selectedPoint.editedTitle || selectedPoint.title
                    : 'Human Talk'}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {selectedPoint && selectedPoint.validationStatus !== 'rejected' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRejectAndClose(selectedPoint.id)}
                    className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                  >
                    Tolak Poin
                  </Button>
                )}
                <Tabs
                  value={panelFilter}
                  onChange={setPanelFilter}
                  options={[
                    { id: 'all', label: 'Semua' },
                    { id: 'ai_discussion', label: 'Diskusi AI' },
                    { id: 'note', label: 'Catatan' },
                  ]}
                />
              </div>
            </div>
          </div>

          {/* Sync Confirmation Mini Banner */}
          {syncedPointBanner && syncedPointBanner === effectiveSelectedId && (
            <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-800 shrink-0">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Diperbarui di MoSCoW &amp; Resume
              </span>
              <button
                type="button"
                onClick={onGoToMoscow}
                className="font-semibold underline cursor-pointer shrink-0"
              >
                Lihat di MoSCoW →
              </button>
            </div>
          )}

          {/* Thread List (Center, scrollable) */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            <AnimatePresence>
              {isAIThinking && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  className="p-3 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] flex items-center gap-2.5"
                >
                  <DotMatrixPenguin mode="morphing" size={18} />
                  <span className="text-xs font-medium text-[#5B5A6E]">
                    Menganalisis bukti terkait...
                  </span>
                  <span className="inline-flex gap-1 ml-auto">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1A1AFF] animate-pulse" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1A1AFF] animate-pulse [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1A1AFF] animate-pulse [animation-delay:300ms]" />
                  </span>
                </motion.div>
              )}
            </AnimatePresence>

            {visibleEntries.length === 0 && !isAIThinking ? (
              <p className="py-10 text-center text-xs text-[#5B5A6E]">
                Belum ada catatan atau diskusi. Pilih prompt cepat atau tulis arahan di bawah.
              </p>
            ) : (
              visibleEntries.map((entry) => {
                const isNote =
                  entry.kind === 'note' ||
                  (!entry.kind && !entry.replies.some((r) => r.isAI));
                return (
                  <motion.div
                    key={entry.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    className={`p-3 rounded-xl border space-y-2.5 ${
                      entry.resolved
                        ? 'bg-[#F4EFE2] border-[#DFD7C5] opacity-80'
                        : 'bg-[#FCFBF7] border-[#DFD7C5] shadow-2xs'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[#121224]">
                          Anda
                        </span>
                        <Badge variant={isNote ? 'outline' : 'neutral'}>
                          {isNote ? 'Catatan (0 token)' : 'Diskusi AI'}
                        </Badge>
                        <span className="text-[10.5px] text-[#5B5A6E]">
                          {entry.timestamp}
                        </span>
                      </div>

                      <Button
                        variant={entry.resolved ? 'soft' : 'ghost'}
                        size="sm"
                        leadingIcon={<Check className="w-3 h-3" />}
                        onClick={() => handleToggleResolve(entry.id)}
                      >
                        {entry.resolved ? 'Selesai' : 'Tandai Selesai'}
                      </Button>
                    </div>

                    <p className="text-xs text-[#121224] leading-relaxed">
                      {entry.text}
                    </p>

                    {entry.replies.map((r) => (
                      <div
                        key={r.id}
                        className="p-3 rounded-lg bg-[#F4EFE2] border border-[#DFD7C5] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <DotMatrixPenguin mode="filled" size={16} />
                            <span className="text-[11px] font-bold text-[#121224]">
                              Signal AI
                            </span>
                            <span className="text-[10px] text-[#5B5A6E]">
                              {r.timestamp}
                            </span>
                          </div>
                          {r.tokensUsed ? (
                            <span className="font-mono text-[10px] text-[#5B5A6E]">
                              {r.tokensUsed} token
                            </span>
                          ) : null}
                        </div>

                        <p className="text-xs text-[#5B5A6E] leading-relaxed whitespace-pre-line">
                          {r.text}
                        </p>

                        {/* Closure Actions */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {r.suggestedRevision?.newPointIdea ? (
                            r.suggestedRevision.applied ? (
                              <Badge variant="success">
                                <Check className="w-3 h-3" />
                                <span>Poin Baru Ditambahkan</span>
                              </Badge>
                            ) : (
                              <Button
                                variant="primary"
                                size="sm"
                                leadingIcon={<FilePlus2 className="w-3 h-3" />}
                                onClick={() =>
                                  handleCreatePointFromAI(
                                    entry.id,
                                    r.id,
                                    r.suggestedRevision!.newPointIdea!
                                  )
                                }
                              >
                                Jadikan Poin Baru
                              </Button>
                            )
                          ) : (
                            r.suggestedRevision &&
                            (r.suggestedRevision.applied ? (
                              <Badge variant="success">
                                <Check className="w-3 h-3" />
                                <span>Revisi Diterapkan &amp; Selesai</span>
                              </Badge>
                            ) : (
                              <Button
                                variant="primary"
                                size="sm"
                                leadingIcon={<Check className="w-3 h-3" />}
                                onClick={() =>
                                  handleApplyAndResolve(
                                    entry.id,
                                    r.id,
                                    r.suggestedRevision!
                                  )
                                }
                              >
                                Terapkan &amp; Selesaikan
                              </Button>
                            ))
                          )}

                          <Button
                            variant="secondary"
                            size="sm"
                            leadingIcon={<NotebookPen className="w-3 h-3" />}
                            onClick={() =>
                              onAppendResearchNote(
                                `[${selectedPointCode || 'PT'}] ${
                                  r.suggestedRevision?.decisionSummary ||
                                  r.text.split('\n')[0]
                                }`
                              )
                            }
                          >
                            Kirim ke Catatan Riset
                          </Button>
                        </div>
                      </div>
                    ))}
                  </motion.div>
                );
              })
            )}
          </div>

          {/* Sticky Bottom Composer */}
          {selectedPoint && (
            <div className="p-3.5 border-t border-[#DFD7C5] bg-[#EFE9DA]/60 space-y-2.5 shrink-0">
              <div className="flex flex-wrap gap-1.5">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    disabled={isAIDisabled}
                    onClick={() => handleAskAI(qp)}
                    className="px-2 py-1 rounded-md bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-[11px] font-medium text-[#121224] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {qp}
                  </button>
                ))}
              </div>

              <Textarea
                rows={2}
                value={draftMessage}
                onChange={(e) => setDraftMessage(e.target.value)}
                placeholder="Tulis komentar koreksi, pertanyaan, atau arahan revisi untuk AI pada poin ini..."
                className="resize-none bg-[#FCFBF7]"
              />

              {isAIDisabled && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                  <span>
                    {settings.strictZeroAI
                      ? 'Strict 0% AI Mode aktif: hanya Simpan Catatan (0 token) yang tersedia.'
                      : 'Kuota token bulanan 100%: diskusi AI diblokir.'}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="underline font-semibold cursor-pointer shrink-0"
                  >
                    Pengaturan
                  </button>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!draftMessage.trim()}
                  leadingIcon={<StickyNote className="w-3.5 h-3.5" />}
                  onClick={handleSaveNote}
                >
                  Simpan Catatan
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!draftMessage.trim() || isAIDisabled}
                  leadingIcon={<DotMatrixPenguin mode="filled" size={14} />}
                  onClick={() => handleAskAI()}
                >
                  Tanya AI
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
