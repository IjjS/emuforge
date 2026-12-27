Issue-Id: 892
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: worker
Issue-Key: studio|frame.bar|tabs-cut-between-481-and-640
Issue-Check-Ids:
Issue-Commit: 08e9ccac0a45a7e2d5df17708a0fc57acdd57bcc

# Show every tab of Studio's bar whole between 481 and 640 pixels

> Identified against commit `08e9ccac0a45a7e2d5df17708a0fc57acdd57bcc`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Just above the compact bar's 480px breakpoint Studio's bar returns to 14px tabs, 24px gaps and the language button with
its name, which together are wider than the viewport in ten of the twelve languages. The tab list shrinks, scrolls
within itself with no visible sign, and cuts "AWS", its last tab. In English "AWS" is out of view entirely at 481.
The reference is Studio's own guide: `studio/DESIGN.md`, Layout, Breakpoints, 640px, says that at 481 to 640 wide the
wordmark, every tab and the control fit in every language.

## Evidence
Built Studio in headless Chromium at 481x844 on `/does-not-exist`, fonts loaded, found while building issue 884:

| Language | tab list's width | its content's width | bar fits from (sum of its parts) |
|---|---|---|---|
| English | 181px | 232px | 532px |
| German | 173.8px | 268px | 575px |
| Russian | 173.5px | 263px | 571px |
| Polish | 190.6px | 274px | 564px |

In English the label "AWS" ends at x = 366.7 while the list ends at x = 327.5. Spanish, French, Italian, Portuguese,
Vietnamese and Thai are cut too; Korean and Japanese fit. At 480 every tab is whole in every language.

## Steps to Reproduce
1. Build and serve Studio and open `/` in English in a viewport 481 CSS pixels wide.
2. Look at the end of the navigation "Studio" beside the language button.
3. Narrow the viewport to 480: "AWS" is whole.

## Expected
- At every width from 481 to 640, in every language, "Home", "Connections" and "AWS" are whole without scrolling the
  list, beside the wordmark and the language control.
- The bar at 480 and below and above 640 stays as it is.

## Out of scope
- The fade and the fallback above 640px (issue 38).
- The bar below 390px (issue 884).
