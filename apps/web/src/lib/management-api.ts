const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

type RequestIdentity = { getToken: () => Promise<string | null>; organizationId?: string };
let requestIdentity: RequestIdentity | undefined;

export function setApiIdentity(identity: RequestIdentity) {
  requestIdentity = identity;
  return () => { if (requestIdentity === identity) requestIdentity = undefined; };
}

export async function managementFetch(path: string, init?: RequestInit) {
  const identity = requestIdentity;
  if (!identity) return fetch(`${API_URL}${path}`, { cache: 'no-store', ...init });
  const token = await identity.getToken();
  if (!token || identity !== requestIdentity) throw new ApiError('Your session or workspace changed. Reload and try again.', undefined, 401);
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (identity.organizationId) headers.set('X-ActivityOS-Organization', identity.organizationId);
  else headers.delete('X-ActivityOS-Organization');
  return fetch(`${API_URL}${path}`, { ...init, cache: 'no-store', headers });
}

export class ApiError extends Error {
  fields?: Record<string, string>;
  status?: number;
  constructor(message: string, fields?: Record<string, string>, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.fields = fields;
    this.status = status;
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await managementFetch(path, init);
  const body = await response.json();
  if (!response.ok) throw new ApiError(body?.error?.message ?? 'The request could not be completed.', body?.error?.fields, response.status);
  return body.data as T;
}

export type PaginationMetadata = { page: number; pageSize: number; totalRecords: number; totalPages: number };
export type PaginatedResult<T> = { data: T[]; pagination: PaginationMetadata; asOf?: string; emptyReason?:string };

export async function apiRequestPaginated<T>(path: string, init?: RequestInit): Promise<PaginatedResult<T>> {
  const response = await managementFetch(path, init);
  const body = await response.json();
  if (!response.ok) throw new ApiError(body?.error?.message ?? 'The request could not be completed.', body?.error?.fields, response.status);
  const data = Array.isArray(body?.data) ? body.data as T[] : [];
  const pagination = body?.pagination as PaginationMetadata | undefined;
  return {
    data,
    ...(typeof body?.emptyReason === 'string' ? {emptyReason:body.emptyReason} : {}),
    ...(typeof body?.asOf === 'string' ? { asOf: body.asOf } : {}),
    pagination: pagination ?? { page: 1, pageSize: 25, totalRecords: data.length, totalPages: data.length ? 1 : 0 },
  };
}

export function jsonBody(value: unknown): RequestInit {
  return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) };
}

export type Instructor = {
  id: string; firstName: string; lastName: string; email: string | null; phone: string | null;
  status: 'ACTIVE' | 'INACTIVE'; classGroups: { id: string; name: string; status?: string; capacity?: number; activeEnrollmentCount?: number }[];
};

export type Schedule = { id: string; dayOfWeek: number; startTime: string; endTime: string; archivedAt?: string | null };

export type RecurringScheduleVersion = {
  id: string;
  scheduleId: string;
  organizationId: string;
  classGroupId: string;
  timezoneVersionId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  anchorLocalDate: string;
  anchorProvenance: 'MIGRATION_INFERRED' | 'PROVIDER_CONFIRMED';
  provenance: 'MIGRATION_BASELINE' | 'PROVIDER_CREATED';
  frequency: 'WEEKLY' | 'MONTHLY';
  interval: number;
  pattern: 'WEEKLY_DAYS' | 'MONTHLY_DAY_OF_MONTH' | 'MONTHLY_NTH_WEEKDAY' | 'MONTHLY_LAST_WEEKDAY' | 'MONTHLY_LAST_DAY';
  dayOfMonth: number | null;
  ordinal: number | null;
  weekday: number | null;
  startTime: string;
  endTime: string;
  ambiguousTimeResolution: 'EARLIER' | 'LATER';
  createdAt: string;
  weekdays: number[];
};

export type RecurringSchedulePause = {
  id: string;
  organizationId: string;
  scheduleId: string;
  classGroupId: string;
  startsOn: string;
  endsBefore: string | null;
  cancelledAt: string | null;
  status: 'CANCELLED' | 'ENDED' | 'ACTIVE' | 'UPCOMING';
  createdAt: string;
};

export type ClassGroupInstructorAssignment = {
  id: string;
  organizationId: string;
  classGroupId: string;
  instructorId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  provenance: 'MIGRATION_BASELINE' | 'PROVIDER_CREATED';
  createdAt: string;
  status: 'CURRENT' | 'UPCOMING' | 'ENDED';
  instructor: Pick<Instructor, 'id' | 'firstName' | 'lastName' | 'email' | 'status'>;
};

export type ClassGroup = {
  id: string; name: string; description: string | null; capacity: number; status: 'ACTIVE' | 'INACTIVE'; instructorId: string;
  instructor: Instructor; organization: { timezone: string }; recurringSchedules: Schedule[]; archivedSchedules: Schedule[];
  activeEnrollmentCount: number; remainingCapacity: number; isFull: boolean;
};

/** Account-scoped portal requests carry a session token without an admin workspace header. */
export async function accountApiRequest<T>(getToken: () => Promise<string | null>, path: string, init?: RequestInit): Promise<T> {
  const token = await getToken();
  if (!token) throw new ApiError('Sign in to continue.', undefined, 401);
  const headers = new Headers(init?.headers);
  headers.delete('X-ActivityOS-Organization');
  headers.set('Authorization', 'Bearer ' + token);
  const response = await fetch(API_URL + path, { ...init, cache: 'no-store', headers });
  const body = await response.json();
  if (!response.ok) throw new ApiError(body?.error?.message ?? 'The request could not be completed.', body?.error?.fields, response.status);
  return body.data as T;
}
