# How a print is charged

A print takes its grams off the spool that was in the slot **when the print started**. The print, the new weights and the lines in the usage history are saved together, so either all of it happens or none of it.

```mermaid
flowchart TD
    R["A print is reported"] --> K{"Recorded before?"}
    K -->|Yes| X["Answer with what's saved"]
    K -->|No| T{"Did the printer<br/>read a known tag?"}
    T -->|Yes| S["That spool"]
    T -->|No| L{"Was a spool in the slot<br/>when it started?"}
    L -->|Yes| S
    L -->|No| W["Needs a spool"]
    S --> C["Take the grams off,<br/>add a line to its history"]
```

## Which spool

For each slot the print used, in this order:

1. **The spool that was named,** when someone logs a print by hand.
2. **The spool with the tag the printer read,** if exactly one spool has it.
3. **The spool that was in the slot when the print started.** Every load is kept with from when until when (the `LOAD` rows), so this also works for a print that is reported hours late.
4. **The first spool loaded during the print,** if the slot was empty at the start. Someone may only have said so once the print was running.
5. **Nobody knows.** That part becomes a `NEEDSPOOL` row, and no weight changes until someone picks a spool.

## How much

- **Grams** are used as they are.
- **A length** is turned into grams with the spool's diameter and density. Without a density, the usual one for its material is used, such as 1.24 for PLA.
- **Never below zero.** If a print used more than was left, the spool ends at 0 g and gets the flag `ran_out`.

## When the weight was set by hand

Setting a weight by hand saves when that was, in `weighedAt`. A print that ended **before** it is already counted in that weight, so nothing is subtracted.

**Example:** a print ends at 14:00 and used 40 g. At 15:00 you set the spool to 460 g. At 16:00 the printer finally reports the print. The spool stays at 460 g, and the print is in its history with the flag `already_weighed`.

## Flags

| Flag | When |
|---|---|
| `already_weighed` | The spool was weighed after the print. Nothing was subtracted |
| `weighed_during_print` | It was weighed while the print ran, so part may count twice |
| `spool_changed` | The slot had another spool too during the print |
| `other_material` | The printer named another material than the spool's, and it's a name we know |
| `ran_out` | The print used more than the spool had left |
| `restarted` | The printer restarted, so some of what it used may be missing |

What people see for each is in the manual, under [Prints](Prints.md#what-the-notes-mean). Three of them also [notify someone](Notification-rules.md).

## Moving a print to another spool

The first spool gets its grams back and the other one loses them, in one transaction. Part of it can stay, for a spool that was changed halfway. A spool that was weighed since gets nothing back, because its weight is right already.

What was left after each line in the history isn't trusted from storage. It's worked out again on every read, so a print that arrives late or moves corrects the lines after it.

## Two things at once

Every weight is only saved if it still is what was read. If someone changed it in between, the whole thing starts over with the new weight. So two prints that end together both count, and a weight someone just set is never overwritten.

The reporter picks the print's ID. Sending the same print twice gives the saved one back, and nothing is subtracted again.

## Where in the code

- The rules and the transaction: [`print-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/print-service/index.ts), with lengths and materials in [`filament.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/print-service/filament.ts)
- Which spool was in a slot: `spoolsInSlot` in [`printer-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/printer-service/index.ts)
- The steps of a request: [`handleRecordPrint.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/workspace/orchestrators/handleRecordPrint.ts)
- The usage history: [`usage-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/usage-service/index.ts)
