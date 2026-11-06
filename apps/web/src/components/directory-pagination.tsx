'use client';

import React from 'react';
import type { PaginationMetadata } from '@/lib/management-api';

export function DirectoryPagination({ pagination, onPageChange, onPageSizeChange }: {
  pagination: PaginationMetadata;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: 10 | 25 | 50) => void;
}) {
  const pages = Math.max(1, pagination.totalPages);
  const page = Math.min(Math.max(1, pagination.page), pages);
  const first = pagination.totalRecords === 0 ? 0 : (page - 1) * pagination.pageSize + 1;
  const last = Math.min(page * pagination.pageSize, pagination.totalRecords);
  const rangeStart = Math.max(1, Math.min(page - 2, pages - 4));
  const pageNumbers = Array.from({ length: Math.min(5, pages) }, (_, index) => rangeStart + index);

  return <nav className="directory-pagination" aria-label="Directory pagination">
    <span className="directory-pagination-count">Showing {first}–{last} of {pagination.totalRecords}</span>
    <label className="directory-page-size">Rows per page <select aria-label="Rows per page" value={pagination.pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value) as 10 | 25 | 50)}><option value="10">10</option><option value="25">25</option><option value="50">50</option></select></label>
    <div className="directory-page-controls">
      <button type="button" className="secondary-button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
      {pageNumbers.map((number) => <button type="button" key={number} aria-label={`Page ${number}`} aria-current={number === page ? 'page' : undefined} className={`directory-page-number${number === page ? ' is-current' : ''}`} onClick={() => onPageChange(number)}>{number}</button>)}
      <button type="button" className="secondary-button" disabled={page >= pages || pagination.totalRecords === 0} onClick={() => onPageChange(page + 1)}>Next</button>
    </div>
  </nav>;
}

