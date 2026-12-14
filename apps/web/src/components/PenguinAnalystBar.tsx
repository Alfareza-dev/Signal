'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, ChevronRight, Minimize2 } from 'lucide-react';
import {
  ActiveTab,
  MonitoredAccount,
  ResearchVersion,
  ThresholdConfig,
  WorkspaceSettings,
} from '@/types/problemhub';
import {
  generateTabInsights,
  PenguinActionType,
} from '@/utils/penguinInsights';
import { AnimatedPenguinCharacter } from './AnimatedPenguinCharacter';
import { Badge, Button } from '@/components/ui';

const STORAGE_KEY_PENGUIN_MINIMIZED = 'signal_penguin_minimized_v1';

interface PenguinAnalystBarProps {
  userId?: string;
  activeTab: ActiveTab;
  version: ResearchVersion;
  settings: WorkspaceSettings;
  thresholdConfig: ThresholdConfig;
  monitoredAccounts: MonitoredAccount[];
  isReaderMode: boolean;
  syncingCount?: number;
  onAction: (actionType: PenguinActionType, payload?: string) => void;
}

export function PenguinAnalystBar({
  userId,
  activeTab,
  version,
  settings,
  thresholdConfig,
  monitoredAccounts,
  isReaderMode,
  syncingCount = 0,
  onAction,
}: PenguinAnalystBarProps) {
  const minimizedStorageKey = `${STORAGE_KEY_PENGUIN_MINIMIZED}_${userId || 'guest'}`;
  const [minimized, setMinimized] = useState(false);
  const [insightIdx, setInsightIdx] = useState(0);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(minimizedStorageKey);
      setMinimized(saved === 'true');
    } catch {
      // ignore
    }
  }, [minimizedStorageKey]);

  const toggleMinimized = (val: boolean) => {
    setMinimized(val);
    try {
      localStorage.setItem(minimizedStorageKey, String(val));
    } catch {
      // ignore
    }
  };

  const insights = useMemo(
    () =>
      generateTabInsights(
        activeTab,
        version,
        settings,
        thresholdConfig,
        monitoredAccounts,
        syncingCount
      ),
    [
      activeTab,
      version,
      settings,
      thresholdConfig,
      monitoredAccounts,
      syncingCount,
    ]
  );

  // Reset stepper index when switching tabs
  useEffect(() => {
    setInsightIdx(0);
  }, [activeTab, version.id]);

  if (isReaderMode) return null;

  const current = insights[insightIdx % insights.length] || insights[0];
  if (!current) return null;

  const handleNextInsight = () => {
    if (insights.length <= 1) return;
    setInsightIdx((prev) => (prev + 1) % insights.length);
  };

  const moodBadgeVariant =
    current.mood === 'alert'
      ? 'warning'
      : current.mood === 'ready'
      ? 'success'
      : 'neutral';

  if (minimized) {
    return (
      <div className="fixed bottom-4 right-5 z-30 print:hidden">
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          onClick={() => toggleMinimized(false)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#FBF8F0] border-[1.5px] border-[#121224] hover:bg-[#EDEBFF] shadow-[3px_3px_0_#1A1AFF] text-xs font-semibold text-[#121224] cursor-pointer transition-colors"
        >
          <AnimatedPenguinCharacter mood={current.mood} size={20} />
          <span>Penguin Analyst ({insights.length} saran)</span>
        </motion.button>
      </div>
    );
  }

  return (
    <div className="px-6 pt-3.5 pb-1 bg-[#F4EFE2] shrink-0 print:hidden">
      <div className="bg-[#FBF8F0] border-[2px] border-dashed border-[#1A1AFF] rounded-[20px] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <AnimatedPenguinCharacter
            mood={current.mood}
            size={44}
            onClick={handleNextInsight}
          />

          <AnimatePresence mode="wait">
            <motion.div
              key={`${activeTab}-${current.id}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -3 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="min-w-0 space-y-1"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <Badge
                  variant={moodBadgeVariant}
                  className="font-mono text-[10px] uppercase tracking-wider"
                >
                  {current.statusLabel}
                </Badge>
                {insights.length > 1 && (
                  <button
                    type="button"
                    onClick={handleNextInsight}
                    className="inline-flex items-center gap-0.5 text-[11px] font-mono text-[#5B5A6E] hover:text-[#1A1AFF] cursor-pointer"
                  >
                    <span>
                      {(insightIdx % insights.length) + 1}/{insights.length} · Berikutnya
                    </span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                )}
              </div>

              <p className="text-xs text-[#5B5A6E] leading-relaxed">
                {current.parts.map((part, idx) =>
                  part.bold ? (
                    <span key={idx} className="font-semibold text-[#121224]">
                      {part.text}
                    </span>
                  ) : (
                    <span key={idx}>{part.text}</span>
                  )
                )}
              </p>
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
          {current.ctaLabel && current.actionType && (
            <Button
              variant="secondary"
              size="sm"
              trailingIcon={<ArrowRight className="w-3 h-3" />}
              onClick={() => onAction(current.actionType!, current.actionPayload)}
            >
              {current.ctaLabel}
            </Button>
          )}
          <button
            type="button"
            onClick={() => toggleMinimized(true)}
            title="Lipat Penguin Analyst"
            aria-label="Lipat Penguin Analyst"
            className="p-1.5 rounded-xl text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] transition-colors cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
