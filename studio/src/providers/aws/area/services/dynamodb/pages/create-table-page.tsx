import Alert from '@cloudscape-design/components/alert';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { useNavigate } from 'react-router';

import { ChoiceSelect } from '../../../components/choice-select';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { actionFailureItem, useAnnouncer } from '../../../components/failure-states';
import { kmsKeyChoices, type KmsKeyChoice } from '../../../components/kms-key-choices';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { ValueText } from '../../../components/value-text';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import type { KeyType, NewTable, StreamViewType } from '../api';
import { tablePath, TABLES_PATH } from '../format';
import { useCreateTable } from '../queries';
import { MAX_NAME_LENGTH, MIN_NAME_LENGTH, NAME_ALPHABET } from '../start-name';
import { tableCreationNote } from '../table-handover';

// DynamoDB's "Create table", S3 (issue 496, design.md task 4): a name, a partition key and an optional sort key with
// their types, and the capacity mode. Nothing is read on opening, and nothing typed is kept anywhere: the form lives
// as long as the page is open. Each limit the form states and checks is one the emulator was seen to refuse past
// (requirement, probe-5 §1, probe-2 §5).

/** The page's title, its `h1`, its crumb and its submit button. */
export const CREATE_TABLE_TITLE = 'Create table';

const NAME_RULE = '3 to 255 characters: letters (A-Z, a-z), digits, underscores (_), periods (.) and hyphens (-).';
const PARTITION_KEY_RULE = '1 to 255 characters.';
const SORT_KEY_RULE = 'Up to 255 characters.';
const UNITS_RULE = 'A whole number of 1 or more.';

const ENTER_NAME = 'Enter a table name.';
const NAME_LENGTH = 'The name must have 3 to 255 characters.';
const NAME_CHARACTERS = 'Use only letters, digits, underscore (_), period (.) and hyphen (-).';
const ENTER_PARTITION_KEY = 'Enter a partition key.';
const KEY_LENGTH = 'A key name can have up to 255 characters.';
const SAME_KEYS = 'The sort key must differ from the partition key.';
const UNITS = 'Enter a whole number of 1 or more.';

const CREATING = 'Creating the table';

/** The longest key name the emulator takes (probe-5 §1). */
const MAX_KEY_LENGTH = 255;
const MAX_TAGS = 50;
const MAX_TAGS_REASON = 'A table can have up to 50 tags.';

const KEY_TYPES: readonly (SelectProps.Option & { value: KeyType })[] = [
  { value: 'S', label: 'String', description: 'Attribute type S.' },
  { value: 'N', label: 'Number', description: 'Attribute type N.' },
  { value: 'B', label: 'Binary', description: 'Attribute type B.' },
];

type Mode = 'on-demand' | 'provisioned';

const MODES: { value: Mode; label: string; description: string }[] = [
  { value: 'on-demand', label: 'On-demand', description: 'The table reads billing mode PAY_PER_REQUEST.' },
  {
    value: 'provisioned',
    label: 'Provisioned',
    description: 'The table reads the read and write capacity units given below.',
  },
];

type TableClass = 'standard' | 'infrequent';

const TABLE_CLASSES: { value: TableClass; label: string; description: string }[] = [
  { value: 'standard', label: 'Standard', description: 'The table reads class STANDARD.' },
  { value: 'infrequent', label: 'Standard-IA', description: 'The table reads class STANDARD_INFREQUENT_ACCESS.' },
];

const DELETION_PROTECTION_DESCRIPTION = 'The emulator refuses to delete the table while this is on.';

type Encryption = 'owned' | 'kms';

const ENCRYPTIONS: { value: Encryption; label: string; description: string }[] = [
  { value: 'owned', label: 'Owned by DynamoDB', description: 'Nothing is sent. The table reports no key.' },
  { value: 'kms', label: 'KMS key', description: 'The table reports encryption KMS and the chosen key.' },
];

const DEFAULT_KEY_DESCRIPTION = 'No key is sent. The table reports the key of alias/aws/dynamodb.';

type Stream = 'off' | StreamViewType;

const STREAMS: { value: Stream; label: string; description: string }[] = [
  { value: 'off', label: 'Off', description: 'Nothing is sent. The table has no stream.' },
  { value: 'KEYS_ONLY', label: 'Keys only', description: 'A stream of the keys of changed items.' },
  { value: 'NEW_IMAGE', label: 'New image', description: 'A stream of each item as it is after a change.' },
  { value: 'OLD_IMAGE', label: 'Old image', description: 'A stream of each item as it was before a change.' },
  {
    value: 'NEW_AND_OLD_IMAGES',
    label: 'New and old images',
    description: 'A stream of each item before and after a change.',
  },
];

