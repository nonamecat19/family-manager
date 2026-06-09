import type { Leaf } from "@fm/i18n";

import type { en } from "./en.ts";

export const uk: Record<keyof typeof en, Leaf> = {
  "app.booting": "Відкриваємо ваші нотатки",
  "app.restoring": "Відновлюємо сеанс",
  "app.crashed": "Commonplace збився зі сторінки",
  "login.signInBody": "Нотатки для тих, з ким ви живете. Лише ваші, доки ви ними не поділитеся.",
  "login.registerBody": "Створіть акаунт, а потім родину. Усе, що ви пишете, спершу бачите лише ви.",
  "login.switchToRegister": "Ще немає акаунта? Створіть",
  "auth.switchToLogin": "Уже маєте акаунт? Увійдіть",
  "auth.telegramSigningIn": "Виконуємо вхід",
  "login.loginError": "Не вдалося увійти.",
  "login.registerError": "Не вдалося створити акаунт.",
};
