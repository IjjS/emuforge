import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { type Ref } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { lambdaFunctionChoices, type LambdaFunctionChoice } from '../../../components/lambda-function-choices';

interface FunctionFieldProps {
  connection: AreaConnection;
  value: LambdaFunctionChoice | undefined;
  onChange: (value: LambdaFunctionChoice | undefined) => void;
  allow?: boolean;
  onAllowChange: (allow: boolean) => void;
  errorText?: string | undefined;
  selectRef?: Ref<SelectProps.Ref> | undefined;
}

export function FunctionField({
  connection,
  value,
  onChange,
  allow = true,
  onAllowChange,
  errorText,
  selectRef,
}: FunctionFieldProps) {
  return (
    <SpaceBetween size="m">
      <FormField label="Lambda function" description="A function the emulator holds." errorText={errorText}>
        <ChoiceSelect
          source={lambdaFunctionChoices(connection.engineOrigin)}
          connection={connection}
          things="functions"
          none="No functions in the emulator"
          placeholder="Choose a Lambda function"
          value={value}
          onChange={onChange}
          selectRef={selectRef}
          invalid={errorText !== undefined}
        />
      </FormField>
      {value && <CopyValue label="function ARN" value={value.arn} />}
      <Checkbox
        checked={allow}
        description="Adds a permission to the function's resource policy for this API. Without it the emulator answers 500."
        onChange={({ detail }) => onAllowChange(detail.checked)}
      >
        Allow API Gateway to invoke this function
      </Checkbox>
    </SpaceBetween>
  );
}
