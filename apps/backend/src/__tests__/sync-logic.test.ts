import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCommentSync,
  decideSyncContinuation,
  hashCommentText,
  isYouTubeQuotaError,
  normalizeCommentText,
} from '../services/sync-logic.js';

describe('normalizeCommentText / hashCommentText', () => {
  it('normalizes case and whitespace', () => {
    assert.equal(normalizeCommentText('  Hello   World  '), 'hello world');
  });

  it('produces equal hashes for whitespace/case variants (dedupe)', () => {
    assert.equal(hashCommentText('Great Video!'), hashCommentText('  great   video!  '));
  });

  it('produces different hashes for different text', () => {
    assert.notEqual(hashCommentText('how much?'), hashCommentText('where to buy?'));
  });
});

describe('classifyCommentSync (duplicate prevention)', () => {
  it('treats a missing existing comment as new and needing analysis', () => {
    const result = classifyCommentSync('hello', null);
    assert.deepEqual(result, { isNew: true, textChanged: false, needsAnalysis: true });
  });

  it('treats an unchanged, already-analyzed comment as no-op', () => {
    const text = 'how much does it cost?';
    const result = classifyCommentSync(text, {
      textOriginal: text,
      analysisTextHash: hashCommentText(text),
      analysisStatus: 'analyzed',
    });
    assert.equal(result.isNew, false);
    assert.equal(result.textChanged, false);
    assert.equal(result.needsAnalysis, false);
  });

  it('flags edited text for reanalysis', () => {
    const result = classifyCommentSync('new edited text', {
      textOriginal: 'old text',
      analysisTextHash: hashCommentText('old text'),
      analysisStatus: 'analyzed',
    });
    assert.equal(result.textChanged, true);
    assert.equal(result.needsAnalysis, true);
  });

  it('re-analyzes a comment whose prior analysis failed', () => {
    const text = 'where can i buy';
    const result = classifyCommentSync(text, {
      textOriginal: text,
      analysisTextHash: hashCommentText(text),
      analysisStatus: 'failed',
    });
    assert.equal(result.textChanged, false);
    assert.equal(result.needsAnalysis, true);
  });
});

describe('decideSyncContinuation (pagination)', () => {
  it('completes when there is no next page', () => {
    const result = decideSyncContinuation({ nextPageToken: undefined, fullSync: true, pagesSyncedForVideo: 1, maxPages: 10 });
    assert.deepEqual(result, { status: 'completed', shouldContinue: false });
  });

  it('stops after one page in incremental mode even with a next page', () => {
    const result = decideSyncContinuation({ nextPageToken: 'tok', fullSync: false, pagesSyncedForVideo: 1, maxPages: 10 });
    assert.deepEqual(result, { status: 'completed', shouldContinue: false });
  });

  it('continues full sync while under the page budget', () => {
    const result = decideSyncContinuation({ nextPageToken: 'tok', fullSync: true, pagesSyncedForVideo: 3, maxPages: 10 });
    assert.deepEqual(result, { status: 'partial', shouldContinue: true });
  });

  it('marks partial but stops full sync when the page budget is hit', () => {
    const result = decideSyncContinuation({ nextPageToken: 'tok', fullSync: true, pagesSyncedForVideo: 10, maxPages: 10 });
    assert.deepEqual(result, { status: 'partial', shouldContinue: false });
  });
});

describe('isYouTubeQuotaError', () => {
  it('detects quota / rate-limit messages', () => {
    assert.ok(isYouTubeQuotaError(new Error('quotaExceeded')));
    assert.ok(isYouTubeQuotaError(new Error('dailyLimitExceeded')));
    assert.ok(isYouTubeQuotaError('userRateLimitExceeded'));
  });

  it('does not flag unrelated errors', () => {
    assert.equal(isYouTubeQuotaError(new Error('network timeout')), false);
  });
});
