import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import type { TagRow } from '../../../lib/tag-rows';
import { checkIamTags, pathMessage } from './create-role-rules';
import { ReviewStep } from './review-step';

function Step({ initialTags = [] }: { initialTags?: TagRow[] }) {
  const [values, setValues] = useState({ path: '', tags: initialTags });
  const path = pathMessage(values.path);
  const tags = checkIamTags(values.tags);
  return (
    <ReviewStep
      name="team-role"
      description=""
      path={values.path}
      tags={values.tags}
      messages={{ ...(path !== undefined && { path }), tags }}
      onChange={(change) => setValues({ path: change.path ?? values.path, tags: [...(change.tags ?? values.tags)] })}
      trustPolicy="{}"
      policies={[]}
      onEdit={() => undefined}
      nameRef={{ current: null }}
      descriptionRef={{ current: null }}
      pathRef={{ current: null }}
      tagsRef={{ current: null }}
      failure={undefined}
    />
  );
}

describe('role review', () => {
  it('shows an empty Path with its constraint and the area tags field', () => {
    const { container } = render(<Step />);
    expect(screen.getByRole('textbox', { name: 'Path' })).toHaveValue('');
    expect(screen.getByText("Begins and ends with /. Empty: the emulator's own, /.")).toBeInTheDocument();
    expect(createWrapper(container).findAttributeEditor()?.findRows()).toHaveLength(0);
  });

  it.each(['team/', '/team'])('shows the path rule for %s', (path) => {
    render(<Step />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Path' }), { target: { value: path } });
    expect(screen.getByText('Begin and end the path with /.')).toBeInTheDocument();
  });

  it('shows each tag rule at the corresponding key or value', () => {
    const { container } = render(
      <Step
        initialTags={[
          { key: 'team', value: '' },
          { key: 'team', value: '' },
          { key: 'aws:owner', value: '' },
          { key: 'x'.repeat(129), value: '' },
          { key: 'owner', value: 'x'.repeat(257) },
        ]}
      />,
    );
    const editor = createWrapper(container).findAttributeEditor();
    expect(editor?.findRow(2)?.findField(1)?.findError()?.getElement()).toHaveTextContent('This key is already used.');
    expect(editor?.findRow(3)?.findField(1)?.findError()?.getElement()).toHaveTextContent(
      'A key cannot begin with “aws:”.',
    );
    expect(editor?.findRow(4)?.findField(1)?.findError()?.getElement()).toHaveTextContent(
      'A key can have up to 128 characters.',
    );
    expect(editor?.findRow(5)?.findField(2)?.findError()?.getElement()).toHaveTextContent(
      'A value can have up to 256 characters.',
    );
  });
});
