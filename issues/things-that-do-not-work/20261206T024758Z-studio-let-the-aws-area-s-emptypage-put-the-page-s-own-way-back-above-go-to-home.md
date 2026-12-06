Issue-Id: 794
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws-area.empty-page|home-above-the-page-s-own-exit
Issue-Check-Ids:
Issue-Commit: f2288768e598af2d4405898b586c4a9dea288368

# Let the AWS area's EmptyPage put the page's own way back above Go to Home

> Identified against commit `f2288768e598af2d4405898b586c4a9dea288368`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The AWS area's shared `EmptyPage` (`studio/src/providers/aws/area/components/empty-page.tsx:17-36`) always ends with a
"Go to Home" `Button`, and a page's own way back (its children) is shown above it as a plain `Link`. On a page whose
resource is missing, the useful exit is the page's own ("Go to Repositories" for a missing ECR repository on the image
page), yet the button to Home is the more prominent of the two.

`EmptyPage` is used by the area's not-found page and by ECR's repository and image pages, so the fix is the area's
component, not one screen's. Issue 758's critique found it on ECR's image page and left it as a P3 because the file is
no unit's of 758.

## Evidence
- `.pm/archive/758.md` names the critique's final round 3 (`review-final.md`, P3 2) on `feat/758` at 6e948119:
  `image-page.tsx:60`, "A missing repository leaves 'Go to Home' more prominent than 'Go to Repositories' in the shared
  empty page."
- `empty-page.tsx` lines 28-30 on this commit: `<Button href="/" ...>Go to Home</Button>` after the children;
  `ecr/pages/image-page.tsx` lines 57-71 pass the page's exit as a `Link`.

## Steps to Reproduce
1. Open `/aws/ecr/repositories/image?name=<a repository that does not exist>&digest=sha256:<64 hex>`.
2. The page shows "Repository not found" with a "Go to Repositories" link above a "Go to Home" button.

## Expected
- A page that names its own way back through `EmptyPage` shows that way as the most prominent action, and "Go to Home"
  as the lesser one or not at all.
- The area's not-found page, which has no exit of its own, keeps "Go to Home" as its action.
- Unit cases of `empty-page` (or of the pages that use it) hold both cases.

## Out of scope
The words of the not-found pages. The ECR edit page's not-found state (issue 764).
