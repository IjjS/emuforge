import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import CollectionPreferences, {
  type CollectionPreferencesProps,
} from '@cloudscape-design/components/collection-preferences';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import Link, { type LinkProps } from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SegmentedControl from '@cloudscape-design/components/segmented-control';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import {
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react';

import { AreaRootContext, holdsModal } from '../../../area-root';
import { useAreaModalRoot } from '../../../components/area-modal';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure, useAnnouncer, type ReadFailureState } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import { keyOfItem, type Item, type Table as TableDescription } from '../api';
import { cellText } from '../format';
import { itemIdentity, itemKeyId } from '../item-identity';
import { compareCodePoints } from '../item-json';
import { DeleteItemsDialog } from './delete-items';
import { useItemEditor, type ItemEditor } from './item-editor';
import { ItemsFilter } from './items-filter';
import {
  ANY,
  conditionsFor,
  keyLabel,
  keysOf,
  PAGE_SIZES,
  type Applied,
  type ConditionChoice,
  type ItemsExplorer,
} from './items-explorer';

// S2's "Items" tab (issue 496, design.md task 2): one container, the request above and its result below. By default a
// scan of the table, first page, once the table is active; the developer chooses scan or query, the table or one of
// its indexes, and for a query the partition key's value and optionally one sort key condition and the order. "Run"
// starts a new exploration at page 1; the pages follow the emulator's own `LastEvaluatedKey`. Every value from the
// emulator is rendered as text.

/** At most 24 characters' worth of name, allowing full-width glyphs, the type tag and cell spacing. */
function keyColumnWidth(name: string, items: readonly Item[]): string {
  let length = [...name].length;
  for (const item of items) {
    const value = item[name];
    if (value !== undefined) length = Math.max(length, [...cellText(value).text].length);
    if (length >= 24) break;
  }
  return `max(28ch, ${String(Math.min(length, 24) + 4)}em)`;
}

/** Every other attribute's column keeps this floor, so the items scroll inside the table instead of narrowing. */
const VALUE_MIN_WIDTH = '16ch';

const CHANGED = 'Changed since the last run. Run to apply.';
const FILTER_GUIDANCE = 'Check the filter conditions and run again.';
const CONTINUATION = 'Another page can be requested.';

/** The table keys, present applied filter attributes, then the remaining names on this page by code point. */
function columnNames(table: TableDescription, items: readonly Item[], filter: Applied['filter']) {
  const keys = [table.partitionKey?.name, table.sortKey?.name].filter(
    (name): name is string => name !== undefined && name !== '',
  );
  const others = new Set<string>();
  for (const item of items) {
    for (const name of Object.keys(item)) {
      if (!keys.includes(name)) {
        others.add(name);
      }
    }
  }
  const filtered: string[] = [];
  for (const { name } of filter ?? []) {
    if (others.delete(name)) {
      filtered.push(name);
    }
  }
  return { keys, others: [...filtered, ...[...others].sort(compareCodePoints)] };
}

/** A cell: the attribute's type name, then its value as text; an attribute the item lacks is an empty cell. */
function Cell({ item, name, kind }: { item: Item; name: string; kind: 'name' | 'text' }) {
  const value = item[name];
  if (value === undefined) {
    return null;
  }
  const shown = cellText(value);
  return (
    <span>
      <Box variant="span" fontSize="body-s" color="text-body-secondary">
        {shown.type}
      </Box>{' '}
      {kind === 'name' ? <NameText name={shown.text} /> : <ValueText kind="text" value={shown.text} />}
    </span>
  );
}

function ItemOpener({
  item,
  name,
  identity,
  open,
}: {
  item: Item;
  name: string;
  identity: string;
  open: ItemEditor['open'];
}) {
  const opener = useRef<LinkProps.Ref>(null);
  return (
    <Link
      ref={opener}
      ariaLabel={`Edit item with ${identity}`}
      onFollow={(event) => {
        event.preventDefault();
        open(item, () => opener.current?.focus());
      }}
    >
      <Cell item={item} name={name} kind="name" />
    </Link>
  );
}

