import { toErrorText, useCreateNote } from "@fm/api";
import { ErrorText, Screen, ScreenHeader, ScrollBody, SettingsLinkRow } from "@fm/ui/notes-app";
import { useRouter } from "expo-router";

import { makeBlock } from "../../components/editor/blocks.ts";
import { useI18n } from "../../components/i18n/index.ts";
import { TEMPLATES, templateLines } from "../../components/templates/templates.ts";

export default function TemplatesScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const create = useCreateNote();

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("templates.title")} onBack={() => router.back()} backLabel={t("common.back")} />
        {create.error ? <ErrorText>{toErrorText(create.error, t("templates.failed"))}</ErrorText> : null}
        {TEMPLATES.map((template) => (
          <SettingsLinkRow
            key={template.id}
            label={t(template.title)}
            onPress={() => {
              if (create.isPending) return;
              create.mutate(
                { title: t(template.title), blocks: templateLines(template, t).map(makeBlock) },
                { onSuccess: (note) => note && router.replace(`/(app)/note/${note.id}`) },
              );
            }}
          />
        ))}
      </ScrollBody>
    </Screen>
  );
}
