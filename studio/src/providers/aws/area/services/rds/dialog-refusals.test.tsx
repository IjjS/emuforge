import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../area-root';
import type { FlashItem } from '../../components/page-flash';
import type { DbInstance } from './api';
import { ModifyInstanceDialog } from './components/modify-instance-dialog';

const instance: DbInstance = {
  id: 'orders-db',
  status: 'available',
  engine: 'postgres',
  engineVersion: '16.4',
  instanceClass: 'db.t3.micro',
  deletionProtection: true,
  parameterGroups: [],
  securityGroups: [],
  tags: [],
};

it('keeps the existing focus on each modification refusal and leaves the draft editable', async () => {
  const queryClient = new QueryClient();
  const dismiss = vi.fn();
  const save = vi.fn();
  function Example({ revision }: { revision: number }) {
    const root = useRef<HTMLDivElement>(null);
    const [failure, setFailure] = useState<FlashItem>();
    return (
      <MemoryRouter>
        <QueryClientProvider client={queryClient}>
          <AreaRootContext value={root}>
            <div ref={root} data-revision={revision}>
              <ModifyInstanceDialog
                instance={instance}
                connection={{ result: undefined, engineOrigin: undefined }}
                pending={false}
                failure={failure}
                onDismiss={dismiss}
                onSave={(edits) => {
                  save(edits);
                  setFailure({
                    type: 'error',
                    header: 'ModifyDBInstance failed',
                    content: 'The identifier is unavailable.',
                  });
                }}
              />
            </div>
          </AreaRootContext>
        </QueryClientProvider>
      </MemoryRouter>
    );
  }

  const view = render(<Example revision={1} />);
  const modal = await screen.findByRole('dialog', { name: 'Modify DB instance' });
  const dialog = within(modal);
  const input = dialog.getByRole('textbox', { name: 'DB instance identifier' });
  fireEvent.change(input, { target: { value: 'orders-next' } });
  const submit = dialog.getByRole('button', { name: 'Save changes' });
  for (const attempt of [1, 2]) {
    submit.focus();
    fireEvent.click(submit);
    const alert = createWrapper().findModal()?.findContent().findAlert();
    expect(alert?.findHeader()?.getElement()).toHaveTextContent('ModifyDBInstance failed');
    expect(alert?.findContent().getElement()).toHaveTextContent('The identifier is unavailable.');
    expect(alert?.getElement()).toContainElement(document.activeElement as HTMLElement);
    expect(dialog.queryByRole('alert')).toBeNull();
    expect(save).toHaveBeenCalledTimes(attempt);
    input.focus();
    view.rerender(<Example revision={attempt + 1} />);
    expect(input).toHaveFocus();
    expect(input).toHaveValue('orders-next');
  }
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  expect(dismiss).toHaveBeenCalledOnce();
});
