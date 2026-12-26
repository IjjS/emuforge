import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { ReactNode, Ref } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { ValueText } from '../../../components/value-text';
import { NONE } from '../format';
import type { Ec2Read } from '../queries';
import type { DefaultTemplateVersion } from '../template-launch-api';
import type { LaunchTemplate } from '../template-list-api';
import { CREATE_TEMPLATE_PATH, CREATE_TEMPLATE_TITLE, TEMPLATES_WORD } from '../template-list-format';
import { templateChoices } from '../template-list-queries';
import { Ec2ReadSelect } from './ec2-read-choice';

function DefaultVersion({ version }: { version: DefaultTemplateVersion }) {
  const { number, description, imageId, instanceType } = version;
  return (
    <KeyValuePairs
      ariaLabel="Default version"
      columns={2}
      items={[
        {
          label: 'Version number',
          value: <ValueText kind="fixed" value={number === undefined ? undefined : String(number)} none={NONE} />,
        },
        { label: 'Description', value: <ValueText kind="text" value={description} none={NONE} /> },
        { label: 'Image ID', value: <ValueText kind="name" value={imageId} none={NONE} /> },
        { label: 'Instance type', value: <ValueText kind="fixed" value={instanceType} none={NONE} /> },
      ]}
    />
  );
}

interface TemplateLaunchFieldsProps {
  connection: AreaConnection;
  template: LaunchTemplate | undefined;
  /** The read of the chosen template's default version. */
  version: Ec2Read<DefaultTemplateVersion>;
  /** Shown in place of the version when that read failed. */
  versionFailure: ReactNode;
  errorText: string | undefined;
  selectRef: Ref<SelectProps.Ref>;
  onChange: (template: LaunchTemplate) => void;
}

/** The launch form's fields while it launches from a template: the template and what its default version holds. */
export function TemplateLaunchFields({
  connection,
  template,
  version,
  versionFailure,
  errorText,
  selectRef,
  onChange,
}: TemplateLaunchFieldsProps) {
  return (
    <Container header={<Header variant="h2">Launch template</Header>}>
      <SpaceBetween size="l">
        <FormField
          label="Launch template"
          errorText={errorText}
          secondaryControl={
            // In a new tab, so the choices made here stay; the templates are read again at the next opening.
            <Link href={CREATE_TEMPLATE_PATH} external externalIconAriaLabel="(opens in a new tab)">
              {CREATE_TEMPLATE_TITLE}
            </Link>
          }
        >
          <Ec2ReadSelect<LaunchTemplate>
            selectRef={selectRef}
            source={templateChoices(connection.engineOrigin)}
            connection={connection}
            things={TEMPLATES_WORD}
            placeholder="Choose a launch template"
            invalid={errorText !== undefined}
            triggerVariant="option"
            value={template}
            // The chosen template may have changed or gone since; its summary is read again with the choices, unless
            // the emulator lacks that read (`useDefaultTemplateVersion`).
            onOpen={version.refresh}
            onChange={(chosen) => {
              if (chosen !== undefined) onChange(chosen);
            }}
          />
        </FormField>
        {template !== undefined && (
          <div>
            <Box variant="h3" padding={{ bottom: 'xs' }}>
              Default version
            </Box>
            {versionFailure}
            {version.loading && <StatusIndicator type="loading">Loading default version</StatusIndicator>}
            {version.value !== undefined && <DefaultVersion version={version.value} />}
          </div>
        )}
      </SpaceBetween>
    </Container>
  );
}