/** What the form holds, as typed. */
interface TableForm {
  name: string;
  partitionKey: string;
  partitionKeyType: KeyType;
  sortKey: string;
  sortKeyType: KeyType;
  mode: Mode;
  read: string;
  write: string;
  tableClass: TableClass;
  deletionProtection: boolean;
  encryption: Encryption;
  stream: Stream;
}

const OPENED: TableForm = {
  name: '',
  partitionKey: '',
  partitionKeyType: 'S',
  sortKey: '',
  sortKeyType: 'S',
  mode: 'on-demand',
  read: '5',
  write: '5',
  tableClass: 'standard',
  deletionProtection: false,
  encryption: 'owned',
  stream: 'off',
};

type Field = 'name' | 'partitionKey' | 'sortKey' | 'read' | 'write';

/** The fields in the order they are on the page: the first with a message takes focus. */
const FIELDS: readonly Field[] = ['name', 'partitionKey', 'sortKey', 'read', 'write'];

type Messages = Partial<Record<Field, string>>;

function nameMessage(name: string): string | undefined {
  if (name === '') {
    return ENTER_NAME;
  }
  const length = [...name].length;
  if (length < MIN_NAME_LENGTH || length > MAX_NAME_LENGTH) {
    return NAME_LENGTH;
  }
  return [...name].every((character) => NAME_ALPHABET.includes(character)) ? undefined : NAME_CHARACTERS;
}

function unitsMessage(units: string): string | undefined {
  return /^[0-9]+$/.test(units) && Number(units) >= 1 && Number.isSafeInteger(Number(units)) ? undefined : UNITS;
}

/** The message of each field whose value the form does not let through (design.md task 4). */
function formMessages(form: TableForm): Messages {
  const messages: Messages = {};
  const name = nameMessage(form.name);
  if (name !== undefined) messages.name = name;
  if (form.partitionKey === '') {
    messages.partitionKey = ENTER_PARTITION_KEY;
  } else if ([...form.partitionKey].length > MAX_KEY_LENGTH) {
    messages.partitionKey = KEY_LENGTH;
  }
  if ([...form.sortKey].length > MAX_KEY_LENGTH) {
    messages.sortKey = KEY_LENGTH;
  } else if (form.sortKey !== '' && form.sortKey === form.partitionKey) {
    messages.sortKey = SAME_KEYS;
  }
  if (form.mode === 'provisioned') {
    const read = unitsMessage(form.read);
    const write = unitsMessage(form.write);
    if (read !== undefined) messages.read = read;
    if (write !== undefined) messages.write = write;
  }
  return messages;
}

/** What "Create table" sends for a form that passed every check. */
function newTable(form: TableForm, key: KmsKeyChoice | undefined, tags: readonly TagRow[]): NewTable {
  return {
    name: form.name,
    partitionKey: { name: form.partitionKey, type: form.partitionKeyType },
    ...(form.sortKey === '' ? {} : { sortKey: { name: form.sortKey, type: form.sortKeyType } }),
    capacity:
      form.mode === 'provisioned'
        ? { mode: 'provisioned', read: Number(form.read), write: Number(form.write) }
        : { mode: 'on-demand' },
    ...(form.tableClass === 'infrequent' ? { tableClass: 'STANDARD_INFREQUENT_ACCESS' as const } : {}),
    ...(form.deletionProtection ? { deletionProtection: true } : {}),
    ...(form.encryption === 'kms' ? { encryption: key === undefined ? {} : { keyArn: key.arn } } : {}),
    ...(form.stream === 'off' ? {} : { streamViewType: form.stream }),
    ...(tags.length === 0 ? {} : { tags: [...tags] }),
  };
}

/** The key is held only under "KMS key", which already differs from what the form opened with. */
function differs(form: TableForm, tags: readonly TagRow[]): boolean {
  return (
    (Object.keys(OPENED) as (keyof TableForm)[]).some((field) => form[field] !== OPENED[field]) || tags.length !== 0
  );
}

function keyTypeOption(type: KeyType): SelectProps.Option {
  return KEY_TYPES.find((option) => option.value === type) ?? { value: type, label: type };
}

/** A field's message, rendered as free text. */
function shown(message: string | undefined) {
  return message === undefined ? undefined : <ValueText kind="text" value={message} />;
}

/**
 * `/aws/dynamodb/tables/create`: the form. "Create table" checks the fields, then sends one `CreateTable`; on its
 * success the new table's page opens with the result in the area's flash, and a refusal keeps the form with every
 * value and shows the failure above the buttons.
 */
