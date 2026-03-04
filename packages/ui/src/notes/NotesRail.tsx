import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { IconButton } from "../actions/IconButton.tsx";
import { pressA11y } from "../actions/pressA11y.ts";
import { TextField } from "../forms/TextField.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { Divider } from "../layout/Divider.tsx";
import { Overlay } from "../overlays/Overlay.tsx";
import { useTheme } from "../theme.tsx";
import { AvatarStack, KeyHint } from "./NoteList.tsx";
import { StatusStrip, type StatusStripProps } from "./Unsent.tsx";

export interface RailNotebook {
  id: string;
  name: string;
  count: number;
  active: boolean;
  children: readonly Omit<RailNotebook, "children">[];
}

export interface RailLink {
  key: string;
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
}

export interface NotesRailProps {
  searchLabel: string;
  searchShortcut: string;
  onSearch: () => void;
  notebooksLabel: string;
  newNotebookLabel: string;
  notebookMenuLabel: string;
  notebooks: readonly RailNotebook[];
  onNewNotebook: () => void;
  onOpenNotebook: (notebookId: string) => void;
  onNotebookMenu: (notebookId: string) => void;
  links: readonly RailLink[];
  familyNames: readonly string[];
  familyLabel: string;
  settingsLabel: string;
  onSettings: () => void;
  failure?: string;
}

export function NotesRail({
  searchLabel,
  searchShortcut,
  onSearch,
  notebooksLabel,
  newNotebookLabel,
  notebookMenuLabel,
  notebooks,
  onNewNotebook,
  onOpenNotebook,
  onNotebookMenu,
  links,
  familyNames,
  familyLabel,
  settingsLabel,
  onSettings,
  failure,
}: NotesRailProps) {
  const t = useTheme();
  return (
    <View className="gap-3.5 pb-sm">
      <Pressable
        accessibilityRole="button"
        onPress={onSearch}
        className="h-[32px] flex-row items-center gap-sm rounded-xl border px-2.5"
        style={{ borderColor: t.neutral[300], backgroundColor: t.surface }}
      >
        <Icon name="magnifying-glass" size={14} color={t.neutral[700]} />
        <Text className="font-fig text-13" style={{ color: t.neutral[700] }}>
          {searchLabel}
        </Text>
        <View className="ml-auto">
          <KeyHint hidden>{searchShortcut}</KeyHint>
        </View>
      </Pressable>

      <Divider />

      <View className="flex-row items-center px-2.5">
        <Text className="font-fig-semi text-10 uppercase" style={{ letterSpacing: 1, color: t.neutral[700] }}>
          {notebooksLabel}
        </Text>
        <View className="ml-auto">
          <MiniButton icon="plus" label={newNotebookLabel} size={13} onPress={onNewNotebook} />
        </View>
      </View>

      <View className="gap-0.25">
        {notebooks.map((notebook) => (
          <View key={notebook.id}>
            <RailRow
              icon="folder-simple"
              iconColor={t.accent[600]}
              label={notebook.name}
              count={notebook.count}
              active={notebook.active}
              menuLabel={notebookMenuLabel}
              onPress={() => onOpenNotebook(notebook.id)}
              onMenu={() => onNotebookMenu(notebook.id)}
            />
            {notebook.children.map((child) => (
              <RailRow
                key={child.id}
                label={child.name}
                nested
                count={child.count}
                active={child.active}
                menuLabel={notebookMenuLabel}
                onPress={() => onOpenNotebook(child.id)}
                onMenu={() => onNotebookMenu(child.id)}
              />
            ))}
          </View>
        ))}
      </View>

      <View className="gap-0.25">
        {links.map((link) => (
          <RailRow key={link.key} icon={link.icon} label={link.label} active={link.active ?? false} onPress={link.onPress} />
        ))}
      </View>

      {failure ? (
        <Text className="px-2.5 font-fig text-11" style={{ color: t.neutral[700] }}>
          {failure}
        </Text>
      ) : null}

      <View className="flex-row items-center gap-sm px-2.5 pt-sm">
        <AvatarStack names={familyNames} size={22} max={3} />
        <Text className="font-fig text-11" style={{ color: t.neutral[700] }}>
          {familyLabel}
        </Text>
        <View className="ml-auto">
          <IconButton icon="gear-six" label={settingsLabel} size={15} color={t.neutral[700]} onPress={onSettings} />
        </View>
      </View>
    </View>
  );
}

