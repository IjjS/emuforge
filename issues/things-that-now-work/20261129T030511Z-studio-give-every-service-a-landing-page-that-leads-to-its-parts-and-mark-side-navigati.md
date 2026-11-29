Issue-Id: 699
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|aws-area.service-frame|landing-and-navigation
Issue-Check-Ids: studio.aws-landing-leads-to-the-parts-of-a-service studio.aws-landing-every-declared-service-has-its-parts studio.aws-landing-calls-nothing studio.aws-navigation-marks-entries-without-a-screen
Issue-Commit: 9dafb7f9a142288a761bd730aca8a7f59143ccba

# Give every service a landing page that leads to its parts, and mark side navigation entries without a screen by an icon

> Identified against commit `9dafb7f9a142288a761bd730aca8a7f59143ccba`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The owner's words (chat, 2026-11-29), restated: every service needs a landing page. It introduces the service in
a few words, but its purpose is navigation: it is the hub from which a developer reaches the parts of the service
(its resource groups and their screens). A landing page need not be bound tightly to Cloudscape: it may carry
EmuForge's own, well made UI and UX. The side navigation's listing of a service's parts is good and stays, but
the text "No screen yet" beside an entry goes: an entry without a screen is marked by a fitting icon at the far
left of the entry, in a pale red, and the words "No screen yet" appear on hover (and to keyboard and assistive
technology), or by a design that serves the same end and looks as good.

This issue is the frame that holds these together, for every service at once: the shared landing page (what it
shows, where it lies in a service's paths, how a service declares its parts and its few words of introduction),
the side navigation's mark for an entry without a screen, and the landing pages of the services built on `main`
made from that frame. A service built later gets its landing page from the same frame in its own issue.

The UI and UX are the worker's to shape and are judged by the impeccable critique alone
(`studio/references/critique.md`).

## Evidence

At `9dafb7f9`:

- `studio/src/providers/aws/area/entry-navigation.ts:7`: `NO_SCREEN_ENTRY_STATUS = 'No screen yet'`, drawn as text
  in the side navigation's info slot beside every entry that has no screen.
- A service's first path opens one of its lists (for example S3's bucket list,
  `studio/src/providers/aws/area/services/s3/pages/bucket-list-page.tsx`); no service has a page that introduces
  it and leads to its parts.
- `studio/DESIGN.md` (The two layers) gives everything at `/aws` and below to Cloudscape; a landing page with
  EmuForge's own look inside the area is not described there yet.

## Steps to Reproduce

1. Start a fresh emulator and open Studio on it.
2. Open a service with several parts (EC2, API Gateway, CloudWatch Logs): its first page is one list, and the
   other parts are found only in the side navigation.
3. Read the side navigation of a service some of whose parts have no screen: each such entry carries the words
   "No screen yet" beside its name.

## Expected

- Every service built on `main` has a landing page: a few words on what the service is for locally, and its
  parts as the way into them, the parts with a screen told apart from those without.
- The landing page is one shared frame; a service gives it its words and its parts and writes no page of its own.
- Where the landing page lies in a service's paths, what the service's entry in the area opens, and what becomes
  of the paths that open a list today are decided in the requirement, and existing links keep working.
- In the side navigation an entry without a screen shows no "No screen yet" text: it carries an icon at its far
  left in a pale red, and "No screen yet" is given on hover, on keyboard focus and to assistive technology; the
  mark never rests on colour alone.
- `studio/DESIGN.md` and `studio/references/aws-area.md` say how far a landing page may leave Cloudscape and what
  of EmuForge's own layer it may use, so the two layers stay told apart everywhere else.
- Both colour schemes, every width the critique reads and every language of `studio/references/languages.md` hold.

## Out of scope

- Building screens for the parts that have none.
- The pages of a service other than its landing page, and Studio's own pages outside `/aws`.
- The landing page of a service not built on `main` when this issue starts.
- Matching the AWS console's service home pages.
