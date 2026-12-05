export const REQUIRED_EVENT_MEMBERS = ['id', 'account', 'source', 'time', 'region', 'detail-type'] as const;

function jsonObject(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function firstString(value: unknown): string | undefined {
  return Array.isArray(value) && typeof value[0] === 'string' ? value[0] : undefined;
}

export function sampleEvent(pattern: string, ruleArn: string | undefined, now: Date, id: string): string {
  const object = jsonObject(pattern);
  const [, region = '', account = ''] = /^arn:aws:events:([^:\s]+):([^:\s]+):rule\/.+$/.exec(ruleArn ?? '') ?? [];
  return JSON.stringify(
    {
      version: '0',
      id,
      'detail-type': firstString(object?.['detail-type']) ?? 'Example event',
      source: firstString(object?.source) ?? 'example.source',
      account,
      time: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
      region,
      resources: [],
      detail: {},
    },
    null,
    2,
  );
}

export function checkTesterTexts(pattern: string, event: string): { pattern?: string; event?: string } {
  const errors: { pattern?: string; event?: string } = {};
  if (jsonObject(pattern) === undefined) errors.pattern = 'Enter the pattern as a JSON object.';
  const object = jsonObject(event);
  if (object === undefined) {
    errors.event = 'Enter the event as a JSON object.';
  } else {
    const missing = REQUIRED_EVENT_MEMBERS.filter((member) => !Object.hasOwn(object, member));
    if (missing.length > 0) errors.event = `The event needs ${missing.join(', ')}.`;
  }
  return errors;
}
