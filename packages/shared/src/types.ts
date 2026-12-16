export type SourcePlatform =
  | 'X / Twitter'
  | 'Instagram'
  | 'TikTok'
  | 'Threads'
  | 'Facebook'
  | 'Play Store'
  | 'Jurnal (OpenAlex)'
  | 'CSV / Manual';

export type SentimentLabel = 'pain' | 'workaround' | 'positive';

export type FindingStatus =
  | 'Raw / Perlu Triage'
  | 'Pain Point'
  | 'Workaround'
  | 'Positif / Delighter'
  | 'Noise / Archived';

export type EmpathyQuadrant = 'Says' | 'Thinks' | 'Feels' | 'Does';

export type ScoringParameterType =
  | 'keyword'
  | 'interactions'
  | 'verified'
  | 'media'
  | 'direct_tag'
  | 'repeat_reporter';

export interface ScoringParameter {
  id: string;
  type: ScoringParameterType;
  title: string;
  description: string;
  points: number;
  active: boolean;
  keywords?: string[];
  minInteractions?: number;
}

export interface ThresholdConfig {
  enabled?: boolean;
  autoArchiveBelowThreshold?: boolean;
  scoreThreshold: number;
  parameters: ScoringParameter[];
  noiseKeywords?: string[];
}

export interface MonitoredAccount {
  id: string;
  handle: string;
  platform: SourcePlatform;
  category: string;
  displayName?: string;
  avatarUrl?: string;
  verified?: boolean;
  active: boolean;
  lastChecked: string;
}

export interface MonitoredAccountSearchCandidate {
  identifier: string;
  displayName: string;
  subtitle: string;
  platform?: SourcePlatform;
  avatarUrl?: string;
  verified: boolean;
  followerCount?: number;
  resolved: boolean;
}

export interface FarmingSchedule {
  enabled: boolean;
  date: string;
  time: string;
  frequency: 'Per Jam' | 'Sekali' | 'Harian' | 'Mingguan';
}

export type ChannelSyncStatus =
  | 'success'
  | 'timeout'
  | 'skipped_unauthenticated'
  | 'session_expired'
  | 'rate_limited'
  | 'error'
  | 'cancelled';

export type KeywordSyncStatus = 'idle' | 'queued' | 'running' | 'error';

export interface KeywordChannelSyncReport {
  source: SourcePlatform | 'system';
  channel?: string;
  status: ChannelSyncStatus;
  collectedCount: number;
  fetchedCount?: number;
  passedFilterCount?: number;
  filteredOutCount?: number;
  addedCount?: number;
  message: string;
  syncedAt: string;
}

export type ScrapeLogStatus = ChannelSyncStatus | 'running';

