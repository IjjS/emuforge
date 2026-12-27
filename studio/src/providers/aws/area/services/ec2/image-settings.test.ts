import { describe, expect, it } from 'vitest';

import { deviceChanges, sourceDevices } from './image-settings';

const disks = [
  { device: '/dev/sdf', volumeId: 'vol-data' },
  { device: '/dev/xvda', volumeId: 'vol-root' },
];

describe('source devices', () => {
  it('finds the root by its path wherever it stands, and keeps it from being excluded', () => {
    const devices = sourceDevices({ id: 'i-1', rootDeviceName: '/dev/xvda', devices: disks });
    expect(devices.map(({ device, root, canExclude }) => [device, root, canExclude])).toEqual([
      ['/dev/sdf', false, true],
      ['/dev/xvda', true, false],
    ]);
    const edits = Object.fromEntries(devices.map(({ key }) => [key, { exclude: true, deletion: 'keep' as const }]));
    expect(deviceChanges(devices, edits)).toEqual([
      { device: '/dev/sdf', exclude: true },
      { device: '/dev/xvda', deleteOnTermination: false },
    ]);
  });

  it('excludes nothing when no root was named, and sends nothing for a disk without a path', () => {
    const devices = sourceDevices({ id: 'i-1', devices: [...disks, { volumeId: 'vol-unnamed' }] });
    expect(devices.map(({ canExclude }) => canExclude)).toEqual([false, false, false]);
    const edits = Object.fromEntries(devices.map(({ key }) => [key, { exclude: true, deletion: 'delete' as const }]));
    expect(deviceChanges(devices, edits)).toEqual([
      { device: '/dev/sdf', deleteOnTermination: true },
      { device: '/dev/xvda', deleteOnTermination: true },
    ]);
  });

  it('drops the edit of a path that now holds another volume', () => {
    const [before] = sourceDevices({ id: 'i-1', rootDeviceName: '/dev/xvda', devices: disks });
    const now = sourceDevices({
      id: 'i-1',
      rootDeviceName: '/dev/xvda',
      devices: [{ device: '/dev/sdf', volumeId: 'vol-swapped' }],
    });
    expect(deviceChanges(now, { [before?.key ?? '']: { exclude: true, deletion: '' } })).toEqual([]);
  });
});
