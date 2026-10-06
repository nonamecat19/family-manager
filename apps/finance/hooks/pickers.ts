import type { Account, GroupNode } from "@fm/api/finance";
import type { OptionSection } from "@fm/ui/finance";

import type { Translate } from "@/components/kit/format.ts";

export function accountSections(t: Translate, shared: readonly Account[], privateOwn: readonly Account[]): OptionSection[] {
  const option = (account: Account) => ({ id: account.id, label: account.name, icon: account.icon, colorStep: account.colorStep });
  return [
    { key: "shared", title: t("accounts.sharedSection"), options: shared.map(option) },
    { key: "private", title: t("accounts.privateOwnSection"), options: privateOwn.map(option) },
  ];
}

export function categorySections(groups: readonly GroupNode[]): OptionSection[] {
  return groups.map((node) => ({
    key: node.group?.id ?? "",
    title: node.group?.name ?? "",
    options: node.categories.map((category, index) => ({ id: category.id, label: category.name, icon: category.icon, colorStep: node.group?.colorStep ?? index })),
  }));
}
