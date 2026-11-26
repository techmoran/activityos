import { SignUp } from '@clerk/nextjs';
import { redirect } from 'next/navigation';

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const invitation = (await searchParams).next === 'family-invite';
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || !process.env.CLERK_SECRET_KEY) redirect('/sign-in');
  return <main className="identity-screen"><SignUp signInUrl={invitation ? '/sign-in?next=family-invite' : '/sign-in'} fallbackRedirectUrl="/"
    forceRedirectUrl={invitation ? '/family/invite' : undefined} /></main>;
}
