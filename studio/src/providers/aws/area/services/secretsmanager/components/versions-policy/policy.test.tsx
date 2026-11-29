import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CURRENT,
  delayedRefresh,
  denied,
  dialogButton,
  dialogContent,
  expectAlert,
  findDialog,
  NAME,
  openSecret,
  ORDERS,
  page,
  press,
  REFUSAL,
  refusalReread,
  required,
  section,
  sectionAction,
  sectionContentButton,
} from './detail-support.test';

const ORIGINAL =
  '{"Version":"2012-10-17","Statement":[{"Sid":"Original","Effect":"Deny","Principal":"*","Action":"secretsmanager:GetSecretValue","Resource":"*"}]}';
const UPDATED = ORIGINAL.replace('Original', 'Updated');
const NO_POLICY = 'This secret has no resource policy.';
const GET = 'GetResourcePolicy';
const PUT = 'PutResourcePolicy';
const DELETE = 'DeleteResourcePolicy';
const VALIDATE = 'ValidateResourcePolicy';
const VALID = { body: { PolicyValidationPassed: true } };

afterEach(() => vi.unstubAllGlobals());

async function openPolicy() {
  fireEvent.click((await section('Resource policy')).findExpandButton().getElement());
}

async function editPolicy() {
  fireEvent.click((await sectionAction('Resource policy', 'Edit resource policy')).getElement());
  return findDialog('Edit resource policy');
}

async function removePolicy() {
  fireEvent.click((await sectionAction('Resource policy', 'Remove resource policy')).getElement());
  return findDialog('Remove resource policy');
}

type PolicyDialog = Awaited<ReturnType<typeof findDialog>>;

function policyField(dialog: PolicyDialog) {
  return required(dialogContent(dialog).findTextarea(), 'policy document');
}

function enter(dialog: PolicyDialog, document: string) {
  fireEvent.change(policyField(dialog).findNativeTextarea().getElement(), { target: { value: document } });
}

function validationStatus(dialog: PolicyDialog) {
  return dialogContent(dialog).findStatusIndicator()?.getElement();
}

async function validate(dialog: PolicyDialog) {
  press(dialog, 'Validate policy');
  await waitFor(() => expect(validationStatus(dialog)).toHaveTextContent('Policy validation passed.'));
}

async function discardDraft(dialog: PolicyDialog) {
  press(dialog, 'Cancel');
  press(await findDialog('Discard what you entered?'), 'Discard');
}

