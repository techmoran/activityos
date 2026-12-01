import {FamiliesManagement} from '@/components/families-management';
export default async function Page({searchParams}: {searchParams: Promise<{invitation?: string}>}) {
  return <FamiliesManagement invitation={(await searchParams).invitation === 'OPEN' ? 'OPEN' : undefined}/>;
}
