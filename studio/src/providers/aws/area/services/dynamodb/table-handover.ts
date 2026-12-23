import type { HandOverNote } from '../../components/page-flash';
import type { Table } from './api';
import { capacityText, keyText } from './format';

export interface TableSummary {
  status: string | undefined;
  partition: string;
  sort: string;
  capacity: string;
}

export function tableSummary(table: Table): TableSummary {
  return {
    status: table.status,
    partition: keyText(table.partitionKey),
    sort: keyText(table.sortKey),
    capacity: capacityText(table.capacity),
  };
}

/** The area's note lasts for one visit to the destination on the target that created the table. */
export function tableCreationNote(table: Table | undefined): HandOverNote | undefined {
  if (
    table?.status === undefined ||
    !table.partitionKey?.name ||
    table.partitionKey.type === undefined ||
    (table.sortKey !== undefined && (!table.sortKey.name || table.sortKey.type === undefined))
  ) {
    return undefined;
  }
  return { ...tableSummary(table), name: table.name, status: table.status };
}

export function tableCreationSummary(note: HandOverNote | undefined, name: string): TableSummary | undefined {
  if (note?.name !== name) {
    return undefined;
  }
  const { status, partition, sort, capacity } = note;
  if (
    typeof status === 'string' &&
    typeof partition === 'string' &&
    typeof sort === 'string' &&
    typeof capacity === 'string'
  ) {
    return { status, partition, sort, capacity };
  }
}
