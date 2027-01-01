# Sign-in and permissions

Cognito checks who you are, with a code it sends to your email. Then a small function of our own checks, for every request to a workspace, if you may do that there. Connections have a key instead.

```mermaid
flowchart LR
    B["Browser, with a<br/>sign-in token"] --> G["API Gateway"]
    P["Plugin, with a key"] --> G
    G -->|"/workspaces/..."| A{"permission-authorizer"}
    G -->|"/me, /user/setup"| C{"Cognito token valid?"}
    A -->|No| X["403"]
    A -->|Yes| H["workspace, projects"]
    C -->|No| Y["401"]
    C -->|Yes| I["identity"]
```

## Signing in

1. You fill in your email, and the website asks Cognito for a code.
2. Cognito has `cognito-triggers` write the email, and sends it through SES.
3. You type the 8 digits. Cognito answers with an ID token and a refresh token.
4. The ID token goes along with every request. It's good for an hour, and the browser gets a new one by itself.

There are no passwords, and nobody can sign up by themselves: [an account is made by hand](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/docs/deployment.md#step-7--create-your-user-account). The first time someone signs in, `POST /user/setup` creates their profile, their username and their own workspace, all at once.

## May you do this?

`permission-authorizer` runs before every request that starts with `/workspaces/`. It asks, in this order:

1. **Is the token real?** It checks Cognito's signature.
2. **Do we know this route?** One that isn't on its list is refused.
3. **Are you a member of this workspace?** It looks up your `MEMBERSHIP` row.
4. **Does your role or permission allow it?**

| Rule | Who passes |
|---|---|
| `member` | Everyone in the workspace |
| `filament` | The owner, admins, and members who have that permission: create, read, update or delete |
| `ownerOrAdmin` | The owner and admins |
| `ownerOnly` | The owner |
| `removeMember` | The owner can remove anyone else, an admin only plain members |
| `connectionItself` | Only the connection in the path |

Nothing is kept from one request to the next. So when someone is removed or loses a permission, that counts from their next request. Which route has which rule is on the [API](API.md) page.

**Example:** a member without the Delete permission sends `DELETE /workspaces/b1c2.../spools/7f3a...`. The function finds their row, sees `delete: false` and refuses. The `workspace` function never runs, and the log says `FILAMENT_PERMISSION_MISSING`.

## Keys for connections

- **A key** looks like `filacrypt_{connectionId}_{secret}`. Only a hash of the secret is stored, so nobody can look it up later.
- **It's good for one workspace,** and only for the routes a plugin needs: reading printers, loading and emptying slots, recording prints, and reporting its own printers.
- **It stops at once** when the connection is deleted.
- **The code people paste** is the key, the workspace's ID and the API's address in one piece of text.

## Two other doors

| Door | How it's guarded |
|---|---|
| **The assistant** (`/chat`) | It doesn't go through API Gateway, so `chat` checks the token and the Read permission itself, with the same code |
| **Live updates** | AppSync checks the token, and only lets you listen to your own channel |

## In the website

The website hides what you can't use, such as **Add spool** without the Create permission. That's only to be helpful. The API decides.

## Where in the code

- Cognito: [`cognito.yaml`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/infrastructure/cognito.yaml), and the email in [`cognito-triggers`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/handlers/cognito-triggers)
- The decision: [`permission-authorizer`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/handlers/permission-authorizer), with the rules in [`member-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/member-service/index.ts)
- Keys: [`connection-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/connection-service/index.ts)
- Signing in on the website: [`features/auth/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/auth)
