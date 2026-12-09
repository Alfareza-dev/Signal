import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  buildAuthorFrequencyMap,
  buildKeywordDisplayQuery,
  calculateFindingScore,
  deduplicateFindings,
  extractCoreQueryTerms,
  isWithinDateRange,
  matchesCoreQueryTerms,
  matchesExcludeKeywords,
  normalizeKeywordScopeConfig,
  parseOpenAlexSearchQueries,
  validateKeywordQuery,
} = require('../packages/shared/dist/index.js');
const { LlmClientService } = require('../apps/api/dist/ai/llm-client.service.js');

// 1. Scoring & mention radar check
const threshold = {
  scoreThreshold: 10,
  parameters: [
    { id: '1', type: 'keyword', title: 'kw', description: '', points: 5, active: true, keywords: ['otp', 'gagal'] },
    { id: '2', type: 'interactions', title: 'int', description: '', points: 4, active: true, minInteractions: 500 },
    { id: '3', type: 'direct_tag', title: 'tag', description: '', points: 5, active: true },
  ],
};
const freqMap = buildAuthorFrequencyMap([{ author: '@ani' }, { author: '@ani' }]);
assert.equal(freqMap['@ani'], 2);

const evalHigh = calculateFindingScore(
  { quote: 'Kode OTP gagal masuk @akun_resmi', author: '@ani', likes: 520 },
  threshold,
  ['@akun_resmi'],
  freqMap
);
assert.equal(evalHigh.totalScore, 14);
assert.equal(evalHigh.passedThreshold, true);
assert.equal(evalHigh.isMentionCollection, true);

const evalDisabled = calculateFindingScore(
  { quote: 'Kode OTP gagal masuk @akun_resmi', author: '@ani', likes: 520 },
  { ...threshold, enabled: false },
  ['@akun_resmi'],
  freqMap
);
assert.equal(evalDisabled.totalScore, 0);
assert.equal(evalDisabled.passedThreshold, false);
assert.equal(evalDisabled.isMentionCollection, true);

// 2. Deduplication & FND-xxx collision resolution check
const deduped = deduplicateFindings([
  { id: 'FND-101', keywordId: 'k1', keywordLabel: 'otp', quote: 'OTP lambat sekali', author: '@a', source: 'Play Store', referenceUrl: '', createdAt: '2026-12-07', status: 'Raw / Perlu Triage', labels: [] },
  { id: 'FND-102', keywordId: 'k1', keywordLabel: 'otp', quote: '  otp   lambat sekali ', author: '@b', source: 'Play Store', referenceUrl: '', createdAt: '2026-12-07', status: 'Raw / Perlu Triage', labels: [] },
  { id: 'FND-101', keywordId: 'k1', keywordLabel: 'otp', quote: 'Keluhan berbeda namun ID sama', author: '@c', source: 'Play Store', referenceUrl: '', createdAt: '2026-12-07', status: 'Raw / Perlu Triage', labels: [] },
]);
assert.equal(deduped.length, 2);
assert.equal(deduped[0].id, 'FND-101');
assert.equal(deduped[1].id, 'FND-103');

// 3. SSRF guard check on custom LLM endpoint
const llm = new LlmClientService();
const blockedRes = await llm.testConnection({
  llmProvider: 'custom-openai',
  apiKey: '',
  llmBaseUrl: 'http://169.254.169.254/latest/meta-data',
  ollamaBaseUrl: 'http://localhost:11434',
  temperature: 0.2,
  maxOutputTokens: 32,
  strictStructuredJson: true,
});
assert.equal(blockedRes.ok, false);
assert.match(blockedRes.message, /metadata internal/i);

const badProtoRes = await llm.testConnection({
  llmProvider: 'custom-openai',
  apiKey: '',
  llmBaseUrl: 'file:///etc/passwd',
  ollamaBaseUrl: 'http://localhost:11434',
  temperature: 0.2,
  maxOutputTokens: 32,
  strictStructuredJson: true,
});
assert.equal(badProtoRes.ok, false);
assert.match(badProtoRes.message, /protokol http atau https/i);

// 4. Keyword hygiene & OpenAlex exact-phrase / relevance gate checks
const invalidSingle = validateKeywordQuery('r');
assert.equal(invalidSingle.isValid, false);
assert.equal(
  invalidSingle.errorMessage,
  'Kata kunci minimal 3 karakter agar hasil riset tetap relevan.'
);

const invalidQuotedSingle = validateKeywordQuery('"r"');
assert.equal(invalidQuotedSingle.isValid, false);

const invalidDigits = validateKeywordQuery('12');
assert.equal(invalidDigits.isValid, false);

const invalidPunct = validateKeywordQuery('??? () OR AND');
assert.equal(invalidPunct.isValid, false);

const withStray = validateKeywordQuery('"biaya admin" r');
assert.equal(withStray.isValid, true);
assert.deepEqual(withStray.strayTokens, ['r']);
assert.equal(withStray.cleanedQuery, '"biaya admin"');

const orWithStray = validateKeywordQuery('("biaya admin" OR "r")');
assert.equal(orWithStray.isValid, true);
assert.deepEqual(orWithStray.strayTokens, ['r']);
assert.equal(orWithStray.cleanedQuery, '"biaya admin"');

const openAlexTerms = parseOpenAlexSearchQueries('("biaya admin" OR "potongan saldo") r');
assert.deepEqual(openAlexTerms, ['"biaya admin"', '"potongan saldo"']);

const coreTerms = extractCoreQueryTerms('"biaya admin" r');
assert.deepEqual(coreTerms, ['biaya', 'admin']);
assert.equal(matchesCoreQueryTerms('Keluhan biaya layanan tinggi', coreTerms), true);
assert.equal(matchesCoreQueryTerms('Aplikasi sangat cepat sekali', coreTerms), false);

// 5. Scoped keyword config, exclude filter & date range checks
const defaultScope = normalizeKeywordScopeConfig(null);
assert.equal(defaultScope.scopeType, 'global');
assert.equal(defaultScope.targetAccounts, undefined);

const acctScope = normalizeKeywordScopeConfig({
  scopeType: 'account_content',
  targetAccounts: [
    { platform: 'TikTok', identifier: '@dana.id', displayName: 'DANA Indonesia' },
  ],
  maxRating: 3,
  dateRangeDays: 30,
  excludeKeywords: ['promo', 'giveaway'],
});
assert.equal(acctScope.scopeType, 'account_content');
assert.equal(acctScope.maxRating, 3);
assert.equal(acctScope.dateRangeDays, 30);

const dispNoKw = buildKeywordDisplayQuery('', acctScope);
assert.equal(dispNoKw.keywordFilter, '');
assert.match(dispNoKw.displayQuery, /@dana\.id/);

const dispWithKw = buildKeywordDisplayQuery('gagal qris', acctScope);
assert.equal(dispWithKw.keywordFilter, 'gagal qris');
assert.match(dispWithKw.displayQuery, /gagal qris/);

assert.equal(
  matchesExcludeKeywords('Ikuti PROMO cashback besar sekarang!', ['promo', 'giveaway']),
  true
);
assert.equal(
  matchesExcludeKeywords('Pembayaran QRIS gagal terus', ['promo', 'giveaway']),
  false
);

const nowIso = new Date().toISOString();
const sixtyDaysAgoIso = new Date(Date.now() - 60 * 86_400_000).toISOString();
assert.equal(isWithinDateRange(nowIso, 30), true);
assert.equal(isWithinDateRange(sixtyDaysAgoIso, 30), false);
assert.equal(isWithinDateRange(undefined, 30), true);

console.log('[verify-core] All core production assertions passed.');
