Issue-Id: 888
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|apigateway.paged-choice|load-more-focus
Issue-Check-Ids:
Issue-Commit: 0f36c7a320d626d8fa8965f62b11bbdc2d181309

# Keep keyboard focus inside API Gateway choices when loading more

> Identified against commit `0f36c7a320d626d8fa8965f62b11bbdc2d181309`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

API Gateway's paged selector removes the focused Load more button during a read without
returning keyboard focus to the list. The AWS area's standard ChoiceSelect keeps focus
inside the open list so Tab can reach Retry if the read fails.

## Evidence

Source inspection, independent browser reproduction pending. Run from the repository root:

```
git grep -nE 'fieldRef|ref=\{select\}|handleLoadMore' -- studio/src/providers/aws/area/{components/choice-select,services/apigateway/components/paged-choice}.tsx
```

At the identified commit the API Gateway file yields only the local select ref at line 80.
The shared handler at choice-select.tsx:193–201 looks for a focus target through fieldRef,
which PagedChoice does not attach. The existing paged-choice.test.tsx:139–164 clicks
the button and checks the second page without checking keyboard focus.

## Steps to Reproduce

1. In Studio against the local emulator, open API Gateway's Create route form for an HTTP API.
2. Supply two pages of integration choices using the local response fixture from paged-choice.test.tsx.
3. Open the integration list, Tab to Load more and press Enter. Check focus during the read
   and after it completes. Repeat with a failed second page and press Tab.

## Expected

Focus stays inside the open list as the page loads and after success.
A failed page leaves Retry reachable with forward Tab.

## Out of scope

Changes to API Gateway requests, token handling or other services.
