import { SignIn } from '@clerk/nextjs';

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const invitation = (await searchParams).next === 'family-invite';
  return <main className="identity-screen">{process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY
    ? <SignIn signUpUrl={invitation ? '/sign-up?next=family-invite' : '/sign-up'} fallbackRedirectUrl="/"
        forceRedirectUrl={invitation ? '/family/invite' : undefined} />
    : <section className="panel identity-panel"><h1>ActivityOS sign-in</h1><p>Clerk configuration is required before signing in.</p></section>}
  </main>;
}
