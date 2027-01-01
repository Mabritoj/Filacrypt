# Connections

A connection lets another program, such as a Prusa Connect plugin, load spools and report prints for you. You give it a code, and you say which of your printers is which.

It can't see your inventory, members or settings. Only the owner and admins can manage connections.

![A connection and its two printers](images/connections.webp)

## Add one

1. Go to **Account settings**, and the **Connections** tab.
2. Choose **Add connection**, and give it a name. The name is shown with the prints it reports.
3. Copy the **Connection code**, and paste it into the other program. **It's shown only this once.**
4. Once the program has reported its printers, they appear here. Choose which of your printers each one is.

Keep the code to yourself: whoever has it can load spools and report prints in your workspace.

## Match its printers

| You choose | What happens with its prints |
|---|---|
| **Nothing yet** | They're recorded, and wait for you to [choose a spool](Prints.md#when-a-print-needs-a-spool) |
| **One of your printers** | They come off the spools in that printer's slots |
| **Leave out** | They're ignored |

## Stop one

Choose **Disconnect**. Its code stops working right away, and the prints it reported stay. To connect it again, you need a new code.

**Lost the code?** Nobody can look it up, not even the people who run the site. Disconnect it and add a new one.

## Good to know

- **The program itself isn't part of Filacrypt.** This is the door it comes in through. What it can send is in the [API reference](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/docs/api.md).
- **Last used** tells you if the connection still works.
