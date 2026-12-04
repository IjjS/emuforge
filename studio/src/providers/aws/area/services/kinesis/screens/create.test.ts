import { expect, it } from 'vitest';

import { CreateStreamPage } from '../pages/create-stream-page';
import { CREATE_SCREENS } from './create';

it('registers Create stream with a link back to Streams in the crumbs', () => {
  expect(CREATE_SCREENS).toHaveLength(1);
  expect(CREATE_SCREENS[0]).toMatchObject({
    paths: ['/aws/kinesis/streams/create'],
    title: 'Create stream',
    Page: CreateStreamPage,
  });
  expect(CREATE_SCREENS[0]?.crumbs).toEqual([
    { text: 'Streams', href: '/aws/kinesis/streams' },
    { text: 'Create stream' },
  ]);
});
