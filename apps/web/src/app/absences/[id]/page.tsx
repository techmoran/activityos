import { AbsenceManagement } from '@/components/absence-management';
export default async function AbsenceDetailPage({params}:{params:Promise<{id:string}>}){const {id}=await params;return <AbsenceManagement requestId={id}/>;}
