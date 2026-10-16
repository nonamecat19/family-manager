import { useState } from "react";
import { Text, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { Chip } from "../actions/Chip.tsx";
import { Touchable } from "../actions/Touchable.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { FormField } from "../forms/FormField.tsx";
import { inputTreatment, TextField } from "../forms/TextField.tsx";
import { Icon } from "../icons.tsx";
import { DateField } from "../pickers/DateField";
import { TimeField } from "../pickers/TimeField";
import { Label } from "../text/Heading.tsx";
import { useTheme } from "../theme.tsx";
import { AssigneePicker } from "./AssigneePicker.tsx";
import { DifficultyPicker } from "./DifficultyPicker.tsx";
import { assigneeTint } from "./parts.tsx";
import { PRIORITY_CHOICES, type TaskChoice, type TaskDifficulty, type TaskFormValue, type TaskMemberView } from "./types.ts";

export interface TaskFormStrings {
  title: string;
  notes: string;
  priority: string;
  priorities: Record<TaskChoice, string>;
  difficulty?: string;
  difficulties?: Record<TaskDifficulty, string>;
  dueDate: string;
  dueTime: string;
  assignees: string;
  none: string;
  done: string;
  cancel: string;
  save: string;
}

export interface TaskFormProps {
  initial: TaskFormValue;
  members: readonly TaskMemberView[];
  strings: TaskFormStrings;
  locale: string;
  onSave: (value: TaskFormValue) => Promise<void> | void;
  onCancel: () => void;
  error?: string;
  autoFocus?: boolean;
}

export function TaskForm({ initial, members, strings, locale, onSave, onCancel, error, autoFocus = false }: TaskFormProps) {
  const t = useTheme();
  const [title, setTitle] = useState(initial.title);
  const [notes, setNotes] = useState(initial.notes);
  const [priority, setPriority] = useState<TaskChoice>(initial.priority);
  const [dueOn, setDueOn] = useState(initial.dueOn);
  const [dueTime, setDueTime] = useState(initial.dueTime);
  const [assigneeIds, setAssigneeIds] = useState<readonly string[]>(initial.assigneeIds);
  const [difficulty, setDifficulty] = useState<TaskDifficulty>(initial.difficulty ?? "none");
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const chosen = assigneeIds.flatMap((id) => {
    const index = members.findIndex((member) => member.id === id);
    return index < 0 ? [] : [{ member: members[index]!, index }];
  });

  const save = async () => {
    if (title.trim() === "" || busy) return;
    setBusy(true);
    try {
      await onSave({ title: title.trim(), notes: notes.trim(), priority, dueOn, dueTime: dueOn ? dueTime : "", assigneeIds, difficulty });
    } finally {
      setBusy(false);
    }
  };

  const assigneesText = chosen.length === 0 ? strings.none : chosen.map(({ member }) => member.name).join(", ");
  const frame = inputTreatment(t, false);

  return (
    <View style={{ gap: 16 }}>
      <TextField testID="task-title" label={strings.title} placeholder={strings.title} value={title} onChangeText={setTitle} autoFocus={autoFocus} />
      <TextField label={strings.notes} placeholder={strings.notes} value={notes} onChangeText={setNotes} multiline />

      <View style={{ gap: 6 }}>
        <Label>{strings.priority}</Label>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {PRIORITY_CHOICES.map((choice) => (
            <Chip key={choice} testID={`task-priority-${choice}`} label={strings.priorities[choice]} active={priority === choice} onPress={() => setPriority(choice)} />
          ))}
        </View>
      </View>

      {strings.difficulty && strings.difficulties ? (
        <DifficultyPicker label={strings.difficulty} value={difficulty} onChange={setDifficulty} labels={strings.difficulties} disabled={busy} />
      ) : null}

      <DateField
        testID="task-due-date"
        label={strings.dueDate}
        value={dueOn}
        locale={locale}
        onChange={(next) => {
          setDueOn(next);
          if (next === "") setDueTime("");
        }}
      />
      <TimeField testID="task-due-time" label={strings.dueTime} value={dueTime} locale={locale} disabled={dueOn === ""} onChange={setDueTime} />

      <FormField label={strings.assignees}>
        {() => (
          <Touchable
            testID="task-assignees"
            label={`${strings.assignees}: ${assigneesText}`}
            expanded={picking}
            onPress={() => setPicking(true)}
            radius={t.radius.sm}
            layer={false}
            style={{ ...frame, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}
          >
            <Icon name="user-plus" size={18} color={t.accent[600]} />
            <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              {chosen.length === 0 ? (
                <Text style={{ fontSize: 15, color: t.muted, fontFamily: t.fonts?.body }}>{strings.none}</Text>
              ) : (
                chosen.map(({ member, index }) => (
                  <View
                    key={member.id}
                    style={{ flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingLeft: 4, paddingRight: 10, paddingVertical: 4, backgroundColor: t.neutral[200] }}
                  >
                    <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: assigneeTint(t, index).bg }} />
                    <Text style={{ fontSize: 13, color: t.text, fontFamily: t.fonts?.body }}>{member.name}</Text>
                  </View>
                ))
              )}
            </View>
            <Icon name="forward" size={16} color={t.muted} />
          </Touchable>
        )}
      </FormField>

      {error ? <ErrorText>{error}</ErrorText> : null}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 8 }}>
        <Button title={strings.cancel} tone="quiet" onPress={onCancel} disabled={busy} />
        <Button testID="task-save" title={strings.save} onPress={() => void save()} disabled={busy || title.trim() === ""} busy={busy} />
      </View>

      <AssigneePicker
        visible={picking}
        title={strings.assignees}
        doneLabel={strings.done}
        members={members}
        selected={assigneeIds}
        onChange={setAssigneeIds}
        onClose={() => setPicking(false)}
      />
    </View>
  );
}
