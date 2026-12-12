import { SignIn } from '@clerk/nextjs';

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next=(await searchParams).next;const invitation=next==='family-invite',staff=next==='staff-invite';const target=staff?'/staff/invite':invitation?'/family/invite':undefined;
  return <main className="identity-screen">{process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY
    ? <SignIn signUpUrl={staff?'/sign-up?next=staff-invite':invitation ? '/sign-up?next=family-invite' : '/sign-up'} fallbackRedirectUrl="/"
        forceRedirectUrl={target} />
    : <section className="panel identity-panel"><h1>ActivityOS sign-in</h1><p>Clerk configuration is required before signing in.</p></section>}
  </main>;
}
