import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import type { MultiselectProps } from '@cloudscape-design/components/multiselect';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { ChoiceMultiselect } from '../../../components/choice-multiselect';
import { ChoiceSelect, optional } from '../../../components/choice-select';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import type { FlashItem } from '../../../components/page-flash';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { checkTagRows } from '../../../lib/tag-rows';
import { useFollowedChoices } from '../db-restore-queries';
import { CREATE_SUBNET_GROUP_TITLE, SUBNET_GROUPS_PATH } from '../format';
import { SUBNET_GROUP_OPERATIONS, type NewSubnetGroup } from '../subnet-group-api';
import {
  SUBNET_GROUP_DESCRIPTION_LABEL,
  SUBNET_GROUP_NAME_LABEL,
  SUBNET_GROUP_START,
  subnetGroupDiffers,
  subnetGroupErrors,
  SUBNETS_CONSTRAINT,
  withVpc,
  type SubnetGroupDraft,
} from '../subnet-group-form';
import { subnetGroupSubnetChoices, subnetGroupVpcChoices } from '../subnet-group-queries';

const PENDING = 'Creating DB subnet group';

const goneText = (ids: string) => `${ids} is no longer in the emulator's list.`;

export interface SubnetGroupFormProps {
  connection: AreaConnection;
  pending: boolean;
  failure: FlashItem | undefined;
  /** The emulator answered 501 for the creation. */
  unavailable: boolean;
  /** Runs on each press that may send, so an earlier refusal goes. */
  onTry: () => void;
  onCreate: (group: NewSubnetGroup) => void;
}

