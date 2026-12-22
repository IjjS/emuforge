import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { DeleteTemplateDialog } from './components/delete-template-dialog';
import { RegistrySigningSection } from './components/registry-signing';
import { DELETE_SIGNING, deleteSigning, readSigning } from './registry-signing-api';
import { DELETE_TEMPLATE, deleteTemplate } from './template-api';

vi.mock('./registry-signing-api', async (load) => ({
  ...(await load<typeof import('./registry-signing-api')>()),
  deleteSigning: vi.fn(),
  readSigning: vi.fn(),
}));
vi.mock('./template-api', async (load) => ({
  ...(await load<typeof import('./template-api')>()),
  deleteTemplate: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8313';

it.each([
  ['signing configuration', DELETE_SIGNING, deleteSigning, 'delete', /Could not delete signing configuration/],
  ['repository template', DELETE_TEMPLATE, deleteTemplate, 'team', /Delete template failed/],
] as const)(
  'announces identical refusals when deleting a %s and retains the typed confirmation',
  async (resource, operation, request, word, heading) => {
    vi.mocked(readSigning).mockResolvedValue({ kind: 'present', registryId: undefined, rules: [] });
    vi.mocked(request)
      .mockReset()
      .mockRejectedValue(
        new RequestError({
          kind: 'other',
          operation,
          code: 'InvalidParameterException',
          message: 'Resource cannot be deleted.',
        }),
      );
    const dismissed = vi.fn();
    function Area({ revision }: { revision: number }) {
      const root = useRef<HTMLDivElement>(null);
      return (
        <div ref={root} data-revision={revision}>
          <AreaRootContext value={root}>
            {resource === 'signing configuration' ? (
              <RegistrySigningSection connection={{ engineOrigin: endpoint, result: undefined }} />
            ) : (
              <DeleteTemplateDialog endpoint={endpoint} prefix={word} onDismiss={dismissed} onUnavailable={vi.fn()} />
            )}
          </AreaRootContext>
        </div>
      );
    }
    const client = new QueryClient();
    const tree = (revision: number) => (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <Area revision={revision} />
        </QueryClientProvider>
      </MemoryRouter>
    );
    const view = render(tree(1));
    if (resource === 'signing configuration') {
      fireEvent.click(await screen.findByRole('button', { name: 'Delete signing configuration' }));
    }
    const dialog = await screen.findByRole('dialog');
    const field = createWrapper(dialog).findInput()?.findNativeInput().getElement();
    if (!field) throw new Error('Missing typed confirmation.');
    const scope = within(dialog);
    fireEvent.change(field, { target: { value: word } });
    const submit = scope.getByRole('button', { name: 'Delete' });
    let announcements = 0;
    dialog.addEventListener('focusin', ({ target }) => {
      if (target instanceof HTMLElement && target.getAttribute('role') === 'group') announcements++;
    });
    for (const count of [1, 2]) {
      submit.focus();
      fireEvent.click(submit);
      const refusal = await scope.findByRole('group', { name: heading });
      expect(refusal).toHaveFocus();
      expect(refusal).toHaveAccessibleName(expect.stringContaining('Resource cannot be deleted.'));
      expect(scope.queryByRole('alert')).not.toBeInTheDocument();
      expect(field).toHaveValue(word);
      expect(request).toHaveBeenCalledTimes(count);
      expect(announcements).toBe(count);
      field.focus();
      view.rerender(tree(count + 1));
      expect(field).toHaveFocus();
      expect(announcements).toBe(count);
    }
    fireEvent.click(scope.getByRole('button', { name: 'Cancel' }));
    if (resource === 'signing configuration') expect(dialog).not.toBeInTheDocument();
    else expect(dismissed).toHaveBeenCalledOnce();
  },
);
