export const USE_DEFAULT = {
  value: '',
  label: 'Use default',
  description: 'Leave this setting out of the request.',
} as const;
export const CREATE_USE_DEFAULT = { value: USE_DEFAULT.value, label: USE_DEFAULT.label } as const;
export const NONE = { value: '', label: 'None', description: 'Do not send a value.' };
