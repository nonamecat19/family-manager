# Component inventory

Taken on 2026-12-07 for brief [0011](../briefs/0011-unified-design-system.md), unit d02. Visual rules are in [principles.md](principles.md).

The app lists are every `component` finding of `just ui-boundary`. Line numbers are those of the day the inventory was taken.

| target | meaning |
|---|---|
| existing | stays in `@fm/ui` under the new API |
| merged | replaced by one library component or variant shared with other duplicates |
| new | a component or primitive the library does not have yet |
| domain block | moves to a domain subpath such as `@fm/ui/finance` |
| renderless | stays in the app under `providers/` and draws only `@fm/ui` elements |
| screen internal | disappears into the route's default export |
| widget renderer | moves to `@fm/widgets`; shares tokens, not components |

## Totals

| app | components | merged | new | domain block | renderless | screen internal | widget renderer |
|---|---|---|---|---|---|---|---|
| finance | 92 | 35 | 6 | 48 | 2 | 0 | 1 |
| home | 3 | 1 | 2 | 0 | 0 | 0 | 0 |
| notes | 49 | 22 | 5 | 19 | 2 | 0 | 1 |
| recipes | 17 | 3 | 0 | 10 | 3 | 0 | 1 |
| tasks | 16 | 4 | 0 | 7 | 2 | 2 | 1 |

## `@fm/ui` today

| module | export | target | becomes | unit |
|---|---|---|---|---|
| `primitives.tsx` | `Screen` | existing | Screen | d12 |
| `primitives.tsx` | `Divider` | existing | Divider | d12 |
| `primitives.tsx` | `Row` | merged | Inline or ListRow | d12, d18 |
| `primitives.tsx` | `Display` | merged | Heading role | d13 |
| `primitives.tsx` | `Heading` | existing | Heading | d13 |
| `primitives.tsx` | `Title` | merged | Text role | d13 |
| `primitives.tsx` | `Body` | merged | Text role | d13 |
| `primitives.tsx` | `Muted` | merged | Text role | d13 |
| `primitives.tsx` | `Caption` | merged | Text role | d13 |
| `primitives.tsx` | `Kicker` | merged | Text role | d13 |
| `primitives.tsx` | `TextLink` | merged | Link | d13 |
| `primitives.tsx` | `Button` | existing | Button | d14 |
| `primitives.tsx` | `InlineAction` | merged | Button inline variant | d14 |
| `primitives.tsx` | `Field` | merged | TextField and FormField | d15 |
| `primitives.tsx` | `Card` | existing | Card | d18 |
| `primitives.tsx` | `CardHeader` | existing | Card header | d18 |
| `primitives.tsx` | `Avatar` | existing | Avatar | d18 |
| `primitives.tsx` | `Badge` | existing | Badge | d18 |
| `primitives.tsx` | `Loading` | existing | Loading | d18 |
| `primitives.tsx` | `EmptyState` | existing | EmptyState | d18 |
| `controls.tsx` | `PrimaryButton` | merged | Button | d14 |
| `controls.tsx` | `OutlineButton` | merged | Button | d14 |
| `controls.tsx` | `DashedButton` | merged | Button | d14 |
| `controls.tsx` | `RoundButton` | merged | Button or IconButton | d14 |
| `controls.tsx` | `IconButton` | existing | IconButton | d14 |
| `controls.tsx` | `Fab` | existing | Fab | d14 |
| `controls.tsx` | `Chip` | existing | Chip | d14 |
| `controls.tsx` | `Tag` | merged | Badge | d18 |
| `controls.tsx` | `SegTabs` | existing | SegTabs | d14 |
| `controls.tsx` | `Stepper` | existing | Stepper | d15 |
| `controls.tsx` | `StarPicker` | domain block | @fm/ui/recipes rating | d30 |
| `controls.tsx` | `RatingMark` | domain block | @fm/ui/recipes rating | d30 |
| `chrome.tsx` | `PillButton` | merged | Button | d14 |
| `chrome.tsx` | `DangerLink` | merged | Button danger link variant | d14 |
| `chrome.tsx` | `ErrorText` | merged | FormField error | d15 |
| `chrome.tsx` | `ScreenHeader` | existing | ScreenHeader | d21 |
| `chrome.tsx` | `ScrollBody` | merged | ScrollArea | d12 |
| `chrome.tsx` | `GateMessage` | merged | ErrorState | d18 |
| `chrome.tsx` | `BootSplash` | existing | BootSplash | d21 |
| `chrome.tsx` | `StatTile` | merged | Stat | d18 |
| `chrome.tsx` | `tabIcon`, `useTabScreenOptions` | merged | adaptive app shell | d19 |
| `surfaces.tsx` | `Sheet` | existing | Sheet | d17 |
| `surfaces.tsx` | `Panel` | merged | Card | d18 |
| `surfaces.tsx` | `NutritionStrip` | domain block | @fm/ui/recipes nutrition | d30 |
| `PieChart.tsx` | `PieChart` | merged | Donut chart | d20 |
| `icons.tsx` | `Icon`, `CheckIcon`, `ClockIcon`, `HeartIcon`, `SearchIcon`, `StarIcon` | existing | one icon registry | d06 |
| `settings.tsx` | `SettingsSection`, `SettingsGroup`, `SettingsChoiceRow`, `SettingsToggleRow`, `SettingsLinkRow` | existing | settings rows | d21 |
| `preferences.tsx` | `LanguageSection`, `LinkSection`, `TelegramSection`, `ApproveDeviceForm`, `NotificationsSection` | existing | preference blocks | d21 |
| `family/FamilyManagement.tsx` | `FamilyNameCard`, `FamilyMembersCard`, `FamilyInvitationsCard`, `LeaveFamilyCard` | existing | family blocks | d21 |
| `ErrorBoundary.tsx` | `ErrorBoundary` | existing | ErrorBoundary | d21 |
| `theme.tsx, labels.tsx` | `ThemeProvider`, `UiLabelsProvider` | existing | providers | d05, d35 |

