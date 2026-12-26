import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router';

import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { actionFailureItem, CodeAndMessage } from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { checkTagRows } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { imageChoices } from '../choices-queries';
import { Ec2ReadSelect } from '../components/ec2-read-choice';
import { unavailableRead } from '../components/ec2-read-unavailable';
import { TemplateAdvanced } from '../components/template-create-advanced';
import { TemplateNetwork } from '../components/template-create-network';
import { TemplateReadFailure } from '../components/template-create-read-failure';
import { TemplateSettingField } from '../components/template-create-setting';
import { CREATE_TEMPLATE_OPERATION, typeFitsTemplate, type TemplateWarning } from '../template-create-api';
import {
  templateKeyPairChoices,
  templateProfileChoices,
  templateTypeChoices,
  useCreateTemplate,
  useTemplateDefaultVpc,
  useTemplateOfferings,
} from '../template-create-choices';
import {
  EMPTY_TEMPLATE,
  newTemplateOf,
  TEMPLATE_NAME_RULE,
  templateErrors,
  templateFormChanged,
  templateZone,
  uncheckedTypeWarning,
  VERSION_DESCRIPTION_RULE,
  type TemplateForm,
} from '../template-create-form';
import { TEMPLATE_SETTINGS } from '../template-create-settings';
import { CREATE_TEMPLATE_TITLE, TEMPLATES_PATH, TEMPLATES_WORD } from '../template-list-format';

const CREATING = 'Creating launch template';
const NO_TYPES: ReadonlySet<string> = new Set();

function warningItem({ code, message }: TemplateWarning): FlashItem {
  return {
    type: 'warning',
    header: 'The emulator saved the template with a warning',
    content: code === undefined ? message : <CodeAndMessage code={code} message={message} />,
  };
}

/**
 * `/aws/ec2/launch-templates/create`: saves an image and optional settings as a launch template and returns to the
 * list with its ID and any warning. It launches nothing. The instance type follows the image and the zone: a type that
 * fits neither is cleared, and nothing is sent while a chosen type is still checked. The default network's groups follow
 * the default VPC the same way.
 */
