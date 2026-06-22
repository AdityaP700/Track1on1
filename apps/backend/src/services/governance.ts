import { prisma } from 'track1on1-db';

/**
 * Data governance: retention purges, privacy (right-to-erasure) deletes, and
 * export audit logging. All operations are workspace-scoped.
 */

/**
 * Purge synced comments (and their analyses, via cascade) older than the
 * retention window. Buyer Detection profiles are aggregates and are kept;
 * callers can re-run profile updates if needed.
 */
export async function purgeOldComments(workspaceId: string, retentionDays: number) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - Math.max(1, retentionDays));

  const result = await prisma.youTubeComment.deleteMany({
    where: { workspaceId, publishedAt: { lt: cutoff } },
  });

  await prisma.leadActivity.create({
    data: {
      workspaceId,
      authorChannelId: '*',
      type: 'retention_purge',
      detail: `purged ${result.count} comments older than ${retentionDays}d`,
      metadata: { cutoff: cutoff.toISOString(), deleted: result.count },
    },
  });

  return { cutoff: cutoff.toISOString(), deleted: result.count };
}

/**
 * Right-to-erasure: delete everything we hold about one YouTube author —
 * comments, analyses (cascade), verifications, list memberships, and the
 * Buyer Detection profile. A tombstone activity row is kept for audit.
 */
export async function eraseAuthor(workspaceId: string, authorChannelId: string) {
  const profile = await prisma.buyerDetectionProfile.findUnique({
    where: { workspaceId_authorChannelId: { workspaceId, authorChannelId } },
  });

  const deletedComments = await prisma.youTubeComment.deleteMany({
    where: { workspaceId, authorChannelId },
  });

  if (profile) {
    // LeadListMember + LeadVerification cascade on profile delete.
    await prisma.buyerDetectionProfile.delete({ where: { id: profile.id } });
  }

  await prisma.leadActivity.create({
    data: {
      workspaceId,
      profileId: null,
      authorChannelId,
      type: 'privacy_erasure',
      detail: `erased author ${authorChannelId}`,
      metadata: { deletedComments: deletedComments.count, hadProfile: Boolean(profile) },
    },
  });

  return { authorChannelId, deletedComments: deletedComments.count, deletedProfile: Boolean(profile) };
}

/** Record an export for the audit trail (who exported what, when). */
export async function recordExportAudit(
  workspaceId: string,
  params: { kind: string; rowCount: number; filter?: unknown; actor?: string | null },
) {
  await prisma.leadActivity.create({
    data: {
      workspaceId,
      authorChannelId: '*',
      type: 'exported',
      detail: `${params.kind} export (${params.rowCount} rows)`,
      actor: params.actor ?? null,
      metadata: { kind: params.kind, rowCount: params.rowCount, filter: params.filter ?? null },
    },
  });
}

/** Read the export/governance audit log for a workspace. */
export async function getAuditLog(workspaceId: string, limit = 100) {
  const entries = await prisma.leadActivity.findMany({
    where: {
      workspaceId,
      type: { in: ['exported', 'retention_purge', 'privacy_erasure', 'crm_push'] },
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });

  return entries.map((entry) => ({
    id: entry.id,
    type: entry.type,
    detail: entry.detail,
    actor: entry.actor,
    createdAt: entry.createdAt.toISOString(),
  }));
}
