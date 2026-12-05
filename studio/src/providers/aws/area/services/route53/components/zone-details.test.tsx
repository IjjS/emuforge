import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { HostedZoneDetails } from '../zones-api';
import { ZoneDetails } from './zone-details';

const zone: HostedZoneDetails = {
  id: 'Z1',
  name: 'example.test.',
  private: false,
  recordCount: 2,
  comment: 'Public test zone',
  nameServers: ['ns-1.example.test.', 'ns-2.example.test.'],
  vpcs: [],
};

afterEach(() => vi.unstubAllGlobals());

function open(value: HostedZoneDetails) {
  const { container } = render(<ZoneDetails zone={value} />);
  const pairs = createWrapper(container).findKeyValuePairs();
  if (pairs === null) throw new Error('Expected Details to contain key-value pairs');
  return new Map(pairs.findItems().map((pair) => [pair.findLabel()?.getElement().textContent, pair.findValue()]));
}

it('shows the public zone and copies the ID and the complete list of name servers', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const values = open(zone);
  expect([...values.keys()]).toEqual(['Name', 'Hosted zone ID', 'Type', 'Records', 'Comment', 'Name servers']);
  for (const [label, text] of [
    ['Name', 'example.test.'],
    ['Hosted zone ID', 'Z1'],
    ['Type', 'Public'],
    ['Records', '2'],
    ['Comment', 'Public test zone'],
  ]) {
    expect(values.get(label)?.getElement()).toHaveTextContent(text ?? '');
  }

  const servers = values.get('Name servers')?.findCopyToClipboard()?.findDisplayedText().getElement();
  expect([...((servers?.children ?? []) as HTMLCollection)].map((element) => element.textContent)).toEqual([
    'ns-1.example.test.',
    '',
    'ns-2.example.test.',
  ]);
  expect(servers?.querySelectorAll('br')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Copy Hosted zone ID' }));
  fireEvent.click(screen.getByRole('button', { name: 'Copy Name servers' }));
  await waitFor(() => expect(writeText.mock.calls).toEqual([['Z1'], ['ns-1.example.test.\nns-2.example.test.']]));
});

it.each([undefined, ''])('shows a dash without a copy control for comment %s', (comment) => {
  const cell = open({ ...zone, comment }).get('Comment');
  expect(cell?.getElement()).toHaveTextContent('-');
  expect(cell?.findCopyToClipboard()).toBeNull();
});

it('shows a private zone with the IDs and Regions of its VPCs', () => {
  const values = open({
    ...zone,
    private: true,
    vpcs: [
      { id: 'vpc-one', region: 'us-east-1' },
      { id: 'vpc-two', region: 'us-west-2' },
    ],
  });
  expect(values.get('Type')?.getElement()).toHaveTextContent('Private');
  const vpcs = values.get('VPCs')?.getElement();
  expect(Array.from(vpcs?.children ?? [], (value) => value.textContent)).toEqual([
    'vpc-one us-east-1',
    'vpc-two us-west-2',
  ]);
});

it('shows a dash without a copy control when there is no name server', () => {
  const cell = open({ ...zone, nameServers: [] }).get('Name servers');
  expect(cell?.getElement()).toHaveTextContent('-');
  expect(cell?.findCopyToClipboard()).toBeNull();
});
