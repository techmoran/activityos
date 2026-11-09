// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { ManagementShell } from './management-shell';

afterEach(cleanup);

describe('ManagementShell student navigation', () => {
  it('places Attendance after Class Sessions and highlights it', () => {
    render(<ManagementShell active="attendance" title="Attendance"><div>Workspace</div></ManagementShell>);
    const link = screen.getByRole('link', { name: 'Attendance' });
    expect(link.getAttribute('href')).toBe('/attendance'); expect(link.className).toContain('active');
    expect(link.previousElementSibling?.textContent).toBe('Class Sessions');
  });
  it('links to the Students route and highlights it for the directory and student profiles', () => {
    const { rerender } = render(<ManagementShell active="students" title="Students"><div>Student directory</div></ManagementShell>);
    const studentsLink = screen.getByRole('link', { name: 'Students' });
    expect(studentsLink.getAttribute('href')).toBe('/students');
    expect(studentsLink.className).toContain('active');
    expect(screen.getByRole('link', { name: 'Overview' }).getAttribute('href')).toBe('/');

    rerender(<ManagementShell active="students" title="Student details"><div>Student profile</div></ManagementShell>);
    expect(screen.getByRole('link', { name: 'Students' }).className).toContain('active');
  });
});
