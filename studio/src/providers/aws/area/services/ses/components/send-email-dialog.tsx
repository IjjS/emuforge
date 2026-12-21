import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useId, useRef, useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { NameText } from '../../../components/name-text';
import { failureOf } from '../../../components/use-token-listing';
import type { SenderKind } from '../api';
import { CREATE_IDENTITY_PATH } from '../paths';
import { SEND_EMAIL, sendEmail } from '../send-api';
import { INITIAL_SEND_FORM, sendFormInput, type SendForm } from '../send-form';
import { useSettingsWrite } from './settings';

const REQUIRED_FIELDS = {
  localPart: 'Enter a local part.',
  to: 'Enter a recipient.',
  subject: 'Enter a subject.',
  message: 'Enter a message.',
};

interface SendEmailDialogProps {
  name: string;
  kind: SenderKind;
  endpoint: string | undefined;
  draft: SendForm | undefined;
  onAccepted: (messageId: string | undefined) => void;
  onUnavailable: () => void;
  onDismiss: (draft: SendForm | undefined) => void;
}

export function SendEmailDialog({
  name,
  kind,
  endpoint,
  draft,
  onAccepted,
  onUnavailable,
  onDismiss,
}: SendEmailDialogProps) {
  const [form, setForm] = useState(draft ?? INITIAL_SEND_FORM);
  const [rejection, setRejection] = useState<'none' | 'previous' | 'current'>(
    draft === undefined ? 'none' : 'previous',
  );
  const [tried, setTried] = useState(false);
  const fromLabelId = useId();
  const localPartRef = useRef<InputProps.Ref>(null);
  const toRef = useRef<InputProps.Ref>(null);
  const subjectRef = useRef<InputProps.Ref>(null);
  const messageRef = useRef<TextareaProps.Ref>(null);
  const messageId = useRef<string | undefined>(undefined);
  const write = useSettingsWrite(
    endpoint,
    SEND_EMAIL,
    'Could not send the test email',
    () => onAccepted(messageId.current),
    onUnavailable,
  );

  function errorText(field: keyof SendForm) {
    return tried && form[field] === '' ? REQUIRED_FIELDS[field] : undefined;
  }

  function handleChange(field: keyof SendForm, value: string) {
    if (!write.inFlight.current) setForm((current) => ({ ...current, [field]: value }));
  }

  function handleDismiss() {
    if (!write.inFlight.current) onDismiss(rejection === 'none' ? undefined : form);
  }

  function handleSend() {
    if (write.inFlight.current || write.unavailable || kind === 'unavailable') return;
    setTried(true);
    const fields = [
      ...(kind === 'local-part' ? [{ value: form.localPart, ref: localPartRef }] : []),
      { value: form.to, ref: toRef },
      { value: form.subject, ref: subjectRef },
      { value: form.message, ref: messageRef },
    ];
    const firstInvalid = fields.find(({ value }) => value === '');
    if (firstInvalid !== undefined) {
      firstInvalid.ref.current?.focus();
      return;
    }

    const input = sendFormInput(name, kind, form);
    if (rejection === 'current') setRejection('previous');
    void write.run(async (origin, signal) => {
      try {
        const result = await sendEmail(origin, input, signal);
        messageId.current = result.MessageId;
      } catch (error) {
        if (!signal.aborted) {
          const failure = failureOf(error, SEND_EMAIL);
          if (failure.kind === 'other' && !failure.sessionRefused && failure.code === 'MessageRejected') {
            setRejection('current');
          }
        }
        throw error;
      }
    });
  }

  return (
    <AreaModal
      visible
      header="Send test email"
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={write.pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={write.pending}
              disabled={write.unavailable || kind === 'unavailable'}
              onClick={handleSend}
            >
              Send
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box>Send a plain text message to one recipient.</Box>
        {write.feedback && (
          <SpaceBetween size="xs">
            {write.feedback}
            {rejection === 'current' && (
              <Link href={CREATE_IDENTITY_PATH} target="_blank" external externalIconAriaLabel="opens in a new tab">
                Create email identity
              </Link>
            )}
          </SpaceBetween>
        )}
        <div role="group" aria-labelledby={fromLabelId}>
          <SpaceBetween size="xxs">
            <Box variant="awsui-key-label" nativeAttributes={{ id: fromLabelId }}>
              From
            </Box>
            {kind === 'local-part' ? (
              <FormField
                label="Local part"
                description={
                  form.localPart === '' ? (
                    <>
                      Sender domain <NameText name={`@${name}`} />
                    </>
                  ) : (
                    <>
                      Sends from <NameText name={`${form.localPart}@${name}`} />
                    </>
                  )
                }
                errorText={errorText('localPart')}
              >
                <Input
                  ref={localPartRef}
                  value={form.localPart}
                  ariaRequired
                  readOnly={write.pending}
                  autoComplete={false}
                  spellcheck={false}
                  onChange={({ detail }) => handleChange('localPart', detail.value)}
                />
              </FormField>
            ) : kind === 'fixed-address' ? (
              <NameText name={name} />
            ) : (
              <Box>Sender type unavailable.</Box>
            )}
          </SpaceBetween>
        </div>
        <FormField label="To" errorText={errorText('to')}>
          <Input
            ref={toRef}
            value={form.to}
            ariaRequired
            readOnly={write.pending}
            autoComplete={false}
            spellcheck={false}
            onChange={({ detail }) => handleChange('to', detail.value)}
          />
        </FormField>
        <FormField label="Subject" errorText={errorText('subject')}>
          <Input
            ref={subjectRef}
            value={form.subject}
            ariaRequired
            readOnly={write.pending}
            onChange={({ detail }) => handleChange('subject', detail.value)}
          />
        </FormField>
        <FormField label="Message" errorText={errorText('message')}>
          <Textarea
            ref={messageRef}
            value={form.message}
            ariaRequired
            readOnly={write.pending}
            onChange={({ detail }) => handleChange('message', detail.value)}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
