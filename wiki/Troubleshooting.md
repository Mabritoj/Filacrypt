# Troubleshooting

Find what you see, and what to do about it. If nothing helps, refresh the page first: that loads everything again.

## Spools and weights

| What you see | What to do |
|---|---|
| **The weight is wrong** | [Correct it](Spool-page.md#correct-the-weight). To see why, look at the usage history |
| **A print came off the wrong spool** | [Move it](Spool-page.md#read-the-usage-history) to the right one |
| **A print didn't come off any spool** | Look at the top of **Printers**: it may [need a spool](Prints.md#when-a-print-needs-a-spool) |
| **There's no Load button on a spool** | You have no printers yet, or the spool's status is Empty or Archived |
| **There's no Add spool button** | You need the Create permission. Ask the workspace's owner |
| **The phone doesn't read a tag** | It only works in Chrome on Android, with NFC turned on in the phone's settings. [More about tags](Add-a-spool.md#scan-a-tag) |

## Projects

| What you see | What to do |
|---|---|
| **No grams, only colors** | Add the sliced files. A 3MF has no grams |
| **Starter color** | Your slicer filled in that color. [Click it](Projects.md#starter-color) to set the real one |
| **No 3D view** | Only a 3MF has one. One that is over 200 MB is added without it, and so is one when your workspace has no room left |
| **A file isn't accepted** | It has to be a `.3mf`, `.gcode` or `.bgcode`. Sliced files only work from PrusaSlicer |

## Messages

| It says | What it means |
|---|---|
| **This slot was just changed** | Someone else loaded it at the same moment. Look at what's in it now, and try again |
| **This print was just changed** | The same, for a print |
| **Something didn't load** | Choose **Try again**. If it keeps happening, the site may be down |
| **Your session has expired** | Sign in again |

## Limits

| What | At most |
|---|---|
| **Slots in a printer** | 20 |
| **Files in a project** | 50 |
| **Beds in a file** | 16 |
| **Copies of a bed** | 99 |
| **Spools for one filament** | 10 |
| **One 3MF with a 3D view** | 200 MB |
| **All stored 3MF files of a workspace** | 5 GB |
| **Weight of a spool** | 25 kg |
