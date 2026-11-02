// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StudentModal } from './student-modal';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const existingStudent = {
  id: 'student-123', firstName: 'Maya', lastName: 'Patel', email: 'maya@example.com', phone: '+14255551234', status: 'ACTIVE' as const
};

function successfulResponse() {
  return { ok: true, json: async () => ({ data: { id: existingStudent.id } }) };
}

describe('StudentModal Add and Edit behavior', () => {
  it('validates Add Student fields, clears errors after correction, then submits', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(successfulResponse());
    vi.stubGlobal('fetch', fetchMock);
    const onSaved = vi.fn();
    render(<StudentModal student={null} onClose={vi.fn()} onSaved={onSaved} />);

    await user.type(screen.getByRole('textbox', { name: 'First name' }), '123');
    await user.tab();
    expect(screen.getByText(/Start with a letter/)).toBeTruthy();
    await user.type(screen.getByRole('textbox', { name: 'Last name' }), 'Patel');
    await user.type(screen.getByRole('textbox', { name: 'Email address' }), 'anjali@');
    await user.tab();
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
    await user.type(screen.getByRole('textbox', { name: 'Phone number' }), 'abc1234567');
    await user.tab();
    expect(screen.getByText(/Use digits with optional/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Add student' }));
    expect(fetchMock).not.toHaveBeenCalled();

    const firstName = screen.getByRole('textbox', { name: 'First name' });
    await user.clear(firstName);
    await user.type(firstName, 'Anjali');
    expect(screen.queryByText(/Start with a letter/)).toBeNull();
    const email = screen.getByRole('textbox', { name: 'Email address' });
    await user.clear(email);
    await user.type(email, 'anjali@example.com');
    const phone = screen.getByRole('textbox', { name: 'Phone number' });
    await user.clear(phone);
    await user.type(phone, '+1 4255551234');
    await user.click(screen.getByRole('button', { name: 'Add student' }));

    await screen.findByRole('status');
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/students$/), expect.objectContaining({ method: 'POST' }));
  });

  it('prefills Edit Student and saves changes through PATCH', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(successfulResponse());
    vi.stubGlobal('fetch', fetchMock);
    render(<StudentModal student={existingStudent} onClose={vi.fn()} onSaved={vi.fn()} />);

    expect(screen.getByRole('textbox', { name: 'First name' })).toHaveProperty('value', 'Maya');
    expect(screen.getByRole('textbox', { name: 'Email address' })).toHaveProperty('value', 'maya@example.com');
    const lastName = screen.getByRole('textbox', { name: 'Last name' });
    await user.clear(lastName);
    await user.type(lastName, '123');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText(/Start with a letter/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    await user.clear(lastName);
    await user.type(lastName, 'Patel');
    await user.clear(screen.getByRole('textbox', { name: 'First name' }));
    await user.type(screen.getByRole('textbox', { name: 'First name' }), 'Mary Jane');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByRole('status');
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:4000/api/v1/students/student-123', expect.objectContaining({ method: 'PATCH' }));
  });

  it('shows backend field errors without discarding entered values', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: { message: 'Validation failed', fields: { firstName: 'Name rejected by API.' } } })
    }));
    render(<StudentModal student={null} onClose={vi.fn()} onSaved={vi.fn()} />);
    await user.type(screen.getByRole('textbox', { name: 'First name' }), 'Anjali');
    await user.type(screen.getByRole('textbox', { name: 'Last name' }), 'Patel');
    await user.click(screen.getByRole('button', { name: 'Add student' }));
    await screen.findByText('Name rejected by API.');
    expect(screen.getByRole('textbox', { name: 'First name' })).toHaveProperty('value', 'Anjali');
  });

  it('prevents duplicate submissions while a request is pending', async () => {
    const user = userEvent.setup();
    let resolveRequest!: (value: unknown) => void;
    const fetchMock = vi.fn().mockReturnValue(new Promise((resolve) => { resolveRequest = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    render(<StudentModal student={null} onClose={vi.fn()} onSaved={vi.fn()} />);
    await user.type(screen.getByRole('textbox', { name: 'First name' }), 'Anjali');
    await user.type(screen.getByRole('textbox', { name: 'Last name' }), 'Patel');
    const submit = screen.getByRole('button', { name: 'Add student' });
    await user.click(submit);
    await waitFor(() => expect(submit).toHaveProperty('disabled', true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveRequest(successfulResponse());
  });
});
