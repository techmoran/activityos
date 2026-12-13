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

it('allows the staff invitation landing page to retain its fragment while keeping instructor and settings pages protected',async()=>{vi.stubEnv('CLERK_SECRET_KEY','fixture');vi.stubEnv('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY','fixture');const response=await proxy(new NextRequest('http://localhost:3000/staff/invite'),{} as NextFetchEvent);expect(response?.headers.get('x-middleware-next')).toBe('1');expect(middleware).not.toHaveBeenCalled();middleware.mockResolvedValue(NextResponse.next());await proxy(new NextRequest('http://localhost:3000/instructor'),{} as NextFetchEvent);await proxy(new NextRequest('http://localhost:3000/settings/users'),{} as NextFetchEvent);expect(middleware).toHaveBeenCalledTimes(2)});

for (const document of ['terms','privacy']) {
  it(`serves the public pilot ${document} notice without invoking authentication`, async () => {
    vi.stubEnv('CLERK_SECRET_KEY', 'fixture');
    vi.stubEnv('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', 'fixture');
    const response = await proxy(new NextRequest(`https://uat.example.test/pilot/${document}`), {} as NextFetchEvent);
    expect(response?.headers.get('x-middleware-next')).toBe('1');
    expect(middleware).not.toHaveBeenCalled();
  });
}
it('does not expose other pilot or application paths through the notice exception', async () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'fixture'); vi.stubEnv('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', 'fixture');
  middleware.mockResolvedValue(NextResponse.next());
  for (const path of ['/pilot/admin','/pilot/terms/private','/students','/settings']) await proxy(new NextRequest(`https://uat.example.test${path}`), {} as NextFetchEvent);
  expect(middleware).toHaveBeenCalledTimes(4);
});
