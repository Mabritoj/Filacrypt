# API

The website and plugins use the same API: JSON over HTTPS, at `https://api.` followed by the site's domain. This page is the map. [`docs/api.md`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/docs/api.md) has every route with examples, and [`openapi.yaml`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/openapi.yaml) has it for tools such as Postman.

## Calling it

```
PATCH /workspaces/b1c2.../spools/7f3a...
Authorization: Bearer <your sign-in token, or a connection's key>
Content-Type: application/json

{ "remainingWeightG": 420 }
```

The answer has one thing in it, by name:

```json
{ "spool": { "id": "7f3a...", "remainingWeightG": 420 } }
```

## The routes

**Needs** is what you have to be or may do in that workspace. **+ key** means a connection can use it too. [Sign-in and permissions](Sign-in-and-permissions.md) explains both.

### In a workspace

Every route after the first two starts with `/workspaces/{workspaceId}` too. That part is left out here.

| Route | What it does | Needs |
|---|---|---|
| `GET /workspaces/{workspaceId}` | The workspace and its settings | Member |
| `PATCH /workspaces/{workspaceId}` | Change its settings | Admin |
| `GET /spools` | Every spool | Read |
| `POST /spools` | Add one | Create |
| `GET /spools/{spoolId}` | One spool | Read |
| `PATCH /spools/{spoolId}` | Change it, or correct its weight | Update |
| `DELETE /spools/{spoolId}` | Delete it and its history | Delete |
| `GET /spools/{spoolId}/usage` | Its usage history | Read |
| `GET /printers` | Printers, and what's in their slots | Read + key |
| `POST /printers` | Add one | Admin |
| `PATCH /printers/{printerId}` | Change its name or slots | Admin |
| `DELETE /printers/{printerId}` | Remove it | Admin |
| `GET /printers/{printerId}/slots/{slot}` | What's in a slot, and what was before | Read |
| `PUT /printers/{printerId}/slots/{slot}` | Load a spool, by ID or by tag | Update + key |
| `DELETE /printers/{printerId}/slots/{slot}` | Empty it | Update + key |
| `POST /prints` | Record a print | Update + key |
| `GET /prints/needs-spool` | Prints that wait for a spool | Read |
| `PUT /prints/{printId}/slots/{slot}/spool` | Say which spool it was, or move it to another | Update |
| `GET /members` | Who is in it | Member |
| `POST /members` | Invite someone | Admin |
| `PATCH /members/{userId}/role` | Make someone an admin or a member | Owner |
| `PATCH /members/{userId}/permissions` | Change what they may do | Admin |
| `DELETE /members/{userId}` | Remove them | Admin. Owner, to remove an admin |
| `GET /connections` | The connections | Admin |
| `POST /connections` | Add one. The only time its key is shown | Admin |
| `PATCH /connections/{connectionId}` | Match its printers | Admin |
| `DELETE /connections/{connectionId}` | Disconnect it | Admin |
| `PUT /connections/{connectionId}/printers` | Report which printers it has | That connection |
| `GET /projects` | Every project | Read |
| `POST /projects` | Start one | Update |
| `GET /projects/{projectId}` | One project and its files | Read |
| `PATCH /projects/{projectId}` | Rename it | Update |
| `DELETE /projects/{projectId}` | Delete it | Update |
| `PUT /projects/{projectId}/filament` | Choose spools, or correct a color or material | Update |
| `POST /projects/{projectId}/files` | Add a file | Update |
| `PATCH /projects/{projectId}/files/{fileId}` | Quantity, what's printed, sliced beds | Update |
| `DELETE /projects/{projectId}/files/{fileId}` | Remove it | Update |
| `POST /projects/{projectId}/files/{fileId}/model` | Get a form to upload its 3MF | Update |
| `PUT /projects/{projectId}/files/{fileId}/model` | Say the upload is done | Update |
| `GET /projects/{projectId}/files/{fileId}/model` | Get a link to the 3MF | Read |

Admin always includes the owner.

### About yourself

You only need to be signed in. A connection's key doesn't work here.

| Route | What it does |
|---|---|
| `GET /me` | Your profile, and the workspaces you're in |
| `PATCH /me` | Change your preferences |
| `DELETE /me` | Delete your account |
| `GET /me/deletion-impact` | What has to be decided first |
| `GET /me/notifications` | What's under the bell |
| `PATCH /me/notifications` | Mark as read |
| `GET /me/notification-settings` | Which kinds you get |
| `PATCH /me/notification-settings` | Turn a kind on or off |
| `POST /user/setup` | Your name and username, the first time |

`GET /health` answers without signing in. The [assistant](How-the-assistant-works.md) has its own address, `/chat` on the website's domain.

## When it says no

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "brand can't be blank",
    "fields": [{ "field": "brand", "message": "can't be blank" }]
  }
}
```

| Status | Code | What it means |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Something you sent is wrong. `fields` lists all of it |
| 400 | `RESOLUTION_REQUIRED` | Say first what happens to the workspaces you share |
| 401, 403 | None | Not signed in, or not allowed |
| 404 | `NOT_FOUND` | It isn't in this workspace |
| 405 | `METHOD_NOT_ALLOWED` | There is no such route |
| 409 | `WEIGHT_CHANGED` | A print changed the weight since you read it |
| 409 | `SLOT_CHANGED` | Someone else changed the slot |
| 409 | `PRINT_CHANGED` | Someone else changed the print |
| 409 | `PROJECT_CHANGED` | Someone else changed the project |
| 409 | `FILAMENT_CHANGED` | That filament isn't in the project any more |
| 409 | `SLOTS_IN_USE` | The printer would lose a slot that has a spool |
| 409 | `USERNAME_TAKEN` | Pick another username |
| 409 | `ALREADY_MEMBER` | They are in the workspace already |
| 409 | `PROJECT_FULL` | It has 50 files |
| 409 | `STORAGE_FULL` | The workspace has no room for another model |
| 409 | `MODEL_STORED` | That file has its model already |
| 409 | `MODEL_NOT_UPLOADED` | The upload isn't there, or isn't finished |
| 429 | None | Too many requests. Wait a moment |
| 500 | `INTERNAL_ERROR` | Our fault. The [logs](Logs.md) say why |

Check the `code`, never the message: messages change.

## Good to know

- **The API takes 100 requests a second,** with bursts of 200. That's shared by everyone.
- **Every answer has an `X-Correlation-Id`.** With it, you can find [everything that happened](Logs.md) for that request.
- **Saving the same print twice is safe.** You pick its ID, and the second time you get back what was saved.

## Where in the code

- The routes: [`template.yaml`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/template.yaml)
- Who may use each: [`routeRequirements.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/permission-authorizer/util/routeRequirements.ts)
- What each takes: `util/inputs.ts` in [`workspace`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/workspace/util/inputs.ts), [`projects`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/projects/util/inputs.ts) and [`identity`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/identity/util/inputs.ts)
