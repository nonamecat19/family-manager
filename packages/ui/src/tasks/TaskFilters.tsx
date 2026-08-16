import { SegTabs } from "../actions/SegTabs.tsx";
import { TASK_FILTERS, type TaskFilter } from "./types.ts";

export interface TaskFiltersProps {
  value: TaskFilter;
  onChange: (filter: TaskFilter) => void;
  labels: Record<TaskFilter, string>;
  testID?: string;
}

export function TaskFilters({ value, onChange, labels, testID = "tasks-filter" }: TaskFiltersProps) {
  return <SegTabs options={TASK_FILTERS} value={value} onChange={onChange} labels={labels} testID={testID} />;
}