export function CreateTablePage({ connection }: ScreenPageProps) {
  useShowsResources('tables');
  const navigate = useNavigate();
  const flash = usePageFlash();
  const engineOrigin = connection.engineOrigin;
  const creation = useCreateTable(engineOrigin);
  const [announcement, announce] = useAnnouncer();

  const [form, setForm] = useState<TableForm>(OPENED);
  const [messages, setMessages] = useState<Messages>({});
  // Held apart from the form: the key a choice field holds, and the tag rows.
  const [key, setKey] = useState<KmsKeyChoice>();
  const [tags, setTags] = useState<TagRow[]>([]);
  const [tried, setTried] = useState(false);
  const tagsRef = useRef<TagsFieldRef>(null);
  const tagCheck = checkTagRows(tags, undefined, { awsPrefix: true, lengths: true });

  const nameRef = useRef<InputProps.Ref>(null);
  const partitionKeyRef = useRef<InputProps.Ref>(null);
  const sortKeyRef = useRef<InputProps.Ref>(null);
  const readRef = useRef<InputProps.Ref>(null);
  const writeRef = useRef<InputProps.Ref>(null);
  const focusField = (field: Field) => {
    const refs: Record<Field, RefObject<InputProps.Ref | null>> = {
      name: nameRef,
      partitionKey: partitionKeyRef,
      sortKey: sortKeyRef,
      read: readRef,
      write: writeRef,
    };
    refs[field].current?.focus();
  };

  const change = <K extends keyof TableForm>(key: K, value: TableForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  // The emulator accepted the table: its page opens, once, with the result.
  const handedOver = useRef(false);
  const { created, failure, pending } = creation;
  useEffect(() => {
    if (created !== undefined && !handedOver.current) {
      handedOver.current = true;
      const { name, description } = created;
      flash.handOver(
        tablePath(name),
        [{ type: 'success', content: `Table ${name} is being created.` }],
        tableCreationNote(description),
      );
    }
  }, [created, flash]);

  // A refusal stays above the buttons until the next press sends again; it is announced once.
  const failureItem = failure === undefined || pending ? undefined : actionFailureItem(failure, CREATING, engineOrigin);
  const [seenFailure, setSeenFailure] = useState(failure);
  if (failure !== seenFailure) {
    setSeenFailure(failure);
    if (failure !== undefined) {
      announce(`${CREATING} failed`);
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) {
      return;
    }
    const found = formMessages(form);
    setMessages(found);
    const first = FIELDS.find((field) => found[field] !== undefined);
    if (first !== undefined) {
      focusField(first);
      return;
    }
    setTried(true);
    if (tagCheck.firstInvalid !== undefined) {
      const index = tagCheck.firstInvalid;
      if (tagCheck.errors[index] === undefined) tagsRef.current?.focusValue(index);
      else tagsRef.current?.focusKey(index);
      return;
    }
    creation.create(newTable(form, key, tagCheck.tags));
  };

  // "Cancel" leaves at once while nothing differs from what the form showed when it opened; otherwise it asks
  // (`aws-area.md`, entry 5). Once it is answered "keep", focus is back on "Cancel".
  const [asking, setAsking] = useState(false);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const [kept, setKept] = useState(0);
  useEffect(() => {
    if (kept > 0) {
      cancelRef.current?.focus();
    }
  }, [kept]);
  const handleCancel = () => {
    if (differs(form, tags)) {
      setAsking(true);
      return;
    }
    void navigate(TABLES_PATH);
  };
  const handleDiscardAnswer = useCallback(
    (answer: DiscardAnswer) => {
      setAsking(false);
      if (answer === 'discard') {
        void navigate(TABLES_PATH);
      } else {
        setKept((count) => count + 1);
      }
    },
    [navigate],
  );

  const provisioned = form.mode === 'provisioned';

  return (
    <SpaceBetween size="l">
      <Header variant="h1">{CREATE_TABLE_TITLE}</Header>
      <form onSubmit={handleSubmit} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" onClick={handleCancel}>
                Cancel
              </Button>
              <Button variant="primary" loading={pending} loadingText={CREATING}>
                {CREATE_TABLE_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Table</Header>}>
              <SpaceBetween size="l">
                <FormField label="Table name" constraintText={NAME_RULE} errorText={shown(messages.name)}>
                  <Input
                    ref={nameRef}
                    value={form.name}
                    invalid={messages.name !== undefined}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => {
                      change('name', detail.value);
                    }}
                  />
                </FormField>
                <FormField
                  label="Partition key"
                  constraintText={PARTITION_KEY_RULE}
                  errorText={shown(messages.partitionKey)}
                  secondaryControl={
                    <Select
                      ariaLabel="Partition key type"
                      selectedOption={keyTypeOption(form.partitionKeyType)}
                      options={KEY_TYPES}
                      onChange={({ detail }) => {
                        change('partitionKeyType', detail.selectedOption.value as KeyType);
                      }}
                    />
                  }
                >
                  <Input
                    ref={partitionKeyRef}
                    value={form.partitionKey}
                    invalid={messages.partitionKey !== undefined}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => {
                      change('partitionKey', detail.value);
                    }}
                  />
                </FormField>
                <FormField
                  label={
                    <>
                      Sort key - <i>optional</i>
                    </>
                  }
                  constraintText={SORT_KEY_RULE}
                  errorText={shown(messages.sortKey)}
                  secondaryControl={
                    <Select
                      ariaLabel="Sort key type"
                      selectedOption={keyTypeOption(form.sortKeyType)}
                      options={KEY_TYPES}
                      onChange={({ detail }) => {
                        change('sortKeyType', detail.selectedOption.value as KeyType);
                      }}
                    />
                  }
                >
                  <Input
                    ref={sortKeyRef}
                    value={form.sortKey}
                    invalid={messages.sortKey !== undefined}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => {
                      change('sortKey', detail.value);
                    }}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Capacity</Header>}>
              <SpaceBetween size="l">
                <FormField label="Capacity mode">
                  <RadioGroup
                    value={form.mode}
                    items={MODES}
                    onChange={({ detail }) => {
                      change('mode', detail.value as Mode);
                    }}
                  />
                </FormField>
                {provisioned && (
                  <ColumnLayout columns={2}>
                    <FormField label="Read capacity units" constraintText={UNITS_RULE} errorText={shown(messages.read)}>
                      <Input
                        ref={readRef}
                        value={form.read}
                        inputMode="numeric"
                        invalid={messages.read !== undefined}
                        onChange={({ detail }) => {
                          change('read', detail.value);
                        }}
                      />
                    </FormField>
                    <FormField
                      label="Write capacity units"
                      constraintText={UNITS_RULE}
                      errorText={shown(messages.write)}
                    >
                      <Input
                        ref={writeRef}
                        value={form.write}
                        inputMode="numeric"
                        invalid={messages.write !== undefined}
                        onChange={({ detail }) => {
                          change('write', detail.value);
                        }}
                      />
                    </FormField>
                  </ColumnLayout>
                )}
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Table class and deletion protection</Header>}>
              <SpaceBetween size="l">
                <FormField label="Table class">
                  <RadioGroup
                    value={form.tableClass}
                    items={TABLE_CLASSES}
                    onChange={({ detail }) => {
                      change('tableClass', detail.value as TableClass);
                    }}
                  />
                </FormField>
                <Checkbox
                  checked={form.deletionProtection}
                  description={DELETION_PROTECTION_DESCRIPTION}
                  onChange={({ detail }) => {
                    change('deletionProtection', detail.checked);
                  }}
                >
                  Deletion protection
                </Checkbox>
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Encryption</Header>}>
              <SpaceBetween size="l">
                <FormField label="Encryption">
                  <RadioGroup
                    value={form.encryption}
                    items={ENCRYPTIONS}
                    onChange={({ detail }) => {
                      change('encryption', detail.value as Encryption);
                    }}
                  />
                </FormField>
                {form.encryption === 'kms' && (
                  <FormField label="KMS key">
                    <ChoiceSelect<KmsKeyChoice>
                      source={kmsKeyChoices(connection.engineOrigin)}
                      connection={connection}
                      things="KMS keys"
                      fixed="Default key"
                      fixedDescription={DEFAULT_KEY_DESCRIPTION}
                      value={key}
                      onChange={setKey}
                    />
                  </FormField>
                )}
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Stream</Header>}>
              <FormField label="Stream">
                <RadioGroup
                  value={form.stream}
                  items={STREAMS}
                  onChange={({ detail }) => {
                    change('stream', detail.value as Stream);
                  }}
                />
              </FormField>
            </Container>
            <TagsField
              ref={tagsRef}
              rows={tags}
              onChange={setTags}
              disabled={pending}
              maxRows={MAX_TAGS}
              maxRowsReason={MAX_TAGS_REASON}
              errors={tried ? tagCheck.errors : undefined}
              valueErrors={tried ? tagCheck.valueErrors : undefined}
            />
            {failureItem !== undefined && (
              <Alert type={failureItem.type} header={failureItem.header}>
                {failureItem.content}
              </Alert>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
      {announcement}
    </SpaceBetween>
  );
}