describe('Secret resource policy', () => {
  it('reads the policy on opening and shows the empty state for a response without a document', async () => {
    const { calls } = openSecret();
    await waitFor(() =>
      expect(
        page()
          .findAllHeaders()
          .some((header) => header.findHeadingText().getElement().textContent === NAME),
      ).toBe(true),
    );
    expect(calls.mock.calls.some(([operation]) => operation === GET)).toBe(false);
    await openPolicy();
    expect(await screen.findByText(NO_POLICY)).toBeVisible();
    expect(calls).toHaveBeenCalledWith(GET, { SecretId: NAME });
  });

  it('shows the returned policy document when opened', async () => {
    openSecret({ handler: (operation) => (operation === GET ? { body: { ResourcePolicy: ORIGINAL } } : undefined) });
    await openPolicy();
    expect(await screen.findByText(ORIGINAL)).toBeVisible();
    const dialog = await editPolicy();
    expect(policyField(dialog).getTextareaValue()).toBe(ORIGINAL);
  });

  it('shows a read denial and can retry instead of showing the empty state', async () => {
    let reads = 0;
    openSecret({
      handler: (operation) => {
        if (operation === GET) return reads++ === 0 ? denied() : { body: { ResourcePolicy: ORIGINAL } };
      },
    });
    await openPolicy();
    expect(await screen.findByText(`${GET} was refused: ${REFUSAL}`)).toBeVisible();
    expect(screen.queryByText(NO_POLICY)).not.toBeInTheDocument();
    fireEvent.click((await sectionContentButton('Resource policy', 'Retry')).getElement());
    expect(await screen.findByText(ORIGINAL)).toBeVisible();
  });

  it('shows validation diagnostics and blocks saving when the policy fails validation', async () => {
    const { calls } = openSecret({
      handler: (operation) =>
        operation === VALIDATE
          ? {
              body: {
                PolicyValidationPassed: false,
                ValidationErrors: [{ CheckName: 'Policy syntax', ErrorMessage: 'Missing Statement.' }],
              },
            }
          : undefined,
    });
    await openPolicy();
    const dialog = await editPolicy();
    enter(dialog, '{}');
    press(dialog, 'Validate policy');
    await expectAlert(dialogContent(dialog), 'Policy syntax: Missing Statement.');
    const save = dialogButton(dialog, 'Save policy');
    expect(save.isDisabled()).toBe(true);
    fireEvent.click(save.getElement());
    expect(calls).toHaveBeenCalledWith(VALIDATE, { SecretId: NAME, ResourcePolicy: '{}' });
    expect(calls.mock.calls.some(([operation]) => operation === PUT)).toBe(false);
  });

  it('requires new validation after editing a validated policy', async () => {
    const { calls } = openSecret({ handler: (operation) => (operation === VALIDATE ? VALID : undefined) });
    await openPolicy();
    const dialog = await editPolicy();
    enter(dialog, ORIGINAL);
    await validate(dialog);
    const save = dialogButton(dialog, 'Save policy');
    expect(save.isDisabled()).toBe(false);
    enter(dialog, UPDATED);
    expect(save.isDisabled()).toBe(true);
    expect(validationStatus(dialog)).toBeUndefined();
    await validate(dialog);
    expect(save.isDisabled()).toBe(false);
    expect(calls).toHaveBeenCalledWith(VALIDATE, { SecretId: NAME, ResourcePolicy: UPDATED });
  });

  it('keeps the existing policy if removal is canceled', async () => {
    const { calls } = openSecret({
      handler: (operation) => (operation === GET ? { body: { ResourcePolicy: ORIGINAL } } : undefined),
    });
    await openPolicy();
    const dialog = await removePolicy();
    expect(dialog.findContent().getElement()).toHaveTextContent(
      `Remove the resource policy from ${NAME} in your local emulator?`,
    );
    press(dialog, 'Cancel');
    expect(screen.getByText(ORIGINAL)).toBeVisible();
    expect(calls.mock.calls.some(([operation]) => operation === DELETE)).toBe(false);
  });

  it('keeps the editor draft after a save refusal and rereads the original policy', async () => {
    const refused = refusalReread(PUT, GET, { body: { ResourcePolicy: ORIGINAL } });
    const subject = openSecret({
      handler: (operation, input, request) =>
        operation === VALIDATE ? VALID : refused.handler(operation, input, request),
    });
    await openPolicy();
    const dialog = await editPolicy();
    enter(dialog, UPDATED);
    await validate(dialog);
    press(dialog, 'Save policy');
    await expectAlert(dialogContent(dialog), `${PUT} was refused: ${REFUSAL}`);
    expect(policyField(dialog).getTextareaValue()).toBe(UPDATED);
    await discardDraft(dialog);
    await openPolicy();
    await openPolicy();
    await refused.complete(subject);
    expect(screen.getByText(ORIGINAL)).toBeVisible();
    expect(screen.queryByText(UPDATED)).not.toBeInTheDocument();
  });

  it('shows a removal refusal and rereads the original policy', async () => {
    const refused = refusalReread(DELETE, GET, { body: { ResourcePolicy: ORIGINAL } });
    const subject = openSecret({ handler: refused.handler });
    await openPolicy();
    const dialog = await removePolicy();
    press(dialog, 'Remove resource policy');
    await expectAlert(dialogContent(dialog), `${DELETE} was refused: ${REFUSAL}`);
    press(dialog, 'Cancel');
    await openPolicy();
    await openPolicy();
    await refused.complete(subject);
    expect(screen.getByText(ORIGINAL)).toBeVisible();
  });

  it('keeps policy editing available when removal returns 501', async () => {
    openSecret({
      handler: (operation) => {
        if (operation === GET) return { body: { ResourcePolicy: ORIGINAL } };
        if (operation === DELETE) return { body: { __type: 'NotImplemented' }, status: 501 };
      },
    });
    await openPolicy();
    const dialog = await removePolicy();
    press(dialog, 'Remove resource policy');
    await expectAlert(dialogContent(dialog), `The emulator answered 501 Not Implemented for ${DELETE}.`);
    expect(dialogButton(dialog, 'Remove resource policy').isDisabled()).toBe(true);
    press(dialog, 'Cancel');
    expect((await sectionAction('Resource policy', 'Remove resource policy')).getElement()).toBeDisabled();
    expect((await sectionAction('Resource policy', 'Edit resource policy')).getElement()).toBeEnabled();
  });
  it.each([VALIDATE, PUT])(
    'keeps the %s 501 explanation in the editor after edits and reopening',
    async (operation) => {
      const { calls } = openSecret({
        handler: (called) => {
          if (called === GET) return { body: { ResourcePolicy: ORIGINAL } };
          if (called === operation) return { body: { __type: 'NotImplemented' }, status: 501 };
          if (called === VALIDATE) return VALID;
        },
      });
      await openPolicy();
      const dialog = await editPolicy();
      if (operation === PUT) await validate(dialog);
      const unavailable = operation === VALIDATE ? 'Validate policy' : 'Save policy';
      const message = `The emulator answered 501 Not Implemented for ${operation}.`;
      press(dialog, unavailable);
      await expectAlert(dialogContent(dialog), message);
      expect(dialogButton(dialog, unavailable).isDisabled()).toBe(true);

      enter(dialog, UPDATED);
      await expectAlert(dialogContent(dialog), message);
      expect(dialogButton(dialog, unavailable).isDisabled()).toBe(true);
      await discardDraft(dialog);

      const reopened = await editPolicy();
      await expectAlert(dialogContent(reopened), message);
      if (operation === PUT) await validate(reopened);
      expect(dialogButton(reopened, unavailable).isDisabled()).toBe(true);
      press(reopened, unavailable);
      expect(calls.mock.calls.filter(([called]) => called === operation)).toHaveLength(1);
    },
  );
});

