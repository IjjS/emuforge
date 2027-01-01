const counted = (value: number, unit: string) => `${value.toLocaleString('en-US')} ${unit}`;

export const durationText = (millis: number | undefined) => (millis === undefined ? undefined : counted(millis, 'ms'));

export const bytesText = (bytes: number | undefined) =>
  bytes === undefined ? undefined : counted(bytes, bytes === 1 ? 'byte' : 'bytes');
