# Project: Filacrypt

React 19 + TypeScript 5.x single-page application (`webapp/website/`) backed by an AWS SAM Node.js/TypeScript Lambda backend (`webapp/`). Two independent npm projects — no shared `package.json`, no npm workspaces. `codepipeline/` (repo root) holds the CI/CD stack that verifies and deploys both; see **CodePipeline** at the end of this file.

## Repo layout

- `webapp/` — the whole application: backend (`handlers/`, `layers/`, `infrastructure/`, `template.yaml`, `openapi.yaml`), `website/`, and `docs/`. Every path below is relative to `webapp/` unless it says otherwise.
- `codepipeline/` — AWS CodePipeline stack (plain CloudFormation, deployed with `sam deploy`).
- `wiki/` — the pages of the GitHub wiki: a manual for using the site, and how it's built (see **Wiki** below).
- Root keeps only repo-level files: `README.md`, `LICENSE`, `CLAUDE.md`, `.gitignore`, `.gitattributes`.

## Commands

All commands below run from inside `webapp/website/` (`cd webapp/website` first) — see the Backend (AWS SAM) section for the backend commands, which run from `webapp/`.

- `npm run dev` — start dev server (port 3000)
- `npm run build` — production build
- `npm run test` — run all tests with Vitest
- `npm run test -- --run src/components/Button.test.tsx` — run a single test file
- `npm run lint` — ESLint + Prettier check
- `npm run lint:fix` — auto-fix lint issues
- `npm run typecheck` — tsc --noEmit

Always run `npm run typecheck && npm run lint` before committing.

## Architecture