describe.each(ORDERS)('Policy refresh with %s', (order) => {
  it('shows the reread policy and area success result after saving the validated document', async () => {
    const refresh = delayedRefresh(PUT, GET, { [CURRENT]: ['AWSCURRENT'] }, { body: { ResourcePolicy: UPDATED } });
    const { calls } = openSecret({
      observe: refresh.operations,
      handler: (operation, input, request) =>
        operation === VALIDATE ? VALID : refresh.handler(operation, input, request),
    });
    await openPolicy();
    expect(await screen.findByText(NO_POLICY)).toBeVisible();
    const dialog = await editPolicy();
    enter(dialog, UPDATED);
    await validate(dialog);
    press(dialog, 'Save policy');
    await refresh.complete(order, 'Resource policy saved.');
    expect(screen.getByText(UPDATED)).toBeVisible();
    expect(calls).toHaveBeenCalledWith(PUT, { SecretId: NAME, ResourcePolicy: UPDATED });
  });

  it('shows the reread empty state and area success result after removal', async () => {
    const refresh = delayedRefresh(DELETE, GET, { [CURRENT]: ['AWSCURRENT'] }, { body: {} });
    const { calls } = openSecret({
      observe: refresh.operations,
      handler: (operation, input, request) =>
        refresh.handler(operation, input, request) ??
        (operation === GET ? { body: { ResourcePolicy: ORIGINAL } } : undefined),
    });
    await openPolicy();
    const dialog = await removePolicy();
    press(dialog, 'Remove resource policy');
    await refresh.complete(order, 'Resource policy removed.');
    expect(screen.getByText(NO_POLICY)).toBeVisible();
    expect(screen.queryByText(ORIGINAL)).not.toBeInTheDocument();
    expect(calls).toHaveBeenCalledWith(DELETE, { SecretId: NAME });
  });
});

