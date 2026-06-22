import { prisma } from 'track1on1-db';
import { decryptSecret } from './webhook-attribution.js';

/**
 * YouTube / Google OAuth privacy operations, per §5 of the compliance guide.
 *
 * On disconnect we must: (1) stop pulling new data, (2) programmatically revoke
 * the OAuth token with Google immediately, and (3) schedule deletion of stored
 * YouTube data. Deletion within 7 days is enforced by the retention sweep,
 * which keys off ContentSource.disconnectedAt; this module performs the
 * immediate revoke + marks sources disconnected, and can also delete on demand.
 */

const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';

/**
 * Call Google's token revocation endpoint. Returns true on success (or if the
 * token was already invalid — Google returns 400 for an unknown token, which
 * still means "not usable", so we treat the operation as complete).
 */
export async function revokeGoogleToken(token: string): Promise<{ revoked: boolean; status: number }> {
  try {
    const res = await fetch(GOOGLE_REVOKE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    });
    // 200 = revoked now; 400 = token already invalid/expired. Both are terminal.
    return { revoked: res.ok || res.status === 400, status: res.status };
  } catch (error) {
    console.error('Google token revocation failed:', error);
    return { revoked: false, status: 0 };
  }
}

/**
 * Disconnect YouTube for a workspace:
 *  1. Revoke the stored OAuth token(s) with Google immediately.
 *  2. Mark the IntegrationConnection disconnected and clear stored tokens.
 *  3. Stamp ContentSource.disconnectedAt so the retention sweep purges the
 *     cached YouTube data within YOUTUBE_DISCONNECT_PURGE_DAYS.
 */
export async function disconnectYouTube(workspaceId: string): Promise<{
  tokenRevoked: boolean;
  revokeStatus: number;
  sourcesMarked: number;
}> {
  const connection = await prisma.integrationConnection.findUnique({
    where: { workspaceId_provider: { workspaceId, provider: 'youtube' } },
  });

  let tokenRevoked = false;
  let revokeStatus = 0;

  if (connection?.accessToken) {
    // Prefer revoking the refresh token (revokes the whole grant); fall back to access token.
    const tokenToRevoke = connection.refreshToken ?? connection.accessToken;
    let decrypted: string;
    try {
      decrypted = decryptSecret(tokenToRevoke);
    } catch {
      decrypted = tokenToRevoke; // tolerate plaintext in dev
    }
    const result = await revokeGoogleToken(decrypted);
    tokenRevoked = result.revoked;
    revokeStatus = result.status;
  }

  if (connection) {
    await prisma.integrationConnection.update({
      where: { workspaceId_provider: { workspaceId, provider: 'youtube' } },
      data: {
        status: 'disconnected',
        disconnectedAt: new Date(),
        accessToken: null,
        refreshToken: null,
      },
    });
  }

  // Stamp YouTube content sources for scheduled purge.
  const marked = await prisma.contentSource.updateMany({
    where: { workspaceId, platform: 'YOUTUBE', disconnectedAt: null },
    data: { disconnectedAt: new Date() },
  });

  return { tokenRevoked, revokeStatus, sourcesMarked: marked.count };
}

/**
 * Hard-delete all stored YouTube data for a workspace: comments (analyses
 * cascade), sync state, and the Content rows for YouTube videos. Used by the
 * retention sweep after the grace window, and available for immediate deletion.
 * Attribution touches referencing the content are set null (onDelete: SetNull)
 * which effectively anonymizes them — they no longer reference a video id.
 */
export async function deleteYouTubeData(workspaceId: string): Promise<{
  deletedComments: number;
  deletedContent: number;
}> {
  const deletedComments = await prisma.youTubeComment.deleteMany({ where: { workspaceId } });
  await prisma.youTubeSyncState.deleteMany({ where: { workspaceId } });
  const deletedContent = await prisma.content.deleteMany({
    where: { workspaceId, platform: 'YOUTUBE' },
  });

  return {
    deletedComments: deletedComments.count,
    deletedContent: deletedContent.count,
  };
}
