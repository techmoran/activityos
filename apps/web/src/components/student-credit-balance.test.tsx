// @vitest-environment jsdom
import React from 'react';
import {afterEach,it,expect,vi} from 'vitest';
import {render,screen,cleanup} from '@testing-library/react';
import {StudentCreditBalance} from './student-credit-balance';
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
it('shows signed debt and explains that future earned credits offset it',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({data:{studentId:'s1',organizationId:'o1',asOf:'2030-01-01T00:00:00Z',totalIssued:1,totalExpired:0,totalRevoked:0,availableQuantity:-1,expiryPostingPendingCount:0,totalAccountDebits:1,totalDebtOffsets:0,outstandingDebt:1}}))));render(<StudentCreditBalance studentId="s1"/>);await screen.findByText(/Outstanding make-up debt: −1/);expect(screen.getAllByText('-1').length).toBeGreaterThan(0);expect(screen.getByText(/Future earned credits offset this balance/)).toBeTruthy();});
