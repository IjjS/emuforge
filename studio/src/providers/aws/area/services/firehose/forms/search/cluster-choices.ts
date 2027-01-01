import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { redshiftClusterChoices, type RedshiftClusterChoice } from '../../choices/catalog/clusters';

type ClusterPage = Awaited<ReturnType<ChoiceSource<RedshiftClusterChoice>['read']>>;

/**
 * The Redshift clusters by identifier, for a stream that holds `heldUrl`. A stream returns an address and no
 * identifier, and the emulator gives several clusters one address, so which of them the stream was made for cannot be
 * told. The address is therefore a choice of its own, before the first cluster that has it; without such a cluster
 * the field finds it unlisted.
 */
export function clusterChoices(
  endpoint: string | undefined,
  heldUrl: string | undefined,
): ChoiceSource<RedshiftClusterChoice> {
  const source = redshiftClusterChoices(endpoint);
  if (heldUrl === undefined) return source;

  const withHeld = (page: ClusterPage, at: string, listed: boolean): ClusterPage => {
    const { items, next } = page;
    const found = items.some(({ jdbcUrl }) => jdbcUrl === heldUrl);
    return {
      items: found && !listed ? [{ identifier: heldUrl, jdbcUrl: heldUrl }, ...items] : items,
      ...(next !== undefined && {
        next,
        readNext: async (signal) => withHeld(await source.read(at, '', next, signal), at, listed || found),
      }),
    };
  };
  return {
    ...source,
    key: [...source.key, heldUrl],
    read: async (at, text, token, signal) => withHeld(await source.read(at, text, token, signal), at, false),
    optionOf: (cluster) =>
      cluster.identifier === heldUrl
        ? {
            value: heldUrl,
            label: heldUrl,
            description: 'What the stream holds now. A cluster in the list has this address.',
          }
        : source.optionOf(cluster),
  };
}
