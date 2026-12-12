import { pseudo } from "./pseudo.ts";

export interface Pair {
  en: string;
  uk: string;
}

export const longText = {
  post: { en: "Post", uk: "Опублікувати" },
  markDone: { en: "Mark done", uk: "Позначити виконаним" },
  reopenTask: { en: "Reopen task", uk: "Відкрити завдання знову" },
  unarchive: { en: "Unarchive", uk: "Повернути з архіву" },
  rename: { en: "Rename", uk: "Перейменувати" },
  payNow: { en: "Pay now", uk: "Сплатити зараз" },
  stay: { en: "Stay", uk: "Залишитись" },
  deny: { en: "Deny", uk: "Відхилити" },
  spent: { en: "SPENT", uk: "ВИКОРИСТАНО" },
  dueNow: { en: "Due now", uk: "Сьогодні до сплати" },
  showPaused: { en: "Show paused", uk: "Показувати призупинені" },
  topRated: { en: "Top rated", uk: "Найкращі за оцінкою" },
  dairy: { en: "Dairy & eggs", uk: "Молочні продукти та яйця" },
  produce: { en: "Produce", uk: "Овочі та фрукти" },
  installedBankApps: { en: "Installed bank apps", uk: "Встановлені банківські застосунки" },
  noMatches: {
    en: "Nothing matches “borscht”. Try an ingredient instead of a dish.",
    uk: "Нічого не знайдено за запитом «борщ». Спробуйте назву інгредієнта замість страви.",
  },
  nothingPlanned: {
    en: "Nothing planned yet — tap to fill the week",
    uk: "Поки нічого не заплановано — торкніться, щоб заповнити тиждень",
  },
  shoppingEmpty: {
    en: "Add recipes to the plan and their ingredients land here, summed and sorted by where you’ll find them in the shop.",
    uk: "Додайте рецепти до плану, і їхні інгредієнти з’являться тут — підсумовані та розсортовані за тим, де ви їх знайдете в магазині.",
  },
  connectFailed: {
    en: "Could not connect over Bluetooth. Move closer and try again.",
    uk: "Не вдалося під’єднатися через Bluetooth. Підійдіть ближче та спробуйте ще раз.",
  },
  permissions: {
    en: "Allow Nearby devices and location access to find the LED controller.",
    uk: "Дозвольте доступ до пристроїв поблизу та місцезнаходження, щоб знайти LED-контролер.",
  },
  reference: { en: "Reference 7f3a9c21e4b0", uk: "Код помилки: 7f3a9c21e4b0" },
  taskDue: { en: "A task is due", uk: "Настав термін виконання завдання" },
  memberJoined: { en: "Someone joins the family", uk: "Хтось приєднується до родини" },
  budgetExceeded: { en: "A budget is overspent", uk: "Бюджет перевищено" },
  timezoneHint: {
    en: "Tasks and reminders use this timezone",
    uk: "Завдання та нагадування використовують цей часовий пояс",
  },
  about: { en: "About", uk: "Про застосунок" },
  connectedAccounts: { en: "Connected accounts", uk: "Підключені акаунти" },
  connectedEmpty: {
    en: "Link Telegram from Settings to see it here.",
    uk: "Підключіть Telegram у Налаштуваннях, щоб побачити його тут.",
  },
  email: { en: "Email", uk: "Електронна пошта" },
  remindDaysBefore: { en: "days before", uk: "кількість днів до нагадування" },
  settingsSaveError: {
    en: "Could not save capture settings. Try again.",
    uk: "Не вдалося зберегти налаштування захоплення. Спробуйте ще раз.",
  },
  templateHint: {
    en: "Tap to log at once · long-press to open prefilled",
    uk: "Тап — записати одразу · Довгий тап — відкрити з заповненими полями",
  },
  maxTime: { en: "Max time", uk: "Максимальний час" },
  batches: { en: "batches", uk: "кількість партій" },
  dayOfMonthHint: {
    en: "Payment day each period. Adjusted for shorter months.",
    uk: "День платежу кожного періоду. Скориговується для коротших місяців.",
  },
  recurringTitle: { en: "Recurring payments", uk: "Регулярні платежі" },
  signInTitle: { en: "Open app to sign in", uk: "Відкрийте застосунок, щоб увійти" },
  savedOnDevice: {
    en: "Saved on this device, sends when online",
    uk: "Збережено на пристрої, буде надіслано, коли з’явиться зв’язок",
  },
  offline: { en: "Offline — saves locally", uk: "Без зв’язку — зберігається на пристрої" },
  taskFailed: {
    en: "Could not finish with the task. It may already be in Tasks. Check the connection and try again.",
    uk: "Не вдалося завершити дію із завданням. Можливо, воно вже є в завданнях. Перевірте з’єднання та спробуйте ще раз.",
  },
  trashed: { en: "The note is in the trash.", uk: "Нотатка у смітнику." },
  undo: { en: "Undo", uk: "Скасувати" },
  noteTitle: {
    en: "Weekend shopping and the holiday dinner for the whole family",
    uk: "Список покупок на вихідні та святкову вечерю для всієї родини",
  },
  notePreview: {
    en: "Milk, bread, apples, cheese, herbs, flour and something sweet for tea if guests come",
    uk: "Молоко, хліб, яблука, сир, зелень, борошно, а ще щось солодке до чаю, якщо прийдуть гості",
  },
  editedToday: { en: "Edited today", uk: "Змінено сьогодні" },
  everyone: { en: "Everyone in the family", uk: "Уся родина" },
  twoOfFive: { en: "2 of 5", uk: "2 із 5" },
  statMoney: { en: "₴12,480.50", uk: "12 480,50 ₴" },
  statSaved: { en: "saved this month", uk: "заощаджено цього місяця" },
  statPlanned: { en: "meals planned", uk: "заплановано страв" },
  memberName: { en: "Oleksandra Kovalenko-Shevchenko", uk: "Олександра Коваленко-Шевченко" },
  memberRole: { en: "Owner", uk: "Власниця" },
  notesHeading: { en: "All notes", uk: "Усі нотатки" },
  sortUpdated: { en: "Last edited", uk: "За останньою зміною" },
  cardsView: { en: "Cards", uk: "Картки" },
  rowSubtitle: { en: "Paid from the family card every month", uk: "Сплачується з сімейної картки щомісяця" },
} satisfies Record<string, Pair>;

export type LongTextKey = keyof typeof longText;

export type LongTextLocale = "en" | "uk" | "pseudo";

export function longTextFor(locale: LongTextLocale): Record<LongTextKey, string> {
  const out = {} as Record<LongTextKey, string>;
  for (const key of Object.keys(longText) as LongTextKey[]) {
    const pair = longText[key];
    out[key] = locale === "uk" ? pair.uk : locale === "pseudo" ? pseudo(pair.en) : pair.en;
  }
  return out;
}