## finance

| component | file | target | becomes | unit |
|---|---|---|---|---|
| `Gate` | `app/(app)/_layout.tsx:27` | renderless | providers/ gate drawing GateMessage and BootSplash | d26 |
| `CaptureSuggestionCard` | `app/(app)/capture/index.tsx:198` | domain block | @fm/ui/finance SuggestionRow | d22 |
| `ErrorPane` | `app/(app)/categories.tsx:238` | merged | ErrorState | d18 |
| `GranularityStrip` | `app/(app)/charts.tsx:169` | merged | SegTabs | d14 |
| `MemberCard` | `app/(app)/household.tsx:351` | domain block | @fm/ui/finance MemberCard | d23 |
| `Count` | `app/(app)/household.tsx:417` | merged | Stat | d18 |
| `ProgressBar` | `app/(app)/installments.tsx:60` | merged | Progress | d18 |
| `row` | `app/(app)/installments.tsx:90` | merged | ListRow inside an @fm/ui/finance installment row | d23 |
| `NewInstallmentSheet` | `app/(app)/installments.tsx:180` | domain block | @fm/ui/finance InstallmentForm on Sheet | d23 |
| `InstallmentSheet` | `app/(app)/installments.tsx:335` | domain block | @fm/ui/finance InstallmentDetail on Sheet | d23 |
| `KindChips` | `app/(app)/investments.tsx:175` | merged | Chip group | d14 |
| `NewInvestmentSheet` | `app/(app)/investments.tsx:191` | domain block | @fm/ui/finance InvestmentForm on Sheet | d23 |
| `InvestmentSheet` | `app/(app)/investments.tsx:235` | domain block | @fm/ui/finance InvestmentDetail on Sheet | d23 |
| `MonthButton` | `app/(app)/members/spending.tsx:151` | merged | IconButton inside a period stepper | d14 |
| `SplitCard` | `app/(app)/members/spending.tsx:166` | domain block | @fm/ui/finance SplitCard | d23 |
| `InsightCard` | `app/(app)/members/spending.tsx:218` | domain block | @fm/ui/finance InsightCard | d23 |
| `InviteAction` | `app/(app)/onboarding.tsx:208` | merged | Button | d14 |
| `StepDots` | `app/(app)/onboarding.tsx:225` | new | StepDots | d18 |
| `row` | `app/(app)/recurring.tsx:60` | merged | ListRow inside an @fm/ui/finance recurring row | d23 |
| `NewRecurringSheet` | `app/(app)/recurring.tsx:189` | domain block | @fm/ui/finance RecurringForm on Sheet | d23 |
| `NewReminderSheet` | `app/(app)/reminders.tsx:116` | domain block | @fm/ui/finance ReminderForm on Sheet | d23 |
| `row` | `app/(app)/subscriptions.tsx:86` | merged | ListRow inside an @fm/ui/finance subscription row | d23 |
| `NewSubscriptionSheet` | `app/(app)/subscriptions.tsx:174` | domain block | @fm/ui/finance SubscriptionForm on Sheet | d23 |
| `SubscriptionSheet` | `app/(app)/subscriptions.tsx:360` | domain block | @fm/ui/finance SubscriptionDetail on Sheet | d23 |
| `TemplateSheet` | `app/(app)/templates.tsx:128` | domain block | @fm/ui/finance TemplateForm on Sheet | d23 |
| `Feed` | `app/(app)/transactions.tsx:374` | merged | SectionList | d18 |
| `Failure` | `app/(app)/widgets.tsx:95` | merged | ErrorState | d18 |
| `TelegramLogin` | `app/(auth)/login.tsx:109` | merged | shared sign-in block | d21 |
| `ApiGate` | `app/_layout.tsx:89` | renderless | providers/ session gate drawing BootSplash | d26 |
| `CapturedRow` | `components/capture/CapturedRow.tsx:15` | domain block | @fm/ui/finance CapturedRow | d22 |
| `ConfirmSheet` | `components/capture/ConfirmSheet.tsx:32` | domain block | @fm/ui/finance ConfirmSheet | d22 |
| `SuggestionRow` | `components/capture/SuggestionRow.tsx:17` | domain block | @fm/ui/finance SuggestionRow | d22 |
| `LoadError` | `components/kit/LoadError.tsx:6` | merged | ErrorState | d18 |
| `DonutChart` | `components/kit/charts.tsx:25` | merged | Donut chart, replacing PieChart | d20 |
| `StackedBarSeries` | `components/kit/charts.tsx:109` | new | StackedBars chart | d20 |
| `ChartLegend` | `components/kit/charts.tsx:175` | new | ChartLegend | d20 |
| `SplitBar` | `components/kit/charts.tsx:212` | new | SplitBar | d20 |
| `BudgetBar` | `components/kit/charts.tsx:247` | merged | BudgetBar chart over Progress | d20 |
| `CategoryIconGrid` | `components/kit/grid.tsx:24` | domain block | @fm/ui/finance CategoryIconGrid | d23 |
| `SegmentedTabs` | `components/kit/tabs.tsx:27` | merged | SegTabs | d14 |
| `PeriodTabs` | `components/kit/tabs.tsx:53` | merged | SegTabs | d14 |
| `PeriodStepper` | `components/kit/tabs.tsx:96` | domain block | @fm/ui/finance PeriodStepper | d23 |
| `MonthStepper` | `components/kit/tabs.tsx:139` | domain block | @fm/ui/finance MonthStepper | d23 |
| `ScopeSwitcher` | `components/kit/tabs.tsx:179` | merged | Menu | d14 |
| `ScopePill` | `components/kit/tabs.tsx:244` | merged | Chip | d14 |
| `ListSection` | `components/kit/ui.tsx:21` | merged | List section with header and Card | d18 |
| `Row` | `components/kit/ui.tsx:52` | merged | ListRow | d18 |
| `MoneyText` | `components/kit/ui.tsx:135` | new | Money text primitive | d13 |
| `IconCircle` | `components/kit/ui.tsx:162` | new | IconBubble | d18 |
| `AmountChip` | `components/kit/ui.tsx:190` | merged | Chip | d14 |
| `Fab` | `components/kit/ui.tsx:221` | merged | Fab | d14 |
| `Stat` | `components/kit/ui.tsx:235` | merged | Stat | d18 |
| `Card` | `components/kit/ui.tsx:253` | merged | Card | d18 |
| `ScrollSheet` | `components/kit/ui.tsx:289` | merged | Sheet | d17 |
| `AccountRow` | `components/screens/accounts/AccountRow.tsx:27` | domain block | @fm/ui/finance AccountRow | d22 |
| `HiddenPrivateRow` | `components/screens/accounts/AccountRow.tsx:65` | domain block | @fm/ui/finance AccountRow private variant | d22 |
| `NewAccountSheet` | `components/screens/accounts/NewAccountSheet.tsx:15` | domain block | @fm/ui/finance AccountForm on Sheet | d22 |
| `TransferSheet` | `components/screens/accounts/TransferSheet.tsx:22` | domain block | @fm/ui/finance TransferForm on Sheet | d22 |
| `AccountPicker` | `components/screens/accounts/TransferSheet.tsx:112` | domain block | @fm/ui/finance AccountPicker | d22 |
| `AmountRow` | `components/screens/add-transaction/AmountRow.tsx:12` | domain block | @fm/ui/finance AmountRow over AmountField | d22 |
| `DateStrip` | `components/screens/add-transaction/DateStrip.tsx:16` | domain block | @fm/ui/finance DateStrip | d22 |
| `PickerField` | `components/screens/add-transaction/PickerField.tsx:12` | merged | Select | d15 |
| `TemplateStrip` | `components/screens/add-transaction/TemplateStrip.tsx:19` | domain block | @fm/ui/finance TemplateStrip | d22 |
| `MemberSheet` | `components/screens/add-transaction/pickers.tsx:24` | domain block | @fm/ui/finance member picker | d22 |
| `AccountSheet` | `components/screens/add-transaction/pickers.tsx:57` | domain block | @fm/ui/finance account picker | d22 |
| `CategorySheet` | `components/screens/add-transaction/pickers.tsx:113` | domain block | @fm/ui/finance category picker | d22 |
| `DateSheet` | `components/screens/add-transaction/pickers.tsx:158` | merged | date picker | d16 |
| `CategoryEditSheet` | `components/screens/categories/CategoryEditSheet.tsx:24` | domain block | @fm/ui/finance CategoryForm on Sheet | d23 |
| `DashedAction` | `components/screens/categories/DashedAction.tsx:11` | merged | Button dashed variant | d14 |
| `GroupCard` | `components/screens/categories/GroupCard.tsx:22` | domain block | @fm/ui/finance GroupCard | d23 |
| `GroupEditSheet` | `components/screens/categories/GroupEditSheet.tsx:54` | domain block | @fm/ui/finance GroupForm on Sheet | d23 |
| `NameSheet` | `components/screens/categories/NameSheet.tsx:17` | merged | Sheet with TextField | d17 |
| `HomeGroupCard` | `components/screens/home/groupCard.tsx:18` | domain block | @fm/ui/finance HomeGroupCard | d23 |
| `PrivacySheet` | `components/screens/settings/sheets.tsx:8` | merged | Sheet with settings rows | d17 |
| `PinSheet` | `components/screens/settings/sheets.tsx:40` | merged | Sheet with settings rows | d17 |
| `DataSheet` | `components/screens/settings/sheets.tsx:61` | merged | Sheet with settings rows | d17 |
| `AdvancedSheet` | `components/screens/settings/sheets.tsx:89` | merged | Sheet with settings rows | d17 |
| `FilterSheet` | `components/screens/transactions/FilterSheet.tsx:27` | domain block | @fm/ui/finance FilterSheet | d22 |
| `TransactionRow` | `components/screens/transactions/TransactionRow.tsx:22` | domain block | @fm/ui/finance TransactionRow | d22 |
| `WidgetFrame` | `components/screens/widgets/gallery.tsx:8` | domain block | @fm/ui/finance widget gallery | d23 |
| `GalleryItem` | `components/screens/widgets/gallery.tsx:24` | domain block | @fm/ui/finance widget gallery | d23 |
| `WidgetAmount` | `components/screens/widgets/gallery.tsx:54` | domain block | @fm/ui/finance widget gallery | d23 |
| `EmptyLine` | `components/screens/widgets/previews.tsx:19` | domain block | @fm/ui/finance widget previews | d23 |
| `QuickAddPreview` | `components/screens/widgets/previews.tsx:23` | domain block | @fm/ui/finance widget previews | d23 |
| `Dash` | `components/screens/widgets/previews.tsx:59` | domain block | @fm/ui/finance widget previews | d23 |
| `TemplateCell` | `components/screens/widgets/previews.tsx:63` | domain block | @fm/ui/finance widget previews | d23 |
| `MonthPreview` | `components/screens/widgets/previews.tsx:101` | domain block | @fm/ui/finance widget previews | d23 |
| `CategoryPreview` | `components/screens/widgets/previews.tsx:131` | domain block | @fm/ui/finance widget previews | d23 |
| `BudgetsAndFamilyPreview` | `components/screens/widgets/previews.tsx:152` | domain block | @fm/ui/finance widget previews | d23 |
| `RecentPreview` | `components/screens/widgets/previews.tsx:197` | domain block | @fm/ui/finance widget previews | d23 |
| `AccountsPreview` | `components/screens/widgets/previews.tsx:221` | domain block | @fm/ui/finance widget previews | d23 |
| `renderFinanceWidget` | `components/widgets/android.tsx:94` | widget renderer | @fm/widgets | d37 |

