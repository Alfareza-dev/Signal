import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  buildAuthorFrequencyMap,
  buildKeywordDisplayQuery,
  calculateFindingScore,
  classifyFindingHeuristic,
  deduplicateFindings,
  detectCrossDomainNoise,
  detectStructuralSpam,
  extractContentMentions,
  extractCoreQueryTerms,
  extractProjectDomainAnchors,
  findVerifiedMentionHandle,
  getAllowedSourcesForScope,
  getChannelReadiness,
  getDefaultSelectedSources,
  hasContentMention,
  deriveBrandTermsFromHandles,
  isBrandOwnedAuthor,
  isFindingMappedToEmpathy,
  isWithinDateRange,
  mentionsBrandTerm,
  parseBrandKeywords,
  resolveRequiredBrandTerms,
  matchesCoreQueryTerms,
  matchesExcludeKeywords,
  normalizeKeywordScopeConfig,
  parseOpenAlexSearchQueries,
  parseSearchSubQueries,
  parseSynthesisImportPayload,
  passesDomainAnchorGate,
  stripCsvEscape,
  validateKeywordQuery,
} = require('../packages/shared/dist/index.js');
const {
  LlmCancelledError,
  LlmClientService,
  DEFAULT_LLM_TIMEOUT_MS,
  DEFAULT_LLM_RETRY_DELAYS_MS,
  parseRetryAfterMs,
} = require('../apps/api/dist/ai/llm-client.service.js');
const {
  AiOrchestratorService,
  AI_BATCH_SIZE,
  AI_INTER_BATCH_DELAY_MS,
  AI_TRIAGE_BATCH_SIZE,
  AI_TRIAGE_INTER_BATCH_DELAY_MS,
  AI_TRIAGE_TIMEOUT_MS,
  AI_TRIAGE_RETRY_DELAYS_MS,
  AI_TRIAGE_MAX_OUTPUT_TOKENS,
} = require('../apps/api/dist/ai/ai-orchestrator.service.js');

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

// Kata kunci kosong/spasi tidak boleh memberi poin ke semua temuan
const evalBlankKeyword = calculateFindingScore(
  { quote: 'Aplikasinya bagus sekali', author: '@budi' },
  {
    scoreThreshold: 10,
    parameters: [
      { id: 'k', type: 'keyword', title: 'kw', description: '', points: 5, active: true, keywords: ['', '  ', 'OTP'] },
    ],
  },
  []
);
assert.equal(evalBlankKeyword.totalScore, 0);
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

assert.deepEqual(parseSearchSubQueries('gagal login, otp lama', 'OR'), [
  'gagal login',
  'otp lama',
]);
assert.deepEqual(parseSearchSubQueries('gagal login, otp lama', 'AND'), [
  'gagal login otp lama',
]);
assert.equal(getAllowedSourcesForScope('global').includes('Jurnal (OpenAlex)'), true);
assert.equal(
  getAllowedSourcesForScope('account_content').includes('Jurnal (OpenAlex)'),
  false
);
assert.equal(
  getAllowedSourcesForScope('account_mentions').includes('Play Store'),
  false
);
assert.deepEqual(getDefaultSelectedSources(null, 'global'), ['Play Store']);
assert.deepEqual(
  getDefaultSelectedSources(
    {
      enabledSources: { playStore: true, openAlex: false, tiktok: true },
      sessionCookies: { tiktok: 'cookie-present' },
    },
    'global'
  ),
  ['Play Store', 'TikTok']
);

const tiktokRateLimited = getChannelReadiness('TikTok', {
  enabledSources: { tiktok: true, playStore: true, openAlex: true, twitter: true, instagram: true, threads: true },
  sessionCookies: { tiktok: '' },
  socialAccountStates: {
    tiktok: {
      status: 'rate_limited',
      cooldownUntil: new Date(Date.now() + 15 * 60_000).toISOString(),
    },
  },
});
assert.equal(tiktokRateLimited.ready, false);
assert.equal(tiktokRateLimited.reason, 'rate_limited');
assert.equal(tiktokRateLimited.badgeLabel, 'Jeda Rate-Limit');

const tiktokRecovered = getChannelReadiness('TikTok', {
  enabledSources: { tiktok: true, playStore: true, openAlex: true, twitter: true, instagram: true, threads: true },
  sessionCookies: { tiktok: '' },
  socialAccountStates: {
    tiktok: {
      status: 'rate_limited',
      cooldownUntil: new Date(Date.now() - 60_000).toISOString(),
    },
  },
});
assert.equal(tiktokRecovered.ready, true);
assert.equal(tiktokRecovered.reason, 'session_active');

assert.equal(
  isFindingMappedToEmpathy({
    quadrant: 'Says',
    status: 'Pain Point',
    isIncludedInAnalysis: true,
  }),
  true
);
assert.equal(
  isFindingMappedToEmpathy({
    quadrant: undefined,
    status: 'Pain Point',
    isIncludedInAnalysis: true,
  }),
  false
);
assert.equal(
  isFindingMappedToEmpathy({
    quadrant: 'Feels',
    status: 'Noise / Archived',
    isIncludedInAnalysis: true,
  }),
  false
);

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

