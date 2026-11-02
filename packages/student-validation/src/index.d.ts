export type StudentFieldValues = {
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
};

export function normalizeStudentName(value: string): string;
export function validateStudentName(value: unknown): string;
export function normalizeStudentEmail(value: string | null | undefined): string | null | undefined;
export function validateStudentEmail(value: unknown): string;
export function normalizeStudentPhone(value: string | null | undefined): string | null | undefined;
export function validateStudentPhone(value: unknown): string;
export function normalizeStudentInput<T extends StudentFieldValues>(value: T): T;
export function validateStudentInput(value: StudentFieldValues): Partial<Record<keyof StudentFieldValues, string>>;
