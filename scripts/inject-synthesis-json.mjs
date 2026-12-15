import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const rawVal = trimmed.slice(eqIdx + 1).trim();
    const val = rawVal.replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(ROOT_DIR, '.env'));

const requireFromApi = createRequire(path.join(ROOT_DIR, 'apps/api/package.json'));
const { PrismaClient } = requireFromApi('@prisma/client');
const { parseSynthesisImportPayload } = requireFromApi(
  path.join(ROOT_DIR, 'packages/shared/dist/index.js')
);

function slugify(input) {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toStatusEnum(status) {
  switch (status) {
    case 'pain':
      return 'pain';
    case 'workaround':
      return 'workaround';
    case 'positive':
      return 'positive';
    case 'noise':
      return 'noise';
    default:
      return 'raw';
  }
}

function toMoscowEnum(category) {
  switch (category) {
    case 'Must-Have':
      return 'must';
    case 'Should-Have':
      return 'should';
    case 'Could-Have':
      return 'could';
    case "Won't-Have":
      return 'wont';
    default:
      return 'should';
  }
}

function parseCliArgs(argv) {
  const args = {
    jsonPath: path.join(ROOT_DIR, 'scripts/data/signal-synthesis-inject-2026-12-15.json'),
    projectSlug: '',
    version: '',
    versionId: '',
    createIfMissing: false,
    ownerEmail: '',
  };

  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--project-slug' && argv[i + 1]) {
      args.projectSlug = argv[++i];
    } else if (tok === '--version' && argv[i + 1]) {
      args.version = argv[++i];
    } else if (tok === '--version-id' && argv[i + 1]) {
      args.versionId = argv[++i];
    } else if (tok === '--owner-email' && argv[i + 1]) {
      args.ownerEmail = argv[++i];
    } else if (tok === '--create-if-missing') {
      args.createIfMissing = true;
    } else if (!tok.startsWith('-')) {
      args.jsonPath = path.isAbsolute(tok) ? tok : path.resolve(process.cwd(), tok);
    }
  }
  return args;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!fs.existsSync(opts.jsonPath)) {
    throw new Error(`File JSON tidak ditemukan: ${opts.jsonPath}`);
  }

  const rawJson = JSON.parse(fs.readFileSync(opts.jsonPath, 'utf8'));
  const parsed = parseSynthesisImportPayload(rawJson);

  const targetSlug = (opts.projectSlug || parsed.meta.projectSlug || '').trim();
  const targetVersionLabel = (opts.version || parsed.meta.version || 'v1').trim();
  const projectTitleFromJson =
    (rawJson?.resume?.judul_project && String(rawJson.resume.judul_project).trim()) ||
    'Mini Web App Gamifikasi Belajar untuk Pelajar';

  const prisma = new PrismaClient();
  try {
    let targetVersion = null;
    let targetProject = null;

    if (opts.versionId) {
      targetVersion = await prisma.researchVersion.findUnique({
        where: { id: opts.versionId },
        include: { project: true },
      });
      if (!targetVersion) {
        throw new Error(`Version ID "${opts.versionId}" tidak ditemukan di database.`);
      }
      targetProject = targetVersion.project;
    } else {
      const projects = await prisma.project.findMany({
        include: { versions: true, owner: { select: { id: true, email: true } } },
        orderBy: { createdAt: 'desc' },
      });

      const normalizedTargetSlug = slugify(targetSlug);
      const matchedProject = projects.find((p) => {
        const pSlug = slugify(p.name);
        return (
          pSlug === normalizedTargetSlug ||
          p.name.trim().toLowerCase() === projectTitleFromJson.toLowerCase() ||
          (normalizedTargetSlug && pSlug.includes(normalizedTargetSlug))
        );
      });

      if (matchedProject) {
        targetProject = matchedProject;
        targetVersion =
          matchedProject.versions.find(
            (v) => v.label.trim().toLowerCase() === targetVersionLabel.toLowerCase()
          ) || matchedProject.versions[0];
      } else if (opts.createIfMissing) {
        const owner = opts.ownerEmail
          ? await prisma.user.findUnique({ where: { email: opts.ownerEmail } })
          : await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
        if (!owner) {
          throw new Error('Tidak ada akun user di database untuk membuat project baru.');
        }

        const createdProj = await prisma.project.create({
          data: {
            ownerId: owner.id,
            name: projectTitleFromJson,
            description: parsed.brief?.problemStatement || '',
            versions: {
              create: {
                label: targetVersionLabel,
                keywordQuery: Array.from(
                  new Set(parsed.findings.map((f) => f.keywordLabel).filter(Boolean))
                ).join(', '),
              },
            },
          },
          include: { versions: true },
        });
        await prisma.project.update({
          where: { id: createdProj.id },
          data: { activeVersionId: createdProj.versions[0].id },
        });
        targetProject = createdProj;
        targetVersion = createdProj.versions[0];
        console.log(
          `[inject] Membuat project baru "${targetProject.name}" (${targetProject.id}) versi "${targetVersion.label}".`
        );
      } else {
        console.error(
          `[inject] Project dengan slug "${targetSlug}" (atau judul "${projectTitleFromJson}") tidak ditemukan.`
        );
        console.error('[inject] Daftar project yang tersedia di database:');
        for (const p of projects) {
          const verList = p.versions.map((v) => `${v.label} (${v.id})`).join(', ');
          console.error(`  - "${p.name}" (slug: ${slugify(p.name)}) | owner: ${p.owner.email} | versions: [${verList}]`);
        }
        console.error(
          '\n[inject] Jalankan ulang dengan --version-id <id> atau --create-if-missing bila ingin membuat project baru.'
        );
        process.exitCode = 1;
        return;
      }
    }

    if (!targetVersion || !targetProject) {
      throw new Error('Versi target tidak tersedia.');
    }

    const versionId = targetVersion.id;
    const summary = await prisma.$transaction(
      async (tx) => {
        const [existingFindings, existingKeywords] = await Promise.all([
          tx.finding.findMany({
            where: { versionId },
            select: { id: true, code: true },
          }),
          tx.keyword.findMany({
            where: { versionId },
            select: { id: true, query: true },
          }),
        ]);

        const findingIdByCode = new Map(
          existingFindings.map((f) => [f.code.trim().toUpperCase(), f.id])
        );
        const keywordIdByQuery = new Map(
          existingKeywords.map((k) => [k.query.trim().toLowerCase(), k.id])
        );

        let updatedFindings = 0;
        let createdFindings = 0;

        for (const item of parsed.findings) {
          const statusEnum = toStatusEnum(item.status);
          const existingId = findingIdByCode.get(item.code);

          if (existingId) {
            await tx.finding.update({
              where: { id: existingId },
              data: {
                status: statusEnum,
                sentimentLabel: item.sentimentLabel,
                isIncludedInAnalysis: item.isIncludedInAnalysis,
                labels: item.labels,
                empathyQuadrant: item.empathyQuadrant,
                empathySource: item.empathySource,
                empathyInsight: item.empathyInsight,
                suggestedStatus: item.status === 'raw' ? null : statusEnum,
                suggestionConfidence: item.status === 'raw' ? null : 0.95,
                suggestionReason: item.suggestionReason,
              },
            });
            updatedFindings += 1;
          } else {
            const matchedKeywordId = item.keywordLabel
              ? keywordIdByQuery.get(item.keywordLabel.toLowerCase()) || null
              : null;
            const createdRow = await tx.finding.create({
              data: {
                code: item.code,
                versionId,
                keywordId: matchedKeywordId,
                keywordLabel: item.keywordLabel,
                quote: item.quote || item.suggestionReason || item.code,
                author: item.author || 'Responden',
                source: item.source || 'CSV / Manual',
                referenceUrl: item.referenceUrl,
                score: item.score,
                interactions: item.interactions,
                status: statusEnum,
                sentimentLabel: item.sentimentLabel,
                isIncludedInAnalysis: item.isIncludedInAnalysis,
                labels: item.labels,
                empathyQuadrant: item.empathyQuadrant,
                empathySource: item.empathySource,
                empathyInsight: item.empathyInsight,
                suggestedStatus: item.status === 'raw' ? null : statusEnum,
                suggestionConfidence: item.status === 'raw' ? null : 0.95,
                suggestionReason: item.suggestionReason,
                ...(item.createdAt ? { createdAt: new Date(item.createdAt) } : {}),
              },
              select: { id: true },
            });
            findingIdByCode.set(item.code, createdRow.id);
            createdFindings += 1;
          }
        }

        if (parsed.clusters.length > 0) {
          await tx.cluster.deleteMany({ where: { versionId } });
          for (const cluster of parsed.clusters) {
            await tx.cluster.create({
              data: {
                versionId,
                theme: cluster.theme,
                description: cluster.description,
                findingIds: cluster.findingIds,
                frequency: cluster.frequency,
                selected: true,
                isManual: false,
              },
            });
          }
        }

        let humanTalkNotesCount = 0;
        let moscowItemsCount = 0;

        if (parsed.moscowPoints.length > 0) {
          await tx.moscowItem.deleteMany({ where: { versionId } });
          await tx.extractedPoint.deleteMany({ where: { versionId } });

          for (const pt of parsed.moscowPoints) {
            const createdPoint = await tx.extractedPoint.create({
              data: {
                versionId,
                title: pt.title,
                description: pt.description,
                suggestedMoscow: pt.suggestedMoscow,
                evidenceIds: pt.evidenceIds,
                validationStatus: 'pending',
              },
            });

            for (const note of pt.notes) {
              await tx.discussionMessage.create({
                data: {
                  pointId: createdPoint.id,
                  sender: 'user',
                  messageType: 'note',
                  text: note.text,
                  resolved: false,
                  tokensUsed: 0,
                },
              });
              humanTalkNotesCount += 1;
            }

            await tx.moscowItem.create({
              data: {
                versionId,
                title: pt.title,
                category: toMoscowEnum(pt.suggestedMoscow),
                sourceType: 'Sintesis AI',
                sourcePointId: createdPoint.id,
                notes: pt.description,
                impactLevel: pt.impactLevel,
              },
            });
            moscowItemsCount += 1;
          }
        }

        await tx.researchVersion.update({
          where: { id: versionId },
          data: {
            isAiStale: false,
            ...(parsed.brief ? { brief: parsed.brief } : {}),
            ...(parsed.researchNotes ? { researchNotes: parsed.researchNotes } : {}),
          },
        });

        return {
          projectId: targetProject.id,
          projectName: targetProject.name,
          versionId,
          versionLabel: targetVersion.label,
          updatedFindings,
          createdFindings,
          totalProcessedFindings: updatedFindings + createdFindings,
          empathyMappedCount: parsed.empathyMappedCount,
          clustersCount: parsed.clusters.length,
          extractedPointsCount: parsed.moscowPoints.length,
          humanTalkNotesCount,
          moscowItemsCount,
          hasResumeBrief: Boolean(parsed.brief),
        };
      },
      { timeout: 30_000 }
    );

    console.log('[inject] Selesai mengisi hasil analisa JSON:');
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[inject] Error:', err?.message || err);
  process.exit(1);
});
