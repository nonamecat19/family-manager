import type { NoteListFilters } from "./notes.ts";
import type { RecipeListFilters } from "./recipes.ts";
import type { SuggestionStatus } from "@fm/sdk/capture/v1/capture_pb";
import type { Query, QueryCache, QueryClient } from "@tanstack/react-query";
import {
  periodKey,
  scopeKey,
  type PeriodInput,
  type PeriodWindowOptions,
  type ScopeInput,
} from "./scope.ts";


export interface TransactionFilters {
  scope?: ScopeInput;
  period?: PeriodInput;
  kind?: number;
  memberIds?: readonly string[];
  accountIds?: readonly string[];
  groupIds?: readonly string[];
  categoryIds?: readonly string[];
  query?: string;
  pageSize?: number;
}

export function normalizeTransactionFilters(
  filters: TransactionFilters = {},
  opts: PeriodWindowOptions = {},
) {
  return {
    scope: scopeKey(filters.scope),
    period: filters.period ? periodKey(filters.period, opts) : "",
    kind: filters.kind ?? 0,
    memberIds: sorted(filters.memberIds),
    accountIds: sorted(filters.accountIds),
    groupIds: sorted(filters.groupIds),
    categoryIds: sorted(filters.categoryIds),
    query: (filters.query ?? "").trim().toLowerCase(),
    pageSize: filters.pageSize ?? 0,
  } as const;
}

function sorted(values: readonly string[] | undefined): string[] {
  return values ? [...values].sort() : [];
}

export function normalizeNoteFilters(filters: NoteListFilters = {}) {
  return {
    notebookId: filters.notebookId ?? "",
    starredOnly: filters.starredOnly ?? false,
    includeArchived: filters.includeArchived ?? false,
    archivedOnly: filters.archivedOnly ?? false,
    sharedOnly: filters.sharedOnly ?? false,
    inboxOnly: filters.inboxOnly ?? false,
    sort: filters.sort ?? 0,
    pageSize: filters.pageSize ?? 0,
  } as const;
}

export interface CategoryTreeFilters {
  kind?: number;
  includeArchived?: boolean;
  asOf?: string;
}

export interface BudgetFilters {
  asOf?: string;
  target?: number;
  includeArchived?: boolean;
}

export function sessionScopedKey<T extends readonly unknown[]>(
  baseKey: T,
  sessionGeneration: number,
  familyId: string,
) {
  return ["session", sessionGeneration, "family", familyId, ...baseKey] as const;
}

export interface QueryRetentionPolicy {
  staleTime: number;
  gcTime: number;
  maxInactiveEntries?: number;
  maxPages?: number;
}

const transientRetention: QueryRetentionPolicy = {
  staleTime: 15_000,
  gcTime: 60_000,
  maxInactiveEntries: 30,
};

export function queryRetentionPolicy(queryKey: readonly unknown[]): QueryRetentionPolicy {
  const key = domainQueryKey(queryKey);
  if (key[0] === "notes" && key[1] === "search") return { ...transientRetention, maxInactiveEntries: 20 };
  if (key[0] === "finance" && key[1] === "transactions" && key[2] === "feed") {
    return { ...transientRetention, maxPages: 10 };
  }
  if (key[0] === "finance" && key[1] === "transactions" && key[2] === "list") return { ...transientRetention };
  if (key[0] === "recipes" && (key[1] === "list" || key[1] === "listPages")) {
    return {
      staleTime: 60_000,
      gcTime: 120_000,
      maxInactiveEntries: 30,
      ...(key[1] === "listPages" ? { maxPages: 10 } : {}),
    };
  }
  return { staleTime: 30_000, gcTime: 5 * 60_000 };
}

function domainQueryKey(queryKey: readonly unknown[]) {
  return queryKey[0] === "session" ? queryKey.slice(4) : queryKey;
}

