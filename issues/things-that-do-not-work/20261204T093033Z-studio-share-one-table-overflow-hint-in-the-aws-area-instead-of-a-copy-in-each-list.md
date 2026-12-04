Issue-Id: 762
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws-area.table-overflow-hint|duplicated
Issue-Check-Ids:
Issue-Commit: 76c0d6b1ac1d2c6fb755461d9564969f9899e9a0

# Share one table overflow hint in the AWS area instead of a copy in each list

> Identified against commit `76c0d6b1ac1d2c6fb755461d9564969f9899e9a0`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Three lists of the AWS area each hold their own copy of the same piece: a measurement of whether the table's scroll pane overflows (a `ResizeObserver` on the table's parent, `scrollWidth > clientWidth`), a hint text shown as the header's description, and the hint appended to the table's label. The ECR lists added two copies after ECS's, on the critique's finding that a table cut off at 390 px needs a visible cue. The area has no shared part for it, so the next list copies it again and the three already differ in their text. It was not lifted in issue 74 because the shared part and the ECS list are outside that issue's units.

## Evidence
At `76c0d6b1`, under `studio/src/providers/aws/area/services/`:

- `ecs/components/services-table.tsx` 44 to 75, 156 to 169 (`OVERFLOW_HINT = 'Scroll sideways for task counts.'`)
- `ecr/pages/repositories-page.tsx` 26 to 65, 161 to 171 (`'Scroll sideways for more columns.'`)
- `ecr/components/images-table.tsx` 21 to 113, 156 to 165 (the same text)

`grep -rn OVERFLOW_HINT studio/src/providers/aws/area` lists the three.

## Steps to Reproduce
1. `grep -rn 'scrollPane.scrollWidth > scrollPane.clientWidth' studio/src/providers/aws/area`
2. Three files answer, each with its own effect and its own hint constant.

## Expected
- The overflow measurement and the hint live once in the area, and the three lists use it.
- Each list shows the hint only while its table overflows and has rows, in the header's description and the table's label, as today.
- The unit tests of the three lists that hold the hint still pass, and the screens' critique scores do not fall.

## Out of scope
Any change to what a list shows. A list that has no hint today.
