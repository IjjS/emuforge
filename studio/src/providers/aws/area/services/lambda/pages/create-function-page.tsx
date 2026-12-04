import Alert from '@cloudscape-design/components/alert';
import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import FileUpload, { type FileUploadProps } from '@cloudscape-design/components/file-upload';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router';

import { ChoiceSelect } from '../../../components/choice-select';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { kmsKeyChoices, type KmsKeyChoice } from '../../../components/kms-key-choices';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import type { RoleChoice } from '../../../components/role-choices';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { ValueText } from '../../../components/value-text';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { CREATE_FUNCTION, isTooLarge, type CreateFunctionRequest, type FunctionCode, type LambdaFailure } from '../api';
import { actionFailureItem, useAnnouncer } from '../components/failure-states';
import { quoting } from '../components/quoting';
import { NetworkFields, type LambdaNetwork, type NetworkFieldsRef } from '../components/network-fields';
import { LambdaRoleChoice } from '../components/role-choice';
import { FUNCTIONS_PATH, functionPath } from '../format';
import { useCreateFunction } from '../queries';
import {
  checkHandler,
  checkMemory,
  checkVariableRows,
  HANDLER_RULE,
  type Checked,
  type VariableRow,
  variablesOf,
} from '../configuration-form';
import { offeredRuntime, RUNTIMES } from '../runtimes';
import { isZipArchive } from '../zip';

// "Create Event Function" (issue 84, requirement R6, R9.4, R10.3): the console's form "Author from scratch" in the
// console's words (`studio/references/console/lambda/create-function.yaml`), its description, help, field messages
// and failures in EmuForge's own. Nothing typed is kept anywhere: the form lives as long as the page is open. The
// section "Advanced settings" is not built (R13 item 9). Issue 467: the description says only what the form creates
// besides the function (R3), "Function name" states its rule from the start (R4), and "Cancel" asks before it
// discards what was entered (R7). Issue 516 (design "Task 4"): the section "Code" chooses between Studio's starter
// code and a .zip file of the user's with its handler; the header's description moves to that choice.

export const CREATE_FUNCTION_TITLE = 'Create Event Function';

const FUNCTION_NAME = 'Function name';
/** The constraint text under "Function name" (issue 467, R4): what `nameMessage` lets through. */
export const NAME_RULE = '1 to 64 characters: letters (A-Z, a-z), digits, hyphens (-) and underscores (_).';
const RUNTIME = 'Runtime';
const FIND_RUNTIMES = 'Find runtimes';
const ARCHITECTURE = 'Architecture';
const EXECUTION_ROLE = 'Execution role';
const CREATE_DEFAULT_ROLE = 'Create default role';
const CREATE_DEFAULT_ROLE_DESCRIPTION = "Creates a role in the emulator's IAM for this function.";
const USE_ANOTHER_ROLE = 'Use another role';
const CODE = 'Code';
const STARTER_CODE = 'Starter code';
const STARTER_CODE_DESCRIPTION = 'A handler that returns a greeting.';
const UPLOAD_ZIP = 'Upload a .zip file';
const UPLOAD_ZIP_DESCRIPTION = 'Your own code and its handler.';
const FILE = 'File';
const FILE_RULE = 'One .zip file.';
const HANDLER = 'Handler';
const MEMORY_CONSTRAINT = "In MB, 128 to 10240. Empty: the emulator's own, 128.";
const STORAGE_CONSTRAINT = "In MB, 512 to 10240. Empty: the emulator's own, 512.";
const GROUP_REQUIRED = 'Choose at least one security group for the subnets.';

function handleRuntimeFilterFocus({ target, currentTarget }: FocusEvent<HTMLDivElement>) {
  if (!(target instanceof HTMLInputElement) || target.getAttribute('aria-label') !== FIND_RUNTIMES) return;

  const topInset = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBlockStart);
  if (target.getBoundingClientRect().top < topInset) {
    // The page's scroll padding clears the sticky bar. Cloudscape refits the open menu after this scroll.
    currentTarget.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
  }
}

function checkStorage(text: string): Checked<number | undefined> {
  const trimmed = text.trim();
  if (trimmed === '') return { value: undefined };
  const value = Number(trimmed);
  return /^\d+$/.test(trimmed) && value >= 512 && value <= 10240
    ? { value }
    : { error: 'Enter a whole number from 512 to 10240.' };
}

