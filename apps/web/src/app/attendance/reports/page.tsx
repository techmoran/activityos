import { redirect } from 'next/navigation';
import { preserveQuery } from '@/lib/preserve-query';
export default async function Page({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
  redirect(preserveQuery('/reporting/attendance', await searchParams));
}
