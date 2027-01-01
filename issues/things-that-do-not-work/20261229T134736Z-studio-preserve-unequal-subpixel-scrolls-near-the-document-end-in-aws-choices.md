Issue-Id: 907
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws.choice-select|unequal-subpixel-clamp
Issue-Check-Ids:
Issue-Commit: 0ef00273ace7385a844dceefbcb9cc40c176fad6

# Preserve unequal subpixel scrolls near the document end in AWS choices

> Identified against commit `0ef00273ace7385a844dceefbcb9cc40c176fad6`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The shared AWS choice field can mistake a deliberate upward scroll for the browser
bringing the page to a shorter document end. Issue 891's placement rule treats
unequal near-end displacements as deliberate. When the movements differ by
0.0078125 px, the field can still scroll the page back to its focused control.

## Evidence

At the identified commit the command below prints `true`. The reported end moves
1 px while the page moves 1.0078125 px. This is a numerical reproduction of
issue 891 implementation review r6, finding 1. The built-app probe observed
whole-pixel positions only. No browser occurrence was established.

## Steps to Reproduce

1. From the checkout with Studio dependencies installed, run `cd studio`.
2. Run this isolated geometry probe. It requires no emulator requests.

```sh
bun -e 'import {broughtUpByEnd} from "./src/providers/aws/area/components/choice-placement.ts"; globalThis.window={scrollY:1399.2421875}; globalThis.document={documentElement:{scrollHeight:2200,clientHeight:800}}; console.log(broughtUpByEnd({at:1400.25,end:1401}))'
```

## Expected

- The probe prints `false`. With the filter or list focused during a pending
  page, neither success nor failure undoes this movement.
- Matching fractional displacements still count as a browser clamp, including
  a reported end of 1400 to 1399 with position 1399.6 to 1398.6.

## Out of scope

Choice contents, emulator requests, selection semantics and service-specific forms.
