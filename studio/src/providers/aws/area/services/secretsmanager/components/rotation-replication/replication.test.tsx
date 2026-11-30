import createWrapper from '@cloudscape-design/components/test-utils/dom';
import type ModalWrapper from '@cloudscape-design/components/test-utils/dom/modal';
import { waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buttonNamed,
  buttons,
  click,
  delayedRefresh,
  denied,
  dialogAlert,
  dialogButton,
  dialogInput,
  dialogSelect,
  dialogNamed,
  expectDialogAlert,
  expectSuccess,
  findRow,
  flashContents,
  NAME,
  openSecret,
  ORDERS,
  REFUSAL,
  required,
  tableNamed,
} from './detail-support.test';
import { choose } from '../../engine-fakes.test';

const ADD = 'ReplicateSecretToRegions';
const REMOVE = 'RemoveRegionsFromReplication';
const REGION = 'us-west-2';
const KEY = 'arn:aws:kms:us-west-2:000000000000:key/replica-key';
const EXISTING = { ReplicationStatus: [{ Region: REGION, Status: 'InSync' }] };
const EMPTY = 'This secret has no replicas.';
const ADDED = 'Replication request accepted.';
const REMOVED = 'Replica removed.';
const WARNING = `Remove the replica of ${NAME} from ${REGION}? This permanently deletes the replica and its data from that Region in your local emulator.`;
const CONFIRM = `Type ${NAME} to confirm.`;
const REPLICAS = 'Regional replicas';
const PROMOTION = 'Promotion requires a connection to the replica Region. Studio uses us-east-1.';

afterEach(() => vi.unstubAllGlobals());

async function enterRegion(region = REGION, key?: string) {
  await click('Add');
  const dialog = await dialogNamed('Add replica');
  await choose(dialogSelect(dialog, 'Replica Region'), region);
  if (key !== undefined) {
    dialogInput(dialog, 'KMS key of the replica - optional').setInputValue(key);
  }
  return dialog;
}

async function openRemoval() {
  await click(`Remove replica in ${REGION}`);
  return dialogNamed('Remove replica');
}

async function confirmRemoval() {
  const dialog = await openRemoval();
  dialogInput(dialog, CONFIRM).setInputValue(NAME);
  dialogButton(dialog, 'Remove replica').click();
  return dialog;
}

function contents(dialog: ModalWrapper) {
  return within(dialog.findContent().getElement());
}

function replicaRow() {
  return required(findRow(REPLICAS, REGION), `replica in ${REGION}`).getElement();
}

function expectEmpty() {
  const empty = required(tableNamed(REPLICAS).findEmptySlot(), 'empty replica slot');
  expect(within(empty.getElement()).getByText(EMPTY)).toBeVisible();
}

