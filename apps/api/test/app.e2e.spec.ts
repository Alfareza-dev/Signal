import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  DiscussionMessageTypeEnum,
  DiscussionSenderEnum,
  FindingStatusEnum,
  MoscowCategoryEnum,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { WorkerBridgeService } from '../src/queues/worker-bridge.service';

class InMemoryPrismaMock {
  private seq = 1;
  private nextId(prefix: string) {
    return `${prefix}-${this.seq++}`;
  }

  users: Record<string, any>[] = [];
  workspaceSettings = new Map<string, Record<string, any>>();
  thresholdConfigs = new Map<string, Record<string, any>>();
  monitoredAccounts: Record<string, any>[] = [];
  projects: Record<string, any>[] = [];
  versions: Record<string, any>[] = [];
  keywords: Record<string, any>[] = [];
  findings: Record<string, any>[] = [];
  clusters: Record<string, any>[] = [];
  extractedPoints: Record<string, any>[] = [];
  discussionMessages: Record<string, any>[] = [];
  moscowItems: Record<string, any>[] = [];
  aiInsightCaches = new Map<string, Record<string, any>>();

  constructor() {
    this.users.push({
      id: 'usr-1',
      email: 'researcher@signal.local',
      name: 'Nadia Putri',
      passwordHash: bcrypt.hashSync('SignalDemo2026!', 8),
      role: 'researcher',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    this.workspaceSettings.set('default', {
      id: 'default',
      strictZeroAI: false,
      localClusteringModel: 'minilm-l12-v2',
      clusteringSimilarityThreshold: 0.72,
      clusteringConcurrency: 1,
      llmProvider: 'gemini-flash-lite',
      apiKey: '',
      ollamaBaseUrl: 'http://localhost:11434',
      temperature: 0.2,
      synthesisLanguage: 'id',
      strictStructuredJson: true,
      monthlyTokenCap: 20000,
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
      scraperProvider: 'builtin',
      apifyApiToken: '',
      sessionCookies: {},
      maxItemsPerScrape: 50,
      requestDelayMs: 0,
      maxRetries: 3,
      proxyEndpoint: '',
      rotateUserAgent: true,
      schedulerTimezone: 'Asia/Jakarta (WIB)',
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
      updatedAt: new Date(),
    });

    this.thresholdConfigs.set('default', {
      id: 'default',
      scoreThreshold: 8,
      parameters: [
        {
          id: 'p-kw',
          type: 'keyword',
          title: 'Kata Kunci Masalah',
          description: 'Kata kunci friksi pembayaran',
          points: 5,
          active: true,
          keywords: ['biaya', 'kendala', 'masalah', 'qris'],
        },
        {
          id: 'p-int',
          type: 'interactions',
          title: 'Interaksi >= 100',
          description: 'Interaksi publik tinggi',
          points: 4,
          active: true,
          minInteractions: 100,
        },
        {
          id: 'p-tag',
          type: 'direct_tag',
          title: 'Tag Langsung',
          description: 'Mention akun resmi',
          points: 3,
          active: true,
        },
      ],
      updatedAt: new Date(),
    });

    this.monitoredAccounts.push({
      id: 'acc-1',
      handle: '@signal_pay',
      platform: 'X / Twitter',
      category: 'Brand Utama',
      active: true,
      lastChecked: '2026-12-01',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  private stripUndefined(data: Record<string, any>) {
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(data)) {
      if (v !== undefined) clean[k] = v;
    }
    return clean;
  }

  private hydratePoint(pt: Record<string, any>, include?: Record<string, any>) {
    const copy = { ...pt };
    if (include?.discussions) {
      copy.discussions = this.discussionMessages
        .filter((d) => d.pointId === pt.id)
        .map((d) => ({ ...d }));
    }
    return copy;
  }

  private hydrateVersion(ver: Record<string, any>, include?: Record<string, any>) {
    const copy = { ...ver };
    if (!include) return copy;
    if (include.keywords) {
      copy.keywords = this.keywords
        .filter((k) => k.versionId === ver.id)
        .map((k) => ({ ...k }));
    }
    if (include.findings) {
      copy.findings = this.findings
        .filter((f) => f.versionId === ver.id)
        .map((f) => ({ ...f }));
    }
    if (include.clusters) {
      copy.clusters = this.clusters
        .filter((c) => c.versionId === ver.id)
        .map((c) => ({ ...c }));
    }
    if (include.extractedPoints) {
      const ptInclude =
        typeof include.extractedPoints === 'object'
          ? include.extractedPoints.include
          : undefined;
      copy.extractedPoints = this.extractedPoints
        .filter((p) => p.versionId === ver.id)
        .map((p) => this.hydratePoint(p, ptInclude));
    }
    if (include.moscowItems) {
      copy.moscowItems = this.moscowItems
        .filter((m) => m.versionId === ver.id)
        .map((m) => ({ ...m }));
    }
    return copy;
  }

  private hydrateProject(proj: Record<string, any>, include?: Record<string, any>) {
    const copy = { ...proj };
    if (include?.versions) {
      const verInclude =
        typeof include.versions === 'object' ? include.versions.include : undefined;
      copy.versions = this.versions
        .filter((v) => v.projectId === proj.id)
        .map((v) => this.hydrateVersion(v, verInclude));
    }
    return copy;
  }

  user = {
    findUnique: async ({ where }: any) => {
      return (
        this.users.find(
          (u) =>
            (where.email && u.email === where.email) ||
            (where.id && u.id === where.id)
        ) || null
      );
    },
  };

  workspaceSetting = {
    findUnique: async ({ where }: any) => {
      const row = this.workspaceSettings.get(where.id);
      return row ? { ...row } : null;
    },
    create: async ({ data }: any) => {
      const row = { id: 'default', cacheHits: 0, ...data, updatedAt: new Date() };
      this.workspaceSettings.set(row.id, row);
      return { ...row };
    },
    update: async ({ where, data }: any) => {
      const existing = this.workspaceSettings.get(where.id) || { id: where.id };
      const clean = this.stripUndefined(data);
      if (clean.cacheHits && typeof clean.cacheHits === 'object' && 'increment' in clean.cacheHits) {
        clean.cacheHits = (existing.cacheHits || 0) + clean.cacheHits.increment;
      }
      const next = { ...existing, ...clean, updatedAt: new Date() };
      this.workspaceSettings.set(where.id, next);
      return { ...next };
    },
  };

  thresholdConfig = {
    findUnique: async ({ where }: any) => {
      const row = this.thresholdConfigs.get(where.id);
      return row ? { ...row } : null;
    },
    create: async ({ data }: any) => {
      const row = { ...data, updatedAt: new Date() };
      this.thresholdConfigs.set(row.id, row);
      return { ...row };
    },
    update: async ({ where, data }: any) => {
      const existing = this.thresholdConfigs.get(where.id) || { id: where.id };
      const next = { ...existing, ...this.stripUndefined(data), updatedAt: new Date() };
      this.thresholdConfigs.set(where.id, next);
      return { ...next };
    },
  };

  monitoredAccount = {
    findMany: async ({ where }: any = {}) => {
      return this.monitoredAccounts.filter((a) =>
        where?.active !== undefined ? a.active === where.active : true
      );
    },
    findUnique: async ({ where }: any) =>
      this.monitoredAccounts.find((a) => a.id === where.id) || null,
    create: async ({ data }: any) => {
      const row = { id: this.nextId('acc'), createdAt: new Date(), updatedAt: new Date(), ...data };
      this.monitoredAccounts.push(row);
      return { ...row };
    },
    update: async ({ where, data }: any) => {
      const idx = this.monitoredAccounts.findIndex((a) => a.id === where.id);
      this.monitoredAccounts[idx] = {
        ...this.monitoredAccounts[idx],
        ...this.stripUndefined(data),
        updatedAt: new Date(),
      };
      return { ...this.monitoredAccounts[idx] };
    },
    delete: async ({ where }: any) => {
      const idx = this.monitoredAccounts.findIndex((a) => a.id === where.id);
      const [removed] = this.monitoredAccounts.splice(idx, 1);
      return removed;
    },
  };

  project = {
    findMany: async ({ include }: any = {}) =>
      this.projects.map((p) => this.hydrateProject(p, include)),
    findUnique: async ({ where, include }: any) => {
      const found = this.projects.find((p) => p.id === where.id);
      return found ? this.hydrateProject(found, include) : null;
    },
    create: async ({ data }: any) => {
      const row = {
        id: this.nextId('proj'),
        name: data.name,
        description: data.description ?? '',
        activeVersionId: data.activeVersionId ?? null,
        farmingPresets: data.farmingPresets ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      this.projects.push(row);
      return { ...row };
    },
    update: async ({ where, data }: any) => {
      const idx = this.projects.findIndex((p) => p.id === where.id);
      this.projects[idx] = {
        ...this.projects[idx],
        ...this.stripUndefined(data),
        updatedAt: new Date(),
      };
      return { ...this.projects[idx] };
    },
    delete: async ({ where }: any) => {
      const idx = this.projects.findIndex((p) => p.id === where.id);
      const [removed] = this.projects.splice(idx, 1);
      return removed;
    },
  };

  researchVersion = {
    findUnique: async ({ where, include }: any) => {
      const found = this.versions.find((v) => v.id === where.id);
      return found ? this.hydrateVersion(found, include) : null;
    },
    create: async ({ data }: any) => {
      const row = {
        id: this.nextId('ver'),
        projectId: data.projectId,
        label: data.label,
        keywordQuery: data.keywordQuery ?? '',
        notes: data.notes ?? '',
        researchNotes: data.researchNotes ?? '',
        isAiStale: data.isAiStale ?? false,
        schedule: data.schedule ?? null,
        aiObjective: data.aiObjective ?? null,
        aiExtraContext: data.aiExtraContext ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      this.versions.push(row);
      return { ...row };
    },
    update: async ({ where, data }: any) => {
      const idx = this.versions.findIndex((v) => v.id === where.id);
      this.versions[idx] = {
        ...this.versions[idx],
        ...this.stripUndefined(data),
        updatedAt: new Date(),
      };
      return { ...this.versions[idx] };
    },
  };

  keyword = {
    findUnique: async ({ where }: any) =>
      this.keywords.find((k) => k.id === where.id) || null,
    findMany: async ({ where }: any = {}) =>
      this.keywords.filter((k) =>
        where?.versionId ? k.versionId === where.versionId : true
      ),
    create: async ({ data }: any) => {
      const row = {
        id: this.nextId('kw'),
        versionId: data.versionId,
        query: data.query,
        operator: data.operator ?? 'AND',
        sources: data.sources ?? [],
        schedule: data.schedule ?? null,
        totalScraped: data.totalScraped ?? 0,
        lastSyncedAt: data.lastSyncedAt ?? null,
        createdAt: new Date(),
      };
      this.keywords.push(row);
      return { ...row };
    },
    update: async ({ where, data }: any) => {
      const idx = this.keywords.findIndex((k) => k.id === where.id);
      const existing = this.keywords[idx];
      const clean = this.stripUndefined(data);
      if (clean.totalScraped && typeof clean.totalScraped === 'object' && 'increment' in clean.totalScraped) {
        clean.totalScraped = (existing.totalScraped || 0) + clean.totalScraped.increment;
      }
      this.keywords[idx] = { ...existing, ...clean };
      return { ...this.keywords[idx] };
    },
    delete: async ({ where }: any) => {
      const idx = this.keywords.findIndex((k) => k.id === where.id);
      const [removed] = this.keywords.splice(idx, 1);
      return removed;
    },
  };

  finding = {
    findMany: async ({ where }: any = {}) => {
      return this.findings.filter((f) => {
        if (where?.versionId && f.versionId !== where.versionId) return false;
        if (where?.code?.in && !where.code.in.includes(f.code)) return false;
        return true;
      });
    },
    findUnique: async ({ where }: any) =>
      this.findings.find((f) => f.id === where.id) || null,
    create: async ({ data }: any) => {
      const row = {
        id: this.nextId('fnd'),
        code: data.code,
        versionId: data.versionId,
        keywordId: data.keywordId ?? null,
        keywordLabel: data.keywordLabel ?? '',
        quote: data.quote,
        author: data.author,
        source: data.source,
        referenceUrl: data.referenceUrl ?? '',
        score: data.score ?? 0,
        status: data.status ?? FindingStatusEnum.raw,
        labels: data.labels ?? [],
        empathyQuadrant: data.empathyQuadrant ?? null,
        isMentionCollection: Boolean(data.isMentionCollection),
        interactions: data.interactions ?? 0,
        likes: data.likes ?? 0,
        shares: data.shares ?? 0,
        comments: data.comments ?? 0,
        isVerified: Boolean(data.isVerified),
        hasMedia: Boolean(data.hasMedia),
        isDirectTag: Boolean(data.isDirectTag),
        mentionedAccount: data.mentionedAccount ?? null,
        createdAt: new Date(),
      };
      this.findings.push(row);
      return { ...row };
    },
    update: async ({ where, data }: any) => {
      const idx = this.findings.findIndex((f) => f.id === where.id);
      this.findings[idx] = {
        ...this.findings[idx],
        ...this.stripUndefined(data),
      };
      return { ...this.findings[idx] };
    },
    delete: async ({ where }: any) => {
      const idx = this.findings.findIndex((f) => f.id === where.id);
      const [removed] = this.findings.splice(idx, 1);
      return removed;
    },
  };

  cluster = {
    deleteMany: async ({ where }: any = {}) => {
      const before = this.clusters.length;
      this.clusters = this.clusters.filter((c) => {
        const matchVersion = where?.versionId ? c.versionId === where.versionId : true;
        const matchManual =
          where?.isManual !== undefined ? c.isManual === where.isManual : true;
        return !(matchVersion && matchManual);
      });
      return { count: before - this.clusters.length };
    },
    create: async ({ data }: any) => {
      const row = {
        id: this.nextId('cls'),
        versionId: data.versionId,
        theme: data.theme,
        description: data.description ?? '',
        findingIds: data.findingIds ?? [],
        frequency: data.frequency ?? 0,
        selected: data.selected ?? true,
        isManual: data.isManual ?? false,
        createdAt: new Date(),
      };
      this.clusters.push(row);
      return { ...row };
    },
  };

  extractedPoint = {
    deleteMany: async ({ where }: any = {}) => {
      const before = this.extractedPoints.length;
      this.extractedPoints = this.extractedPoints.filter((p) => {
        const matchVer = where?.versionId ? p.versionId === where.versionId : true;
        const matchStatus = where?.validationStatus
          ? p.validationStatus === where.validationStatus
          : true;
        return !(matchVer && matchStatus);
      });
      return { count: before - this.extractedPoints.length };
    },
    create: async ({ data, include }: any) => {
      const row = {
        id: this.nextId('pt'),
        versionId: data.versionId,
        title: data.title,
        description: data.description ?? '',
        suggestedMoscow: data.suggestedMoscow ?? 'Must-Have',
        evidenceIds: data.evidenceIds ?? [],
        validationStatus: data.validationStatus ?? 'pending',
        editedTitle: data.editedTitle ?? null,
        editedDescription: data.editedDescription ?? null,
        decisionNote: data.decisionNote ?? null,
        moscowRevisionApplied: Boolean(data.moscowRevisionApplied),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      this.extractedPoints.push(row);
      return this.hydratePoint(row, include);
    },
    findUnique: async ({ where, include }: any) => {
      const found = this.extractedPoints.find((p) => p.id === where.id);
      return found ? this.hydratePoint(found, include) : null;
    },
    update: async ({ where, data, include }: any) => {
      const idx = this.extractedPoints.findIndex((p) => p.id === where.id);
      this.extractedPoints[idx] = {
        ...this.extractedPoints[idx],
        ...this.stripUndefined(data),
        updatedAt: new Date(),
      };
      return this.hydratePoint(this.extractedPoints[idx], include);
    },
    delete: async ({ where }: any) => {
      const idx = this.extractedPoints.findIndex((p) => p.id === where.id);
      const [removed] = this.extractedPoints.splice(idx, 1);
      return removed;
    },
  };

  discussionMessage = {
    aggregate: async () => {
      const sum = this.discussionMessages.reduce(
        (acc, m) => acc + (m.tokensUsed || 0),
        0
      );
      return { _sum: { tokensUsed: sum } };
    },
    create: async ({ data }: any) => {
      const row = {
        id: this.nextId('msg'),
        pointId: data.pointId,
        sender: data.sender ?? DiscussionSenderEnum.user,
        messageType: data.messageType ?? DiscussionMessageTypeEnum.note,
        text: data.text,
        suggestedRevision: data.suggestedRevision ?? null,
        applied: Boolean(data.applied),
        resolved: Boolean(data.resolved),
        tokensUsed: data.tokensUsed ?? 0,
        createdAt: new Date(),
      };
      this.discussionMessages.push(row);
      return { ...row };
    },
    findUnique: async ({ where }: any) =>
      this.discussionMessages.find((m) => m.id === where.id) || null,
    update: async ({ where, data }: any) => {
      const idx = this.discussionMessages.findIndex((m) => m.id === where.id);
      this.discussionMessages[idx] = {
        ...this.discussionMessages[idx],
        ...this.stripUndefined(data),
      };
      return { ...this.discussionMessages[idx] };
    },
    updateMany: async ({ where, data }: any) => {
      let count = 0;
      const clean = this.stripUndefined(data);
      this.discussionMessages = this.discussionMessages.map((m) => {
        if (where?.pointId && m.pointId === where.pointId) {
          count++;
          return { ...m, ...clean };
        }
        return m;
      });
      return { count };
    },
  };

  moscowItem = {
    findFirst: async ({ where }: any) => {
      return (
        this.moscowItems.find(
          (m) =>
            (!where?.versionId || m.versionId === where.versionId) &&
            (!where?.sourcePointId || m.sourcePointId === where.sourcePointId)
        ) || null
      );
    },
    findUnique: async ({ where }: any) =>
      this.moscowItems.find((m) => m.id === where.id) || null,
    create: async ({ data }: any) => {
      const row = {
        id: this.nextId('msc'),
        versionId: data.versionId,
        title: data.title,
        category: data.category ?? MoscowCategoryEnum.should,
        sourceType: data.sourceType ?? 'Manual',
        sourcePointId: data.sourcePointId ?? null,
        notes: data.notes ?? null,
        decisionNote: data.decisionNote ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      this.moscowItems.push(row);
      return { ...row };
    },
    update: async ({ where, data }: any) => {
      const idx = this.moscowItems.findIndex((m) => m.id === where.id);
      this.moscowItems[idx] = {
        ...this.moscowItems[idx],
        ...this.stripUndefined(data),
        updatedAt: new Date(),
      };
      return { ...this.moscowItems[idx] };
    },
    delete: async ({ where }: any) => {
      const idx = this.moscowItems.findIndex((m) => m.id === where.id);
      const [removed] = this.moscowItems.splice(idx, 1);
      return removed;
    },
    deleteMany: async ({ where }: any) => {
      const before = this.moscowItems.length;
      this.moscowItems = this.moscowItems.filter(
        (m) =>
          !(
            m.versionId === where.versionId &&
            m.sourcePointId === where.sourcePointId
          )
      );
      return { count: before - this.moscowItems.length };
    },
  };

  aiInsightCache = {
    findUnique: async ({ where }: any) => {
      const row = this.aiInsightCaches.get(where.cacheKey);
      return row ? { ...row } : null;
    },
    upsert: async ({ where, create, update }: any) => {
      const existing = this.aiInsightCaches.get(where.cacheKey);
      if (existing) {
        const next = { ...existing, ...update };
        this.aiInsightCaches.set(where.cacheKey, next);
        return { ...next };
      }
      const row = { id: this.nextId('cache'), createdAt: new Date(), ...create };
      this.aiInsightCaches.set(where.cacheKey, row);
      return { ...row };
    },
  };
}

describe('@signal/api — End-to-End Research & AI Synthesis Flow (In-Memory Prisma)', () => {
  let app: INestApplication;
  let db: InMemoryPrismaMock;
  let jwtToken = '';
  let projectId = '';
  let activeVersionId = '';
  let keywordId = '';
  let triagedFindingId = '';
  let extractedPointId = '';
  let aiReplyMessageId = '';

  beforeAll(async () => {
    db = new InMemoryPrismaMock();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(db)
      .overrideProvider(WorkerBridgeService)
      .useValue({
        enqueueScrapeKeyword: async () => null,
        enqueueScrapeVersion: async () => null,
        enqueueLocalClustering: async () => null,
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: false,
      })
    );
    await app.init();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('1. POST /api/v1/auth/login — kredensial salah 401 & kredensial valid menghasilkan JWT valid', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'researcher@signal.local', password: 'WrongPassword123' })
      .expect(401);

    const validRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'researcher@signal.local', password: 'SignalDemo2026!' })
      .expect(201);

    expect(validRes.body.accessToken).toBeTruthy();
    expect(validRes.body.user.email).toBe('researcher@signal.local');
    jwtToken = validRes.body.accessToken;

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${jwtToken}`)
      .expect(200);
    expect(meRes.body.name).toBe('Nadia Putri');
  });

  it('2. PATCH /api/v1/settings & POST /api/v1/settings/test-llm — simpan provider LLM dan verifikasi koneksi + latensi ms', async () => {
    const patchRes = await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .send({
        llmProvider: 'gemini-flash-lite',
        apiKey: 'gemini-test-key-xyz',
        enableCache: true,
      })
      .expect(200);

    expect(patchRes.body.llmProvider).toBe('gemini-flash-lite');
    expect(patchRes.body.apiKey).toBe('gemini-test-key-xyz');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
          usageMetadata: { totalTokenCount: 18 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const testRes = await request(app.getHttpServer())
      .post('/api/v1/settings/test-llm')
      .send({})
      .expect(201);

    expect(testRes.body.ok).toBe(true);
    expect(testRes.body.provider).toBe('gemini-flash-lite');
    expect(typeof testRes.body.latencyMs).toBe('number');
    expect(testRes.body.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('3. POST /api/v1/projects & POST /api/v1/projects/:id/versions — menguji mode empty dan continue_keywords (reset totalScraped: 0)', async () => {
    const projRes = await request(app.getHttpServer())
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({
        name: 'Riset Checkout QRIS',
        description: 'Evaluasi friksi pembayaran QRIS dan biaya layanan',
      })
      .expect(201);

    projectId = projRes.body.id;
    const v1Id = projRes.body.activeVersionId;
    expect(projRes.body.versions).toHaveLength(1);

    // Tambahkan 1 keyword di v1 lalu simulasikan sudah pernah di-scrape
    const v1Kw = await request(app.getHttpServer())
      .post(`/api/v1/versions/${v1Id}/keywords`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({ query: 'biaya admin QRIS', operator: 'AND' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/keywords/${v1Kw.body.id}/sync`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .expect(201);

    // Mode continue_keywords -> menyalin keyword tetapi mereset totalScraped ke 0
    const v2Continue = await request(app.getHttpServer())
      .post(`/api/v1/projects/${projectId}/versions`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({
        label: 'v2 — Lanjut Keyword',
        notes: 'Iterasi kedua dengan keyword v1',
        mode: 'continue_keywords',
      })
      .expect(201);

    expect(v2Continue.body.keywords).toHaveLength(1);
    expect(v2Continue.body.keywords[0].query).toBe('biaya admin QRIS');
    expect(v2Continue.body.keywords[0].totalScraped).toBe(0);
    expect(v2Continue.body.findings).toHaveLength(0);

    // Mode empty -> versi bersih tanpa keyword warisan
    const v3Empty = await request(app.getHttpServer())
      .post(`/api/v1/projects/${projectId}/versions`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({
        label: 'v3 — Eksplorasi Baru',
        notes: 'Mulai bersih',
        mode: 'empty',
      })
      .expect(201);

    expect(v3Empty.body.keywords).toHaveLength(0);
    expect(v3Empty.body.findings).toHaveLength(0);
    activeVersionId = v3Empty.body.id;
  });

  it('4. POST /api/v1/versions/:id/keywords & POST /api/v1/keywords/:id/sync — menambahkan temuan terskor ke versi aktif', async () => {
    const kwRes = await request(app.getHttpServer())
      .post(`/api/v1/versions/${activeVersionId}/keywords`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({
        query: 'kendala biaya QRIS',
        operator: 'AND',
        sources: ['X / Twitter', 'Instagram', 'TikTok', 'Threads', 'Play Store'],
      })
      .expect(201);

    keywordId = kwRes.body.id;

    const syncRes = await request(app.getHttpServer())
      .post(`/api/v1/keywords/${keywordId}/sync`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .expect(201);

    expect(syncRes.body.addedCount).toBe(5);
    expect(syncRes.body.findings).toHaveLength(5);
    expect(syncRes.body.findings[0].score).toBeGreaterThan(0);
    triagedFindingId = syncRes.body.findings[0].id;
  });

  it('5. PATCH /api/v1/findings/:id — mengubah status ke pain dan menandai versi isAiStale: true', async () => {
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/findings/${triagedFindingId}`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({
        status: 'Pain Point',
        labels: ['Transparansi Biaya'],
      })
      .expect(200);

    expect(patchRes.body.status).toBe('pain');

    const verAfterTriage = db.versions.find((v) => v.id === activeVersionId);
    expect(verAfterTriage?.isAiStale).toBe(true);
  });

  it('6. POST /api/v1/versions/:id/clusters/run — membentuk cluster lokal 0-token dan mereset isAiStale: false', async () => {
    const clusterRes = await request(app.getHttpServer())
      .post(`/api/v1/versions/${activeVersionId}/clusters/run`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .expect(201);

    expect(clusterRes.body.mode).toBe('local-0-token');
    expect(clusterRes.body.tokensUsed).toBe(0);
    expect(clusterRes.body.clusters.length).toBeGreaterThanOrEqual(1);
    expect(clusterRes.body.clusters[0].theme).toBe('Transparansi Biaya');

    const verAfterCluster = db.versions.find((v) => v.id === activeVersionId);
    expect(verAfterCluster?.isAiStale).toBe(false);
  });

  it('7. POST /api/v1/versions/:id/synthesis/extract — 403 saat strictZeroAI: true, lalu ekstraksi + sinkronisasi MoSCoW & cache hit (0 token)', async () => {
    // Aktifkan strictZeroAI -> wajib ditolak 403 Forbidden
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .send({ strictZeroAI: true })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/versions/${activeVersionId}/synthesis/extract`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({ objective: 'Prioritas perbaikan checkout Q1' })
      .expect(403);

    // Matikan strictZeroAI -> jalankan ekstraksi nyata (dengan mock LLM Gemini)
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .send({ strictZeroAI: false })
      .expect(200);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      points: [
                        {
                          title: 'Rincian Biaya QRIS di Layar Konfirmasi',
                          description:
                            'Tampilkan nominal biaya admin sebelum pengguna memasukkan PIN.',
                          suggestedMoscow: 'Should-Have',
                          evidenceIds: ['FND-101'],
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
          usageMetadata: { totalTokenCount: 145 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const firstExtract = await request(app.getHttpServer())
      .post(`/api/v1/versions/${activeVersionId}/synthesis/extract`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({ objective: 'Prioritas perbaikan checkout Q1' })
      .expect(201);

    expect(firstExtract.body.cached).toBe(false);
    expect(firstExtract.body.tokensUsed).toBe(145);
    expect(firstExtract.body.points).toHaveLength(1);
    extractedPointId = firstExtract.body.points[0].id;

    // Pastikan tersinkron otomatis ke MoscowItem
    const moscowInDb = db.moscowItems.filter(
      (m) => m.versionId === activeVersionId && m.sourcePointId === extractedPointId
    );
    expect(moscowInDb).toHaveLength(1);
    expect(moscowInDb[0].category).toBe('should');

    // Pemanggilan kedua dengan parameter identik -> cache hit, 0 token tambahan, tanpa panggil fetch lagi
    const secondExtract = await request(app.getHttpServer())
      .post(`/api/v1/versions/${activeVersionId}/synthesis/extract`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({ objective: 'Prioritas perbaikan checkout Q1' })
      .expect(201);

    expect(secondExtract.body.cached).toBe(true);
    expect(secondExtract.body.tokensUsed).toBe(0);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('8. POST /points/:id/messages (ai_chat) -> apply -> resolve — memperbarui teks & kategori MoscowItem otomatis', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      replyText:
                        'Sepakat, keluhan biaya tersembunyi berdampak langsung ke konversi sehingga layak dinaikkan ke Must-Have.',
                      suggestedRevision: {
                        title: 'Transparansi Penuh Biaya Admin QRIS Sebelum PIN',
                        description:
                          'Wajib tampilkan breakdown biaya layanan secara real-time sebelum otorisasi PIN.',
                        suggestedMoscow: 'Must-Have',
                        decisionSummary: 'Dinaikkan ke Must-Have melalui diskusi Human Talk',
                      },
                    }),
                  },
                ],
              },
            },
          ],
          usageMetadata: { totalTokenCount: 190 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const msgRes = await request(app.getHttpServer())
      .post(`/api/v1/points/${extractedPointId}/messages`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({
        messageType: 'ai_chat',
        text: 'Tolong pertegas judul solusinya dan naikkan ke Must-Have.',
      })
      .expect(201);

    expect(msgRes.body.aiReply).toBeTruthy();
    aiReplyMessageId = msgRes.body.aiReply.id;

    // Terapkan revisi dari balasan AI
    const applyRes = await request(app.getHttpServer())
      .post(`/api/v1/points/${extractedPointId}/messages/${aiReplyMessageId}/apply`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .expect(201);

    expect(applyRes.body.editedTitle).toBe(
      'Transparansi Penuh Biaya Admin QRIS Sebelum PIN'
    );
    expect(applyRes.body.validationStatus).toBe('edited');

    // Resolve poin dengan catatan keputusan final
    const resolveRes = await request(app.getHttpServer())
      .post(`/api/v1/points/${extractedPointId}/resolve`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({
        decisionNote: 'Final disetujui PM & Lead UXR untuk Sprint 1',
        suggestedMoscow: 'Must-Have',
      })
      .expect(201);

    expect(resolveRes.body.decisionNote).toBe(
      'Final disetujui PM & Lead UXR untuk Sprint 1'
    );

    // Verifikasi MoscowItem otomatis terbarui pada teks, catatan keputusan, dan kategori Must-Have ('must')
    const syncedMoscow = db.moscowItems.find(
      (m) => m.versionId === activeVersionId && m.sourcePointId === extractedPointId
    );
    expect(syncedMoscow).toBeDefined();
    expect(syncedMoscow?.title).toBe(
      'Transparansi Penuh Biaya Admin QRIS Sebelum PIN'
    );
    expect(syncedMoscow?.category).toBe('must');
    expect(syncedMoscow?.decisionNote).toBe(
      'Final disetujui PM & Lead UXR untuk Sprint 1'
    );
  });
});
