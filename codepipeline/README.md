# Filacrypt CodePipeline: setup runbook

A CodePipeline (V2) that verifies and deploys `webapp/`: the SAM app stack (`webapp/template.yaml`) and the
React website. Deploy one copy of this stack per environment.

```
Source (GitHub) -> Verify -> Approve -> Deploy
                                          Deploy_App_And_Website  sam deploy + website build/sync/invalidate
```

- **Verify** (`infrastructure/buildspec/verify.yml`) lints every CloudFormation template, then runs the
  backend typecheck, Jest suite and `sam build` side by side with the website lint, Vitest suite and production build.
  The same checks run locally with `bash codepipeline/infrastructure/scripts/verify.sh`.
- **Approve** is automatic by default. Set `EnableManualApproval=true` for a manual gate; prd does this.
- **Deploy** (`infrastructure/buildspec/deploy.yml`) runs `sam deploy --role-arn <CfnDeployRoleArn>`, so
  CloudFormation creates the app's resources, not the CodeBuild role. It then reads the app stack's outputs
  (`ApiUrl`, `UserPoolId`, `UserPoolClientId`, `WebsiteBucketName`, `CloudFrontDistributionId`), builds
  `webapp/website/` with them as `VITE_*` values, syncs the build to the website bucket (hashed `assets/` cached for good, the rest checked on every visit) and
  invalidates CloudFront.

`infrastructure/scripts/install-deps.sh` is shared by both buildspecs. It installs Node 24 (matching the Lambda
runtime), global `esbuild` (needed by `sam build`) and runs `npm ci` in every `webapp/` project that has a
lockfile.

`webapp/samconfig.toml` is gitignored, so the pipeline passes every `sam deploy` setting explicitly from this
stack's parameters: `StackName`, `DomainName`, `HostedZoneId`, `SamArtifactsBucketName`, `SamArtifactsPrefix`
and `CfnDeployRoleArn`. Keep them in line with the matching section of your local `webapp/samconfig.toml`.

| Env | Branch | Starts on                       | Approval |
| --- | ------ | ------------------------------- | -------- |
| dev | `dev`  | every push                      | auto     |
| prd | `main` | manual release only             | manual   |

## Prerequisites

- AWS CLI v2 and SAM CLI, with credentials for the target account.
- A CodeConnections connection to this GitHub repo in the target account and region, with status `Available`.
  The GitHub handshake can only be completed in the console.
- The existing SAM deployment bucket (`webapp/docs/deployment.md`, Step 4).
- Two CloudFormation execution roles, created by hand from [`iam/`](iam/README.md): `filacrypt-codepipeline-cfn-deployment`
  deploys this stack (`role_arn`), and `filacrypt-cfn-deployment` deploys the app stack (`CfnDeployRoleArn`).
- The `filacrypt-codepipeline-boundary-policy` and `filacrypt-webapp-boundary-policy` managed policies, also from `iam/`. Both
  templates set them as permissions boundaries, so deploys fail without them.
- The app's domain and Route53 hosted zone (`webapp/docs/deployment.md`, Step 2).

## Step 1: Fill in `samconfig.toml`

```bash
cd codepipeline
cp samconfig.toml.example samconfig.toml
```

Replace every `<PLACEHOLDER>` in the `[dev]` and `[prd]` sections.

## Step 2: Deploy the pipeline stack

```bash
sam validate --lint --template-file template.yaml --region us-east-1
sam deploy --config-env dev    # and/or --config-env prd
```

`confirm_changeset = true`, so review the changeset before you accept it.

## Step 3: First run

On dev, a push to `dev` starts the pipeline. To start it now, or to release prd:

```bash
aws codepipeline start-pipeline-execution --name filacrypt-dev --region us-east-1
aws codepipeline get-pipeline-state --name filacrypt-dev --region us-east-1 --query "stageStates[].{Stage:stageName,Status:latestExecution.status}" --output table
aws logs tail /aws/codebuild/filacrypt-dev --follow --region us-east-1
```

A first deploy into an empty account creates the ACM certificate and the CloudFront distribution, which takes
15 to 25 minutes. The deploy project's timeout is 60 minutes.

## Day-2 operations

- To change pipeline stages, compute, IAM or parameters, edit `template.yaml` and run
  `sam deploy --config-env <env>` again.
- Buildspecs and `install-deps.sh` need no redeploy: CodeBuild reads them from the source artifact at run time.
- A **new app-stack parameter** goes in three places: a parameter plus a `DeployProject` environment variable
  in `template.yaml`, the `--parameter-overrides` in `deploy.yml`, and `samconfig.toml.example`.
- A **new nested stack** in `webapp/template.yaml` must be added to `CodeBuildDeployRole`'s CloudFormation
  resources, and to `NestedStacks` in `iam/webapp-backend-policy.json` and `DeployAppStack` in
  `iam/codepipeline-boundary-policy.json` (then publish new policy versions). They are listed by logical ID, never as a prefix wildcard.
- To pause automatic deploys, redeploy with `SourceDetectChanges=false`. The pipeline then runs only on
  `start-pipeline-execution` or "Release change".
- If a deploy fails on a permission, the stack event names the action. CloudFormation resource permissions
  belong to the execution role (`filacrypt-cfn-deployment` for the app stack, `filacrypt-codepipeline-cfn-deployment` for
  this one); control-plane, S3 and CloudFront permissions
  belong to `CodeBuildDeployRole` in this template **and** to its permissions boundary
  (`iam/codepipeline-boundary-policy.json`).

## Teardown

```bash
aws cloudformation delete-stack --stack-name filacrypt-dev-pipeline --region us-east-1 \
  --role-arn arn:aws:iam::<YOUR_ACCOUNT_ID>:role/filacrypt-codepipeline-cfn-deployment
```

The artifact bucket and the CodeBuild log group are `DeletionPolicy: Retain` and survive on purpose. The app
stack (`filacrypt`) is separate: remove it with `sam delete --config-env <env>` from `webapp/`.
