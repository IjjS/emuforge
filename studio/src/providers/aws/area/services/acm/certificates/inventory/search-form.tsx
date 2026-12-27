import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState, type FormEvent } from 'react';

import { SEARCH_CERTIFICATES, type CertificateSearch, type SearchMode } from './api';

// eslint-disable-next-line react-refresh/only-export-components -- the page repeats the submitted mode in these words
export const SEARCH_LABELS: Readonly<Record<SearchMode, string>> = {
  'common-name': 'Common name contains',
  'alternative-name': 'Alternative name equals',
};

const COMMON_NAME = { value: 'common-name', label: SEARCH_LABELS['common-name'] } as const;
const ALTERNATIVE_NAME = { value: 'alternative-name', label: SEARCH_LABELS['alternative-name'] } as const;
const MODES = [COMMON_NAME, ALTERNATIVE_NAME] as const;

interface CertificateSearchFormProps {
  /** The table shows a search's matches rather than the whole inventory. */
  active: boolean;
  /** The emulator answered an earlier search with 501. */
  unavailable: boolean;
  onSubmit: (search: CertificateSearch | undefined) => void;
}

export function CertificateSearchForm({ active, unavailable, onSubmit }: CertificateSearchFormProps) {
  const [mode, setMode] = useState<(typeof MODES)[number]>(COMMON_NAME);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const input = useRef<InputProps.Ref>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (unavailable) return;
    const name = text.trim();
    if (name === '') {
      setError('Enter a name to search for.');
      input.current?.focus();
      return;
    }
    setError('');
    setText(name);
    onSubmit({ mode: mode.value, text: name });
  }

  function handleClear() {
    setText('');
    setError('');
    if (active) onSubmit(undefined);
    input.current?.focus();
  }

  return (
    <form onSubmit={handleSubmit} role="search" aria-label="Search certificates">
      <FormField label="Search certificates" errorText={error} stretch>
        <SpaceBetween direction="horizontal" size="xs">
          <Select
            ariaLabel="Search by"
            options={MODES}
            selectedOption={mode}
            onChange={({ detail }) =>
              setMode(MODES.find(({ value }) => value === detail.selectedOption.value) ?? COMMON_NAME)
            }
          />
          <Input
            ref={input}
            type="search"
            ariaLabel="Name to search for"
            clearAriaLabel="Clear the name"
            value={text}
            onChange={({ detail }) => setText(detail.value)}
          />
          <Button
            formAction="submit"
            disabled={unavailable}
            disabledReason={unavailable ? `${SEARCH_CERTIFICATES} is not implemented by the emulator.` : undefined}
          >
            Search
          </Button>
          <Button formAction="none" disabled={!active && text === '' && error === ''} onClick={handleClear}>
            Clear
          </Button>
        </SpaceBetween>
      </FormField>
    </form>
  );
}
