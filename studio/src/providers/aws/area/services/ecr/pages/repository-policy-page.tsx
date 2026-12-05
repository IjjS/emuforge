import type { ScreenPageProps } from '../../../screens';
import { PolicyDocumentPage } from '../components/policy-document-form';

export function RepositoryPolicyPage({ connection }: ScreenPageProps) {
  return <PolicyDocumentPage kind="repository" connection={connection} />;
}
