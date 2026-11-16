import { vi } from 'vitest';

/** JSDOM has no layout; provide only the scheduling dialog's measurement boundaries. */
export function mockScheduleClassGeometry() {
  const original = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (!this.closest('.schedule-class-dialog')) return original.call(this);
    if (this.matches('.schedule-class-dialog')) return new DOMRect(0, 0, 620, 900);
    if (this.matches('.modal-heading')) return new DOMRect(20, 20, 580, 60);
    if (this.matches('.modal-actions')) return new DOMRect(20, 820, 580, 60);
    const instructor = this.matches('[data-field="instructorId"]') || !!this.querySelector('[data-field="instructorId"]');
    return new DOMRect(20, instructor ? 500 : 120, 580, 44);
  });
}
