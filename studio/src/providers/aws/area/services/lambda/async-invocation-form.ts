export const EDIT_ASYNC_INVOCATION = 'Edit asynchronous invocation settings';
export const MAXIMUM_RETRY_ATTEMPTS = 'Maximum retry attempts';
export const MAXIMUM_EVENT_AGE = 'Maximum event age (seconds)';

export const RETRY_OPTIONS = [
  { value: '0', label: '0', description: 'The emulator stores 0 retry attempts.' },
  { value: '1', label: '1', description: 'The emulator stores 1 retry attempt.' },
  { value: '2', label: '2', description: 'The emulator stores 2 retry attempts.' },
];

export const UNSET_RETRIES = { value: '', label: 'Unset', description: 'Leave the retry count unset.' };
