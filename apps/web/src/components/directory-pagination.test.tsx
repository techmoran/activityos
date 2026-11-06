// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DirectoryPagination } from './directory-pagination';

afterEach(cleanup);

describe('DirectoryPagination', () => {
  it('shows page ranges, page sizes and page navigation', () => {
    const onPageChange = vi.fn();
    const onPageSizeChange = vi.fn();
    render(<DirectoryPagination pagination={{ page: 2, pageSize: 25, totalRecords: 67, totalPages: 3 }} onPageChange={onPageChange} onPageSizeChange={onPageSizeChange} />);
    expect(screen.getByText('Showing 26–50 of 67')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Rows per page' }), { target: { value: '10' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Rows per page' }), { target: { value: '25' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Rows per page' }), { target: { value: '50' } });
    expect(onPageChange).toHaveBeenNthCalledWith(1, 1);
    expect(onPageChange).toHaveBeenNthCalledWith(2, 3);
    expect(onPageSizeChange).toHaveBeenNthCalledWith(1, 10);
    expect(onPageSizeChange).toHaveBeenNthCalledWith(2, 25);
    expect(onPageSizeChange).toHaveBeenNthCalledWith(3, 50);
  });

  it('handles empty and one-page results with unavailable controls disabled', () => {
    const { rerender } = render(<DirectoryPagination pagination={{ page: 1, pageSize: 25, totalRecords: 0, totalPages: 0 }} onPageChange={vi.fn()} onPageSizeChange={vi.fn()} />);
    expect(screen.getByText('Showing 0–0 of 0')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Next' })).toHaveProperty('disabled', true);
    rerender(<DirectoryPagination pagination={{ page: 1, pageSize: 10, totalRecords: 4, totalPages: 1 }} onPageChange={vi.fn()} onPageSizeChange={vi.fn()} />);
    expect(screen.getByText('Showing 1–4 of 4')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next' })).toHaveProperty('disabled', true);
  });
});