/** A new DB subnet group's name, description, subnets of one VPC and tags. */
export function SubnetGroupForm({ connection, pending, failure, unavailable, onTry, onCreate }: SubnetGroupFormProps) {
  const navigate = useNavigate();
  const { engineOrigin } = connection;
  const [draft, setDraft] = useState<SubnetGroupDraft>(SUBNET_GROUP_START);
  const [tried, setTried] = useState(false);
  const [goneVpc, setGoneVpc] = useState<string>();
  const [goneSubnets, setGoneSubnets] = useState<string>();
  const nameRef = useRef<InputProps.Ref>(null);
  const descriptionRef = useRef<InputProps.Ref>(null);
  const vpcRef = useRef<SelectProps.Ref>(null);
  const subnetsRef = useRef<MultiselectProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const failureRef = useRef<AlertProps.Ref>(null);

  // A failure takes the focus when it is shown, so a screen reader reads it at once.
  useEffect(() => {
    if (failure !== undefined) failureRef.current?.focus();
  }, [failure]);

  const change = (update: Partial<SubnetGroupDraft>) => {
    setDraft((current) => ({ ...current, ...update }));
  };

  // Each opening reads its list again: a choice takes its fresh values, and goes once the whole list lacks it.
  const { vpc, subnets } = draft;
  const vpcs = useFollowedChoices(subnetGroupVpcChoices(engineOrigin), (items, whole) => {
    if (vpc === undefined) return;
    const fresh = items.find(({ id }) => id === vpc.id);
    if (fresh !== undefined) {
      change({ vpc: fresh });
    } else if (whole) {
      setGoneVpc(vpc.id);
      setGoneSubnets(undefined);
      setDraft((current) => withVpc(current, undefined));
    }
  });
  const vpcSubnets = useFollowedChoices(subnetGroupSubnetChoices(engineOrigin, vpc?.id ?? ''), (items, whole) => {
    const fresh = new Map(items.map((item) => [item.id, item]));
    const missing = whole ? subnets.filter(({ id }) => !fresh.has(id)) : [];
    if (missing.length > 0) setGoneSubnets(missing.map(({ id }) => id).join(', '));
    if (subnets.length > 0) {
      change({ subnets: subnets.filter((each) => !missing.includes(each)).map((each) => fresh.get(each.id) ?? each) });
    }
  });

  const errors = subnetGroupErrors(draft);
  const tags = checkTagRows(draft.tags);
  const shown = tried ? errors : undefined;
  const createReason = unavailable ? `The emulator does not implement ${SUBNET_GROUP_OPERATIONS.create}.` : undefined;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (pending || createReason !== undefined) return;
    setTried(true);
    onTry();
    if (errors.name !== undefined) {
      nameRef.current?.focus();
    } else if (errors.description !== undefined) {
      descriptionRef.current?.focus();
    } else if (errors.vpc !== undefined) {
      vpcRef.current?.focus();
    } else if (errors.subnets !== undefined) {
      subnetsRef.current?.focus();
    } else if (tags.firstInvalid !== undefined) {
      tagsRef.current?.focusKey(tags.firstInvalid);
    } else {
      onCreate({
        name: draft.name,
        description: draft.description,
        subnetIds: subnets.map(({ id }) => id),
        tags: tags.tags,
      });
    }
  };

  // "Cancel" leaves at once while nothing differs from the opening state; otherwise it asks (`aws-area.md`, entry 5).
  const [asking, setAsking] = useState(false);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const [kept, setKept] = useState(0);
  useEffect(() => {
    if (kept > 0) cancelRef.current?.focus();
  }, [kept]);
  const handleCancel = () => {
    if (subnetGroupDiffers(draft)) {
      setAsking(true);
    } else {
      void navigate(SUBNET_GROUPS_PATH);
    }
  };
  const handleDiscardAnswer = (answer: DiscardAnswer) => {
    setAsking(false);
    if (answer === 'discard') {
      void navigate(SUBNET_GROUPS_PATH);
    } else {
      setKept((count) => count + 1);
    }
  };

  return (
    <>
      <form onSubmit={handleSubmit} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                loadingText={PENDING}
                disabled={createReason !== undefined}
                {...optional({ disabledReason: createReason })}
              >
                {pending ? PENDING : CREATE_SUBNET_GROUP_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Name and description</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label={SUBNET_GROUP_NAME_LABEL}
                  description="The emulator stores the name in lowercase."
                  errorText={shown?.name}
                >
                  <Input
                    ref={nameRef}
                    value={draft.name}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => change({ name: detail.value })}
                  />
                </FormField>
                <FormField label={SUBNET_GROUP_DESCRIPTION_LABEL} errorText={shown?.description}>
                  <Input
                    ref={descriptionRef}
                    value={draft.description}
                    autoComplete={false}
                    onChange={({ detail }) => change({ description: detail.value })}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Subnets</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label="VPC"
                  description="Narrows the subnets below. The group takes its VPC from them."
                  errorText={shown?.vpc}
                  {...optional({
                    warningText: vpc === undefined && goneVpc !== undefined ? goneText(goneVpc) : undefined,
                  })}
                >
                  <ChoiceSelect
                    selectRef={vpcRef}
                    source={vpcs}
                    connection={connection}
                    things="VPCs"
                    none="No VPCs found."
                    placeholder="Choose a VPC"
                    triggerVariant="option"
                    value={vpc}
                    onChange={(choice) => {
                      setGoneVpc(undefined);
                      setGoneSubnets(undefined);
                      setDraft((current) => withVpc(current, choice));
                    }}
                  />
                </FormField>
                <FormField
                  label="Subnets"
                  constraintText={SUBNETS_CONSTRAINT}
                  errorText={shown?.subnets}
                  {...optional({ warningText: goneSubnets === undefined ? undefined : goneText(goneSubnets) })}
                >
                  <ChoiceMultiselect
                    multiselectRef={subnetsRef}
                    source={vpcSubnets}
                    connection={connection}
                    things="subnets"
                    none="No subnets found in this VPC."
                    placeholder="Choose subnets"
                    lockedBy={vpc === undefined ? 'a VPC' : undefined}
                    value={subnets}
                    onChange={(choices) => {
                      setGoneSubnets(undefined);
                      change({ subnets: choices });
                    }}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <TagsField
              ref={tagsRef}
              numberRemoveButtons
              rows={draft.tags}
              errors={tried ? tags.errors : undefined}
              onChange={(rows) => change({ tags: rows })}
            />
            {failure !== undefined && (
              <Alert ref={failureRef} type={failure.type} header={failure.header}>
                {failure.content}
              </Alert>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {/* Mounted only while it asks, so nothing of it is in the page before "Cancel" is pressed. */}
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </>
  );
}
