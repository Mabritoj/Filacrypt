# Website

The website is a React app in TypeScript. It's built into plain files, which CloudFront sends to the browser. From there, everything happens in the browser, and it talks to [the API](API.md) for data.

## What's in `webapp/website/src`

| Folder | What's in it |
|---|---|
| `features/` | One folder for each part of the site: `inventory`, `printers`, `projects`, `prints`, `chat` and so on |
| `components/` | The building blocks every page uses, such as `Button`, `Card` and `Modal` |
| `api/` | One file for each kind of data, with its reads and saves |
| `styles/` | `tokens.css`, the only place with colors, sizes and fonts |
| `hooks/`, `utils/` | Small things that several parts share |
| `stores/` | What the whole app shares and isn't data: only the theme |
| `routes/` | The list of pages. Each page is its own download |
| `test/` | What the tests need |

## What it's made with

| Library | For |
|---|---|
| **React** and **React Router** | The pages |
| **TanStack Query** | [Fetching data, and remembering it](Website-data.md) |
| **Zustand** | The theme |
| **AWS Amplify** | Signing in, and nothing else |
| **cbor2** | Reading NFC tags |
| **Vite** | Building it |

That's all. Styles are plain CSS Modules, and the 3D view and the file readers are our own.

## Example: how the Printers page is made

```mermaid
flowchart TD
    R["routes/pages.ts"] --> P["PrintersPage"]
    P --> H["usePrinters, useSpools<br/>api/"]
    H --> C["apiRequest<br/>api/client.ts"]
    C --> A["The API"]
    P --> T["PrinterRow, SlotTile<br/>features/printers/"]
    T --> B["Card, Button, Menu<br/>components/"]
    B --> S["styles/tokens.css"]
```

- **The page** asks for data with a hook, and shows the vault spinner until it's there.
- **The hook** knows the address and the name under which the data is remembered.
- **The parts** of the page are in the same folder, and are put together from the building blocks.

## The building blocks

Every button, field, card and dialog comes from `components/`. They look right in the dark and the light theme, and work with a keyboard. Run the website on your own computer and open `/__design` to see all of them.

- **Colors come from `tokens.css`.** A test fails on a color or font anywhere else, and another one on text that's too hard to read.
- **Surfaces are grey on purpose.** You compare filament colors on them.
- **Everything fits a phone** of 320 pixels wide. Layouts change at 860 and 640 pixels.

How it should look and sound is in [`brand.md`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/docs/brand.md).

## Reading a tag

Chrome on Android gives the website the tag's bytes. [`scan-spool`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/scan-spool) reads them as OpenPrintTag, and fills in the form with what it finds. The tag itself is never changed.

## Running it yourself

```bash
cd webapp/website
npm install
cp .env.example .env.local   # fill in the addresses of your own API
npm run dev
```

## Where in the code

- Everything: [`webapp/website/src/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src)
- The pages and their addresses: [`App.tsx`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/website/src/App.tsx) and [`pages.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/website/src/routes/pages.ts)
- The colors and sizes: [`tokens.css`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/website/src/styles/tokens.css)
