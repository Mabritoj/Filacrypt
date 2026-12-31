# CloudFormation deploy roles

Policy templates for the two CloudFormation execution roles. CloudFormation assumes them to create the resources in each
template. They are created by hand, once per AWS account, because they have to exist before either stack does. These
files replace `AdministratorAccess`.

| Role                                    | Deploys                                                              | Policies to attach                                                                                            |
| --------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `filacrypt-cfn-deployment`              | `webapp/template.yaml`: the backend and the website's infrastructure | `filacrypt-webapp-backend-policy`, `filacrypt-webapp-frontend-policy`, `filacrypt-webapp-backend-role-policy`, and `filacrypt-webapp-agents-policy` for the print agents |
| `filacrypt-codepipeline-cfn-deployment` | `codepipeline/template.yaml`: the pipeline                           | `filacrypt-codepipeline-policy`, `filacrypt-codepipeline-role-policy`                                         |

They are separate so that an app deploy can't change the pipeline. `filacrypt-codepipeline-cfn-deployment` can't touch the app's
resources directly either, but it does control the pipeline that deploys them. The website's files are uploaded by
neither role: the pipeline's `CodeBuildDeployRole` does that.

| File                                | Becomes                                                 | Covers                                                               |
| ----------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------- |
| `trust-policy.json`                 | The trust policy of both roles                          | Lets `cloudformation.amazonaws.com` assume the role                  |
| `webapp-backend-policy.json`        | Managed policy `filacrypt-webapp-backend-policy`        | Nested stacks, Lambda, the common layer, DynamoDB, Cognito, AppSync  |
| `webapp-frontend-policy.json`       | Managed policy `filacrypt-webapp-frontend-policy`       | HTTP API, access logs, website bucket, CloudFront, ACM, Route53, SES |
| `webapp-backend-role-policy.json`   | Managed policy `filacrypt-webapp-backend-role-policy`   | Creating, editing and passing the Lambda function roles              |
| `webapp-agents-policy.json`         | Managed policy `filacrypt-webapp-agents-policy`         | The print agents: AgentCore runtimes, and their roles                |
| `codepipeline-policy.json`          | Managed policy `filacrypt-codepipeline-policy`          | Pipeline, CodeBuild projects, artifact bucket, build logs, agent images |
| `codepipeline-role-policy.json`     | Managed policy `filacrypt-codepipeline-role-policy`     | Creating, editing and passing the pipeline and CodeBuild roles       |
| `webapp-boundary-policy.json`       | Managed policy `filacrypt-webapp-boundary-policy`       | Permissions boundary: the most any Lambda function role can do       |
| `agents-boundary-policy.json`       | Managed policy `filacrypt-agents-boundary-policy`       | Permissions boundary: the most either print agent can do             |
| `codepipeline-boundary-policy.json` | Managed policy `filacrypt-codepipeline-boundary-policy` | Permissions boundary: the most any pipeline or CodeBuild role can do |
| `iam-user-deployment-policy.json`   | Managed policy `filacrypt-iam-user-deployment-policy`   | Your own IAM user: running `sam deploy` in `codepipeline/`           |

Every policy is named `filacrypt-` plus its file name. The `*boundary-policy.json` files are **not attached to either deploy role**: the templates set them as the
`PermissionsBoundary` of the roles they create.

## How the boundaries work

A role's effective permissions are whatever its own policies **and** its boundary both allow. The boundary grants nothing
by itself. The two `*-role-policy.json` files and `webapp-agents-policy.json` only let CloudFormation create a role, or change its policies or trust, when that
role carries the matching boundary. Neither deploy role can remove a boundary or edit any managed policy. So a
template change can't give a role more than its boundary allows, and raising that limit is always a manual step.

## Step 1: Fill in the placeholders

Run this from `codepipeline/iam/` in Git Bash, macOS or Linux, with your own values. The output folder is gitignored
(`*.local`), so real account details stay out of the repo.

```bash
ACCOUNT_ID=123456789012
DOMAIN=example.com
HOSTED_ZONE_ID=Z0000000000000
SAM_BUCKET=your-sam-deployments-bucket
CONNECTION_ARN=arn:aws:codeconnections:us-east-1:123456789012:connection/your-connection-id

mkdir -p rendered.local
for f in *.json; do
  sed -e "s|<YOUR_ACCOUNT_ID>|$ACCOUNT_ID|g" \
      -e "s|<YOUR_DOMAIN>|$DOMAIN|g" \
      -e "s|<YOUR_ROUTE53_HOSTED_ZONE_ID>|$HOSTED_ZONE_ID|g" \
      -e "s|<YOUR_SAM_DEPLOYMENTS_BUCKET>|$SAM_BUCKET|g" \
      -e "s|<CODECONNECTIONS_ARN>|$CONNECTION_ARN|g" "$f" > "rendered.local/$f"
done
grep -l '<' rendered.local/*.json   # should print nothing
```

