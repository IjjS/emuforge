import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { ChoiceSelect, optional } from '../../../components/choice-select';
import { DiscardDialog } from '../../../components/discard-dialog';
import { actionFailureItem } from '../../../components/failure-states';
import { nameIdentity } from '../../../components/name-identity';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import type { TagsFieldRef } from '../../../components/tags-field';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { checkTagRows } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { isMemcached, type ReplicationGroupChoice } from '../choice-api';
import { replicationGroupChoices } from '../choice-sources';
import { CreateStandaloneFields } from '../components/create-standalone-fields';
import { CREATE_CLUSTER, clusterPort, createCluster, isClusterId, positiveInteger } from '../create-api';
import { membershipRequest, standaloneDiffers, standaloneRequest, type CreateMode } from '../create-form-state';
import { useStandaloneFields } from '../create-validation';
import { CLUSTERS_PATH, CREATE_CLUSTER_TITLE, clusterPath } from '../paths';
import { clusterKey, clustersKey } from '../queries';

const ID_RULE =
  'Use 1–50 letters, digits or hyphens. Start with a letter. Do not end with a hyphen or use consecutive hyphens.';
const MEMBERSHIP_DESCRIPTION = 'This asks CreateCacheCluster to add a member to the selected group.';

export function CreateClusterPage({ connection }: ScreenPageProps) {
  useShowsResources('cache clusters');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const endpoint = connection.engineOrigin;
  const [mode, setMode] = useState<CreateMode>('standalone');
  const membership = mode === 'membership';
  const [id, setId] = useState('');
  const [group, setGroup] = useState<ReplicationGroupChoice>();
  const fields = useStandaloneFields(endpoint, !membership);
  const { form } = fields;
  const [token, setToken] = useState('');
  const [reveal, setReveal] = useState(false);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const [failures, setFailures] = useState<
    Partial<Record<CreateMode, { reason: ReturnType<typeof failureOf>; title: string }>>
  >({});
  const idRef = useRef<InputProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const failureRef = useRef<AlertProps.Ref>(null);

  const failure = failures[mode];
  const unavailable = failure?.reason.kind === 'not-implemented';
  const idError = id === '' ? 'Enter cluster ID.' : isClusterId(id) ? undefined : ID_RULE;
  const blocked = !membership && fields.blocked;
  const differs = mode !== 'standalone' || id !== '' || group !== undefined || token !== '' || standaloneDiffers(form);

  useEffect(() => {
    if (failure !== undefined) failureRef.current?.focus();
  }, [failure]);

  function clearToken() {
    setToken('');
    setReveal(false);
  }

  function handleMode(value: string) {
    if (busy.current) return;
    clearToken();
    setTried(false);
    setMode(value === 'membership' ? 'membership' : 'standalone');
  }

  function handleCancel() {
    if (busy.current) return;
    if (differs) setAsking(true);
    else void navigate(CLUSTERS_PATH);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy.current || unavailable || blocked) return;
    setTried(true);
    if (idError !== undefined) {
      idRef.current?.focus();
      return;
    }
    const tags = checkTagRows(form.tags, undefined, { blankRows: true });
    if (membership) {
      if (group === undefined) return;
    } else {
      const count = positiveInteger(form.count);
      if (
        form.engine === undefined ||
        form.version === undefined ||
        form.type.trim() === '' ||
        (isMemcached(form.engine.Engine) && count === undefined) ||
        (form.port !== '' && clusterPort(form.port) === undefined) ||
        (form.placement === 'single' && form.zone === undefined) ||
        (form.placement === 'per-node' && Object.keys(form.zones).length !== count)
      )
        return;
      if (tags.firstInvalid !== undefined) {
        tagsRef.current?.focusKey(tags.firstInvalid);
        return;
      }
    }
    const title =
      membership && group !== undefined
        ? `Could not add ${nameIdentity(id)} to replication group ${nameIdentity(group.ReplicationGroupId)}.`
        : `Could not create cache cluster ${nameIdentity(id)}.`;
    if (endpoint === undefined) {
      setFailures((previous) => ({
        ...previous,
        [mode]: { title, reason: { kind: 'engine-did-not-answer', operation: CREATE_CLUSTER } },
      }));
      return;
    }

    busy.current = true;
    setPending(true);
    setFailures((previous) => ({ ...previous, [mode]: undefined }));
    const signal = pageSignal();
    const input =
      membership && group !== undefined ? membershipRequest(id, group) : standaloneRequest(id, form, tags.tags, token);
    clearToken();
    try {
      const storedId = await createCluster(endpoint, input, signal);
      if (signal.aborted) return;
      flash.handOver(clusterPath(storedId), [
        { type: 'success', content: `Creation requested for ${nameIdentity(storedId)}.` },
      ]);
      void queryClient.invalidateQueries({ queryKey: clustersKey(), refetchType: 'none' });
      void queryClient.invalidateQueries({ queryKey: clusterKey(storedId), refetchType: 'none' });
    } catch (error) {
      if (signal.aborted) return;
      setFailures((previous) => ({ ...previous, [mode]: { reason: failureOf(error, CREATE_CLUSTER), title } }));
    } finally {
      busy.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  const feedback = failure && actionFailureItem(failure.reason, failure.title, endpoint);

  return (
    <SpaceBetween size="l">
      <Header variant="h1">{CREATE_CLUSTER_TITLE}</Header>
      <form
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
        noValidate
      >
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" formAction="none" onClick={handleCancel} disabled={pending}>
                Cancel
              </Button>
              <Button
                variant="primary"
                formAction="submit"
                loading={pending}
                loadingText="Requesting creation"
                disabled={unavailable || blocked}
              >
                {membership ? 'Add to replication group' : CREATE_CLUSTER_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Cluster configuration</Header>}>
              <SpaceBetween size="m">
                <FormField label="Creation mode">
                  <RadioGroup
                    value={mode}
                    onChange={({ detail }) => handleMode(detail.value)}
                    items={[
                      {
                        value: 'standalone',
                        label: 'Standalone',
                        description: 'Create a cluster with its own settings.',
                        disabled: pending,
                      },
                      {
                        value: 'membership',
                        label: 'Add to replication group',
                        description: MEMBERSHIP_DESCRIPTION,
                        disabled: pending,
                      },
                    ]}
                  />
                </FormField>
                <FormField
                  label="Cluster ID"
                  constraintText={ID_RULE}
                  {...optional({ errorText: tried ? idError : undefined })}
                >
                  <Input ref={idRef} value={id} onChange={({ detail }) => setId(detail.value)} />
                </FormField>
                {membership && (
                  <FormField
                    label="Replication group"
                    {...optional({ errorText: tried && group === undefined ? 'Choose replication group.' : undefined })}
                  >
                    <ChoiceSelect
                      connection={connection}
                      source={replicationGroupChoices(endpoint)}
                      things="replication groups"
                      placeholder="Choose replication group"
                      none="No replication groups available"
                      value={group}
                      onChange={setGroup}
                    />
                  </FormField>
                )}
              </SpaceBetween>
            </Container>
            {!membership && (
              <CreateStandaloneFields
                connection={connection}
                fields={fields}
                tried={tried}
                tagsRef={tagsRef}
                token={token}
                reveal={reveal}
                pending={pending}
                onToken={setToken}
                onReveal={setReveal}
              />
            )}
            {failure !== undefined && feedback !== undefined && (
              <div role="alert">
                <Alert
                  ref={failureRef}
                  type={feedback.type}
                  header={failure.reason.kind === 'other' ? failure.title : feedback.header}
                >
                  {feedback.content}
                </Alert>
              </div>
            )}
          </SpaceBetween>
        </Form>
      </form>
      <DiscardDialog
        visible={asking}
        onAnswer={(answer) => {
          setAsking(false);
          if (answer === 'discard') {
            clearToken();
            void navigate(CLUSTERS_PATH);
          }
        }}
      />
    </SpaceBetween>
  );
}