- `website/src/components/` — the design-system primitives (see **Design System** below); `website/src/styles/` — `tokens.css` and the `typography.module.css` roles
- `website/src/features/` — feature modules (e.g. `auth`, `inventory`, `filament-detail`, `account-settings`, `chat`), each with its own components, hooks, and API calls
- `website/src/features/spool-form/` — the one definition of a spool's form fields: labels, units, checks (`spoolForm.ts`), state (`useSpoolForm`) and inputs (`SpoolFields`). The add form (`scan-spool`) and the edit panel (`filament-detail`) only choose which fields to show; a new spool field goes here once. A fact nobody entered stays blank, never a default
- `website/src/features/printers/` — the Printers page, and everything about where a spool is loaded: `LoadedIn` (on the spool page), `LoadPanel` (a spool for a slot), `PlacePanel` (a slot for a spool), and `SpoolPicker`/`useSpoolChoices`, the one searchable list of spools to choose from
- `website/src/features/prints/` — what prints did to spools: `UsageHistory` (on the spool page), `LogPrintPanel` (from a printer's menu), `WaitingPrints` (prints that need a spool, on the Printers page) and `ChooseSpoolPanel`, the one way to say which spool a print used
- `website/src/features/projects/` — print files and the spools for them. `reading/` turns a file into what's saved, one module per format (`threeMf` for PrusaSlicer and plain models, `bambu` for Bambu Studio and OrcaSlicer; `model/readShapes` uses the same rules for the 3D view); `needs.ts` (what a project needs) → `allocate.ts` (which print gets which spool) → `suggest.ts` (what to offer), and `planBeds.ts` (the same for each bed), are plain functions, so a rule changes there and not in a component; `additions.ts` decides what to ask when files are added, and `bedChoices.ts` which bed a sliced file is. `model/` is the 3D view: `readShapes` (what to draw) → `drawShapes` (WebGL 2) → `ModelView` (turning and zooming) → `ModelSection` (on the page, on a tab that `FilesPane` shares with the files). The small pictures of a filament's parts and of a bed come from that same drawing (`takePicture`), so a model is never loaded twice: `ModelSection` reports them by key (`model/pictures.ts`), and `PictureButton` and the dialog (`BedPictures`) show them. Only a model that isn't in the project yet is drawn apart (`pictureBeds`). On a wide screen each side of the page scrolls on its own (`PageShell fitsWindow`), so the tabs stay in line; `api/models.ts` stores and gets the 3MF, and `api/keptModels.ts` keeps the last ones on the device. How close two colors look is `utils/color.ts`
- `website/src/features/chat/`: the assistant. `chatPages.ts` has what each page offers to ask and what "this spool" means there, so a new page may want an entry. What it can look up is in the backend, in `tool-service`: a tool in `definitions.ts`, its input in `input.ts`, what it does in `index.ts` and what the model gets to see in `answers.ts` (its step for the page is in `handlers/chat/util/rounds.ts`). Other apps may use the same tools, so nothing in `tool-service` is about the chat. Cards show only for the spools and projects the model chooses with the chat's own tool (`handlers/chat/util/showCards.ts`). A model may name a workspace, and `run` checks the person's membership on every call; a tool looks only in `scope.workspaceId`. `handlers/__tests__/tools.test.ts` checks every tool for it
- `website/src/hooks/` — shared custom hooks; sign out only through `useSignOut` (it also drops the person's cached data and the models kept on the device) and check for a session with `useSession`
- `website/src/routes/pages.ts` — every page, each in its own download (`lazyPage`); a new page goes here
- `website/src/api/types/` — domain type modules (`openPrintTag.ts`, `spool.ts`, `user.ts`), re-exported from `index.ts`
- `website/src/api/` — API client (`apiRequest`/`apiFind` in `client.ts`), cache keys (`queryKeys.ts`), TanStack Query hooks, and test fixtures (`mock/`)
- `website/src/utils/` — pure utility functions
- `website/src/stores/` — Zustand global state (currently: `themeStore`)

New readable entity (e.g. adding `Printer` fetching): add a fixture to `website/src/api/mock/<entity>.ts` (used only by tests — see `website/src/api/mock/spools.ts` / `mockSpools`), its cache key in `website/src/api/queryKeys.ts`, then a `use<Entity>()`/`use<Entity>(id)` hook in `website/src/api/<entity>.ts` that wraps `apiRequest` in `useQuery` (`apiFind` where a 404 means "none") — see `website/src/api/workspace.ts` for the pattern. Never write a query key or an `if (!response.ok)` by hand. A failure is an `ApiError`; check its `code` (e.g. `SLOT_CHANGED`), never its message. A form puts what the API refused beside its fields with `splitError` (`splitSpoolError` for a spool's), and checks what it can itself with `utils/limits.ts`. Data a printer or someone else can change spreads `refetchOnReturn`, so it's read again when the person comes back to the tab; nothing polls. While the page is open, `hooks/useLiveUpdates.ts` hears what changed and marks it out of date: a new kind of notification goes in `notification-service`, `api/types/notification.ts`, `utils/notificationText.ts` (its words and link) and `NotificationsSection` (its switch); a new kind of message goes in its `outdatedBy` and in the `Change` type on both sides (`api/types/liveUpdate.ts`, `live-update-service`). A page's error screen checks `isLoadingError`, so a failed background read never replaces what's shown. Something that is on every page, or only sometimes shows a list, passes `enabled` so it isn't read for nothing.

## Component Conventions

- Functional components only — no class components
- Use named exports, not default exports
- Co-locate tests: `Button.tsx` → `Button.test.tsx` in the same directory
- Co-locate styles: `Button.tsx` → `Button.module.css` (CSS Modules)
- Props interface named `{Component}Props` — e.g., `ButtonProps`
- Destructure props in the function signature

```tsx
// Good
export function Button({ label, onClick, variant = "primary" }: ButtonProps) {
  return (
    <button className={styles[variant]} onClick={onClick}>
      {label}
    </button>
  );
}
```

## Design System

**How Filacrypt looks and sounds is in `docs/brand.md`: read it before building or restyling a page.** Browse every primitive live, in both themes, at **`/__design`** (`npm run dev`; dev-only, excluded from production builds) — add new primitives there too.

- **Reach for a primitive before writing a local control.** Hand-styling a `<button>`, `<input>`, card, badge or label in a feature module is how the app drifted in the first place.
  - Actions: `Button` (`primary`/`secondary`/`ghost`/`dashed` for an empty slot/`destructive`, `sm`/`md`/`lg`, `loading`, `icon`), `FileButton` (opens the file picker), `IconButton` (icon-only; `label` is required; `lg` is a 44px touch target), icons from `components/icons.tsx`.
  - Forms: wrap a control in `Field` (label + hint + error, wired to the control through context) — `TextInput`, `NumberInput` (optional `unit` suffix), `Select`, `ColorInput`, `Checkbox`, `Switch`, `SegmentedControl` (one-of-many), `Chip` (toggle filters), `Radio` (one of several longer options, in a `<fieldset>`), `Slider` (a number along a line; a scroll that starts on it doesn't move it), `Stepper` (a small whole number, one up or down at a time). `SearchInput` stands alone, without a `Field`. Text controls render at 16px on touch devices so iOS doesn't zoom into them; don't override their font size.
  - Display: `Text` (typography roles + tone), `Card`, `Stat`, `Badge` (`tag` or `status`), `ProgressBar`, `Alert`, `ErrorMessage` (with `onRetry` for a part of a page that didn't load), `LoadError` (a whole page that didn't load; `utils/retryFailed.ts` gets only what failed), `LoadingSpool` (every wait for data, drawn with `VaultSpinner`: `lg` in a centered `PageShell` for a page, `sm` in place for a part of one; never a still placeholder or nothing at all), `EmptyState` (`picture` on a main page), `Picture` (the brand's drawings), `Pagination`, `Tabs`/`TabPanel` (`actions` go at the other end of the tabs; `hidden` keeps a panel that's slow to build), `BrandMark` (the logo; the icons in `public/` are the same drawing on a dark tile, and the sign-in email shows one of them), `SpoolGraphic`, `Avatar` (a person's initial), `ColorSwatch` (a filament color; with `onClick` it's a button for changing it, with `pressed` a toggle).
  - Finding the way: `Breadcrumb`. A page below one of the main ones passes `breadcrumb` to `AppHeader` in every state, also while loading (only the parent then); it never draws its own back link. An action sits beside what it acts on: a page's own menu next to its title, "Add files" beside the Files tab.
  - Folding: `Disclosure` (a row that unfolds, with a summary of what's inside; its inputs stay mounted).
  - Overlays: `Modal`/`ConfirmDialog` (native `<dialog>`; Escape closes, backdrop clicks don't unless `closeOnBackdropClick`), `SidePanel` (the same, along the right edge, for a form longer than a few fields; full screen on phones), `Menu`/`MenuGroup`/`MenuItem` (keyboard-navigable dropdowns), `Popover` (anchored panel; a bottom sheet on phones).
- **Polymorphism, two patterns.** When the element changes _behavior_, it's a discriminated union on the target: `Button`/`IconButton`/`MenuItem` render a router `Link` for `to`, an `<a>` for `href`, else a `<button type="button">` (`ActionElement.tsx`). When only the _tag_ changes, it's an `as` prop typed by `PolymorphicProps` (`Card`, `Text`) — e.g. `<Card as={Link} to={…} interactive>`. Anything that navigates must be a link, never a button with an `onClick` that calls `navigate`.
- **A `className` passed to a primitive sets layout and margins only** (flex, grid placement, width, margin). Never override a primitive's padding, radius, color, font or display that way: it ties in specificity, so the result depends on CSS load order. Use a prop (`size`, `tone`, `padding`) instead; `Card padding="none"` leaves padding entirely to you. If an override is truly needed, scope it (`.parent .child`) so it wins deliberately.
- **Surfaces are separated by lightness, not by a hairline on near-black.** `styles/tokenContrast.test.ts` fails the build if a card gets too close to the page (1.3:1 dark, 1.15:1 light), if text drops under 4.5:1 on any ground it's used on, or if control borders drop under 3:1. The status `-bg` tints are solid colors, not alpha, for the same reason. When adding a color token, add its pairings to that test.
- **Color means something.** Grounds, borders and text are neutral grey (Graphite); copper is the one accent (`--color-brand-fill` for a filled button or chosen option, `--color-brand` for lines and small marks), yellow is `--color-warning`, and blue (`--color-chat-*`) belongs to the assistant alone. Never tint a surface: people compare filament colors on it.
- **Draw a spool with `SpoolGraphic`** (landing hero, sign-in, spool detail); `inked` only on the signed-out pages. Its flange stays light in both themes so dark filament remains visible.
- **Write labels in sentence case.** Caps are a style (`Text variant="label"`/`"eyebrow"`, Field labels), so JSX says `"Net weight"`, never `"NET WEIGHT"` — screen readers may spell out all-caps strings, and tests query the real text.
- Formatting helpers live in `website/src/utils/format.ts` (`humanizeEnum`, `formatCalendarDate` for a picked date, `formatDay` for when something happened, `formatRelativeTime`, `formatHours`) and `utils/units.ts` — don't redefine them per component.

## State Management

- Local state: useState/useReducer
- Server state: TanStack Query (React Query) — never store API data in local state
- Global app state: Zustand stores in `website/src/stores/`
- No Redux — do not introduce Redux or Redux Toolkit

## Testing

- Use Vitest + React Testing Library
- Test behavior, not implementation — query by role, text, or test ID
- Every component should have at least a smoke test (renders without crashing)
- Mock API calls with MSW (Mock Service Worker), never one of our own modules with `vi.mock` (lint fails): test files share a worker's page and modules, which is what keeps the suite fast. `src/test/setup.ts` undoes what a test leaves behind, so a new kind of shared state gets reset there
- Sign-in is faked for every test by `src/test/amplifyAuth.ts`: signed in by default; use `vi.mocked(fetchAuthSession)` for anything else
- `src/App.test.tsx` runs the whole app through its real routes. A new page goes in its route tables
- Place test utilities in `website/src/test/helpers.tsx`
- Run the tests on Node 24, which is what the pipeline uses: jsdom's `Blob` and `File` behave differently with Node's `fetch` classes from one version to the next (`src/test/blobShim.ts`)
- jsdom has no `HTMLDialogElement.showModal()`; `src/test/dialogShim.ts` (installed from `setup.ts`) fills it in and, like browsers, fires `close` asynchronously — await it (`waitFor`) when asserting on a close. Simulate Escape on a dialog with `fireEvent(dialog, new Event('cancel', { cancelable: true }))`. Top-layer rendering, focus trapping and inertness aren't emulated: check overlays in a real browser.
- When a control changes element (button → link), update the _negative_ assertions too — `queryByRole('button', …)` against something that's now a link passes vacuously.

## TypeScript

- Strict mode enabled — do not use `any` unless absolutely necessary with a comment explaining why
- Prefer `interface` over `type` for object shapes
- Use discriminated unions for state machines and complex state
- API response types live in `website/src/api/types/` (re-exported from `index.ts`)

## Responsive Design

- All UI must scale down to phone widths (~320px) — this app is used on tablets/phones (e.g. iPad on the shop floor), not just desktop.
- Breakpoints used across the app: `860px` (collapse multi-column grids to one column, e.g. hero/features/steps) and `640px` (condense nav to logo + primary CTA, scale down large headline/section-title font sizes).
- Any fixed-pixel-width media (SVGs, images) inside a CSS Grid or Flex item must use fluid sizing (`width: 100%; max-width: <intrinsic>px`), not a hard `width: 300px`. A grid/flex item with a fixed-size child won't shrink below that child's size by default, which silently forces horizontal page overflow on narrow viewports — add `min-width: 0` on grid/flex items as a defensive default when they may contain fixed-size or long unbreakable content.
- When verifying UI changes in a browser, check at minimum one phone width (~375px) and iPad portrait (768px) in addition to desktop — the dev server binds to the network (`server.host: true` in `vite.config.ts`) specifically so it can be tested on a real device on the LAN.

## Layout & Theming

- Every page's outer container must render the global `app-container` class (defined in `website/src/index.css`, width from the `--content-max-width` token in `website/src/styles/tokens.css`) alongside its own CSS-module class — e.g. `className={\`app-container ${styles.container}\`}`. Never declare a page-local `max-width` on the container: pages with different widths make the header shift sideways when navigating between them.
- Authenticated app pages (everything except `Landing`) use `website/src/components/AppHeader.tsx` for their top bar (brand mark/name + links to the main pages, listed in its `PAGES` + optional `breadcrumb`, `search` and `actions` + an "Add spool" link + `ProfileMenu`; sticky above 640px) instead of building their own header — keeps the logo's size and position identical across pages. `Landing` keeps its own marketing nav (different links, logged-out) but matches the same brand-mark sizing.
- **Claude Design mockups are not pixel-consistent with each other** — each screen is generated independently, so container widths, header sizing, and spacing all drift slightly between screens even though they look identical at a glance. When implementing a new page from a mockup, treat its layout chrome (container width, header, spacing) as reference only; use the shared conventions above rather than the mockup's literal values.
- Theme: `useThemeStore` (`website/src/stores/themeStore.ts`) holds `'dark' | 'light'`; `App.tsx` syncs it to `document.documentElement`'s `data-theme` attribute on change. All design values live in `website/src/styles/tokens.css`: colors as `var(--color-*)` redefined per theme (e.g. `var(--color-surface)`, `var(--color-text-muted)`), plus theme-independent scales — `--font-sans`/`--font-mono`, `--text-*` sizes, `--radius-*`, `--shadow-*`, `--z-*`. `--font-display` is for the landing page's headlines only. Never hardcode a hex/rgb color, a font name, or `outline: none` in a stylesheet — `src/test/cssGuardrails.test.ts` fails the build on all three. Use `--color-warning` for needs-attention states (low stock) and `--color-destructive` for errors and irreversible actions.
- Themes are keyed on `[data-theme]`, not just `:root`, so a subtree can opt in: the always-dark Landing, Login and Setup render `data-theme="dark"` on their page root (and set `color: var(--color-text)`, since `color` doesn't re-resolve on its own). Never force a look by mutating the global theme store.
- `html { scrollbar-gutter: stable }` is intentional — without it, centered content shifts a few px between pages that do/don't have a vertical scrollbar. Don't remove it.

## Workflow

- On long multi-step work (a page build, a bug fix touching several files), keep a visible task list and mark items done as they finish, so progress is easy to follow across a long session.

## Git

- Conventional commits: feat:, refactor:, docs:, test: (and the other standard types as they fit)
- Branch naming: feature/, bug/
- Feature branches merge locally into `dev` (an integration branch) as each page/feature is completed; `dev` is what eventually goes to `main` via PR
- Always create a PR — never push directly to main

## Do NOT

- Do not use `any` without a justifying comment
- Do not add new dependencies without discussing first
- Do not use inline styles — use CSS Modules. The one exception is runtime data CSS can't know (a spool's color, a progress percentage): pass it as a custom property only, `style={{ '--swatch': hex } as CSSProperties}`, and let the module use `var(--swatch)`.
- Do not use default exports

## Backend (AWS SAM)

Node.js/TypeScript Lambda backend, scaffolded per the `aws-sam` skill (`handlers/`, `layers/common/`, `template.yaml`, `samconfig.toml` in `webapp/` — see the skill's `references/` for full conventions on handler shape, the correlation-ID logger, error responses, and the `template.yaml` review checklist).

### Commands (run from `webapp/`)

- `npm install` — install `webapp/` devDependencies (shared across `handlers/`/`layers/common/` for typechecking and testing; `layers/common/` has its own `npm install`, for the AWS SDK, Zod and the other packages the layer ships. A handler folder has nothing to install: it takes everything from the layer)
- `npm run typecheck` — `tsc --noEmit` over `handlers/` and `layers/common/src/`
- `npm test` — Jest, over every `*.test.ts` under `handlers/` and `layers/common/`
- `sam build` — bundles every handler with esbuild and builds `layers/common/` via its `Makefile`
- `sam local invoke <FunctionLogicalId> -e handlers/<service>/<path>/<name>.event.json` — test a function locally against a sample event
- `sam deploy --config-env dev` / `sam deploy --config-env prd` — deploy; `samconfig.toml` is gitignored (holds real account ID/role ARN/domain/hosted-zone-ID) — copy it from `samconfig.toml.example` and fill in your own values first

**Windows/local-build notes:** `esbuild` must be installed globally (`npm install -g esbuild`) for `sam build` to succeed locally — SAM's esbuild builder only installs a function's production dependencies, never devDependencies, so `esbuild` in a handler's own `package.json` isn't enough. If the AWS SAM CLI isn't on `PATH`, invoke it by its full install path (e.g. `C:\Program Files\Amazon\AWSSAMCLI\bin\sam.cmd`). If `sam` commands fail with "AWS Region was not found," set `AWS_DEFAULT_REGION` (e.g. `AWS_DEFAULT_REGION=us-east-1`) or pass `--region` explicitly. `sam local invoke` requires Docker; without it, `sam build` still fully verifies the bundling pipeline.

### Architecture

- `handlers/<service-name>/` — one Lambda per service/use-case (not per action); `index.ts` routes internally by path/method
- `layers/common/src/<tier>/<package>/` — the shared Lambda layer (`CommonLayer`), one folder per package, grouped by tier (`domain/`, `data/`, `shared/`). The tier folder is source organisation only: every package is published as `nodejs/node_modules/<package>/` and imported by its bare name (e.g. `import { SpoolService } from 'spool-service'`), so package names must be unique across tiers.
  - `shared/` utilities: `logger` (`createLogger(service)`: structured JSON logs, tagged with the current request's correlation ID automatically; `runWithCorrelationId`), `env-config` (`requireEnv()`), `event-utils` (`getUserId`, `parseJsonBody`, `correlationIdFor`), `input-validation` (the only importer of Zod: `inputReader`, `parseInput`, the shared fields and `LIMITS`), `domain-errors` (`httpError(status, code, message, details?)`), `http-response` (`success`, `noContent`, `requestError`, `errorResponse`: every HTTP response, for the web layer and orchestrators only), `dynamo-utils`, `aws-signature` (signs calls to AWS without an SDK client), `workspace-auth` (Cognito ID-token verification only; membership and access rules live in `member-service`)
  - `data/` tier — the only code that touches AWS SDK clients: `data-layer` (DynamoDB table accessor: get/put/update/delete/query/transactWrite/batchDelete), `user-directory` (Cognito), `live-channel` (AppSync Events: sends live updates), `model-store` (S3: the 3MF files of projects), `background-work` (starts another function without waiting), `assistant-model` (Bedrock/Claude streaming; the only importer of `@anthropic-ai/bedrock-sdk`)
  - `domain/` services: `workspace-service`, `spool-service`, `member-service`, `usage-service`, `user-service`, `printer-service`, `print-service`, `connection-service`, `project-service`, `model-service`, `live-update-service`, `notification-service`, `assistant-service` (model ID, system prompt, token limit), and two Domain Facades (constructor-injected subordinates): `account-service`, and `tool-service` (the tools an AI model may call)
- Every handler follows the four-tier service-layer architecture (`handlers/workspace/`, `projects/`, `identity/`, `chat/`, `permission-authorizer/`, `cognito-triggers/`, `model-cleanup/`, `health/`) — keep new handlers to it: `index.ts` (web layer: routing + one error-mapping catch) → `orchestrators/handleX.ts` (one per route) → domain services → data tier. `handlers/__tests__/architecture.test.ts` enforces the layering for every handler and package it finds; `__tests__/routing.test.ts` pins every route (chat, the authorizer, the Cognito trigger and the model cleanup each have a single entry point, so `web.test.ts` / `authorizer.test.ts` / `triggers.test.ts` / `cleanup.test.ts` stand in). A handler with no domain data (the Cognito trigger, health) has no service tier: orchestrators plus `util/`. The authorizer's `ROUTE_REQUIREMENTS` must list exactly the routes `template.yaml` puts behind `PermissionAuthorizer` — `handlers/__tests__/infrastructure.test.ts` fails otherwise, so add both in the same commit. A route that another program may call with a connection's key opts in there (`connections: true`); its orchestrator then takes an `AnyCaller`, and treats a printer ID from a connection as that connection's own (`matchPrinter`). An orchestrator that changes a spool, printer, slot, print or project calls `announce` once, after saving, so open pages hear about it.
- **Every route says what it takes, in its handler's `util/inputs.ts`** (query and body schema, `{}` for nothing); the web layer reads it with `read('METHOD /path')`, so an orchestrator only gets checked, typed input. The schema lives in the service that uses it and is built from `input-validation`'s fields; a new limit goes in its `limits.ts` and in the identical `website/src/utils/limits.ts`. Unknown fields are a 400, and a 400 lists every bad field. A check that needs saved data stays in the service (`invalidInput`). `handlers/__tests__/inputs.test.ts` fails for a route without an entry, or a text, list or number without a limit.
- **Correlation IDs are backend-owned, one per API call.** Each web layer does `const correlationId = correlationIdFor(event)` (API Gateway's `requestContext.requestId`; a caller's `x-correlation-id` is ignored) and runs the request inside `runWithCorrelationId(correlationId, ...)`. Every `createLogger` line during the request, from any orchestrator or service, then carries it, so **never pass `correlationId` into services or log calls** (`handlers/__tests__/architecture.test.ts` enforces this). **Every layer traces itself**: web layers wrap the request in `traceRequest`, each orchestrator is `export const handleX = traceAsync(logger, 'orchestrator', 'handleX', async (...) => {...})`, each service class ends with `traceMethods(Class, logger, 'Class')`, and data-tier calls use `traceAsync(logger, 'data', ...)`. A new orchestrator, service or data call must follow the same pattern (the rules test fails otherwise). The permission authorizer and the handler get the same request ID, responses return it as `X-Correlation-Id`, and API Gateway returns it as `apigw-requestid` (also on its own 401/403s). The Cognito trigger and the model cleanup have no request ID and generate a UUID. See `docs/backend-service-layers.md` → Correlation IDs.
- The layer's `package.json` pins the Bedrock SDK's AWS clients (`overrides`) to the same release as the DynamoDB/Cognito clients, so the layer ships one AWS SDK core; bump them together.
- **A new shared layer package**: put it in its tier folder as `index.ts` + a `package.json` whose `name` is the folder name (`main: index.js`). The `Makefile` builds every package it finds (each with all other layer packages external) and `jest.config.cjs` maps them all from the folders, so only **two places** need editing: `tsconfig.json` `paths`, and the `External` list of every function in `template.yaml` that imports it (otherwise esbuild bundles a second copy into the function; `handlers/__tests__/infrastructure.test.ts` checks it). The architecture tests read each package's tier from its folder (`handlers/__tests__/sources.ts`), so the folder you choose is what they enforce.
- `infrastructure/` — CloudFormation nested stacks for non-SAM-native resources (DynamoDB, Cognito, CloudFront, API custom domain, SES, AppSync, the models bucket), wired into `template.yaml`
- `template.yaml` — root stack: SAM-native resources only (functions, layers, nested-stack references)

Testing is Jest (not Vitest — that's `website/`'s test runner). AWS SDK calls are mocked with `aws-sdk-client-mock`, never hit against real AWS resources in unit tests. Five files in `handlers/__tests__/` check what no single handler can: `wiki.test.ts` (see **Wiki**), `inputs.test.ts` (every route says what it takes, with limits), `infrastructure.test.ts` (`template.yaml` and the pipeline provide what the code needs), `website-contract.test.ts` (types, word lists and events written down on both sides still match) and `api-docs.test.ts` (`openapi.yaml` and `docs/api.md` have every route, error code and spool field; a new one goes in both in the same commit).

## Wiki (`wiki/`)

The GitHub wiki is a copy of `wiki/`: `.github/workflows/wiki.yml` publishes it when `main` changes, and overwrites edits made in the wiki itself. A change to how something works updates its page in the same commit.

It has two parts, and a page belongs to one of them:

- **Manual**, for someone who uses the site: what a page is for, then numbered steps, with the exact words on the buttons in bold. Nothing about how it works inside. A change to a button, a form or a page updates its manual page, and its picture if it looks different.
- **How it's built**, for someone who works on the code: the answer first, then a table or a small Mermaid diagram (about 10 boxes), one real example, and "Where in the code".

For both:

- Plain words, no em dashes, only how it works today: no plans, history or Jira keys.
- A fact lives on one page and the others link to it, also from one part to the other. Link pages as `[Live updates](Live-updates.md)` (publishing drops the `.md`) and code by its full `blob/main` address. A new page also goes in `_Sidebar.md` and `Home.md`.
- Pictures are screenshots in `wiki/images/`: WebP, at twice the size, in the dark theme, with made-up people and spools. Never a real name, email or print file.
- The repo is public, so never write account IDs, ARNs with one, or addresses of real resources.
- `handlers/__tests__/wiki.test.ts` fails when a row type, field, route, function, live message or notification kind isn't on its page, a link or picture leads nowhere, a picture isn't used, or a page isn't in the sidebar.
- Look at a new or changed diagram before committing it: one with a mistake shows up as an error box.

## CodePipeline (`codepipeline/`)

One pipeline stack per environment, from the same `codepipeline/template.yaml` (plain CloudFormation, modelled on ironbear-agentcore's): Source (GitHub via CodeConnections) → Verify → Approve → Deploy. Runbook: `codepipeline/README.md`.

- **Verify** (`infrastructure/scripts/verify.sh`, which also runs locally): template linting, backend typecheck + Jest + `sam build`, and website lint + Vitest + production build, side by side.
- **Deploy** (`infrastructure/buildspec/deploy.yml`): `sam build` + `sam deploy` of `webapp/template.yaml` (passing `--role-arn` the out-of-band CloudFormation execution role), then builds `webapp/website/` with `VITE_*` values read from the app stack's outputs, syncs it to the website bucket and invalidates CloudFront.
- `webapp/samconfig.toml` is gitignored, so the deploy buildspec passes every `sam deploy` setting explicitly from the pipeline stack's parameters — a new app-stack parameter must be added in three places: `codepipeline/template.yaml` (parameter + CodeBuild env var), `deploy.yml` (`--parameter-overrides`), and `codepipeline/samconfig.toml.example`.
- Buildspecs are read from the source artifact at run time — editing them needs no pipeline redeploy. Changing stages, IAM or parameters does: `cd codepipeline && sam deploy --config-env dev|prd` (`codepipeline/samconfig.toml` is gitignored; copy it from the `.example`).
- A new nested stack in `webapp/template.yaml` must also be added to `CodeBuildDeployRole`'s CloudFormation resource list, to `NestedStacks` in `codepipeline/iam/webapp-backend-policy.json` and to `DeployAppStack` in `codepipeline/iam/codepipeline-boundary-policy.json` (nested stacks are scoped by logical ID, never a prefix wildcard).
- `codepipeline/iam/` holds the hand-created policies for the two CloudFormation execution roles: `filacrypt-cfn-deployment` (deploys `webapp/template.yaml`) and `filacrypt-codepipeline-cfn-deployment` (deploys `codepipeline/template.yaml`). A new resource type in either template needs its actions added there.
- Every IAM role in both templates carries a permissions boundary (`codepipeline/iam/webapp-boundary-policy.json`, `codepipeline-boundary-policy.json`), and the deploy roles can't create one without it. A new permission on a Lambda, CodeBuild or pipeline role must be added to its boundary too, or it has no effect. Both are published by hand, so tell the user when one changes.
