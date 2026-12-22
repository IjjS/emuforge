import Box from '@cloudscape-design/components/box';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';

import { CopyValue } from '../../../components/copy-value';
import { ValueText, type ValueKind } from '../../../components/value-text';
import type { PolicyStatement } from '../policy-api';

function valuesOf<T>(value: T | T[]): T[] {
  return Array.isArray(value) ? value : [value];
}

function PolicyValues({ values, copyLabel }: { values: string[]; copyLabel?: string }) {
  return (
    <SpaceBetween size="xxxs">
      {values.map((value, index) => {
        const kind: ValueKind = value.startsWith('arn:') ? 'address' : 'name';
        return copyLabel && kind === 'address' ? (
          <div key={index}>
            <CopyValue label={copyLabel} value={value} />
          </div>
        ) : (
          <div key={index}>
            <ValueText kind={kind} value={value} />
          </div>
        );
      })}
    </SpaceBetween>
  );
}

export function PermissionStatement({ statement, actions }: { statement: PolicyStatement; actions: ReactNode }) {
  const { Sid, Effect, Principal, Action, Resource, Condition } = statement;
  return (
    <Container
      header={
        <Header variant="h3" actions={actions}>
          <ValueText kind="name" value={Sid} />
        </Header>
      }
    >
      <SpaceBetween size="m">
        <ColumnLayout columns={2}>
          <div>
            <Box variant="awsui-key-label">Effect</Box>
            <ValueText kind="fixed" value={Effect} />
          </div>
          <div>
            <Box variant="awsui-key-label">Principal</Box>
            {typeof Principal === 'string' ? (
              <PolicyValues values={[Principal]} copyLabel="Principal" />
            ) : (
              <SpaceBetween size="xs">
                {Object.entries(Principal).map(([kind, values]) => (
                  <div key={kind}>
                    <Box variant="small">
                      <ValueText kind="name" value={kind} />
                    </Box>
                    <PolicyValues values={valuesOf(values)} copyLabel="Principal" />
                  </div>
                ))}
              </SpaceBetween>
            )}
          </div>
          <div>
            <Box variant="awsui-key-label">Action</Box>
            <PolicyValues values={valuesOf(Action)} />
          </div>
          <div>
            <Box variant="awsui-key-label">Resource</Box>
            <PolicyValues values={valuesOf(Resource)} copyLabel="Resource" />
          </div>
        </ColumnLayout>
        <div>
          <Box variant="awsui-key-label">Conditions</Box>
          {Condition === undefined || Object.keys(Condition).length === 0 ? (
            'None'
          ) : (
            <SpaceBetween size="s">
              {Object.entries(Condition).map(([operator, keys]) => (
                <div key={operator}>
                  <Box variant="small">
                    <ValueText kind="name" value={operator} />
                  </Box>
                  <SpaceBetween size="xs">
                    {Object.entries(keys).map(([key, values]) => (
                      <div key={key}>
                        <Box variant="awsui-key-label">
                          <ValueText kind="name" value={key} />
                        </Box>
                        <Box padding={{ left: 's' }}>
                          <PolicyValues values={valuesOf(values).map(String)} copyLabel={key} />
                        </Box>
                      </div>
                    ))}
                  </SpaceBetween>
                </div>
              ))}
            </SpaceBetween>
          )}
        </div>
      </SpaceBetween>
    </Container>
  );
}