describe('Block public policy', () => {
  const PUBLIC = ORIGINAL.replace('Deny', 'Allow');

  it('is off at the start, with its sentence, and a save with it off sends no BlockPublicPolicy', async () => {
    const { calls } = openSecret({ handler: (operation) => (operation === VALIDATE ? VALID : undefined) });
    await openPolicy();
    const dialog = await editPolicy();
    const box = required(dialogContent(dialog).findCheckbox(), 'Block public policy');
    expect(box.findNativeInput().getElement()).not.toBeChecked();
    expect(box.findLabel().getElement()).toHaveTextContent('Block public policy');
    expect(box.findDescription()?.getElement()).toHaveTextContent(
      'The emulator refuses a policy that lets any principal use the secret.',
    );
    enter(dialog, ORIGINAL);
    await validate(dialog);
    press(dialog, 'Save policy');
    await waitFor(() => expect(calls).toHaveBeenCalledWith(PUT, { SecretId: NAME, ResourcePolicy: ORIGINAL }));
  });

  it('sends BlockPublicPolicy true with a save when it is on', async () => {
    const { calls } = openSecret({ handler: (operation) => (operation === VALIDATE ? VALID : undefined) });
    await openPolicy();
    const dialog = await editPolicy();
    required(dialogContent(dialog).findCheckbox(), 'Block public policy').findNativeInput().click();
    enter(dialog, ORIGINAL);
    await validate(dialog);
    press(dialog, 'Save policy');
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith(PUT, { SecretId: NAME, ResourcePolicy: ORIGINAL, BlockPublicPolicy: true }),
    );
  });

  it('shows PublicPolicyException and keeps the editor text', async () => {
    const message = 'This resource policy contains an unsupported public principal.';
    openSecret({
      handler: (operation) =>
        operation === VALIDATE
          ? VALID
          : operation === PUT
            ? { body: { __type: 'PublicPolicyException', message }, status: 400 }
            : undefined,
    });
    await openPolicy();
    const dialog = await editPolicy();
    required(dialogContent(dialog).findCheckbox(), 'Block public policy').findNativeInput().click();
    enter(dialog, PUBLIC);
    await validate(dialog);
    press(dialog, 'Save policy');
    await expectAlert(dialogContent(dialog), 'PublicPolicyException');
    expect(policyField(dialog).getTextareaValue()).toBe(PUBLIC);
  });
});

