import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

for (const envPath of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
]) {
  if (!fs.existsSync(envPath)) continue;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

const prisma = new PrismaClient();

async function main() {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@signal.app')
    .trim()
    .toLowerCase();
  const adminName = (process.env.ADMIN_NAME || 'Super Admin').trim();
  const envPassword = process.env.ADMIN_PASSWORD?.trim();
  const generatedPassword =
    envPassword || `Sig-${crypto.randomBytes(6).toString('base64url')}!9`;
  const mustChangePassword = !envPassword;
  const adminPasswordHash = await bcrypt.hash(generatedPassword, 10);

  const existingAdmin = await prisma.user.findUnique({
    where: { email: adminEmail },
  });

  let adminId = existingAdmin?.id || '';
  if (!existingAdmin) {
    const createdAdmin = await prisma.user.create({
      data: {
        email: adminEmail,
        name: adminName,
        passwordHash: adminPasswordHash,
        role: 'super_admin',
        mustChangePassword,
      },
    });
    adminId = createdAdmin.id;
    if (!envPassword) {
      console.log(
        `[seed] Akun Super Admin dibuat (${adminEmail}). Password sementara sekali pakai: ${generatedPassword}`
      );
    } else {
      console.log(`[seed] Akun Super Admin dibuat (${adminEmail}).`);
    }
  } else if (envPassword) {
    await prisma.user.update({
      where: { email: adminEmail },
      data: {
        name: adminName,
        passwordHash: adminPasswordHash,
        role: 'super_admin',
      },
    });
    console.log(`[seed] Akun Super Admin diperbarui (${adminEmail}).`);
  }

  if (adminId) {
    await prisma.project.updateMany({
      where: { ownerId: null as unknown as string },
      data: { ownerId: adminId },
    });
  }

  await prisma.workspaceSetting.upsert({
    where: { userId: adminId },
    update: {},
    create: {
      userId: adminId,
      strictZeroAI: false,
      localClusteringModel: 'minilm-l12-v2',
      clusteringSimilarityThreshold: 0.52,
      clusteringConcurrency: 1,
      llmProvider: 'claude',
      apiKey: '',
      ollamaBaseUrl: 'http://localhost:11434',
      temperature: 0.2,
      synthesisLanguage: 'id',
      strictStructuredJson: true,
      monthlyTokenCap: 20000,
      quotaWarningPct: 80,
      blockOnQuotaFull: false,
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
    },
  });

  await prisma.thresholdConfig.upsert({
    where: { userId: adminId },
    update: {},
    create: {
      userId: adminId,
      scoreThreshold: 10,
      parameters: [
        {
          id: 'p-kw',
          type: 'keyword',
          title: 'Kata kunci masalah kritis',
          description:
            'Tambahkan poin jika teks memuat kata kunci masalah berisiko tinggi.',
          points: 5,
          active: true,
          keywords: [
            'error',
            'gagal',
            'otp',
            'lemot',
            'penipuan',
            'hilang',
            'mahal',
            'susah',
            'stuck',
            'kecewa',
          ],
        },
        {
          id: 'p-int',
          type: 'interactions',
          title: 'Interaksi & engagement tinggi',
          description:
            'Bobot tambahan jika total interaksi (likes, shares, komentar) melewati ambang batas.',
          points: 4,
          active: true,
          minInteractions: 500,
        },
        {
          id: 'p-ver',
          type: 'verified',
          title: 'Akun terverifikasi',
          description:
            'Poin ekstra jika penulis memiliki badge terverifikasi atau pengulas aktif.',
          points: 3,
          active: true,
        },
        {
          id: 'p-med',
          type: 'media',
          title: 'Lampiran bukti visual',
          description:
            'Poin tambahan jika kiriman menyertakan tangkapan layar, video, atau lampiran bukti.',
          points: 2,
          active: true,
        },
        {
          id: 'p-tag',
          type: 'direct_tag',
          title: 'Penyebutan Akun / Aplikasi Terdaftar',
          description:
            'Menyebut username atau aplikasi yang terdaftar pada menu Deteksi Mention.',
          points: 5,
          active: true,
        },
      ],
    },
  });

  console.log('[seed] Konfigurasi awal produksi selesai.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
