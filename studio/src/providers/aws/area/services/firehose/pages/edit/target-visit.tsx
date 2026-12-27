import { Fragment, useState, type ReactNode } from 'react';

import { targetOf } from '../../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../../components/emulator-line';

/**
 * Mounts `children` anew for another subject, engine or target, so nothing of the earlier one is left and what still
 * answers it finds its component gone. The first name an engine gives its target is no change of it.
 */
export function TargetVisit({
  connection: { engineOrigin, result },
  subject,
  children,
}: {
  connection: AreaConnection;
  subject: string;
  children: ReactNode;
}) {
  const named = result === undefined ? undefined : targetOf(result);
  const [visit, setVisit] = useState({ target: named, count: 0 });
  if (named !== undefined && named !== visit.target) {
    setVisit({ target: named, count: visit.target === undefined ? visit.count : visit.count + 1 });
  }
  return <Fragment key={JSON.stringify([engineOrigin, subject, visit.count])}>{children}</Fragment>;
}
