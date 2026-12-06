import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

import { entryFaults } from '../../entries';
import AwsArea from '../../index';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

it('lists the streams and their consumers in one unnamed group', () => {
  expect(ENTRIES).toEqual([
    {
      entries: [
        { label: 'Streams', path: '/aws/kinesis/streams', listedBy: 'ListStreams' },
        {
          label: 'Stream consumers',
          path: '/aws/kinesis/stream-consumers',
          listedBy: 'ListStreamConsumers',
          listedInside: '/aws/kinesis/streams',
          shownIn: { entry: '/aws/kinesis/streams', place: "a stream's Consumers section" },
        },
      ],
    },
  ]);
});

it('introduces the service on its landing page', () => {
  expect(INTRODUCTION).toBe('Streams of records that producers put and consumers read in order.');
});

it('passes the area entry rules', () => {
  const screens = collectScreens([{ folder: 'kinesis', screens: SCREENS }]);
  expect(entryFaults([{ folder: 'kinesis', groups: ENTRIES }], screens)).toEqual([]);
});

it('directs the Stream consumers entry to a stream’s Consumers section', () => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  try {
    render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/aws/kinesis/stream-consumers'] },
        createElement(AwsArea, {
          headerSelector: '#top-bar',
          onPageTitle: () => undefined,
          onContentTarget: () => undefined,
          routeChanges: 0,
          connection: { result: undefined, engineOrigin: undefined },
        }),
      ),
    );

    expect(screen.getByText('Studio has no screen that lists these across Kinesis yet.')).toBeVisible();
    expect(screen.getByText("It shows them in a stream's Consumers section.")).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to Streams' })).toHaveAttribute('href', '/aws/kinesis/streams');
  } finally {
    vi.unstubAllGlobals();
  }
});
