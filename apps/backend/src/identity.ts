import { prisma, Prisma } from 'track1on1-db';

export interface IdentityInput {
  type: 'COOKIE' | 'FINGERPRINT' | 'EMAIL' | 'STRIPE_CUST_ID' | 'IG_USERNAME' | 'X_USERNAME' | 'LI_USERNAME' | 'PHONE';
  value: string;
}

export function normalizePhoneToE164(value: string | null | undefined): string | null {
  if (!value) return null;
  const withoutExtension = value.replace(/\s*(?:ext\.?|x)\s*\d+\s*$/i, '');
  const trimmed = withoutExtension.trim();
  if (!trimmed) return null;

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return null;

  let normalized: string | null = null;
  if (hasPlus) {
    normalized = `+${digits}`;
  } else if (digits.length === 10) {
    normalized = `+1${digits}`;
  } else if (digits.length === 11 && digits.startsWith('1')) {
    normalized = `+${digits}`;
  }

  if (!normalized || !/^\+[1-9]\d{7,14}$/.test(normalized)) return null;
  return normalized;
}

function normalizeIdentity(identity: IdentityInput): IdentityInput | null {
  if (identity.type === 'EMAIL') {
    const value = identity.value.trim().toLowerCase();
    return value ? { ...identity, value } : null;
  }
  if (identity.type === 'PHONE') {
    const value = normalizePhoneToE164(identity.value);
    return value ? { ...identity, value } : null;
  }
  const value = identity.value.trim();
  return value ? { ...identity, value } : null;
}

/** True only for Prisma unique-constraint violations (P2002). */
function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

/**
 * Resolves multiple input identifiers to a single canonical Visitor ID.
 * Performs graph stitching if separate Visitor profiles are linked together by a new identifier.
 */
export async function resolveIdentity(workspaceId: string, identities: IdentityInput[]): Promise<string> {
  const cleanIdentities = identities
    .map(normalizeIdentity)
    .filter((id): id is IdentityInput => Boolean(id));
  if (cleanIdentities.length === 0) {
    // Generate new anonymous visitor
    const newVisitor = await prisma.visitor.create({
      data: { workspaceId },
    });
    return newVisitor.id;
  }

  // Find all existing identity nodes matching the inputs
  const matchedNodes = await prisma.identityNode.findMany({
    where: {
      visitor: { workspaceId },
      OR: cleanIdentities.map(id => ({
        type: id.type,
        value: id.value,
      })),
    },
    include: {
      visitor: true,
    },
  });

  const visitorIdSet = new Set(matchedNodes.map(node => node.visitorId));

  // The Smart Link redirect emits `t1o1_visitor_id` = the resolved canonical
  // Visitor id, which later rides into webhook metadata and arrives here as a
  // COOKIE-typed value. That value is a Visitor.id, not a stored cookie node,
  // so it would otherwise match nothing and fork a brand-new visitor, breaking
  // click-to-sale journey stitching. Resolve any COOKIE value that is itself an
  // existing Visitor id directly to that visitor (following merge pointers).
  // No-op for the click path, where COOKIE values are raw cookies, not ids.
  const cookieValues = cleanIdentities
    .filter(id => id.type === 'COOKIE')
    .map(id => id.value);
  if (cookieValues.length > 0) {
    const directVisitors = await prisma.visitor.findMany({
      where: { workspaceId, id: { in: cookieValues } },
      select: { id: true, canonicalId: true },
    });
    for (const visitor of directVisitors) {
      visitorIdSet.add(visitor.canonicalId ?? visitor.id);
    }
  }

  const visitorIds = Array.from(visitorIdSet);

  let canonicalVisitorId: string;

  if (visitorIds.length === 0) {
    // 1. Brand new anonymous/known visitor
    const newVisitor = await prisma.visitor.create({
      data: { workspaceId },
    });
    canonicalVisitorId = newVisitor.id;
  } else if (visitorIds.length === 1) {
    // 2. Exact match to a single visitor profile
    canonicalVisitorId = visitorIds[0];
  } else {
    // 3. MULTIPLE profiles matched! Need to merge/stitch graph.
    // Determine the oldest visitor profile as canonical
    const profiles = await prisma.visitor.findMany({
      where: { id: { in: visitorIds } },
      orderBy: { createdAt: 'asc' },
    });

    const canonicalProfile = profiles[0];
    canonicalVisitorId = canonicalProfile.id;

    const duplicateProfileIds = profiles.slice(1).map(p => p.id);

    // Merge duplicate visitor nodes into canonical Visitor
    await prisma.$transaction(async (tx) => {
      // Set canonicalId redirect pointer on duplicates
      await tx.visitor.updateMany({
        where: { id: { in: duplicateProfileIds } },
        data: { canonicalId: canonicalVisitorId },
      });

      // Move identity nodes from duplicates to canonical visitor, avoiding duplicate constraint violations
      for (const dupId of duplicateProfileIds) {
        const dupNodes = await tx.identityNode.findMany({
          where: { visitorId: dupId },
        });

        for (const node of dupNodes) {
          try {
            await tx.identityNode.update({
              where: { id: node.id },
              data: { visitorId: canonicalVisitorId },
            });
          } catch (err) {
            // Only a unique-constraint violation means the node already exists
            // on the canonical visitor; anything else (connection drop, etc.)
            // must abort the merge transaction, not silently delete the node.
            if (!isUniqueConstraintError(err)) throw err;
            await tx.identityNode.delete({
              where: { id: node.id },
            });
          }
        }

        // Merge LTV values or customer records if they exist
        const customerDup = await tx.customer.findUnique({
          where: { visitorId: dupId },
        });

        if (customerDup) {
          const customerCanonical = await tx.customer.findUnique({
            where: { visitorId: canonicalVisitorId },
          });

          if (customerCanonical) {
            // Combine LTV
            const mergedLtv = Number(customerCanonical.ltvUsd) + Number(customerDup.ltvUsd);
            await tx.customer.update({
              where: { id: customerCanonical.id },
              data: {
                ltvUsd: mergedLtv,
                email: customerCanonical.email || customerDup.email,
                name: customerCanonical.name || customerDup.name,
                phone: customerCanonical.phone || customerDup.phone,
              },
            });
            await tx.customer.delete({ where: { id: customerDup.id } });
          } else {
            // Link existing customer block to canonical visitor
            await tx.customer.update({
              where: { id: customerDup.id },
              data: { visitorId: canonicalVisitorId },
            });
          }
        }
      }
    });
  }

  // Insert any brand new identity inputs that aren't yet mapped to the canonical visitor
  await prisma.$transaction(async (tx) => {
    for (const identity of cleanIdentities) {
      const exists = await tx.identityNode.findUnique({
        where: {
          visitorId_type_value: {
            visitorId: canonicalVisitorId,
            type: identity.type,
            value: identity.value,
          },
        },
      });

      if (!exists) {
        await tx.identityNode.create({
          data: {
            visitorId: canonicalVisitorId,
            type: identity.type,
            value: identity.value,
          },
        }).catch((err) => {
          // Swallow duplicate key errors in high concurrent triggers, but
          // only those; real failures must surface, not silently drop the node.
          if (!isUniqueConstraintError(err)) throw err;
        });
      }
    }
  });

  return canonicalVisitorId;
}
