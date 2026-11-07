import { ClassSessionAttendance } from '@/components/class-session-attendance';

export default async function ClassSessionAttendancePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClassSessionAttendance sessionId={id} />;
}
