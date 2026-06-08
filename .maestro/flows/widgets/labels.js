var labels = {
  en: {
    widgets: "Widgets",
    updated: "Updated",
    broken: "Open app to sign in|Couldn.t load this widget",
    finance: { app: "Family Money", picker: "Month", tile: "Month" },
    notes: {
      app: "Commonplace",
      picker: "Recent notes",
      tile: "Recent notes",
      empty: "Nothing here yet",
      newPicker: "New note",
      newAction: "New note",
      newBody: "Start a note straight from your home screen."
    },
    recipes: { app: "Family Recipes", picker: "Today.s meals", tile: "Today.s meals" },
    tasks: { app: "Family Tasks", picker: "Today and overdue", done: "Mark done" },
    tasksList: {
      picker: "Open tasks",
      title: "Open tasks",
      open: "Open",
      overdue: "Overdue",
      rowOverdue: "Overdue",
      today: "Today",
      none: "No deadline",
      hard: "Hard",
      urgent: "Urgent",
      markDone: "Mark done",
      reopen: "Reopen"
    }
  },
  uk: {
    widgets: "Віджети",
    updated: "Оновлено",
    broken: "Відкрийте застосунок, щоб увійти|Віджет не завантажився|Не вдалося завантажити віджет",
    finance: { app: "Родинні гроші", picker: "Місяць", tile: "Місяць" },
    notes: {
      app: "Commonplace",
      picker: "Останні нотатки",
      tile: "Недавні нотатки",
      empty: "Тут ще порожньо",
      newPicker: "Нова нотатка",
      newAction: "Нова нотатка",
      newBody: "Почніть нотатку просто з головного екрана."
    },
    recipes: { app: "Родинні рецепти", picker: "Страви на сьогодні", tile: "Сьогоднішнє меню" },
    tasks: { app: "Родинні завдання", picker: "Сьогодні та прострочені", done: "Виконано" },
    tasksList: {
      picker: "Відкриті завдання",
      title: "Відкриті завдання",
      open: "Відкриті",
      overdue: "Прострочені",
      rowOverdue: "Прострочено",
      today: "Сьогодні",
      none: "Без терміну",
      hard: "Складно",
      urgent: "Терміновий",
      markDone: "Позначити виконаним",
      reopen: "Відкрити знову"
    }
  }
};

output.labels = labels[typeof APP_LANG === "undefined" ? "en" : APP_LANG];
