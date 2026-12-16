'use client';

import { WorkspaceRealtimeEvent } from '@signal/shared';
import { API_BASE_URL, DATA_MODE, getAuthToken } from './apiClient';

export function parseSseFrames(
  chunkText: string,
  onFrame: (dataText: string) => void
): string {
  const normalized = chunkText.replace(/\r\n/g, '\n');
  const frames = normalized.split('\n\n');
  const remainder = frames.pop() ?? '';

  for (const frame of frames) {
    const dataLines: string[] = [];
    for (const rawLine of frame.split('\n')) {
      if (!rawLine || rawLine.startsWith(':')) continue;
      if (rawLine.startsWith('data:')) {
        dataLines.push(rawLine.slice(5).trimStart());
      }
    }
    if (dataLines.length > 0) {
      onFrame(dataLines.join('\n'));
    }
  }

  return remainder;
}

export function subscribeWorkspaceEvents(
  onEvent: (event: WorkspaceRealtimeEvent) => void
): () => void {
  if (typeof window === 'undefined' || DATA_MODE !== 'api') {
    return () => {};
  }

  let stopped = false;
  let retryDelayMs = 1500;
  let abortController: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const scheduleReconnect = () => {
    if (stopped) return;
    const waitMs = retryDelayMs;
    retryDelayMs = Math.min(15000, Math.round(retryDelayMs * 1.8));
    retryTimer = setTimeout(() => {
      void connect();
    }, waitMs);
  };

  const connect = async () => {
    if (stopped) return;
    const token = getAuthToken();
    if (!token) {
      scheduleReconnect();
      return;
    }

    abortController = new AbortController();
    try {
      const response = await fetch(`${API_BASE_URL}/events/stream`, {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        signal: abortController.signal,
        cache: 'no-store',
      });

      if (response.status === 401 || response.status === 403) {
        return;
      }

      if (!response.ok || !response.body) {
        scheduleReconnect();
        return;
      }

      retryDelayMs = 1500;
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = parseSseFrames(buffer, (dataText) => {
          try {
            const parsed = JSON.parse(dataText) as WorkspaceRealtimeEvent;
            if (parsed && parsed.type) {
              onEvent(parsed);
            }
          } catch {
            // Ignore non-JSON frames
          }
        });
      }

      if (!stopped) {
        scheduleReconnect();
      }
    } catch {
      if (!stopped) {
        scheduleReconnect();
      }
    }
  };

  void connect();

  return () => {
    stopped = true;
    if (retryTimer) clearTimeout(retryTimer);
    try {
      abortController?.abort();
    } catch {
      // ignore
    }
  };
}
