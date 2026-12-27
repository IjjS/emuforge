import type { CertificateBundle } from './import-api';

export interface BundleErrors {
  certificate: string | undefined;
  privateKey: string | undefined;
}

export const EMPTY_BUNDLE: CertificateBundle = { certificate: '', privateKey: '', chain: '' };

export function bundleErrors({ certificate, privateKey }: CertificateBundle): BundleErrors {
  return {
    certificate: certificate.trim() === '' ? 'Enter the PEM certificate.' : undefined,
    privateKey: privateKey.trim() === '' ? 'Enter the PEM private key.' : undefined,
  };
}

export function holdsMaterial({ certificate, privateKey, chain }: CertificateBundle): boolean {
  return certificate !== '' || privateKey !== '' || chain !== '';
}