// 6. LLM 150s timeout, Retry-After / reset-after parser, 4x auto-retry, cancellation, & @8 batching
assert.equal(DEFAULT_LLM_TIMEOUT_MS, 150_000);
assert.deepEqual([...DEFAULT_LLM_RETRY_DELAYS_MS], [4000, 8000, 14000, 20000]);
assert.equal(AI_BATCH_SIZE, 8);
assert.equal(AI_INTER_BATCH_DELAY_MS, 2000);
assert.equal(AI_TRIAGE_BATCH_SIZE, 4);
assert.equal(AI_TRIAGE_INTER_BATCH_DELAY_MS, 1000);
assert.equal(AI_TRIAGE_TIMEOUT_MS, 45_000);
assert.deepEqual([...AI_TRIAGE_RETRY_DELAYS_MS], [2000, 4000, 8000]);
assert.equal(AI_TRIAGE_MAX_OUTPUT_TOKENS, 600);

// 6b. Context-aware local triage & "Tidak Relevan" check using project title/description
const gojekCtx = {
  name: 'Riset Gojek GoPay',
  description: 'Keluhan gagal transfer, OTP lambat, dan topup saldo GoPay.',
};
const offTopicSocialTriage = classifyFindingHeuristic({
  quote: 'Mabar free fire rank push malam ini gasss terus!',
  author: '@gamer99',
  source: 'TikTok',
  projectContext: gojekCtx,
});
assert.equal(offTopicSocialTriage.suggestedStatus, 'Noise / Archived');
assert.ok(offTopicSocialTriage.reason.startsWith('Tidak Relevan:'));

const onTopicSocialTriage = classifyFindingHeuristic({
  quote: 'Saldo GoPay gue kepotong dua kali pas topup gagal error terus',
  author: '@user_id',
  source: 'X / Twitter',
  projectContext: gojekCtx,
});
assert.equal(onTopicSocialTriage.suggestedStatus, 'Pain Point');

const playStoreWithoutBrand = classifyFindingHeuristic({
  quote: 'Gagal login terus tiap mau buka aplikasinya parah banget',
  author: 'Budi (Rating 1/5)',
  source: 'Play Store',
  projectContext: gojekCtx,
});
assert.equal(playStoreWithoutBrand.suggestedStatus, 'Pain Point');

assert.equal(parseRetryAfterMs(new Headers({ 'retry-after': '8' }), ''), 9500);
assert.equal(
  parseRetryAfterMs(
    new Headers(),
    '[dahl/zai-org/GLM-5.3-Flash] [429]: This model is at concurrency capacity (reset after 8s)'
  ),
  9500
);
assert.equal(
  parseRetryAfterMs(new Headers(), 'Please try again in 90s'),
  60_000
);

