import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import type { FieldErrors } from '../contracts';
import { cidrField, newCidr, newNetwork, type CidrRow, type RemoteNetwork, type SettingsField } from './draft';

interface RemoteNetworksProps {
  kind: 'node' | 'pod';
  heading: string;
  networks: readonly RemoteNetwork[];
  errors: FieldErrors<SettingsField>;
  disabled: boolean;
  onChange: (update: (networks: readonly RemoteNetwork[]) => readonly RemoteNetwork[]) => void;
}

/** The remote networks of one kind, each a group of CIDR blocks. */
export function RemoteNetworks({ kind, heading, networks, errors, disabled, onChange }: RemoteNetworksProps) {
  const addNetwork = useRef<ButtonProps.Ref>(null);
  // The row just added, which takes focus as it appears.
  const [added, setAdded] = useState<number>();

  const changeCidrs = (key: number, update: (cidrs: readonly CidrRow[]) => readonly CidrRow[]) =>
    onChange((current) =>
      current.map((network) => (network.key === key ? { ...network, cidrs: update(network.cidrs) } : network)),
    );

  return (
    <SpaceBetween size="s">
      <Header variant="h3">{heading}</Header>
      {networks.map(({ key, cidrs }, index) => {
        const name = `${kind} network ${String(index + 1)}`;
        return (
          <div key={key} role="group" aria-label={`Remote ${name}`}>
            <SpaceBetween size="xs">
              <AttributeEditor
                items={cidrs}
                addButtonText="Add CIDR block"
                removeButtonText="Remove"
                removeButtonAriaLabel={(row) => `Remove CIDR block ${String(cidrs.indexOf(row) + 1)} of ${name}`}
                empty="No CIDR blocks"
                disableAddButton={disabled}
                // A network goes away with its own button, so its last block stays.
                isItemRemovable={() => !disabled && cidrs.length > 1}
                onAddButtonClick={() => {
                  const row = newCidr();
                  setAdded(row.key);
                  changeCidrs(key, (current) => [...current, row]);
                }}
                onRemoveButtonClick={({ detail }) => {
                  const removed = cidrs[detail.itemIndex]?.key;
                  changeCidrs(key, (current) => current.filter((row) => row.key !== removed));
                }}
                definition={[
                  {
                    label: `CIDR blocks of ${name}`,
                    errorText: (row) => errors[cidrField(row.key)],
                    control: (row, position) => (
                      <Input
                        key={row.key}
                        ariaLabel={`CIDR block ${String(position + 1)} of ${name}`}
                        value={row.value}
                        disabled={disabled}
                        invalid={errors[cidrField(row.key)] !== undefined}
                        autoFocus={row.key === added}
                        onChange={({ detail }) =>
                          changeCidrs(key, (current) =>
                            current.map((each) => (each.key === row.key ? { ...each, value: detail.value } : each)),
                          )
                        }
                      />
                    ),
                  },
                ]}
              />
              <Button
                formAction="none"
                disabled={disabled}
                ariaLabel={`Remove ${name}`}
                onClick={() => {
                  onChange((current) => current.filter((network) => network.key !== key));
                  addNetwork.current?.focus();
                }}
              >
                Remove network
              </Button>
            </SpaceBetween>
          </div>
        );
      })}
      <Button
        ref={addNetwork}
        formAction="none"
        iconName="add-plus"
        disabled={disabled}
        onClick={() => {
          const network = newNetwork();
          setAdded(network.cidrs[0]?.key);
          onChange((current) => [...current, network]);
        }}
      >
        Add {kind} network
      </Button>
    </SpaceBetween>
  );
}
