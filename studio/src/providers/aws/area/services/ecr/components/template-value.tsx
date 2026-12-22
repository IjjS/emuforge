import { CopyValue } from '../../../components/copy-value';
import { creationDateText, NO_DATE } from '../../../components/format-date';
import { ValueText, type ValueKind } from '../../../components/value-text';

const EMPTY_STRING = 'Empty string';

interface TemplateValueProps {
  value: string | undefined;
  kind?: ValueKind;
  copyLabel?: string;
}

export function TemplateValue({ value, kind = 'text', copyLabel }: TemplateValueProps) {
  if (value === undefined) return 'Not set';
  if (value === '') return EMPTY_STRING;
  if (copyLabel !== undefined) return <CopyValue label={copyLabel} value={value} kind={kind} />;
  const text = <ValueText kind={kind} value={value} />;
  return kind === 'text' ? <span style={{ whiteSpace: 'pre-wrap' }}>{text}</span> : text;
}

export function TemplateDate({ date }: { date: Date | undefined }) {
  const value = creationDateText(date);
  return <TemplateValue kind="fixed" value={value === NO_DATE ? undefined : value} />;
}

export function TemplateApplications({ values }: { values: readonly string[] | undefined }) {
  if (values === undefined) return 'Not set';
  if (values.length === 0) return 'None';
  return values.map((value, index) => (
    <span key={index}>
      {index > 0 && ' '}
      <ValueText kind="fixed" value={`${value || EMPTY_STRING}${index < values.length - 1 ? ',' : ''}`} />
    </span>
  ));
}