/** What the result's body shows, the rows aside. */
type BodyState =
  | { kind: 'rows' }
  | { kind: 'loading' }
  | { kind: 'failure'; failure: ReadFailureState }
  /** The emulator refused a filtered read: its action runs the request as the fields now hold it. */
  | { kind: 'refused'; failure: ReadFailureState; announcement: string }
  | { kind: 'none'; title: string; text?: ReactNode; nextPage?: true };

function bodyState(explorer: ItemsExplorer, target: string, connection: AreaConnection): BodyState {
  const { exploration, applied } = explorer;
  const requestFailure = exploration.failure;
  if (requestFailure !== undefined) {
    const failure = readFailureState(requestFailure, connection, 'items');
    if (
      requestFailure.kind === 'other' &&
      !requestFailure.sessionRefused &&
      !failure.recovery &&
      (applied.filter?.length ?? 0) > 0
    ) {
      const detail =
        requestFailure.message === undefined
          ? requestFailure.code
          : `${requestFailure.code}: ${requestFailure.message}`;
      return { kind: 'refused', failure, announcement: `${failure.firstText}. ${detail} ${FILTER_GUIDANCE}` };
    }
    return { kind: 'failure', failure };
  }
  if (exploration.items === undefined) {
    return { kind: 'loading' };
  }
  if (exploration.items.length > 0) {
    return { kind: 'rows' };
  }
  const name = <ValueText kind="name" value={target} />;
  if (applied.filter !== undefined && applied.filter.length > 0) {
    return filteredNone(exploration, applied.read.kind, name);
  }
  if (exploration.currentPage > 1) {
    return { kind: 'none', title: 'No more items' };
  }
  return applied.read.kind === 'scan'
    ? {
        kind: 'none',
        title: 'No items',
        text: <>{name} holds no items. Create one here, or with any tool pointed at the emulator.</>,
      }
    : { kind: 'none', title: 'No matching items', text: <>No item of {name} matches this query.</> };
}

/** "None of the {read} items this page read matches the filter." (and its singular). */
function noneOfRead(read: number): string {
  return read === 1
    ? 'The 1 item this page read does not match the filter.'
    : `None of the ${String(read)} items this page read matches the filter.`;
}

/** A filtered page that matched none, by its continuation, its position and the read's kind (design.md). */
function filteredNone(exploration: ItemsExplorer['exploration'], kind: 'scan' | 'query', name: ReactNode): BodyState {
  const read = exploration.read ?? 0;
  if (exploration.more) {
    return {
      kind: 'none',
      title: 'No matching items on this page',
      text: `${noneOfRead(read)} ${CONTINUATION}`,
      nextPage: true,
    };
  }
  if (exploration.currentPage === 1) {
    return {
      kind: 'none',
      title: 'No matching items',
      text:
        kind === 'scan' ? (
          <>No item of {name} matches the filter.</>
        ) : (
          <>No item of {name} matches this query and its filter.</>
        ),
    };
  }
  return read > 0
    ? { kind: 'none', title: 'No more matching items', text: noneOfRead(read) }
    : { kind: 'none', title: 'No more items' };
}

/** "{read} items read, {matched} match the filter." (and its singulars). */
function countLine(read: number, matched: number): string {
  const reads = read === 1 ? '1 item read' : `${String(read)} items read`;
  const matches = matched === 1 ? '1 matches' : `${String(matched)} match`;
  return `${reads}, ${matches} the filter.`;
}