describe('Regional replicas', () => {
  it('keeps tag and replica actions inside their stacked rows on a narrow screen', async () => {
    openSecret({
      compact: true,
      metadata: {
        Tags: [{ Key: 'environment', Value: 'development' }],
        ReplicationStatus: [...EXISTING.ReplicationStatus, { Region: 'eu-west-1', Status: 'InSync' }],
      },
    });
    const tag = await waitFor(() => required(findRow('Tags', 'environment'), 'environment tag').getElement());
    expect(tableNamed('Tags').findColumnHeaders()).toHaveLength(1);
    expect(within(tag).getByText('development')).toBeVisible();
    expect(buttonNamed('Edit tag environment', createWrapper(tag)).getElement()).toBeVisible();
    expect(buttonNamed('Remove tag environment', createWrapper(tag)).getElement()).toBeVisible();

    expect(tableNamed(REPLICAS).findColumnHeaders()).toHaveLength(1);
    buttonNamed(`Remove replica in ${REGION}`, createWrapper(replicaRow())).click();
    const dialog = await dialogNamed('Remove replica');
    expect(contents(dialog).getByText(WARNING)).toBeVisible();
  });

  it('shows the empty state when the secret has no replicas', async () => {
    openSecret();
    await waitFor(expectEmpty);
  });

  it('omits the optional encryption key if it is empty', async () => {
    const { calls } = openSecret({
      handler: (operation) => (operation === ADD ? { body: {} } : undefined),
    });
    const dialog = await enterRegion();
    dialogButton(dialog, 'Add replica').click();
    await waitFor(() => expectSuccess(ADDED));
    expect(calls).toHaveBeenCalledWith(ADD, { SecretId: NAME, AddReplicaRegions: [{ Region: REGION }] });
  });

  it('shows InProgress from the primary secret after adding a replica', async () => {
    let added = false;
    openSecret({
      handler: (operation) => {
        if (operation === ADD) {
          added = true;
          return { body: {} };
        }
        if (operation === 'DescribeSecret' && added) {
          return { body: { Name: NAME, ReplicationStatus: [{ Region: REGION, Status: 'InProgress' }] } };
        }
      },
    });
    const dialog = await enterRegion();
    dialogButton(dialog, 'Add replica').click();
    const row = await waitFor(replicaRow);
    expect(within(row).getByText('InProgress')).toBeVisible();
  });

  it.each(ORDERS)('shows the replica and its returned InProgress status after refresh (%s)', async (order) => {
    const refresh = delayedRefresh(ADD, {
      ReplicationStatus: [{ Region: REGION, KmsKeyId: KEY, Status: 'InProgress' }],
    });
    const { calls } = openSecret({ handler: refresh.handler, observe: true });
    const dialog = await enterRegion(REGION, KEY);
    dialogButton(dialog, 'Add replica').click();
    await refresh.complete(order, ADDED, () => {
      const row = replicaRow();
      expect(within(row).getByText('InProgress')).toBeVisible();
      expect(row).toHaveTextContent(KEY);
    });
    expect(calls).toHaveBeenCalledWith(ADD, { SecretId: NAME, AddReplicaRegions: [{ Region: REGION, KmsKeyId: KEY }] });
  });

  it('shows the fixed-Region constraint alongside the replica without a promotion action', async () => {
    openSecret({ metadata: EXISTING });
    const row = await waitFor(replicaRow);
    expect(within(row).getByText(PROMOTION)).toBeVisible();
    expect(buttons(createWrapper(row)).map(({ name }) => name)).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/promote|stop replication/i)]),
    );
  });

  it('names the secret and Region and explains the permanence of removal', async () => {
    openSecret({ metadata: EXISTING });
    const dialog = await openRemoval();
    expect(contents(dialog).getByText(WARNING)).toBeVisible();
  });

  it('identifies the exact confirmation text next to the removal input', async () => {
    openSecret({ metadata: EXISTING });
    const dialog = await openRemoval();
    expect(contents(dialog).getByText(CONFIRM)).toBeVisible();
    expect(dialogInput(dialog, CONFIRM).findNativeInput().getElement()).toBeVisible();
  });

  it('requires the full name to submit removal', async () => {
    const { calls } = openSecret({ metadata: EXISTING });
    const dialog = await openRemoval();
    const confirmation = dialogInput(dialog, CONFIRM);
    const submit = dialogButton(dialog, 'Remove replica');
    expect(submit.getElement()).toBeDisabled();
    confirmation.setInputValue(`${NAME} `);
    expect(submit.getElement()).toBeDisabled();
    submit.click();
    expect(calls.mock.calls.some(([operation]) => operation === REMOVE)).toBe(false);
    confirmation.setInputValue(NAME);
    expect(submit.getElement()).toBeEnabled();
  });

  it('keeps the existing replica when the user cancels removal', async () => {
    const { calls } = openSecret({ metadata: EXISTING });
    const dialog = await openRemoval();
    dialogButton(dialog, 'Cancel').click();
    expect(replicaRow()).toBeVisible();
    expect(calls.mock.calls.some(([operation]) => operation === REMOVE)).toBe(false);
  });

  it.each(ORDERS)('removes the selected Region and preserves the success result during refresh (%s)', async (order) => {
    const refresh = delayedRefresh(REMOVE, {});
    const { calls } = openSecret({ metadata: EXISTING, handler: refresh.handler, observe: true });
    await confirmRemoval();
    await refresh.complete(order, REMOVED, () => {
      expectEmpty();
      expect(findRow(REPLICAS, REGION)).toBeUndefined();
    });
    expect(calls).toHaveBeenCalledWith(REMOVE, { SecretId: NAME, RemoveReplicaRegions: [REGION] });
  });

  it('disables Add alone when replication returns 501', async () => {
    openSecret({
      metadata: EXISTING,
      handler: (operation) => (operation === ADD ? { body: { __type: 'NotImplemented' }, status: 501 } : undefined),
    });
    const dialog = await enterRegion('eu-west-1');
    dialogButton(dialog, 'Add replica').click();
    await waitFor(() =>
      expect(dialogAlert(dialog).findContent()?.getElement()).toHaveTextContent(
        `The emulator answered 501 Not Implemented for ${ADD}.`,
      ),
    );
    expect(dialogAlert(dialog).findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator');
    expect(dialogButton(dialog, 'Add replica').getElement()).toBeDisabled();
    dialogButton(dialog, 'Cancel').click();
    expect(buttonNamed('Add').getElement()).toBeDisabled();
    const remove = await openRemoval();
    expect(contents(remove).getByText(WARNING)).toBeVisible();
  });

  it('shows an add refusal and refreshes to the same empty state', async () => {
    const { calls } = openSecret({ handler: (operation) => (operation === ADD ? denied() : undefined) });
    const dialog = await enterRegion();
    dialogButton(dialog, 'Add replica').click();
    await waitFor(() => expectDialogAlert(dialog, `${ADD} was refused: ${REFUSAL}`));
    expect(dialogSelect(dialog, 'Replica Region').findTrigger().getElement()).toHaveTextContent(REGION);
    expect(flashContents()).not.toContain(ADDED);
    dialogButton(dialog, 'Cancel').click();
    await click('Refresh');
    await waitFor(() =>
      expect(calls.mock.calls.filter(([operation]) => operation === 'DescribeSecret')).toHaveLength(2),
    );
    await waitFor(() => expect(buttonNamed('Refresh').getElement()).toBeEnabled());
    expectEmpty();
  });

  it('shows a remove refusal and still displays the existing replica after refresh', async () => {
    const { calls } = openSecret({
      metadata: EXISTING,
      handler: (operation) => (operation === REMOVE ? denied() : undefined),
    });
    const dialog = await confirmRemoval();
    await waitFor(() => expectDialogAlert(dialog, `${REMOVE} was refused: ${REFUSAL}`));
    expect(flashContents()).not.toContain(REMOVED);
    dialogButton(dialog, 'Cancel').click();
    await click('Refresh');
    await waitFor(() =>
      expect(calls.mock.calls.filter(([operation]) => operation === 'DescribeSecret')).toHaveLength(2),
    );
    await waitFor(() => expect(buttonNamed('Refresh').getElement()).toBeEnabled());
    expect(await waitFor(replicaRow)).toBeVisible();
  });
});

