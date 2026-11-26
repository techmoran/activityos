import { SignUp } from '@clerk/nextjs';
import { redirect } from 'next/navigation';

export default function SignUpPage() {
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || !process.env.CLERK_SECRET_KEY) redirect('/sign-in');
  return <main className="identity-screen"><SignUp signInUrl="/sign-in" fallbackRedirectUrl="/" /></main>;
}