function retentionBucket(queryKey: readonly unknown[]): string | undefined {
  const key = domainQueryKey(queryKey);
  const scopePrefix = queryKey[0] === "session" ? JSON.stringify(queryKey.slice(0, 4)) : "raw";
  if (key[0] === "notes" && key[1] === "search") return `${scopePrefix}:notes-search`;
  if (key[0] === "finance" && key[1] === "transactions" && (key[2] === "list" || key[2] === "feed")) {
    return `${scopePrefix}:finance-transactions-${String(key[2])}`;
  }
  if (key[0] === "recipes" && (key[1] === "list" || key[1] === "listPages")) {
    return `${scopePrefix}:recipes-${String(key[1])}`;
  }
  return undefined;
}

export function trimInactiveQueryEntries(queryCache: QueryCache, query: Query, preserveQuery = false) {
  const policy = queryRetentionPolicy(query.queryKey);
  const bucket = retentionBucket(query.queryKey);
  if (!bucket || policy.maxInactiveEntries === undefined) return;

  const entries = queryCache.findAll({ predicate: (candidate) => retentionBucket(candidate.queryKey) === bucket });
  let excess = entries.length - policy.maxInactiveEntries;
  if (excess <= 0) return;

  for (const entry of entries) {
    if (excess <= 0) break;
    if (preserveQuery && entry === query) continue;
    if (entry.getObserversCount() > 0) continue;
    queryCache.remove(entry);
    excess -= 1;
  }
}

function applyQueryRetentionPolicy(query: Query) {
  const { gcTime, maxPages } = queryRetentionPolicy(query.queryKey);
  query.setOptions({
    ...query.options,
    gcTime,
    ...(maxPages === undefined ? {} : { maxPages }),
  });
}

export function installQueryCacheRetention(queryCache: QueryCache) {
  return queryCache.subscribe((event) => {
    if (event.type === "added") {
      applyQueryRetentionPolicy(event.query);
      trimInactiveQueryEntries(queryCache, event.query, true);
    }
    if (event.type === "observerRemoved") trimInactiveQueryEntries(queryCache, event.query);
  });
}

export function applyQueryRetentionDefaults(queryClient: QueryClient) {
  for (const queryKey of [
    ["notes", "search"],
    ["finance", "transactions", "list"],
    ["finance", "transactions", "feed"],
    ["recipes", "list"],
    ["recipes", "listPages"],
  ]) {
    const { staleTime, gcTime, maxPages } = queryRetentionPolicy(queryKey);
    queryClient.setQueryDefaults(queryKey, { staleTime, gcTime, ...(maxPages === undefined ? {} : { maxPages }) });
  }
}

