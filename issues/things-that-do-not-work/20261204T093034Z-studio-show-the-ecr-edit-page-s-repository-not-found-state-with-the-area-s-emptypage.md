Issue-Id: 764
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|ecr.edit-repository|not-found-by-hand
Issue-Check-Ids:
Issue-Commit: 76c0d6b1ac1d2c6fb755461d9564969f9899e9a0

# Show the ECR edit page's Repository not found state with the area's EmptyPage

> Identified against commit `76c0d6b1ac1d2c6fb755461d9564969f9899e9a0`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The ECR edit page writes its "Repository not found" state by hand, a heading in a container, where the repository's own page shows the same case with the area's `EmptyPage` and a line that says where to go. The two pages of one repository answer the same case differently, and the edit page's state offers no way on. Found by the implementation review of issue 74 (`review-impl-r1.md`, P3); not fixed there because it changes a screen's state after its critique passed.

## Evidence
At `76c0d6b1`, under `studio/src/providers/aws/area/services/ecr/pages/`:

- `edit-repository-page.tsx` 53 to 58: `<Container><Box variant="h2">Repository not found</Box></Container>`
- `repository-page.tsx` 39: `<EmptyPage title="Repository not found">Open a repository from Repositories.</EmptyPage>`

## Steps to Reproduce
1. Start EmuForge with a fresh emulator and open `/aws/ecr/repositories/edit?name=absent` (the edit page of a repository the emulator does not hold), then the repository's own page for the same name.
2. The edit page shows a bare heading; the repository's page shows the area's empty page with its line.

## Expected
- The edit page shows "Repository not found" with the area's `EmptyPage`, as the repository's page does, for a name the emulator does not hold, a name that is no repository name, and a not-found answer of the read after a failed save.
- The edit page's unit tests of that state pass, and the screen's critique score does not fall.

## Out of scope
The other states of the edit page. The repository's own page.
