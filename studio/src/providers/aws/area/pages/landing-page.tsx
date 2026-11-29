import '../styles/landing-page.css';

import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import TextFilter, { type TextFilterProps } from '@cloudscape-design/components/text-filter';
import {
  borderRadiusControlDefaultFocusRing,
  borderRadiusItem,
  colorBackgroundDropdownItemHover,
  colorBorderDividerDefault,
  colorBorderItemFocused,
  colorTextBodySecondary,
  colorTextLinkDefault,
  colorTextLinkHover,
  fontFamilyBase,
  fontSizeBodyM,
  fontSizeBodyS,
  fontWeightBold,
  fontWeightNormal,
  lineHeightBodyM,
  lineHeightBodyS,
  spaceScaledL,
  spaceScaledM,
  spaceScaledS,
  spaceScaledXs,
  spaceScaledXxs,
  spaceScaledXxxs,
  spaceStaticXxxs,
} from '@cloudscape-design/design-tokens';
import { useId, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { useNavigate } from 'react-router';

import type { LandingAreaPage } from '../area-page';
import { NoScreenMark, NO_SCREEN_WORDS } from '../components/no-screen-mark';
import { entryLinks } from '../entry-navigation';
import { SCREENS } from '../screens';

/** The heading of a service's parts (issue 699, R2.10). */
export const RESOURCE_KINDS = 'Resource kinds';

/** From this many parts on, the page offers a filter of them (R2.9, R2.10); fewer are read at a glance. */
export const FILTER_FROM = 12;

/** The page's own custom properties, from Cloudscape's tokens (R8.2); `landing-page.css` reads only these. */
const LANDING_STYLE = {
  '--aws-area-landing-gap': spaceScaledXs,
  '--aws-area-landing-group-gap': spaceScaledL,
  '--aws-area-landing-part-padding-block': spaceScaledXs,
  '--aws-area-landing-part-padding-inline': spaceScaledS,
  '--aws-area-landing-part-mark-gap': spaceScaledXxs,
  '--aws-area-landing-part-radius': borderRadiusItem,
  '--aws-area-landing-part-border-colour': colorBorderDividerDefault,
  '--aws-area-landing-part-hover-background': colorBackgroundDropdownItemHover,
  '--aws-area-landing-link-colour': colorTextLinkDefault,
  '--aws-area-landing-link-hover-colour': colorTextLinkHover,
  '--aws-area-landing-unbuilt-colour': colorTextBodySecondary,
  '--aws-area-landing-unbuilt-gap-block': spaceScaledXxs,
  '--aws-area-landing-unbuilt-gap-inline': spaceScaledM,
  '--aws-area-landing-unbuilt-padding-block': spaceScaledXxxs,
  '--aws-area-landing-unbuilt-padding-inline': spaceScaledXxs,
  '--aws-area-landing-unbuilt-font-size': fontSizeBodyS,
  '--aws-area-landing-unbuilt-line-height': lineHeightBodyS,
  '--aws-area-landing-font-family': fontFamilyBase,
  '--aws-area-landing-font-size': fontSizeBodyM,
  '--aws-area-landing-line-height': lineHeightBodyM,
  '--aws-area-landing-built-weight': fontWeightBold,
  '--aws-area-landing-unbuilt-weight': fontWeightNormal,
  '--aws-area-landing-focus-colour': colorBorderItemFocused,
  '--aws-area-landing-focus-radius': borderRadiusControlDefaultFocusRing,
  '--aws-area-landing-focus-offset': spaceStaticXxxs,
} as CSSProperties;

interface Part {
  label: string;
  path: string;
  hasScreen: boolean;
  /** A sub-service's own entry, which a count of resource kinds leaves out (R2.10). */
  subService: boolean;
}

interface PartGroup {
  name: string | undefined;
  parts: Part[];
}

/**
 * The service's parts by group, in the side navigation's order (R2.6): a sub-service's own entry with its group's
 * kinds, the parts with a screen first as written, then the others by label (`entryLinks`).
 */
function partGroups(page: LandingAreaPage): PartGroup[] {
  return page.groups.map(({ name, subService, entries }) => {
    const groupEntries =
      subService === undefined ? entries : [{ label: subService.name, path: subService.path }, ...entries];
    const parts = entryLinks(groupEntries, SCREENS, page.service.route).map((link) => ({
      label: link.text,
      path: link.href,
      hasScreen: link.info === undefined,
      subService: link.href === subService?.path,
    }));
    return { name: page.groups.length > 1 ? name : undefined, parts };
  });
}

/** The count of resource kinds that have a screen (R2.10); a sub-service's own entry is not one. */
function screensCount(groups: readonly PartGroup[]): string {
  const kinds = groups.flatMap(({ parts }) => parts.filter((part) => !part.subService));
  const built = kinds.filter((part) => part.hasScreen).length;
  if (built === kinds.length) return 'Every resource kind has a screen.';
  const verb = built === 1 ? 'has' : 'have';
  return `${String(built)} of ${String(kinds.length)} resource kinds ${verb} a screen.`;
}

function matchesText(text: string): string {
  return text === '1' ? '1 match' : `${text} matches`;
}

/**
 * A part as a link: a route change when followed (R2.7). One without a screen carries the quiet mark before its label
 * and is described by the page's key, "No screen yet" (R2.10). Nothing is shown on hover or focus, so no part moves
 * and none is covered.
 */
function PartLink({ part, keyId }: { part: Part; keyId: string }) {
  const navigate = useNavigate();
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // A click with a modifier key or another button opens the link as the browser does.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void navigate(part.path);
  };
  return (
    <li className="aws-area-landing-part">
      <a
        className={`aws-area-landing-part-link aws-area-landing-part-link--${part.hasScreen ? 'built' : 'unbuilt'}`}
        href={part.path}
        onClick={handleClick}
        aria-describedby={part.hasScreen ? undefined : keyId}
      >
        {!part.hasScreen && (
          <span className="aws-area-landing-part-mark">
            <NoScreenMark quiet />
          </span>
        )}
        <span className="aws-area-landing-part-label">{part.label}</span>
      </a>
    </li>
  );
}