export const queryKeys = {
  auth: ["auth"] as const,
  identities: () => ["auth", "identities"] as const,

  family: ["family"] as const,
  familyDetail: () => ["family", "detail"] as const,
  userSettings: () => ["family", "userSettings"] as const,
  members: () => ["family", "members"] as const,
  invitations: () => ["family", "invitations"] as const,

  recipes: ["recipes"] as const,
  recipeCategories: () => ["recipes", "categories"] as const,
  recipeSubcategories: (categoryId: string) => ["recipes", "categories", categoryId, "subcategories"] as const,
  recipesList: (filters: RecipeListFilters) => [
    "recipes",
    "list",
    { ...filters, pageSize: filters.pageSize ?? 100 },
  ] as const,
  recipePagesList: (filters: RecipeListFilters) => [
    "recipes",
    "listPages",
    { ...filters, pageSize: filters.pageSize ?? 30 },
  ] as const,
  recipe: (id: string) => ["recipes", "detail", id] as const,
  favoriteRecipes: () => ["recipes", "favorites"] as const,
  recipeComments: (recipeId: string) => ["recipes", "comments", recipeId] as const,
  mealPlan: (fromDate: string, toDate: string) => ["recipes", "mealPlan", fromDate, toDate] as const,
  totalIngredients: (fromDate: string, toDate: string) =>
    ["recipes", "totalIngredients", fromDate, toDate] as const,
  sumIngredients: (items: readonly { recipeId: string; servings: number }[]) =>
    ["recipes", "sumIngredients", items] as const,


  notes: ["notes"] as const,
  notesList: (filters: NoteListFilters = {}) => ["notes", "list", normalizeNoteFilters(filters)] as const,
  note: (id: string) => ["notes", "detail", id] as const,
  notebooks: (includeArchived = false) => ["notes", "notebooks", includeArchived] as const,
  noteSearch: (query: string, facet = 0) =>
    ["notes", "search", query.trim().toLowerCase(), facet] as const,
  noteShares: (id: string, kind: "note" | "notebook" = "note") => ["notes", "shares", kind, id] as const,
  noteComments: (id: string, includeResolved = false) =>
    ["notes", "comments", id, includeResolved] as const,
  noteActivity: (id: string) => ["notes", "activity", id] as const,
  noteAttachments: (id: string) => ["notes", "attachments", id] as const,
  sharedWithMe: () => ["notes", "sharedWithMe"] as const,
  noteTrash: () => ["notes", "trash"] as const,
  noteVersions: (id: string) => ["notes", "versions", id] as const,
  noteVersion: (id: string, versionId: string) => ["notes", "version", id, versionId] as const,


  finance: ["finance"] as const,

  financeSettings: () => ["finance", "settings"] as const,
  financeOverviewRoot: ["finance", "overview"] as const,
  financeOverview: (period: PeriodInput) => ["finance", "overview", periodKey(period)] as const,
  financeMembers: (includePending = false) => ["finance", "members", includePending] as const,

  financeAccounts: ["finance", "accounts"] as const,
  financeAccountsList: (includeArchived = false) =>
    ["finance", "accounts", "list", includeArchived] as const,
  financeAccount: (accountId: string) => ["finance", "accounts", "detail", accountId] as const,

  financeCategories: ["finance", "categories"] as const,
  financeCategoryTree: (filters: CategoryTreeFilters = {}) =>
    [
      "finance",
      "categories",
      "tree",
      { kind: filters.kind ?? 0, includeArchived: filters.includeArchived ?? false, asOf: filters.asOf ?? "" },
    ] as const,

  financeTransactions: ["finance", "transactions"] as const,
  financeTransactionsList: (filters: TransactionFilters = {}) =>
    ["finance", "transactions", "list", normalizeTransactionFilters(filters)] as const,
  financeTransactionFeed: (filters: TransactionFilters = {}) =>
    ["finance", "transactions", "feed", normalizeTransactionFilters(filters)] as const,
  financeTransaction: (transactionId: string) =>
    ["finance", "transactions", "detail", transactionId] as const,

  financeTemplates: ["finance", "templates"] as const,
  financeTemplatesList: (ownerUserId = "") => ["finance", "templates", "list", ownerUserId] as const,

  financeBudgets: ["finance", "budgets"] as const,
  financeBudgetsList: (filters: BudgetFilters = {}) =>
    [
      "finance",
      "budgets",
      "list",
      { asOf: filters.asOf ?? "", target: filters.target ?? 0, includeArchived: filters.includeArchived ?? false },
    ] as const,

  financeAnalytics: ["finance", "analytics"] as const,
  financeHomeSummary: (scope: ScopeInput, period: PeriodInput, kind = 0) =>
    ["finance", "analytics", "home", scopeKey(scope), periodKey(period), kind] as const,
  financeGroupBreakdown: (groupId: string, scope: ScopeInput, period: PeriodInput, kind = 0) =>
    ["finance", "analytics", "group", groupId, scopeKey(scope), periodKey(period), kind] as const,
  financeMemberBreakdown: (period: PeriodInput, kind = 0) =>
    ["finance", "analytics", "members", periodKey(period), kind] as const,
  financeSpendingSeries: (params: {
    granularity: string;
    bucketCount: number;
    kind?: number;
    stackedBy?: number;
    scope?: ScopeInput;
  }) =>
    [
      "finance",
      "analytics",
      "series",
      {
        granularity: params.granularity,
        bucketCount: params.bucketCount,
        kind: params.kind ?? 0,
        stackedBy: params.stackedBy ?? 0,
        scope: scopeKey(params.scope),
      },
    ] as const,
  financeInsights: (period: PeriodInput, limit = 0) =>
    ["finance", "analytics", "insights", periodKey(period), limit] as const,

  financeRecurring: ["finance", "recurring"] as const,
  financeRecurringList: (includeInactive = false, asOf = "") =>
    ["finance", "recurring", "list", includeInactive, asOf] as const,

  financeInvestments: ["finance", "investments"] as const,
  financeInvestmentsList: (includeArchived = false) =>
    ["finance", "investments", "list", includeArchived] as const,

  financeInstallments: ["finance", "installments"] as const,
  financeInstallmentsList: (includeClosed = false) =>
    ["finance", "installments", "list", includeClosed] as const,

  financeSubscriptions: ["finance", "subscriptions"] as const,
  financeSubscriptionsList: (includeInactive = false) =>
    ["finance", "subscriptions", "list", includeInactive] as const,

  financeReminders: ["finance", "reminders"] as const,
  financeRemindersList: (includeDisabled = false) =>
    ["finance", "reminders", "list", includeDisabled] as const,

  financeWidgets: ["finance", "widgets"] as const,
  financeWidgetsList: () => ["finance", "widgets", "list"] as const,
  financeWidgetData: (widgetIds: readonly string[] = []) =>
    ["finance", "widgets", "data", [...widgetIds].sort()] as const,

  notifications: ["notifications"] as const,
  notificationPreferences: () => ["notifications", "preferences"] as const,

  capture: ["capture"] as const,
  captureSuggestions: (status: SuggestionStatus) => ["capture", "suggestions", status] as const,
  capturePendingCount: () => ["capture", "pendingCount"] as const,
  captureSettings: () => ["capture", "settings"] as const,
  captureNotifications: () => ["capture", "notifications"] as const,

  tasks: ["tasks"] as const,
  tasksList: (filters: TaskListFilters = {}) => ["tasks", "list", normalizeTaskFilters(filters)] as const,
  task: (id: string) => ["tasks", "detail", id] as const,
  tasksById: (ids: readonly string[]) => ["tasks", "byId", ...ids] as const,
  birthdaysList: (filters: BirthdayListFilters = {}) => ["tasks", "birthdays", "list", normalizeBirthdayFilters(filters)] as const,
  birthday: (id: string) => ["tasks", "birthdays", "detail", id] as const,
  taskSettings: (filters: TaskSettingsFilters = {}) => ["tasks", "settings", normalizeTaskSettingsFilters(filters)] as const,
} as const;

export interface TaskListFilters {
  scope?: ScopeInput;
  filter?: "mine" | "all" | "done";
  pageSize?: number;
}

export interface BirthdayListFilters {
  pageSize?: number;
}

export interface TaskSettingsFilters {
  includeGoogle?: boolean;
}

export function normalizeTaskPageSize(pageSize?: number): number {
  if (pageSize === undefined || !Number.isFinite(pageSize) || pageSize <= 0) return 30;
  return Math.min(100, Math.max(1, Math.floor(pageSize)));
}

function normalizeTaskFilters(filters: TaskListFilters = {}) {
  return {
    scope: scopeKey(filters.scope),
    filter: filters.filter ?? "mine",
    pageSize: normalizeTaskPageSize(filters.pageSize),
  } as const;
}

function normalizeBirthdayFilters(filters: BirthdayListFilters = {}) {
  return {
    pageSize: filters.pageSize ?? 0,
  } as const;
}

function normalizeTaskSettingsFilters(filters: TaskSettingsFilters = {}) {
  return {
    includeGoogle: filters.includeGoogle ?? false,
  } as const;
}
