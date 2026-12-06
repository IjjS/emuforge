import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { creationDateText } from '../../../components/format-date';
import { classifyImageStatus, type ImageRow } from '../image-api';
import { ImageDetails } from './image-details';

const digest = 'sha256:aabb';
const date = new Date('2026-12-01T10:00:00Z');
const untagged: ImageRow = { imageDigest: digest, imageTags: [], imageStatus: classifyImageStatus(undefined) };

afterEach(() => vi.unstubAllGlobals());

it('shows all details and keeps the tags as literal text', () => {
  const tag = '<b> two  é ';
  const { container } = render(
    <ImageDetails
      image={{
        ...untagged,
        imageTags: ['one', tag],
        imagePushedAt: date,
        imageSizeInBytes: 1234,
        imageManifestMediaType: 'application/manifest',
        artifactMediaType: 'application/artifact',
        imageStatus: classifyImageStatus('ARCHIVED'),
        lastArchivedAt: date,
        lastActivatedAt: date,
      }}
    />,
  );
  for (const label of [
    'Digest',
    'Tags',
    'Pushed',
    'Size',
    'Manifest media type',
    'Artifact media type',
    'Status',
    'Archived at',
    'Restored at',
  ]) {
    expect(screen.getByText(label, { exact: true })).toBeInTheDocument();
  }
  for (const value of [digest, 'one', '1.23 KB', 'application/manifest', 'application/artifact', 'Archived']) {
    expect(screen.getByText(value, { exact: true })).toBeInTheDocument();
  }
  expect(screen.getAllByText(creationDateText(date))).toHaveLength(3);
  expect(screen.getByText(tag, { normalizer: (text) => text }).textContent).toBe(tag);
  expect(container.querySelector('b')).toBeNull();
});

it('shows unavailable values and preserves an unknown status', () => {
  render(<ImageDetails image={{ ...untagged, imageStatus: classifyImageStatus('NEW_STATUS') }} />);
  expect(screen.getByText('Untagged')).toBeInTheDocument();
  expect(screen.getAllByText('-')).toHaveLength(4);
  expect(screen.getByText('NEW_STATUS')).toBeInTheDocument();
  expect(screen.queryByText('Archived at')).not.toBeInTheDocument();
  expect(screen.queryByText('Restored at')).not.toBeInTheDocument();
  expect(screen.queryByText(/pull/i)).not.toBeInTheDocument();
});

it.each([true, false])('reports the exact digest copy result (success=%s)', async (success) => {
  const writeText = vi.fn(async () => {
    if (!success) throw new Error('Clipboard denied');
  });
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  render(<ImageDetails image={untagged} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy digest' }));
  expect(writeText).toHaveBeenCalledWith(digest);
  expect(await screen.findByText(success ? 'Digest copied' : 'Digest could not be copied')).toBeInTheDocument();
});
