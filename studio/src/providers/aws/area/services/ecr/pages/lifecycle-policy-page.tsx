import type { ScreenPageProps } from '../../../screens';
import { PolicyDocumentPage } from '../components/policy-document-form';

export function LifecyclePolicyPage({ connection }: ScreenPageProps) {
  return <PolicyDocumentPage kind="lifecycle" connection={connection} />;
}
