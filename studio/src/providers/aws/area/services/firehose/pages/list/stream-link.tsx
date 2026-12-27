import Link from '@cloudscape-design/components/link';

import { NameText } from '../../../../components/name-text';
import { useFollow } from '../../../../components/use-follow';
import { streamPath } from '../../paths';

export function StreamLink({ name, inFlash = false }: { name: string; inFlash?: boolean }) {
  const follow = useFollow();
  return (
    <Link href={streamPath(name)} onFollow={follow} {...(inFlash && { color: 'inverted' })}>
      <NameText name={name} />
    </Link>
  );
}
