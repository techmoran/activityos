import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse, type NextFetchEvent } from 'next/server';
import proxy from './proxy';

const { middleware } = vi.hoisted(() => ({ middleware: vi.fn() }));
vi.mock('@clerk/nextjs/server', () => ({ clerkMiddleware: () => middleware }));

afterEach(() => {
  middleware.mockReset();
  vi.unstubAllEnvs();
});

it('preserves the absolute Clerk rewrite and authentication headers', async () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'fixture');
  vi.stubEnv('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', 'fixture');
  const request = new NextRequest('http://localhost:3000/students?view=all');
  const response = NextResponse.rewrite(request.url, { request: { headers: new Headers({ 'x-clerk-auth-status': 'signed-in' }) } });
  middleware.mockResolvedValue(response);
  const result = await proxy(request, {} as NextFetchEvent);
  expect(result?.headers.get('x-middleware-rewrite')).toBe(request.url);
  expect(result?.headers.get('x-middleware-request-x-clerk-auth-status')).toBe('signed-in');
});