describe('The replica form chooses its Region', () => {
  const SECRET_ARN = 'arn:aws:secretsmanager:us-east-1:000000000000:secret:dev/key-AbCdEf';

  async function openAdd(options?: Parameters<typeof openSecret>[0]) {
    const subject = openSecret({ metadata: { ARN: SECRET_ARN }, ...options });
    await click('Add');
    const dialog = await dialogNamed('Add replica');
    return { ...subject, dialog };
  }

  function replicaField(dialog: Awaited<ReturnType<typeof dialogNamed>>, label: string) {
    return required(
      createWrapper(dialog.findContent().getElement())
        .findAllFormFields()
        .find((item) => item.findLabel()?.getElement().textContent?.trim() === label),
      `field "${label}"`,
    );
  }

  async function openedRegions(dialog: Awaited<ReturnType<typeof dialogNamed>>) {
    const select = dialogSelect(dialog, 'Replica Region');
    select.openDropdown();
    await waitFor(() => expect(select.findDropdown().findOptionByValue('eu-west-1')).not.toBeNull());
    return select;
  }

  it('offers the Regions of the emulator less its own and its replicas, each the code with its name', async () => {
    const { dialog } = await openAdd({
      metadata: { ARN: SECRET_ARN, ReplicationStatus: [{ Region: 'us-west-2', Status: 'InSync' }] },
    });
    const select = await openedRegions(dialog);
    const dropdown = select.findDropdown();
    expect(dropdown.findOptions().map((option) => option.getElement().getAttribute('data-value'))).toEqual([
      'eu-west-1',
      'xx-test-1',
    ]);
    expect(dropdown.findOptionByValue('eu-west-1')?.findLabel()?.getElement()).toHaveTextContent('eu-west-1');
    expect(dropdown.findOptionByValue('eu-west-1')?.findDescription()?.getElement()).toHaveTextContent(
      'Europe (Ireland)',
    );
    // A code the table lacks is shown alone.
    expect(dropdown.findOptionByValue('xx-test-1')?.findDescription()).toBeNull();
  });

  it('keeps the key field unavailable before a Region, and names the Region after one', async () => {
    const { dialog } = await openAdd();
    expect(replicaField(dialog, 'KMS key of the replica - optional').findDescription()?.getElement()).toHaveTextContent(
      'Choose a Region first',
    );
    expect(dialogInput(dialog, 'KMS key of the replica - optional').findNativeInput().getElement()).toBeDisabled();
    await choose(dialogSelect(dialog, 'Replica Region'), 'eu-west-1');
    expect(replicaField(dialog, 'KMS key of the replica - optional').findDescription()?.getElement()).toHaveTextContent(
      'A key id, ARN or alias of eu-west-1. Leave it empty to send no key.',
    );
    expect(dialogInput(dialog, 'KMS key of the replica - optional').findNativeInput().getElement()).toBeEnabled();
  });

  it('sends the Region and no key when none is typed', async () => {
    const first = await openAdd({ handler: (operation) => (operation === ADD ? { body: {} } : undefined) });
    await choose(dialogSelect(first.dialog, 'Replica Region'), 'us-west-2');
    dialogButton(first.dialog, 'Add replica').click();
    await waitFor(() =>
      expect(first.calls).toHaveBeenCalledWith(
        ADD,
        expect.objectContaining({ AddReplicaRegions: [{ Region: 'us-west-2' }] }),
      ),
    );
  });

  it('sends the key typed for the Region', async () => {
    const { dialog, calls } = await openAdd({
      handler: (operation) => (operation === ADD ? { body: {} } : undefined),
    });
    await choose(dialogSelect(dialog, 'Replica Region'), 'us-west-2');
    dialogInput(dialog, 'KMS key of the replica - optional').setInputValue(KEY);
    dialogButton(dialog, 'Add replica').click();
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith(
        ADD,
        expect.objectContaining({
          AddReplicaRegions: [{ Region: 'us-west-2', KmsKeyId: KEY }],
        }),
      ),
    );
  });

  it('holds the Region choice while the replica is being added', async () => {
    const { dialog } = await openAdd({
      handler: (operation) => (operation === ADD ? new Promise(() => undefined) : undefined),
    });
    await choose(dialogSelect(dialog, 'Replica Region'), 'us-west-2');
    expect(dialog.findContent().getElement()).not.toHaveTextContent('The replica is being added.');
    dialogButton(dialog, 'Add replica').click();
    await waitFor(() => expect(dialog.findContent().getElement()).toHaveTextContent('The replica is being added.'));
  });

  it('shows "Choose a Region." and sends nothing when no Region is chosen', async () => {
    const { dialog, calls } = await openAdd();
    dialogButton(dialog, 'Add replica').click();
    await waitFor(() =>
      expect(replicaField(dialog, 'Replica Region').findError()?.getElement()).toHaveTextContent('Choose a Region.'),
    );
    expect(calls.mock.calls.filter(([operation]) => operation === ADD)).toHaveLength(0);
  });

  it('says "No other Region of the emulator" for a secret already in every other Region', async () => {
    const { dialog } = await openAdd({
      metadata: {
        ARN: SECRET_ARN,
        ReplicationStatus: ['us-west-2', 'eu-west-1', 'xx-test-1'].map((Region) => ({ Region, Status: 'InSync' })),
      },
    });
    const select = dialogSelect(dialog, 'Replica Region');
    select.openDropdown();
    await waitFor(() =>
      expect(select.findDropdown().getElement()).toHaveTextContent('No other Region of the emulator'),
    );
  });

  it('shows "Not implemented by the emulator" with DescribeRegions when it answers 501 (501)', async () => {
    const { dialog } = await openAdd({
      adjust: (held) => {
        held.status.DescribeRegions = 501;
      },
    });
    const select = dialogSelect(dialog, 'Replica Region');
    select.openDropdown();
    await waitFor(() =>
      expect(select.findDropdown().getElement()).toHaveTextContent('Not implemented by the emulator'),
    );
    expect(select.findDropdown().getElement()).toHaveTextContent('DescribeRegions');
  });
});
