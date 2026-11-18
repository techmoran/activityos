'use client';

import { createPortal } from 'react-dom';
import React, { useEffect, useId, useRef, useState } from 'react';
import { suggestionPlacement } from './suggestion-placement';
import type { PaginatedResult } from '@/lib/management-api';

export type EntityOptionsLoader<T> = (search: string, page: number, signal: AbortSignal) => Promise<PaginatedResult<T>>;

/** Controlled identity, editable display text. Only an explicit option selection yields an ID. */
export function EntityAutocomplete<T extends { id: string }>({
  label, placeholder, value, onChange, getLabel, loadOptions, required = false, disabled = false, error, fieldName, invalidSelectionMessage = 'Select an option from the suggestions.', preserveSelectionWhileEditing = false, pendingSelectionId,
}: {
  label: string; placeholder?: string; value: T | null; onChange: (value: T | null) => void;
  getLabel: (value: T) => string; loadOptions: EntityOptionsLoader<T>;
  required?: boolean; disabled?: boolean; error?: string; fieldName?: string; invalidSelectionMessage?: string;
  preserveSelectionWhileEditing?: boolean; pendingSelectionId?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [touched, setTouched] = useState(false);
  const [placement, setPlacement] = useState<ReturnType<typeof suggestionPlacement> | null>(null);
  const keyboardBrowse = useRef(false);
  const generation = useRef(0);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const editOrigin = useRef<string | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const identity = value?.id ?? pendingSelectionId ?? null;
  const draftVisible = editing && identity === editOrigin.current;
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [items, setItems] = useState<T[]>([]);
  const [pagination, setPagination] = useState<PaginatedResult<T>['pagination'] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [active, setActive] = useState(-1);
  const search = draftVisible ? draft : '';
  const portalHost = open && typeof document !== 'undefined' ? root.current?.closest('dialog, [role="dialog"]') ?? document.body : null;
  const expanded = open && !disabled;
  const displayedError = error || (!preserveSelectionWhileEditing && touched && !value && draft.trim() ? invalidSelectionMessage : '');

  useEffect(() => {
    if (!expanded) return;
    const controller = new AbortController();
    const request = ++generation.current;
    const timer = window.setTimeout(() => {
      setLoading(true); setLoadError('');
      loadOptions(search.trim(), page, controller.signal).then((result) => {
        if (controller.signal.aborted || generation.current !== request) return;
        // Keep rendering bounded even if a future loader violates its page contract.
        setItems(result.data.slice(0, 25)); setPagination(result.pagination);
        setActive(keyboardBrowse.current && result.data.length ? 0 : -1);
      }).catch((cause: unknown) => {
        if (!controller.signal.aborted && generation.current === request) {
          setItems([]); setPagination(null); setLoadError(cause instanceof Error ? cause.message : 'Could not load suggestions.');
        }
      }).finally(() => { if (!controller.signal.aborted && generation.current === request) setLoading(false); });
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [expanded, search, page, loadOptions, revision]);

  useEffect(() => {
    if (!expanded) return;
    let live = true;
    const dialog = input.current?.closest('dialog, [role="dialog"]');
    const update = () => {
      if (!live || !input.current) return;
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0, left = viewport?.offsetLeft ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight), right = left + (viewport?.width ?? window.innerWidth);
      const measuredBox = dialog?.getBoundingClientRect();
      const box = measuredBox?.height ? measuredBox : undefined;
      const form = input.current.closest('form');
      const measuredFooter = (form?.querySelector('.modal-actions') ?? dialog?.querySelector('.modal-actions') ?? form?.querySelector('button[type="submit"]'))?.getBoundingClientRect();
      const footer = measuredFooter?.height ? measuredFooter : undefined;
      const header = dialog?.querySelector('.modal-heading')?.getBoundingClientRect();
      const next = suggestionPlacement(input.current.getBoundingClientRect(), {
        top: Math.max(top + 8, (box?.top ?? top) + 8, (header?.bottom ?? top) + 6),
        bottom: Math.min(bottom - 8, (box?.bottom ?? bottom) - 8, (footer?.top ?? bottom) - 8),
        left: Math.max(left + 8, (box?.left ?? left) + 8), right: Math.min(right - 8, (box?.right ?? right) - 8)
      });
      const container = layer.current?.getBoundingClientRect();
      const scaleX = layer.current?.offsetWidth ? container!.width / layer.current.offsetWidth : 1;
      const scaleY = layer.current?.offsetHeight ? container!.height / layer.current.offsetHeight : 1;
      const local = { ...next, top: (next.top - (container?.top ?? 0)) / scaleY, left: (next.left - (container?.left ?? 0)) / scaleX, width: next.width / scaleX, maxHeight: next.maxHeight / scaleY };
      setPlacement((previous) => JSON.stringify(previous) === JSON.stringify(local) ? previous : local);
    };
    const frame = window.requestAnimationFrame(update);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    if (input.current) observer?.observe(input.current);
    if (dialog) { observer?.observe(dialog); dialog.getAnimations?.().forEach((animation) => { void animation.finished.then(update, () => undefined); }); }
    window.addEventListener('resize', update);
    document.addEventListener('scroll', update, true);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node) && !popup.current?.contains(event.target as Node)) { setTouched(true); dismiss(); } };
    document.addEventListener('pointerdown', outside);
    return () => {
      live = false; window.cancelAnimationFrame(frame); observer?.disconnect();
      window.removeEventListener('resize', update); document.removeEventListener('scroll', update, true);
      window.visualViewport?.removeEventListener('resize', update); window.visualViewport?.removeEventListener('scroll', update);
      document.removeEventListener('pointerdown', outside);
    };
  }, [expanded]);

  useEffect(() => {
    const option = document.getElementById(`${id}-option-${active}`), list = document.getElementById(`${id}-list`);
    if (!expanded || !option || !list || !list.clientHeight) return;
    const box = option.getBoundingClientRect(), bounds = list.getBoundingClientRect();
    if (box.top < bounds.top) list.scrollTop -= bounds.top - box.top;
    else if (box.bottom > bounds.bottom) list.scrollTop += box.bottom - bounds.bottom;
  }, [expanded, active, id]);

  useEffect(() => {
    input.current?.setCustomValidity(required && !value ? 'Select an option from the suggestions.' : '');
  }, [required, value]);

  function browse() { if (!expanded) { setOpen(true); setLoading(true); setItems([]); setPage(1); } }
  function dismiss() { if (preserveSelectionWhileEditing) { setEditing(false); setDraft(''); } setOpen(false); setActive(-1); keyboardBrowse.current = false; generation.current++; }
  function choose(option: T) { setTouched(false); setEditing(false); setDraft(''); onChange(option); dismiss(); input.current?.focus(); }
  function edit(text: string) {
    generation.current++; keyboardBrowse.current = false; setTouched(false); setDraft(text); setEditing(true); editOrigin.current = preserveSelectionWhileEditing ? identity : null;
    if (!preserveSelectionWhileEditing) onChange(null);
    setRevision((current) => current + 1); setItems([]); setPagination(null); setPage(1); setActive(-1); setLoadError(''); setLoading(true); setOpen(true);
  }
  function changePage(next: number) {
    generation.current++; setItems([]); setActive(-1); setLoading(true); setPage(next); keyboardBrowse.current = false;
    input.current?.focus();
  }
  const status = loadError || (loading ? 'Loading suggestions…' : !items.length ? (search.trim() ? 'No matching results.' : 'No options available.') : `${items.length} suggestion${items.length === 1 ? '' : 's'}${pagination && pagination.totalPages > 1 ? ` · Page ${pagination.page} of ${pagination.totalPages}. Use Page Down or Page Up to browse pages.` : ''}`);
  return <div ref={root} className="entity-autocomplete" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null) && !popup.current?.contains(event.relatedTarget as Node | null)) { setTouched(true); dismiss(); } }}>
    <label htmlFor={id}>{label}</label>
    <div className="entity-autocomplete-input">
      <input ref={input} id={id} type="text" role="combobox" autoComplete="off" placeholder={placeholder}
        value={draftVisible ? draft : value ? getLabel(value) : ''} disabled={disabled} required={required} data-field={fieldName} aria-required={required} aria-invalid={!!displayedError}
        aria-autocomplete="list" aria-expanded={expanded} aria-controls={`${id}-list`} aria-describedby={displayedError ? `${id}-error` : `${id}-status`}
        aria-activedescendant={expanded && active >= 0 && items[active] ? `${id}-option-${active}` : undefined}
        onChange={(event) => edit(event.target.value)} onFocus={browse} onClick={browse}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault(); keyboardBrowse.current = true; browse();
            if (items.length) setActive((current) => event.key === 'ArrowDown' ? (current + 1) % items.length : current <= 0 ? items.length - 1 : current - 1);
          } else if ((event.key === 'PageDown' || event.key === 'PageUp') && expanded && pagination && !loading) {
            event.preventDefault(); const next = page + (event.key === 'PageDown' ? 1 : -1);
            if (next >= 1 && next <= pagination.totalPages) changePage(next);
          } else if (event.key === 'Enter') {
            // Enter in the entity field never submits the enclosing scheduling form.
            event.preventDefault(); if (expanded && active >= 0 && items[active] && !loading) choose(items[active]);
          } else if (event.key === 'Escape' && expanded) {
            event.preventDefault(); event.stopPropagation(); dismiss();
          } else if (event.key === 'Tab') { setTouched(true); dismiss(); }
        }} />
      {(identity || draftVisible && draft) && <button type="button" className="entity-autocomplete-clear" aria-label={`Clear ${label}`} disabled={disabled} onClick={() => { if (preserveSelectionWhileEditing) { onChange(null); setEditing(false); setDraft(''); dismiss(); input.current?.focus(); } else { edit(''); input.current?.focus(); } }}>×</button>}
    </div>
    {expanded && portalHost && createPortal(<div ref={layer} className="entity-autocomplete-layer" style={{ position: 'fixed', inset: 0, zIndex: 1100, pointerEvents: 'none' }}><div ref={popup} className="entity-autocomplete-popup" data-placement={placement?.side}
      style={{ position: 'absolute', pointerEvents: 'auto', zIndex: 1100, margin: 0, top: placement?.top ?? 0, left: placement?.left ?? 0, width: placement?.width ?? 0, maxHeight: placement?.maxHeight ?? 0, visibility: placement && placement.maxHeight > 0 ? 'visible' : 'hidden' }}
      onMouseDown={(event) => event.preventDefault()}>
      <ul id={`${id}-list`} role="listbox" aria-label={`${label} suggestions`} aria-busy={loading}>
        {!loading && !loadError && items.map((item, index) => <li key={item.id} data-entity-id={item.id} id={`${id}-option-${index}`} role="option"
          aria-selected={value?.id === item.id} className={active === index ? 'is-active' : ''}
          onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setActive(index)} onClick={() => choose(item)}>{getLabel(item)}</li>)}
      </ul>
      <div id={`${id}-status`} className="entity-autocomplete-status" role="status">{status}</div>
      {!loading && !loadError && pagination && pagination.totalPages > 1 && <div className="entity-autocomplete-pages">
        <button type="button" tabIndex={-1} disabled={page <= 1} onClick={() => changePage(page - 1)}>Previous suggestions</button>
        <button type="button" tabIndex={-1} disabled={page >= pagination.totalPages} onClick={() => changePage(page + 1)}>Next suggestions</button>
      </div>}
    </div></div>, portalHost)}
    {!expanded && <span id={`${id}-status`} className="sr-only" role="status">{value ? `${getLabel(value)} selected.` : 'Type to search, then select a suggestion.'}</span>}
    {displayedError && <small id={`${id}-error`} className="field-error" role="alert">{displayedError}</small>}
  </div>;
}
