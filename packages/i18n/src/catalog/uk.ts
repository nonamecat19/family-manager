import type { Leaf } from "../schema.ts";
import type { en } from "./en.ts";

export const uk: Record<keyof typeof en, Leaf> = {
  "time.now": "щойно",
  "time.yesterday": "вчора",
  "time.tomorrow": "завтра",
  "time.ago.minute": { one: "{count} хвилину тому", few: "{count} хвилини тому", many: "{count} хвилин тому", other: "{count} хвилини тому" },
  "time.ago.hour": { one: "{count} годину тому", few: "{count} години тому", many: "{count} годин тому", other: "{count} години тому" },
  "time.ago.day": { one: "{count} день тому", few: "{count} дні тому", many: "{count} днів тому", other: "{count} дня тому" },
  "time.ago.month": { one: "{count} місяць тому", few: "{count} місяці тому", many: "{count} місяців тому", other: "{count} місяця тому" },
  "time.ago.year": { one: "{count} рік тому", few: "{count} роки тому", many: "{count} років тому", other: "{count} року тому" },
  "time.in.minute": { one: "через {count} хвилину", few: "через {count} хвилини", many: "через {count} хвилин", other: "через {count} хвилини" },
  "time.in.hour": { one: "через {count} годину", few: "через {count} години", many: "через {count} годин", other: "через {count} години" },
  "time.in.day": { one: "через {count} день", few: "через {count} дні", many: "через {count} днів", other: "через {count} дня" },
  "time.in.month": { one: "через {count} місяць", few: "через {count} місяці", many: "через {count} місяців", other: "через {count} місяця" },
  "time.in.year": { one: "через {count} рік", few: "через {count} роки", many: "через {count} років", other: "через {count} року" },
  "list.and": "{head} і {tail}",
};
