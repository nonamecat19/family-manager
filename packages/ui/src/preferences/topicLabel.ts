import type { UiTranslate } from "../labels.tsx";

export function topicLabel(tLabel: UiTranslate, key: string): string {
  const id = `notifications.topic.${key}`;
  const label = tLabel(id);
  return label === id ? tLabel("notifications.topic.other", { topic: key }) : label;
}
