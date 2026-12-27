import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';

import { RequestError } from '../../../../../../lib/aws/request';
import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { identityOption } from '../../../components/name-identity';
import { roleChoices, type RoleChoice } from '../../../components/role-choices';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { ValueText } from '../../../components/value-text';
import type { AddressProtocol, PlatformItem } from '../api';
import {
  deliveryStreamChoices,
  describeRole,
  platformApplicationChoices,
  platformEndpointChoices,
  streamChoiceAfter,
  UNVERIFIED_STREAM,
  type EndpointChoice,
  type EndpointErrors,
  type HeldStream,
  type StreamChoice,
} from '../endpoint-choices';
import { notImplementedReason } from '../format';

// S4's endpoint for the protocols besides a queue and a function (issue 546, R2): an address typed for email, HTTP and
// SMS, a platform application then one of its endpoints, a delivery stream with the role the subscription delivers with.
// The emulator judges an address; Studio opens none.

/** What the form asks of the endpoint's fields: focus on the first that is not filled. */
export interface EndpointFieldRef {
  focus: () => void;
}

interface FieldsProps<C extends EndpointChoice> {
  engineOrigin: string | undefined;
  connection: AreaConnection;
  value: C | undefined;
  onChange: (choice: EndpointChoice) => void;
  errors?: EndpointErrors | undefined;
  ref?: Ref<EndpointFieldRef> | undefined;
}

const ADDRESSES: Record<AddressProtocol, { rule: string; inputMode: NonNullable<InputProps['inputMode']> }> = {
  email: { rule: 'An email address, such as orders@example.com.', inputMode: 'email' },
  'email-json': { rule: 'An email address, such as orders@example.com.', inputMode: 'email' },
  http: { rule: 'A URL that starts with http://. Studio does not open it.', inputMode: 'url' },
  https: { rule: 'A URL that starts with https://. Studio does not open it.', inputMode: 'url' },
  sms: { rule: 'A phone number with its country code, such as +15555550100.', inputMode: 'tel' },
};

export interface AddressFieldProps {
  protocol: AddressProtocol;
  value: string;
  onChange: (choice: EndpointChoice) => void;
  errors?: EndpointErrors | undefined;
  ref?: Ref<EndpointFieldRef> | undefined;
}

/** "Endpoint", typed. */
export function AddressField({ protocol, value, onChange, errors, ref }: AddressFieldProps) {
  const inputRef = useRef<InputProps.Ref>(null);
  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }), []);
  const { rule, inputMode } = ADDRESSES[protocol];
  return (
    <FormField label="Endpoint" constraintText={rule} errorText={errors?.endpoint}>
      <Input
        ref={inputRef}
        value={value}
        inputMode={inputMode}
        autoComplete={false}
        spellcheck={false}
        onChange={({ detail }) => {
          onChange({ protocol, address: detail.value });
        }}
      />
    </FormField>
  );
}

interface HeldFieldProps<T> {
  label: string;
  description?: string;
  source: ChoiceSource<T>;
  connection: AreaConnection;
  things: string;
  placeholder: string;
  lockedBy?: string | undefined;
  value: T | undefined;
  /** The ARN of the choice made, shown whole below the field: the closed select cuts it where the page is narrow. */
  chosenArn?: string | undefined;
  onChange: (choice: T) => void;
  errorText: string | undefined;
  /** What is to be seen to in the choice made, before any check; the error takes its place. */
  warningText?: string | undefined;
  selectRef: Ref<SelectProps.Ref>;
}

/**
 * A field of one resource the emulator holds. Once the emulator answers 501 for an operation of its list the field is
 * unavailable and names that operation, since asking again gives the same answer; its error then says that alone, as
 * nothing can be chosen or read again.
 */
function HeldField<T>({
  label,
  description,
  source,
  connection,
  things,
  placeholder,
  lockedBy,
  value,
  chosenArn,
  onChange,
  errorText,
  warningText,
  selectRef,
}: HeldFieldProps<T>) {
  const [unavailable, setUnavailable] = useState<string>();
  const reasonRef = useRef<HTMLDivElement>(null);
  // The list that had the focus is gone with the choices: the reason takes it.
  useEffect(() => {
    if (unavailable !== undefined && (document.activeElement ?? document.body) === document.body) {
      reasonRef.current?.focus();
    }
  }, [unavailable]);

  const read: ChoiceSource<T>['read'] = async (...request) => {
    try {
      return await source.read(...request);
    } catch (error) {
      if (error instanceof RequestError && error.failure.kind === 'not-implemented') {
        setUnavailable(error.failure.operation);
      }
      throw error;
    }
  };

  return (
    <FormField
      label={label}
      description={description}
      constraintText={chosenArn === undefined ? undefined : <ValueText kind="address" value={chosenArn} />}
      errorText={errorText === undefined || unavailable === undefined ? errorText : notImplementedReason(unavailable)}
      warningText={unavailable === undefined ? warningText : undefined}
    >
      {unavailable === undefined ? (
        <ChoiceSelect<T>
          source={{ ...source, read }}
          connection={connection}
          things={things}
          none={`No ${things} found`}
          placeholder={placeholder}
          lockedBy={lockedBy}
          invalid={errorText !== undefined}
          selectRef={selectRef}
          triggerVariant="option"
          value={value}
          onChange={(choice) => {
            if (choice !== undefined) {
              onChange(choice);
            }
          }}
        />
      ) : (
        <>
          <Select
            disabled
            options={[]}
            selectedOption={value === undefined ? null : identityOption(source.optionOf(value))}
            placeholder={placeholder}
            triggerVariant="option"
          />
          <div ref={reasonRef} tabIndex={-1} role="status">
            <Box color="text-status-inactive" padding={{ top: 'xxs' }}>
              Not implemented by the emulator. The emulator answered 501 Not Implemented for {unavailable}.
            </Box>
          </div>
        </>
      )}
    </FormField>
  );
}

