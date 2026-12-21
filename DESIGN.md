# ElderCare mobile design system

Scope: `apps/mobile` (senior, caregiver and rider portals) and the **web operations console** (`apps/web`). The web app is administrators-only: the caregiver, senior and rider web portals were removed from it (backup: `removed-web-portals-backup/`), and those roles use the mobile app.

The app ships **three complete looks**. The person picks one in the "Choose your look" sheet (first launch, the **Look** button on sign-in, or **Change look** in the profile picture sheet). The choice is saved per device (`eldercare.design`) and is independent of Light / Dark (`eldercare.theme`) and Text size.

Every look keeps the floors from `PRODUCT.md`: body text at least 16px, touch targets at least 48px, text contrast at least 4.5:1 (checked for all six palettes), and **SOS is always a solid red fill with white text**.

## How it works

| Piece | File |
|---|---|
| Palettes and non-colour tokens (pure data) | `src/designs.ts` |
| Live engine: `colors`, `look`, `setDesign`, `setThemeMode`, `themed()` | `src/theme.ts` |
| Radius, shadow, line and ink helpers: `rd()`, `shadowFor()`, `inkOn()` | `src/styles.ts` |
| Per-look fonts (patches `Text.render`) | `src/lib/typography.ts` |
| The picker | `src/components/DesignPicker.tsx`, `StyleButton.tsx`, `lib/designPicker.ts` |

Switching is live: `colors` and `look` are mutated in place, the version counter bumps, and `themed()` styles rebuild. Nothing reloads and nothing is lost.

Rules for screen code:
- Colours come from `colors`. Never write a hex literal.
- Text and icons on a coloured fill use `colors.onBlue` (on the accent) or `inkOn(fill)` (on any other fill). Never a bare white.
- Solid emergency fills use `colors.sos`, not `colors.red`.
- Corner radii use `rd(n)` so each look scales them. Real circles (equal width and height) stay literal.
- Use `look.line` / `shadowFor()` for borders and depth; never hand-write shadows.

## 1. Modern Dark (default, dark first)

Deep ink-navy surfaces with one champagne accent (`blue` `#D9CBA6` in dark, deep navy `#1F2E5A` in light). Rich but calm.
- Type: Manrope, weights 400 to 800.
- Shape: radius scale 1.15, pill 999, 1px hairline borders.
- Depth: soft diffuse shadow (opacity 0.4, y 8, blur 18).
- Buttons: 52px tall, 15px label, slight tracking.
- Navigation: floating rounded bar with a raised round centre button and a soft active pill.

## 2. Playful (light first)

Lavender-white ground with a bright royal blue accent (`#2F55E6` light, `#8CA4FF` dark) and a distinct colour per role and category.
- Type: Nunito, weights 400 to 800.
- Shape: radius scale 1.7, pill 999, no borders (shape and shadow separate things).
- Depth: friendly soft shadow (opacity 0.16, y 6, blur 14).
- Buttons: 58px tall, 17px label, weight 800. The biggest, most forgiving targets.
- Navigation: chunky bar with rounded top corners and a large raised centre button.

## 3. Editorial (light first)

Paper and ink: near-black `#141414` on warm paper, one restrained accent. Sharp and serious, like a printed page.
- Type: Source Serif 4 for headings (20px and up, weight 600 and up) over Hanken Grotesk for everything else.
- Shape: radius scale 0.3, pill 3, 1px ink hairlines, no shadows.
- Buttons: 52px tall, 15px label, wider tracking, ink-filled.
- Navigation: flat bar with a rule on top and a 3px underline marker on the active tab; square centre button.

## Contrast

`apps/mobile/scripts/contrast.ts` covers text/background, text/soft-fill, accent/background, `onBlue`/`blue` and white/`sos` for light and dark in all three looks. All pairs pass 4.5:1. If a palette changes, re-run it before shipping (`cd apps/server && npx tsx ../mobile/scripts/contrast.ts`).

# Web operations console (`apps/web`)

The same three looks, with the same names, palettes and typefaces as the mobile app, applied to the admin console (`/admin/*`) and the sign-in page. The choice is saved per browser (`localStorage` key `eldercare.design`).

**Choosing a look:** a **Look** button in the sidebar (and top right on sign-in) opens the "Choose your look" sheet with three live previews. A click previews it on the real console behind the sheet; **Keep this look** saves it and closing any other way restores the old look. It opens by itself once, the first time the console is opened. Light, Dark and Auto stay a separate choice: until one is picked, the web app follows its look's natural mode (Modern Dark is dark, the others light).

| Piece | File |
|---|---|
| Look state, `data-design` on `<html>`, picker state | `apps/web/src/lib/design.ts` |
| Light/Dark (`data-theme`), default follows the look | `apps/web/src/lib/theme.ts` |
| Tokens per look and mode, the mapping onto the old variables, structure per look, the picker | `apps/web/src/designs.css` |
| Picker sheet and the Look button | `apps/web/src/components/DesignPicker.tsx` |
| Fonts (self-hosted variable fonts) | `@fontsource-variable/{manrope,nunito,source-serif-4,hanken-grotesk}` |

How it is layered: `designs.css` defines `--d-*` tokens on `html[data-design][data-theme]`, then maps them onto the console's two older variable families (`--card/--text/--blue` and `--surface/--ink/--brand`, plus the hex-named `--c-…` ones) **only inside `.shell` and `.auth-page`**. Components keep their class names; the look changes colour, type, shape and depth, not layout.

Rules for console code:
- Colours come from `--d-*` tokens (or the mapped legacy variables). No new hex literals.
- Solid destructive fills use `--d-sos`; success fills use `--d-okfill` with `--d-onok`. Text on an accent fill uses `--d-onaccent`.
- The active navigation item is a filled pill (never a bar on one side of a rounded box).
- No blur, glow or gradient as decoration. Depth is a real offset shadow (or a hairline in Editorial).

Per look (desktop):
- **Modern Dark:** Manrope; deep navy surfaces with a champagne accent (navy accent in light); radius 16; soft shadow; flush sidebar with a champagne active pill.
- **Playful:** Nunito; lavender-white with royal blue; radius 24, pill buttons; a floating rounded sidebar with a solid blue active pill; larger rounded stat icons; no borders on cards.
- **Editorial:** Source Serif 4 headings over Hanken Grotesk; paper and ink; radius 3 to 4; hairline rules and no shadows; ink-filled active item; badges are outlined; list rows are hairline-separated.

Contrast: `python apps/web/scripts/contrast.py` reads the tokens from `designs.css` and checks 24 pairs per look (text on every surface and status tint, accent labels, sidebar and sign-in panel text, white on the SOS fill, and a 3:1 form-field edge). All six palettes pass; re-run it after changing a token.
