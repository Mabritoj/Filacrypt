# Website: when data is fetched

The website fetches data the first time a page needs it, and keeps it in memory. Going back to a page shows it right away, without another request. [Live updates](Live-updates.md) say when something in memory is out of date.

```mermaid
flowchart TD
    A["You open a page"] --> B{"Is its data<br/>in memory?"}
    B -->|No| F["Fetch it"]
    B -->|Yes| C{"Marked as<br/>out of date?"}
    C -->|Yes| G["Show it,<br/>and fetch it again"]
    C -->|No| H["Show it"]
```

## When it fetches

| What you do | Does it fetch? |
|---|---|
| Open the site, or press refresh | Yes. Memory starts empty |
| Open a page for the first time | Only what isn't in memory yet |
| Go back to a page | No |
| Open a page after a live update said its data changed | Yes, only the parts that changed |
| Come back to the browser tab | Yes, what's on screen |
| Save a change | Only what the change affects |
| Open a page whose data nothing has used for 5 minutes | Yes. It was dropped from memory |

**Example:** you open Inventory, which fetches your spools and printers. You go to Printers, which already has both, and only fetches the prints that need a spool. Back on Inventory, nothing is fetched.

## The exceptions

| Data | What's different |
|---|---|
| **Workspace settings and your profile** | Fetched once, and kept until you refresh the page |
| **Members** | Fetched again each time you open them |
| **A slot's details** | Fetched again each time you open the panel to load a spool |

So if another admin changes the low stock limit, you see it after a refresh.

## Why it works this way

- **Pages open quickly,** because most of what they need is there already.
- **Few requests.** Nothing asks the server every few seconds whether something changed. The server says so instead.
- **There's a safety net.** If a live update gets lost, coming back to the tab fetches what's on screen anyway.

## Good to know

- **Memory is per tab,** and gone when you close it or sign out. The browser only saves your sign-in, never your spools.
- **Only what a page shows is fetched again.** The rest is marked, and waits until you need it.
- **If a background fetch fails,** the page keeps showing what it had instead of an error.

## Where in the code

It uses a library called [TanStack Query](https://tanstack.com/query).

- What each piece of data is called in memory, and the "come back to the tab" rule: [`queryKeys.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/website/src/api/queryKeys.ts)
- One file for each kind of data, with its reads and saves: [`website/src/api/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/api)
- The pages: [`website/src/features/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features)