/**
 * A group's parts in the order shown (R2.6, R2.8): those with a screen as a grid of cards, the ones a developer can
 * use; then those without, as small links in aligned columns read top to bottom.
 */
function PartList({ parts, keyId }: { parts: readonly Part[]; keyId: string }) {
  const built = parts.filter((part) => part.hasScreen);
  const unbuilt = parts.filter((part) => !part.hasScreen);
  return (
    <div className="aws-area-landing-group-parts">
      {built.length > 0 && (
        <ul className="aws-area-landing-parts aws-area-landing-parts--built">
          {built.map((part) => (
            <PartLink key={part.path} part={part} keyId={keyId} />
          ))}
        </ul>
      )}
      {unbuilt.length > 0 && (
        <ul className="aws-area-landing-parts aws-area-landing-parts--unbuilt">
          {unbuilt.map((part) => (
            <PartLink key={part.path} part={part} keyId={keyId} />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A service's landing page (issue 699, R2): the service's label, its introduction, then every part of it as a link,
 * by group, each told apart by whether it has a screen. Calls nothing (R2.2). Its own layout and CSS, every value from
 * Cloudscape's tokens (R8); the components around it are Cloudscape's as published.
 */
export function LandingPage({ page }: { page: LandingAreaPage }) {
  const [filter, setFilter] = useState('');
  const keyId = useId();
  const filterRef = useRef<TextFilterProps.Ref>(null);
  // The empty state's action unmounts with the empty state: focus goes on to the filter it cleared.
  const handleClear = () => {
    setFilter('');
    filterRef.current?.focus();
  };
  const groups = partGroups(page);
  const total = groups.reduce((sum, { parts }) => sum + parts.length, 0);
  const text = filter.trim().toLowerCase();
  const shown =
    text === ''
      ? groups
      : groups
          .map((group) => ({ ...group, parts: group.parts.filter((part) => part.label.toLowerCase().includes(text)) }))
          .filter((group) => group.parts.length > 0);
  const unbuilt = groups.some(({ parts }) => parts.some((part) => !part.hasScreen));
  const matches = shown.reduce((sum, { parts }) => sum + parts.length, 0);

  return (
    <ContentLayout header={<Header variant="h1">{page.service.label}</Header>}>
      <div className="aws-area-landing" style={LANDING_STYLE}>
        <SpaceBetween size="l">
          <Box variant="p" fontSize="heading-s" color="text-body-secondary">
            {page.introduction}
          </Box>
          <Container
            header={
              <Header
                variant="h2"
                description={
                  <span className="aws-area-landing-count-line">
                    <span>{screensCount(groups)}</span>
                    {unbuilt && (
                      // The key of the mark, once (R2.10): every part without a screen is described by it.
                      <span className="aws-area-landing-key">
                        <NoScreenMark quiet />
                        <span id={keyId}>{NO_SCREEN_WORDS}</span>
                      </span>
                    )}
                  </span>
                }
              >
                {RESOURCE_KINDS}
              </Header>
            }
          >
            <SpaceBetween size="l">
              {total >= FILTER_FROM && (
                <TextFilter
                  ref={filterRef}
                  filteringText={filter}
                  filteringAriaLabel="Find a resource kind"
                  filteringPlaceholder="Find a resource kind"
                  filteringClearAriaLabel="Clear filter"
                  countText={matchesText(String(matches))}
                  onChange={({ detail }) => setFilter(detail.filteringText)}
                />
              )}
              {shown.length === 0 ? (
                <Box textAlign="center" color="inherit">
                  <SpaceBetween size="xs">
                    <Box variant="p">{`No resource kind matches "${filter}".`}</Box>
                    <Button onClick={handleClear}>Clear filter</Button>
                  </SpaceBetween>
                </Box>
              ) : (
                <div className="aws-area-landing-groups">
                  {shown.map((group, index) =>
                    group.name === undefined ? (
                      <PartList key={index} parts={group.parts} keyId={keyId} />
                    ) : (
                      <section key={group.name} className="aws-area-landing-group" aria-label={group.name}>
                        <Header variant="h3">{group.name}</Header>
                        <PartList parts={group.parts} keyId={keyId} />
                      </section>
                    ),
                  )}
                </div>
              )}
            </SpaceBetween>
          </Container>
        </SpaceBetween>
      </div>
    </ContentLayout>
  );
}
