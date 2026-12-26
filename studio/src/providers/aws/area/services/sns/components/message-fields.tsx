import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useImperativeHandle, useRef, type Ref } from 'react';

import type {
  AttributeRow,
  AttributeType,
  PublishFaults,
  PublishField,
  PublishForm,
  PublishRules,
} from '../publish-form';

// The fields of one message (issue 536, design task 3; issue 546, R3), of a single publish and of each entry of a
// batch: how its body is given, the body, the subject, a FIFO topic's IDs and the message attributes.

const TYPES: readonly { value: AttributeType; label: string; description: string }[] = [
  { value: 'String', label: 'String', description: 'The value is sent as text.' },
  { value: 'Number', label: 'Number', description: 'The value is sent as text and must be a number.' },
  {
    value: 'String.Array',
    label: 'String.Array',
    description: 'Enter a JSON array. The text is sent as entered.',
  },
  { value: 'Binary', label: 'Binary', description: 'Enter the bytes in base64.' },
];

/** What stays said beside a value whose form its type decides, once the list of types is closed. */
function valueGuidance(type: AttributeType): string | undefined {
  return type === 'Binary' || type === 'String.Array'
    ? TYPES.find((option) => option.value === type)?.description
    : undefined;
}

const PLAIN = 'plain';
const JSON_BY_PROTOCOL = 'json';
const STRUCTURES = [
  {
    value: PLAIN,
    label: 'One message for all protocols',
    description: 'Send the same body for every protocol.',
  },
  {
    value: JSON_BY_PROTOCOL,
    label: 'JSON by protocol',
    description: 'Include a default body and use protocol names for overrides.',
  },
];

const JSON_GUIDANCE =
  'Enter a JSON object. "default" is required: it is the body for every protocol without its own. Keys named after a protocol, such as "sqs" or "email", are optional overrides. The text is sent as entered.';
const JSON_EXAMPLE = '{"default": "Body for every protocol", "sqs": "Body for Amazon SQS"}';

/** What a form asks of a message's fields: focus on the one at fault. */
export interface MessageFieldsRef {
  focus: (field: PublishField) => void;
}

export interface MessageFieldsProps {
  form: PublishForm;
  onChange: (form: PublishForm) => void;
  faults: PublishFaults;
  rules: PublishRules;
  /** Which message the attribute rows' own controls are of, where the page shows several: "entry 2". */
  of?: string;
  ref?: Ref<MessageFieldsRef> | undefined;
}

