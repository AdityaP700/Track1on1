import { verifyToken, createClerkClient } from '@clerk/backend';
import { prisma, Prisma, Role } from 'track1on1-db';
import config from '../config.js';

/**
 * Clerk user -> workspace provisioning helpers.
 *
 * The `workspaceAuthGuard` middleware only guards `/api/workspaces` +
 * `/api/maintenance` and needs a `:workspaceId` to check membership. The
 * `/api/me/*` routes exist precisely to discover/create that workspace, so they
 * live outside the guard and verify the Clerk token themselves using the same
 * `verifyToken` + secret-key pattern. These helpers centralize that logic so the
 * verification stays identical to the guard.
 */

export interface AuthedUser {
  id: string;
  clerkId: string;
  email: string;
  name: string | null;
}

export interface WorkspaceForUser {
  id: string;
  slug: string;
  name: string;
  role: Role;
}

/** Verify a `Bearer` token and return the Clerk user id (`sub`), or null. */
export async function verifyClerkBearer(bearer: string | undefined): Promise<string | null> {
  if (!config.CLERK_SECRET_KEY || !bearer) return null;
  try {
    const claims = await verifyToken(bearer, { secretKey: config.CLERK_SECRET_KEY });
    return claims.sub ?? null;
  } catch {
    return null;
  }
}

/**
 * Fetch the user's email + name from Clerk server-side. The client never supplies
 * email (so it can't claim another user's), and the verified token doesn't carry
 * it. Returns nulls if the Clerk Backend API is unavailable.
 */
async function fetchClerkProfile(clerkId: string): Promise<{ email: string | null; name: string | null }> {
  if (!config.CLERK_SECRET_KEY) return { email: null, name: null };
  try {
    const clerk = createClerkClient({ secretKey: config.CLERK_SECRET_KEY });
    const user = await clerk.users.getUser(clerkId);
    const primary =
      user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId) ??
      user.emailAddresses[0];
    const name = [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || null;
    return { email: primary?.emailAddress ?? null, name };
  } catch {
    return { email: null, name: null };
  }
}

/**
 * Find or create the `User` row for a verified clerkId. On first sight we pull the
 * email/name from Clerk; if Clerk is briefly unreachable we fall back to a stable
 * synthetic address so provisioning still succeeds (`User.email` is unique + NOT
 * NULL). We only fill these on create — we don't overwrite on every request.
 */
export async function upsertUser(clerkId: string): Promise<AuthedUser> {
  const existing = await prisma.user.findUnique({ where: { clerkId } });
  if (existing) {
    return { id: existing.id, clerkId: existing.clerkId, email: existing.email, name: existing.name };
  }

  const profile = await fetchClerkProfile(clerkId);
  const email = profile.email ?? `${clerkId}@users.noreply.track1on1.io`;

  // Reconcile by email: a row with this email may already exist under a *different*
  // clerkId (e.g. the user re-signed up, or the Clerk instance was reset). Re-point
  // it to the new clerkId so they reclaim their existing workspaces, rather than
  // hitting a P2002 unique-email violation. Otherwise create fresh.
  try {
    const created = await prisma.user.upsert({
      where: { clerkId },
      update: {},
      create: { clerkId, email, name: profile.name },
    });
    return { id: created.id, clerkId: created.clerkId, email: created.email, name: created.name };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const reclaimed = await prisma.user.update({
        where: { email },
        data: { clerkId, name: profile.name ?? undefined },
      });
      return { id: reclaimed.id, clerkId: reclaimed.clerkId, email: reclaimed.email, name: reclaimed.name };
    }
    throw e;
  }
}

function baseSlug(seed: string): string {
  const s = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 32);
  return s || 'workspace';
}

function randomSuffix(): string {
  // 6 lowercase-alphanumeric chars; varies per call so two same-named users never
  // collide, and the P2002 retry covers the rare suffix clash.
  return Math.random().toString(36).slice(2, 8).padEnd(6, '0');
}

/**
 * Create a `Workspace` + an `OWNER` `Member` for the user in one atomic write,
 * retrying on a unique-slug violation (`slug @unique`). The slug always carries a
 * random suffix so it's collision-safe even for identical workspace names.
 */
export async function createWorkspaceForUser(
  userId: string,
  name: string,
  preferredSlugSeed?: string,
): Promise<WorkspaceForUser> {
  const base = baseSlug(preferredSlugSeed ?? name);
  for (let attempt = 0; attempt < 6; attempt++) {
    const slug = `${base}-${randomSuffix()}`;
    try {
      const ws = await prisma.workspace.create({
        data: {
          name,
          slug,
          members: { create: { userId, role: Role.OWNER } },
        },
        select: { id: true, slug: true, name: true },
      });
      return { id: ws.id, slug: ws.slug, name: ws.name, role: Role.OWNER };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        continue; // slug collision — try a fresh suffix
      }
      throw e;
    }
  }
  throw new Error('Could not allocate a unique workspace slug');
}

/** List the workspaces a user belongs to, oldest membership first. */
export async function listUserWorkspaces(userId: string): Promise<WorkspaceForUser[]> {
  const members = await prisma.member.findMany({
    where: { userId },
    select: { role: true, workspace: { select: { id: true, slug: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return members.map((m) => ({
    id: m.workspace.id,
    slug: m.workspace.slug,
    name: m.workspace.name,
    role: m.role,
  }));
}

/** Default workspace name for a freshly provisioned user. */
export function defaultWorkspaceName(user: AuthedUser): string {
  const label = user.name?.trim() || user.email.split('@')[0];
  return `${label}'s Workspace`;
}
