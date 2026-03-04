import { useRouter } from "expo-router";

import { useShell } from "../../components/shell/context.ts";
import { useSearchPanel } from "../../components/shell/search.ts";
import { Screen } from "@fm/ui/notes-app";
import { SearchPanel } from "@fm/ui/notes";

export default function SearchScreen() {
  const router = useRouter();
  const shell = useShell();
  const search = useSearchPanel({
    onOpenNote: (id) => router.push(`/(app)/note/${id}`),
    onOpenNotebook: (id) => {
      shell.select("notebook", id);
      router.push(`/(app)/notebook/${id}`);
    },
  });

  return (
    <Screen>
      <SearchPanel {...search} />
    </Screen>
  );
}
