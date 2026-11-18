import { waitFor } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
/** Interact with the real autocomplete; never fabricate its selected ID. */
export async function selectEntity(user: UserEvent, input: HTMLElement, id: string) {
  await user.click(input);
  const option = await waitFor(() => {
    const list = document.getElementById(input.getAttribute('aria-controls') ?? '');
    const match = Array.from(list?.querySelectorAll<HTMLElement>('[role="option"]') ?? []).find(el=>el.dataset.entityId===id);
    if (!match) throw Error(`Entity ${id} is not in the current suggestion page`);
    return match;
  });
  await user.click(option);
}
