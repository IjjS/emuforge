import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import KeyValuePairs, { type KeyValuePairsProps } from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { borderWidthField, colorBorderDividerDefault, spaceScaledM } from '@cloudscape-design/design-tokens';
import { useState, type ReactNode } from 'react';

import { CopyValue } from '../../../../components/copy-value';
import { creationDateText } from '../../../../components/format-date';
import { NameText } from '../../../../components/name-text';
import { ValueText } from '../../../../components/value-text';
import { entryTitle, memberLabel, memberText, memberWords } from './member-labels';

// Any part of a description as returned: absent members do not show, and a blank, a false and a zero read apart.

interface PairItem extends KeyValuePairsProps.Pair {
  /** Takes the whole width, as an address does, so that it wraps as little as it can. */
  wide?: boolean;
}

/** Labels and values in the order given: a wide one has a row of its own, the others share columns. */
export function Pairs({ items }: { items: readonly PairItem[] }) {
  const runs: { wide: boolean; items: KeyValuePairsProps.Pair[] }[] = [];
  for (const { wide = false, ...item } of items) {
    const last = runs.at(-1);
    if (last?.wide === wide) last.items.push(item);
    else runs.push({ wide, items: [item] });
  }
  return (
    <SpaceBetween size="m">
      {runs.map((run, at) => (
        <KeyValuePairs key={at} columns={run.wide ? 1 : 3} minColumnWidth={260} items={run.items} />
      ))}
    </SpaceBetween>
  );
}

const EMPTY = (
  <Box variant="span" color="text-body-secondary">
    Empty
  </Box>
);

/** The configurations that are long and are opened where they stand. */
const OPENED_IN_PLACE: ReadonlySet<string> = new Set([
  'InputFormatConfiguration',
  'OutputFormatConfiguration',
  'S3BackupDescription',
  'S3DestinationDescription',
  'SchemaConfiguration',
]);

/** Lists whose entries are a name and a value the user gave. */
const PAIRS: ReadonlyMap<string, readonly [name: string, value: string]> = new Map([
  ['CommonAttributes', ['AttributeName', 'AttributeValue']],
  ['Parameters', ['ParameterName', 'ParameterValue']],
]);

/** Holds the token it was asked to show. Another token is hidden, and so is the first one if it comes back. */
function TokenText({ token }: { token: string }) {
  const [shown, setShown] = useState<string>();
  if (shown !== undefined && shown !== token) setShown(undefined);
  const visible = shown === token;
  return (
    <SpaceBetween direction="horizontal" size="xs">
      {visible ? <ValueText kind="name" value={token} /> : 'Hidden'}
      <Button variant="inline-link" onClick={() => setShown(visible ? undefined : token)}>
        {visible ? 'Hide token' : 'Show token'}
      </Button>
    </SpaceBetween>
  );
}

function TextValue({ member, label, value }: { member: string; label: string; value: string }) {
  if (value === '') return EMPTY;
  if (member === 'HECToken') return <TokenText token={value} />;
  const { kind, copy } = memberText(member);
  return copy ? <CopyValue label={label} kind={kind} value={value} /> : <ValueText kind={kind} value={value} />;
}

/** A value in the words the forms use, with the value as returned beside it. */
function WordedValue({ words, value }: { words: string; value: string }) {
  return (
    <>
      <ValueText kind="fixed" value={words} />{' '}
      <Box variant="span" color="text-body-secondary">
        (<ValueText kind="fixed" value={value} />)
      </Box>
    </>
  );
}

type Leaf = string | number | boolean | Date | readonly string[];

function isLeaf(value: unknown): value is Leaf {
  return (
    typeof value !== 'object' ||
    value instanceof Date ||
    (Array.isArray(value) && value.every((item) => typeof item === 'string'))
  );
}

function LeafValue({ member, value }: { member: string; value: Leaf }) {
  const label = memberLabel(member);
  const words = memberWords(member, value);
  if (words !== undefined) return <WordedValue words={words} value={String(value)} />;
  if (typeof value === 'string') return <TextValue member={member} label={label} value={value} />;
  if (value instanceof Date) return <ValueText kind="fixed" value={creationDateText(value)} />;
  if (typeof value !== 'object') return <ValueText kind="fixed" value={String(value)} />;
  if (value.length === 0) return <>None</>;
  return (
    <SpaceBetween size="xxs">
      {value.map((item, at) => (
        <div key={at}>
          <TextValue member={member} label={`${label} ${item}`} value={item} />
        </div>
      ))}
    </SpaceBetween>
  );
}