function Body({
  state,
  onRetry,
  onRun,
  onNextPage,
}: {
  state: BodyState;
  onRetry: () => void;
  onRun: () => void;
  onNextPage: () => void;
}) {
  switch (state.kind) {
    case 'rows':
    case 'loading':
      return null;
    case 'failure':
      return <ReadFailure state={state.failure} onRetry={onRetry} />;
    case 'refused':
      return <ReadFailure state={state.failure} onRetry={onRun} actionLabel="Run" guidance={FILTER_GUIDANCE} />;
    case 'none':
      return (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xxs">
            <Box variant="strong" color="inherit">
              {state.title}
            </Box>
            {state.text !== undefined && (
              <Box variant="p" color="inherit">
                {state.text}
              </Box>
            )}
            {state.nextPage && <Button onClick={onNextPage}>Next page</Button>}
          </SpaceBetween>
        </Box>
      );
  }
}

/** The select's options: the table, then each index by kind. */
function targetOptions(table: TableDescription): SelectProps.Option[] {
  return [
    { value: '', label: `${table.name} (table)` },
    ...table.indexes.map((index) => ({
      value: index.name,
      label: `${index.name} (${index.kind === 'global' ? 'global' : 'local'} index)`,
    })),
  ];
}

interface RequestProps {
  table: TableDescription;
  explorer: ItemsExplorer;
  narrow: boolean;
  formRef: RefObject<HTMLFormElement | null>;
  onFocus: (event: FocusEvent<HTMLFormElement>) => void;
  onRun: () => void;
}

/** The request: scan or query, the table or an index, the query's key fields, and "Run". */
function Request({ table, explorer, narrow, formRef, onFocus, onRun }: RequestProps) {
  const { fields, errors, change } = explorer;
  // The segmented controls are named by their fields' labels, so a narrow screen's select names no label again.
  const readId = useId();
  const orderId = useId();
  const options = targetOptions(table);
  const keys = keysOf(table, fields.target);
  const sortKey = keys.sort;
  const conditions = sortKey === undefined ? [] : conditionsFor(sortKey);
  const condition = conditions.find((each) => each.value === fields.condition) ?? ANY;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onRun();
  };

  const handleTarget = ({ detail }: { detail: SelectProps.ChangeDetail }) => {
    const target = detail.selectedOption.value ?? '';
    const next = keysOf(table, target).sort;
    const keep = next !== undefined && conditionsFor(next).some((each) => each.value === fields.condition);
    change({ target, ...(keep ? {} : { condition: 'any' }) });
  };

  return (
    <form ref={formRef} onFocus={onFocus} onSubmit={handleSubmit} aria-label="Read items">
      <SpaceBetween size={narrow ? 'xxs' : 'm'}>
        <SpaceBetween direction="horizontal" size="xs" alignItems="end">
          <FormField label={<span id={readId}>Read</span>}>
            <SegmentedControl
              ariaLabelledby={readId}
              selectedId={fields.kind}
              options={[
                { id: 'scan', text: 'Scan' },
                { id: 'query', text: 'Query' },
              ]}
              onChange={({ detail }) => {
                change({ kind: detail.selectedId === 'query' ? 'query' : 'scan' });
              }}
            />
          </FormField>
          <FormField label="Table or index">
            <Select
              selectedOption={options.find((option) => option.value === fields.target) ?? options[0] ?? null}
              options={options}
              onChange={handleTarget}
            />
          </FormField>
        </SpaceBetween>
        {fields.kind === 'query' && (
          <SpaceBetween direction="horizontal" size="xs" alignItems="start">
            <FormField label={keyLabel(keys.partition)} errorText={errors.partition}>
              <Input
                value={fields.partition}
                onChange={({ detail }) => {
                  change({ partition: detail.value });
                }}
              />
            </FormField>
            {sortKey !== undefined && (
              <FormField label="Sort key condition">
                <Select
                  selectedOption={condition}
                  options={conditions}
                  onChange={({ detail }) => {
                    change({ condition: (detail.selectedOption.value ?? 'any') as ConditionChoice });
                  }}
                />
              </FormField>
            )}
            {sortKey !== undefined && condition.value !== 'any' && (
              <FormField label={keyLabel(sortKey)} errorText={errors.sort}>
                <Input
                  value={fields.sort[0]}
                  onChange={({ detail }) => {
                    change({ sort: [detail.value, fields.sort[1]] });
                  }}
                />
              </FormField>
            )}
            {sortKey !== undefined && condition.value === 'between' && (
              <FormField label={`${keyLabel(sortKey)}, upper bound`} errorText={errors.upper}>
                <Input
                  value={fields.sort[1]}
                  onChange={({ detail }) => {
                    change({ sort: [fields.sort[0], detail.value] });
                  }}
                />
              </FormField>
            )}
            <FormField label={<span id={orderId}>Order</span>}>
              <SegmentedControl
                ariaLabelledby={orderId}
                selectedId={fields.descending ? 'descending' : 'ascending'}
                options={[
                  { id: 'ascending', text: 'Ascending' },
                  { id: 'descending', text: 'Descending' },
                ]}
                onChange={({ detail }) => {
                  change({ descending: detail.selectedId === 'descending' });
                }}
              />
            </FormField>
          </SpaceBetween>
        )}
        <ItemsFilter
          conditions={fields.conditions}
          errors={errors.conditions}
          applied={(explorer.applied.filter?.length ?? 0) > 0}
          narrow={narrow}
          runAction={
            <Button formAction="submit" variant="primary">
              Run
            </Button>
          }
          status={explorer.changed ? <StatusIndicator type="info">{CHANGED}</StatusIndicator> : undefined}
          onAdd={explorer.addCondition}
          onChange={explorer.changeCondition}
          onRemove={explorer.removeCondition}
        />
      </SpaceBetween>
    </form>
  );
}

