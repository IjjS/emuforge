import './parameter-group-link.css';

import Link from '@cloudscape-design/components/link';

import { NameText } from '../../../components/name-text';
import { useFollow } from '../../../components/use-follow';
import { parameterGroupHref } from '../format';
import type { ParameterGroupKind } from '../parameter-group-api';
import { PARAMETER_GROUP_WORDS } from '../parameter-group-kinds';

/** The name of a parameter group in a flash, as the link to its page. */
export function ParameterGroupFlashLink({ kind, name }: { kind: ParameterGroupKind; name: string }) {
  const handleFollow = useFollow();
  return (
    <Link
      href={parameterGroupHref(PARAMETER_GROUP_WORDS[kind].listPath, name)}
      color="inverted"
      onFollow={handleFollow}
    >
      <span className="rds-parameter-group-flash-link">
        <NameText name={name} />
      </span>
    </Link>
  );
}