Use the same values as `samconfig.toml`. The region is fixed to `us-east-1`.

## Step 2: Create the policies and the roles

```bash
cd rendered.local

# Skip create-role for a role that already exists.
for r in filacrypt-cfn-deployment filacrypt-codepipeline-cfn-deployment; do
  aws iam create-role --role-name "$r" --assume-role-policy-document file://trust-policy.json
done

# Boundaries: create only, don't attach.
for b in webapp-boundary-policy codepipeline-boundary-policy agents-boundary-policy; do
  aws iam create-policy --policy-name "filacrypt-$b" --policy-document "file://$b.json"
done

create_and_attach() {   # <role> <policy>...
  local role="$1" p; shift
  for p in "$@"; do
    aws iam create-policy --policy-name "filacrypt-$p" --policy-document "file://$p.json"
    aws iam attach-role-policy --role-name "$role" \
      --policy-arn "arn:aws:iam::$ACCOUNT_ID:policy/filacrypt-$p"
  done
}
create_and_attach filacrypt-cfn-deployment webapp-backend-policy webapp-frontend-policy webapp-backend-role-policy webapp-agents-policy
create_and_attach filacrypt-codepipeline-cfn-deployment codepipeline-policy codepipeline-role-policy

# Your own IAM user, so it can run `sam deploy` in codepipeline/.
aws iam create-policy --policy-name filacrypt-iam-user-deployment-policy --policy-document file://iam-user-deployment-policy.json
aws iam attach-user-policy --user-name <YOUR_IAM_USER> \
  --policy-arn "arn:aws:iam::$ACCOUNT_ID:policy/filacrypt-iam-user-deployment-policy"
```

In the console instead: **IAM > Policies > Create policy > JSON** for each policy and boundary, then
**IAM > Roles > Create role > Custom trust policy** with `trust-policy.json` for each role, and attach the policies
listed for it in the first table. Use the exact names: the templates look the boundaries up by name.

In both `samconfig.toml` files, `role_arn` is the role that deploys that template:

| File                          | Setting            | Role                                    |
| ----------------------------- | ------------------ | --------------------------------------- |
| `webapp/samconfig.toml`       | `role_arn`         | `filacrypt-cfn-deployment`              |
| `codepipeline/samconfig.toml` | `role_arn`         | `filacrypt-codepipeline-cfn-deployment` |
| `codepipeline/samconfig.toml` | `CfnDeployRoleArn` | `filacrypt-cfn-deployment`              |

To change a policy later, edit the file, render it again and publish a new version. IAM keeps at most five versions.

```bash
aws iam create-policy-version --set-as-default \
  --policy-arn "arn:aws:iam::$ACCOUNT_ID:policy/filacrypt-webapp-backend-role-policy" \
  --policy-document file://webapp-backend-role-policy.json
```

Keep the role names. `webapp-backend-policy.json` and `codepipeline-boundary-policy.json` refer to `filacrypt-cfn-deployment`
by name. If you rename a deploy role, never end it in `-codebuild`, `-codebuild-deploy` or `-pipeline`, or put
`FunctionRole-` in it: those are the patterns the deploy roles are allowed to edit.

## Step 3: Migrate an existing deployment

Skip this for a new account. If both stacks were deployed through `filacrypt-cfn-deployment` with `AdministratorAccess`,
keep using it for both until the existing roles have their boundaries. Otherwise a failed first deploy can't roll back,
because the scoped policies don't allow removing a boundary.

1. Create the policies and boundaries (Step 2) **before** pushing the template change. A push to `dev` deploys
   automatically, and it fails if `filacrypt-webapp-boundary-policy` doesn't exist.
2. Deploy both stacks with `AdministratorAccess` still attached, and `role_arn` in `codepipeline/samconfig.toml` still set to
   `filacrypt-cfn-deployment`.
3. Check that every role has its boundary. Each line should end in a policy ARN, not `None`:

   ```bash
   for r in $(aws iam list-roles --query "Roles[?starts_with(RoleName, 'filacrypt-')].RoleName" --output text); do
     echo "$r $(aws iam get-role --role-name "$r" --query Role.PermissionsBoundary.PermissionsBoundaryArn --output text)"
   done
   ```

