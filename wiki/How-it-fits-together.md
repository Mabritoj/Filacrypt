# How it fits together

Filacrypt is a website that talks to an API. The API is a few small Lambda functions, and they keep everything in one DynamoDB table, except 3D models, which are files. There are no servers to look after: AWS runs each part and charges for what is used.

```mermaid
flowchart LR
    B["Your browser"]
    P["A plugin"]
    CF["CloudFront"]
    S3["Website files (S3)"]
    API["API Gateway"]
    L["Lambda functions"]
    DB[("DynamoDB")]
    M["3D models (S3)"]
    AS["AppSync"]
    AI["AI model (Bedrock)"]

    B -->|opens the site| CF --> S3
    B -->|reads and saves| API
    P -->|reports prints| API
    API --> L --> DB
    B -->|"with a link for one file"| M
    L -->|"something changed"| AS
    AS -->|live updates| B
    CF -->|chat| L
    L -->|chat| AI
```

## The parts

| Part | What it does |
|---|---|
| **CloudFront and S3** | Deliver the website's files to your browser |
| **Cognito** | Signs you in with a code by email. There are no passwords |
| **API Gateway** | The front door of the API. Everything except the health check needs a sign-in or a connection's key. It turns away requests when too many come at once |
| **Lambda** | Runs the code, only while there is something to do |
| **DynamoDB** | Stores everything else, in [one table](Database.md) |
| **S3 for models** | Keeps the 3MF files that [projects](Projects.md) show in 3D. Private: a browser needs a link for each file |
| **AppSync** | Holds a connection to each open page, for [live updates](Live-updates.md) |
| **Bedrock** | Runs the AI model behind the inventory assistant |

## The Lambda functions

| Function | Looks after |
|---|---|
| `workspace` | Spools, printers, prints, members and connections |
| `projects` | [Projects](Projects.md): print files, what they need and the spools chosen for it |
| `identity` | Your profile, your account and your notifications |
| `chat` | The inventory assistant |
| `model-cleanup` | Deletes the 3D models of a workspace that is deleted |
| `permission-authorizer` | Runs before every workspace request, and decides if it's allowed |
| `cognito-triggers` | Writes the email with your sign-in code |
| `health` | Answers "I'm up" |

## Example: you load a spool into a printer

1. Your browser asks the API to put the spool in slot 2.
2. API Gateway first asks `permission-authorizer`: is this person signed in, are they a member of this workspace, and may they update filament?
3. `workspace` checks what was sent, then saves the change. The slot, the spool and the record of when it was loaded are saved together, so either all of it happens or none of it.
4. `workspace` tells AppSync that something changed. Other people's open pages hear it and update.
5. Your browser gets its answer and shows the spool in the slot.

If step 4 fails, nothing is lost. The change is saved, and the other pages see it the next time they read.

## Good to know

- **The chat takes its own route.** Its answers arrive word by word, which needs a direct line to the `chat` function through CloudFront. That function checks your sign-in itself.
- **A workspace is what people share.** Every spool, printer and print belongs to one, and permissions are per workspace.
- **What you send is checked first.** Every route has a description of what it takes, and anything else is refused before anything is read or saved. The answer names every field that is wrong, and the website shows it beside that field.
- **Plugins use the same API as the website.** They have a key instead of a sign-in, and can only use a few routes.

## Where in the code

- Everything that gets deployed: [`webapp/template.yaml`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/template.yaml) and [`webapp/infrastructure/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/infrastructure)
- The functions: [`webapp/handlers/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/handlers)
- What each route takes: `util/inputs.ts` in [`workspace`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/workspace/util/inputs.ts), [`projects`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/projects/util/inputs.ts) and [`identity`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/identity/util/inputs.ts), and [the limits](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/shared/input-validation/limits.ts)
- The code they share: [`webapp/layers/common/src/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/layers/common/src)
- The website: [`webapp/website/src/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src)