## home

| component | file | target | becomes | unit |
|---|---|---|---|---|
| `ColorPicker` | `components/ColorPicker.tsx:13` | new | ColorPicker | d16 |
| `ControllerCard` | `components/ControllerCard.tsx:20` | new | shared ControllerCard | d34 |
| `ColorChoice` | `components/ControllerCard.tsx:146` | merged | ColorPicker swatch | d16 |

## notes

| component | file | target | becomes | unit |
|---|---|---|---|---|
| `Gate` | `app/(app)/_layout.tsx:153` | renderless | providers/ gate drawing GateMessage | d29 |
| `Shell` | `app/(app)/_layout.tsx:193` | merged | adaptive app shell | d19 |
| `DesktopShell` | `app/(app)/_layout.tsx:279` | merged | adaptive app shell | d19 |
| `RailSidebar` | `app/(app)/_layout.tsx:292` | merged | adaptive app shell sidebar | d19 |
| `RailRow` | `app/(app)/_layout.tsx:563` | merged | adaptive app shell sidebar item | d19 |
| `MiniButton` | `app/(app)/_layout.tsx:620` | merged | IconButton | d14 |
| `ActionSheet` | `app/(app)/_layout.tsx:656` | merged | Menu on Sheet | d17 |
| `NotebookDialog` | `app/(app)/_layout.tsx:731` | merged | Sheet dialog form | d17 |
| `NoteListPane` | `app/(app)/_layout.tsx:811` | domain block | @fm/ui/notes note list | d27 |
| `SortButton` | `app/(app)/_layout.tsx:872` | merged | Button | d14 |
| `SortSheet` | `app/(app)/_layout.tsx:888` | merged | Menu on Sheet | d17 |
| `NoteListBody` | `app/(app)/_layout.tsx:940` | domain block | @fm/ui/notes note list | d27 |
| `CardRow` | `app/(app)/_layout.tsx:1032` | domain block | @fm/ui/notes note row, card density | d27 |
| `DenseRow` | `app/(app)/_layout.tsx:1100` | domain block | @fm/ui/notes note row, dense density | d27 |
| `MobileTabs` | `app/(app)/_layout.tsx:1140` | merged | adaptive app shell tabs | d19 |
| `MobileListHeader` | `app/(app)/_layout.tsx:1170` | merged | ScreenHeader | d21 |
| `CaptureFab` | `app/(app)/_layout.tsx:1217` | merged | Fab | d14 |
| `NoteMeta` | `app/(app)/note/[id].tsx:448` | domain block | @fm/ui/notes note meta | d27 |
| `SaveState` | `app/(app)/note/[id].tsx:462` | domain block | @fm/ui/notes save state | d27 |
| `ConflictBanner` | `app/(app)/note/[id].tsx:484` | domain block | @fm/ui/notes conflict banner | d27 |
| `CommentsColumn` | `app/(app)/note/[id].tsx:511` | domain block | @fm/ui/notes comments | d27 |
| `CommentThread` | `app/(app)/note/[id].tsx:586` | domain block | @fm/ui/notes comments | d27 |
| `CommentCard` | `app/(app)/note/[id].tsx:630` | domain block | @fm/ui/notes comments | d27 |
| `StackedComments` | `app/(app)/note/[id].tsx:661` | domain block | @fm/ui/notes comments | d27 |
| `EditorRail` | `app/(app)/note/[id].tsx:717` | domain block | @fm/ui/notes editor side panel | d27 |
| `RailHeading` | `app/(app)/note/[id].tsx:815` | merged | section heading | d13 |
| `TelegramLogin` | `app/(auth)/login.tsx:106` | merged | shared sign-in block | d21 |
| `ApiGate` | `app/_layout.tsx:88` | renderless | providers/ session gate drawing Loading | d29 |
| `BlockBar` | `components/editor/BlockBar.tsx:34` | domain block | @fm/ui/notes BlockEditor toolbar | d27 |
| `Separator` | `components/editor/BlockBar.tsx:93` | merged | Divider | d12 |
| `BarButton` | `components/editor/BlockBar.tsx:98` | merged | IconButton | d14 |
| `BlockEditor` | `components/editor/BlockEditor.tsx:40` | domain block | @fm/ui/notes BlockEditor | d27 |
| `wrap` | `components/editor/BlockEditor.tsx:196` | domain block | @fm/ui/notes BlockEditor block wrapper | d27 |
| `BlockGutter` | `components/editor/BlockEditor.tsx:317` | domain block | @fm/ui/notes BlockEditor gutter | d27 |
| `GutterButton` | `components/editor/BlockEditor.tsx:335` | merged | IconButton | d14 |
| `AvatarStack` | `components/kit/ui.tsx:5` | new | AvatarStack | d18 |
| `Rail` | `components/kit/ui.tsx:47` | merged | adaptive app shell rail | d19 |
| `Pane` | `components/kit/ui.tsx:55` | merged | adaptive app shell pane | d19 |
| `Kbd` | `components/kit/ui.tsx:69` | new | shortcut hint | d19 |
| `CaptureSheet` | `components/offline/CaptureSheet.tsx:19` | domain block | @fm/ui/notes capture sheet | d27 |
| `FacetPill` | `components/palette.tsx:19` | merged | Chip | d14 |
| `Palette` | `components/palette.tsx:52` | new | command palette | d19 |
| `FooterHint` | `components/palette.tsx:238` | new | shortcut hint | d19 |
| `HitRow` | `components/palette.tsx:247` | merged | ListRow in the command palette | d19 |
| `Highlighted` | `components/palette.tsx:290` | new | Highlight text primitive | d13 |
| `ShareSheet` | `components/share.tsx:34` | domain block | @fm/ui/notes share sheet | d27 |
| `ShareRow` | `components/share.tsx:149` | domain block | @fm/ui/notes share row | d27 |
| `PermissionToggle` | `components/share.tsx:207` | merged | SegTabs | d14 |
| `renderNotesWidget` | `components/widgets/android.tsx:31` | widget renderer | @fm/widgets | d37 |

