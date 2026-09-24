import type { Block } from "@fm/sdk/notes/v1/notes_pb";

import type { en } from "../i18n/translations/en.ts";

type TemplateKey = Extract<keyof typeof en, `template.${string}`>;

const PARAGRAPH = 1;
const HEADING = 2;
const TODO = 3;

interface Line {
  type: typeof PARAGRAPH | typeof HEADING | typeof TODO;
  key: TemplateKey;
}

export interface NoteTemplate {
  id: string;
  title: TemplateKey;
  lines: readonly Line[];
}

const heading = (key: TemplateKey): Line => ({ type: HEADING, key });
const todo = (key: TemplateKey): Line => ({ type: TODO, key });
const text = (key: TemplateKey): Line => ({ type: PARAGRAPH, key });

export const TEMPLATES: readonly NoteTemplate[] = [
  {
    id: "trip",
    title: "template.trip",
    lines: [
      text("template.trip.when"),
      text("template.trip.where"),
      heading("template.trip.pack"),
      todo("template.trip.documents"),
      todo("template.trip.tickets"),
      todo("template.trip.chargers"),
      todo("template.trip.medicine"),
    ],
  },
  {
    id: "doctor",
    title: "template.doctor",
    lines: [
      text("template.doctor.who"),
      text("template.doctor.when"),
      heading("template.doctor.questions"),
      todo("template.doctor.symptoms"),
      todo("template.doctor.results"),
      heading("template.doctor.advice"),
    ],
  },
  {
    id: "repair",
    title: "template.repair",
    lines: [
      text("template.repair.what"),
      text("template.repair.contact"),
      text("template.repair.cost"),
      heading("template.repair.steps"),
      todo("template.repair.measure"),
      todo("template.repair.buy"),
    ],
  },
  {
    id: "guests",
    title: "template.guests",
    lines: [
      text("template.guests.when"),
      heading("template.guests.who"),
      heading("template.guests.menu"),
      todo("template.guests.shopping"),
      todo("template.guests.home"),
    ],
  },
  {
    id: "contacts",
    title: "template.contacts",
    lines: [
      text("template.contacts.doctor"),
      text("template.contacts.school"),
      text("template.contacts.neighbour"),
      text("template.contacts.utilities"),
      text("template.contacts.emergency"),
    ],
  },
];

export function templateLines(template: NoteTemplate, t: (key: TemplateKey) => string) {
  return template.lines.map((line) => ({
    type: line.type,
    text: t(line.key),
    level: line.type === HEADING ? 2 : 0,
  }));
}

export function duplicateBlocks(blocks: readonly Block[], newId: () => string): Block[] {
  return blocks.map((block) => ({
    ...block,
    id: newId(),
    revision: 0,
    conflictOfBlockId: "",
    conflictAuthorUserId: "",
    conflictOfTitle: false,
  }));
}
