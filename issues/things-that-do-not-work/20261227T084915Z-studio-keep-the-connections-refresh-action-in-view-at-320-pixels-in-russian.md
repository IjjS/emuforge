Issue-Id: 893
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|connections.heading|horizontal-overflow-ru
Issue-Check-Ids:
Issue-Commit: 5405796ae67349b21f45f75f5f5987225025896a

# Keep the Connections refresh action in view at 320 pixels in Russian

> Identified against commit `5405796ae67349b21f45f75f5f5987225025896a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The Russian Connections page heading and refresh action extend past the viewport.
Reading and reaching the entire action requires horizontal scrolling at 320 CSS pixels,
contrary to WCAG 2.2 SC 1.4.10 Reflow.

## Evidence
Issue 881 final critique, first round, built Studio in Russian.
Capture: emuforge-881/output/captures/final-trials/ru-connections-320.png.
At 320 CSS pixels the page scroll width was 362 pixels and part of “Обновить” was off screen.
At 360 pixels the page still overflowed by 2 pixels.

## Steps to Reproduce
1. Open Studio with a fresh local emulator and select Russian in the language menu.
2. Open /connections at 320 CSS pixels wide without scrolling horizontally.
3. Inspect the refresh action and compare the document scroll width with the viewport.
4. Repeat at 360 CSS pixels.

## Expected
- At both widths the whole refresh action is visible and usable without horizontal scrolling.
- The heading remains readable and the document fits the viewport.

## Out of scope
The navigation bar and the behavior of the refresh request.
