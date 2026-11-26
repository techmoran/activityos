'use client';

import { useRef, useState } from 'react';
import React from 'react';
import { Check, LoaderCircle, Plus, Users, X } from 'lucide-react';
import { validateStudentInput } from '@activityos/student-validation';

import { StudentGuardians } from './families-management';
import { GuardianFields, guardianPayload, initialGuardianDraft } from './guardian-fields';
import { managementFetch } from '@/lib/management-api';
type Student = {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  status: 'ACTIVE' | 'INACTIVE';
};
type StudentValues = { firstName: string; lastName: string; email: string; phone: string };
type StudentFormErrors = Partial<Record<keyof StudentValues, string>>;

function displayError(error: unknown) {
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

export function StudentModal({ student, onClose, onSaved }: { student: Student | null; onClose: () => void; onSaved: () => void }) {
  const [values, setValues] = useState<StudentValues>({
    firstName: student?.firstName ?? '',
    lastName: student?.lastName ?? '',
    email: student?.email ?? '',
    phone: student?.phone ?? ''
  });
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>(student?.status ?? 'ACTIVE');
  const [touched, setTouched] = useState<Partial<Record<keyof StudentValues, boolean>>>({});
  const [fieldErrors, setFieldErrors] = useState<StudentFormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState(false);
  const submitLock = useRef(false);
  const [guardians, setGuardians] = useState<Array<{ id: number; draft: ReturnType<typeof initialGuardianDraft> }>>([]);
  const guardianKey = useRef(0);
  const [editingGuardians, setEditingGuardians] = useState(false);

  function validateField(field: keyof StudentValues, nextValues = values) {
    const errors = validateStudentInput(nextValues);
    return errors[field] ?? '';
  }

  function changeField(field: keyof StudentValues, value: string) {
    const nextValues = { ...values, [field]: value };
    setValues(nextValues);
    setFormError('');
    if (touched[field] || fieldErrors[field]) {
      const message = validateField(field, nextValues);
      setFieldErrors((current) => ({ ...current, [field]: message || undefined }));
    }
  }

  function blurField(field: keyof StudentValues) {
    setTouched((current) => ({ ...current, [field]: true }));
    const message = validateField(field);
    setFieldErrors((current) => ({ ...current, [field]: message || undefined }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = validateStudentInput(values) as StudentFormErrors;
    setTouched({ firstName: true, lastName: true, email: true, phone: true });
    setFieldErrors(errors);
    setFormError('');
    if (Object.keys(errors).length > 0 || submitLock.current) return;

    submitLock.current = true;
    setSubmitting(true);
    try {
      const response = await managementFetch(`/students${student ? `/${student.id}` : ''}`, {
        method: student ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...values,
          firstName: values.firstName.trim(),
          lastName: values.lastName.trim(),
          email: values.email.trim() || null,
          phone: values.phone.trim() || null,
          ...(student ? { status } : guardians.length ? { guardians: guardians.map(({ draft }) => guardianPayload(draft)) } : {})
        })
      });
      const body = await response.json();
      if (!response.ok) {
        setFieldErrors((body?.error?.fields ?? {}) as StudentFormErrors);
        throw new Error(body?.error?.message ?? `Could not ${student ? 'update' : 'add'} student.`);
      }
      setSuccess(true);
      window.setTimeout(onSaved, 500);
    } catch (error) {
      setFormError(displayError(error));
    } finally {
      setSubmitting(false);
      submitLock.current = false;
    }
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="student-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div className="modal-heading"><div className="modal-icon"><Users size={19} /></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div>
      <div className="modal-intro"><h2 id="modal-title">{student ? 'Edit student' : 'Add a student'}</h2><p>{student ? 'Update this student’s profile in your school directory.' : 'Add a student profile to your school directory.'}</p></div>
      {success ? <div className="success-message" role="status"><span><Check size={18} /></span><div><strong>Student {student ? 'updated' : 'added'}</strong><p>The dashboard is updating with the saved details.</p></div></div> : <form noValidate onSubmit={handleSubmit}>
        <div className="form-grid">
          <StudentField label="First name" value={values.firstName} required error={fieldErrors.firstName} onChange={(value) => changeField('firstName', value)} onBlur={() => blurField('firstName')} placeholder="e.g. Maya" />
          <StudentField label="Last name" value={values.lastName} required error={fieldErrors.lastName} onChange={(value) => changeField('lastName', value)} onBlur={() => blurField('lastName')} placeholder="e.g. Patel" />
        </div>
        <StudentField label="Email address" value={values.email} error={fieldErrors.email} onChange={(value) => changeField('email', value)} onBlur={() => blurField('email')} type="email" maxLength={254} placeholder="family@example.com" />
        <StudentField label="Phone number" value={values.phone} error={fieldErrors.phone} onChange={(value) => changeField('phone', value)} onBlur={() => blurField('phone')} type="tel" placeholder="(555) 000-0000" />
        {student && <label>Status<select aria-label="Student status" value={status} onChange={(event) => setStatus(event.target.value as 'ACTIVE' | 'INACTIVE')}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label>}
        {!student && <section className="family-editor" aria-label="Parents and guardians">
          <div className="identity-panel-heading"><h3>Parents &amp; Guardians</h3>
            <button type="button" className="secondary-button" onClick={() => {
              const id = guardianKey.current++;
              setGuardians(rows => [...rows, { id, draft: initialGuardianDraft() }]);
            }}>Add guardian</button></div>
          {guardians.map(({ id, draft }) => <fieldset key={id} className="family-editor">
            <legend>Guardian</legend>
            <GuardianFields draft={draft} onChange={patch => setGuardians(rows => rows.map(item => item.id === id ? { ...item, draft: { ...item.draft, ...patch } } : item))} />
            <button type="button" className="secondary-button" onClick={() => setGuardians(rows => rows.filter(item => item.id !== id))}>Remove guardian</button>
          </fieldset>)}
        </section>}
        {formError && <div className="form-error" role="alert">{formError}</div>}
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={submitting}>Cancel</button><button type="submit" className="primary-button" disabled={submitting}>{submitting ? <><LoaderCircle className="spin" size={16} /> Saving…</> : <>{student ? <Check size={16} /> : <Plus size={16} />} {student ? 'Save changes' : 'Add student'}</>}</button></div>
      </form>}
      {student && !success && <details className="family-editor" onToggle={event => setEditingGuardians(event.currentTarget.open)}>
        <summary>Parents &amp; Guardians</summary>
        {editingGuardians && <StudentGuardians studentId={student.id} />}
      </details>}
    </section>
  </div>;
}

function StudentField({ label, value, required = false, error, onChange, onBlur, type = 'text', maxLength, placeholder }: {
  label: string; value: string; required?: boolean; error?: string; onChange: (value: string) => void; onBlur: () => void;
  type?: string; maxLength?: number; placeholder: string;
}) {
  const errorId = `${label.toLowerCase().replaceAll(' ', '-')}-error`;
  return <label>{label}{required ? <span> *</span> : <small>OPTIONAL</small>}
    <input aria-label={label} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} required={required} type={type} maxLength={maxLength} value={value} onChange={(event) => onChange(event.target.value)} onBlur={onBlur} placeholder={placeholder} />
    {error && <small className="field-error" id={errorId} role="alert">{error}</small>}
  </label>;
}
