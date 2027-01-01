# Add a spool

There are two ways: hold a tagged spool to your phone, or type it in. Choose **Add spool** at the top of any page to start.

| | Scan a tag | Type it in |
|---|---|---|
| **Works for** | Spools with an OpenPrintTag, such as new Prusament | Any spool |
| **Works on** | Chrome on an Android phone | Everything |
| **You fill in** | Nothing. You only check it | Brand, name, material and weight |

An iPhone, iPad or computer can't read tags from a website. There you get the form right away.

## Scan a tag

1. Choose **Add spool** on your phone. If it asks to use NFC, allow it.
2. When it says **Listening for a tag**, hold the spool's tag against the back of your phone.
3. Check what came from the tag. You can change anything.
4. If the spool isn't new, untick **Brand new spool** and fill in what's left.
5. Choose **Add to inventory**.

![Waiting for a tag, and what was read from it](images/add-by-tag.webp)

Then choose **Scan another** for the next one, or **View inventory**.

| If it says | Then |
|---|---|
| **This tag is blank** | There is nothing on it. Choose **Enter manually instead** |
| **That's an NFC tag, but not an OpenPrintTag** | It's in another format. Choose **Enter manually instead** |
| **Lost the tag** | Hold the spool still, and try again |
| **Filacrypt needs permission to use NFC** | Click the padlock in the address bar, and allow NFC |

## Type it in

1. Fill in the **Brand**, the **Name**, such as Galaxy Black, and the **Material**.
2. Choose the **Color**. This is what you'll recognize it by, and what [projects](Projects.md) match on.
3. Check **Full weight**: how much filament a new spool of this kind has, without the spool itself.
4. Is it a new spool? Leave **Brand new spool** ticked. If not, untick it and fill in **Weight left**.
5. Add the print temperatures if you know them, and choose **Add to inventory**.

![The form for adding a spool by hand](images/add-by-hand.webp)

**How much is left on a spool I've used?** Slicers and printers tell you what each print took. Or weigh it, and subtract what the empty spool weighs: a spool that weighs 615 g, and 215 g when empty, has 400 g left.

## Good to know

- **A field you leave empty stays empty.** Nothing is made up for you. You can fill it in later on [the spool's page](Spool-page.md).
- **Your usual values are filled in already:** the diameter and the weight of an empty spool come from [Account settings](Account-settings.md).
- **Start with typing instead of scanning** by changing **Default spool entry** in Account settings.
- **Filacrypt only reads tags.** It never writes to them.
- **You need the Create permission** in a workspace you share. Without it, there is no **Add spool**.
