# Printers

Printers shows which spool is in which slot of each printer. Once Filacrypt knows that, it knows which spool a print used.

![The printers, with the spools in their slots](images/printers.webp)

## Add a printer

1. Choose **Add printer**, and give it a **Name**.
2. Say how many **Spools it holds at once**: one for a printer with one nozzle, five for an MMU or an XL. Choose **Other** for any number up to 20.
3. Choose what to call each of them: **Slot** or **Tool**.
4. Choose **Add printer**.

![The form for adding a printer](images/add-printer.webp)

Only the owner and admins of a workspace can add, change or remove printers.

## Load a spool

1. Click an empty slot.
2. Choose a spool. Search, or click a material to see only those.

![Choosing a spool for slot 4](images/load-spool.webp)

The list puts the likely ones first:

| Group | What's in it |
|---|---|
| **Used in this slot before** | Spools that were here earlier |
| **Not loaded** | The rest of your shelf |
| **In another slot** | Spools that are in a printer now. Choosing one asks if you want to move it |

**Two spools that look the same** also show when they were opened or added and their batch, so you can tell them apart.

## Change or unload a spool

Click a slot that has a spool. You can open the spool's page, **Unload** it, or choose another one for this slot.

## The printer's menu

The three dots on a printer have:

- **Log a print**: say what was printed and what it used. See [Prints](Prints.md).
- **Edit printer**: change its name or number of slots.
- **Remove printer**: unloads its spools, which keep their weight. Its prints stay in their history. If you add the printer again later, it's a new one.

## Good to know

- **Load the spool before you print.** Filacrypt looks at what was in the slot when the print started.
- **A spool is in one place at a time.** Loading it somewhere else takes it out of its old slot.
- **A printer with a tag reader** can load spools by itself, through a [connection](Connections.md).
