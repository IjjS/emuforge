const STATUSES = new Map([
  ['CREATING', 'Creating'],
  ['ACTIVE', 'Active'],
  ['UPDATING', 'Updating'],
  ['DELETING', 'Deleting'],
]);

const MODES = new Map([
  ['PROVISIONED', 'Provisioned'],
  ['ON_DEMAND', 'On-demand'],
]);

export function statusText(status: string | undefined): string {
  return status === undefined ? '-' : (STATUSES.get(status) ?? status);
}

export function modeText(mode: string | undefined): string {
  return mode === undefined ? '-' : (MODES.get(mode) ?? mode);
}

export function isActive(status: string | undefined): boolean {
  return status === 'ACTIVE';
}

export function isInBetween(status: string | undefined): boolean {
  return status === 'CREATING' || status === 'UPDATING' || status === 'DELETING';
}

export function isReady(status: string | undefined): boolean {
  return isActive(status) || status === 'UPDATING';
}

export function isOnDemand(mode: string | undefined): boolean {
  return mode === 'ON_DEMAND';
}
