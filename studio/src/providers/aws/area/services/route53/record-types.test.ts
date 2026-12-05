import { RRType } from '@aws-sdk/client-route-53';
import { expect, it } from 'vitest';

import { recordTypeOptions } from './record-types';

it('offers every SDK record type exactly once, in design order with its description', () => {
  const expected = [
    ['A', 'An IPv4 address.'],
    ['AAAA', 'An IPv6 address.'],
    ['CAA', 'A flag, a tag and a quoted value naming a certificate authority allowed for this name.'],
    ['CNAME', 'Another domain name this name stands for.'],
    ['DS', "A key tag, an algorithm, a digest type and the digest of a child zone's key."],
    ['HTTPS', 'A priority, a target name and optional parameters for an HTTPS service.'],
    ['MX', 'A priority and the domain name of a mail server.'],
    ['NAPTR', 'An order, a preference, flags, a service, a regular expression and a replacement name.'],
    ['NS', 'The domain name of a name server.'],
    ['PTR', 'The domain name an address points back to.'],
    ['SOA', 'A primary name server, a contact mailbox, a serial number and four timers.'],
    ['SPF', 'Text in double quotes, in the form of a sender policy.'],
    ['SRV', 'A priority, a weight, a port and the domain name of a host.'],
    ['SSHFP', 'An algorithm, a fingerprint type and the fingerprint of an SSH host key.'],
    ['SVCB', 'A priority, a target name and optional parameters for a service.'],
    ['TLSA', 'A usage, a selector, a matching type and certificate data.'],
    ['TXT', 'Text in double quotes.'],
  ];
  expect(recordTypeOptions).toEqual(expected.map(([type, description]) => ({ value: type, label: type, description })));
  expect(recordTypeOptions.map(({ value }) => value).sort()).toEqual(Object.values(RRType).sort());
});
