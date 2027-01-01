# Hosting and deployment

Everything runs on AWS, and everything is written down as code: deploying creates or changes it. A push to `dev` is checked and goes live in the test environment by itself. `main` goes live when someone starts it and approves.

```mermaid
flowchart LR
    G["GitHub"] --> V["Verify<br/>tests and builds"]
    V --> A["Approve"]
    A --> D["Deploy"]
    D --> S["AWS resources<br/>sam deploy"]
    S --> W["Website<br/>build and upload"]
```

## The steps

| Step | What happens |
|---|---|
| **Verify** | Checks the templates, then runs all tests and builds of the backend and the website side by side |
| **Approve** | By hand for `main`. Skipped for `dev` |
| **Deploy** | Updates the AWS resources, builds the website with their addresses, uploads it, and clears CloudFront's copies |

| Environment | Branch | Starts |
|---|---|---|
| `dev` | `dev` | With every push |
| `prd` | `main` | By hand |

To run the same checks on your own computer:

```bash
bash codepipeline/infrastructure/scripts/verify.sh
```

## What gets deployed

`template.yaml` has the functions, the shared layer and the API. The rest is in smaller templates:

| Template | What's in it |
|---|---|
| `dynamodb.yaml` | [The table](Database.md). Kept if the stack is deleted, and can go back to any second of the last 35 days |
| `cognito.yaml` | [Who can sign in](Sign-in-and-permissions.md) |
| `ses.yaml` | Sending the sign-in email from your own domain |
| `cloudfront.yaml` | The website's files and address, and the path to the assistant |
| `api-domain.yaml` | The API's address |
| `live-updates.yaml` | [AppSync](Live-updates.md) |
| `models.yaml` | [The private storage for 3D models](How-projects-work.md#storing-a-model) |

The pipeline is a stack of its own, in `codepipeline/`.

## Permissions in AWS

- **Each function has only what it needs.** `health` can't touch the table, and only `chat` can use the AI model.
- **Nothing can get more than its limit.** Every role has a permissions boundary: a list of the most it can ever have. So a new permission goes in two places, the role and the boundary.
- **The boundaries and deploy roles are made by hand,** and the pipeline can't change them.

## Good to know

- **A bad deploy undoes itself.** If a resource can't be made, CloudFormation puts everything back.
- **You don't pay for idle servers.** The functions, the table and the API cost something only when they're used.
- **Files of the website have their content in the name.** So a browser can keep them for good, and a new version is always picked up.

## Doing it yourself

- [Deploying Filacrypt yourself](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/docs/deployment.md): from an empty AWS account to a running site
- [The pipeline](https://github.com/Mabritoj/Filacrypt/blob/main/codepipeline/README.md), and [its IAM policies](https://github.com/Mabritoj/Filacrypt/blob/main/codepipeline/iam/README.md)

## Where in the code

- The app: [`template.yaml`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/template.yaml) and [`infrastructure/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/infrastructure)
- The pipeline: [`codepipeline/`](https://github.com/Mabritoj/Filacrypt/tree/main/codepipeline), with the deploy steps in [`deploy.yml`](https://github.com/Mabritoj/Filacrypt/blob/main/codepipeline/infrastructure/buildspec/deploy.yml)
