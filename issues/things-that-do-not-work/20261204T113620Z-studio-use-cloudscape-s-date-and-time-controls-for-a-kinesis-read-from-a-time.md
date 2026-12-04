Issue-Id: 773
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|kinesis.records|date-time-controls
Issue-Check-Ids:
Issue-Commit: 4af58c43b7ac249b11925a5e5cbf66424c4e869e

# Use Cloudscape's date and time controls for a Kinesis read "From a time"

> Identified against commit `4af58c43b7ac249b11925a5e5cbf66424c4e869e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
On a Kinesis stream's page (issue 76) the Records part's start "From a time" asks a date and a time as two free text inputs with a format as their constraint. Cloudscape publishes `DatePicker` and `TimeInput` for these, and the area's rule is to use Cloudscape's own component where one exists (`studio/references/aws-area.md`, "Inside the area: Cloudscape"). The implementation review of issue 76 raised it (r1, P3 6); it was left, because the confirmed unit lines of the unit enter a date and a time as text and the critique passed the part as it is, so the change of the two controls is a change of those lines and of the screen.

## Evidence
- `.pm/issue-76/review-impl-r1.md`, P3: "[components/records-section.tsx:262-290] \"From a time\" asks a date and a time as two free text inputs with a format as their constraint; Cloudscape publishes `DatePicker` and `TimeInput` for these".
- `studio/src/providers/aws/area/services/kinesis/components/records-section.tsx` at this commit: the two inputs of "From a time".
- `.pm/issue-76/decisions.md`, Review decisions, "r1 P3 6": left and filed at the close.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a Kinesis stream.
2. Open the stream's page and, in Records, choose the start "From a time".
3. The date and the time are two plain text inputs.

## Expected
- "From a time" takes its date and its time through Cloudscape's date and time controls, usable by keyboard and at 390 wide.
- The time is still read as local time and sent as `AT_TIMESTAMP`; a date or time that is not one is shown at its own field.
- The unit tests of the part enter the date and the time through the new controls.

## Out of scope
The other starts of a read. A date range or a time zone choice.
