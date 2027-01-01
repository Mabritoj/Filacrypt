# Testing

Every part has tests beside it, and the pipeline runs all of them before anything goes live. None of them needs AWS.

| | Backend | Website |
|---|---|---|
| **Runs with** | Jest | Vitest and React Testing Library |
| **Where** | `x.test.ts` beside or under what it tests | `X.test.tsx` beside the component |
| **What's faked** | AWS | The API and signing in |
| **Run it** | `npm test` in `webapp/` | `npm test` in `webapp/website/` |
| **Types** | `npm run typecheck` | `npm run typecheck` |
| **Style** | | `npm run lint` |

To run everything the way the pipeline does:

```bash
bash codepipeline/infrastructure/scripts/verify.sh
```

Use Node 24. Other versions handle files differently, and some website tests fail on them.

## Tests that keep things in line

Some tests don't check what the code does, but that things which belong together still match:

| Test | Fails when |
|---|---|
| `architecture.test.ts` | A file skips a step, such as an orchestrator that talks to DynamoDB |
| `infrastructure.test.ts` | A route, setting or permission is missing from the templates |
| `inputs.test.ts` | A route doesn't say what it takes, or something has no limit |
| `website-contract.test.ts` | The website and the backend no longer agree on a field or a word |
| `api-docs.test.ts` | A route or error isn't in the API docs |
| `wiki.test.ts` | This wiki misses a row, field, route, function or message, or a link leads nowhere |
| `cssGuardrails.test.ts` | A color or font is written outside `tokens.css` |
| `tokenContrast.test.ts` | Text or a border is too hard to see |

## How a website test works

It does what a person does: it looks for a button by its name, clicks it, and checks what's on the screen. The app itself is never replaced by something fake. Only the answers of the API are, with a library called MSW.

```tsx
renderWithProviders(<PrintersPage />);
await user.click(await screen.findByRole('button', { name: 'Add printer' }));
```

`App.test.tsx` does this for the whole app, with its real pages and addresses.

## What tests don't see

They don't draw anything. So look at a changed page in a real browser: at phone, tablet and desktop width, and in both themes.

## Where in the code

- The ones that keep things in line: [`handlers/__tests__/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/handlers/__tests__)
- What the website's tests share: [`website/src/test/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/test)
- What the pipeline runs: [`verify.sh`](https://github.com/Mabritoj/Filacrypt/blob/main/codepipeline/infrastructure/scripts/verify.sh)
