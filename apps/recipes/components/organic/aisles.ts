import type { TranslationKey } from "../i18n/index.tsx";

export type AisleId = "produce" | "dairyAndEggs" | "meatAndFish" | "bakery" | "pantry" | "other";

export interface Aisle {
  id: AisleId;
  nameKey: TranslationKey;
  match: RegExp;
}

const AISLES: Aisle[] = [
  {
    id: "produce",
    nameKey: "aisles.produce",
    match:
      /mushroom|onion|carrot|garlic|potato|tomato|pepper|cabbage|beet|celery|dill|parsley|herb|salad|lettuce|cucumber|apple|lemon|lime|orange|berry|banana|ginger|leek|spinach|courgette|zucchini|aubergine|pumpkin|squash/i,
  },
  {
    id: "dairyAndEggs",
    nameKey: "aisles.dairyAndEggs",
    match: /milk|cream|butter|cheese|yog|yoghurt|yogurt|egg|kefir|curd|quark|ricotta|mascarpone/i,
  },
  {
    id: "meatAndFish",
    nameKey: "aisles.meatAndFish",
    match: /beef|pork|lamb|chicken|turkey|duck|bacon|sausage|ham|mince|fish|salmon|cod|tuna|shrimp|prawn|squid/i,
  },
  {
    id: "bakery",
    nameKey: "aisles.bakery",
    match: /bread|bun|roll|baguette|tortilla|pita|crouton|puff pastry|filo/i,
  },
  {
    id: "pantry",
    nameKey: "aisles.pantry",
    match:
      /flour|sugar|salt|pepper|oil|vinegar|rice|barley|pasta|noodle|bean|lentil|chickpea|stock|broth|bay|spice|cumin|paprika|cinnamon|vanilla|yeast|soda|honey|soy|tomato paste|can|tin/i,
  },
];

const OTHER: Aisle = { id: "other", nameKey: "aisles.other", match: /.^/ };

export function aisleFor(ingredientName: string): Aisle {
  return AISLES.find((a) => a.match.test(ingredientName)) ?? OTHER;
}

export function groupByAisle<T extends { name: string }>(items: T[]): { aisle: Aisle; items: T[] }[] {
  const buckets = new Map<string, { aisle: Aisle; items: T[] }>();
  for (const item of items) {
    const aisle = aisleFor(item.name);
    const bucket = buckets.get(aisle.id);
    if (bucket) bucket.items.push(item);
    else buckets.set(aisle.id, { aisle, items: [item] });
  }
  return [...AISLES, OTHER].map((a) => buckets.get(a.id)).filter((b): b is { aisle: Aisle; items: T[] } => b !== undefined);
}