export interface ScrapeLogEntryDto {
  id: string;
  keywordId: string;
  batchId: string;
  platform: string;
  accountId: string | null;
  accountLabel: string | null;
  status: ScrapeLogStatus;
  collectedCount: number;
  addedCount: number;
  message: string;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface RetryKeywordSourceResponseDto {
  keywordId: string;
  source: SourcePlatform;
  queued: boolean;
  alreadyRunning?: boolean;
  workerOffline?: boolean;
  warning?: string;
  syncStatus: KeywordSyncStatus;
  lastSyncReport?: KeywordChannelSyncReport[];
  addedCount?: number;
}

export interface FarmingPreset {
  id: string;
  name: string;
  queryPreview: string;
  keywords: string[];
  operator: 'AND' | 'OR';
  schedule: FarmingSchedule;
  savedAt: string;
}

export type KeywordScopeType =
  | 'global'
  | 'account_content'
  | 'account_mentions'
  | 'post_urls';

export interface KeywordScopeTargetAccount {
  platform: SourcePlatform;
  identifier: string;
  displayName?: string;
  avatarUrl?: string;
}

export interface KeywordScopeConfig {
  scopeType: KeywordScopeType;
  targetAccounts?: KeywordScopeTargetAccount[];
  postUrls?: string[];
  maxRating?: number | null;
  dateRangeDays?: 7 | 30 | 90 | null;
  excludeKeywords?: string[];
  keywordFilter?: string;
}

export interface KeywordEntry {
  id: string;
  query: string;
  operator?: 'AND' | 'OR';
  sources: string[];
  targetPerChannel?: number;
  timeoutSeconds?: number;
  createdAt: string;
  lastSyncedAt?: string | null;
  syncStartedAt?: string | null;
  syncStatus?: KeywordSyncStatus;
  lastSyncReport?: KeywordChannelSyncReport[];
  schedule?: FarmingSchedule;
  totalScraped: number;
  scopeType?: KeywordScopeType;
  targetAccounts?: KeywordScopeTargetAccount[];
  postUrls?: string[];
  maxRating?: number | null;
  dateRangeDays?: 7 | 30 | 90 | null;
  excludeKeywords?: string[];
  keywordFilter?: string;
}

export type Keyword = KeywordEntry;

export interface Finding {
  id: string;
  dbId?: string;
  versionId?: string;
  keywordId: string;
  keywordLabel: string;
  quote: string;
  author: string;
  source: SourcePlatform;
  channel?: string;
  externalId?: string;
  referenceUrl: string;
  createdAt: string;
  status: FindingStatus;
  sentimentLabel?: SentimentLabel | null;
  isIncludedInAnalysis?: boolean;
  labels: string[];
  quadrant?: EmpathyQuadrant;
  empathySource?: 'ai' | 'manual';
  empathyInsight?: string;
  empathyCleanedQuote?: string;
  interactions?: number;
  likes?: number;
  shares?: number;
  comments?: number;
  isVerified?: boolean;
  hasMedia?: boolean;
  isDirectTag?: boolean;
  mentionedAccount?: string;
  score?: number;
  suggestedStatus?: FindingStatus;
  suggestionConfidence?: number;
  suggestionReason?: string;
}

export type ClusteringScope = 'valid_only' | 'valid_and_raw';

export interface RunLocalClusteringRequestDto {
  similarityThreshold?: number;
  scope?: ClusteringScope;
}

export interface BulkUpdateFindingsStatusDto {
  findingIds: string[];
  status: FindingStatus;
  isIncludedInAnalysis?: boolean;
}

export interface BulkUpdateFindingsAnalysisDto {
  findingIds: string[];
  isIncludedInAnalysis: boolean;
}

export interface AutoTriageFindingsDto {
  mode: 'apply_suggestions' | 'archive_generic_noise' | 'ai_classify';
  providerMode?: AiExecutionOverrideMode;
  sync?: boolean;
}

export interface ClusterBulkTriageDto {
  status: FindingStatus;
}

export interface LocalCluster {
  id: string;
  theme: string;
  description: string;
  findingIds: string[];
  frequency: number;
  selected: boolean;
  color?: 'coral' | 'amber' | 'lavender' | 'mint' | 'rose';
  isManual?: boolean;
}

export type Cluster = LocalCluster;

export interface AIChatMessage {
  id: string;
  role: 'user' | 'ai';
  text: string;
  timestamp: string;
  tokensUsed?: number;
}

export type MoscowCategory =
  | 'Must-Have'
  | 'Should-Have'
  | 'Could-Have'
  | "Won't-Have";

export type MoscowImpactLevel = 'High' | 'Medium' | 'Low';
export type MoscowEffortLevel = 'Small' | 'Medium' | 'Large';
export type MoscowSourceType =
  | 'Sintesis AI'
  | 'Diskusi Tim'
  | 'Manual'
  | 'Cluster'
  | 'Rekomendasi';

export interface MoscowItem {
  id: string;
  title: string;
  sourceType: MoscowSourceType;
  category: MoscowCategory;
  notes?: string;
  sourcePointId?: string;
  decisionNote?: string;
  impactLevel?: MoscowImpactLevel;
  effortLevel?: MoscowEffortLevel;
  evidenceIds?: string[];
  evidenceCount?: number;
  validationStatus?: HumanValidationStatus;
}

export interface ActionComment {
  id: string;
  role: 'user' | 'ai';
  text: string;
  timestamp: string;
  tokensUsed?: number;
}

export interface ActionRecommendation {
  id: string;
  title: string;
  impact: 'Tinggi' | 'Sedang' | 'Rendah';
  effort: 'Rendah' | 'Sedang' | 'Tinggi';
  comments: ActionComment[];
}

export interface StickyNote {
  id: string;
  quadrant: EmpathyQuadrant;
  text: string;
  color: 'peach' | 'butter' | 'lavender' | 'mint';
  createdAt: string;
}

export interface ProblemBrief {
  id: string;
  generatedAt: string;
  clusterThemes: string[];
  problemStatement: string;
  dominantClassification: 'Pain Point' | 'Workaround: Ide Fitur';
  impactMatrix: {
    reach: number;
    severity: number;
    virality: number;
  };
  impactScore: string;
  impactLevel: 'Critical' | 'High' | 'Medium';
  evidenceQuotes: {
    id: string;
    quote: string;
    source: SourcePlatform;
  }[];
  recommendation: string;
  tokensUsed: number;
  cached: boolean;
}

export interface FinalReport {
  id: string;
  generatedAt: string;
  mode: 'ai' | 'local';
  problemStatement: string;
  dominantClassification: 'Pain Point' | 'Workaround: Ide Fitur';
  impactMatrix: {
    reach: number;
    severity: number;
    virality: number;
  };
  impactScore: string;
  impactLevel: 'Critical' | 'High' | 'Medium';
  empathySummary: {
    says: string[];
    thinks: string[];
    feels: string[];
    does: string[];
  };
  evidenceQuotes: {
    id: string;
    quote: string;
    source: SourcePlatform;
  }[];
  recommendations: string[];
  tokensUsed: number;
}

export type AiProviderMode = 'local_heuristic' | 'cloud_token';

export type AiExecutionOverrideMode = 'local' | 'external';

export type CloudAiVendor =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'custom';

export interface AiConfig {
  mode: AiProviderMode;
  cloudVendor: CloudAiVendor;
  apiKey: string;
  hasApiKey: boolean;
  localApiKey?: string;
  hasLocalApiKey?: boolean;
  baseUrl?: string;
  model?: string;
  maxQuotesPerRun: 0 | 50 | 100 | 200;
  includeRawFindings: boolean;
}

export interface WorkspaceSettings {
  strictZeroAI: boolean;
  localClusteringModel: 'minilm-l12-v2' | 'tfidf-fast';
  clusteringSimilarityThreshold: number;
  clusteringConcurrency: 1 | 2;
  aiProviderMode?: AiProviderMode;
  cloudAiVendor?: CloudAiVendor;
  hasApiKey?: boolean;
  localApiKey?: string;
  hasLocalApiKey?: boolean;
  aiMaxQuotesPerRun?: 0 | 50 | 100 | 200;
  aiIncludeRawFindings?: boolean;
  aiConfig?: AiConfig;
  llmProvider: 'claude' | 'openrouter' | 'custom-openai' | 'gemini' | 'openai';
  apiKey: string;
  llmBaseUrl?: string;
  llmModelName?: string;
  ollamaBaseUrl: string;
  temperature: number;
  synthesisLanguage: 'id' | 'en';
  strictStructuredJson: boolean;
  monthlyTokenCap: number;
  monthlyTokensUsed?: number;
  quotaWarningPct: number;
  blockOnQuotaFull: boolean;
  maxQuotesPerCall: number;
  maxOutputTokens: number;
  enableCache: boolean;
  cacheTtl: 'permanent' | '30d' | '7d';
  cacheHits: number;
  enabledSources: {
    twitter: boolean;
    instagram: boolean;
    tiktok: boolean;
    threads: boolean;
    facebook?: boolean;
    playStore: boolean;
    openAlex: boolean;
  };
  sessionCookies?: {
    twitter?: string;
    instagram?: string;
    tiktok?: string;
    threads?: string;
    facebook?: string;
  };
  socialAccountStates?: Partial<
    Record<SocialPlatformKey, SocialPlatformStateSummary>
  >;
  maxItemsPerScrape: number;
  requestDelayMs: number;
  maxRetries: number;
  proxyEndpoint: string;
  rotateUserAgent: boolean;
  schedulerTimezone: string;
  schedulerDefaultTime: string;
  separateJournalFromEmpathy: boolean;
  autoHighlightKeywords: boolean;
  humanTalkAccuracyTarget: number;
  pdfPaperSize: 'A4' | 'Letter';
  pdfSections: {
    keywords: boolean;
    empathySummary: boolean;
    humanTalkAccuracy: boolean;
    researchNotes: boolean;
    evidenceQuotes: boolean;
  };
}

export type HumanValidationStatus =
  | 'pending'
  | 'accurate'
  | 'edited'
  | 'rejected'
  | 'manual';

export interface HumanTalkRevision {
  title?: string;
  description?: string;
  suggestedMoscow?: MoscowCategory;
  decisionSummary?: string;
  newPointIdea?: {
    title: string;
    description: string;
    suggestedMoscow: MoscowCategory;
  };
  applied?: boolean;
}

export interface HumanTalkReply {
  id: string;
  author: 'Anda' | 'Signal AI' | string;
  isAI?: boolean;
  text: string;
  timestamp: string;
  tokensUsed?: number;
  suggestedRevision?: HumanTalkRevision;
}

export interface HumanTalkComment {
  id: string;
  pointId: string;
  author: 'Anda' | string;
  kind?: 'note' | 'ai_discussion';
  text: string;
  timestamp: string;
  resolved: boolean;
  tokensUsed?: number;
  replies: HumanTalkReply[];
}

export type DiscussionMessage = HumanTalkComment;

export interface ExtractedCandidatePoint {
  id: string;
  title: string;
  description: string;
  suggestedMoscow: MoscowCategory;
  evidenceIds: string[];
  validationStatus: HumanValidationStatus;
  editedTitle?: string;
  editedDescription?: string;
  decisionNote?: string;
  moscowRevisionApplied?: boolean;
}

export type ExtractedPoint = ExtractedCandidatePoint;

export interface ResearchVersion {
  id: string;
  label: string;
  keywordQuery: string;
  createdAt: string;
  notes: string;
  schedule?: FarmingSchedule;
  keywords: KeywordEntry[];
  findings: Finding[];
  clusters: LocalCluster[];
  brief: ProblemBrief | null;
  finalReport?: FinalReport | null;
  extractedPoints?: ExtractedCandidatePoint[];
  humanComments?: HumanTalkComment[];
  aiObjective?: string;
  aiExtraContext?: string;
  moscowItems?: MoscowItem[];
  actionItems?: ActionRecommendation[];
  stickyNotes?: StickyNote[];
  researchNotes?: string;
  isAiStale?: boolean;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  /** Produk / brand target, comma separated aliases (e.g. "DANA, @danawallet"). */
  brandKeywords?: string;
  createdAt: string;
  activeVersionId: string;
  versions: ResearchVersion[];
  farmingPresets?: FarmingPreset[];
}

export type ActiveTab =
  | 'Keyword'
  | 'Hasil Temuan'
  | 'Empathy Map'
  | 'AI Synthesis'
  | 'Human Talk'
  | 'MoSCoW'
  | 'Resume';

// API Request and Response DTO Contracts

export type UserRole = 'super_admin' | 'member';

export interface LoginRequestDto {
  email: string;
  password: string;
  rememberDevice?: boolean;
}

export interface ForgotPasswordRequestDto {
  email: string;
}

export interface ForgotPasswordResponseDto {
  ok: boolean;
  emailSent: boolean;
  message: string;
}

export interface ResetPasswordWithCodeRequestDto {
  email: string;
  code: string;
  newPassword: string;
}

export interface AdminResetPasswordRequestDto {
  newTemporaryPassword?: string;
}

export interface UpdateUserBanRequestDto {
  isBanned?: boolean;
}

export interface UserProfileDto {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  mustChangePassword: boolean;
  isBanned?: boolean;
  passwordResetRequestedAt?: string | null;
  createdAt?: string;
}

export interface AuthResponseDto {
  accessToken: string;
  user: UserProfileDto;
}

export interface UpdateProfileRequestDto {
  name: string;
}

export interface ChangePasswordRequestDto {
  currentPassword: string;
  newPassword: string;
  confirmPassword?: string;
}

export interface UserSessionDto {
  id: string;
  deviceLabel: string;
  deviceType: 'desktop' | 'mobile';
  browser: string;
  os: string;
  ipAddress: string;
  createdAt: string;
  lastActiveAt: string;
  revokedAt?: string | null;
  isCurrent: boolean;
}

export interface CreateAdminUserRequestDto {
  email: string;
  password: string;
  name?: string;
}

export interface AdminUserItemDto {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  mustChangePassword: boolean;
  isBanned: boolean;
  passwordResetRequestedAt?: string | null;
  createdAt: string;
}

export interface AdminResetPasswordResponseDto extends AdminUserItemDto {
  temporaryPassword: string;
}

export interface HealthResponseDto {
  status: 'ok' | 'degraded';
  service: string;
  database: 'connected' | 'disconnected';
  timestamp: string;
}

export type UpdateWorkspaceSettingsDto = Partial<WorkspaceSettings>;

export type UpdateThresholdConfigDto = Partial<ThresholdConfig>;

export interface CreateMonitoredAccountDto {
  handle: string;
  platform: SourcePlatform;
  category: string;
  active?: boolean;
}

export interface UpdateMonitoredAccountDto {
  handle?: string;
  platform?: SourcePlatform;
  category?: string;
  active?: boolean;
  lastChecked?: string;
}

export interface TestLlmRequestDto {
  mode?: AiProviderMode;
  cloudVendor?: CloudAiVendor;
  llmProvider?: WorkspaceSettings['llmProvider'];
  apiKey?: string;
  localApiKey?: string;
  baseUrl?: string;
  model?: string;
  llmBaseUrl?: string;
  llmModelName?: string;
  ollamaBaseUrl?: string;
  temperature?: number;
  strictStructuredJson?: boolean;
}

export interface TestLlmResponseDto {
  ok: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  message: string;
}

export interface AutoPopulateEmpathyMapRequestDto {
  maxQuotesPerRun?: 50 | 100 | 200;
  includeRawFindings?: boolean;
  providerMode?: AiExecutionOverrideMode;
  remapAiMapped?: boolean;
  replaceExistingAiDrafts?: boolean;
  sync?: boolean;
}

export interface AutoPopulateEmpathyMapResponseDto {
  versionId: string;
  mode: AiProviderMode;
  model: string;
  totalAnalyzed: number;
  totalAdded: number;
  skippedTutorialCount?: number;
  clearedTutorialCount?: number;
  clearedDraftsCount?: number;
  counts: {
    says: number;
    thinks: number;
    feels: number;
    does: number;
  };
  message: string;
  jobId?: string;
  job?: AiBulkJobStateDto;
}

export type AiBulkJobKind =
  | 'empathy_auto_populate'
  | 'synthesis_generate'
  | 'findings_auto_triage';

export type AiBulkJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type AiBulkJobStage =
  | 'preparing'
  | 'waiting_llm'
  | 'retrying'
  | 'saving'
  | 'completed'
  | 'cancelled';

export interface AiBulkJobStateDto {
  jobId: string;
  versionId: string;
  projectId: string;
  kind: AiBulkJobKind;
  status: AiBulkJobStatus;
  stage?: AiBulkJobStage;
  totalItems: number;
  processedItems: number;
  totalBatches: number;
  completedBatches: number;
  currentBatch?: number;
  batchSize: number;
  provider?: string;
  model?: string;
  modelName?: string;
  isExternal?: boolean;
  retryAttempt?: number;
  maxRetryAttempts?: number;
  queuedItemIds?: string[];
  recentlyUpdatedItemIds?: string[];
  message: string;
  error?: string;
  result?: Record<string, unknown>;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export interface LlmModelOptionDto {
  id: string;
  label?: string;
  ownedBy?: string;
}

export interface ListLlmModelsRequestDto {
  mode?: AiProviderMode;
  cloudVendor?: CloudAiVendor;
  llmProvider?: WorkspaceSettings['llmProvider'];
  apiKey?: string;
  localApiKey?: string;
  baseUrl?: string;
  llmBaseUrl?: string;
}

export interface ListLlmModelsResponseDto {
  ok: boolean;
  provider: string;
  models: LlmModelOptionDto[];
  message?: string;
}

export type SocialPlatformKey =
  | 'twitter'
  | 'instagram'
  | 'tiktok'
  | 'threads'
  | 'facebook';

export type SocialAccountStatus =
  | 'active'
  | 'needs_login'
  | 'rate_limited'
  | 'disabled';

export interface SocialPlatformStateSummary {
  status: 'active' | 'rate_limited' | 'needs_login' | 'unauthenticated';
  cooldownUntil?: string | null;
  lastError?: string | null;
}

export interface SocialScraperAccountDto {
  id: string;
  platform: SocialPlatformKey;
  label: string;
  status: SocialAccountStatus;
  active: boolean;
  hasSession: boolean;
  lastUsedAt?: string | null;
  lastError?: string | null;
  cooldownUntil?: string | null;
  consecutiveFailures?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSocialAccountSlotDto {
  platform: SocialPlatformKey;
  label: string;
}

export interface UpdateSocialAccountSlotDto {
  label?: string;
  active?: boolean;
}

export interface SocialConnectRequestDto {
  platform: SocialPlatformKey;
  mode: 'credentials' | 'manual_cookie';
  accountId?: string;
  label?: string;
  username?: string;
  password?: string;
  verificationCode?: string;
  manualCookie?: string;
}

export interface SocialConnectResponseDto {
  status: 'connected' | 'requires_verification' | 'error';
  platform: SocialPlatformKey;
  message: string;
  account?: SocialScraperAccountDto;
  accounts?: SocialScraperAccountDto[];
  settings?: WorkspaceSettings;
}

export interface SocialTestSessionResponseDto {
  ok: boolean;
  platform: SocialPlatformKey;
  accountId?: string;
  label?: string;
  detectedUsername?: string;
  status?: SocialAccountStatus;
  message: string;
}

export type WorkspaceRealtimeEventType =
  | 'project-updated'
  | 'version-updated'
  | 'keyword-updated'
  | 'finding-updated'
  | 'cluster-reclustering'
  | 'cluster-updated'
  | 'point-updated'
  | 'moscow-updated'
  | 'settings-updated'
  | 'ai-job-progress';

export interface WorkspaceRealtimeEvent {
  type: WorkspaceRealtimeEventType;
  ownerId: string;
  projectId?: string;
  versionId?: string;
  keywordId?: string;
  job?: AiBulkJobStateDto;
  ts: string;
}
