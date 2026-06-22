import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';

// Protect all routes except public API, webhooks, and static files
const isPublicRoute = createRouteMatcher([
  '/api/public(.*)', 
  '/api/webhooks(.*)',
  '/sign-in(.*)', 
  '/sign-up(.*)'
]);

const protectedMiddleware = clerkMiddleware(async (auth, request) => {
  if (!isPublicRoute(request)) {
    const { userId } = await auth();

    if (!userId) {
      return NextResponse.redirect(new URL('/sign-in', request.url));
    }
  }
});

function devMiddleware() {
  return NextResponse.next();
}

export default process.env.NODE_ENV === 'development' ? devMiddleware : protectedMiddleware;

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)',
  ],
};