const ARCHITECTURES = ['x86_64', 'arm64'] as const;
type Architecture = (typeof ARCHITECTURES)[number];
type RoleMode = 'default' | 'existing';
type CodeChoice = 'starter' | 'zip';

/** The field messages of R6.4. */
export const ENTER_NAME = 'Enter a function name.';
export const NAME_TOO_LONG = 'The name can have up to 64 characters.';
export const NAME_ALPHABET = 'Use only letters, digits, hyphens (-) and underscores (_).';
export const CHOOSE_ROLE = 'Choose a role.';
/** The message under "File" with no file (issue 516, the texts of "Code"); "Handler" checks as `configuration-form.ts` does. */
export const CHOOSE_ZIP = 'Choose a .zip file.';

const NAME_MAX = 64;
const NAME_ALPHABET_PATTERN = /^[A-Za-z0-9_-]+$/;

/** The message under "Function name" for `name` (R6.4), or `undefined` when the form lets it through. */
function nameMessage(name: string): string | undefined {
  if (name === '') {
    return ENTER_NAME;
  }
  if (name.length > NAME_MAX) {
    return NAME_TOO_LONG;
  }
  return NAME_ALPHABET_PATTERN.test(name) ? undefined : NAME_ALPHABET;
}

/** What "Handler" says a handler is, with an example in the language of the runtime `runtime`. */
function handlerDescription(runtime: string | undefined): string {
  if (runtime?.startsWith('python')) {
    return 'The function the emulator calls, as file.function: for example lambda_function.lambda_handler.';
  }
  if (runtime?.startsWith('nodejs')) {
    return 'The function the emulator calls, as file.function: for example index.handler.';
  }
  return 'The entry point the emulator calls. Use the handler format for the selected runtime.';
}

/** The message under "File" for a file that is no .zip archive. */
function notArchive(file: File): ReactNode {
  return quoting('', file.name, ' is not a .zip archive.');
}

/** The message under "File" when the emulator refused the request as too large (HTTP 413), beside its status. */
function refusedAsTooLarge(file: File, status: string): ReactNode {
  return (
    <>
      {quoting('The emulator refused ', file.name, ' as too large.')}
      <ValueText kind="text" value={` ${status}`} />
    </>
  );
}

const RUNTIME_OPTIONS: SelectProps.Option[] = RUNTIMES.map(({ label, value, description }) => ({
  label,
  value,
  description,
}));
const FIRST_RUNTIME = RUNTIME_OPTIONS[0] as SelectProps.Option;

/** The failure above the buttons as its first line says it, announced once (R10.3). */
function failureHeadline(failure: LambdaFailure, what: string, engineOrigin: string | undefined): string {
  switch (failure.kind) {
    case 'not-implemented':
      return 'Not implemented by the emulator';
    case 'access-denied':
      return 'Access denied';
    case 'emulator-did-not-answer':
      return 'The emulator did not answer';
    case 'engine-did-not-answer':
      return `The EmuForge engine at ${engineOrigin ?? ''} did not answer`;
    case 'other':
      return `${what} failed`;
  }
}

/** The sentence that follows a failure when "Create default role" made a role before it (R6.5). */
function roleStillThere(roleName: string): ReactNode {
  return quoting('The role “', roleName, '” was created in the local emulator and is still there.');
}

/** What the form showed when it opened, which "Cancel" leaves without asking (issue 467, R7). */
interface Opened {
  roleChoice: RoleMode;
}

/** The form's fields as they stand, compared with what it showed when it opened. */
interface Entered extends Opened {
  name: string;
  runtime: SelectProps.Option;
  architecture: Architecture;
  existingRole: RoleChoice | undefined;
  codeChoice: CodeChoice;
  file: File | null;
  handler: string;
  description: string;
  memory: string;
  storage: string;
  variables: readonly VariableRow[];
  key: KmsKeyChoice | undefined;
  network: LambdaNetwork;
  tags: readonly TagRow[];
}

/**
 * Whether any field or choice differs from what the form showed when it opened (R7): a name typed and removed again
 * does not; the role chosen in "Existing role" counts only while "Use another role" shows it.
 */
