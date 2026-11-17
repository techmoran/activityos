// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { AttendanceEntry } from './attendance-entry';
vi.mock('./attendance-matrix',()=>({AttendanceMatrixPage:()=> <div>Matrix</div>}));
vi.mock('./attendance-workspace',()=>({AttendanceWorkspace:()=> <div>Queue</div>}));
afterEach(cleanup);
it('opens reporting by default and preserves legacy operational filter deep links',()=>{
  window.history.replaceState({},'','/attendance'); const {unmount}=render(<AttendanceEntry/>);expect(screen.getByText('Matrix')).toBeTruthy();unmount();
  window.history.replaceState({},'','/attendance?fromDate=2024-01-01&attention=NEEDS_ATTENTION');render(<AttendanceEntry/>);expect(screen.getByText('Queue')).toBeTruthy();
});
