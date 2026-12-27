import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';

import type { GroupProps } from '../common/contract';
import { TextField } from '../common/controls';
import { useFields } from '../common/fields-context';
import { rowOf, useFocusAfterChange } from './rows';
import { newTextRow, textGuidance, type TextLimits, type TextListDraft } from './text-list';

/** The texts in order. `title` names the list ("Databases to include"), `noun` one of them ("database to include"). */
export function TextListFields({
  path,
  title,
  noun,
  limits,
  draft,
  onChange,
}: Omit<GroupProps<TextListDraft>, 'start'> & { title: string; noun: string; limits: TextLimits }) {
  const { pending, bind } = useFields();
  const focusNext = useFocusAfterChange(draft);
  const name = `${noun.charAt(0).toUpperCase()}${noun.slice(1)}`;
  return (
    <div role="group" aria-label={title}>
      <SpaceBetween size="xs">
        <Box variant="awsui-key-label">{title}</Box>
        {draft.map(({ id, text }, index) => {
          const change = rowOf(onChange, id);
          return (
            <SpaceBetween key={id} size="xxs">
              <TextField
                path={`${path}.${String(index)}`}
                label={`${name} ${String(index + 1)}`}
                value={text}
                onChange={(next) => change((row) => ({ ...row, text: next }))}
              />
              <Button
                variant="inline-link"
                formAction="none"
                disabled={pending}
                ariaLabel={`Remove ${noun} ${String(index + 1)}`}
                onClick={() => {
                  focusNext(path);
                  onChange((rows) => rows.filter((row) => row.id !== id));
                }}
              >
                Remove
              </Button>
            </SpaceBetween>
          );
        })}
        <FormField constraintText={textGuidance(limits)}>
          <Button
            ref={bind(path)}
            formAction="none"
            iconName="add-plus"
            disabled={pending}
            onClick={() => {
              focusNext(`${path}.${String(draft.length)}`);
              const row = newTextRow();
              onChange((rows) => [...rows, row]);
            }}
          >
            {`Add ${noun}`}
          </Button>
        </FormField>
      </SpaceBetween>
    </div>
  );
}