const originalFetch = globalThis.fetch;
try {
  // 6a. Retry on 429 model_concurrency -> AbortError -> 200 OK with onRetry callbacks
  let attempts = 0;
  const retryEvents = [];
  globalThis.fetch = async () => {
    attempts += 1;
    if (attempts === 1) {
      return new Response(
        JSON.stringify({ error: { message: 'model_concurrency limit reached (429)' } }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      );
    }
    if (attempts === 2) {
      const abortErr = new Error('The operation was aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"ok":true}' } }],
        usage: { total_tokens: 42 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };

  const retryRes = await llm.complete(
    'sys',
    'usr',
    {
      llmProvider: 'openai',
      apiKey: 'sk-test-1234',
      ollamaBaseUrl: 'http://localhost:11434',
      temperature: 0.2,
      maxOutputTokens: 128,
      strictStructuredJson: true,
    },
    150_000,
    [10, 20],
    {
      onRetry: (evt) => {
        retryEvents.push(evt);
      },
    }
  );
  assert.equal(attempts, 3);
  assert.equal(retryRes.text, '{"ok":true}');
  assert.equal(retryEvents.length, 2);
  assert.deepEqual(
    retryEvents.map((e) => e.attempt),
    [1, 2]
  );

  // 6a-4x. Up to 4 retries (5 attempts total) parsing body "reset after Xs"
  let fourRetryAttempts = 0;
  const fourRetryDelays = [];
  globalThis.fetch = async () => {
    fourRetryAttempts += 1;
    if (fourRetryAttempts <= 4) {
      return new Response(
        JSON.stringify({
          error: {
            message: `[503] model_concurrency (reset after 0.01s)`,
          },
        }),
        { status: 503, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"recovered":true}' } }],
        usage: { total_tokens: 33 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };
  const fourRetryRes = await llm.complete(
    'sys',
    'usr',
    {
      llmProvider: 'custom-openai',
      apiKey: 'sk-test-1234',
      llmBaseUrl: 'http://localhost:20128/v1',
      llmModelName: 'Inference',
      ollamaBaseUrl: 'http://localhost:11434',
      temperature: 0.2,
      maxOutputTokens: 128,
      strictStructuredJson: true,
    },
    150_000,
    [10, 10, 10, 10],
    {
      onRetry: (evt) => {
        fourRetryDelays.push(evt.delayMs);
      },
    }
  );
  assert.equal(fourRetryAttempts, 5);
  assert.equal(fourRetryRes.text, '{"recovered":true}');
  assert.equal(fourRetryDelays.length, 4);
  assert.ok(fourRetryDelays.every((ms) => ms >= 1500));

  // 6b. Timeout exhaustion produces distinct timeout error
  let timeoutAttempts = 0;
  globalThis.fetch = async () => {
    timeoutAttempts += 1;
    const abortErr = new Error('Timeout');
    abortErr.name = 'AbortError';
    throw abortErr;
  };
  await assert.rejects(
    () =>
      llm.complete(
        'sys',
        'usr',
        {
          llmProvider: 'openai',
          apiKey: 'sk-test-1234',
          ollamaBaseUrl: 'http://localhost:11434',
          temperature: 0.2,
          maxOutputTokens: 128,
          strictStructuredJson: true,
        },
        150_000,
        [5, 5]
      ),
    /Timeout AI \(150 detik\)/
  );
  assert.equal(timeoutAttempts, 3);

  // 6c. Auth HTTP 401 fails fast without retrying
  let authAttempts = 0;
  globalThis.fetch = async () => {
    authAttempts += 1;
    return new Response(
      JSON.stringify({ error: { message: 'Invalid API key' } }),
      { status: 401, headers: { 'content-type': 'application/json' } }
    );
  };
  await assert.rejects(
    () =>
      llm.complete(
        'sys',
        'usr',
        {
          llmProvider: 'openai',
          apiKey: 'sk-bad',
          ollamaBaseUrl: 'http://localhost:11434',
          temperature: 0.2,
          maxOutputTokens: 128,
          strictStructuredJson: true,
        },
        150_000,
        [5, 5]
      ),
    /Invalid API key/
  );
  assert.equal(authAttempts, 1);

  // 6d-gateway. Retry on 503/502 and surface specific provider detail on final failure
  let gatewayAttempts = 0;
  globalThis.fetch = async () => {
    gatewayAttempts += 1;
    if (gatewayAttempts === 1) {
      return new Response(
        JSON.stringify({ error: { message: '9Router upstream overloaded' } }),
        { status: 503, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(
      '<html><head><title>502 Bad Gateway - 9Router</title></head><body>upstream dead</body></html>',
      { status: 502, headers: { 'content-type': 'text/html' } }
    );
  };
  await assert.rejects(
    () =>
      llm.complete(
        'sys',
        'usr',
        {
          llmProvider: 'custom-openai',
          apiKey: 'sk-test',
          llmBaseUrl: 'https://router.example.com/v1',
          llmModelName: 'GLM-5.3-Flash',
          ollamaBaseUrl: 'http://localhost:11434',
          temperature: 0.2,
          maxOutputTokens: 600,
          strictStructuredJson: true,
        },
        45_000,
        [5, 5]
      ),
    /\[custom-openai\/GLM-5\.3-Flash\] HTTP 502: 502 Bad Gateway - 9Router/
  );
  assert.equal(gatewayAttempts, 3);

  // 6d-cancel. AbortSignal immediately stops fetch and skips retries with LlmCancelledError
  let cancelAttempts = 0;
  const cancelController = new AbortController();
  globalThis.fetch = async (_url, init) => {
    cancelAttempts += 1;
    setTimeout(() => cancelController.abort(), 15);
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener(
        'abort',
        () => {
          const abortErr = new Error('Aborted by user');
          abortErr.name = 'AbortError';
          reject(abortErr);
        },
        { once: true }
      );
    });
  };
  await assert.rejects(
    () =>
      llm.complete(
        'sys',
        'usr',
        {
          llmProvider: 'openai',
          apiKey: 'sk-test-1234',
          ollamaBaseUrl: 'http://localhost:11434',
          temperature: 0.2,
          maxOutputTokens: 128,
          strictStructuredJson: true,
        },
        150_000,
        [20, 40],
        { signal: cancelController.signal }
      ),
    (err) => err instanceof LlmCancelledError
  );
  assert.equal(cancelAttempts, 1);
} finally {
  globalThis.fetch = originalFetch;
}

// 6d. Verify 71 findings batch in chunks of 8 (9 batches) with concise fields, stage events, & cancellation
const batchCalls = [];
const mockLlmClient = {
  canCallProvider: () => true,
  completeJson: async (_sys, userPrompt) => {
    const parsed = JSON.parse(userPrompt);
    const quotes = parsed.quotes || parsed.findings || [];
    batchCalls.push(quotes);
    return {
      data: {
        items: quotes.map((q) => ({
          code: q.code,
          quadrant: 'says',
          insightSummary: 'Keluhan singkat',
          cleanedQuote: q.text,
          status: 'Pain Point',
        })),
      },
      rawText: '{}',
      tokensUsed: 100,
      provider: 'openai',
      model: 'gpt-4o-mini',
    };
  },
};
const orchestrator = new AiOrchestratorService(mockLlmClient);
const sample71 = Array.from({ length: 71 }, (_, idx) => ({
  id: `id-${idx + 1}`,
  code: `FND-${101 + idx}`,
  quote: `Aplikasi error OTP pada percobaan ke-${idx + 1}`,
  author: `@user${idx}`,
  source: 'Play Store',
  status: 'raw',
  sentimentLabel: 'pain',
  score: 12,
}));
const batchEvents = [];
const stageEvents = [];
const empathyResult = await orchestrator.classifyEmpathyQuadrants(
  sample71,
  {
    mode: 'cloud_token',
    cloudVendor: 'openai',
    model: 'gpt-4o-mini',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-test',
    localApiKey: '',
    maxQuotesPerRun: 0,
    includeRawFindings: true,
    runtimeConfig: {
      llmProvider: 'openai',
      apiKey: 'sk-test',
      ollamaBaseUrl: 'http://localhost:11434',
      temperature: 0.2,
      maxOutputTokens: 1500,
      strictStructuredJson: true,
    },
  },
  'id',
  {
    interBatchDelayMs: 0,
    onStageChange: (evt) => {
      stageEvents.push(evt);
    },
    onBatchComplete: (info) => {
      batchEvents.push(info);
    },
  }
);
assert.equal(empathyResult.size, 71);
assert.equal(batchCalls.length, 9);
assert.deepEqual(
  batchCalls.map((b) => b.length),
  [8, 8, 8, 8, 8, 8, 8, 8, 7]
);
assert.deepEqual(Object.keys(batchCalls[0][0]).sort(), [
  'code',
  'score',
  'sentimentLabel',
  'text',
]);
assert.equal(batchEvents.length, 9);
assert.deepEqual(
  batchEvents.map((e) => e.processedItems),
  [8, 16, 24, 32, 40, 48, 56, 64, 71]
);
assert.equal(
  stageEvents.some((e) => e.stage === 'waiting_llm' && e.modelName === 'gpt-4o-mini'),
  true
);
assert.equal(
  stageEvents.some((e) => e.stage === 'saving' && e.currentBatch === 9),
  true
);

// Verify AbortSignal cancels between batches cleanly
const partialCancelCalls = [];
const midCancelController = new AbortController();
const midCancelOrchestrator = new AiOrchestratorService({
  ...mockLlmClient,
  completeJson: async (sys, userPrompt) => {
    const out = await mockLlmClient.completeJson(sys, userPrompt);
    partialCancelCalls.push(1);
    midCancelController.abort();
    return out;
  },
});
await assert.rejects(
  () =>
    midCancelOrchestrator.classifyEmpathyQuadrants(
      sample71.slice(0, 18),
      {
        mode: 'cloud_token',
        cloudVendor: 'openai',
        model: 'gpt-4o-mini',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-test',
        localApiKey: '',
        maxQuotesPerRun: 0,
        includeRawFindings: true,
        runtimeConfig: {
          llmProvider: 'openai',
          apiKey: 'sk-test',
          ollamaBaseUrl: 'http://localhost:11434',
          temperature: 0.2,
          maxOutputTokens: 1500,
          strictStructuredJson: true,
        },
      },
      'id',
      { signal: midCancelController.signal, interBatchDelayMs: 0 }
    ),
  (err) => err instanceof LlmCancelledError
);
assert.equal(partialCancelCalls.length, 1);

// 7. Smart Pre-Filter: Official CS, Fake WA Scam, Creator Template, Neutral Fallback & Slang Complaint
const officialCsSpam = detectStructuralSpam(
  '@rwdo_ Kami turut prihatin atas kendala yang Bapak/Ibu Pelanggan alami. Saat ini tidak ada kendala pada sistem.',
  [],
  '@HaloBCA'
);
assert.equal(officialCsSpam?.kind, 'official_cs');
const officialCsTriage = classifyFindingHeuristic({
  quote: 'Kami turut prihatin atas kendala yang Bapak/Ibu Pelanggan alami.',
  author: '@HaloBCA',
  source: 'X / Twitter',
});
assert.equal(officialCsTriage.suggestedStatus, 'Noise / Archived');
assert.ok(officialCsTriage.confidence >= 0.9);

const csScamSpam = detectStructuralSpam(
  'Layanan Customer Service BCA untuk Kendala myBCA dapat dihubungi melalui WhatsApp 085770000217 atau Halo BCA 1500888.',
  [],
  '@Badrul Jamal'
);
assert.equal(csScamSpam?.kind, 'cs_scam');
const csScamTriage = classifyFindingHeuristic({
  quote:
    'Layanan Customer Service BCA untuk Kendala myBCA dapat dihubungi melalui WhatsApp 085770000217 atau Halo BCA 1500888.',
  author: '@Badrul Jamal',
  source: 'Facebook',
});
assert.equal(csScamTriage.suggestedStatus, 'Noise / Archived');
assert.ok(csScamTriage.confidence >= 0.94);

const officialEduTriage = classifyFindingHeuristic({
  quote:
    'Mau akses myBCA atau haloBCA tapi bingung karena lupa BCA ID? Kalem, simak cara atasinya di video ini! Selengkapnya cek bca.id/lupabcaid #Edukatips',
  author: '@bankbca',
  source: 'TikTok',
});
assert.equal(officialEduTriage.suggestedStatus, 'Noise / Archived');
assert.ok(officialEduTriage.confidence >= 0.89);

const neutralQuestionTriage = classifyFindingHeuristic({
  quote: 'bedanya myBCA sama haloBCA apa sih gais, selain dr segi tampilan yaaa',
  author: '@greatfina',
  source: 'Threads',
});
assert.equal(neutralQuestionTriage.suggestedStatus, 'Raw / Perlu Triage');

const slangComplaintTriage = classifyFindingHeuristic({
  quote: 'woi my bca error kah gue login error mulu jir @HaloBCA',
  author: '@rwdo_',
  source: 'X / Twitter',
});
assert.equal(slangComplaintTriage.suggestedStatus, 'Pain Point');
assert.ok(slangComplaintTriage.confidence >= 0.8);

// 8. Backend Local-Mode Guards for Reasoning & Generative AI (while keeping Cek Bukti working)
const localOnlyConfig = orchestrator.resolveConfig(null, {
  providerMode: 'local',
});
await assert.rejects(
  () =>
    orchestrator.classifyEmpathyQuadrants(
      sample71.slice(0, 2),
      localOnlyConfig,
      'id'
    ),
  /LLM Eksternal/
);
await assert.rejects(
  () =>
    orchestrator.generateSynthesis({
      config: localOnlyConfig,
      lang: 'id',
      clustersContext: [
        {
          id: 'c1',
          theme: 'Kendala Login',
          description: 'Gagal login',
          findingIds: ['FND-101'],
          frequency: 1,
          evidenceQuotes: [
            {
              id: 'FND-101',
              quote: 'Aplikasi gagal login terus',
              source: 'Play Store',
              author: '@u1',
              status: 'pain',
            },
          ],
        },
      ],
      allValidCodes: ['FND-101'],
    }),
  /LLM Eksternal/
);
await assert.rejects(
  () =>
    orchestrator.generateHumanTalkReply({
      config: localOnlyConfig,
      lang: 'id',
      point: {
        title: 'Kendala Login',
        description: 'Gagal login',
        currentMoscow: 'Must-Have',
        validationStatus: 'pending',
      },
      evidenceFindings: [],
      candidateVersionFindings: [],
      chatHistory: [],
      researcherMessage: 'Pertajam solusi untuk masalah ini',
    }),
  /LLM Eksternal/
);
const evidenceLookupReply = await orchestrator.generateHumanTalkReply({
  config: localOnlyConfig,
  lang: 'id',
  point: {
    title: 'Kendala Login',
    description: 'Gagal login',
    currentMoscow: 'Must-Have',
    validationStatus: 'pending',
  },
  evidenceFindings: [
    {
      code: 'FND-101',
      quote: 'Aplikasi gagal login terus',
      source: 'Play Store',
      author: '@u1',
      score: 12,
      status: 'pain',
    },
  ],
  candidateVersionFindings: [],
  chatHistory: [],
  researcherMessage: 'Cek bukti terkait',
});
assert.match(evidenceLookupReply.replyText, /FND-101/);

// Content-only @mention extraction & author/email/URL exclusion checks
assert.deepEqual(extractContentMentions('Halo @halobca tolong cek transaksi @budi_01.'), [
  '@halobca',
  '@budi_01',
]);
assert.equal(hasContentMention('Halo @halobca tolong cek'), true);
assert.equal(hasContentMention('Hubungi cs@bca.co.id atau admin@halobca.com'), false);
assert.equal(hasContentMention('Lihat https://www.tiktok.com/@akun_resmi/video/123'), false);
assert.equal(hasContentMention('Cek www.threads.net/@halobca sekarang'), false);
assert.equal(
  findVerifiedMentionHandle(
    { quote: 'Aplikasi tidak bisa buka menu transfer', author: '@halobca', mentionedAccount: '@halobca' },
    ['@halobca']
  ),
  null
);
assert.equal(
  findVerifiedMentionHandle(
    { quote: 'Email cs@bca.co.id atau buka https://threads.net/@bca', author: '@user1' },
    ['@bca', 'bca']
  ),
  null
);
assert.equal(
  findVerifiedMentionHandle(
    { quote: 'Min @halobca kok OTP tidak masuk', author: '@user1' },
    ['@halobca']
  ),
  '@halobca'
);

// Synthesis JSON import parser & normalizer verification (inline fixture)
const injectPayload = {
  meta: {
    projectSlug: 'mini-web-app-gamifikasi-belajar-untuk-pelajar',
    version: 'v1',
    generatedAt: '2026-12-15T11:26:00+07:00',
    sourceCsv: 'signal-temuan-v1-2026-12-15.csv',
  },
  resume: {
    judul_project: 'Mini Web App Gamifikasi Belajar untuk Pelajar',
    versi: 'v1',
    ringkasan_data: {
      total_data_mentah: 4,
      total_noise_diarsipkan: 1,
      total_bahan_analisa_valid: 3,
      pain_point: 1,
      workaround: 1,
      positif: 1,
    },
    pernyataan_masalah: 'Pelajar mandiri sering gagal konsisten karena distraksi.',
    arah_solusi_mvp: 'Micro-Quest 15-25 menit dengan progres XP tanpa reset streak.',
  },
  clusters: [
    {
      id: 'CL-01',
      nama: 'Paradoks Gamifikasi & Kerapuhan Streak',
      kategori_dominan: 'Pain Point & Positif',
      jumlah_temuan: 2,
      skor_dampak: 9.2,
      akar_masalah: 'Streak reset memicu rasa bersalah.',
      solusi_produk: 'Gunakan XP kumulatif dan Streak Freeze.',
      kode_terkait: ['FND-199', 'FND-323'],
    },
  ],
  empathyMap: {
    Feels: [
      {
        kode: 'FND-199',
        penulis: '@tulisananala',
        sumber: 'Threads',
        status: 'Pain Point',
        kutipan: 'Hilang fokus jadinya malas belajar.',
        ringkasan: 'Kehilangan semangat setelah distraksi.',
      },
    ],
    Says: [
      {
        kode: 'FND-323',
        penulis: '@gigizigma',
        sumber: 'X / Twitter',
        status: 'Positif',
        kutipan: "'@bangsoalcoid ada mini games biar ga boring.",
        ringkasan: 'Mini games membantu belajar tidak membosankan.',
      },
    ],
    Does: [
      {
        kode: 'FND-196',
        penulis: '@zenkoedu',
        sumber: 'Threads',
        status: 'Workaround',
        kutipan: 'Tulis satu target kecil sebelum buka HP.',
        ringkasan: 'Target kecil mengatasi scroll tanpa arah.',
      },
    ],
  },
  humanTalk: [
    {
      kode: 'FND-196',
      sumber: 'Threads',
      penulis: '@zenkoedu',
      status: 'Workaround',
      kuadran: 'Does',
      kutipan: 'Tulis satu target kecil sebelum buka HP.',
      insight: 'Target kecil mengatasi scroll tanpa arah.',
    },
    {
      kode: 'FND-323',
      sumber: 'X / Twitter',
      penulis: '@gigizigma',
      status: 'Positif',
      kuadran: 'Says',
      kutipan: "'@bangsoalcoid ada mini games biar ga boring.",
      insight: 'Mini games membantu belajar tidak membosankan.',
    },
  ],
  moscow: {
    'Must Have': [
      {
        fitur: 'Micro-Quest & Focus Sprint Timer',
        alasan: 'Mengatasi kelumpuhan memulai.',
        bukti_kode: ['FND-196'],
      },
    ],
    'Should Have': [
      {
        fitur: 'Streak Freeze Otomatis',
        alasan: 'Mencegah demotivasi saat absen 1 hari.',
        bukti_kode: ['FND-199'],
      },
    ],
  },
  findings: [
    {
      Kode: 'FND-316',
      Status: 'Diarsipkan',
      Kuadran: "'-",
      'Sumber Data': 'X / Twitter',
      Penulis: "'@lovestudyforptn",
      Skor: 0,
      Interaksi: 1,
      Tag: 'Noise / Tidak Relevan',
      'Kata Kunci': 'aplikasi belajar bosan',
      Kutipan: 'Coba cek promo bimbel umum.',
      Tautan: 'https://x.com/lovestudyforptn/status/1',
      Tanggal: '2026-12-15',
      Bahan_Analisa: false,
      Alasan_Analisa: 'Di luar konteks riset pelajar.',
    },
    {
      Kode: 'FND-199',
      Status: 'Pain Point',
      Kuadran: 'Feels',
      'Sumber Data': 'Threads',
      Penulis: "'@tulisananala",
      Skor: 7,
      Interaksi: 1,
      Tag: 'Bahan Analisa | Paradoks Gamifikasi & Kerapuhan Streak',
      'Kata Kunci': 'malas belajar',
      Kutipan: 'Hilang fokus jadinya malas belajar.',
      Tautan: 'https://www.threads.com/@tulisananala/post/1',
      Tanggal: '2026-12-14',
      Bahan_Analisa: true,
      Alasan_Analisa: 'Kehilangan semangat setelah distraksi.',
    },
    {
      Kode: 'FND-323',
      Status: 'Positif',
      Kuadran: 'Says',
      'Sumber Data': 'X / Twitter',
      Penulis: "'@gigizigma",
      Skor: 2,
      Interaksi: 1,
      Tag: 'Bahan Analisa | Paradoks Gamifikasi & Kerapuhan Streak',
      'Kata Kunci': 'aplikasi belajar bosan',
      Kutipan: "'@bangsoalcoid ada mini games biar ga boring.",
      Tautan: 'https://x.com/gigizigma/status/1',
      Tanggal: '2026-12-11',
      Bahan_Analisa: true,
      Alasan_Analisa: 'Mini games membantu belajar tidak membosankan.',
    },
  ],
};
const parsedInject = parseSynthesisImportPayload(injectPayload);

assert.equal(parsedInject.meta.projectSlug, 'mini-web-app-gamifikasi-belajar-untuk-pelajar');
assert.equal(parsedInject.meta.version, 'v1');
assert.equal(parsedInject.clusters.length, 1);
assert.equal(parsedInject.empathyMappedCount, 3);
assert.equal(parsedInject.moscowPoints.length, 2);
assert.equal(parsedInject.humanTalkCount, 2);
assert.equal(
  parsedInject.findings.filter((f) => f.isIncludedInAnalysis && f.status !== 'noise').length,
  3
);
assert.equal(
  parsedInject.findings.filter((f) => f.status === 'noise').length,
  1
);
const fnd199 = parsedInject.findings.find((f) => f.code === 'FND-199');
assert.ok(fnd199);
assert.equal(fnd199.author, '@tulisananala');
assert.equal(fnd199.empathyQuadrant, 'Feels');
assert.equal(fnd199.isIncludedInAnalysis, true);
assert.equal(fnd199.status, 'pain');
const fnd196 = parsedInject.findings.find((f) => f.code === 'FND-196');
assert.ok(fnd196);
assert.equal(fnd196.empathyQuadrant, 'Does');
assert.equal(fnd196.status, 'workaround');
const fnd316 = parsedInject.findings.find((f) => f.code === 'FND-316');
assert.ok(fnd316);
assert.equal(fnd316.author, '@lovestudyforptn');
assert.equal(fnd316.empathyQuadrant, null);
assert.equal(fnd316.isIncludedInAnalysis, false);
assert.equal(fnd316.status, 'noise');
const fnd323 = parsedInject.findings.find((f) => f.code === 'FND-323');
assert.ok(fnd323);
assert.ok(fnd323.quote.startsWith('@bangsoalcoid'));
assert.equal(stripCsvEscape("'til tomorrow"), "'til tomorrow");
assert.equal(stripCsvEscape("'-"), '-');
assert.ok(parsedInject.brief?.problemStatement.includes('Pelajar mandiri'));
assert.ok(parsedInject.researchNotes?.includes('Arah Solusi MVP:'));
assert.equal(
  parsedInject.moscowPoints.reduce((sum, pt) => sum + pt.notes.length, 0),
  2
);
assert.throws(() => parseSynthesisImportPayload({}), /Struktur JSON tidak dikenali/);

// Domain Anchor Gate & Cross-Domain Noise Filter assertions
const eduContext = {
  projectTitle: 'Mini Web App Gamifikasi Belajar untuk Pelajar',
  projectDescription: 'Fokus pelajar mandiri mengatasi distraksi, bosan, dan streak belajar.',
};
const eduAnchors = extractProjectDomainAnchors(eduContext);
assert.ok(eduAnchors.detectedDomains.includes('education'));
assert.equal(eduAnchors.primaryAnchors.includes('mini'), false);
assert.equal(eduAnchors.primaryAnchors.includes('web'), false);
assert.ok(eduAnchors.primaryAnchors.includes('belajar'));
assert.ok(eduAnchors.primaryAnchors.includes('pelajar'));

assert.equal(passesDomainAnchorGate('Mau tanya STNK hilang sampai 2 minggu kah?', eduContext), false);
assert.equal(passesDomainAnchorGate('Semua data di HP beneran hilang gak si?', eduContext), false);
assert.equal(passesDomainAnchorGate('Malam yang sepi ruang paling jujur tanpa chat', eduContext), false);
assert.equal(passesDomainAnchorGate('Opera mini cepat dan tidak ada iklan', eduContext), false);
assert.equal(passesDomainAnchorGate('Genuinely ask studytwt apk drill soal SNBT dong', eduContext), true);
assert.equal(passesDomainAnchorGate('Sakitnya tertekan call hilang streak aku @duolingo', eduContext), true);
assert.equal(passesDomainAnchorGate('Ayo belajar bahasa jepang bareng sepi banget sendirian', eduContext), true);

assert.equal(
  detectCrossDomainNoise('Halo bu ibu, ada lembar kerja belajar anak TK usia 2-3 tahun gak?', eduContext)?.category,
  'parenting_toddler'
);
assert.equal(
  detectCrossDomainNoise('Apakah Tradingmu udah bisa kasi profit konsisten technical analysis crypto?', eduContext)?.category,
  'trading_crypto'
);
assert.equal(
  detectCrossDomainNoise('Orderan taobao barang PO belum sampai dan STNK hilang di jalan', eduContext)?.category,
  'ecommerce_logistics'
);
assert.equal(
  detectCrossDomainNoise('Christmas discount limited slots only! Jom join jadi mini agent!', eduContext)?.category,
  'promo_spam'
);
assert.equal(
  detectCrossDomainNoise('Opera mini sering keluar sendiri iklan pop up mengganggu', {
    ...eduContext,
    author: 'User (Opera Mini: Browser Web Cepat)',
  })?.category,
  'unrelated_utility_app'
);
// Context exemption when project actually targets parenting or trading
assert.equal(
  detectCrossDomainNoise('Parenting balita usia 2-3 tahun butuh stimulasi di rumah', {
    projectTitle: 'Aplikasi Parenting Balita PAUD',
    projectDescription: 'Pendamping orangtua balita.',
  }),
  null
);
assert.equal(
  detectCrossDomainNoise('Susah profit konsisten saat trading crypto harian', {
    projectTitle: 'Riset Aplikasi Trading Crypto',
    projectDescription: 'Analisis fitur chart saham dan crypto.',
  }),
  null
);
const noiseTriage = classifyFindingHeuristic({
  quote: 'Moms n dad pls jangan bergantung pada les anak TK di rumah',
  source: 'X / Twitter',
  projectContext: {
    name: eduContext.projectTitle,
    description: eduContext.projectDescription,
  },
});
assert.equal(noiseTriage.suggestedStatus, 'Noise / Archived');
assert.equal(noiseTriage.isIrrelevant, true);

// Project brand requirement: explicit aliases win; otherwise only a title brand the user also typed.
assert.deepEqual(parseBrandKeywords(' DANA, @danawallet ;dana '), ['dana', 'danawallet']);
assert.deepEqual(
  resolveRequiredBrandTerms({ explicitBrandKeywords: 'DANA, @danawallet', titleBrandAnchors: ['keluhan'], queryTerms: [] }),
  ['dana', 'danawallet']
);
assert.deepEqual(
  resolveRequiredBrandTerms({ titleBrandAnchors: ['DANA'], queryTerms: extractCoreQueryTerms('dana top up gagal') }),
  ['dana']
);
assert.deepEqual(
  resolveRequiredBrandTerms({ titleBrandAnchors: ['Pembayaran'], queryTerms: extractCoreQueryTerms('qris gagal') }),
  []
);
assert.equal(mentionsBrandTerm('top up di gopay gagal terus', ['dana']), false);
assert.equal(mentionsBrandTerm('@danawallet saldo ga masuk', ['dana']), true);
assert.equal(mentionsBrandTerm('Top up DANA gagal', ['dana']), true);
assert.equal(mentionsBrandTerm('bank danamon error', ['dana']), false);
assert.equal(mentionsBrandTerm('balas aja', ['dana'], { mentionedAccount: '@dana' }), true);
// Own accounts and CS replies are not user voice.
assert.equal(isBrandOwnedAuthor('@danawallet', ['dana']), true);
assert.equal(isBrandOwnedAuthor('@HaloBCA', [], ['@HaloBCA']), true);
assert.equal(isBrandOwnedAuthor('@halodana', ['dana']), true);
assert.equal(isBrandOwnedAuthor('@danaputri88', ['dana']), false);
assert.equal(isBrandOwnedAuthor('@LeskaDela', ['dana']), false);
// Generic project words and short stems are no longer domain anchors.
const danaAnchors = extractProjectDomainAnchors({
  projectTitle: 'Riset keluhan aplikasi DANA',
  projectDescription: 'Keluhan pengguna e-wallet DANA saat top up saldo dan transfer',
});
assert.equal(danaAnchors.primaryAnchors.includes('keluhan'), false);
assert.equal(danaAnchors.expandedAnchors.includes('luh'), false);
assert.equal(danaAnchors.primaryAnchors.includes('dana'), true);

assert.equal(
  detectStructuralSpam('@Uppside_down Hai Kak Uppside_down, maaf atas kendalanya ya. Saat ini belum ada informasi gangguan', [], '@BNI')?.kind,
  'official_cs'
);
assert.equal(
  detectStructuralSpam('top up dana gagal, maaf ya curhat dikit, saldo kepotong', [], '@user123'),
  null
);

assert.deepEqual(deriveBrandTermsFromHandles(['@HaloBCA', 'com.bca.mybca']), ['bca']);
assert.equal(isBrandOwnedAuthor('@Bank BCA', deriveBrandTermsFromHandles(['@HaloBCA'])), true);
assert.equal(isBrandOwnedAuthor('@bca_lover', deriveBrandTermsFromHandles(['@HaloBCA'])), false);
assert.equal(
  detectStructuralSpam('Sudah 3 hari pesen gofood, gak pake promo pun tidak ada yang accept drivernya', [], 'Dwi'),
  null
);
assert.equal(
  passesDomainAnchorGate('Whyy knapa ini eror kah gabisa masuk dari tadi pante#bca #bankbca', {
    projectTitle: 'riset kendala login',
    projectDescription: 'mybca gagal login',
    targetBrands: ['@HaloBCA'],
  }),
  true
);

console.log('[verify-core] All core production assertions passed.');