type ApplicationChoice = Extract<EndpointChoice, { protocol: 'application' }>;

/** "Platform application", then "Platform endpoint" among that application's. */
export function ApplicationFields({
  engineOrigin,
  connection,
  value,
  onChange,
  errors,
  ref,
}: FieldsProps<ApplicationChoice>) {
  const application = value?.application;
  const chosen = application !== undefined;
  const applicationRef = useRef<SelectProps.Ref>(null);
  const endpointRef = useRef<SelectProps.Ref>(null);
  useImperativeHandle(ref, () => ({ focus: () => (chosen ? endpointRef : applicationRef).current?.focus() }), [chosen]);
  return (
    <SpaceBetween size="l">
      <HeldField<PlatformItem>
        label="Platform application"
        source={platformApplicationChoices(engineOrigin)}
        connection={connection}
        things="platform applications"
        placeholder="Choose a platform application"
        value={application}
        chosenArn={application?.arn}
        errorText={errors?.application}
        selectRef={applicationRef}
        onChange={(next) => {
          // An endpoint belongs to one application: another application starts the choice again.
          onChange({
            protocol: 'application',
            application: next,
            endpoint: next.arn === application?.arn ? value?.endpoint : undefined,
          });
        }}
      />
      <HeldField<PlatformItem>
        label="Platform endpoint"
        source={platformEndpointChoices(engineOrigin, application?.arn ?? '')}
        connection={connection}
        things="platform endpoints"
        placeholder="Choose a platform endpoint"
        lockedBy={chosen ? undefined : 'a platform application'}
        value={value?.endpoint}
        chosenArn={value?.endpoint?.arn}
        errorText={errors?.endpoint}
        selectRef={endpointRef}
        onChange={(endpoint) => {
          onChange({ protocol: 'application', application, endpoint });
        }}
      />
    </SpaceBetween>
  );
}

/** "Delivery stream" and "Subscription role"; neither narrows the other. */
export function StreamFields({ engineOrigin, connection, value, onChange, errors, ref }: FieldsProps<StreamChoice>) {
  const choice: StreamChoice = value ?? { protocol: 'firehose', stream: undefined, role: undefined };
  const { stream, role } = choice;
  // An unverified stream is the first field to see to, as one not chosen is.
  const chosen = stream !== undefined && choice.unverified !== true;
  const streamRef = useRef<SelectProps.Ref>(null);
  const roleRef = useRef<SelectProps.Ref>(null);
  useImperativeHandle(ref, () => ({ focus: () => (chosen ? roleRef : streamRef).current?.focus() }), [chosen]);
  return (
    <SpaceBetween size="l">
      <HeldField<HeldStream>
        label="Delivery stream"
        source={deliveryStreamChoices(engineOrigin, (reading) => {
          const next = streamChoiceAfter(choice, reading);
          if (next !== choice) {
            onChange(next);
          }
        })}
        connection={connection}
        things="delivery streams"
        placeholder="Choose a delivery stream"
        value={stream}
        errorText={errors?.endpoint}
        warningText={choice.unverified === true ? UNVERIFIED_STREAM : undefined}
        selectRef={streamRef}
        onChange={(next) => {
          onChange({ protocol: 'firehose', stream: next, role });
        }}
      />
      <HeldField<RoleChoice>
        label="Subscription role"
        description="The IAM role the subscription delivers to the stream with. Studio lists every role and does not check what each allows."
        source={roleChoices(engineOrigin, describeRole)}
        connection={connection}
        things="roles"
        placeholder="Choose a role"
        value={role}
        chosenArn={role?.arn}
        errorText={errors?.role}
        selectRef={roleRef}
        onChange={(next) => {
          onChange({ ...choice, role: next });
        }}
      />
    </SpaceBetween>
  );
}
