import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, DEFAULT_THRESHOLD_CONFIG, getEffectiveMoscowItems } from '@/data/mockData';
import { apiFetch, setAuthToken, STORAGE_KEY_JWT } from '@/lib/apiClient';
import {
  applyLocalHumanTalkResolution,
  createLocalResearchVersion,
  fetchWorkspaceBootstrapData,
  loadLocalWorkspaceData,
  loginWorkspaceSession,
  STORAGE_KEYS,
  updateLocalFindingTriage,
} from '@/lib/signalRepository';
import { Project } from '@signal/shared';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();

  get length() {
    return this.store.size;
  }
  clear() {
    this.store.clear();
  }
  getItem(key: string) {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number) {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.store.delete(key);
  }
  setItem(key: string, value: string) {
    this.store.set(key, String(value));
  }
}

describe('@signal/web — signalRepository (mode local & mode api)', () => {
  let memoryStorage: MemoryStorage;

  beforeEach(() => {
    memoryStorage = new MemoryStorage();
    vi.stubGlobal('window', { localStorage: memoryStorage });
    vi.stubGlobal('localStorage', memoryStorage);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('Mode local — isolasi versi, triage, & sinkronisasi Human Talk ke MoSCoW', () => {
    it('menjaga isolasi penuh data antar-versi saat membuat versi baru (continue_keywords & empty)', () => {
      const bootstrap = loadLocalWorkspaceData();
      const baseProject: Project = structuredClone(bootstrap.projects[0]);
      const originalV1Count = baseProject.versions[0].findings.length;
      expect(originalV1Count).toBeGreaterThan(0);

      // 1. Mode continue_keywords -> menyalin keyword dengan totalScraped = 0, findings bersih
      const withV2 = createLocalResearchVersion(baseProject, {
        label: 'v3 — Iterasi Pasca Rilis',
        notes: 'Validasi ulang keluhan biaya',
        mode: 'continue_keywords',
      });

      const createdV2 = withV2.versions[withV2.versions.length - 1];
      expect(withV2.activeVersionId).toBe(createdV2.id);
      expect(createdV2.findings).toHaveLength(0);
      expect(createdV2.clusters).toHaveLength(0);
      expect(createdV2.keywords.length).toBeGreaterThan(0);
      expect(createdV2.keywords.every((k) => k.totalScraped === 0)).toBe(true);

      // Pastikan data versi lama tidak berubah sedikit pun
      expect(withV2.versions[0].findings).toHaveLength(originalV1Count);

      // 2. Mode empty -> versi benar-benar kosong tanpa keyword warisan
      const withV3 = createLocalResearchVersion(withV2, {
        label: 'v4 — Eksplorasi Baru',
        notes: 'Riset bersih dari nol',
        mode: 'empty',
      });
      const createdV3 = withV3.versions[withV3.versions.length - 1];
      expect(createdV3.keywords).toHaveLength(0);
      expect(createdV3.findings).toHaveLength(0);
    });

    it('memperbarui status triage temuan dan menandai isAiStale: true serta menyinkronkan Human Talk ke getEffectiveMoscowItems', () => {
      const bootstrap = loadLocalWorkspaceData();
      const project = structuredClone(bootstrap.projects[0]);
      const activeVer =
        project.versions.find((v) => v.id === project.activeVersionId) ||
        project.versions[0];

      // Pastikan versi awal isAiStale = false, lalu ubah temuan Raw menjadi Pain Point
      activeVer.isAiStale = false;
      const rawFinding =
        activeVer.findings.find((f) => f.status === 'Raw / Perlu Triage') ||
        activeVer.findings[0];
      rawFinding.status = 'Raw / Perlu Triage';

      const afterTriage = updateLocalFindingTriage(activeVer, rawFinding.id, {
        status: 'Pain Point',
        labels: ['Transparansi Biaya'],
      });

      const updatedFinding = afterTriage.findings.find(
        (f) => f.id === rawFinding.id
      );
      expect(updatedFinding?.status).toBe('Pain Point');
      expect(afterTriage.isAiStale).toBe(true);

      // Sinkronisasi Human Talk -> getEffectiveMoscowItems
      afterTriage.extractedPoints = [
        {
          id: 'pt-test-1',
          title: 'Draft Awal: Perbaiki Notifikasi Pembayaran',
          description: 'Pengguna bingung apakah saldo sudah terpotong.',
          suggestedMoscow: 'Could-Have',
          evidenceIds: [rawFinding.id],
          validationStatus: 'pending',
        },
      ];
      afterTriage.moscowItems = [];

      const { version: afterHumanTalk, moscowItems } =
        applyLocalHumanTalkResolution(afterTriage, 'pt-test-1', {
          editedTitle: 'Tampilkan Bukti Potong Saldo Real-Time',
          editedDescription:
            'Kirim push notification & badge status instan setelah otorisasi PIN.',
          suggestedMoscow: 'Must-Have',
          decisionNote: 'Disepakati tim Produk & UXR untuk prioritas utama',
        });

      expect(moscowItems).toHaveLength(1);
      expect(moscowItems[0].title).toBe(
        'Tampilkan Bukti Potong Saldo Real-Time'
      );
      expect(moscowItems[0].category).toBe('Must-Have');
      expect(moscowItems[0].decisionNote).toBe(
        'Disepakati tim Produk & UXR untuk prioritas utama'
      );

      // Verifikasi ulang pemanggilan langsung getEffectiveMoscowItems konsisten
      const recomputed = getEffectiveMoscowItems(afterHumanTalk);
      expect(recomputed[0].category).toBe('Must-Have');
      expect(recomputed[0].title).toBe(
        'Tampilkan Bukti Potong Saldo Real-Time'
      );

      // Pastikan penyimpanan ke localStorage menyaring kutipan duplikat saat dimuat kembali
      const dupProject: Project = structuredClone(project);
      dupProject.versions[0].findings.push({
        ...dupProject.versions[0].findings[0],
        id: 'FND-999',
        quote: `   ${dupProject.versions[0].findings[0].quote.toUpperCase()}   `,
      });
      const countBeforeDup = project.versions[0].findings.length;
      localStorage.setItem(STORAGE_KEYS.projects, JSON.stringify([dupProject]));

      const reloaded = loadLocalWorkspaceData();
      expect(reloaded.projects[0].versions[0].findings).toHaveLength(
        countBeforeDup
      );
    });
  });

  describe('Mode api — autentikasi JWT & pengiriman header Authorization: Bearer ke /api/v1', () => {
    it('menyimpan JWT saat login dan menyertakan Authorization: Bearer pada request endpoint /api/v1', async () => {
      const capturedRequests: { url: string; authHeader: string | null; method: string }[] = [];

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        const headers = new Headers(init?.headers as HeadersInit);
        capturedRequests.push({
          url,
          authHeader: headers.get('Authorization'),
          method: init?.method || 'GET',
        });

        if (url.endsWith('/api/v1/auth/login')) {
          return new Response(
            JSON.stringify({
              accessToken: 'jwt_live_token_abc123',
              user: {
                id: 'usr-1',
                name: 'Nadia Putri',
                email: 'researcher@signal.local',
                role: 'researcher',
              },
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (url.endsWith('/api/v1/projects')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (url.endsWith('/api/v1/settings')) {
          return new Response(JSON.stringify(DEFAULT_SETTINGS), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (url.endsWith('/api/v1/thresholds')) {
          return new Response(JSON.stringify(DEFAULT_THRESHOLD_CONFIG), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (url.endsWith('/api/v1/monitored-accounts')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });

      // 1. Login mode 'api' -> menyimpan token ke localStorage
      const user = await loginWorkspaceSession(
        { email: 'researcher@signal.local', password: 'SignalDemo2026!' },
        'api'
      );
      expect(user.name).toBe('Nadia Putri');
      expect(localStorage.getItem(STORAGE_KEY_JWT)).toBe('jwt_live_token_abc123');

      // 2. Bootstrap workspace mode 'api' -> seluruh 4 endpoint /api/v1 menerima Authorization: Bearer
      await fetchWorkspaceBootstrapData('api');

      const authedCalls = capturedRequests.filter(
        (r) => !r.url.endsWith('/auth/login')
      );
      expect(authedCalls).toHaveLength(4);
      for (const req of authedCalls) {
        expect(req.url).toContain('/api/v1/');
        expect(req.authHeader).toBe('Bearer jwt_live_token_abc123');
      }

      // 3. Uji mutasi langsung via apiFetch setelah rotasi token
      setAuthToken('jwt_rotated_999');
      await apiFetch('/settings', {
        method: 'PATCH',
        body: JSON.stringify({ strictZeroAI: false }),
      });

      const lastCall = capturedRequests[capturedRequests.length - 1];
      expect(lastCall.url).toContain('/api/v1/settings');
      expect(lastCall.method).toBe('PATCH');
      expect(lastCall.authHeader).toBe('Bearer jwt_rotated_999');
    });
  });
});
