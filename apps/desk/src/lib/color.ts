// The text colour that reads on a label colour. The forge lets a person pick any label colour.

const LEADING_HASH = /^#/u;
const HEX = /^[0-9a-f]{6}$/iu;

/** A label colour as CSS. The forge sends it with no `#`. */
export function cssColor(hex: string): string {
  return `#${hex.replace(LEADING_HASH, "")}`;
}

/** Black or white, whichever has the higher WCAG contrast on the hex colour. */
export function textOn(hex: string): string {
  const value = hex.replace(LEADING_HASH, "");
  if (!HEX.test(value)) {
    return "#000";
  }
  const channel = (i: number): number => {
    const c = Number.parseInt(value.slice(i, i + 2), 16) / 255;
    return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? "#000" : "#fff";
}