export function MessageFields({ form, onChange, faults, rules, of, ref }: MessageFieldsProps) {
  const messageRef = useRef<TextareaProps.Ref>(null);
  const groupRef = useRef<InputProps.Ref>(null);
  const deduplicationRef = useRef<InputProps.Ref>(null);
  const attributesPlace = useRef<HTMLDivElement>(null);
  const rowLabel = (part: string, index: number) =>
    `${part} attribute ${String(index + 1)}${of === undefined ? '' : ` of ${of}`}`;

  useImperativeHandle(ref, () => ({
    focus: (field) => {
      switch (field.field) {
        case 'message':
          messageRef.current?.focus();
          break;
        case 'attribute': {
          const label = rowLabel(field.part === 'name' ? 'Name of' : 'Value of', field.row);
          attributesPlace.current?.querySelector<HTMLElement>(`:is(input, textarea)[aria-label="${label}"]`)?.focus();
          break;
        }
        case 'groupId':
          groupRef.current?.focus();
          break;
        case 'deduplicationId':
          deduplicationRef.current?.focus();
          break;
      }
    },
  }));

  const change = (next: Partial<PublishForm>) => {
    onChange({ ...form, ...next });
  };
  const changeRow = (index: number, next: Partial<AttributeRow>) => {
    change({ attributes: form.attributes.map((row, at) => (at === index ? { ...row, ...next } : row)) });
  };
  const { fifo, contentBasedDeduplication } = rules;

  return (
    <SpaceBetween size="l">
      <FormField label="Message body">
        <RadioGroup
          value={form.structure ?? PLAIN}
          items={STRUCTURES}
          onChange={({ detail }) => {
            change({ structure: detail.value === JSON_BY_PROTOCOL ? 'json' : undefined });
          }}
        />
      </FormField>
      <FormField
        label="Message"
        description={form.structure === 'json' ? JSON_GUIDANCE : "The message body sent to the topic's subscriptions."}
        errorText={faults.message}
        stretch
      >
        <Textarea
          ref={messageRef}
          value={form.message}
          rows={6}
          invalid={faults.message !== undefined}
          {...(form.structure === 'json' ? { spellcheck: false, placeholder: JSON_EXAMPLE } : {})}
          onChange={({ detail }) => {
            change({ message: detail.value });
          }}
        />
      </FormField>
      <FormField label="Subject - optional">
        <Input
          value={form.subject}
          onChange={({ detail }) => {
            change({ subject: detail.value });
          }}
        />
      </FormField>
      {fifo && (
        <FormField label="Message group ID" errorText={faults.groupId}>
          <Input
            ref={groupRef}
            value={form.groupId}
            invalid={faults.groupId !== undefined}
            onChange={({ detail }) => {
              change({ groupId: detail.value });
            }}
          />
        </FormField>
      )}
      {fifo && (
        <FormField
          label={contentBasedDeduplication ? 'Message deduplication ID - optional' : 'Message deduplication ID'}
          {...(contentBasedDeduplication ? { description: 'Leave empty to deduplicate by the body.' } : {})}
          errorText={faults.deduplicationId}
        >
          <Input
            ref={deduplicationRef}
            value={form.deduplicationId}
            invalid={faults.deduplicationId !== undefined}
            onChange={({ detail }) => {
              change({ deduplicationId: detail.value });
            }}
          />
        </FormField>
      )}
      <div ref={attributesPlace}>
        <FormField label="Message attributes - optional" stretch>
          <AttributeEditor<AttributeRow>
            items={form.attributes}
            addButtonText="Add attribute"
            removeButtonText="Remove"
            {...(of === undefined
              ? {}
              : {
                  removeButtonAriaLabel: (row: AttributeRow) => rowLabel('Remove', form.attributes.indexOf(row)),
                })}
            empty="No message attributes."
            onAddButtonClick={() => {
              change({ attributes: [...form.attributes, { name: '', type: 'String', value: '' }] });
            }}
            onRemoveButtonClick={({ detail }) => {
              change({ attributes: form.attributes.filter((_, at) => at !== detail.itemIndex) });
            }}
            definition={[
              {
                label: 'Name',
                control: (row, index) => (
                  <Input
                    value={row.name}
                    ariaLabel={rowLabel('Name of', index)}
                    invalid={faults.attributes[index]?.name !== undefined}
                    onChange={({ detail }) => {
                      changeRow(index, { name: detail.value });
                    }}
                  />
                ),
                errorText: (_, index) => faults.attributes[index]?.name,
              },
              {
                label: 'Type',
                control: (row, index) => (
                  <Select
                    selectedOption={TYPES.find((option) => option.value === row.type) ?? null}
                    options={TYPES}
                    ariaLabel={rowLabel('Type of', index)}
                    onChange={({ detail }) => {
                      const chosen = TYPES.find((option) => option.value === detail.selectedOption.value);
                      if (chosen !== undefined) {
                        changeRow(index, { type: chosen.value });
                      }
                    }}
                  />
                ),
              },
              {
                label: 'Value',
                control: (row, index) => {
                  const field = {
                    value: row.value,
                    ariaLabel: rowLabel('Value of', index),
                    invalid: faults.attributes[index]?.value !== undefined,
                    onChange: ({ detail }: { detail: { value: string } }) => {
                      changeRow(index, { value: detail.value });
                    },
                  };
                  // An array may be written over several lines, which a one-line input would join.
                  return row.type === 'String.Array' ? (
                    <Textarea {...field} rows={2} spellcheck={false} />
                  ) : (
                    <Input {...field} />
                  );
                },
                constraintText: (row) => valueGuidance(row.type),
                errorText: (_, index) => faults.attributes[index]?.value,
              },
            ]}
          />
        </FormField>
      </div>
    </SpaceBetween>
  );
}
