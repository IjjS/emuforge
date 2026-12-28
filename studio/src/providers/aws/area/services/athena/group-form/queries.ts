import { useAthenaWrite, WORK_GROUP_LISTS, workGroupRead } from '../queries';
import { CREATE_WORK_GROUP, createWorkGroup, UPDATE_WORK_GROUP, updateWorkGroup } from './requests';

export function useCreateWorkGroup() {
  return useAthenaWrite({
    operation: CREATE_WORK_GROUP,
    send: createWorkGroup,
    affected: ({ Name }) => [WORK_GROUP_LISTS, workGroupRead(Name)],
  });
}

export function useUpdateWorkGroup() {
  return useAthenaWrite({
    operation: UPDATE_WORK_GROUP,
    send: updateWorkGroup,
    affected: ({ WorkGroup }) => [WORK_GROUP_LISTS, workGroupRead(WorkGroup)],
  });
}
