// @vitest-environment jsdom
import React from 'react';
import {afterEach,it,expect,vi} from 'vitest';
import {render,screen,cleanup} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {NotificationToggleCard} from './notification-toggle-card';
afterEach(cleanup);
it('supports keyboard activation and announces the saved switch state',async()=>{const toggle=vi.fn();render(<NotificationToggleCard title="Booking emails" description="Send booking updates." enabled onToggle={toggle}/>);const control=screen.getByRole('switch',{name:'Booking emails'});expect(control.getAttribute('aria-checked')).toBe('true');const user=userEvent.setup();await user.tab();expect(document.activeElement).toBe(control);await user.keyboard(' ');await user.keyboard('{Enter}');expect(toggle).toHaveBeenCalledTimes(2);});
it('prevents repeated submissions while saving and exposes delivery blockers',async()=>{const toggle=vi.fn();render(<NotificationToggleCard title="Booking emails" description="Send updates." enabled={false} disabled onToggle={toggle} notice="Email delivery unavailable."/>);await userEvent.click(screen.getByRole('switch'));expect(toggle).not.toHaveBeenCalled();expect(screen.getByText('Email delivery unavailable.')).toBeTruthy();});
