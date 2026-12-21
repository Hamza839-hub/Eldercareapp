import { PALETTES, DESIGN_IDS, type Palette } from '../src/designs';

const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function lum(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// [foreground, background, minimum, note]
type Pair = [keyof Palette, keyof Palette, number, string];
const PAIRS: Pair[] = [
  ['text', 'bg', 4.5, 'title on page'],
  ['text', 'card', 4.5, 'title on card'],
  ['body', 'bg', 4.5, 'body on page'],
  ['body', 'card', 4.5, 'body on card'],
  ['muted', 'bg', 4.5, 'meta on page'],
  ['muted', 'card', 4.5, 'meta on card'],
  ['inactive', 'card', 4.5, 'tab label'],
  ['blue', 'card', 4.5, 'link on card'],
  ['blue', 'bg', 4.5, 'link on page'],
  ['onBlue', 'blue', 4.5, 'button text'],
  ['blueInk', 'blueSoft', 4.5, 'tinted chip'],
  ['blue', 'blueSoft', 4.5, 'secondary button'],
  ['redInk', 'redSoft', 4.5, 'red chip'],
  ['red', 'redSoft', 4.5, 'danger button'],
  ['red', 'card', 4.5, 'error text'],
  ['amberInk', 'amberSoft', 4.5, 'amber chip'],
  ['greenInk', 'greenSoft', 4.5, 'green chip'],
  ['purpleInk', 'purpleSoft', 4.5, 'purple chip'],
  ['caregiver', 'caregiverSoft', 4.5, 'caregiver chip'],
  ['rider', 'riderSoft', 4.5, 'rider chip'],
  ['senior', 'seniorSoft', 4.5, 'senior chip'],
  ['blue', 'bg', 3, 'brand fill vs page (UI)'],
  ['border', 'bg', 1.1, 'hairline visible'],
];

let fails = 0;
for (const id of DESIGN_IDS) {
  for (const mode of ['light', 'dark'] as const) {
    const p = PALETTES[id][mode];
    const bad: string[] = [];
    for (const [fg, bg, min, note] of PAIRS) {
      const r = ratio(p[fg], p[bg]);
      if (r < min) bad.push(`  ${fg} on ${bg} = ${r.toFixed(2)} (< ${min}) ${note}`);
    }
    const w = ratio('#FFFFFF', p.sos);
    if (w < 4.5) bad.push(`  white on sos = ${w.toFixed(2)} (< 4.5)`);
    const s = ratio(p.sos, p.bg);
    if (s < 3) bad.push(`  sos vs page = ${s.toFixed(2)} (< 3)`);
    fails += bad.length;
    console.log(`${id}/${mode}: ${bad.length ? 'FAIL' : 'ok'}`);
    bad.forEach((line) => console.log(line));
  }
}
console.log(fails ? `\n${fails} failing pairs` : '\nall pairs pass');