## recipes

| component | file | target | becomes | unit |
|---|---|---|---|---|
| `Gate` | `app/(app)/_layout.tsx:17` | renderless | providers/ gate drawing GateMessage | d31 |
| `StepTimer` | `app/(app)/cook/[id].tsx:95` | domain block | @fm/ui/recipes StepTimer view | d30 |
| `FavoriteCard` | `app/(app)/favorites.tsx:46` | domain block | @fm/ui/recipes RecipeCard | d30 |
| `CategoryCard` | `app/(app)/index.tsx:141` | domain block | @fm/ui/recipes CategoryCard | d30 |
| `TopRatedCard` | `app/(app)/index.tsx:179` | domain block | @fm/ui/recipes RecipeCard | d30 |
| `BasketTab` | `app/(app)/meal-plan.tsx:61` | domain block | @fm/ui/recipes meal plan | d30 |
| `BasketRow` | `app/(app)/meal-plan.tsx:117` | domain block | @fm/ui/recipes BasketRow | d30 |
| `WeekTab` | `app/(app)/meal-plan.tsx:152` | domain block | @fm/ui/recipes meal plan | d30 |
| `RecipeEditForm` | `app/(app)/recipe-edit/[id].tsx:27` | domain block | @fm/ui/recipes ingredient and step editors | d30 |
| `Placeholder` | `app/(app)/recipe-edit/[id].tsx:430` | merged | Skeleton | d18 |
| `Fetching` | `app/(app)/recipe/[id].tsx:316` | merged | Loading | d18 |
| `RecipeRow` | `app/(app)/recipes.tsx:296` | domain block | @fm/ui/recipes RecipeRow | d30 |
| `ResultRow` | `app/(app)/search.tsx:101` | domain block | @fm/ui/recipes RecipeRow | d30 |
| `TelegramLogin` | `app/(auth)/login.tsx:108` | merged | shared sign-in block | d21 |
| `ApiGate` | `app/_layout.tsx:90` | renderless | providers/ session gate drawing Loading | d31 |
| `BasketProvider` | `components/basket.tsx:40` | renderless | providers/ basket provider | d31 |
| `renderRecipesWidget` | `components/widgets/android.tsx:40` | widget renderer | @fm/widgets | d37 |

