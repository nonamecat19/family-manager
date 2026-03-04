import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { pressA11y } from "../actions/pressA11y.ts";
import { TextLink } from "../primitives.tsx";
import { Avatar } from "../data/Avatar.tsx";
import { EmptyState } from "../data/States.tsx";
import { Icon } from "../icons.tsx";
import { Divider } from "../layout/Divider.tsx";
import { useTheme } from "../theme.tsx";
import { FailureNote } from "./Unsent.tsx";

export const SIDE_PANEL_WIDTH = 280;

export interface CommentView {
  id: string;
  author: string;
  authorLabel: string;
  when: string;
  body: string;
  resolved: boolean;
}

export interface CommentLabels {
  add: string;
  placeholder: string;
  resolve: string;
  resolved: string;
  cancel: string;
}

export interface CommentComposer {
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  busy?: boolean;
  failure?: string;
}

export interface CommentsPanelProps {
  comments: readonly CommentView[];
  labels: CommentLabels;
  composer: CommentComposer;
  open: boolean;
  emptyTitle: string;
  onOpen: () => void;
  onCancel: () => void;
  onResolve: (commentId: string, resolved: boolean) => void;
}

export function CommentsPanel({ comments, labels, composer, open, emptyTitle, onOpen, onCancel, onResolve }: CommentsPanelProps) {
  const t = useTheme();
  const empty = composer.value.trim() === "";
  return (
    <View className="flex-none gap-2.5 px-2.5 py-11" style={{ width: SIDE_PANEL_WIDTH }}>
      {comments.length === 0 && !open ? <EmptyState title={emptyTitle} action={{ label: labels.add, onPress: onOpen }} /> : null}
      {open ? (
        <View className="gap-sm rounded-xl px-3 py-2.75" style={{ backgroundColor: t.surface }}>
          <TextInput
            value={composer.value}
            onChangeText={composer.onChange}
            autoFocus
            multiline
            placeholder={labels.placeholder}
            placeholderTextColor={t.neutral[600]}
            accessibilityLabel={labels.add}
            onSubmitEditing={composer.onSubmit}
            className="min-h-[54px] font-fig text-12.5 leading-[19px]"
            style={{ color: t.text }}
          />
          {composer.failure ? <FailureNote message={composer.failure} /> : null}
          <View className="flex-row items-center gap-2.5">
            <Pressable accessibilityRole="button" accessibilityLabel={labels.cancel} onPress={onCancel}>
              <Text className="font-fig text-11.5" style={{ color: t.neutral[700] }}>
                {labels.cancel}
              </Text>
            </Pressable>
            <Pressable
              {...pressA11y("button", { disabled: empty })}
              accessibilityLabel={labels.add}
              disabled={empty}
              onPress={composer.onSubmit}
              className="ml-auto"
            >
              <Text className="font-fig-med text-11.5" style={{ color: empty ? t.neutral[600] : t.accent[700] }}>
                {labels.add}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      <CommentThread comments={comments} labels={labels} onResolve={onResolve} />
    </View>
  );
}

export interface CommentSectionProps {
  title: string;
  comments: readonly CommentView[];
  labels: CommentLabels;
  composer: CommentComposer;
  onResolve: (commentId: string, resolved: boolean) => void;
}

export function CommentSection({ title, comments, labels, composer, onResolve }: CommentSectionProps) {
  const t = useTheme();
  return (
    <View className="gap-2.5 pt-xl">
      <Divider />
      <Text className="font-fig-semi text-10 uppercase" style={{ letterSpacing: 1, color: t.neutral[700] }}>
        {title}
      </Text>
      <CommentThread comments={comments} labels={labels} onResolve={onResolve} />
      <View className="flex-row items-center gap-sm">
        <TextInput
          value={composer.value}
          onChangeText={composer.onChange}
          placeholder={labels.placeholder}
          placeholderTextColor={t.neutral[600]}
          accessibilityLabel={labels.add}
          className="flex-1 rounded-xl border px-3 py-2.25 font-fig text-13"
          style={{ borderColor: t.neutral[300], color: t.text }}
        />
        <IconButton
          icon="plus"
          label={labels.add}
          size={18}
          color={t.accent.DEFAULT}
          disabled={composer.value.trim() === "" || composer.busy === true}
          onPress={composer.onSubmit}
        />
      </View>
      {composer.failure ? <FailureNote message={composer.failure} /> : null}
    </View>
  );
}

function CommentThread({
  comments,
  labels,
  onResolve,
}: {
  comments: readonly CommentView[];
  labels: CommentLabels;
  onResolve: (commentId: string, resolved: boolean) => void;
}) {
  const t = useTheme();
  const [showResolved, setShowResolved] = useState(false);
  const open = comments.filter((comment) => !comment.resolved);
  const resolved = comments.filter((comment) => comment.resolved);

  return (
    <View className="gap-2.5">
      {open.map((comment) => (
        <CommentCard key={comment.id} comment={comment} labels={labels} onResolve={onResolve} />
      ))}
      {resolved.length > 0 ? (
        <Pressable
          {...pressA11y("button", { expanded: showResolved })}
          onPress={() => setShowResolved((current) => !current)}
          className="flex-row items-center gap-1.5 py-0.5"
        >
          <Icon name={showResolved ? "caret-up" : "caret-down"} size={11} color={t.neutral[600]} />
          <Text className="font-fig text-11.5" style={{ color: t.neutral[700] }}>
            {labels.resolved}
          </Text>
          <Text className="font-fig text-11.5" style={{ color: t.neutral[700] }}>
            {resolved.length}
          </Text>
        </Pressable>
      ) : null}
      {showResolved ? resolved.map((comment) => <CommentCard key={comment.id} comment={comment} labels={labels} onResolve={onResolve} />) : null}
    </View>
  );
}

function CommentCard({
  comment,
  labels,
  onResolve,
}: {
  comment: CommentView;
  labels: CommentLabels;
  onResolve: (commentId: string, resolved: boolean) => void;
}) {
  const t = useTheme();
  return (
    <View className="gap-1.75 rounded-xl px-3 py-2.75" style={{ backgroundColor: comment.resolved ? t.neutral[100] : t.surface }}>
      <View className="flex-row items-center gap-1.75">
        <Avatar name={comment.author} size={20} />
        <Text className="font-fig-med text-12" style={{ color: t.text }}>
          {comment.authorLabel}
        </Text>
        <Text className="ml-auto font-fig text-10.5" style={{ color: t.neutral[700] }}>
          {comment.when}
        </Text>
      </View>
      <Text className="font-fig text-12.5 leading-[19px]" style={{ color: t.neutral[900] }}>
        {comment.body}
      </Text>
      <Pressable
        {...pressA11y("button", { selected: comment.resolved })}
        onPress={() => onResolve(comment.id, !comment.resolved)}
      >
        <Text className="font-fig text-11.5" style={{ color: comment.resolved ? t.neutral[700] : t.accent[700] }}>
          {comment.resolved ? labels.resolved : labels.resolve}
        </Text>
      </Pressable>
    </View>
  );
}

export interface OutlineEntry {
  id: string;
  text: string;
  level: number;
}

export interface ActivityEntry {
  id: string;
  actor: string;
  text: string;
}

export interface SharedPerson {
  id: string;
  name: string;
  role: string;
  family?: boolean;
}

export interface NoteDetailsPanelProps {
  outlineTitle: string;
  outline: readonly OutlineEntry[];
  activityTitle: string;
  activity: readonly ActivityEntry[];
  activityEmpty: string;
  sharedTitle: string;
  people: readonly SharedPerson[];
  shareLabel: string;
  onShare: () => void;
  versionsLabel?: string;
  onVersions?: () => void;
}

export function NoteDetailsPanel({
  outlineTitle,
  outline,
  activityTitle,
  activity,
  activityEmpty,
  sharedTitle,
  people,
  shareLabel,
  onShare,
  versionsLabel,
  onVersions,
}: NoteDetailsPanelProps) {
  const t = useTheme();
  return (
    <View className="flex-none gap-lg border-l px-lg py-5" style={{ width: SIDE_PANEL_WIDTH, borderColor: t.neutral[300] }}>
      <PanelHeading label={outlineTitle} />
      {outline.length === 0 ? (
        <Text className="font-fig text-12.5" style={{ color: t.neutral[700] }}>
          —
        </Text>
      ) : (
        <View className="gap-1.75">
          {outline.map((heading, index) => (
            <Text
              key={heading.id}
              numberOfLines={1}
              className="font-fig text-12.5"
              style={{ paddingLeft: (heading.level - 1) * 10, color: index === 0 ? t.accent[800] : t.neutral[800] }}
            >
              {heading.text}
            </Text>
          ))}
        </View>
      )}

      <Divider />
      <PanelHeading label={activityTitle} />
      {versionsLabel && onVersions ? <TextLink label={versionsLabel} onPress={onVersions} testID="pane-versions" /> : null}
      <View className="gap-2.75">
        {activity.length === 0 ? (
          <Text className="font-fig text-12" style={{ color: t.neutral[700] }}>
            {activityEmpty}
          </Text>
        ) : null}
        {activity.map((entry) => (
          <View key={entry.id} className="flex-row gap-sm">
            <Avatar name={entry.actor} size={18} />
            <Text className="flex-1 font-fig text-12 leading-[18px]" style={{ color: t.neutral[800] }}>
              {entry.text}
            </Text>
          </View>
        ))}
      </View>

      <Divider />
      <PanelHeading label={sharedTitle} />
      <View className="gap-2.25">
        {people.map((person) => (
          <View key={person.id} className="flex-row items-center gap-sm">
            {person.family ? (
              <View className="h-[20px] w-[20px] items-center justify-center rounded-full" style={{ backgroundColor: t.accent[200] }}>
                <Icon name="users-three" size={11} color={t.accent[800]} />
              </View>
            ) : (
              <Avatar name={person.name} size={20} />
            )}
            <Text className="shrink font-fig text-12.5" style={{ color: t.text }} numberOfLines={1}>
              {person.name}
            </Text>
            <Text className="ml-auto font-fig text-11" style={{ color: t.neutral[700] }}>
              {person.role}
            </Text>
          </View>
        ))}
        <Pressable accessibilityRole="button" accessibilityLabel={shareLabel} onPress={onShare} className="flex-row items-center gap-sm pt-0.5">
          <View className="h-[20px] w-[20px] items-center justify-center rounded-full border border-dashed" style={{ borderColor: t.neutral[400] }}>
            <Icon name="plus" size={10} color={t.neutral[700]} />
          </View>
          <Text className="font-fig text-12.5" style={{ color: t.neutral[700] }}>
            {shareLabel}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function PanelHeading({ label }: { label: string }) {
  const t = useTheme();
  return (
    <Text className="font-fig-semi text-10 uppercase" style={{ letterSpacing: 1, color: t.neutral[700] }}>
      {label}
    </Text>
  );
}
