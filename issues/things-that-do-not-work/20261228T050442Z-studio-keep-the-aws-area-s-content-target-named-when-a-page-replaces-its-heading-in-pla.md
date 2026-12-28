Issue-Id: 904
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: worker
Issue-Key: studio|aws-area-content-target|unnamed-after-heading-change
Issue-Check-Ids:
Issue-Commit: 76571042b0be677340746eb203bc8b5884838f53

# Keep the AWS area's content target named when a page replaces its heading in place

> Identified against commit `76571042b0be677340746eb203bc8b5884838f53`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The AWS area's content target (`studio/src/providers/aws/area/components/content-target.tsx`) is a focusable region named
by the page's `h1`. It gives the heading an id and points `aria-labelledby` at it in a layout effect that runs only when
the component itself renders. When a page replaces its `h1` element in place, as a loading state giving way to the page
does, `aria-labelledby` still names the removed heading. The region has no accessible name until the area layout next
renders, which can be as late as the next connection check. Focus that lands on it in that time ("Skip to content") is
announced without the page's name. The component's own comment states the behavior it breaks: the region is named by its
`h1`.

## Evidence
Found in issue 903 on the edit form of a CloudFront distribution. A temporary log at the moment the target took focus after
a reload, in four unit cases, gave the target's `aria-labelledby`, the text of the element with that id, and the new
heading's id:

```
PROBE _r_15_ undefined
PROBE _r_o5_ undefined
PROBE _r_1f9_ undefined
PROBE _r_263_ undefined
```

No element had the id, and the new heading had none. Each case waited for the region named "Edit distribution" and took
5.2 to 5.3 seconds; with the heading given the id before focus they take 1.6 to 1.8 seconds. Issue 903 does that for this
one reload in `services/cloudfront/editor/distribution/pages.tsx`. Observed in unit tests, not in a browser.

## Steps to Reproduce
1. Create a CloudFront distribution in the emulator and open `/aws/cloudfront/distributions/{id}/edit` in Studio.
2. As soon as the form replaces "Loading distribution configuration…", read the accessible name of the region
   `.aws-area-content`, before the next connection check.

## Expected
- The content target's accessible name is the text of the `h1` shown, from the moment a page replaces its heading.
- `aria-labelledby` never names an element that is not in the document while the page has an `h1`.

## Out of scope
When focus moves to the content target, and the text of any heading.
