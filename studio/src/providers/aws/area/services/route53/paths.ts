export const ROUTE53_PATH = '/aws/route53';
export const ZONES_PATH = `${ROUTE53_PATH}/hosted-zones`;
export const CREATE_ZONE_PATH = `${ZONES_PATH}/create`;
export const ZONE_PATH = `${ZONES_PATH}/zone/{id}`;

export function zonePath(id: string): string {
  return `${ZONES_PATH}/zone/${encodeURIComponent(id)}`;
}

export function hostedZoneId(id: string | undefined): string {
  return id?.replace(/^\/hostedzone\//, '') ?? '';
}

export function isHostedZoneId(id: string): boolean {
  return id.startsWith('Z') && id.length <= 32 && !/[^A-Z0-9]/.test(id);
}
