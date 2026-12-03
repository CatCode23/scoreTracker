/**
 * Unit crests (public/units/<slug>.png), taken from the WOTB brief. A unit without a crest
 * simply shows no icon. Alternative spellings seen in briefs map to the app's unit names.
 */
const ICONS = new Set([
  '1-17-in',
  '1-23-in',
  '1-37-fa',
  '1-51-ada',
  '1-mdeb',
  '1163-sb',
  '14-beb',
  '16-cab',
  '2-1-in',
  '2-17-fa',
  '2-3-in',
  '2-bsb',
  '296-bsb',
  '4-23-in',
  '4-mdtf',
  '5-20-in',
  '5-3-fa',
  'mdc-pac',
]);
const ALIASES: Record<string, string> = {
  '1163rd-sb': '1163-sb',
  hhbn: 'mdc-pac',
  'mdc-pac-hhbn': 'mdc-pac',
  'mdc-p': 'mdc-pac',
  '5-3-lrfb': '5-3-fa',
  '2bsb': '2-bsb',
  '14beb': '14-beb',
  '16cab': '16-cab',
  '1mdeb': '1-mdeb',
  '4mdtf': '4-mdtf',
};

export function unitIconSlug(unit: string | null | undefined): string | null {
  if (!unit) return null;
  const slug = unit
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const s = ALIASES[slug] ?? slug;
  return ICONS.has(s) ? s : null;
}

export function unitIconUrl(unit: string | null | undefined): string | null {
  const s = unitIconSlug(unit);
  return s ? `${import.meta.env.BASE_URL}units/${s}.png` : null;
}
