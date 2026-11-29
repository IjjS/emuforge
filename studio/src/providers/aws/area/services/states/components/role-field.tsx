import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import type { SelectProps } from '@cloudscape-design/components/select';
import Link from '@cloudscape-design/components/link';
import { useEffect, useState, type Ref } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { roleChoices, trustsService, type RoleChoice } from '../../../components/role-choices';
import { useListedChoice } from './listed-choice';

// The role of a state machine (issue 86, requirement "The forms", S2 and S4): chosen from the emulator's IAM roles,
// read through the area's role source on every opening, never typed. An option is the role's name, described by its
// ARN and, when its trust policy lets Step Functions assume it, "Trusts Step Functions". A role chosen that a later
// answer lacks stays chosen, described "Not in the emulator's list".

/** The service principal of Step Functions, which a role's trust policy must name for a Task state to run. */
export const STATES_PRINCIPAL = 'states.amazonaws.com';

export const ROLE_LABEL = 'Role';
export const ROLE_DESCRIPTION =
  'Pass, Choice, Wait, Succeed and Fail states run with any role. A Task state runs only when the role trusts states.amazonaws.com and its policies allow the task’s action.';
export const TRUSTS_STEP_FUNCTIONS = 'Trusts Step Functions';
// Studio's own Create role screen; a service folder may not import IAM's `CREATE_ROLE_PATH`, whose value this is.
const CREATE_ROLE_PATH = '/aws/iam/roles/create';
export const CREATE_ROLE_LINK = 'Create a role';
// The link opens in a new tab so the form's own input is kept.
const CREATE_ROLE_NEW_TAB = '(opens in a new tab)';
const NO_ROLES = "The emulator's IAM holds no roles. A state machine needs one.";
export const NO_TRUSTING_ROLE =
  'No role in the emulator trusts Step Functions. Pass, Choice, Wait, Succeed and Fail states run; a Task state does not.';

type ReadState = 'empty' | 'none-trusts' | 'trusts' | 'unknown';

/** What a read of the roles says: no role at all, none trusting Step Functions, one that does, or not yet known. */
function stateOf(items: RoleChoice[], token: string | undefined, hasNext: boolean): ReadState | undefined {
  if (items.some((role) => trustsService(role.trustPolicy, STATES_PRINCIPAL))) return 'trusts';
  if (token !== undefined) return undefined;
  if (hasNext) return 'unknown';
  return items.length === 0 ? 'empty' : 'none-trusts';
}

interface RoleFieldProps {
  connection: AreaConnection;
  value: RoleChoice | undefined;
  onChange: (role: RoleChoice) => void;
  errorText?: string | undefined;
  selectRef?: Ref<SelectProps.Ref> | undefined;
  /** Input is dropped, as while a create is in flight. */
  disabled?: boolean | undefined;
}

export function RoleField({ connection, value, onChange, errorText, selectRef, disabled }: RoleFieldProps) {
  const base = roleChoices(connection.engineOrigin, (role) => ({
    description: role.arn,
    ...(trustsService(role.trustPolicy, STATES_PRINCIPAL) ? { tags: [TRUSTS_STEP_FUNCTIONS] } : {}),
  }));
  // What the roles read last said, learned when the field shows and again at each opening's read.
  const [readState, setReadState] = useState<ReadState>('unknown');
  const note = (items: RoleChoice[], token: string | undefined, hasNext: boolean) => {
    const next = stateOf(items, token, hasNext);
    if (next !== undefined) setReadState(next);
  };
  const endpoint = connection.engineOrigin;
  useEffect(() => {
    if (endpoint === undefined) return;
    const abort = new AbortController();
    base
      .read(endpoint, '', undefined, abort.signal)
      .then((page) => {
        note(page.items, undefined, page.next !== undefined);
      })
      .catch(() => {
        // A failed read says so in the choice; no word of an empty list is given.
      });
    return () => {
      abort.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the source is made again each render; the endpoint is what it reads
  }, [endpoint]);
  const listed = useListedChoice(
    {
      ...base,
      read: async (at, text, token, signal) => {
        const page = await base.read(at, text, token, signal);
        note(page.items, token, page.next !== undefined);
        return page;
      },
    },
    value,
  );
  return (
    <FormField label={ROLE_LABEL} description={ROLE_DESCRIPTION} errorText={errorText}>
      <div {...(disabled === true ? { inert: true } : {})}>
        <ChoiceSelect<RoleChoice>
          source={listed.source}
          connection={connection}
          things="roles"
          placeholder="Choose a role"
          none={NO_ROLES}
          triggerVariant="option"
          invalid={errorText !== undefined}
          ariaLabel={ROLE_LABEL}
          selectRef={selectRef}
          value={value}
          onChange={(role) => {
            if (role !== undefined) onChange(role);
          }}
        />
      </div>
      {(readState === 'empty' || readState === 'none-trusts') && (
        <Box color="text-status-inactive" padding={{ top: 'xs' }}>
          {readState === 'empty' ? NO_ROLES : NO_TRUSTING_ROLE}{' '}
          <Link href={CREATE_ROLE_PATH} external externalIconAriaLabel={CREATE_ROLE_NEW_TAB}>
            {CREATE_ROLE_LINK}
          </Link>
        </Box>
      )}
    </FormField>
  );
}
