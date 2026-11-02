import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ActivityOS — Provider Dashboard',
  description: 'Manage your dance school with ActivityOS.'
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
