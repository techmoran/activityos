import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';

const protect = clerkMiddleware(async auth => { await auth.protect(); });

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  if (/^\/pilot\/(terms|privacy)$/.test(request.nextUrl.pathname)) return NextResponse.next();
  if (process.env.NODE_ENV === 'development' && process.env.ACTIVITYOS_LOCAL_POLICIES === 'true' &&
      request.nextUrl.origin === 'http://localhost:3000' && /^\/dev-policies\/(terms|privacy)$/.test(request.nextUrl.pathname)) return NextResponse.next();
  if (request.nextUrl.pathname === '/staff/invite' || request.nextUrl.pathname === '/family/invite' || /^\/sign-(in|up)(\/|$)/.test(request.nextUrl.pathname)) return NextResponse.next();
  if (process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) return protect(request, event);
  return NextResponse.redirect(new URL('/sign-in', request.url));
}

export const config = {
  matcher: ['/((?!_next|.*\\.(?:ico|svg|png|jpg|jpeg|webp|css|js|woff2)$).*)']
};
