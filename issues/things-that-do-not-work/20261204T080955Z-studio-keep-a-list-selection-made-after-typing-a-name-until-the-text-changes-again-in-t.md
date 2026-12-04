Issue-Id: 756
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws.list-pages|selection-dropped-on-delayed-name
Issue-Check-Ids:
Issue-Commit: f7ef921cbc69231c34df21831d46b028cd45f88e

# Keep a list selection made after typing a name until the text changes again, in the list pages that drop it when the delayed name is sent

> Identified against commit `f7ef921cbc69231c34df21831d46b028cd45f88e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Nine list places in the AWS area clear the list's selection when Cloudscape's `onDelayedChange` of the find field
sends the typed name, about 200 ms after the last keystroke, instead of when the field's text changes. A developer
who types a name and selects a row within that delay loses the selection without having done anything to it: the
row shows unselected and the actions answer as if nothing were selected. Issue 755 found this on the EC2 security
group list (S4) and fixes it there only; its requirement (`.pm/issue-755/requirement.md`, section 6) names the rest.

Reference: the page's own stated behavior. A selection is dropped by a change of the find text, a change of page,
"Clear filter" or a finished delete; nothing the developer did after typing should drop it.

## Evidence

Search of `studio/src/providers/aws/area/services/` for `onDelayedChange` at commit `f7ef921c`; each of these
clears the selection inside that handler (directly, or through the function it calls):

1. `ec2/pages/instance-list-page.tsx:266-270` (`changeFilters`)
2. `vpc/pages/vpc-list-page.tsx:245-249` (`changeName`)
3. `vpc/pages/subnet-list-page.tsx:265-269` (`changeName`)
4. `vpc/pages/route-table-list-page.tsx:259-263` (`changeName`)
5. `vpc/pages/gateway-list-page.tsx:330-334` (`changeName`)
6. `logs/pages/log-group-list-page.tsx:190-192` (`handleFilter`)
7. `logs/components/stream-section.tsx:153-158` (`selection?.onChange(undefined)`)
8. `cloudwatch/pages/alarm-list-page.tsx:230-235` (`setSelectedName(undefined)`)
9. `events/pages/event-bus-list-page.tsx:166-171` (`setSelectedName(undefined)`)

The two other hits, `ecs/pages/definition-list-page.tsx` and `events/components/rules-table.tsx`, clear no selection
there. The same order on the EC2 security group list failed the check
`studio.ec2-security-groups-made-elsewhere-and-in-use` once (`.pm/run/main-check-20261204-1046-ec2/`, issue 755).

## Steps to Reproduce

1. Start an emulator and Studio connected to it; make two resources of the place's kind whose names share a
   prefix (for example two VPCs `demo-a`, `demo-b`).
2. Open the list page and let its first list show.
3. Type `demo` into the find field and, within 200 ms, select the row `demo-a` from the list still shown.
4. Wait for the list for `demo` to show.

The row `demo-a` is shown unselected and the selection-dependent actions answer as if no row were selected. A
unit test with fake timers makes the gap at will, as issue 755's does for the security group list.

## Expected

- In each of the nine places, a row selected after the last change of the find field's text stays selected once
  the list for that text is shown and holds the row.
- When the list for that text does not hold the row, no row is selected.
- A change of the find field's text still drops a selection made before it.
- A change of page, "Clear filter" and a finished delete drop the selection as today; "Refresh" keeps it as today.

## Out of scope

- The EC2 security group list (issue 755).
- Cloudscape's delay itself, and sending the name on every keystroke.
- The integration checks of these pages: they wait for the exact rows of the name before selecting.
