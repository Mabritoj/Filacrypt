# Logs

Every request has an ID, and every line logged for it has that ID. So with one ID, you see everything that happened. The logs are in CloudWatch, one log group for each function.

## Find out what went wrong

1. Get the ID. In the browser, open the developer tools, click the failed request on the Network tab, and copy `X-Correlation-Id` from its response headers.
2. In CloudWatch, open **Logs Insights** and select the groups that start with `/aws/lambda/filacrypt-`.
3. Run this, with your ID:

```
fields @timestamp, service, level, message, reason, status
| filter correlationId = "paste the ID here"
| sort @timestamp asc
```

You see the permission check first, then each step of the function that ran, and the error.

If the answer was a `401`, `403` or `429`, it came from API Gateway itself. Use the `apigw-requestid` header instead. It's the same kind of ID.

## What a line looks like

```json
{
  "level": "INFO",
  "message": "handleUpdateSpool finished",
  "service": "workspace",
  "correlationId": "d4e5...",
  "layer": "orchestrator",
  "step": "handleUpdateSpool",
  "phase": "end",
  "outcome": "ok",
  "durationMs": 41
}
```

Every step writes a line when it starts and one when it ends, with how long it took.

## Questions you can ask

| You want | Put this after `fields ...` |
|---|---|
| Everything that failed | `filter level = "ERROR"` |
| Who was refused, and why | `filter ispresent(reason)` |
| The slowest steps | `filter phase = "end"`, then `sort durationMs desc` |
| One person's workspace | `filter workspaceId = "..."` |

## How long they're kept

30 days. The API's own log has that in its template. The functions' log groups are made by AWS and would stay forever, so you [set it once](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/docs/deployment.md#step-9--keep-logs-for-30-days) after the first deploy.

## Good to know

- **What isn't logged:** sign-in tokens, connection keys, email addresses, and what people ask the assistant.
- **Every API request** also has a line in the API's log, with its route, status and how long it took. Look there for a request that never reached a function.
- **Nothing sends an alert.** Nobody is told when something fails, so look when something seems wrong.

## Where in the code

- Writing the lines, and the ID: [`logger`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/shared/logger/index.ts)
- More about the ID: [`backend-service-layers.md`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/docs/backend-service-layers.md)
