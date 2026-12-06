import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import RadioGroup from '@cloudscape-design/components/radio-group';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { ChoiceSelect } from '../../../components/choice-select';
import { DiscardDialog } from '../../../components/discard-dialog';
import { actionFailureItem, readFailureState } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { usePageHelp } from '../../../components/page-help';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { VpcChoice } from '../../../lib/ec2-network-choices';
import type { ScreenPageProps } from '../../../screens';
import { CREATE_HOSTED_ZONE, createHostedZone } from '../create-api';
import { ZONES_PATH, zonePath } from '../paths';
import { useInvalidateHostedZoneReads } from '../queries';
import { vpcChoices } from '../vpc-choices';
import {
  checkZoneForm,
  INITIAL_ZONE_FORM,
  zoneFormChanged,
  zoneFormInput,
  ZONE_COMMENT_RULE,
  ZONE_NAME_RULE,
  type ZoneForm,
} from '../zone-form';

const ZONE_TYPES = [
  {
    value: 'public',
    label: 'Public',
    description: 'Holds records for a domain name. The emulator gives the zone four name servers.',
  },
  {
    value: 'private',
    label: 'Private',
    description: 'Holds records for one VPC of the emulator. The emulator still gives the zone four name servers.',
  },
];

export function CreateZonePage({ connection }: ScreenPageProps) {
  useShowsResources('hosted zones');
  const { engineOrigin } = connection;
  const navigate = useNavigate();
  const openHelp = usePageHelp();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const invalidate = useInvalidateHostedZoneReads();
  const [fields, setFields] = useState(() => ({
    name: INITIAL_ZONE_FORM.name,
    comment: INITIAL_ZONE_FORM.comment,
    type: INITIAL_ZONE_FORM.type,
  }));
  const [vpc, setVpc] = useState<VpcChoice>();
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const [refusal, setRefusal] = useState<{ field: 'name' | 'vpcId'; message: string }>();
  const inFlight = useRef(false);
  const nameInput = useRef<InputProps.Ref>(null);
  const commentInput = useRef<TextareaProps.Ref>(null);
  const vpcInput = useRef<SelectProps.Ref>(null);

  const form = { ...fields, vpcId: vpc?.id };
  const { errors, firstInvalid } = checkZoneForm(form);
  const unavailable = failure?.kind === 'not-implemented';
  const feedback = failure && actionFailureItem(failure, CREATE_HOSTED_ZONE, engineOrigin);
  const emulatorStatus =
    failure?.kind === 'emulator-did-not-answer' && connection.result?.kind === 'emulator-unreachable'
      ? readFailureState(failure, connection, 'hosted zone').first
      : undefined;

  useEffect(() => {
    if (pending) return;
    if (refusal?.field === 'name') nameInput.current?.focus();
    if (refusal?.field === 'vpcId') vpcInput.current?.focus();
  }, [pending, refusal]);

  function changeField<K extends 'name' | 'comment' | 'type'>(field: K, value: ZoneForm[K]) {
    if (inFlight.current) return;
    if (refusal?.field === field || (field === 'type' && value === 'public' && refusal?.field === 'vpcId')) {
      setRefusal(undefined);
    }
    if (field === 'type' && value === 'public') setVpc(undefined);
    setFields((current) => ({ ...current, [field]: value }));
  }

  function changeVpc(choice: VpcChoice | undefined) {
    if (inFlight.current) return;
    if (refusal?.field === 'vpcId') setRefusal(undefined);
    setVpc(choice);
  }

  function leave() {
    void navigate(ZONES_PATH);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || unavailable || askDiscard) return;
    setTried(true);
    if (firstInvalid !== undefined) {
      const inputs = { name: nameInput, comment: commentInput, vpcId: vpcInput };
      inputs[firstInvalid].current?.focus();
      return;
    }
    if (engineOrigin === undefined) {
      setFailure({ kind: 'engine-did-not-answer', operation: CREATE_HOSTED_ZONE });
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    setRefusal(undefined);
    try {
      const result = await createHostedZone(engineOrigin, zoneFormInput(form), signal);
      if (signal.aborted) return;
      if (result.kind === 'created') {
        invalidate(result.id);
        flash.handOver(zonePath(result.id), [
          {
            type: 'success',
            content: (
              <>
                Hosted zone <ValueText kind="name" value={result.name} /> created.
              </>
            ),
          },
        ]);
        return;
      }

      const message = refusalMessage(result.failure);
      if (message === undefined) {
        setFailure(result.failure);
      } else {
        setRefusal({ field: result.kind === 'name-refused' ? 'name' : 'vpcId', message });
      }
    } catch (error) {
      if (!signal.aborted) setFailure(failureOf(error, CREATE_HOSTED_ZONE));
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          header={
            <Header
              variant="h1"
              info={
                <Link variant="info" ariaLabel="Info" onFollow={() => openHelp()}>
                  Info
                </Link>
              }
            >
              Create hosted zone
            </Header>
          }
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (inFlight.current) return;
                  if (zoneFormChanged(form)) setAskDiscard(true);
                  else leave();
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" formAction="submit" loading={pending} disabled={unavailable}>
                Create hosted zone
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Zone</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label="Name"
                  description="The emulator stores the name in lower case with a dot at the end."
                  constraintText={ZONE_NAME_RULE}
                  errorText={refusal?.field === 'name' ? refusal.message : tried && errors.name}
                >
                  <Input
                    ref={nameInput}
                    value={form.name}
                    ariaRequired
                    readOnly={pending}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => changeField('name', detail.value)}
                  />
                </FormField>
                <FormField
                  label="Comment - optional"
                  constraintText={ZONE_COMMENT_RULE}
                  errorText={tried && errors.comment}
                >
                  <Textarea
                    ref={commentInput}
                    value={form.comment}
                    readOnly={pending}
                    onChange={({ detail }) => changeField('comment', detail.value)}
                  />
                </FormField>
                <FormField label="Type">
                  <RadioGroup
                    items={ZONE_TYPES}
                    value={form.type}
                    readOnly={pending}
                    onChange={({ detail }) => changeField('type', detail.value === 'private' ? 'private' : 'public')}
                  />
                </FormField>
                <FormField label="VPC" errorText={refusal?.field === 'vpcId' ? refusal.message : tried && errors.vpcId}>
                  <ChoiceSelect
                    source={vpcChoices(engineOrigin)}
                    connection={connection}
                    selectRef={vpcInput}
                    value={vpc}
                    onChange={changeVpc}
                    things="VPCs"
                    placeholder="Choose a VPC"
                    none="No VPCs in the emulator"
                    lockedBy={form.type === 'public' ? 'Private' : undefined}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            {feedback && (
              <Alert type={feedback.type === 'info' ? 'info' : 'error'} header={emulatorStatus ?? feedback.header}>
                {feedback.content}
              </Alert>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {askDiscard && (
        <DiscardDialog
          visible
          onAnswer={(answer) => {
            setAskDiscard(false);
            if (answer === 'discard') leave();
          }}
        />
      )}
    </>
  );
}
