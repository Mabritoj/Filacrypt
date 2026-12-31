# Filacrypt

Filacrypt keeps track of your filament: which spools you own, where each one is, and how much is left. Scan a tagged spool or add one by hand, load it into a printer, and each recorded print takes what it used off the spool.

This wiki explains how it works today. Each page answers one question and takes a few minutes to read.

## Start here

| Page | What it answers |
|---|---|
| [How it fits together](How-it-fits-together.md) | What are the parts, and what happens when I click something? |

## Features

| Page | What it answers |
|---|---|
| [Live updates](Live-updates.md) | How does an open page change by itself? |
| [Notifications](Notifications.md) | What does the bell tell me about, and when? |
| [Print agents](Print-agents.md) | How do two AI agents work out whether I can print something? |

## Under the hood

| Page | What it answers |
|---|---|
| [Database](Database.md) | What is stored, and under which keys? |
| [Website](Website.md) | When is data fetched, and when is it reused? |

## Kept with the code

- [API reference](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/docs/api.md): every route, with examples
- [Deploying Filacrypt yourself](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/docs/deployment.md): from an empty AWS account to a running site
- [The pipeline](https://github.com/Mabritoj/Filacrypt/blob/main/codepipeline/README.md) and [its IAM policies](https://github.com/Mabritoj/Filacrypt/blob/main/codepipeline/iam/README.md)
