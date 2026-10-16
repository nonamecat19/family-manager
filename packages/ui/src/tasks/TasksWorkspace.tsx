import type { ReactNode } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { EmptyState } from "../data/States.tsx";
import { AppShell, type ShellAction, type ShellItem } from "../shell/AppShell.tsx";
import { shellLayout, type ShellLayout } from "../shell/layout.ts";
import { tasksSideBySide } from "./workspace.ts";

export interface TasksWorkspaceProps {
  title: string;
  items: readonly ShellItem[];
  current: string;
  onSelect: (key: string) => void;
  list: ReactNode;
  open?: ReactNode;
  emptyTitle: string;
  emptyBody?: string;
  action?: ShellAction;
  layout?: ShellLayout;
  testID?: string;
}

export function TasksWorkspace({
  title,
  items,
  current,
  onSelect,
  list,
  open,
  emptyTitle,
  emptyBody,
  action,
  layout: forced,
  testID = "tasks-workspace",
}: TasksWorkspaceProps) {
  const { width } = useWindowDimensions();
  const layout = forced ?? shellLayout(width);
  const wide = tasksSideBySide(width, layout);
  const listPane = (
    <ScrollView testID={`${testID}-list`} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 16 }}>
      {list}
    </ScrollView>
  );
  const openPane =
    open === undefined ? null : (
      <ScrollView testID={`${testID}-open`} style={{ flex: 1 }} contentContainerStyle={{ padding: wide ? 24 : 16 }}>
        <View style={{ width: "100%", maxWidth: 720, alignSelf: "center" }}>{open}</View>
      </ScrollView>
    );
  return (
    <AppShell
      title={title}
      items={items}
      current={current}
      onSelect={onSelect}
      action={action}
      layout={layout}
      list={wide ? listPane : undefined}
      testID={testID}
    >
      {wide ? (openPane ?? (
        <View testID={`${testID}-empty`} style={{ flex: 1, justifyContent: "center" }}>
          <EmptyState icon="check-square" title={emptyTitle} body={emptyBody} />
        </View>
      )) : (openPane ?? listPane)}
    </AppShell>
  );
}
