import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Button, Field, Icon, Kicker, memberColor, useTheme } from "@fm/ui";
import { Priority } from "@fm/sdk/tasks/v1/tasks_pb";
import { toISODate } from "@fm/api";
import { useI18n } from "../../../components/i18n/index.tsx";

interface TaskFormProps {
  members: Array<{ userId: string; displayName: string; email: string }>;
  initialData: {
    title: string;
    notes?: string;
    priority?: Priority;
    dueOn?: string;
    dueTime?: string;
    assigneeUserIds?: string[];
  };
  onSave: (data: typeof initialData) => Promise<void>;
  onClose: () => void;
}

export function TaskForm({ members, initialData, onSave, onClose }: TaskFormProps) {
  const { t } = useI18n();
  const theme = useTheme();
  const [title, setTitle] = useState(initialData.title);
  const [notes, setNotes] = useState(initialData.notes ?? "");
  const [priority, setPriority] = useState(initialData.priority ?? Priority.MEDIUM);
  const [dueOn, setDueOn] = useState(initialData.dueOn ?? "");
  const [dueTime, setDueTime] = useState(initialData.dueTime ?? "");
  const [assigneeUserIds, setAssigneeUserIds] = useState(initialData.assigneeUserIds ?? []);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [showAssigneePicker, setShowAssigneePicker] = useState(false);
  const [busy, setBusy] = useState(false);

  const priorityOptions = [
    { value: Priority.LOW, label: t("tasks.priority.low") },
    { value: Priority.MEDIUM, label: t("tasks.priority.medium") },
    { value: Priority.HIGH, label: t("tasks.priority.high") },
    { value: Priority.URGENT, label: t("tasks.priority.urgent") },
  ];

  const handleSave = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await onSave({
        title: title.trim(),
        notes: notes.trim() || undefined,
        priority,
        dueOn: dueOn || undefined,
        dueTime: dueTime || undefined,
        assigneeUserIds,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="gap-4">
      <Field label={t("tasks.titleLabel")} value={title} onChangeText={setTitle} placeholder={t("tasks.titleLabel")} autoFocus />

      <Field label={t("tasks.notesLabel")} value={notes} onChangeText={setNotes} placeholder={t("tasks.notesLabel")} multiline />

      <View className="gap-2">
        <Kicker>{t("tasks.priorityLabel")}</Kicker>
        <View className="flex-row gap-2">
          {priorityOptions.map((opt) => (
            <Pressable
              key={opt.value}
              accessibilityRole="button"
              accessibilityLabel={opt.label}
              accessibilityState={{ selected: priority === opt.value }}
              onPress={() => setPriority(opt.value)}
              className={`flex-1 items-center justify-center rounded-full py-2.5 border-2 ${priority === opt.value ? "bg-accent border-accent" : "border-neutral-300"}`}
            >
              <Text className={`text-14 font-fig-bold ${priority === opt.value ? "text-white" : "text-neutral-700"}`}>{opt.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View className="gap-2">
        <Kicker>{t("tasks.dueDateLabel")}</Kicker>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("tasks.dueDateLabel")}
          onPress={() => setShowDatePicker(true)}
          className="flex-row items-center gap-3 rounded-xl bg-neutral-100 px-4 py-3.5"
        >
          <Icon name="calendar" size={20} color={theme.accent[600]} />
          <Text className="flex-1 text-15.5 text-fg" style={{ fontFamily: theme.fonts?.bold }}>
            {dueOn ? toISODate(new Date(dueOn)) : t("date.pickDate")}
          </Text>
          <Icon name="forward" size={16} color={theme.muted} />
        </Pressable>
      </View>

      <View className="gap-2">
        <Kicker>{t("tasks.dueTimeLabel")}</Kicker>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("tasks.dueTimeLabel")}
          onPress={() => setShowTimePicker(true)}
          className="flex-row items-center gap-3 rounded-xl bg-neutral-100 px-4 py-3.5"
        >
          <Icon name="clock" size={20} color={theme.accent[600]} />
          <Text className="flex-1 text-15.5 text-fg" style={{ fontFamily: theme.fonts?.bold }}>
            {dueTime ? dueTime.slice(0, 5) : t("date.pickTime")}
          </Text>
          <Icon name="forward" size={16} color={theme.muted} />
        </Pressable>
      </View>

      <View className="gap-2">
        <Kicker>{t("tasks.assigneesLabel")}</Kicker>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("tasks.assigneesLabel")}
          onPress={() => setShowAssigneePicker(true)}
          className="flex-row items-center gap-3 rounded-xl bg-neutral-100 px-4 py-3.5"
        >
          <Icon name="user-plus" size={20} color={theme.accent[600]} />
          <View className="flex-1 flex-row items-center gap-1 flex-wrap">
            {assigneeUserIds.length === 0 ? (
              <Text className="text-15.5 text-neutral-500">{t("common.none")}</Text>
            ) : (
              assigneeUserIds.map((userId, index) => {
                const member = members.find((m) => m.userId === userId);
                if (!member) return null;
                const color = memberColor(index);
                return (
                  <View key={userId} className="flex-row items-center gap-1.5 rounded-full bg-neutral-200 px-2.5 py-1">
                    <View className="h-5 w-5 flex-none items-center justify-center rounded-full" style={{ backgroundColor: color.bg }}>
                      <Text className="text-9 font-fig-bold" style={{ color: color.fg }}>
                        {member.displayName.slice(0, 2).toUpperCase()}
                      </Text>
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

      <View className="flex-row gap-3 mt-2">
        <Button title={t("common.cancel")} tone="quiet" onPress={onClose} disabled={busy} />
        <Button title={t("common.save")} onPress={handleSave} disabled={busy || !title.trim()} />
      </View>

      <DatePicker visible={showDatePicker} onClose={() => setShowDatePicker(false)} onConfirm={(date) => setDueOn(toISODate(date))} />
      <TimePicker visible={showTimePicker} onClose={() => setShowTimePicker(false)} onConfirm={(time) => setDueTime(time)} />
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

function DatePicker({ visible, onClose, onConfirm }: { visible: boolean; onClose: () => void; onConfirm: (date: Date) => void }) {
  if (!visible) return null;
  const { t } = useI18n();

  return (
    <View className="flex-1 bg-black/50 items-end justify-end" onStartShouldSetResponder={onClose}>
      <View className="w-full bg-white rounded-t-[28px] p-4" onStartShouldSetResponder={() => true}>
        <View className="flex-row items-center justify-between mb-4">
          <Text className="text-19 font-fig-bold text-fg">{t("date.pickDate")}</Text>
          <Pressable onPress={onClose} hitSlop={16}><Icon name="x" size={24} color="#9CA3AF" /></Pressable>
        </View>
        <View className="h-64">
          <View className="flex-1 items-center justify-center">
            <Text className="text-15 text-neutral-500">DatePicker placeholder - use @react-native-community/datetimepicker</Text>
          </View>
        </View>
        <View className="flex-row gap-3 mt-4">
          <Button title={t("common.cancel")} tone="quiet" onPress={onClose} />
          <Button title={t("common.done")} onPress={() => { onConfirm(date); onClose(); }} />
        </View>
      </View>
    </View>
  );
}

function TimePicker({ visible, onClose, onConfirm }: { visible: boolean; onClose: () => void; onConfirm: (time: string) => void }) {
  if (!visible) return null;
  const { t } = useI18n();

  return (
    <View className="flex-1 bg-black/50 items-end justify-end" onStartShouldSetResponder={onClose}>
      <View className="w-full bg-white rounded-t-[28px] p-4" onStartShouldSetResponder={() => true}>
        <View className="flex-row items-center justify-between mb-4">
          <Text className="text-19 font-fig-bold text-fg">{t("date.pickTime")}</Text>
          <Pressable onPress={onClose} hitSlop={16}><Icon name="x" size={24} color="#9CA3AF" /></Pressable>
        </View>
        <View className="h-64">
          <View className="flex-1 items-center justify-center">
            <Text className="text-15 text-neutral-500">TimePicker placeholder - use @react-native-community/datetimepicker</Text>
          </View>
        </View>
        <View className="flex-row gap-3 mt-4">
          <Button title={t("common.cancel")} tone="quiet" onPress={onClose} />
          <Button title={t("common.done")} onPress={() => { onConfirm(time); onClose(); }} />
        </View>
      </View>
    </View>
  );
}

function AssigneePicker({
  visible,
  onClose,
  members,
  selected,
  onChange,
}: {
  visible: boolean;
  onClose: () => void;
  members: Array<{ userId: string; displayName: string; email: string }>;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  if (!visible) return null;
  const { t } = useI18n();

  return (
    <View className="flex-1 bg-black/50 items-end justify-end" onStartShouldSetResponder={onClose}>
      <View className="w-full bg-white rounded-t-[28px] p-4 max-h-[80%]" onStartShouldSetResponder={() => true}>
        <View className="flex-row items-center justify-between mb-4">
          <Text className="text-19 font-fig-bold text-fg">{t("tasks.assigneesLabel")}</Text>
          <Pressable onPress={onClose} hitSlop={16}><Icon name="x" size={24} color="#9CA3AF" /></Pressable>
        </View>
        <ScrollView className="max-h-64">
          {members.map((member, index) => {
            const isSelected = selected.includes(member.userId);
            const color = memberColor(index);
            return (
              <Pressable
                key={member.userId}
                onPress={() => onChange(isSelected ? selected.filter((id) => id !== member.userId) : [...selected, member.userId])}
                className="flex-row items-center gap-3 px-4 py-3.5"
              >
                <View className="h-8 w-8 flex-none items-center justify-center rounded-full" style={{ backgroundColor: color.bg }}>
                  <Text className="text-12 font-fig-bold" style={{ color: color.fg }}>
                    {member.displayName.slice(0, 2).toUpperCase()}
                  </Text>
                </View>
                <View className="flex-1">
                  <Text className="text-15.5 text-fg" style={{ fontFamily: "NunitoSans_700Bold" }}>{member.displayName}</Text>
                  <Text className="text-12 text-neutral-600">{member.email}</Text>
                </View>
                {isSelected && <Icon name="check" size={22} color="#E07A5F" />}
              </Pressable>
            );
          })}
        </ScrollView>
        <Pressable onPress={onClose} className="mt-4 items-center rounded-full bg-accent py-3.75">
          <Text className="text-15.5 text-white font-fig-heavy">{t("common.done")}</Text>
        </Pressable>
      </View>
    </View>
  );
}