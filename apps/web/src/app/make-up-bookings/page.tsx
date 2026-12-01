import { redirect } from 'next/navigation';
import { MakeUpLifecyclePage } from '@/components/make-up-lifecycle';
import { preserveQuery } from '@/lib/preserve-query';
export default async function Page({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
  const query = await searchParams;
  if (query.destinationSessionId || query.absenceId || query.workflow === 'lifecycle') return <MakeUpLifecyclePage/>;
  redirect(preserveQuery('/make-ups', query));
}
