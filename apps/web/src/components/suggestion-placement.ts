export type SuggestionBounds = { top: number; bottom: number; left: number; right: number };
export function suggestionPlacement(anchor: { top: number; bottom: number; left: number; width: number }, bounds: SuggestionBounds, preferredHeight = 280) {
  const gap = 6;
  const below = Math.max(0, bounds.bottom - anchor.bottom - gap);
  const above = Math.max(0, anchor.top - bounds.top - gap);
  const side = below >= preferredHeight || below >= above ? 'below' : 'above';
  const maxHeight = Math.min(preferredHeight, side === 'below' ? below : above);
  const width = Math.max(0, Math.min(anchor.width, bounds.right - bounds.left));
  return { side, maxHeight, width, left: Math.max(bounds.left, Math.min(anchor.left, bounds.right - width)), top: side === 'below' ? anchor.bottom + gap : anchor.top - gap - maxHeight };
}
