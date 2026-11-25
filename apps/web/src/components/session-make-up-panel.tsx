'use client';

import React, { useId } from 'react';

export function SessionMakeUpPanel({ checked, disabled, onChange }: { checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  const id = useId();
  return <section className="panel session-make-up-panel" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>Make-up Bookings</h3>
    <label className="scheduling-checkbox"><input type="checkbox" checked={checked} disabled={disabled} aria-describedby={`${id}-help`} onChange={event => onChange(event.target.checked)} /><span>Accept make-up bookings</span></label>
    <p id={`${id}-help`}>Allow eligible students to use a make-up credit for this session. This setting applies to this session only.</p>
  </section>;
}