## tasks

| component | file | target | becomes | unit |
|---|---|---|---|---|
| `Gate` | `app/(app)/_layout.tsx:16` | renderless | providers/ gate drawing GateMessage | d33 |
| `renderItem` | `app/(app)/birthdays.tsx:47` | screen internal | List item rendering @fm/ui/tasks BirthdayItem | d33 |
| `renderItem` | `app/(app)/index.tsx:84` | screen internal | List item rendering @fm/ui/tasks TaskItem | d33 |
| `Modal` | `app/(app)/tasks/[id].tsx:243` | merged | Sheet dialog | d17 |
| `EditTaskSheet` | `app/(app)/tasks/[id].tsx:255` | domain block | @fm/ui/tasks TaskForm on Sheet | d32 |
| `ApiGate` | `app/_layout.tsx:89` | renderless | providers/ session gate drawing BootSplash | d33 |
| `BirthdayItem` | `components/birthday/BirthdayItem.tsx:16` | domain block | @fm/ui/tasks BirthdayItem | d32 |
| `GoogleCalendarSection` | `components/settings/GoogleCalendarSection.tsx:24` | domain block | @fm/ui/tasks Google Calendar section | d32 |
| `TaskFilters` | `components/task/TaskFilters.tsx:14` | domain block | @fm/ui/tasks TaskFilters | d32 |
| `TaskForm` | `components/task/TaskForm.tsx:27` | domain block | @fm/ui/tasks TaskForm | d32 |
| `DatePicker` | `components/task/TaskForm.tsx:191` | merged | date picker | d16 |
| `TimePicker` | `components/task/TaskForm.tsx:201` | merged | time picker | d16 |
| `PickerSheet` | `components/task/TaskForm.tsx:211` | merged | Sheet | d17 |
| `AssigneePicker` | `components/task/TaskForm.tsx:233` | domain block | @fm/ui/tasks AssigneePicker | d32 |
| `TaskItem` | `components/task/TaskItem.tsx:16` | domain block | @fm/ui/tasks TaskItem | d32 |
| `renderTasksWidget` | `components/widgets/android.tsx:44` | widget renderer | @fm/widgets | d37 |

