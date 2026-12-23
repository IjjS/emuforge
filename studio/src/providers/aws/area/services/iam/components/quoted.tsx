import './role-detail.css';

import { ValueText } from '../../../components/value-text';

// A sentence of the IAM screens that quotes a name (issue 467, requirement R6): a flash, the "Role not found" sentence.

/**
 * The name as a name, the words around it as free text. Its text is `before`, the name and `after`, character for
 * character.
 */
export function Quoted({
  before,
  name,
  after,
  quoteAndStop = false,
}: {
  before: string;
  name: string;
  after: string;
  quoteAndStop?: boolean;
}) {
  return (
    <>
      <ValueText kind="text" value={before} />
      {quoteAndStop ? <QuotedName name={name} /> : <ValueText kind="name" value={name} />}
      <ValueText kind="text" value={after} />
    </>
  );
}

/** Give a long name a break before its last character so the closing quote and period can stay together. */
function QuotedName({ name }: { name: string }) {
  const characters = [...name];
  const last = characters.pop();
  return (
    <span className="aws-area-value aws-area-value-name aws-iam-quoted-name">
      <span className="aws-area-value aws-area-value-name">
        {`“${characters.join('')}`}
        {last !== undefined && <wbr />}
        {`${last ?? ''}”`}
      </span>
      .
    </span>
  );
}
