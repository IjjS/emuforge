import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog } from '../../../components/discard-dialog';
import { actionFailureItem } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { checkTagRows } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { ConfigurationSetField } from '../components/configuration-set-field';
import { CreateDkimField } from '../components/create-dkim-field';
import { CREATE_EMAIL_IDENTITY, createEmailIdentity } from '../create-api';
import { createFormChanged, createFormInput, identityKind, INITIAL_CREATE_FORM } from '../create-form';
import { IDENTITIES_PATH, identityPath } from '../paths';
import { useInvalidateEmailIdentityReads } from '../queries';

const CREATE_FAILURE = 'Could not create the email identity';

export function CreateIdentityPage({ connection }: ScreenPageProps) {
  useShowsResources('email identities');
  const { engineOrigin } = connection;
  const navigate = useNavigate();
  const follow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const invalidate = useInvalidateEmailIdentityReads();
  const [form, setForm] = useState(INITIAL_CREATE_FORM);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);
  const nameRef = useRef<InputProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const tags = checkTagRows(form.rows);

  function showFailure(failure: RequestFailure) {
    const item = actionFailureItem(failure, CREATE_FAILURE, engineOrigin);
    if (failure.kind === 'not-implemented') {
      setUnavailable(true);
      flash.show([item]);
      return;
    }
    const connectionFailure = failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer';
    flash.show([
      {
        ...item,
        header: CREATE_FAILURE,
        content: (
          <SpaceBetween size="xxs">
            {failure.kind !== 'other' && item.header}
            {item.content}
            {connectionFailure && (
              <Link href="/" onFollow={follow}>
                Connection status
              </Link>
            )}
          </SpaceBetween>
        ),
      },
    ]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || askDiscard || unavailable) return;
    setTried(true);
    if (form.name === '') {
      nameRef.current?.focus();
      return;
    }
    if (tags.firstInvalid !== undefined) {
      tagsRef.current?.focusKey(tags.firstInvalid);
      return;
    }
    if (engineOrigin === undefined) {
      showFailure({ kind: 'engine-did-not-answer', operation: CREATE_EMAIL_IDENTITY });
      return;
    }
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    try {
      await createEmailIdentity(engineOrigin, createFormInput(form, tags.tags), signal);
      if (signal.aborted) return;
      invalidate(form.name);
      flash.handOver(identityPath(form.name), [
        {
          type: 'success',
          content: (
            <>
              Email identity <NameText name={form.name} /> created.
            </>
          ),
        },
      ]);
    } catch (error) {
      if (!signal.aborted) showFailure(failureOf(error, CREATE_EMAIL_IDENTITY));
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  function leave() {
    void navigate(IDENTITIES_PATH);
  }

  return (
    <>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <Form
          header={<Header variant="h1">Create email identity</Header>}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (inFlight.current) return;
                  if (createFormChanged(form)) setAskDiscard(true);
                  else leave();
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" formAction="submit" loading={pending} disabled={unavailable}>
                Create
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Identity details</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label="Email address or domain"
                  errorText={tried && form.name === '' ? 'Enter an email address or domain.' : undefined}
                >
                  <Input
                    ref={nameRef}
                    value={form.name}
                    ariaRequired
                    readOnly={pending}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail: { value: name } }) =>
                      setForm((current) => ({
                        ...current,
                        name,
                        keyLength: identityKind(name) === 'domain' ? current.keyLength : undefined,
                      }))
                    }
                  />
                </FormField>
                <ConfigurationSetField
                  connection={connection}
                  mode="create"
                  value={form.configurationSet}
                  held={pending ? 'Creating email identity' : undefined}
                  onChange={(configurationSet) => {
                    if (!inFlight.current) setForm((current) => ({ ...current, configurationSet }));
                  }}
                />
                <CreateDkimField
                  name={form.name}
                  value={form.keyLength}
                  pending={pending}
                  onChange={(keyLength) => setForm((current) => ({ ...current, keyLength }))}
                />
              </SpaceBetween>
            </Container>
            <TagsField
              header="Tags"
              ref={tagsRef}
              rows={form.rows}
              errors={tried ? tags.errors : undefined}
              onChange={(rows) => setForm((current) => ({ ...current, rows }))}
              disabled={pending}
            />
          </SpaceBetween>
        </Form>
      </form>
      <DiscardDialog
        visible={askDiscard}
        onAnswer={(answer) => {
          setAskDiscard(false);
          if (answer === 'discard') leave();
        }}
      />
    </>
  );
}