/** The request scrolls past the app chrome while the selection tools and columns stay in view. */
function useItemsStickyOffset(
  region: RefObject<HTMLDivElement | null>,
  header: RefObject<HTMLDivElement | null>,
  form: RefObject<HTMLFormElement | null>,
  summary: RefObject<HTMLDivElement | null>,
  pagination: RefObject<HTMLDivElement | null>,
  readable: boolean,
) {
  const root = useContext(AreaRootContext);
  const [offset, setOffset] = useState<number>();
  const [clip, setClip] = useState<number>();
  const [isNarrow, setIsNarrow] = useState(false);
  const chromeHeight = useRef(0);
  useLayoutEffect(() => {
    if (!readable || typeof ResizeObserver === 'undefined') return;
    const tools = header.current?.parentElement;
    const table = region.current;
    if (!tools || !table || !form.current || !summary.current || !pagination.current) return;
    const narrow = window.matchMedia?.('(max-width: 688px)');
    if (narrow === undefined) return;

    const appBar = document.getElementById('studio-bar');
    const area = root.current;
    const main = tools.closest('main');
    let breadcrumbBar: HTMLElement | null = null;
    const measure = () => {
      setIsNarrow(narrow.matches);
      let breadcrumbs = main?.querySelector<HTMLElement>('nav[aria-label="Breadcrumbs"]') ?? null;
      while (breadcrumbs !== null && breadcrumbs !== main && getComputedStyle(breadcrumbs).position !== 'sticky') {
        breadcrumbs = breadcrumbs.parentElement;
      }
      const bar = breadcrumbs === main ? null : breadcrumbs;
      if (breadcrumbBar !== bar) {
        if (breadcrumbBar !== null) observer.unobserve(breadcrumbBar);
        if (bar !== null) observer.observe(bar);
        breadcrumbBar = bar;
      }
      chromeHeight.current = (appBar?.offsetHeight ?? 0) + (breadcrumbBar?.offsetHeight ?? 0);
      // While the area is raised for a modal, keep the table behind the Studio bar and mobile navigation.
      const covered = area !== null && holdsModal(area) ? chromeHeight.current - table.getBoundingClientRect().top : 0;
      setClip(covered > 0 ? covered : undefined);
      const bounds = tools.getBoundingClientRect();
      const summaryBounds = summary.current?.getBoundingClientRect();
      const resultTop = Math.min(
        summaryBounds?.height ? summaryBounds.top : bounds.bottom,
        pagination.current?.getBoundingClientRect().top ?? bounds.bottom,
      );
      // Cloudscape subtracts the tools' height from the mobile offset to show only the column headers.
      const mobileAdjustment = narrow.matches ? bounds.height : 0;
      setOffset(chromeHeight.current - (resultTop - bounds.top) + mobileAdjustment);
    };
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(tools);
    observer.observe(form.current);
    observer.observe(summary.current);
    if (appBar !== null) observer.observe(appBar);
    const modalObserver = new MutationObserver(measure);
    if (area !== null) modalObserver.observe(area, { childList: true });
    narrow.addEventListener('change', measure);
    return () => {
      observer.disconnect();
      modalObserver.disconnect();
      narrow.removeEventListener('change', measure);
    };
  }, [form, header, pagination, readable, region, root, summary]);
  return { offset, clip, chromeHeight, narrow: isNarrow };
}

