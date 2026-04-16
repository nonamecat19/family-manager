export const SCHEMES = ["light", "dark"];
export const WIDTHS = { phone: 390, desktop: 1240 };

export function variants(entry) {
  const tags = entry.tags ?? [];
  const only = (options) => {
    const kept = options.filter((option) => tags.includes(`visual-only-${option}`));
    return kept.length > 0 ? kept : options;
  };
  const schemes = only(SCHEMES);
  const sizes = only(Object.keys(WIDTHS));
  return schemes.flatMap((scheme) => sizes.map((size) => ({ scheme, size, width: WIDTHS[size], name: `${entry.id}-${scheme}-${size}.png` })));
}