## Screens and before screenshots

Web captures are in [before/web](before/web), at 390x844 (`phone`) and 1280x800 (`desktop`). Every Android capture is **missing**: the only available emulator was in use by another lane when the inventory was taken.

| app | screen | web before | Android before |
|---|---|---|---|
| finance | `(app)/accounts.tsx` | missing | missing |
| finance | `(app)/add.tsx` | missing | missing |
| finance | `(app)/approve-device.tsx` | missing | missing |
| finance | `(app)/capture/index.tsx` | missing | missing |
| finance | `(app)/capture/settings.tsx` | missing | missing |
| finance | `(app)/captured.tsx` | missing | missing |
| finance | `(app)/categories.tsx` | missing | missing |
| finance | `(app)/charts.tsx` | missing | missing |
| finance | `(app)/connected-accounts.tsx` | missing | missing |
| finance | `(app)/household.tsx` | missing | missing |
| finance | `(app)/inbox.tsx` | missing | missing |
| finance | `(app)/index.tsx` | missing | missing |
| finance | `(app)/installments.tsx` | missing | missing |
| finance | `(app)/investments.tsx` | missing | missing |
| finance | `(app)/members/spending.tsx` | missing | missing |
| finance | `(app)/onboarding.tsx` | missing | missing |
| finance | `(app)/recurring.tsx` | missing | missing |
| finance | `(app)/reminders.tsx` | missing | missing |
| finance | `(app)/settings.tsx` | missing | missing |
| finance | `(app)/subscriptions.tsx` | missing | missing |
| finance | `(app)/templates.tsx` | missing | missing |
| finance | `(app)/transactions.tsx` | missing | missing |
| finance | `(app)/widgets.tsx` | missing | missing |
| finance | `(auth)/login.tsx` | boot splash only: [phone](before/web/finance-boot-phone.png), [desktop](before/web/finance-boot-desktop.png) | missing |
| home | `index.tsx` | missing | missing |
| notes | `(app)/approve-device.tsx` | missing | missing |
| notes | `(app)/archive.tsx` | missing | missing |
| notes | `(app)/connected-accounts.tsx` | missing | missing |
| notes | `(app)/index.tsx` | missing | missing |
| notes | `(app)/note/[id].tsx` | missing | missing |
| notes | `(app)/notebook/[id].tsx` | missing | missing |
| notes | `(app)/onboarding.tsx` | missing | missing |
| notes | `(app)/search.tsx` | missing | missing |
| notes | `(app)/settings.tsx` | missing | missing |
| notes | `(app)/shared.tsx` | missing | missing |
| notes | `(auth)/login.tsx` | [phone](before/web/notes-login-phone.png), [desktop](before/web/notes-login-desktop.png) | missing |
| recipes | `(app)/approve-device.tsx` | missing | missing |
| recipes | `(app)/basket.tsx` | missing | missing |
| recipes | `(app)/connected-accounts.tsx` | missing | missing |
| recipes | `(app)/cook/[id].tsx` | missing | missing |
| recipes | `(app)/favorites.tsx` | missing | missing |
| recipes | `(app)/index.tsx` | missing | missing |
| recipes | `(app)/meal-plan.tsx` | missing | missing |
| recipes | `(app)/onboarding.tsx` | missing | missing |
| recipes | `(app)/preferences.tsx` | missing | missing |
| recipes | `(app)/recipe-edit/[id].tsx` | missing | missing |
| recipes | `(app)/recipe/[id].tsx` | missing | missing |
| recipes | `(app)/recipes.tsx` | missing | missing |
| recipes | `(app)/search.tsx` | missing | missing |
| recipes | `(app)/settings.tsx` | missing | missing |
| recipes | `(auth)/login.tsx` | [phone](before/web/recipes-login-phone.png), [desktop](before/web/recipes-login-desktop.png) | missing |
| tasks | `(app)/birthdays.tsx` | missing | missing |
| tasks | `(app)/birthdays/new.tsx` | missing | missing |
| tasks | `(app)/index.tsx` | missing | missing |
| tasks | `(app)/onboarding.tsx` | missing | missing |
| tasks | `(app)/settings.tsx` | missing | missing |
| tasks | `(app)/tasks/[id].tsx` | missing | missing |
| tasks | `(app)/tasks/new.tsx` | missing | missing |
| tasks | `(auth)/login.tsx` | [phone](before/web/tasks-login-phone.png), [desktop](before/web/tasks-login-desktop.png) | missing |

### Why most web captures are missing

- Screens behind sign-in need a running backend with a seeded account and family. None was created for this unit.
- `expo-secure-store` has no web implementation, so a web build of notes, recipes and tasks stays on the session splash. Their sign-in screens were captured from a throwaway local build whose token store reported no session; that change was not committed.
- finance stayed on its boot splash even in that build, so only the splash is recorded.
- home is a Bluetooth app with no web target (`react-native-web` is not among its dependencies).
- Units d24 to d34 compare against these files where they exist and have to take their own `before` capture where they do not.
