# Brand guide

How Filacrypt looks and sounds, and where each part of it lives in the code. Every token and
primitive is on `/__design` (`npm run dev`).

Filacrypt is a workshop tool: plain, sturdy and a little playful. The app itself stays quiet,
because people compare filament colors on it. The character is in the logo, the drawings and the
signed-out pages.

## Three levels

| Level           | Where                                                     | What it gets                                                      |
| --------------- | --------------------------------------------------------- | ----------------------------------------------------------------- |
| **Poster**      | Link preview, GitHub, social posts                        | Cream ground, sunburst, headline font, one large drawing, logo    |
| **Illustrated** | Landing, sign-in, first setup, empty pages, error pages   | One drawing or an inked spool; signed-out pages also get the dots |
| **Working**     | Inventory, spools, printers, projects, forms and settings | No drawings, no dots, no ink outlines                             |

When unsure, a page is a working page.

## Logo

A spool seen at an angle, its bolts arranged like a vault's, with copper filament behind it.

- Use `BrandMark`. The icons in `public/` are the same drawing on a dark tile.
- White spool on dark, ink spool on light. The filament is always copper.
- Never redraw, tilt, outline or recolor it, and never use the spool from a drawing in its place.

## Color

| Color          | Means                                         | Token                                           |
| -------------- | --------------------------------------------- | ----------------------------------------------- |
| Graphite greys | Grounds, cards, borders, text                 | `--color-bg`, `--color-surface`, `--color-text` |
| Copper, filled | The main action, or the chosen option         | `--color-brand-fill` with `--color-brand-ink`   |
| Copper, line   | Focus ring, active tab, progress, small marks | `--color-brand`                                 |
| Yellow         | Needs attention, such as a spool running low  | `--color-warning`                               |
| Red            | Errors, and what can't be undone              | `--color-destructive`                           |
| Blue           | The assistant, nothing else                   | `--color-chat-*`                                |
| Cream          | Inside drawings, spool flanges and posters    | never a ground or a text color in the app       |

Filled copper is the same light copper with dark text in both themes. Lines and small marks are
darker in the light theme, because the light copper can't be seen well enough on white. Grounds
are never tinted and have no gradients.

## Type

- **Hanken Grotesk** (`--font-sans`) for the whole app.
- **JetBrains Mono** (`--font-mono`) for small labels in capitals.
- **Barlow Condensed Bold** (`--font-display`) for the landing page's headlines and posters only.
  A test fails when another stylesheet uses it.

## Ground of the signed-out pages

Landing, sign-in, setup and the not-found page for someone signed out are always dark (`data-theme="dark"`): flat graphite with copper dots
fading in from the top right corner (`styles/halftone.module.css`). The dots stay clear of the words.

## Spools

`SpoolGraphic` draws every real spool. `inked` gives it the outlines of the drawings, for the
landing and sign-in pages only.

## Drawings

Use `Picture`, or `EmptyState picture="…"`. They are decorative, so the words beside one always say
what it shows. One drawing per screen at most (the landing page's three steps count as one).

How they are drawn:

- One clean ink outline, flat color, and print dots for shadow. Light comes from the upper left.
- Cream, ink, graphite and copper. **Copper is always filament, or something printed from it.** A muted
  blue joins in only where a print needs several colors, as on the empty projects page.
- The spool is at the logo's angle and has six holes.
- A cream edge all around, like a sticker, so a drawing works in both themes.
- One loose strand of filament in each: it is what ties them together.
- No sunburst (posters only), text, numbers, faces or brand names.

The full-size drawings are in [`images/pictures/`](images/pictures). The ones the website loads, in
`website/src/assets/pictures/`, are made from them at twice the size they are shown at, as WebP of
about 50 KB or less. A new one goes in both folders and in the list in `Picture.tsx`.

## Words

- Say what happened and what to do next: "The history didn't load." with **Try again**.
- Plain words, short sentences, sentence case. No exclamation marks and no "Oops".
- Page titles in the app have no period; landing headlines do.
- Something missing is "No spools yet", with a button for adding the first.

| When                             | Use                                                           |
| -------------------------------- | ------------------------------------------------------------- |
| A whole page is waiting for data | `LoadingSpool` in a centered `PageShell`                      |
| A whole page's data didn't load  | `LoadError`, with `retryFailed([…])` for its queries          |
| A part of a page didn't load     | `ErrorMessage` with `onRetry`, "Your printers didn't load."   |
| There is nothing yet             | `EmptyState` with a picture on a main page, without elsewhere |
| The address leads nowhere        | `EmptyState picture="notFound"` and a way back                |