function differs(entered: Entered, opened: Opened): boolean {
  return (
    entered.name !== '' ||
    entered.runtime.value !== FIRST_RUNTIME.value ||
    entered.architecture !== 'x86_64' ||
    entered.roleChoice !== opened.roleChoice ||
    (entered.roleChoice === 'existing' && entered.existingRole !== undefined) ||
    entered.codeChoice !== 'starter' ||
    entered.file !== null ||
    entered.handler !== '' ||
    entered.description !== '' ||
    entered.memory !== '' ||
    entered.storage !== '' ||
    entered.variables.length > 0 ||
    entered.key !== undefined ||
    entered.network.subnets.length > 0 ||
    entered.network.securityGroups.length > 0 ||
    entered.tags.length > 0
  );
}

/**
 * `/aws/lambda/functions/create`: the form, opened with "Use another role" chosen when the address says
 * `?role=existing` (R6.3). "Create Event Function" checks the fields (R6.4), then sends the requests of R6.5 in order;
 * once `CreateFunction` answers, the function's page opens with the result in the area's flash.
 */
export function CreateFunctionPage({ connection }: ScreenPageProps) {
  useShowsResources('functions');
  const navigate = useNavigate();
  const flash = usePageFlash();
  const { search } = useLocation();
  const endpoint = connection.engineOrigin;

  const [name, setName] = useState('');
  const [runtime, setRuntime] = useState<SelectProps.Option>(FIRST_RUNTIME);
  const [architecture, setArchitecture] = useState<Architecture>('x86_64');
  // What the address preselected, kept as the form opened with it (R6.3; issue 467, R7).
  const [opened] = useState<Opened>(() => ({
    roleChoice: new URLSearchParams(search).get('role') === 'existing' ? 'existing' : 'default',
  }));
  const [roleChoice, setRoleChoice] = useState<RoleMode>(opened.roleChoice);
  const [existingRole, setExistingRole] = useState<RoleChoice>();
  // The code: switching back to "Starter code" keeps the file and the handler here, and sends neither.
  const [codeChoice, setCodeChoice] = useState<CodeChoice>('starter');
  const [file, setFile] = useState<File | null>(null);
  const [handler, setHandler] = useState('');
  const [description, setDescription] = useState('');
  const [memory, setMemory] = useState('');
  const [storage, setStorage] = useState('');
  const [variables, setVariables] = useState<VariableRow[]>([]);
  const [key, setKey] = useState<KmsKeyChoice>();
  const [network, setNetwork] = useState<LambdaNetwork>({ subnets: [], securityGroups: [] });
  const [tags, setTags] = useState<TagRow[]>([]);
  /** The file field's value: one array per file chosen, since the field compares it by reference. */
  const fileValue = useMemo(() => (file === null ? [] : [file]), [file]);
  /** The zip check's verdict on the file it last read, at "Create Event Function". */
  const [archive, setArchive] = useState<{ file: File; zip: boolean } | undefined>(undefined);
  /** The file the last "Create Event Function" sent, which a refusal as too large names. */
  const [sentFile, setSentFile] = useState<File | null>(null);
  /** The fields are checked from the first press of "Create Event Function" on, and again as they change. */
  const [checked, setChecked] = useState(false);

  const nameRef = useRef<InputProps.Ref>(null);
  const roleRef = useRef<SelectProps.Ref>(null);
  const fileRef = useRef<FileUploadProps.Ref>(null);
  const handlerRef = useRef<InputProps.Ref>(null);
  const memoryRef = useRef<InputProps.Ref>(null);
  const storageRef = useRef<InputProps.Ref>(null);
  const variableRefs = useRef<(InputProps.Ref | null)[]>([]);
  const networkRef = useRef<NetworkFieldsRef>(null);
  const tagsRef = useRef<TagsFieldRef>(null);

  const { create, pending, created, failure } = useCreateFunction(endpoint);
  const [announcement, announce] = useAnnouncer();

  // A press while the requests of an earlier one are in flight sends nothing, also before the page has rendered
  // that they are (a double click). Cleared once that press is answered: a new failure, or its absence while the next
  // press is in flight, is a render after the mutation started.
  const busy = useRef(false);
  const shownFailure = failure?.failure;
  useEffect(() => {
    busy.current = false;
  }, [shownFailure]);

  // A failure is announced once, with its first line (R10.3).
  const [seenFailure, setSeenFailure] = useState<LambdaFailure | undefined>(undefined);
  // A refusal as too large of the request that sent a file is shown under "File", not above the buttons.
  const tooLarge =
    failure !== undefined && sentFile !== null && isTooLarge(failure.failure) && failure.failure.kind === 'other'
      ? { file: sentFile, status: failure.failure.code }
      : undefined;
  if (shownFailure !== seenFailure) {
    setSeenFailure(shownFailure);
    if (failure !== undefined) {
      announce(
        tooLarge === undefined
          ? failureHeadline(failure.failure, failure.step, endpoint)
          : `The emulator refused ${tooLarge.file.name} as too large.`,
      );
    }
  }

  // `CreateFunction` answered: the function's page, with the result handed to it (R6.5).
  useEffect(() => {
    if (created === undefined) {
      return;
    }
    const content =
      created.roleName === undefined ? (
        quoting('Function “', created.name, '” is being created in the local emulator.')
      ) : (
        <>
          {quoting('Function “', created.name, '” is being created in the local emulator, with the execution role “')}
          <ValueText kind="name" value={created.roleName} />
          <ValueText kind="text" value="”." />
        </>
      );
    flash.handOver(functionPath(created.name), [{ type: 'success', content }]);
  }, [created, flash]);

  const nameError = checked ? nameMessage(name) : undefined;
  const roleError = checked && roleChoice === 'existing' && existingRole === undefined ? CHOOSE_ROLE : undefined;
  const choosesZip = codeChoice === 'zip';
  let fileError: ReactNode;
  if (checked && choosesZip) {
    if (file === null) {
      fileError = CHOOSE_ZIP;
    } else if (archive?.file === file && !archive.zip) {
      fileError = notArchive(file);
    } else if (tooLarge?.file === file) {
      fileError = refusedAsTooLarge(file, tooLarge.status);
    }
  }
  const handlerError = checked && choosesZip ? checkHandler(handler).error : undefined;
  const hasStarter = offeredRuntime(runtime.value)?.hasStarterCode === true;
  const memoryCheck = memory.trim() === '' ? undefined : checkMemory(memory);
  const storageCheck = checkStorage(storage);
  const variableErrors = checkVariableRows(variables).map((error, index) => {
    const length = variables[index]?.key.length ?? 0;
    return length === 1 ? 'A name has at least two characters.' : error;
  });
  const groupError = network.subnets.length > 0 && network.securityGroups.length === 0 ? GROUP_REQUIRED : undefined;
  const tagsCheck = checkTagRows(tags, undefined, { awsPrefix: true, blankRows: true, lengths: true });

  const firstInvalidSetting = () => {
    const variable = variableErrors.findIndex((error) => error !== undefined);
    const tag = tagsCheck.firstInvalid;
    if (memoryCheck?.error !== undefined) return memoryRef.current;
    if (storageCheck.error !== undefined) return storageRef.current;
    if (variable >= 0) return variableRefs.current[variable];
    if (groupError !== undefined || networkRef.current?.groupsReady() === false) {
      return { focus: () => networkRef.current?.focusGroups() };
    }
    if (tag !== undefined) {
      return {
        focus: () => {
          if (tagsCheck.errors[tag] === undefined) tagsRef.current?.focusValue(tag);
          else tagsRef.current?.focusKey(tag);
        },
      };
    }
    return undefined;
  };

  /** The code to send, or `undefined` when a field of "Code" stops the form; the file is read only to be sent. */
  const codeToSend = async (): Promise<{ code: FunctionCode; file: File | null } | undefined> => {
    if (!choosesZip) {
      return { code: { kind: 'starter' }, file: null };
    }
    if (file === null) {
      fileRef.current?.focus();
      return undefined;
    }
    const zip = await isZipArchive(file);
    setArchive({ file, zip });
    if (!zip) {
      fileRef.current?.focus();
      return undefined;
    }
    if (checkHandler(handler).error !== undefined) {
      handlerRef.current?.focus();
      return undefined;
    }
    return { code: { kind: 'zip', bytes: new Uint8Array(await file.arrayBuffer()), handler }, file };
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy.current || pending) {
      return;
    }
    setChecked(true);
    const nameProblem = nameMessage(name);
    const roleProblem = roleChoice === 'existing' && existingRole === undefined;
    if (nameProblem !== undefined) {
      nameRef.current?.focus();
      return;
    }
    if (roleProblem) {
      roleRef.current?.focus();
      return;
    }
    busy.current = true;
    codeToSend().then(
      (toSend) => {
        if (toSend === undefined) {
          busy.current = false;
          return;
        }
        const invalidSetting = firstInvalidSetting();
        if (invalidSetting != null) {
          busy.current = false;
          invalidSetting.focus();
          return;
        }
        send(toSend.code, toSend.file);
      },
      () => {
        // The file could not be read: it is no longer there to send.
        busy.current = false;
        setArchive(file === null ? undefined : { file, zip: false });
      },
    );
  };

  const send = (code: FunctionCode, sending: File | null) => {
    const request: CreateFunctionRequest = {
      name,
      runtime: runtime.value ?? '',
      architecture,
      role:
        roleChoice === 'existing' && existingRole !== undefined
          ? { kind: 'existing', arn: existingRole.arn }
          : { kind: 'default' },
      code,
      ...(description === '' ? {} : { description }),
      ...(memoryCheck?.value === undefined ? {} : { memory: memoryCheck.value }),
      ...(storageCheck.value === undefined ? {} : { ephemeralStorage: storageCheck.value }),
      ...(variables.length === 0 ? {} : { variables: variablesOf(variables) }),
      ...(key === undefined ? {} : { kmsKeyArn: key.arn }),
      ...(network.subnets.length === 0
        ? {}
        : {
            vpcConfig: {
              subnetIds: network.subnets.map(({ id }) => id),
              securityGroupIds: network.securityGroups.map(({ id }) => id),
            },
          }),
      ...(tagsCheck.tags.length === 0
        ? {}
        : { tags: Object.fromEntries(tagsCheck.tags.map(({ key, value }) => [key, value])) }),
    };
    setSentFile(sending);
    create(request);
  };

  // "Cancel" leaves at once while nothing differs from what the form showed when it opened; otherwise it asks (R7).
  // The dialog is on the page only while it asks; once it is answered "keep", focus is back on "Cancel".
  const [asking, setAsking] = useState(false);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const [kept, setKept] = useState(0);
  useEffect(() => {
    if (kept > 0) {
      cancelRef.current?.focus();
    }
  }, [kept]);
  const handleCancel = () => {
    if (
      differs(
        {
          name,
          runtime,
          architecture,
          roleChoice,
          existingRole,
          codeChoice,
          file,
          handler,
          description,
          memory,
          storage,
          variables,
          key,
          network,
          tags,
        },
        opened,
      )
    ) {
      setAsking(true);
      return;
    }
    void navigate(FUNCTIONS_PATH);
  };

  const handleDiscardAnswer = useCallback(
    (answer: DiscardAnswer) => {
      setAsking(false);
      if (answer === 'discard') {
        void navigate(FUNCTIONS_PATH);
      } else {
        setKept((count) => count + 1);
      }
    },
    [navigate],
  );

  const handleRuntimeChange = (option: SelectProps.Option) => {
    setRuntime(option);
    if (codeChoice === 'starter' && offeredRuntime(option.value)?.hasStarterCode !== true) {
      setCodeChoice('zip');
      setHandler('');
    }
  };

  const changeVariable = (index: number, field: keyof VariableRow, value: string) => {
    setVariables((rows) => rows.map((row, at) => (at === index ? { ...row, [field]: value } : row)));
  };

  const failureItem = failure === undefined ? undefined : actionFailureItem(failure.failure, failure.step, endpoint);

  return (
    <>
      <ContentLayout header={<Header variant="h1">{CREATE_FUNCTION_TITLE}</Header>}>
        <form onSubmit={handleSubmit} noValidate>
          <Form
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button ref={cancelRef} variant="link" formAction="none" onClick={handleCancel}>
                  Cancel
                </Button>
                <Button variant="primary" loading={pending} loadingText="Creating the function">
                  {CREATE_FUNCTION_TITLE}
                </Button>
              </SpaceBetween>
            }
          >
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Basic information</Header>}>
                <SpaceBetween size="l" nativeAttributes={{ onFocusCapture: handleRuntimeFilterFocus }}>
                  <FormField label={FUNCTION_NAME} constraintText={NAME_RULE} errorText={nameError}>
                    <Input
                      ref={nameRef}
                      value={name}
                      onChange={({ detail }) => {
                        setName(detail.value);
                      }}
                      invalid={nameError !== undefined}
                      autoComplete={false}
                      spellcheck={false}
                    />
                  </FormField>
                  <FormField label={RUNTIME}>
                    <Select
                      selectedOption={runtime}
                      onChange={({ detail }) => handleRuntimeChange(detail.selectedOption)}
                      options={RUNTIME_OPTIONS}
                      filteringType="auto"
                      filteringAriaLabel={FIND_RUNTIMES}
                      noMatch="No runtimes match"
                    />
                  </FormField>
                  <FormField label={ARCHITECTURE}>
                    <RadioGroup
                      value={architecture}
                      onChange={({ detail }) => {
                        setArchitecture(detail.value as Architecture);
                      }}
                      items={ARCHITECTURES.map((value) => ({
                        value,
                        label: value,
                        description: `The function reports architecture ${value}.`,
                      }))}
                    />
                  </FormField>
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">Permissions</Header>}>
                <SpaceBetween size="l">
                  <FormField label={EXECUTION_ROLE}>
                    <RadioGroup
                      value={roleChoice}
                      onChange={({ detail }) => {
                        setRoleChoice(detail.value as RoleMode);
                      }}
                      items={[
                        { value: 'default', label: CREATE_DEFAULT_ROLE, description: CREATE_DEFAULT_ROLE_DESCRIPTION },
                        { value: 'existing', label: USE_ANOTHER_ROLE, description: 'Uses a role you choose.' },
                      ]}
                    />
                  </FormField>
                  {roleChoice === 'existing' && (
                    <LambdaRoleChoice
                      selectRef={roleRef}
                      connection={connection}
                      label="Existing role"
                      value={existingRole}
                      onChange={setExistingRole}
                      errorText={roleError}
                    />
                  )}
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">{CODE}</Header>}>
                <SpaceBetween size="l">
                  <RadioGroup
                    ariaLabel={CODE}
                    value={codeChoice}
                    onChange={({ detail }) => {
                      setCodeChoice(detail.value as CodeChoice);
                    }}
                    items={[
                      {
                        value: 'starter',
                        label: STARTER_CODE,
                        description: hasStarter
                          ? STARTER_CODE_DESCRIPTION
                          : `Studio has no starter code for ${runtime.value}.`,
                        disabled: !hasStarter,
                      },
                      { value: 'zip', label: UPLOAD_ZIP, description: UPLOAD_ZIP_DESCRIPTION },
                    ]}
                  />
                  {choosesZip && (
                    <SpaceBetween size="l">
                      <FormField label={FILE} constraintText={FILE_RULE} errorText={fileError}>
                        <FileUpload
                          ref={fileRef}
                          accept=".zip"
                          value={fileValue}
                          onChange={({ detail }) => {
                            setFile(detail.value[0] ?? null);
                          }}
                          i18nStrings={{
                            uploadButtonText: () => 'Choose file',
                            dropzoneText: () => 'Drop the file to choose it',
                            removeFileAriaLabel: () => 'Remove the file',
                            limitShowFewer: 'Show fewer files',
                            limitShowMore: 'Show more files',
                            errorIconAriaLabel: 'Error',
                            warningIconAriaLabel: 'Warning',
                          }}
                        />
                      </FormField>
                      <FormField
                        label={HANDLER}
                        description={handlerDescription(runtime.value)}
                        constraintText={HANDLER_RULE}
                        errorText={handlerError}
                      >
                        <Input
                          ref={handlerRef}
                          value={handler}
                          onChange={({ detail }) => {
                            setHandler(detail.value);
                          }}
                          invalid={handlerError !== undefined}
                          autoComplete={false}
                          spellcheck={false}
                        />
                      </FormField>
                    </SpaceBetween>
                  )}
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">Configuration</Header>}>
                <SpaceBetween size="l">
                  <FormField label="Description">
                    <Textarea value={description} onChange={({ detail }) => setDescription(detail.value)} />
                  </FormField>
                  <FormField
                    label="Memory"
                    constraintText={MEMORY_CONSTRAINT}
                    errorText={checked ? memoryCheck?.error : undefined}
                  >
                    <Input
                      ref={memoryRef}
                      inputMode="numeric"
                      value={memory}
                      onChange={({ detail }) => setMemory(detail.value)}
                    />
                  </FormField>
                  <FormField
                    label="Ephemeral storage"
                    constraintText={STORAGE_CONSTRAINT}
                    errorText={checked ? storageCheck.error : undefined}
                  >
                    <Input
                      ref={storageRef}
                      inputMode="numeric"
                      value={storage}
                      onChange={({ detail }) => setStorage(detail.value)}
                    />
                  </FormField>
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">Environment variables</Header>}>
                <SpaceBetween size="l">
                  <AttributeEditor<VariableRow>
                    items={variables}
                    addButtonText="Add variable"
                    removeButtonText="Remove"
                    removeButtonAriaLabel={(row) => (row.key === '' ? 'Remove' : `Remove ${row.key}`)}
                    empty="No environment variables"
                    onAddButtonClick={() => setVariables((rows) => [...rows, { key: '', value: '' }])}
                    onRemoveButtonClick={({ detail }) =>
                      setVariables((rows) => rows.filter((_, index) => index !== detail.itemIndex))
                    }
                    definition={[
                      {
                        label: 'Key',
                        errorText: (_, index) => (checked ? variableErrors[index] : undefined),
                        control: (row, index) => (
                          <Input
                            ref={(element) => {
                              variableRefs.current[index] = element;
                            }}
                            value={row.key}
                            onChange={({ detail }) => changeVariable(index, 'key', detail.value)}
                          />
                        ),
                      },
                      {
                        label: 'Value',
                        control: (row, index) => (
                          <Input
                            value={row.value}
                            onChange={({ detail }) => changeVariable(index, 'value', detail.value)}
                          />
                        ),
                      },
                    ]}
                  />
                  <FormField label="Encryption key for the variables" description="Only enabled symmetric keys.">
                    <ChoiceSelect
                      source={kmsKeyChoices(endpoint, { spec: 'SYMMETRIC_DEFAULT' })}
                      connection={connection}
                      things="keys"
                      value={key}
                      onChange={setKey}
                      fixed="Default key"
                      fixedDescription="No key is sent. The function reports no key."
                    />
                  </FormField>
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">Network</Header>}>
                <NetworkFields
                  ref={networkRef}
                  connection={connection}
                  value={network}
                  onChange={setNetwork}
                  groupErrorText={checked ? groupError : undefined}
                />
              </Container>
              <TagsField
                ref={tagsRef}
                rows={tags}
                onChange={setTags}
                errors={checked ? tagsCheck.errors : undefined}
                valueErrors={checked ? tagsCheck.valueErrors : undefined}
                maxRows={50}
                maxRowsReason="A function can have up to 50 tags."
              />
              {failure !== undefined && failureItem !== undefined && tooLarge === undefined && (
                <Alert type={failureItem.type} header={failureItem.header}>
                  <SpaceBetween size="xxs">
                    <Box variant="span" color="inherit">
                      {failure.failure.kind === 'other' && failure.failure.operation === CREATE_FUNCTION && (
                        <>{CREATE_FUNCTION} · </>
                      )}
                      {failureItem.content}
                    </Box>
                    {failure.createdRole !== undefined && (
                      <Box variant="p" color="inherit">
                        {roleStillThere(failure.createdRole.name)}
                      </Box>
                    )}
                  </SpaceBetween>
                </Alert>
              )}
              {tooLarge !== undefined && failure?.createdRole !== undefined && (
                <Alert type="info">{roleStillThere(failure.createdRole.name)}</Alert>
              )}
            </SpaceBetween>
          </Form>
        </form>
      </ContentLayout>
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
      {announcement}
    </>
  );
}
