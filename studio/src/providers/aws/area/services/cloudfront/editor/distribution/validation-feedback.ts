const ERROR_SLOT = 'data-analytics-field-error';
const LABEL_SLOT = 'data-analytics-field-label';

function slotText(element: HTMLElement, selector: string | null) {
  return selector === null ? undefined : element.querySelector(selector)?.textContent?.trim();
}

function fieldName(fields: HTMLElement, field: HTMLElement, label: string | undefined) {
  const row = field.closest<HTMLElement>('[role="group"][aria-labelledby]');
  const rowLabel = row?.getAttribute('aria-labelledby');
  const heading = [...fields.querySelectorAll('h2')]
    .reverse()
    .find((item) => item.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING);
  const section =
    (rowLabel && field.ownerDocument.getElementById(rowLabel)?.textContent?.trim()) || heading?.textContent?.trim();
  return [section, label].filter(Boolean).join(', ');
}

export function validationFeedback(fields: HTMLElement) {
  // Cloudscape FormField links each field to its visible label and error slots.
  // Counting these slots also counts list errors and avoids inherited aria-invalid on their children.
  const errors = [...fields.querySelectorAll<HTMLElement>(`[${ERROR_SLOT}]`)].flatMap((field) => {
    const selector = field.getAttribute(ERROR_SLOT);
    const message = selector && field.querySelector<HTMLElement>(selector);
    const label = slotText(field, field.getAttribute(LABEL_SLOT));
    // The trust toggles mirror the same list errors. Navigate to the list entry error itself.
    if (!message || label === 'Trusted signers' || label === 'Trusted key groups') return [];
    return [{ field, message, label }];
  });
  // A list's own error can render below the errors of its rows.
  errors.sort((a, b) => (a.message.compareDocumentPosition(b.message) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const first = errors[0];
  if (!first) return undefined;

  const name = fieldName(fields, first.field, first.label);
  const count = errors.length === 1 ? '1 field needs attention.' : `${errors.length} fields need attention.`;
  return { ...first, text: `${count} First: ${name}.` };
}

export function revealError({ field, message }: NonNullable<ReturnType<typeof validationFeedback>>) {
  if (message.closest('[inert]')) return false;

  const control = [...field.querySelectorAll<HTMLElement>('input, select, textarea, button[aria-haspopup]')].find(
    (item) =>
      item.closest(`[${LABEL_SLOT}], [${ERROR_SLOT}]`) === field &&
      item.getAttribute('aria-describedby')?.split(/\s+/).includes(message.id) &&
      !item.matches(':disabled, [aria-disabled="true"], [readonly], [aria-readonly="true"], [type="hidden"]'),
  );
  control?.focus({ preventScroll: true });
  const target = control === field.ownerDocument.activeElement ? control : message;
  target.scrollIntoView?.({ block: 'center' });
  return true;
}
