import { notFound } from 'next/navigation';

const documents = {
  terms: {
    title: 'Development Terms of Service',
    version: 'local-terms-v1',
    body: 'This local build is for testing ActivityOS registration and workspace behavior. Use synthetic organization and student information. Acknowledging this page records a test acknowledgment in the local database.'
  },
  privacy: {
    title: 'Development Privacy Notice',
    version: 'local-privacy-v1',
    body: 'ActivityOS uses Clerk for sign-in. The local database stores the organization details you enter, your owner membership, and the acknowledgment date and version. Use synthetic business information while testing registration.'
  }
} as const;

export default async function DevelopmentPolicy({ params }: { params: Promise<{ document: string }> }) {
  const { document } = await params;
  if (process.env.NODE_ENV !== 'development' || process.env.ACTIVITYOS_LOCAL_POLICIES !== 'true' ||
      (document !== 'terms' && document !== 'privacy')) notFound();
  const policy = documents[document];
  return <main className="identity-screen"><article className="panel identity-panel">
    <h1>{policy.title}</h1>
    <p><strong>Local testing only · {policy.version}</strong></p>
    <p>{policy.body}</p>
  </article></main>;
}
