import { SignIn } from '@clerk/nextjs';

export default function SignInPage() {
  return <main className="identity-screen">{process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY
    ? <SignIn signUpUrl="/sign-up" fallbackRedirectUrl="/" />
    : <section className="panel identity-panel"><h1>ActivityOS sign-in</h1><p>Clerk configuration is required before signing in.</p></section>}
  </main>;
}
