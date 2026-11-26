import { ClerkProvider } from '@clerk/nextjs';
import { WorkspaceSession } from '@/components/workspace-session';
import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ActivityOS — Provider Dashboard',
  description: 'Manage your dance school with ActivityOS.'
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const configured = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY;
  return <html lang="en"><body>{configured
    ? <ClerkProvider signInUrl="/sign-in" signUpUrl="/sign-up" afterSignOutUrl="/sign-in" appearance={{ variables: { colorPrimary: '#7654d8' } }}>
      <WorkspaceSession>{children}</WorkspaceSession>
    </ClerkProvider>
    : children}
  </body></html>;
}
