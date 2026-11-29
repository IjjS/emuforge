import { DescribeImagesCommand } from '@aws-sdk/client-ec2';

import { sendEc2, text, withValues } from '../../lib/ec2-client';
import type { ChoiceSource } from '../../components/use-paged-choices';

// The images of the emulator as the value of a parameter of data type `aws:ec2:image` (issue 679, P1): the emulator
// keeps no parameter when that value is no image it holds. One `DescribeImages` of the `amazon` owner, which gives
// one answer, so the list has no further pages; a typed text narrows what was read. EC2's own image source filters by
// other fields for the launch form and stays in its service.

/** The operation of the choices, as a failure names it. */
export const DESCRIBE_IMAGES = 'DescribeImages';

/** An image as the field offers it: the id the parameter takes as its value, and what the list shows of it. */
export interface ImageChoice {
  id: string;
  name?: string;
  description?: string;
}

/** The emulator's images, read again on each opening. */
export function imageChoices(endpoint: string | undefined): ChoiceSource<ImageChoice> {
  return {
    key: ['aws', 'ssm', 'image-choices'],
    endpoint,
    operation: DESCRIBE_IMAGES,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _typed, _token, signal) => {
      const output = await sendEc2(
        at,
        DESCRIBE_IMAGES,
        (client, abortSignal) => client.send(new DescribeImagesCommand({ Owners: ['amazon'] }), { abortSignal }),
        signal,
      );
      const items = (output.Images ?? []).flatMap((image) => {
        const id = text(image.ImageId);
        return id === undefined
          ? []
          : [withValues<ImageChoice>({ id }, { name: text(image.Name), description: text(image.Description) })];
      });
      return { items };
    },
    optionOf: (image) => {
      const description = [image.name, image.description].filter(Boolean).join(' · ');
      return { value: image.id, label: image.id, ...(description === '' ? {} : { description }) };
    },
  };
}