export function CreateTemplatePage({ connection }: ScreenPageProps) {
  useShowsResources(TEMPLATES_WORD);
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const endpoint = connection.engineOrigin;
  const create = useCreateTemplate(endpoint);

  const [form, setForm] = useState<TemplateForm>(EMPTY_TEMPLATE);
  const [clearedType, setClearedType] = useState<string>();
  const [clearedGroups, setClearedGroups] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState(false);
  const [asking, setAsking] = useState(false);
  const [kept, setKept] = useState(0);
  const busy = useRef(false);

  const defaultVpc = useTemplateDefaultVpc(connection);
  const zone = templateZone(form);
  const offerings = useTemplateOfferings(connection, zone);
  const architecture = form.image?.architecture;
  if (form.type !== undefined && !typeFitsTemplate(form.type, { architecture, offerings: offerings.value })) {
    setClearedType(form.type.type);
    setForm((current) => ({ ...current, type: undefined }));
  }
  const checkingType = form.type !== undefined && zone !== undefined && offerings.value === undefined;
  let typeWarning =
    clearedType === undefined ? undefined : `${clearedType} was cleared because it doesn’t fit the image or the zone.`;
  if (form.type !== undefined && zone !== undefined && offerings.failure !== undefined) {
    typeWarning = uncheckedTypeWarning(form, form.type.type, zone, unavailableRead(offerings.failure) === undefined);
  }
  if (
    form.defaultGroups.length > 0 &&
    defaultVpc.value !== undefined &&
    defaultVpc.value?.id !== form.defaultGroupsVpc
  ) {
    setClearedGroups(true);
    setForm((current) => ({ ...current, defaultGroups: [], defaultGroupsVpc: undefined }));
  }
  const checkingGroups =
    form.network === 'default' && form.defaultGroups.length > 0 && defaultVpc.value?.id !== form.defaultGroupsVpc;
  const checking = checkingType || checkingGroups;

  const change = (update: Partial<TemplateForm>) => setForm((current) => ({ ...current, ...update }));

  const cancelRef = useRef<ButtonProps.Ref>(null);
  const failureRef = useRef<AlertProps.Ref>(null);
  const nameRef = useRef<InputProps.Ref>(null);
  const versionRef = useRef<InputProps.Ref>(null);
  const templateTagsRef = useRef<TagsFieldRef>(null);
  const imageRef = useRef<SelectProps.Ref>(null);
  const vpcRef = useRef<SelectProps.Ref>(null);
  const subnetRef = useRef<SelectProps.Ref>(null);
  const instanceTagsRef = useRef<TagsFieldRef>(null);
  const volumeTagsRef = useRef<TagsFieldRef>(null);
  const coreRef = useRef<InputProps.Ref>(null);
  const threadsRef = useRef<InputProps.Ref>(null);
  const hopRef = useRef<InputProps.Ref>(null);

  useEffect(() => {
    if (kept > 0) cancelRef.current?.focus();
  }, [kept]);
  useEffect(() => {
    if (failure !== undefined) failureRef.current?.focus();
  }, [failure]);

  const found = templateErrors(form);
  const errors = tried ? found : {};
  const templateTags = checkTagRows(form.templateTags);
  const instanceTags = checkTagRows(form.instanceTags);
  const volumeTags = checkTagRows(form.volumeTags);

  /** Focuses the first field, in the page's order, that a check refused; whether there was one. */
  const focusInvalid = (): boolean => {
    const invalidAdvanced = found.coreCount ?? found.threadsPerCore ?? found.hopLimit;
    if (invalidAdvanced !== undefined) flushSync(() => setAdvanced(true));
    const fields: [unknown, () => void][] = [
      [found.name, () => nameRef.current?.focus()],
      [found.versionDescription, () => versionRef.current?.focus()],
      [templateTags.firstInvalid, () => templateTagsRef.current?.focusKey(templateTags.firstInvalid ?? 0)],
      [found.image, () => imageRef.current?.focus()],
      [found.vpc, () => vpcRef.current?.focus()],
      [found.subnet, () => subnetRef.current?.focus()],
      [instanceTags.firstInvalid, () => instanceTagsRef.current?.focusKey(instanceTags.firstInvalid ?? 0)],
      [volumeTags.firstInvalid, () => volumeTagsRef.current?.focusKey(volumeTags.firstInvalid ?? 0)],
      [found.coreCount, () => coreRef.current?.focus()],
      [found.threadsPerCore, () => threadsRef.current?.focus()],
      [found.hopLimit, () => hopRef.current?.focus()],
    ];
    const first = fields.find(([invalid]) => invalid !== undefined);
    first?.[1]();
    return first !== undefined;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy.current || asking || unavailable || checking || endpoint === undefined) return;
    setTried(true);
    if (focusInvalid() || form.image === undefined) return;

    const signal = pageSignal();
    busy.current = true;
    setFailure(undefined);
    setPending(true);
    try {
      const { id, warnings } = await create(
        newTemplateOf(form, form.image, {
          template: templateTags.tags,
          instance: instanceTags.tags,
          volume: volumeTags.tags,
        }),
        signal,
      );
      if (signal.aborted) return;
      flash.handOver(TEMPLATES_PATH, [
        { type: 'success', content: `Created launch template ${id}.` },
        ...warnings.map(warningItem),
      ]);
    } catch (error) {
      if (signal.aborted) return;
      busy.current = false;
      setPending(false);
      const reason = failureOf(error, CREATE_TEMPLATE_OPERATION);
      setFailure(actionFailureItem(reason, CREATE_TEMPLATE_TITLE, endpoint));
      setUnavailable(reason.kind === 'not-implemented');
    }
  };

  const handleCancel = () => {
    if (busy.current) return;
    if (templateFormChanged(form)) setAsking(true);
    else void navigate(TEMPLATES_PATH);
  };

  const handleDiscardAnswer = (answer: DiscardAnswer) => {
    setAsking(false);
    if (answer === 'discard') void navigate(TEMPLATES_PATH);
    else setKept((count) => count + 1);
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Save an image and settings to launch instances from later. Creating a template launches nothing."
      >
        {CREATE_TEMPLATE_TITLE}
      </Header>
      <form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                loadingText={CREATING}
                disabled={unavailable || checking || endpoint === undefined}
              >
                {CREATE_TEMPLATE_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Template</Header>}>
              <SpaceBetween size="l">
                <FormField label="Template name" constraintText={TEMPLATE_NAME_RULE} errorText={errors.name}>
                  <Input
                    ref={nameRef}
                    value={form.name}
                    autoComplete={false}
                    invalid={errors.name !== undefined}
                    onChange={({ detail }) => change({ name: detail.value })}
                  />
                </FormField>
                <FormField
                  label="Version description - optional"
                  constraintText={VERSION_DESCRIPTION_RULE}
                  errorText={errors.versionDescription}
                >
                  <Input
                    ref={versionRef}
                    value={form.versionDescription}
                    autoComplete={false}
                    invalid={errors.versionDescription !== undefined}
                    onChange={({ detail }) => change({ versionDescription: detail.value })}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <TagsField
              ref={templateTagsRef}
              header="Template tags - optional"
              addButtonText="Add template tag"
              rows={form.templateTags}
              errors={tried ? templateTags.errors : undefined}
              onChange={(rows) => change({ templateTags: rows })}
            />

            <Container header={<Header variant="h2">Instance</Header>}>
              <SpaceBetween size="l">
                <FormField label="Image" errorText={errors.image}>
                  <Ec2ReadSelect
                    selectRef={imageRef}
                    source={imageChoices(endpoint)}
                    connection={connection}
                    things="images"
                    none="No images found."
                    placeholder="Choose an image"
                    triggerVariant="option"
                    invalid={errors.image !== undefined}
                    value={form.image}
                    onChange={(image) => {
                      setClearedType(undefined);
                      change({ image });
                    }}
                  />
                </FormField>
                <FormField
                  label="Instance type - optional"
                  description="Only types that run the image, in the chosen zone if there is one, are listed."
                  warningText={typeWarning}
                >
                  <Ec2ReadSelect
                    source={templateTypeChoices(endpoint, zone, {
                      architecture,
                      offerings:
                        zone === undefined ? undefined : offerings.failure === undefined ? offerings.value : NO_TYPES,
                    })}
                    connection={connection}
                    things="instance types"
                    none={offerings.failure === undefined ? 'No instance types found.' : 'Instance types unavailable'}
                    lockedBy={form.image === undefined ? 'Image' : undefined}
                    held={offerings.pending ? `Checking instance types in ${zone ?? ''}` : undefined}
                    fixed="Chosen by the emulator"
                    fixedDescription="Leave the instance type to the emulator."
                    triggerVariant="option"
                    value={form.type}
                    onChange={(type) => {
                      setClearedType(undefined);
                      change({ type });
                    }}
                  />
                </FormField>
                {offerings.failure !== undefined && (
                  <TemplateReadFailure
                    failure={offerings.failure}
                    connection={connection}
                    thing="instance types"
                    onRetry={offerings.retry}
                  />
                )}
                <FormField label="Key pair - optional">
                  <Ec2ReadSelect
                    source={templateKeyPairChoices(endpoint)}
                    connection={connection}
                    things="key pairs"
                    fixed="No key pair"
                    fixedDescription="Leave the key pair out of the request."
                    triggerVariant="option"
                    value={form.keyPair}
                    onChange={(keyPair) => change({ keyPair })}
                  />
                </FormField>
                <FormField label="IAM instance profile - optional">
                  <Ec2ReadSelect
                    source={templateProfileChoices(endpoint)}
                    connection={connection}
                    things="instance profiles"
                    fixed="No instance profile"
                    fixedDescription="Leave the instance profile out of the request."
                    triggerVariant="option"
                    value={form.profile}
                    onChange={(profile) => change({ profile })}
                  />
                </FormField>
              </SpaceBetween>
            </Container>

            <TemplateNetwork
              connection={connection}
              form={form}
              errors={errors}
              defaultVpc={defaultVpc}
              clearedGroups={clearedGroups}
              vpcRef={vpcRef}
              subnetRef={subnetRef}
              onChange={(update) => {
                if (update.defaultGroups !== undefined) setClearedGroups(false);
                change(update);
              }}
            />

            <Container header={<Header variant="h2">Protection and shutdown - optional</Header>}>
              <ColumnLayout columns={2}>
                <TemplateSettingField
                  setting={TEMPLATE_SETTINGS.terminationProtection}
                  value={form.terminationProtection}
                  onChange={(terminationProtection) => change({ terminationProtection })}
                />
                <TemplateSettingField
                  setting={TEMPLATE_SETTINGS.stopProtection}
                  value={form.stopProtection}
                  onChange={(stopProtection) => change({ stopProtection })}
                />
                <TemplateSettingField
                  setting={TEMPLATE_SETTINGS.shutdownBehavior}
                  value={form.shutdownBehavior}
                  onChange={(shutdownBehavior) => change({ shutdownBehavior })}
                />
              </ColumnLayout>
            </Container>

            <Container header={<Header variant="h2">Startup</Header>}>
              <FormField
                label="User data - optional"
                description="Enter plain text. Studio encodes it for the request."
              >
                <Textarea value={form.userData} onChange={({ detail }) => change({ userData: detail.value })} />
              </FormField>
            </Container>
            <TagsField
              ref={instanceTagsRef}
              header="Instance tags - optional"
              addButtonText="Add instance tag"
              rows={form.instanceTags}
              errors={tried ? instanceTags.errors : undefined}
              onChange={(rows) => change({ instanceTags: rows })}
            />
            <TagsField
              ref={volumeTagsRef}
              header="Volume tags - optional"
              addButtonText="Add volume tag"
              rows={form.volumeTags}
              errors={tried ? volumeTags.errors : undefined}
              onChange={(rows) => change({ volumeTags: rows })}
            />

            <TemplateAdvanced
              form={form}
              errors={errors}
              refs={{ coreCount: coreRef, threadsPerCore: threadsRef, hopLimit: hopRef }}
              expanded={advanced}
              onExpand={setAdvanced}
              onChange={change}
            />

            {failure !== undefined && (
              <Alert ref={failureRef} type={failure.type} header={failure.header}>
                {failure.content}
              </Alert>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </SpaceBetween>
  );
}
