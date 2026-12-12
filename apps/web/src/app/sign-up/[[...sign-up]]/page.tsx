import { SignUp } from '@clerk/nextjs';
import { redirect } from 'next/navigation';

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next=(await searchParams).next;const invitation=next==='family-invite',staff=next==='staff-invite';const target=staff?'/staff/invite':invitation?'/family/invite':undefined;
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || !process.env.CLERK_SECRET_KEY) redirect('/sign-in');
  return <main className="identity-screen"><SignUp signInUrl={staff?'/sign-in?next=staff-invite':invitation ? '/sign-in?next=family-invite' : '/sign-in'} fallbackRedirectUrl="/"
    forceRedirectUrl={target} /></main>;
}
