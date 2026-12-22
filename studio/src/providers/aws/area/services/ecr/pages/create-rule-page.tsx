import { UpstreamRegistry } from '@aws-sdk/client-ecr';
import Alert from '@cloudscape-design/components/alert';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { actionFailureItem } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { OptionalRuleLabel, RuleAuthFields } from '../components/rule-auth-fields';
import { checkRuleForm, createRuleInput, INITIAL_RULE_FORM, PREFIX_RULE, ruleFormDiffers } from '../rule-form';
import { RULES_PATH } from '../rule-paths';
import { CREATE_RULE, createRule } from '../rules-api';
import { invalidateRuleQueries } from '../rules-queries';

const TITLE = 'Create pull through cache rule';
const URL_ONLY = { value: '', label: 'Use URL only', description: 'Send the URL without a registry type.' };
const REGISTRY_OPTIONS: SelectProps.Option[] = [
  URL_ONLY,
  ...Object.values(UpstreamRegistry).map((value) => ({
    value,
    label: value,
    description: `Send ${value} as the upstream registry type.`,
  })),
];

export function CreateRulePage({ connection }: ScreenPageProps) {
  useShowsResources('pull through cache rules');
  const navigate = useNavigate();
  const flash = usePageFlash();
  const queryClient = useQueryClient();
  const pageSignal = usePageSignal();
  const endpoint = connection.engineOrigin;

  const [form, setForm] = useState(INITIAL_RULE_FORM);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const inFlight = useRef(false);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const restoreCancelFocus = useRef(false);

  const errors = checkRuleForm(form);
  const shown = tried ? errors : undefined;
  const unavailable = failure?.kind === 'not-implemented';
  const feedback = failure && actionFailureItem(failure, CREATE_RULE, endpoint);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || unavailable || asking) return;
    setFailure(undefined);
    if (Object.values(errors).some((error) => error !== undefined)) {
      const formElement = event.currentTarget;
      // Commit the errors before focusing so the input already describes the error.
      flushSync(() => setTried(true));
      const firstInvalid = formElement.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
      firstInvalid?.focus({ preventScroll: true });
      // Center the field so its label clears the sticky header too.
      firstInvalid?.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' });
      return;
    }
    setTried(true);
    if (endpoint === undefined) {
      setFailure({ kind: 'engine-did-not-answer', operation: CREATE_RULE });
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    try {
      const created = await createRule(endpoint, createRuleInput(form), signal);
      if (signal.aborted) return;
      const prefix = created.ecrRepositoryPrefix ?? form.prefix;
      await invalidateRuleQueries(queryClient, endpoint, prefix);
      if (!signal.aborted) {
        flash.handOver(RULES_PATH, [
          {
            type: 'success',
            content: (
              <>
                Rule <ValueText kind="name" value={prefix} /> created.
              </>
            ),
          },
        ]);
      }
    } catch (error) {
      if (!signal.aborted) setFailure(failureOf(error, CREATE_RULE));
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  useEffect(() => {
    if (!asking && restoreCancelFocus.current) {
      restoreCancelFocus.current = false;
      cancelRef.current?.focus();
    }
  }, [asking]);

  function handleCancel() {
    if (ruleFormDiffers(form)) setAsking(true);
    else void navigate(RULES_PATH);
  }

  function handleDiscardAnswer(answer: DiscardAnswer) {
    if (answer === 'discard') void navigate(RULES_PATH);
    else restoreCancelFocus.current = true;
    setAsking(false);
  }

  return (
    <SpaceBetween size="l">
      <Header variant="h1">{TITLE}</Header>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button variant="primary" loading={pending} loadingText="Creating rule" disabled={unavailable}>
                Create rule
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Rule settings</Header>}>
              <SpaceBetween size="l">
                <FormField label="ECR repository prefix" constraintText={PREFIX_RULE} errorText={shown?.prefix}>
                  <Input
                    value={form.prefix}
                    disabled={pending}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => setForm((current) => ({ ...current, prefix: detail.value }))}
                  />
                </FormField>
                <FormField
                  label="Upstream registry URL"
                  constraintText="Enter a registry host such as public.ecr.aws."
                  errorText={shown?.host}
                >
                  <Input
                    value={form.host}
                    disabled={pending}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => setForm((current) => ({ ...current, host: detail.value }))}
                  />
                </FormField>
                <FormField label={<OptionalRuleLabel>Upstream registry</OptionalRuleLabel>}>
                  <Select
                    options={REGISTRY_OPTIONS}
                    selectedOption={REGISTRY_OPTIONS.find(({ value }) => value === form.registry) ?? URL_ONLY}
                    triggerVariant="option"
                    disabled={pending}
                    onChange={({ detail }) => {
                      const value = detail.selectedOption.value as UpstreamRegistry | '';
                      setForm((current) => ({ ...current, registry: value === '' ? undefined : value }));
                    }}
                  />
                </FormField>
                <FormField
                  label={<OptionalRuleLabel>Upstream repository prefix</OptionalRuleLabel>}
                  constraintText={PREFIX_RULE}
                  errorText={shown?.upstreamPrefix}
                >
                  <Input
                    value={form.upstreamPrefix}
                    disabled={pending}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => setForm((current) => ({ ...current, upstreamPrefix: detail.value }))}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Authentication</Header>}>
              <RuleAuthFields
                connection={connection}
                value={form}
                disabled={pending}
                onChange={({ credential, role }) => setForm((current) => ({ ...current, credential, role }))}
              />
            </Container>
            {feedback && (
              <div role="alert">
                <Alert type={feedback.type} header={feedback.header}>
                  {failure.kind === 'engine-did-not-answer' && `${CREATE_RULE} failed. Check the engine.`}
                  {failure.kind === 'emulator-did-not-answer' && `${CREATE_RULE} failed. Check the emulator. `}
                  {feedback.content}
                </Alert>
              </div>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </SpaceBetween>
  );
}
