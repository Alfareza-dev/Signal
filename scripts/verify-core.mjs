import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  deduplicateFindings,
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

console.log('[verify-core] All core production assertions passed.');
