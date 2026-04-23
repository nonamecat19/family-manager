import { useState } from "react";
import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Modal, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { toISODate } from "@fm/api";
import { Priority } from "@fm/api/tasks";
import { BADGE_TEXT_MAX_SCALE, Button, Field, Icon, Kicker, useTheme, pressA11y, dialogName } from "@fm/ui";
import { memberColor } from "../kit/tokens.ts";
import { useI18n } from "../i18n/index.tsx";
import { taskDateForPicker, taskTimeForPicker, taskTimeFromPicker } from "./utils.tsx";

export interface TaskFormData {
  title: string;
  notes?: string;
  priority?: Priority;
  dueOn?: string;
  dueTime?: string;
  assigneeUserIds?: string[];
}

interface TaskFormProps {
  members: Array<{ userId: string; displayName: string; email: string }>;
  initialData: TaskFormData;
  onSave: (data: TaskFormData) => Promise<void>;
  onClose: () => void;
}

export function TaskForm({ members, initialData, onSave, onClose }: TaskFormProps) {
  const { t, format } = useI18n();
  const theme = useTheme();
  const [title, setTitle] = useState(initialData.title);
  const [notes, setNotes] = useState(initialData.notes ?? "");
  const [priority, setPriority] = useState(initialData.priority ?? Priority.MEDIUM);
  const [dueOn, setDueOn] = useState(initialData.dueOn ?? "");
  const [dueTime, setDueTime] = useState(initialData.dueTime ?? "");
  const [assigneeUserIds, setAssigneeUserIds] = useState(initialData.assigneeUserIds ?? []);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [pickerDate, setPickerDate] = useState(() => taskDateForPicker(initialData.dueOn ?? ""));
  const [pickerTime, setPickerTime] = useState(() => taskTimeForPicker(initialData.dueTime ?? ""));
  const [showAssigneePicker, setShowAssigneePicker] = useState(false);
  const [busy, setBusy] = useState(false);

  const priorityOptions = [
    { value: Priority.LOW, label: t("tasks.priority.low") },
    { value: Priority.MEDIUM, label: t("tasks.priority.medium") },
    { value: Priority.HIGH, label: t("tasks.priority.high") },
    { value: Priority.URGENT, label: t("tasks.priority.urgent") },
  ];

  const handleSave = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      await onSave({
        title: title.trim(),
        notes: notes.trim(),
        priority,
        dueOn,
        dueTime: dueOn ? dueTime : "",
        assigneeUserIds,
      });
    } finally {
      setBusy(false);
    }
  };

  const dateValue = taskDateForPicker(dueOn);
  const timeValue = taskTimeForPicker(dueTime);

  return (
    <View className="gap-4">
      <Field testID="task-title" label={t("tasks.titleLabel")} value={title} onChangeText={setTitle} placeholder={t("tasks.titleLabel")} autoFocus />

      <Field label={t("tasks.notesLabel")} value={notes} onChangeText={setNotes} placeholder={t("tasks.notesLabel")} multiline />

      <View className="gap-2">
        <Kicker>{t("tasks.priorityLabel")}</Kicker>
        <View className="flex-row gap-2">
          {priorityOptions.map((option) => (
            <Pressable
              key={option.value}
              {...pressA11y("button", { selected: priority === option.value })}
              accessibilityLabel={option.label}
              onPress={() => setPriority(option.value)}
              className={`flex-1 items-center justify-center rounded-full border-2 py-2.5 ${priority === option.value ? "border-accent bg-accent" : "border-neutral-300"}`}
            >
              <Text className={`text-14 font-fig-bold ${priority === option.value ? "text-white" : "text-neutral-700"}`}>{option.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View className="gap-2">
        <Kicker>{t("tasks.dueDateLabel")}</Kicker>
        <Pressable
          accessibilityRole="button"
          testID="task-due-date"
          accessibilityLabel={`${t("tasks.dueDateLabel")}: ${dueOn ? format.date(dateValue) : t("date.pickDate")}`}
          onPress={() => { setPickerDate(dateValue); setShowDatePicker(true); }}
          className="flex-row items-center gap-3 rounded-xl bg-neutral-100 px-4 py-3.5"
        >
          <Icon name="calendar-dots" size={20} color={theme.accent[600]} />
          <Text className="flex-1 text-15.5 text-fg" style={{ fontFamily: theme.fonts?.bold }}>
            {dueOn ? format.date(dateValue) : t("date.pickDate")}
          </Text>
          {dueOn ? <Pressable accessibilityRole="button" accessibilityLabel={t("common.none")} onPress={(event) => { event.stopPropagation(); setDueOn(""); setDueTime(""); }} hitSlop={10}><Icon name="x" size={18} color={theme.muted} /></Pressable> : null}
          <Icon name="forward" size={16} color={theme.muted} />
        </Pressable>
      </View>

      <View className="gap-2">
        <Kicker>{t("tasks.dueTimeLabel")}</Kicker>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t("tasks.dueTimeLabel")}: ${dueTime ? dueTime.slice(0, 5) : t("date.pickTime")}`}
          onPress={() => { if (dueOn) { setPickerTime(timeValue); setShowTimePicker(true); } }}
          disabled={!dueOn}
          className={`flex-row items-center gap-3 rounded-xl bg-neutral-100 px-4 py-3.5 ${dueOn ? "" : "opacity-50"}`}
        >
          <Icon name="clock" size={20} color={theme.accent[600]} />
          <Text className="flex-1 text-15.5 text-fg" style={{ fontFamily: theme.fonts?.bold }}>
            {dueTime ? dueTime.slice(0, 5) : t("date.pickTime")}
          </Text>
          {dueTime ? <Pressable accessibilityRole="button" accessibilityLabel={t("common.none")} onPress={(event) => { event.stopPropagation(); setDueTime(""); }} hitSlop={10}><Icon name="x" size={18} color={theme.muted} /></Pressable> : null}
          <Icon name="forward" size={16} color={theme.muted} />
        </Pressable>
      </View>

      <View className="gap-2">
        <Kicker>{t("tasks.assigneesLabel")}</Kicker>
        <Pressable
          accessibilityRole="button"
          testID="task-assignees"
          onPress={() => setShowAssigneePicker(true)}
          className="flex-row items-center gap-3 rounded-xl bg-neutral-100 px-4 py-3.5"
        >
          <Icon name="user-plus" size={20} color={theme.accent[600]} />
          <View className="flex-1 flex-row flex-wrap items-center gap-1">
            {assigneeUserIds.length === 0 ? (
              <Text className="text-15.5 text-neutral-500">{t("common.none")}</Text>
            ) : (
              assigneeUserIds.map((userId, index) => {
                const member = members.find((candidate) => candidate.userId === userId);
                if (!member) return null;
                const color = memberColor(index);
                return (
                  <View key={userId} className="flex-row items-center gap-1.5 rounded-full bg-neutral-200 px-2.5 py-1">
                    <View className="h-5 w-5 flex-none items-center justify-center rounded-full" style={{ backgroundColor: color }}>
                      <Text maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE} className="text-9 font-fig-bold" style={{ color: theme.neutral[100] }}>{member.displayName.slice(0, 2).toUpperCase()}</Text>
                    </View>
                    <Text className="text-13 text-fg">{member.displayName}</Text>
                  </View>
                );
              })
            )}
          </View>
          <Icon name="forward" size={16} color={theme.muted} />
        </Pressable>
      </View>

      <View className="mt-2 flex-row gap-3">
        <Button title={t("common.cancel")} tone="quiet" onPress={onClose} disabled={busy} />
        <Button testID="task-save" title={t("common.save")} onPress={handleSave} disabled={busy || !title.trim()} busy={busy} />
      </View>

      <DatePicker visible={showDatePicker} value={pickerDate} onClose={() => setShowDatePicker(false)} onDone={() => { setDueOn(toISODate(pickerDate)); setShowDatePicker(false); }} onChange={(event, date) => {
        if (event.type === "set" && date) {
          if (Platform.OS === "ios") setPickerDate(date);
          else setDueOn(toISODate(date));
        }
        if (Platform.OS !== "ios" || event.type === "dismissed") setShowDatePicker(false);
      }} />
      <TimePicker visible={showTimePicker} value={pickerTime} onClose={() => setShowTimePicker(false)} onDone={() => { setDueTime(taskTimeFromPicker(pickerTime)); setShowTimePicker(false); }} onChange={(event, time) => {
        if (event.type === "set" && time) {
          if (Platform.OS === "ios") setPickerTime(time);
          else setDueTime(taskTimeFromPicker(time));
        }
        if (Platform.OS !== "ios" || event.type === "dismissed") setShowTimePicker(false);
      }} />
      <AssigneePicker
        visible={showAssigneePicker}
        onClose={() => setShowAssigneePicker(false)}
        members={members}
        selected={assigneeUserIds}
        onChange={setAssigneeUserIds}
      />
    </View>
  );
}

function DatePicker({ visible, value, onClose, onDone, onChange }: { visible: boolean; value: Date; onClose: () => void; onDone: () => void; onChange: (event: DateTimePickerEvent, date?: Date) => void }) {
  if (!visible) return null;
  if (Platform.OS !== "ios") return <DateTimePicker value={value} mode="date" display="default" onChange={onChange} />;
  return (
    <PickerSheet visible={visible} titleKey="date.pickDate" onClose={onClose} onDone={onDone}>
      <DateTimePicker value={value} mode="date" display="spinner" onChange={onChange} />
    </PickerSheet>
  );
}

function TimePicker({ visible, value, onClose, onDone, onChange }: { visible: boolean; value: Date; onClose: () => void; onDone: () => void; onChange: (event: DateTimePickerEvent, date?: Date) => void }) {
  if (!visible) return null;
  if (Platform.OS !== "ios") return <DateTimePicker value={value} mode="time" display="default" onChange={onChange} />;
  return (
    <PickerSheet visible={visible} titleKey="date.pickTime" onClose={onClose} onDone={onDone}>
      <DateTimePicker value={value} mode="time" display="spinner" onChange={onChange} />
    </PickerSheet>
  );
}

function PickerSheet({ visible, titleKey, onClose, onDone, children }: { visible: boolean; titleKey: "date.pickDate" | "date.pickTime"; onClose: () => void; onDone: () => void; children: React.ReactNode }) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} {...dialogName(t(titleKey))}>
      <View className="flex-1 justify-end">
        <Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")} onPress={onClose} className="absolute inset-0 bg-neutral-900/50" />
        <View className="rounded-t-[28px] bg-bg p-4">
          <View className="mb-4 flex-row items-center justify-between">
            <Text className="text-19 font-fig-bold text-fg">{t(titleKey)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")} onPress={onClose} hitSlop={16}><Icon name="x" size={24} color={theme.muted} /></Pressable>
          </View>
          {children}
          <View className="mt-4">
            <Button title={t("common.done")} onPress={onDone} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function AssigneePicker({ visible, onClose, members, selected, onChange }: {
  visible: boolean;
  onClose: () => void;
  members: Array<{ userId: string; displayName: string; email: string }>;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  if (!visible) return null;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} {...dialogName(t("tasks.assigneesLabel"))}>
      <View className="flex-1 justify-end">
        <Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")} onPress={onClose} className="absolute inset-0 bg-neutral-900/50" />
        <View className="max-h-[80%] rounded-t-[28px] bg-bg p-4">
          <View className="mb-4 flex-row items-center justify-between">
            <Text className="text-19 font-fig-bold text-fg">{t("tasks.assigneesLabel")}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")} onPress={onClose} hitSlop={16}><Icon name="x" size={24} color={theme.muted} /></Pressable>
          </View>
          <ScrollView className="max-h-64">
            {members.map((member, index) => {
              const isSelected = selected.includes(member.userId);
              const toggle = () => onChange(isSelected ? selected.filter((id) => id !== member.userId) : [...selected, member.userId]);
              const color = memberColor(index);
              return (
                <Pressable
                  key={member.userId}
                  {...pressA11y("checkbox", { checked: isSelected }, toggle)}
                  onPress={toggle}
                  className="flex-row items-center gap-3 px-4 py-3.5"
                >
                  <View className="h-8 w-8 flex-none items-center justify-center rounded-full" style={{ backgroundColor: color }}>
                    <Text maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE} className="text-12 font-fig-bold" style={{ color: theme.neutral[100] }}>{member.displayName.slice(0, 2).toUpperCase()}</Text>
                  </View>
                  <View className="flex-1">
                    <Text className="text-15.5 text-fg" style={{ fontFamily: theme.fonts?.bold }}>{member.displayName}</Text>
                    <Text className="text-12 text-neutral-600">{member.email}</Text>
                  </View>
                  {isSelected ? <Icon name="check" size={22} color={theme.accent.DEFAULT} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
          <View className="mt-4">
            <Button testID="assignees-done" title={t("common.done")} onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
