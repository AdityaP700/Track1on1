import { prisma } from 'track1on1-db';

export interface IdentityInput {
  type: 'COOKIE' | 'FINGERPRINT' | 'EMAIL' | 'STRIPE_CUST_ID' | 'IG_USERNAME' | 'X_USERNAME' | 'LI_USERNAME' | 'PHONE';
  value: string;
}

/**
 * Resolves multiple input identifiers to a single canonical Visitor ID.
 * Performs graph stitching if separate Visitor profiles are linked together by a new identifier.
 */
export async function resolveIdentity(workspaceId: string, identities: IdentityInput[]): Promise<string> {
  const cleanIdentities = identities.filter(id => id.value.trim() !== '');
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

  const visitorIds = Array.from(new Set(matchedNodes.map(node => node.visitorId)));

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
            // Already exists on canonical, delete duplicate node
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
        }).catch(() => {
          // Swallow duplicate key errors in high concurrent triggers
        });
      }
    }
  });

  return canonicalVisitorId;
}
