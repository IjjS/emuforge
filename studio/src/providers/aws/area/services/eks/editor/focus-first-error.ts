/** Cloudscape's `FormField` carries this attribute while it shows an error. */
const FIELD_ERROR = '[data-analytics-field-error]';

/** Move focus to the first field in `form` that shows an error, or to its first button when it holds no control. */
export function focusFirstError(form: HTMLElement): void {
  const field = form.querySelector(FIELD_ERROR);
  const control =
    field?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
    field?.querySelector<HTMLElement>('button:not(:disabled)');
  control?.focus();
}
