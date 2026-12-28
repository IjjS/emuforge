import { useAthenaListing, useAthenaRead, useAthenaWrite, type ReadKey } from '../queries';
import {
  CREATE_PREPARED_STATEMENT,
  createPreparedStatement,
  DELETE_PREPARED_STATEMENT,
  deletePreparedStatement,
  GET_PREPARED_STATEMENT,
  getPreparedStatement,
  LIST_PREPARED_STATEMENTS,
  listPreparedStatements,
  UPDATE_PREPARED_STATEMENT,
  updatePreparedStatement,
  type StatementId,
} from './requests';

const statementRead = ({ WorkGroup, StatementName }: StatementId): ReadKey => [
  GET_PREPARED_STATEMENT,
  WorkGroup,
  StatementName,
];

/** What a write of a statement changes: every page of its group's list, and the statement itself. */
const affected = (statement: StatementId): readonly ReadKey[] => [
  [LIST_PREPARED_STATEMENTS, statement.WorkGroup],
  statementRead(statement),
];

/** The statements of one group. Nothing is read while the group is not known. */
export function useStatementListing(workGroup: string | undefined, limit: number) {
  return useAthenaListing({
    key: [LIST_PREPARED_STATEMENTS, workGroup ?? null, limit],
    enabled: workGroup !== undefined,
    read: async (endpoint, token, signal) =>
      workGroup === undefined ? { items: [] } : listPreparedStatements(endpoint, workGroup, { token, limit }, signal),
  });
}

export function useStatement(statement: StatementId, enabled = true) {
  return useAthenaRead({
    key: statementRead(statement),
    enabled,
    read: (endpoint, signal) => getPreparedStatement(endpoint, statement, signal),
  });
}

export function useCreateStatement() {
  return useAthenaWrite({ operation: CREATE_PREPARED_STATEMENT, send: createPreparedStatement, affected });
}

export function useUpdateStatement() {
  return useAthenaWrite({ operation: UPDATE_PREPARED_STATEMENT, send: updatePreparedStatement, affected });
}

export function useDeleteStatement() {
  return useAthenaWrite({ operation: DELETE_PREPARED_STATEMENT, send: deletePreparedStatement, affected });
}
