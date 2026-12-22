import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { ValueText } from '../../components/value-text';
import { TemplateListLink, TemplateReadFailure } from './template-feedback';
import type { TemplateQueryState } from './template-queries';

export function TemplateReadState({
  prefix,
  state,
}: {
  prefix: string;
  state: Exclude<TemplateQueryState, { kind: 'found' }>;
}) {
  switch (state.kind) {
    case 'loading':
      return <StatusIndicator type="loading">Loading repository creation template</StatusIndicator>;
    case 'missing':
      return (
        <SpaceBetween size="xs">
          <StatusIndicator type="error">
            Repository creation template <ValueText kind="name" value={prefix} /> not found
          </StatusIndicator>
          <TemplateListLink />
        </SpaceBetween>
      );
    case 'failed':
      return (
        <TemplateReadFailure failure={state.failure} resource="repository creation template" onRetry={state.refresh} />
      );
  }
}
