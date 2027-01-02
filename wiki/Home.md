# Filacrypt

Filacrypt keeps track of your filament: which spools you own, where each one is, and how much is left. Scan a tagged spool or add one by hand, load it into a printer, and each recorded print takes what it used off the spool.

![The inventory](images/inventory.webp)

This wiki has two parts: a **manual** for using the site, and **how it's built** for working on the code.

## Manual

| Page | What you'll learn |
|---|---|
| [Getting started](Getting-started.md) | Signing in, and what to set up first |
| [Inventory](Inventory.md) | Seeing and finding your spools |
| [Add a spool](Add-a-spool.md) | By scanning its tag, or by hand |
| [A spool's page](Spool-page.md) | Its weight, history and details, and how to change them |
| [Printers](Printers.md) | Saying which spool is in which slot |
| [Prints](Prints.md) | Logging a print, and fixing one |
| [Projects](Projects.md) | Which of your spools a print needs, and if they have enough |
| [Notifications](Notifications.md) | What the bell tells you |
| [Assistant](Assistant.md) | Asking about your spools, printers, prints and projects in plain words |
| [Account settings](Account-settings.md) | Units, defaults, theme, and deleting your account |
| [Share a workspace](Share-a-workspace.md) | Inviting people, and what they may do |
| [Connections](Connections.md) | Letting a program report prints for you |
| [Troubleshooting](Troubleshooting.md) | What you see, and what to do about it |

## How it's built

| Page | What it explains |
|---|---|
| [How it fits together](How-it-fits-together.md) | The parts, and what happens when you click something. Start here |
| **The backend** | |
| [Backend](Backend.md) | The functions, their layers, and how to add a route |
| [API](API.md) | Every route, who may use it, and every error |
| [Sign-in and permissions](Sign-in-and-permissions.md) | How we know who you are and what you may do |
| [Database](Database.md) | The rows, their keys, and how things are found |
| [Database fields](Database-fields.md) | Every field of every row |
| **How a feature works** | |
| [How a print is charged](How-a-print-is-charged.md) | Which spool loses how much |
| [How projects work](How-projects-work.md) | Reading print files, storing models, and the 3D view |
| [How the assistant works](How-the-assistant-works.md) | The AI model and its tools |
| [Live updates](Live-updates.md) | How an open page changes by itself |
| [Notification rules](Notification-rules.md) | When one is sent, and to whom |
| **The website** | |
| [Website](Website.md) | Its folders, libraries and building blocks |
| [When the website fetches data](Website-data.md) | What is fetched, and what is remembered |
| **Running it** | |
| [Hosting and deployment](Hosting.md) | What runs on AWS, and how it gets there |
| [Logs](Logs.md) | Finding out what went wrong |
| [Testing](Testing.md) | What is checked, and how to run it |
