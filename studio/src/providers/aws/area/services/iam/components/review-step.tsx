import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import type { ReactNode, RefObject } from 'react';

import './create-role.css';
import { ValueText } from '../../../components/value-text';
import type { TagsFieldRef } from '../../../components/tags-field';
import type { TagRow } from '../../../lib/tag-rows';
import type { Policy } from '../api';
import { PATH_CONSTRAINT, type Messages } from './create-role-rules';
import { NAME_COLUMN_MIN_WIDTH } from './page-parts';
import { RoleTags } from './role-tags';

// Step 3 of "Create role", "Name, review, and create" (issue 82, requirement R6.5): "Role details", the review of
// the two earlier steps with "Edit", and the tags field (`role-tags.tsx`). The trust policy is the text that
// will be sent; every value is rendered as text. The fields of "Role details" state their rule from the start
// (issue 467, requirement R4).

const STEP_1_INCOMPLETE = 'Step 1 is not complete.';

/** The constraint texts of "Role details" (issue 467, requirement R4): what `create-role-rules.ts` lets through. */
export const NAME_RULE = '1 to 64 characters: letters (A-Z, a-z), digits and the characters + = , . @ _ -.';
export const DESCRIPTION_RULE = 'Up to 1000 characters.';

export interface ReviewStepProps {
  name: string;
  description: string;
  path: string;
  tags: readonly TagRow[];
  onChange: (change: { name?: string; description?: string; path?: string; tags?: readonly TagRow[] }) => void;
  /** The trust policy that will be sent; `undefined` while step 1 is not complete. */
  trustPolicy: string | undefined;
  policies: readonly Policy[];
  onEdit: (step: 1 | 2) => void;
  messages: Messages;
  /** The fields of step 3 that focus can be moved to, and the tag editor's holder. */
  nameRef: RefObject<InputProps.Ref | null>;
  descriptionRef: RefObject<TextareaProps.Ref | null>;
  pathRef: RefObject<InputProps.Ref | null>;
  tagsRef: RefObject<TagsFieldRef | null>;
  /** The failure of "Create role", above the wizard's buttons. */
  failure: ReactNode;
}

/** Step 3's content. */
export function ReviewStep({
  name,
  description,
  path,
  tags,
  onChange,
  trustPolicy,
  policies,
  onEdit,
  messages,
  nameRef,
  descriptionRef,
  pathRef,
  tagsRef,
  failure,
}: ReviewStepProps) {
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Role details</Header>}>
        <SpaceBetween size="l">
          <FormField label="Role name" constraintText={NAME_RULE} errorText={messages.name}>
            <Input
              ref={nameRef}
              value={name}
              onChange={({ detail }) => {
                onChange({ name: detail.value });
              }}
            />
          </FormField>
          <FormField label="Path" constraintText={PATH_CONSTRAINT} errorText={messages.path}>
            <Input
              ref={pathRef}
              value={path}
              onChange={({ detail }) => {
                onChange({ path: detail.value });
              }}
            />
          </FormField>
          <FormField label="Description" constraintText={DESCRIPTION_RULE} errorText={messages.description}>
            <Textarea
              ref={descriptionRef}
              value={description}
              onChange={({ detail }) => {
                onChange({ description: detail.value });
              }}
            />
          </FormField>
        </SpaceBetween>
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            actions={
              <Button
                onClick={() => {
                  onEdit(1);
                }}
              >
                Edit
              </Button>
            }
          >
            Step 1: Select trusted entities
          </Header>
        }
      >
        {trustPolicy === undefined ? (
          <Box variant="p">{STEP_1_INCOMPLETE}</Box>
        ) : (
          <Box variant="code" display="block">
            <span className="aws-area-policy-text">{trustPolicy}</span>
          </Box>
        )}
      </Container>
      <Table<Policy>
        variant="container"
        items={[...policies]}
        trackBy="arn"
        columnDefinitions={[
          {
            id: 'name',
            header: 'Policy name',
            isRowHeader: true,
            minWidth: NAME_COLUMN_MIN_WIDTH,
            cell: (policy) => <ValueText kind="name" value={policy.name} />,
          },
          { id: 'type', header: 'Type', cell: (policy) => <ValueText kind="fixed" value={policy.type} /> },
        ]}
        ariaLabels={{ tableLabel: 'Chosen policies' }}
        empty={
          <Box textAlign="center" color="inherit">
            No policies selected
          </Box>
        }
        header={
          <Header
            variant="h2"
            actions={
              <Button
                onClick={() => {
                  onEdit(2);
                }}
              >
                Edit
              </Button>
            }
          >
            Step 2: Add permissions
          </Header>
        }
      />
      <RoleTags
        tags={tags}
        validation={messages.tags}
        onChange={(changed) => {
          onChange({ tags: changed });
        }}
        tagsRef={tagsRef}
      />
      {failure}
    </SpaceBetween>
  );
}
