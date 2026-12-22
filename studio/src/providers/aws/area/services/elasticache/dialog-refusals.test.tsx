import {
  DeleteCacheClusterCommand,
  DescribeCacheClustersCommand,
  ElastiCacheClient,
  ListTagsForResourceCommand,
} from '@aws-sdk/client-elasticache';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { preloadArea } from '../../../../../test/area-preload';
import { connected, FakeEngine, renderApp } from '../../../../../test/home-test-kit';
import { clusterPath } from './paths';

await preloadArea(() => import('../../index'));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([false, true])(
  'announces a cluster delete refusal and keeps the draft (unsupported: %s)',
  async (unsupported) => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      media,
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const engine = new FakeEngine();
    engine.healthAnswers = [connected()];
    vi.stubGlobal('fetch', engine.fetch);
    const id = 'member-cache';
    const operation = 'DeleteCacheCluster';
    const failure = unsupported
      ? new RequestError({ kind: 'not-implemented', operation })
      : new RequestError({
          kind: 'other',
          operation,
          code: 'InvalidCacheClusterState',
          message: 'Cluster is modifying.',
        });
    const remove = vi.fn().mockRejectedValue(failure);
    type Command = DescribeCacheClustersCommand | ListTagsForResourceCommand | DeleteCacheClusterCommand;
    vi.spyOn(ElastiCacheClient.prototype as { send(command: Command): Promise<unknown> }, 'send').mockImplementation(
      async (command) => {
        if (command instanceof DescribeCacheClustersCommand) {
          return {
            CacheClusters: [
              {
                CacheClusterId: id,
                CacheClusterStatus: 'available',
                ARN: `arn:aws:elasticache:us-east-1:000000000000:cluster:${id}`,
              },
            ],
          };
        }
        if (command instanceof ListTagsForResourceCommand) return { TagList: [] };
        return remove();
      },
    );
    renderApp(clusterPath(id));
    const opener = await waitFor(() => {
      const deleteButton = screen.getByRole('button', { name: 'Delete' });
      expect(deleteButton).toBeEnabled();
      expect(deleteButton).not.toHaveAttribute('aria-disabled', 'true');
      return deleteButton;
    });
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog');
    const scope = within(dialog);
    const input = createWrapper(dialog).findInput()?.findNativeInput().getElement();
    if (!input) throw new Error('Missing typed confirmation.');
    fireEvent.change(input, { target: { value: id } });
    const submit = scope.getByRole('button', { name: 'Delete' });
    const name = unsupported
      ? /Not implemented by the emulator.*DeleteCacheCluster/
      : /Could not delete.*Cluster is modifying/;
    let announcements = 0;
    dialog.addEventListener('focusin', ({ target }) => {
      if (target instanceof HTMLElement && target.getAttribute('role') === 'group') announcements++;
    });

    for (const count of unsupported ? [1] : [1, 2]) {
      fireEvent.click(submit);
      expect(await scope.findByRole('group', { name })).toHaveFocus();
      expect(input).toHaveValue(id);
      expect(announcements).toBe(count);
      expect(remove).toHaveBeenCalledTimes(count);
      input.focus();
      fireEvent.change(input, { target: { value: 'draft' } });
      fireEvent.change(input, { target: { value: id } });
      expect(input).toHaveFocus();
      expect(announcements).toBe(count);
    }
    if (unsupported) expect(submit).toBeDisabled();
    fireEvent.click(scope.getByRole('button', { name: 'Cancel' }));
    expect(dialog).not.toBeInTheDocument();
  },
);
