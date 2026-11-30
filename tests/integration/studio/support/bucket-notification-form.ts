import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page } from '@playwright/test';
import { expect } from './check';
import { chosenOf, formField, openMultiselect, openSelect } from './form-choices';

export const wrappers = createWrapper();
export const properties = (bucket: string) => '/aws/s3/buckets/' + bucket + '/properties';
export const nameField = (page: Page) => page.getByRole('textbox', { name: 'Notification name' });
export const createLink = (page: Page) => page.getByRole('link', { name: 'Create event notification' });
export const submitCreate = (page: Page) => page.getByRole('button', { name: 'Create event notification' });
export const success = (page: Page) => page.locator(wrappers.findFlashbar().findItemsByType('success').toSelector());

export async function openCreate(page: Page, bucket: string) {
  await page.goto(properties(bucket));
  await createLink(page).click();
  await expect(nameField(page)).toBeVisible();
}

/** The rule form's "Destination" field (a choice of the type's destinations) and its "Event types" (a multiselect). */
export const destinationField = (page: Page) => formField(page.getByRole('main'), 'Destination');
export const eventsField = (page: Page) => formField(page.getByRole('main'), 'Event types');

/** Names the rule, picks the destination type, chooses the destination by its ARN and the one event (issue 679). */
export async function fillRule(
  page: Page,
  id: string,
  arn: string,
  type: 'SQS queue' | 'Lambda function',
  event: string,
) {
  await nameField(page).fill(id);
  await page.locator(wrappers.findRadioGroup().findInputByValue(type).toSelector()).check();
  // The shared emulator's lists page: "Load more" until the destination is offered.
  const destinations = await openSelect(destinationField(page));
  await destinations.loadUntil(arn);
  await destinations.choose(arn);
  const events = await openMultiselect(eventsField(page));
  await events.choose(event);
  await events.close();
  await expect(chosenOf(eventsField(page)), 'the event chosen').toContainText(event);
}
