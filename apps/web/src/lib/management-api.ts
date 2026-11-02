const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export class ApiError extends Error {
  fields?: Record<string, string>;
  constructor(message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.fields = fields;
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, { cache: 'no-store', ...init });
  const body = await response.json();
  if (!response.ok) throw new ApiError(body?.error?.message ?? 'The request could not be completed.', body?.error?.fields);
  return body.data as T;
}

export function jsonBody(value: unknown): RequestInit {
  return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) };
}

export type Instructor = {
  id: string; firstName: string; lastName: string; email: string | null; phone: string | null;
  status: 'ACTIVE' | 'INACTIVE'; classGroups: { id: string; name: string; status?: string; capacity?: number; activeEnrollmentCount?: number }[];
};

export type Schedule = { id: string; dayOfWeek: number; startTime: string; endTime: string; archivedAt?: string | null };

export type ClassGroup = {
  id: string; name: string; description: string | null; capacity: number; status: 'ACTIVE' | 'INACTIVE'; instructorId: string;
  instructor: Instructor; organization: { timezone: string }; recurringSchedules: Schedule[]; archivedSchedules: Schedule[];
  activeEnrollmentCount: number; remainingCapacity: number; isFull: boolean;
};