export interface ItemsTabProps {
  table: TableDescription;
  explorer: ItemsExplorer;
  connection: AreaConnection;
  /** The keys of the selected items, as `itemKeyId` writes them; the page keeps them across its tabs. */
  selection: readonly string[];
  onSelectionChange: (selection: readonly string[]) => void;
}

/** "Items": the request, and the page of items it read. */
export function ItemsTab({ table, explorer, connection, selection, onSelectionChange }: ItemsTabProps) {
  const modalRoot = useAreaModalRoot();
  const { exploration, applied, unreadable } = explorer;
  const editor = useItemEditor(table, connection.engineOrigin);
  const createOpener = useRef<ButtonProps.Ref>(null);
  const [deleting, setDeleting] = useState<Item[]>();
  const form = useRef<HTMLFormElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const pagination = useRef<HTMLDivElement>(null);
  const revealSelectionActions = useRef(false);
  const tableRegion = useRef<HTMLDivElement>(null);
  const {
    offset: stickyOffset,
    clip,
    chromeHeight,
    narrow,
  } = useItemsStickyOffset(tableRegion, header, form, summary, pagination, unreadable === undefined);
  const focusInvalid = useRef(false);
  useLayoutEffect(() => {
    if (!revealSelectionActions.current) return;
    revealSelectionActions.current = false;
    const actions = pagination.current;
    if (actions && actions.getBoundingClientRect().bottom > window.innerHeight) {
      actions.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [selection]);
  useLayoutEffect(() => {
    if (focusInvalid.current) {
      focusInvalid.current = false;
      form.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus();
    }
  }, [explorer.errors]);

  const target = applied.index ?? table.name;
  const state = bodyState(explorer, target, connection);
  const [changedAnnouncement, announceChanged] = useAnnouncer();
  const [wasChanged, setWasChanged] = useState(false);
  if (explorer.changed !== wasChanged) {
    setWasChanged(explorer.changed);
    announceChanged(explorer.changed ? CHANGED : '');
  }
  const [refusalAnnouncement, announceRefusal] = useAnnouncer();
  const [lastRefusal, setLastRefusal] = useState<string>();
  if (exploration.failureAttempt !== lastRefusal) {
    setLastRefusal(exploration.failureAttempt);
    announceRefusal(state.kind === 'refused' ? state.announcement : '');
  }

  const handleRun = () => {
    focusInvalid.current = !explorer.run();
  };
  const handleFormFocus = (event: FocusEvent<HTMLFormElement>) => {
    const start = tableRegion.current?.getBoundingClientRect().top;
    if (start !== undefined && event.target.getBoundingClientRect().top < chromeHeight.current) {
      window.scrollBy({ top: start - chromeHeight.current, behavior: 'instant' });
    }
  };

  if (unreadable !== undefined) {
    return (
      <Container>
        <Box textAlign="center" color="inherit">
          <StatusIndicator type="in-progress">{unreadable}</StatusIndicator>
        </Box>
      </Container>
    );
  }

  const items = exploration.items ?? [];
  const filtered = applied.filter?.length ?? 0;
  const count =
    filtered > 0 && state.kind === 'rows' && exploration.items !== undefined
      ? countLine(exploration.read ?? exploration.items.length, exploration.items.length)
      : undefined;
  const { keys, others } = columnNames(table, items, applied.filter);
  const tableKeys = keysOf(table, '');
  const trackBy = (item: Item) => itemKeyId(item, tableKeys);
  // The selected items of the page shown, in the page's order: a selection is of the page it was made on.
  const selected = items.filter((item) => selection.includes(trackBy(item)));
  const [firstSelected] = selected;
  const selectedIdentity =
    selected.length === 1 && firstSelected !== undefined ? itemIdentity(firstSelected, tableKeys) : undefined;
  const partitionIdentity =
    selectedIdentity !== undefined && firstSelected !== undefined
      ? itemIdentity(firstSelected, { partition: tableKeys.partition })
      : '';
  const sortIdentity = selectedIdentity?.slice(partitionIdentity === '' ? 0 : partitionIdentity.length + 2);
  const deleteLabel =
    selected.length === 0
      ? 'Delete'
      : selected.length === 1
        ? 'Delete item'
        : `Delete ${String(selected.length)} items`;
  const columns: TableProps.ColumnDefinition<Item>[] = [
    ...keys.map((name, position) => ({
      id: `key-${String(position)}`,
      header: <ValueText kind="name" value={name} />,
      isRowHeader: position === 0,
      minWidth: keyColumnWidth(name, items),
      cell: (item: Item) =>
        position === 0 ? (
          <ItemOpener item={item} name={name} identity={itemIdentity(item, tableKeys)} open={editor.open} />
        ) : (
          <Cell item={item} name={name} kind="name" />
        ),
    })),
    ...others.map((name, position) => ({
      id: `attribute-${String(position)}`,
      header: <ValueText kind="name" value={name} />,
      minWidth: VALUE_MIN_WIDTH,
      cell: (item: Item) => <Cell item={item} name={name} kind="text" />,
    })),
  ];

  const handlePreferences = ({ detail }: { detail: CollectionPreferencesProps.Preferences }) => {
    explorer.setPageSize(detail.pageSize ?? explorer.pageSize);
  };

  const deleteAction = (
    <Button
      {...(selectedIdentity === undefined ? {} : { ariaLabel: `Delete item with ${selectedIdentity}` })}
      disabled={selected.length === 0}
      disabledReason="Select items first"
      onClick={() => {
        setDeleting(selected.map((item) => keyOfItem(item, tableKeys)));
      }}
    >
      {deleteLabel}
    </Button>
  );

  return (
    <div ref={tableRegion} style={clip === undefined ? undefined : { clipPath: `inset(${String(clip)}px 0 0)` }}>
      {changedAnnouncement}
      {refusalAnnouncement}
      <Table<Item>
        variant="borderless"
        contentDensity="compact"
        items={items}
        selectionType="multi"
        stickyHeader
        {...(stickyOffset === undefined ? {} : { stickyHeaderVerticalOffset: stickyOffset })}
        stickyColumns={{ first: keys.length }}
        trackBy={trackBy}
        selectedItems={selected}
        onSelectionChange={({ detail }) => {
          revealSelectionActions.current = detail.selectedItems.length === 1;
          onSelectionChange(detail.selectedItems.map(trackBy));
        }}
        ariaLabels={{
          tableLabel: 'Items',
          allItemsSelectionLabel: () => 'Select every item of the page',
          itemSelectionLabel: (_, item) => `Select item with ${itemIdentity(item, tableKeys)}`,
          selectionGroupLabel: 'Item selection',
        }}
        columnDefinitions={columns}
        wrapLines
        loading={state.kind === 'loading'}
        loadingText="Reading items"
        empty={
          <Body
            state={state}
            onRetry={exploration.refresh}
            onRun={handleRun}
            onNextPage={() => {
              exploration.goToPage(exploration.currentPage + 1);
            }}
          />
        }
        header={
          <div ref={header}>
            <SpaceBetween direction="horizontal" size={narrow ? 'xxxs' : 's'} alignItems="center">
              <Box>
                <Box variant="h2" fontSize={narrow ? 'body-m' : 'heading-s'}>
                  {applied.read.kind === 'scan' ? 'Scan of ' : 'Query of '}
                  <ValueText kind="name" value={target} />
                  {filtered > 0 && `, filtered by ${String(filtered)} ${filtered === 1 ? 'condition' : 'conditions'}`}
                  {exploration.items !== undefined && (
                    <>
                      {' '}
                      <Box variant="span" color="text-body-secondary">
                        {`(${String(exploration.items.length)}${exploration.more ? '+' : ''})`}
                      </Box>
                    </>
                  )}
                </Box>
                {exploration.more && (
                  <Box variant="small" color="text-body-secondary">
                    {CONTINUATION}
                  </Box>
                )}
                {count !== undefined && (
                  <Box variant="small" color="text-body-secondary">
                    {count}
                  </Box>
                )}
              </Box>
              <Button
                ref={createOpener}
                onClick={() => {
                  editor.create(() => createOpener.current?.focus());
                }}
              >
                Create item
              </Button>
            </SpaceBetween>
          </div>
        }
        filter={
          <>
            <Request
              table={table}
              explorer={explorer}
              narrow={narrow}
              formRef={form}
              onFocus={handleFormFocus}
              onRun={handleRun}
            />
            <div ref={summary}>
              {selectedIdentity !== undefined && (
                <Box padding={{ top: 'xs' }}>
                  Selected item with <ValueText kind="name" value={partitionIdentity || sortIdentity} />
                  {partitionIdentity && sortIdentity && (
                    <>
                      , <ValueText kind="name" value={sortIdentity} />
                    </>
                  )}
                </Box>
              )}
            </div>
          </>
        }
        pagination={
          <div ref={pagination}>
            <SpaceBetween direction="horizontal" size="xs" alignItems="center">
              {deleteAction}
              <Pagination
                currentPageIndex={exploration.currentPage}
                pagesCount={exploration.pagesCount}
                openEnd={exploration.openEnd}
                disabled={exploration.loading}
                ariaLabels={{
                  nextPageLabel: 'Next page',
                  previousPageLabel: 'Previous page',
                  pageLabel: (page) => `Page ${String(page)}`,
                }}
                onChange={({ detail }) => {
                  exploration.goToPage(detail.currentPageIndex);
                }}
              />
            </SpaceBetween>
          </div>
        }
        preferences={
          <CollectionPreferences
            {...modalRoot}
            title="Preferences"
            confirmLabel="Confirm"
            cancelLabel="Cancel"
            closeAriaLabel="Close modal"
            preferences={{ pageSize: explorer.pageSize }}
            pageSizePreference={{
              title: 'Items per page',
              options: PAGE_SIZES.map((size) => ({ value: size, label: `${String(size)} items` })),
            }}
            onConfirm={handlePreferences}
          />
        }
      />
      {editor.dialog}
      <DeleteItemsDialog
        table={table.name}
        keys={tableKeys}
        items={deleting}
        engineOrigin={connection.engineOrigin}
        onDeleted={() => {
          onSelectionChange([]);
        }}
        onClose={() => {
          setDeleting(undefined);
        }}
      />
    </div>
  );
}