/** Pairs the user named, in the order returned. */
function NamedValues({ pairs }: { pairs: readonly (readonly [name: unknown, value: unknown])[] }) {
  return (
    <Pairs
      items={pairs.map(([name, value]) => {
        const text = typeof name === 'string' ? name : '';
        return {
          label: <NameText name={text} none={EMPTY} />,
          value: typeof value === 'string' ? <TextValue member={text} label={text} value={value} /> : '-',
          wide: isAddress(text),
        };
      })}
    />
  );
}

function isAddress(member: string): boolean {
  return memberText(member).kind === 'address';
}

function headingFor(level: number): 'h3' | 'h4' | 'h5' {
  return level <= 3 ? 'h3' : level === 4 ? 'h4' : 'h5';
}

export function SettingGroup({ title, level, children }: { title: string; level: number; children: ReactNode }) {
  return (
    <div role="group" aria-label={title}>
      <SpaceBetween size="xs">
        <Box variant={headingFor(level)}>{title}</Box>
        {children}
      </SpaceBetween>
    </div>
  );
}

function Indented({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        borderInlineStart: `${borderWidthField} solid ${colorBorderDividerDefault}`,
        paddingInlineStart: spaceScaledM,
      }}
    >
      {children}
    </div>
  );
}

function NestedValue({ member, value, level }: { member: string; value: object; level: number }) {
  const pair = PAIRS.get(member);
  if (Array.isArray(value)) {
    const entries = value as readonly Record<string, unknown>[];
    if (pair !== undefined) return <NamedValues pairs={entries.map((entry) => [entry[pair[0]], entry[pair[1]]])} />;
    return (
      <SpaceBetween size="m">
        {entries.map((entry, at) => (
          <SettingGroup key={at} title={entryTitle(member, at)} level={level + 1}>
            <Indented>
              <Settings settings={entry} level={level + 2} />
            </Indented>
          </SettingGroup>
        ))}
      </SpaceBetween>
    );
  }
  if (member === 'ColumnToJsonKeyMappings') return <NamedValues pairs={Object.entries(value)} />;
  return <Settings settings={value} level={level + 1} />;
}

interface SettingsProps {
  settings: object;
  /** The heading level of the groups inside. */
  level: number;
}

/** Every returned member of `settings`: its values first, then each group of its own. */
export function Settings({ settings, level }: SettingsProps) {
  const members = Object.entries(settings).filter(([, value]) => value !== undefined && value !== null) as [
    string,
    Leaf | object,
  ][];
  if (members.length === 0) return <Box color="text-body-secondary">No settings returned.</Box>;
  const leaves = members
    .flatMap(([member, value]) => (isLeaf(value) ? [{ member, value }] : []))
    // The addresses stand together, before the short values.
    .sort((one, other) => Number(isAddress(other.member)) - Number(isAddress(one.member)));
  const groups = members.flatMap(([member, value]) => (isLeaf(value) ? [] : [{ member, value }]));
  return (
    <SpaceBetween size="m">
      {leaves.length > 0 && (
        <Pairs
          items={leaves.map(({ member, value }) => ({
            label: memberLabel(member),
            value: <LeafValue member={member} value={value} />,
            wide: isAddress(member),
          }))}
        />
      )}
      {groups.map(({ member, value }) => {
        const title = memberLabel(member);
        const content = (
          <Indented>
            <NestedValue member={member} value={value} level={level} />
          </Indented>
        );
        return OPENED_IN_PLACE.has(member) ? (
          <ExpandableSection key={member} headerText={title} headingTagOverride={headingFor(level)}>
            {content}
          </ExpandableSection>
        ) : (
          <SettingGroup key={member} title={title} level={level}>
            {content}
          </SettingGroup>
        );
      })}
    </SpaceBetween>
  );
}
