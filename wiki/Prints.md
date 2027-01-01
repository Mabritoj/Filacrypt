# Prints

Each print that is recorded takes what it used off its spools. You can log a print yourself, or let a [connection](Connections.md) such as a Prusa Connect plugin report them.

## Log a print yourself

1. Go to **Printers**, open the three dots on the printer, and choose **Log a print**.
2. Say **What was printed**.
3. Choose **How it ended**: Finished, Failed or Cancelled.
4. Fill in the grams for each spool. Your slicer shows them after slicing. For a print that failed, estimate what it got through.
5. Choose **Log print**.

![Logging a print with two colors](images/log-a-print.webp)

The weights go down right away, and the print is in the usage history of each spool.

**Nothing is loaded?** Then it asks you to load the spool it used first.

## When a print needs a spool

A connection can report a print from a slot that Filacrypt thinks is empty. Then nobody knows which spool it was, and no spool loses any weight yet. The print waits at the top of the **Printers** page, and you get a [notification](Notifications.md).

1. Choose **Choose spool** at the print.
2. Pick the spool it used. If one is in that slot now, it's on top.

The grams come off that spool, and the print moves to its history.

## What the notes mean

A print in a spool's history can have a note. Most of them ask you to check something.

| Note | What to do |
|---|---|
| **Not subtracted, since the spool was weighed after this print** | Nothing. The weight you set already counts it |
| **The spool was weighed during this print** | Check the weight. Part of the print may count twice |
| **The spool was changed during this print** | [Move part of it](Spool-page.md#read-the-usage-history) to the other spool |
| **The printer reported another material** | Check that this is the right spool |
| **It used more than this spool had left** | Check that this is the right spool. Its weight is 0 g now |
| **The printer restarted** | Check the weight. Some of what it used may be missing |

## Example

You print a chess board on tools 1 and 2. It used 96 g of Galaxy Black and 102 g of Cotton White. You log it once, and both spools go down: Galaxy Black from 858 g to 762 g, and Cotton White from 760 g to 658 g.

## Good to know

- **The wrong spool?** Move the print on [the spool's page](Spool-page.md#read-the-usage-history). The first spool gets its grams back.
- **Order doesn't matter.** A print that is reported hours late still goes to the spool that was in the slot when it started.
- **Reporting the same print twice is safe.** It only counts once.

How the weights are worked out is in [How a print is charged](How-a-print-is-charged.md).
