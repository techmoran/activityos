// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { GuardianFields, guardianPayload, initialGuardianDraft } from './guardian-fields';

afterEach(cleanup);

it('defaults parent portal login on and requires an email for an enabled guardian', () => {
  const draft = { ...initialGuardianDraft(), firstName: 'Jamie', lastName: 'Parent', relationship: 'Parent' };
  render(<GuardianFields draft={draft} onChange={() => undefined} />);
  expect((screen.getByRole('checkbox', { name: /allow parent portal login/i }) as HTMLInputElement).checked).toBe(true);
  expect(() => guardianPayload(draft)).toThrow(/email is required/i);
  expect(guardianPayload({ ...draft, loginEnabled: false })).toMatchObject({ loginEnabled: false, email: null });
});

it('builds a link to the selected guardian without overwriting contact details', () => {
  const draft = { ...initialGuardianDraft(), mode: 'existing' as const, relationship: 'Parent' };
  expect(() => guardianPayload(draft)).toThrow(/choose an existing guardian/i);
  const contact = { id: 'guardian-id', firstName: 'Jamie', lastName: 'Parent', email: 'parent@example.test', phone: null };
  expect(guardianPayload({ ...draft, existing: contact })).toEqual({
    guardianId: contact.id, relationship: 'Parent', loginEnabled: true, primaryContact: false
  });
});