4. Change `role_arn` in `codepipeline/samconfig.toml` to `filacrypt-codepipeline-cfn-deployment`, in every environment section.
   Leave `CfnDeployRoleArn` as it is.
5. Detach `AdministratorAccess`. Until then the scoped policies have no effect:

   ```bash
   aws iam detach-role-policy --role-name filacrypt-cfn-deployment \
     --policy-arn arn:aws:iam::aws:policy/AdministratorAccess
   ```

Do dev first. If a later deploy reports `AccessDenied`, the stack event names the missing action: add it to the matching
file and publish a new version. If a rollback gets stuck on a permission, reattach `AdministratorAccess`, let the
rollback finish, then fix the policy.

## Step 4: Allow the print agents

Skip this for a new account: Step 2 covers it. An account set up before the agents existed needs two new policies and a
new version of four others. Do it before setting `DeployAgents=true`. From `rendered.local`, after rendering again:

```bash
ACCOUNT_ID=123456789012

aws iam create-policy --policy-name filacrypt-agents-boundary-policy --policy-document file://agents-boundary-policy.json
aws iam create-policy --policy-name filacrypt-webapp-agents-policy --policy-document file://webapp-agents-policy.json
aws iam attach-role-policy --role-name filacrypt-cfn-deployment \
  --policy-arn "arn:aws:iam::$ACCOUNT_ID:policy/filacrypt-webapp-agents-policy"

for p in webapp-backend-policy codepipeline-policy codepipeline-role-policy codepipeline-boundary-policy; do
  aws iam create-policy-version --set-as-default \
    --policy-arn "arn:aws:iam::$ACCOUNT_ID:policy/filacrypt-$p" --policy-document "file://$p.json"
done
```

## What to know

- **The IAM user can only deploy the pipeline stacks.** It can't deploy the app from your machine, start the pipeline or run
  any of the IAM commands above: those need an admin identity. Deploying the pipeline still gives it indirect control
  over the app, so protect its access key.
- **A new permission on a role needs the boundary too.** If a function or build gets `AccessDenied` even though its own
  policy allows the action, the boundary is the likely cause.
- **The deploy roles themselves have no boundary.** They can still change or delete the resources in their own stack, so
  limit who can pass them.
- **One boundary covers all three pipeline roles.** It is as wide as the deploy build needs, which is more than the
  verify build uses.
- **Creating a runtime can't be limited to Filacrypt.** AWS checks it before the runtime has an ID. Changing and deleting
  one is limited to the two agents.
- **`kms:Decrypt` in the web app boundary is a precaution.** It only applies through Lambda, in case decrypting environment
  variables is checked against the boundary. No function role is granted it.
- **Some statements are account-wide.** Cognito user pools, CloudFront distributions, ACM certificates and HTTP APIs get
  random IDs, so they can't be limited to Filacrypt by ARN. The same goes for AppSync APIs. Their two ARN forms
  (`apis/...` and `/v2/apis...`) are both listed, because it isn't confirmed which one AWS checks when CloudFormation
  manages an API. Remove the unused one once a deploy has shown which.
- **No deletes for retained data.** The DynamoDB table and both S3 buckets are `DeletionPolicy: Retain`, so neither role
  has `dynamodb:DeleteTable` or `s3:DeleteBucket`.
- **Names are scoped to the templates.** The app stack must be named `filacrypt`, and `ProjectShortName` must start with
  `filacrypt-`.

## When to update these files

- A new nested stack in `webapp/template.yaml`: add its logical ID to `NestedStacks` in
  `webapp-backend-policy.json` and to `DeployAppStack` in `codepipeline-boundary-policy.json`.
- A new permission on a Lambda role (including a new Bedrock model): add it to `webapp-boundary-policy.json`.
- A new permission on an agent's role, or another model for them: `agents-boundary-policy.json`.
- A new print agent: its runtime's name in `ManageRuntimes` in `webapp-agents-policy.json`, and in `CallFilamentAgent` in
  `agents-boundary-policy.json` if other agents call it.
- A new permission on a pipeline or CodeBuild role: add it to `codepipeline-boundary-policy.json`.
- A new Lambda function: its logical ID must end in `Function` and its `FunctionName` must start with `filacrypt-`.
- A new AWS managed policy on a function role: add its ARN to the condition of
  `AttachFunctionRoleManagedPolicy` in `webapp-backend-role-policy.json`, and its actions to `webapp-boundary-policy.json`.
- A new resource type, or a new feature on an existing one (such as KMS keys, VPC config or reserved concurrency): add
  its actions.
