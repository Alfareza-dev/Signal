'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  Loader2,
  MessageSquare,
  NotebookPen,
  Pencil,
  Plus,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  AiExecutionOverrideMode,
  ExtractedCandidatePoint,
  Finding,
  HumanTalkComment,
  HumanTalkRevision,
  HumanValidationStatus,
  MoscowCategory,
  WorkspaceSettings,
} from '@/types/problemhub';
import {
  getMoscowDisplayLabel,
  isFindingIncludedInAnalysis,
} from '@signal/shared';
import { getSelectedAiModelBadge } from '@/lib/workspaceDefaults';
import { AiActionControl } from './AiActionControl';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import {
  Badge,
  Button,
  Card,
  InfoTooltip,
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
  aiMode?: AiExecutionOverrideMode;
  onAiModeChange?: (mode: AiExecutionOverrideMode) => void;
  isGeneratingAi?: boolean;
  onGenerateAi?: (mode: AiExecutionOverrideMode) => Promise<void>;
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
    payload: {
      messageType: 'note' | 'ai_chat';
      text: string;
      providerMode?: AiExecutionOverrideMode;
    }
  ) => Promise<void>;
  onApplyRevisionApi?: (pointId: string, messageId: string) => Promise<void>;
  onToggleCommentResolveApi?: (
    pointId: string,
    messageId: string,
    resolved: boolean
  ) => Promise<void>;
  onUpdateCommentApi?: (
    pointId: string,
    messageId: string,
    text: string
  ) => Promise<void>;
  onDeleteCommentApi?: (pointId: string, messageId: string) => Promise<void>;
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
  aiMode = 'local',
  onAiModeChange,
  isGeneratingAi = false,
  onGenerateAi,
  onOpenSettings,
  onUpdateExtractedPoints,
  onUpdateHumanComments,
  onCreatePointApi,
  onUpdatePointApi,
  onSendMessageApi,
  onApplyRevisionApi,
  onToggleCommentResolveApi,
  onUpdateCommentApi,
  onDeleteCommentApi,
  onAppendResearchNote,
  onGoToMoscow,
}: HumanTalkTabProps) {
  const [aiError, setAiError] = useState<string | null>(null);
  const [isSavingPoint, setIsSavingPoint] = useState(false);
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);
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
  const [showHeaderEvidence, setShowHeaderEvidence] = useState(false);
  const [draftMessage, setDraftMessage] = useState('');
  const [isAIThinking, setIsAIThinking] = useState(false);
  const [syncedPointBanner, setSyncedPointBanner] = useState<string | null>(
    null
  );
  const chatStreamRef = useRef<HTMLDivElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement>(null);

  const isAIDisabled = settings.strictZeroAI;
  const externalModelBadge = getSelectedAiModelBadge(settings, 'external');
  const isExternalUnconfigured = externalModelBadge.isUnconfigured;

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

  const reviewProgress = useMemo(() => {
    const total = extractedPoints.length;
    const decided = extractedPoints.filter(
      (p) => p.validationStatus !== 'pending'
    ).length;
    const isComplete = total > 0 && decided === total;
    return { total, decided, isComplete };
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
    void onUpdatePointApi?.(pointId, { validationStatus: status }).catch(
      () => undefined
    );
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
    void onUpdatePointApi?.(pointId, { validationStatus: 'rejected' }).catch(
      () => undefined
    );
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
    void onUpdatePointApi
      ?.(pointId, {
        title: editTitle.trim(),
        description: editDesc.trim(),
        editedTitle: editTitle.trim(),
        editedDescription: editDesc.trim(),
        suggestedMoscow: editMoscow,
        moscowRevisionApplied: true,
        validationStatus: nextStatus,
      })
      .catch(() => undefined);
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

  const pointTabCounts = useMemo(() => {
    const list = humanComments.filter((c) =>
      effectiveSelectedId ? c.pointId === effectiveSelectedId : true
    );
    let aiCount = 0;
    let noteCount = 0;
    for (const c of list) {
      const entryKind =
        c.kind || (c.replies.some((r) => r.isAI) ? 'ai_discussion' : 'note');
      if (entryKind === 'note') noteCount += 1;
      else aiCount += 1;
    }
    return { total: list.length, aiCount, noteCount };
  }, [humanComments, effectiveSelectedId]);

  const visibleEntries = useMemo(() => {
    const filtered = humanComments.filter((c) => {
      if (effectiveSelectedId && c.pointId !== effectiveSelectedId) return false;
      const entryKind =
        c.kind || (c.replies.some((r) => r.isAI) ? 'ai_discussion' : 'note');
      if (panelFilter !== 'all' && entryKind !== panelFilter) return false;
      return true;
    });
    return [...filtered].reverse();
  }, [humanComments, effectiveSelectedId, panelFilter]);

  useEffect(() => {
    setShowHeaderEvidence(false);
    setEditingNoteId(null);
    setEditingNoteText('');
    setAiError(null);
  }, [effectiveSelectedId]);

  useEffect(() => {
    const streamEl = chatStreamRef.current;
    if (!streamEl) return;
    streamEl.scrollTo({ top: streamEl.scrollHeight, behavior: 'smooth' });
  }, [effectiveSelectedId, visibleEntries.length, isAIThinking]);

  useEffect(() => {
    const el = chatTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [draftMessage]);

  const handleSaveNote = async () => {
    const text = draftMessage.trim();
    if (!text || !effectiveSelectedId || isSavingNote) return;
    setAiError(null);

    if (onSendMessageApi) {
      setIsSavingNote(true);
      try {
        await onSendMessageApi(effectiveSelectedId, {
          messageType: 'note',
          text,
        });
        setDraftMessage('');
      } catch (err) {
        setAiError(
          err instanceof Error ? err.message : 'Gagal menyimpan catatan ke server.'
        );
      } finally {
        setIsSavingNote(false);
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
    setDraftMessage('');
  };

  const handleSaveEditedNote = async (entry: HumanTalkComment) => {
    const nextText = editingNoteText.trim();
    if (!nextText) return;
    if (nextText === entry.text.trim()) {
      setEditingNoteId(null);
      setEditingNoteText('');
      return;
    }
    const prevComments = humanComments;
    onUpdateHumanComments(
      humanComments.map((c) =>
        c.id === entry.id ? { ...c, text: nextText } : c
      )
    );
    setEditingNoteId(null);
    setEditingNoteText('');
    if (onUpdateCommentApi) {
      try {
        await onUpdateCommentApi(entry.pointId, entry.id, nextText);
      } catch (err) {
        onUpdateHumanComments(prevComments);
        setAiError(
          err instanceof Error ? err.message : 'Gagal memperbarui catatan.'
        );
      }
    }
  };

  const handleDeleteNote = async (entry: HumanTalkComment) => {
    if (deletingNoteId) return;
    const prevComments = humanComments;
    setDeletingNoteId(entry.id);
    onUpdateHumanComments(humanComments.filter((c) => c.id !== entry.id));
    if (onDeleteCommentApi) {
      try {
        await onDeleteCommentApi(entry.pointId, entry.id);
      } catch (err) {
        onUpdateHumanComments(prevComments);
        setAiError(
          err instanceof Error ? err.message : 'Gagal menghapus catatan.'
        );
      } finally {
        setDeletingNoteId(null);
      }
    } else {
      setDeletingNoteId(null);
    }
  };

  const handleAskAI = async (overridePrompt?: string) => {
    const promptText = (overridePrompt ?? draftMessage).trim();
    if (!promptText || !selectedPoint || isAIDisabled || isAIThinking) return;

    const lowerPrompt = promptText.toLowerCase();
    const isEvidenceLookup =
      /(\d+)\s*(?:bukti|kutipan|contoh|temuan|quotes?|examples?|items?)/.test(
        lowerPrompt
      ) ||
      /\b(cek\s*bukti|daftar\s*bukti|bukti|kutipan|contoh|check\s+linked\s+evidence|evidence|quotes?)\b/i.test(
        lowerPrompt
      );

    if (isExternalUnconfigured && !isEvidenceLookup) {
      setAiError(
        'Diskusi AI Human Talk membutuhkan LLM Eksternal. Gunakan "+ Catatan" atau "Cek bukti", atau atur LLM Eksternal di Pengaturan > Mesin AI.'
      );
      return;
    }

    const targetPoint = selectedPoint;
    if (!overridePrompt) setDraftMessage('');
    setAiError(null);
    setIsAIThinking(true);

    if (onSendMessageApi) {
      try {
        await onSendMessageApi(targetPoint.id, {
          messageType: 'ai_chat',
          text: promptText,
          providerMode: isEvidenceLookup && isExternalUnconfigured ? 'local' : 'external',
        });
      } catch (err) {
        setAiError(
          err instanceof Error
            ? err.message
            : 'Gagal menghubungi Signal AI. Periksa pengaturan Koneksi AI lalu coba lagi.'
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
            <h2 className="text-base font-bold text-[#121224] inline-flex items-center gap-1.5">
              <span>Human Talk</span>
              <InfoTooltip
                text="Tinjau dan diskusikan keakuratan poin hasil AI bersama tim sebelum masuk ke prioritas MoSCoW"
                position="bottom"
              />
            </h2>
            <Badge
              variant={
                reviewProgress.isComplete
                  ? 'success'
                  : reviewProgress.decided > 0
                  ? 'warning'
                  : 'neutral'
              }
            >
              Progres Tinjauan: {reviewProgress.decided}/{reviewProgress.total}{' '}
              Poin Selesai
            </Badge>
          </div>
          <p className="text-xs text-[#5B5A6E]">
            Periksa keakuratan poin hasil AI, ubah jika perlu, atau diskusikan langsung sebelum masuk ke MoSCoW.
          </p>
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
            Atur Koneksi AI
          </button>
        </div>
      )}
      {/* 2-Column Layout: Left 5 cols Points | Right 7 cols Two-Way Chat Room */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-5 px-4 sm:px-6 py-4 sm:py-5 items-start">
        {/* Left Column: AI Extraction Points */}
        <div className="lg:col-span-5 space-y-3">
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
              Belum ada poin prioritas. Jalankan sintesis di AI Synthesis atau tambah poin manual.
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
              const linkedFindings = findings.filter(
                (f) =>
                  isFindingIncludedInAnalysis(f) &&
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
                      <Badge variant="outline">{getMoscowDisplayLabel(pt.suggestedMoscow)}</Badge>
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

        {/* Right Column: Two-Way Modern Chat Room */}
        <div className="lg:col-span-7 flex flex-col h-[calc(100vh-220px)] min-h-[560px] sticky top-4 rounded-2xl border border-[#DFD7C5] bg-[#F7F3E8] overflow-hidden shadow-[0_6px_20px_rgba(18,18,36,0.05)]">
          {/* Chat Room Header */}
          <div className="bg-[#FCFBF7] border-b border-[#DFD7C5] px-4 py-3 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {selectedPointCode && (
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#EFE9DA] border border-[#DFD7C5] text-[#121224] shrink-0">
                    {selectedPointCode}
                  </span>
                )}
                <h3 className="font-semibold text-sm text-[#121224] line-clamp-1">
                  {selectedPoint
                    ? selectedPoint.editedTitle || selectedPoint.title
                    : 'Ruang Diskusi & Catatan Poin'}
                </h3>
              </div>

              {selectedPoint && selectedPoint.evidenceIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHeaderEvidence((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F4EFE2] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-[11px] font-semibold text-[#121224] transition-colors cursor-pointer shrink-0"
                >
                  <span>Lihat Bukti ({selectedPoint.evidenceIds.length})</span>
                  {showHeaderEvidence ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Tabs
                value={panelFilter}
                onChange={setPanelFilter}
                options={[
                  {
                    id: 'all',
                    label:
                      pointTabCounts.total > 0
                        ? `Semua (${pointTabCounts.total})`
                        : 'Semua',
                  },
                  {
                    id: 'ai_discussion',
                    label:
                      pointTabCounts.aiCount > 0
                        ? `Chat AI (${pointTabCounts.aiCount})`
                        : 'Chat AI',
                  },
                  {
                    id: 'note',
                    label:
                      pointTabCounts.noteCount > 0
                        ? `Catatan (${pointTabCounts.noteCount})`
                        : 'Catatan',
                  },
                ]}
              />

              {selectedPoint && (
                <div className="flex items-center gap-1.5">
                  <Badge variant={getPointDiscussionState(selectedPoint).variant}>
                    {getPointDiscussionState(selectedPoint).label}
                  </Badge>
                  {selectedPoint.validationStatus !== 'rejected' && (
                    <button
                      type="button"
                      onClick={() => handleRejectAndClose(selectedPoint.id)}
                      className="px-2 py-0.5 rounded-md text-[11px] font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer transition-colors"
                    >
                      Tolak Poin
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Inline Evidence Drawer */}
          <AnimatePresence>
            {showHeaderEvidence &&
              selectedPoint &&
              selectedPoint.evidenceIds.length > 0 && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="overflow-hidden border-b border-[#DFD7C5] bg-[#F4EFE2] shrink-0"
                >
                  <div className="max-h-40 overflow-y-auto px-4 py-2.5 space-y-1.5">
                    {(() => {
                      const headerFindings = findings.filter(
                        (f) =>
                          isFindingIncludedInAnalysis(f) &&
                          selectedPoint.evidenceIds.includes(f.id)
                      );
                      if (headerFindings.length === 0) {
                        return (
                          <p className="text-[11px] text-[#5B5A6E] italic">
                            Referensi kutipan: {selectedPoint.evidenceIds.join(', ')}
                          </p>
                        );
                      }
                      return headerFindings.map((f) => (
                        <div
                          key={f.id}
                          className="p-2 rounded-lg bg-[#FCFBF7] border border-[#DFD7C5] text-[11.5px] leading-snug"
                        >
                          <span className="font-mono font-bold text-[#5B5A6E] mr-1.5">
                            {f.id}
                          </span>
                          <span className="text-[#121224]">“{f.quote}”</span>
                        </div>
                      ));
                    })()}
                  </div>
                </motion.div>
              )}
          </AnimatePresence>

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
                Lihat di MoSCoW
              </button>
            </div>
          )}

          {/* Chat Message Stream */}
          <div
            ref={chatStreamRef}
            className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5"
          >
            {visibleEntries.length === 0 && !isAIThinking ? (
              panelFilter === 'note' ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 space-y-2.5">
                  <div className="w-10 h-10 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] flex items-center justify-center text-[#121224]">
                    <NotebookPen className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <p className="text-xs font-semibold text-[#121224]">
                    Belum ada catatan untuk poin ini.
                  </p>
                  <p className="text-xs text-[#5B5A6E] max-w-sm leading-relaxed">
                    Simpan catatan tim, keputusan diskusi, atau tindak lanjut di sini (tersimpan permanen, tanpa kuota API).
                  </p>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 space-y-2.5">
                  <DotMatrixPenguin
                    mode={isAIDisabled ? 'outline' : 'filled'}
                    size={34}
                  />
                  <p className="text-xs text-[#5B5A6E] max-w-sm leading-relaxed">
                    Tanyakan alasan prioritas, minta pertajam solusi, atau simpan catatan untuk poin ini.
                  </p>
                </div>
              )
            ) : (
              visibleEntries.map((entry) => {
                const isNote =
                  entry.kind === 'note' ||
                  (!entry.kind && !entry.replies.some((r) => r.isAI));

                if (isNote) {
                  const isEditingThisNote = editingNoteId === entry.id;
                  return (
                    <motion.div
                      key={entry.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                      className={`w-full rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] border-l-4 px-4 py-3 text-[#121224] space-y-2.5 shadow-[0_1px_4px_rgba(18,18,36,0.04)] ${
                        entry.resolved
                          ? 'border-l-emerald-500'
                          : 'border-l-[#1D28F2]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F4EFE2] border border-[#DFD7C5] text-[10.5px] font-semibold text-[#121224]">
                            <NotebookPen className="w-3 h-3 text-[#1D28F2]" aria-hidden="true" />
                            <span>Catatan</span>
                          </span>
                          <span className="text-[11px] font-mono text-[#6B645C]">
                            {entry.timestamp || 'Baru saja'}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleResolve(entry.id)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border cursor-pointer transition-colors ${
                              entry.resolved
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : 'bg-[#F4EFE2] border-[#DFD7C5] text-[#5B5A6E] hover:text-[#121224]'
                            }`}
                          >
                            <Check className="w-2.5 h-2.5" />
                            <span>
                              {entry.resolved ? 'Selesai' : 'Tandai Selesai'}
                            </span>
                          </button>

                          {!isEditingThisNote && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(entry.id);
                                setEditingNoteText(entry.text);
                              }}
                              title="Edit catatan"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EFE9DA] cursor-pointer transition-colors"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={deletingNoteId === entry.id}
                            onClick={() => handleDeleteNote(entry)}
                            title="Hapus catatan"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium text-[#5B5A6E] hover:text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </div>

                      {isEditingThisNote ? (
                        <div className="space-y-2">
                          <Textarea
                            rows={2}
                            value={editingNoteText}
                            onChange={(e) => setEditingNoteText(e.target.value)}
                            className="text-xs"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(null);
                                setEditingNoteText('');
                              }}
                              className="px-2.5 py-1 rounded-lg border border-[#DFD7C5] bg-[#FCFBF7] text-[11px] font-medium text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              disabled={!editingNoteText.trim()}
                              onClick={() => handleSaveEditedNote(entry)}
                              className="px-3 py-1 rounded-lg bg-[#121224] hover:bg-[#1D28F2] text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
                            >
                              Simpan
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs leading-relaxed text-[#121224] whitespace-pre-line">
                          {entry.text}
                        </p>
                      )}

                      <div className="pt-1.5 border-t border-[#EFE9DA] flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            onAppendResearchNote(
                              `[${selectedPointCode || 'PT'}] ${entry.text}`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4EFE2] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-[11px] font-semibold text-[#121224] cursor-pointer transition-colors"
                        >
                          <NotebookPen className="w-3 h-3" />
                          <span>Kirim ke Catatan Riset</span>
                        </button>
                      </div>
                    </motion.div>
                  );
                }

                return (
                  <div key={entry.id} className="space-y-2.5">
                    {/* User Message Bubble (Right-aligned) */}
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                      className="ml-auto max-w-[82%] rounded-2xl rounded-br-sm bg-[#EEF0FF] border border-[#CFD6FF] px-3.5 py-2.5 text-[#121224] space-y-1"
                    >
                      <p className="text-xs leading-relaxed whitespace-pre-line">
                        {entry.text}
                      </p>
                      <p className="text-[10px] text-right text-[#5B6399]">
                        {entry.timestamp}
                      </p>
                    </motion.div>

                    {/* Signal AI Reply Bubble (Separate Left-aligned) */}
                    {entry.replies.map((r) => (
                      <motion.div
                        key={r.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="mr-auto max-w-[88%] rounded-2xl rounded-bl-sm bg-[#FCFBF7] border border-[#DFD7C5] px-4 py-3 shadow-[0_2px_8px_rgba(18,18,36,0.04)]"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-1.5">
                            <DotMatrixPenguin mode="filled" size={15} />
                            <span className="px-1.5 py-0.5 rounded bg-[#EFE9DA] text-[10px] font-bold text-[#121224]">
                              Signal AI
                            </span>
                            <span className="text-[10px] text-[#8C857B]">
                              {r.timestamp}
                            </span>
                          </div>
                          {r.tokensUsed ? (
                            <span className="font-mono text-[10px] text-[#8C857B]">
                              {r.tokensUsed} token
                            </span>
                          ) : null}
                        </div>

                        <p className="text-xs leading-relaxed text-[#22202E] whitespace-pre-line">
                          {r.text}
                        </p>

                        <div className="border-t border-[#EFE9DA] pt-2 mt-2.5 flex flex-wrap items-center gap-2">
                          {r.suggestedRevision?.newPointIdea ? (
                            r.suggestedRevision.applied ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-700">
                                <Check className="w-3 h-3" />
                                <span>Poin Baru Ditambahkan</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isSavingPoint}
                                onClick={() =>
                                  handleCreatePointFromAI(
                                    entry.id,
                                    r.id,
                                    r.suggestedRevision!.newPointIdea!
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#1D28F2] hover:bg-[#1520D6] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                              >
                                <FilePlus2 className="w-3 h-3" />
                                <span>Jadikan Poin Baru</span>
                              </button>
                            )
                          ) : (
                            r.suggestedRevision &&
                            (r.suggestedRevision.applied ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-700">
                                <Check className="w-3 h-3" />
                                <span>Revisi Diterapkan</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={applyingRevisionId === r.id}
                                onClick={() =>
                                  handleApplyAndResolve(
                                    entry.id,
                                    r.id,
                                    r.suggestedRevision!
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#1D28F2] hover:bg-[#1520D6] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                              >
                                <Check className="w-3 h-3" />
                                <span>Terapkan Revisi</span>
                              </button>
                            ))
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              onAppendResearchNote(
                                `[${selectedPointCode || 'PT'}] ${
                                  r.suggestedRevision?.decisionSummary ||
                                  r.text.split('\n')[0]
                                }`
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4EFE2] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-[11px] font-semibold text-[#121224] cursor-pointer transition-colors"
                          >
                            <NotebookPen className="w-3 h-3" />
                            <span>Kirim ke Catatan Riset</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleResolve(entry.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                              entry.resolved
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : 'bg-[#FCFBF7] border-[#DFD7C5] text-[#5B5A6E] hover:text-[#121224] hover:bg-[#F4EFE2]'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                            <span>Selesai</span>
                          </button>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                );
              })
            )}

            <AnimatePresence>
              {isAIThinking && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  className="mr-auto max-w-[75%] rounded-2xl rounded-bl-sm bg-[#FCFBF7] border border-[#DFD7C5] px-4 py-2.5 flex items-center gap-2.5 shadow-[0_2px_8px_rgba(18,18,36,0.04)]"
                >
                  <DotMatrixPenguin mode="morphing" size={18} />
                  <span className="text-xs font-medium text-[#5B5A6E]">
                    Signal AI sedang mengetik...
                  </span>
                  <span className="inline-flex gap-1 ml-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1D28F2] animate-pulse" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1D28F2] animate-pulse [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1D28F2] animate-pulse [animation-delay:300ms]" />
                  </span>
                </motion.div>
              )}
            </AnimatePresence>

            <div ref={chatBottomRef} />
          </div>

          {/* Chat / Notes Input Dock */}
          {selectedPoint && (
            <div className="bg-[#FCFBF7] border-t border-[#DFD7C5] px-3.5 py-3 shrink-0 space-y-2">
              {panelFilter !== 'note' && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {quickPrompts.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      disabled={isAIDisabled || isAIThinking}
                      onClick={() => handleAskAI(qp)}
                      className="px-2.5 py-1 rounded-full bg-[#F4EFE2] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-[11px] font-medium text-[#121224] whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              )}

              {panelFilter !== 'note' && (isAIDisabled || isExternalUnconfigured) && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                  <span>
                    {isAIDisabled
                      ? 'Mode Lokal Penuh aktif: hanya + Catatan yang tersedia.'
                      : 'Diskusi AI membutuhkan LLM Eksternal. Gunakan + Catatan / "Cek bukti", atau atur LLM Eksternal.'}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="underline font-semibold cursor-pointer shrink-0"
                  >
                    Atur AI
                  </button>
                </div>
              )}

              <div className="flex items-end gap-2 rounded-xl border border-[#D5CBB8] bg-[#F4EFE2]/60 px-3 py-2 focus-within:border-[#1D28F2] focus-within:bg-[#FCFBF7] transition-colors">
                <textarea
                  ref={chatTextareaRef}
                  rows={1}
                  value={draftMessage}
                  onChange={(e) => setDraftMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (!draftMessage.trim()) return;
                      if (panelFilter === 'note' || isAIDisabled) {
                        void handleSaveNote();
                      } else if (!isAIThinking) {
                        void handleAskAI();
                      }
                    }
                  }}
                  placeholder={
                    panelFilter === 'note'
                      ? 'Tulis catatan tim atau tindak lanjut untuk poin ini...'
                      : panelFilter === 'ai_discussion'
                      ? 'Tanyakan analisis atau minta revisi ke Signal AI...'
                      : 'Tulis pesan untuk AI atau catatan poin...'
                  }
                  className="flex-1 min-w-0 bg-transparent text-xs text-[#121224] placeholder:text-[#5B5A6E] resize-none focus:outline-none leading-relaxed max-h-[96px] py-1"
                />

                {panelFilter === 'note' ? (
                  <button
                    type="button"
                    disabled={!draftMessage.trim() || isSavingNote}
                    onClick={handleSaveNote}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#121224] hover:bg-[#1D28F2] text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                  >
                    {isSavingNote ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Menyimpan...</span>
                      </>
                    ) : (
                      <span>Simpan Catatan</span>
                    )}
                  </button>
                ) : (
                  <>
                    {panelFilter === 'all' && (
                      <button
                        type="button"
                        disabled={!draftMessage.trim() || isSavingNote}
                        onClick={handleSaveNote}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5CBB8] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                      >
                        {isSavingNote ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <span>+ Catatan</span>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!draftMessage.trim() || isAIDisabled || isAIThinking}
                      onClick={() => handleAskAI()}
                      className="px-3 py-1.5 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                    >
                      Kirim
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
