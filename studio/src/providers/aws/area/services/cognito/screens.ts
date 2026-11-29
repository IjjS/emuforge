import type { ServiceScreen, ScreensFile } from '../../screens';

// Cognito's screens, one file of `screens/` per unit that adds screens (issue 134, design section 4).

export const SCREENS: readonly ServiceScreen[] = Object.values(
  import.meta.glob<ScreensFile>(['./screens/*.ts', '!./screens/*.test.ts'], { eager: true }),
).flatMap(({ SCREENS: screens }) => screens);