function RailRow({
  icon,
  iconColor,
  label,
  count,
  active,
  nested = false,
  menuLabel,
  onPress,
  onMenu,
}: {
  icon?: IconName;
  iconColor?: string;
  label: string;
  count?: number;
  active: boolean;
  nested?: boolean;
  menuLabel?: string;
  onPress: () => void;
  onMenu?: () => void;
}) {
  const t = useTheme();
  return (
    <View
      className={`h-[30px] flex-row items-center gap-2.25 rounded-xl ${nested ? "pl-5.5 pr-2.5" : "px-2.5"}`}
      style={active ? { backgroundColor: t.accent[100] } : undefined}
    >
      <Pressable
        {...pressA11y("button", { current: active })}
        onPress={onPress}
        onLongPress={onMenu}
        className="min-w-0 flex-1 flex-row items-center gap-2.25 self-stretch"
      >
        {icon ? (
          <Icon name={icon} size={15} color={active ? t.accent[700] : (iconColor ?? t.neutral[700])} weight={active ? "fill" : "regular"} />
        ) : nested ? (
          <View className="h-1.25 w-1.25 rounded-full" style={{ backgroundColor: t.neutral[600] }} />
        ) : null}
        <Text numberOfLines={1} className="shrink font-fig text-13" style={{ color: active ? t.accent[800] : t.neutral[700] }}>
          {label}
        </Text>
        {typeof count === "number" && count > 0 ? (
          <Text className="ml-auto font-fig text-11" style={{ color: t.neutral[700] }}>
            {count}
          </Text>
        ) : null}
      </Pressable>
      {onMenu && menuLabel ? <MiniButton icon="dots-three" label={menuLabel} size={14} onPress={onMenu} /> : null}
    </View>
  );
}

function MiniButton({ icon, label, size, onPress }: { icon: IconName; label: string; size: number; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={10}
      className="h-[20px] w-[20px] items-center justify-center rounded-md"
    >
      <Icon name={icon} size={size} color={t.neutral[600]} />
    </Pressable>
  );
}

export interface NoteListPanelProps {
  title: string;
  countLabel: string;
  sortLabel: string;
  densityLabel: string;
  filterLabel: string;
  density: "cards" | "dense";
  onSort: () => void;
  onDensity: () => void;
  onFilter: () => void;
  children: ReactNode;
  status?: StatusStripProps;
}

export function NoteListPanel({
  title,
  countLabel,
  sortLabel,
  densityLabel,
  filterLabel,
  density,
  onSort,
  onDensity,
  onFilter,
  children,
  status,
}: NoteListPanelProps) {
  const t = useTheme();
  return (
    <View className="flex-1">
      <View className="flex-row items-center gap-sm px-lg pb-3 pt-lg">
        <Text className="font-fig-med text-17" style={{ color: t.text }}>
          {title}
        </Text>
        <Text className="font-fig text-11" style={{ color: t.neutral[700] }}>
          {countLabel}
        </Text>
        <View className="ml-auto flex-row items-center gap-0.5">
          <IconButton icon="sort-ascending" label={sortLabel} size={15} color={t.neutral[700]} onPress={onSort} />
          <IconButton icon={density === "dense" ? "list-bullets" : "rows"} label={densityLabel} size={15} color={t.neutral[700]} onPress={onDensity} />
          <IconButton icon="funnel-simple" label={filterLabel} size={15} color={t.neutral[700]} onPress={onFilter} />
        </View>
      </View>
      {status ? <StatusStrip {...status} /> : null}
      {children}
    </View>
  );
}

export interface NameDialogProps {
  visible: boolean;
  title: string;
  label: string;
  placeholder: string;
  confirmLabel: string;
  cancelLabel: string;
  initialName: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (name: string) => void;
}

export function NameDialog(props: NameDialogProps) {
  return <NameDialogBody key={props.visible ? `open:${props.initialName}` : "closed"} {...props} />;
}

function NameDialogBody({ visible, title, label, placeholder, confirmLabel, cancelLabel, initialName, busy, onClose, onSubmit }: NameDialogProps) {
  const t = useTheme();
  const [name, setName] = useState(initialName);
  const trimmed = name.trim();
  return (
    <Overlay visible={visible} onClose={onClose} label={title} placement="center">
      <View className="w-full max-w-[320px] gap-3 rounded-2xl p-lg" style={{ backgroundColor: t.surface }}>
        <Text className="font-fig-med text-15" style={{ color: t.text }}>
          {title}
        </Text>
        <TextField
          value={name}
          onChangeText={setName}
          autoFocus
          placeholder={placeholder}
          accessibilityLabel={label}
          onSubmitEditing={() => {
            if (trimmed !== "") onSubmit(trimmed);
          }}
        />
        <View className="flex-row items-center justify-end gap-sm">
          <Button title={cancelLabel} tone="quiet" onPress={onClose} />
          <Button title={confirmLabel} disabled={busy || trimmed === ""} onPress={() => onSubmit(trimmed)} />
        </View>
      </View>
    </Overlay>
  );
}
