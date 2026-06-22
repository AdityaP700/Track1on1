import crypto from 'crypto';

/**
 * Pure decision helpers for YouTube comment sync. Extracted so the
 * dedupe / continuation / pagination rules can be unit-tested without hitting
 * the YouTube API or the database.
 */

/** Normalize comment text the same way everywhere (case + whitespace). */
export function normalizeCommentText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Stable hash of normalized comment text — used to detect edits. */
export function hashCommentText(text: string): string {
  return crypto.createHash('sha256').update(normalizeCommentText(text)).digest('hex');
}

export interface ExistingCommentState {
  textOriginal: string;
  analysisTextHash: string | null;
  analysisStatus: string;
}

/**
 * Decide whether an incoming comment is new, edited, or unchanged, and whether
 * it needs (re)analysis. This is the core of duplicate prevention.
 */
export function classifyCommentSync(
  incomingText: string,
  existing: ExistingCommentState | null,
): { isNew: boolean; textChanged: boolean; needsAnalysis: boolean } {
  const textHash = hashCommentText(incomingText);

  if (!existing) {
    return { isNew: true, textChanged: false, needsAnalysis: true };
  }

  const textChanged = hashCommentText(existing.textOriginal) !== textHash;
  const needsAnalysis =
    textChanged || existing.analysisStatus !== 'analyzed' || existing.analysisTextHash !== textHash;

  return { isNew: false, textChanged, needsAnalysis };
}

/**
 * Decide the next sync-state status + whether to continue paginating, given the
 * API's nextPageToken and the sync mode.
 */
export function decideSyncContinuation(params: {
  nextPageToken: string | undefined;
  fullSync: boolean;
  pagesSyncedForVideo: number;
  maxPages: number;
}): { status: 'partial' | 'completed'; shouldContinue: boolean } {
  const { nextPageToken, fullSync, pagesSyncedForVideo, maxPages } = params;

  if (!nextPageToken) {
    return { status: 'completed', shouldContinue: false };
  }

  // There are more pages. In incremental mode we stop after the first page.
  if (!fullSync) {
    return { status: 'completed', shouldContinue: false };
  }

  // Full sync: continue until we run out of pages or hit the page budget.
  return { status: 'partial', shouldContinue: pagesSyncedForVideo < maxPages };
}

/** Whether an error message indicates a YouTube quota / rate-limit condition. */
export function isYouTubeQuotaError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /quota|dailyLimitExceeded|rateLimitExceeded|userRateLimitExceeded/i.test(message);
}