describe('Public-access validation failure', () => {
  const PUBLIC = ORIGINAL.replace('Deny', 'Allow');
  const PUBLIC_CHECK = {
    CheckName: 'BlockPublicPolicyCheck',
    ErrorMessage: 'You can not attach a resource policy that grants Public access to your secret.',
  };
  const failing = (...errors: object[]) => ({
    body: { PolicyValidationPassed: false, ValidationErrors: errors },
  });

  async function validated(handler: (operation: string) => unknown, shown = 'BlockPublicPolicyCheck') {
    const secret = openSecret({ handler: handler as never });
    await openPolicy();
    const dialog = await editPolicy();
    enter(dialog, PUBLIC);
    press(dialog, 'Validate policy');
    await expectAlert(dialogContent(dialog), shown);
    return { ...secret, dialog };
  }

  it('keeps Save available, shows the result and says the box decides; box on shows the refusal, text kept', async () => {
    const message = 'This resource policy contains an unsupported public principal.';
    const { calls, dialog } = await validated((operation) =>
      operation === VALIDATE
        ? failing(PUBLIC_CHECK)
        : operation === PUT
          ? { body: { __type: 'PublicPolicyException', message }, status: 400 }
          : undefined,
    );
    expect(dialogContent(dialog).getElement()).toHaveTextContent(
      'with Block public policy on, the emulator refuses it',
    );
    expect(dialogButton(dialog, 'Save policy').isDisabled()).toBe(false);
    required(dialogContent(dialog).findCheckbox(), 'Block public policy').findNativeInput().click();
    press(dialog, 'Save policy');
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith(PUT, { SecretId: NAME, ResourcePolicy: PUBLIC, BlockPublicPolicy: true }),
    );
    await expectAlert(dialogContent(dialog), 'PublicPolicyException');
    expect(policyField(dialog).getTextareaValue()).toBe(PUBLIC);
  });

  it('saves with the box off, sending no BlockPublicPolicy', async () => {
    const { calls, dialog } = await validated((operation) =>
      operation === VALIDATE ? failing(PUBLIC_CHECK) : undefined,
    );
    press(dialog, 'Save policy');
    await waitFor(() => expect(calls).toHaveBeenCalledWith(PUT, { SecretId: NAME, ResourcePolicy: PUBLIC }));
  });

  const OTHER = { CheckName: 'Policy syntax', ErrorMessage: 'Missing Statement.' };
  it.each([
    ['alone', [OTHER]],
    ['with the public one', [PUBLIC_CHECK, OTHER]],
  ])('holds Save back when another check failed %s', async (_, errors) => {
    const { dialog } = await validated(
      (operation) => (operation === VALIDATE ? failing(...errors) : undefined),
      errors[0].CheckName,
    );
    expect(dialogButton(dialog, 'Save policy').isDisabled()).toBe(true);
  });

  it('needs a new validation after the text changes', async () => {
    const { dialog } = await validated((operation) => (operation === VALIDATE ? failing(PUBLIC_CHECK) : undefined));
    enter(dialog, UPDATED);
    expect(dialogButton(dialog, 'Save policy').isDisabled()).toBe(true);
  });
});

describe('Example policy', () => {
  const ARN = 'arn:aws:secretsmanager:us-east-1:123456789012:secret:dev/key-AbCdEf';

  function insertButton(dialog: PolicyDialog) {
    return dialogContent(dialog)
      .findAllButtons()
      .find((button) => button.getElement().textContent === 'Insert example');
  }

  it('offers an example built from the secret ARN when the secret has no policy, and sends nothing for it', async () => {
    const { calls } = openSecret({ metadata: { ARN } });
    await openPolicy();
    const dialog = await editPolicy();
    const insert = insertButton(dialog);
    if (insert === undefined) throw new Error('Missing Insert example');
    fireEvent.click(insert.getElement());
    const written = JSON.parse(policyField(dialog).getTextareaValue()) as {
      Statement: { Principal: { AWS: string }; Resource: string }[];
    };
    expect(written.Statement[0]?.Resource).toBe(ARN);
    expect(written.Statement[0]?.Principal.AWS).toBe('arn:aws:iam::123456789012:root');
    expect(insertButton(dialog)).toBeUndefined();
    expect(calls.mock.calls.some(([operation]) => operation === PUT)).toBe(false);
  });

  it('is not offered when the secret already has a policy', async () => {
    openSecret({
      metadata: { ARN },
      handler: (operation) => (operation === GET ? { body: { ResourcePolicy: ORIGINAL } } : undefined),
    });
    await openPolicy();
    const dialog = await editPolicy();
    expect(insertButton(dialog)).toBeUndefined();
  });

  it('is not offered when the emulator gave no ARN', async () => {
    openSecret();
    await openPolicy();
    const dialog = await editPolicy();
    expect(insertButton(dialog)).toBeUndefined();
  });

  it('asks before discarding when only Block public policy was turned on', async () => {
    openSecret();
    await openPolicy();
    const dialog = await editPolicy();
    required(dialogContent(dialog).findCheckbox(), 'Block public policy').findNativeInput().click();
    press(dialog, 'Cancel');
    expect(await findDialog('Discard what you entered?')).toBeDefined();
  });
});
