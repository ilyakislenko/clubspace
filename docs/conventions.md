# Repo conventions (authoritative)

Read the section for the area you're touching **before** writing code, and copy
the nearest existing sibling file — do not invent patterns. If unsure, `grep` for
2–3 existing examples and follow the majority. Determinism > cleverness.

Exact commands are pinned on purpose. Use them verbatim.

---

## 0. Global (applies everywhere)

- **Package manager / runner:** `nx`. Project names: `@clubspace/server`,
  `@clubspace/admin`, `@clubspace/mobile`, `@clubspace/api-client`.
- **Git:**
  - **Never** add tool-generated attribution or "Generated with…" trailers to
    commits or PR bodies.
  - **Always** `git branch --show-current` immediately before any commit — the
    working copy switches branches out-of-band. Never commit to `main`; branch first.
  - PRs are **squash-merged**. One feature = one branch = one PR.
  - Recover an accidental `main` commit by moving pointers (`git branch -f`), never
    `git reset --hard` (the sandbox blocks it anyway).
- **Prisma / DB:** schema changes go via `npx prisma db push --schema apps/server/prisma/schema.prisma`.
  **Do NOT create or commit `apps/server/prisma/migrations/`** (no prod data yet).
  After editing the schema: `npx prisma validate …` then `npx prisma generate …`.
  Give new required columns a `@default(...)` so `db push` backfills cleanly.
- **Tests:** `npx nx test @clubspace/server -- <path-substring>`.
  **Do not** run bare `jest` (the `.cts` config fails under ts-node; the inferred
  nx target sets `TS_NODE_COMPILER_OPTIONS` for it). Nx 24 switches to the terse
  `summary` output when an AI agent runs it — failed task logs are only in the
  file it names; add `--output-style=stream` (or `NX_DEFAULT_OUTPUT_STYLE=stream`)
  when a script greps nx output.
- **Typecheck (the nx target hits a "workspace out of sync" gate — use tsc directly):**
  - server: `npx tsc -p apps/server/tsconfig.app.json --noEmit`
  - admin: `npx tsc -p apps/admin/tsconfig.json --noEmit`
  - mobile: `npx tsc -p apps/mobile/tsconfig.app.json --noEmit`
    (⚠️ `tsconfig.json` in mobile is a **false-clean** — always use `tsconfig.app.json`).
  - server e2e: `npx tsc -p apps/server-e2e/tsconfig.json --noEmit` (also checks the
    server sources the specs import, under the server's own compiler options).
- **Lockfile:** after any dependency change run `bash scripts/check-lockfile.sh`
  (also part of `npm run verify` when Docker is up). The images run the npm of
  `node:22` (npm 10); a lock written by npm 11 can miss entries it needs and every
  Docker build then stops at `npm ci`. Fix: `bash scripts/check-lockfile.sh --fix`.
- **Definition of done for a task:** relevant jest green + the area's tsc clean +
  (if endpoints changed) contract regenerated (§Contract) + committed on a feature branch.

---

## 1. Server — NestJS feature slices

Reference feature to copy: `apps/server/src/features/manage-workspace-events/`.
Reference authz: `apps/server/src/shared/services/rbac.service.ts`.

### Anatomy
One slice per folder `apps/server/src/features/<kebab-name>/`:
- `<name>.feature.ts` — zod input/output schemas + a command class + a Response type.
- `<name>.handler.ts` — `@Feature(X)` class `implements IFeatureHandler<X, Response>`.
- `<name>.controller.ts` — HTTP surface (one controller may host several routes).
- `schemas.ts` — shared zod output schemas + `serialize*` mappers.
- `<name>-utils.ts` — pure helpers (unit-tested directly).
- `<name>.handler.spec.ts` — jest, Prisma mocked as a plain object.

### feature.ts
```ts
export const XInputSchema = z.object({ /* ... */ })
export const XOutputSchema = /* a schema from schemas.ts */
export class XFeature {
  constructor(
    readonly payload: z.infer<typeof XInputSchema>,
    readonly workspaceId: string,
    readonly invokerUserId: string,
    readonly roleName: string | null,     // pass user.role?.name ?? null
    readonly isSuperAdmin: boolean,
  ) {}
}
export type XFeatureResponse = z.infer<typeof XOutputSchema>
```
- **No `z.discriminatedUnion` in a DTO** — `createZodDto` can't build a class from a
  union. Use a flat `z.object` with a `kind` enum + `.superRefine(...)` and narrow in
  the handler with explicit throws. Keeps the contract free of `oneOf`.

### handler.ts
```ts
@Feature(XFeature)
export class XHandler implements IFeatureHandler<XFeature, XFeatureResponse> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbac: RbacService,      // + AuditService / SubscriptionService as needed
  ) {}
  async execute(f: XFeature) { /* ... */ return serializeX(row) }
}
```
- **Authorize in the handler, never trust `@Roles` alone.** Resolve scope once:
  `const ctx = await this.rbac.resolveCoachScope({ userId, workspaceId, roleName, isSuperAdmin })`.
  Then: group writes → `await this.rbac.assertCanWriteGroup(ctx, groupId)`; money/system
  actions → `assertClubAdmin(this.rbac, {...})`, roster/ops actions → `assertSportLead(...)`
  (`shared/access/assert-admin-scope.ts`); scoped reads → `this.rbac.canSeeAllGroups(ctx)`;
  writes to a direction-owned entity (ladder, grading, promotion, achievement, announcement,
  event, course audience; tariffs are club money, `assertClubAdmin`) →
  `await this.rbac.assertCanManageDirection(ctx, current.directionId, payload.directionId)` and
  `COACHING_ROLES` (руководители направлений, `docs/design/2026-11-01-direction-managers.md`;
  pinned by `shared/access/direction-scope-source.spec.ts`). The **owner bypass** lives inside
  `resolveCoachScope` (owner → `admin`). The workspace **owner has no `WorkspaceMember` row** —
  special-case `userId === workspace.ownerId` when a member row is required.
- **Errors:** throw `BadRequestError`/`NotFoundError`/`ForbiddenError` from
  `../../shared/errors/shared.errors`. No bare `throw new Error`.
- **Return mapped DTOs via a `serialize*` helper**, never a raw Prisma entity. Dates →
  `.toISOString()`. Zod output uses `z.iso.datetime()` / `z.iso.date()`.
- **Timezone:** reuse `wallClockToUtc` + `TZDate`. Precedence: event → `event.timezone`;
  group/slot → `gym?.timezone ?? workspace.timezone`. Don't re-implement.
- **Idempotent create on a compound unique:** Prisma `upsert` isn't atomic there — use
  `create` + `catch (P2002) → findUnique` (check `(e as {code}).code === 'P2002'`).
- **Enum values** are passed as string literals (`status: 'ACTIVE'`), matching the codebase.
- **Edit forms and concurrent saves:** an update input that an edit form sends spreads
  `ExpectedUpdatedAtField` (`shared/utils/optimistic-concurrency.ts`); the handler calls
  `claimUnchanged(payload.expectedUpdatedAt, (expected) => tx.<model>.updateMany({ where: { id,
  workspaceId, updatedAt: expected }, data: { updatedAt: new Date() } }))` inside the same
  `$transaction` as the real update, which throws `StaleUpdateError` (409 `STALE_UPDATE`).
  Omitted = last write wins (mobile, MCP). The read endpoint returns `updatedAt`.
- **Counts of people, money and renewals** come only from `domains/metrics/*` and
  `domains/subscriptions/renewal-rules.ts` (the glossary in
  `docs/design/2026-11-08-admin-cleanup.md` B2). A new screen or report reuses those functions;
  never write its own `where` for «students», «active», «awaiting payment» or «renewal due».
- **Platform testers (`User.isTester`)** are hidden from the club and never buy or book
  (`shared/access/tester.ts`). A read that lists or counts *other people* of a club (rosters,
  attendance, analytics, leaderboards, feeds, pickers, recipients, AI data) ANDs
  `visibleMemberWhere` (a `user` relation) / `visibleUserWhere` (a `User` filter; raw SQL already
  joining `"User"` adds `u."isTester" = false`; a bulk scan without that join — the analytics
  history rebuild — never adds one, it excludes `loadClubTesterIds` by id: an extra `User` join
  planned on stale statistics after the demo reset ran for minutes) — `memberRosterWhere` /
  `studentWhere` already do. Reads about the
  caller himself never filter. A member-initiated purchase or booking handler calls
  `await assertNotTester(this.prisma, invokerUserId)` first (403 `TESTER_READ_ONLY`); clients
  hide those buttons on `me.isTester`. A tester's join request is accepted at once, silently
  (`JoinRequestService.requestMembership`). The flag is set in the DB only
  (`UPDATE "User" SET "isTester" = true WHERE email = …`) — there is no platform users area.
- **Call list cache:** a write that changes who is on «Кому позвонить» (contact logged,
  membership removed) calls `CallListCacheService.invalidate(workspaceId)`; everything else
  waits out the 60 s TTL.

### controller.ts
```ts
@Controller('workspaces/:workspaceId/<resource>')
@UseGuards(AuthGuard, WorkspaceMemberGuard, RoleGuard)
export class XController {
  constructor(private bus: FeaturesBus) {}
  // Tier must match the handler's check: assertClubAdmin => CLUB_ADMINS,
  // assertSportLead => SPORT_LEADS (enforced by shared/access/route-tier-consistency.spec.ts).
  @Post() @Roles(SPORT_LEADS) @ZodResponse({ type: XOutputDto })
  async createX(@Param('workspaceId') workspaceId: string, @Body() body: XInputDto,
    @CurrentUser() user: CurrentUserPayload) {
    return this.bus.execute<XFeature, XFeatureResponse>(
      new XFeature(body, workspaceId, user.userId, user.role?.name ?? null, user.isSuperAdmin))
  }
}
```
- **Controller method names must be globally unique** (`createSession`, `assignSubscription`,
  …) — the OpenAPI `operationIdFactory` uses the method key only; generic names collide and
  renumber the whole generated client.
- **DTO class names must be globally unique** (`createZodDto(...)` → schema name). Output DTOs
  get a doubled `Output` suffix in generated types (e.g. `ListPlansOutputOutput`) — expected.
- Guard order is always `AuthGuard, WorkspaceMemberGuard, RoleGuard`; a route of a switchable app
  section adds `FeatureEnabledGuard` right after `WorkspaceMemberGuard` plus `@RequiresFeature('<key>')`
  (paired — enforced by `route-tier-consistency.spec.ts`). It reads the workspace like every guard
  (see below), fails closed without one, and lets owner/staff/super admin through. Never gate a read the
  app fires on every refresh (favorites, achievements): return an empty payload instead. Omit `@Roles` for "any
  workspace member" reads.
- **Which club a request is about** has one rule: `resolveRequestWorkspaceId`
  (`shared/access/resolve-workspace-id.ts`) — path param > query > body, and a request naming two
  *different* clubs is refused with 400. Guards use it; never the JWT. Put the club in the path
  (`@Param('workspaceId')`) whenever you can; a route without `:workspaceId` (e.g. `admin/videos`)
  takes it via `@RequestWorkspaceId()`, so the handler acts on the club the guards authorized. Never
  read `workspaceId` off a `@Query()`/`@Body()` DTO in a controller or `payload.workspaceId` in a
  handler — `shared/access/workspace-id-source.spec.ts` fails on it.
- **Storage keys / URLs from clients:** only accept what the API issued — build and validate keys
  with `shared/utils/storage-keys.ts` (subtitle keys bound to `subtitles/<videoId>/<lang>/`, covers
  to `thumbnails/<videoId>/` or `thumbnails/playlists/<courseId>/` on our own public bucket URL),
  derive public URLs server-side, and re-check a stored key before deleting it.
- **Boolean request fields:** `z.boolean()` for JSON bodies, `strictBoolean()`
  (`shared/utils/strict-boolean.ts`) where a string may arrive (query, form). Never
  `z.coerce.boolean()` — `'false'` coerces to `true`.
- **Tier rule:** two admin tiers. `CLUB_ADMINS` (owner, admin) — money and system: tariffs,
  refunds, payment keys, the ClubSpace subscription, revenue, settings, staff roles, public
  page, integrations/AI tokens, import, exports, audit; the handler calls `assertClubAdmin`.
  `SPORT_LEADS` (owner, admin, head coach) — the sport side across every group: roster of
  students and parents, gyms, renewals, abonements; the handler calls `assertSportLead`.
  Anything touching a staff role (inviting a coach, removing or cutting off staff) also calls
  `assertCanManageRoles` (club admins only). Money figures in shared reads (dashboard, churn,
  AI tools) are stripped server-side with `isClubAdmin`. Coach-scope handlers
  (`resolveCoachScope`) use `COACHING_ROLES` for writes and `STAFF_ROLES` for reads.
  `shared/access/route-tier-consistency.spec.ts` scans every controller, fails on a mismatch
  (a coach would otherwise see the button and always get 403) and pins the full `CLUB_ADMINS`
  route list. There is no `moderator` role; the roles a club admin can grant are
  `GRANTABLE_ROLE_NAMES`.
- **Acting for a dependent (`X-Act-As`):** a guardian may send `X-Act-As: <dependentId>`;
  AuthGuard checks the confirmed `Guardianship` and makes the dependent `user.userId`
  (`user.guardianId` = the guardian; writes are audited as `guardian.actAs`). It is
  accepted on workspace-scoped member routes (never on a `@Roles` tier without `user`)
  and refused on user-level routes unless the method carries `@ActAsAllowed()` — pinned in
  `route-tier-consistency.spec.ts`. Handlers keep using `user.userId`; never read the header.

### Registration
Add the controller to the `controllers` array and each handler to the `providers`
`...handlers` list in `apps/server/src/app/app.module.ts`. Domain services (e.g.
`SubscriptionService`) are direct providers next to `RbacService`.

### Tests
Mock Prisma as a plain object of `jest.fn()`s; assert on the `.mock.calls[0][0]` args and on
returned/serialized shape. Provide a full row fixture when the handler serializes the return
(the serializer touches many fields). Pure `*-utils.ts` get their own direct unit spec.

**Every handler gets a spec covering, at minimum:** the authorization refusal (each role that
must be rejected — the owner bypass is a separate case, owners have no `WorkspaceMember` row),
the not-found path, and each branch of the happy path. A handler with only a happy-path spec
passes while the gate it is supposed to enforce is missing.

Fixtures must reflect what the code under test wrote. A static `UPDATED_ROW` constant makes
"the transfer happened" assert against a literal instead of against behaviour, so the spec
stays green when the handler stops transferring anything.

Coverage is ratcheted (`coverageThreshold` in each `jest.config`), so new code without tests
fails the build. Raise the floor in the same commit that adds the tests.

---

## 2. API contract (regenerate when endpoints/DTOs change)

Run **all** of these and commit their output in the same PR, or CI ("OpenAPI spec in sync" +
typecheck) fails:
1. `npx nx run @clubspace/server:open-api:generate` → commit `open-api.json` (headless, no DB).
2. `npx nx run @clubspace/api-client:types:generate` → commit `libs/api-client/src/openapi/`
   (`index.ts`, `types.gen.ts`, and `schemas/schemas.gen.ts` — the request-body JSON schemas,
   second step of the target, config `libs/api-client/openapi-ts.config.ts`).
3. Rebuild the dist so the apps typecheck locally: `npx tsc -p libs/api-client/tsconfig.lib.json`.
- The admin `apps/admin/src/shared/sdk/` axios SDK is **dead/stale — do not regenerate it.**
  Consume the contract via hand-written `shared/api/*.ts` wrappers (§3/§4).
- Keep the contract free of `oneOf` (see the discriminated-union rule in §1).

---

## 3. Admin — Next.js (`apps/admin`)

Reference page: `.../workspace/[workspaceId]/events/page.tsx`.
Reference wrapper: `apps/admin/src/shared/api/events.ts`.

- **API wrappers** in `apps/admin/src/shared/api/<resource>.ts`:
  ```ts
  import type { ApiTypes } from "@clubspace/api-client"
  import { getApiClient } from "./client"
  export type X = ApiTypes.XOutputDtoOutput
  export const listX = async (p: { workspaceId: string }) =>
    getApiClient().request<{ data: X[] }>({ method: "get", url: `/workspaces/${p.workspaceId}/x` })
  ```
  Signature: `getApiClient().request<TResponse, TBody>({ method, url, params, data })`.
  Derive types from `ApiTypes.*` (never redefine server shapes by hand).
- **Reads many components ask for on one page** (account, club list, club settings and
  billing, content tags/categories, the sidebar membership) go through
  `cachedRead(key, load, ttlMs)` from `shared/api/read-cache.ts` inside the wrapper: callers
  asking while it is in flight share one request. `ttlMs` > 0 keeps the answer, only for
  session-stable data (`/me`, `get-my-workspaces`, `members/me`: 60 s); every write that changes
  a read calls `invalidateReads("<key>")` right after its request (`updateWorkspaceSettings` →
  `settings:<id>` + `workspaces`). Data a page reloads after a save or on a realtime signal
  keeps ttl 0 (shared in flight, never kept). A sign-in/sign-out clears everything.
- **Form limits** (length, min/max, item counts) come from the contract, never typed by hand:
  `FORM_LIMITS.<form>.<field>` in `shared/lib/contract-limits.ts` reads them from
  `@clubspace/api-client/schemas`. Feed the check (`parseIntInput(raw, L.price)`), the error
  text (`от ${L.days.min} до ${L.days.max}`) and the `maxLength` attribute from it. A new field
  lists every body it is sent in (create + update); `contract-limits.spec.ts` fails when they
  disagree. Rules the contract can't carry (zod `refine`, e.g. the slug pattern) stay in the
  form with a comment naming the server rule.
- **Pages** are `"use client"`, `useState`/`useEffect` (no react-query), `useParams()` for ids.
  UI from `@clubspace/ui-kit/ui` (`Button`, `Select`, …). Errors via `errorMessage(e, "…")`
  from `shared/lib/error-message`. Tailwind with tokens: `border`, `muted-foreground`, `card`,
  `primary`, `destructive`. Gate actions with `shared/lib/permissions.ts` (mirror of the server
  tiers): `isClubAdmin(useMyMembership(...))` for money & system (`CLUB_ADMINS`: tariffs,
  payments, billing, settings, roles, import, exports, audit, integrations), `isSportLead` for
  club-wide sport & roster work (`SPORT_LEADS`), `canActOnRole` before inviting with, removing or
  changing the access of a member of a given role (staff roles are club-admin only).
  Every nav item (`navGroups` in `workspace/[workspaceId]/workspace-sidebar.tsx`) declares
  `access: "clubAdmin" | "sportLead" | "lead" | "staff"` (filtered by `visibleNavItems`; `lead` =
  sport lead or direction manager, `staff` = every coach), and a gated section gets a tiny
  `"use client"` `layout.tsx` wrapping children in the matching `ClubAdminGate` /
  `SportLeadGate` / `LeadGate` (`shared/workspace/access-gate.tsx`), so a role opening the URL
  sees a notice and the page never mounts. A section spanning several routes is one nav item with
  `tabs` (sets in `workspace/[workspaceId]/sections.ts`, each tab with its own `access`) and
  renders `<SectionTabs title=… tabs=… />` (`shared/workspace/section-tabs.tsx`) as its header:
  title = sidebar label, tabs are links (the URL is the state). In-page tabs that don't change the
  route keep `role="tablist"` buttons with `?tab=` (see `retention/page.tsx`). On `LeadGate`
  pages read `useDirectionScope(workspaceId)` (`shared/workspace/use-direction-scope.ts`) to hide
  row actions outside `canManageDirection` and pass `allowedDirectionIds` to `DirectionSelect`.
- **Confirmations:** `await confirmDialog({ title, description, destructive })` from
  `shared/ui/confirm-dialog.tsx` (host mounted once in `app/(dashboard)/layout.tsx`); the
  description names what is lost («В группе 21 ученик…»). No `window.confirm`. Component specs
  render `<ConfirmDialogHost />` next to the component.
- **Unsaved changes:** a form or side panel calls `useDirtyGuard(dirty)`
  (`shared/lib/use-dirty-guard.ts`); closing a changed panel (Esc, outside click, «Отмена») goes
  through `await confirmLeave()` (see `EventFormSheet.tsx`).
- **Edit forms send the version they opened with** as `expectedUpdatedAt` (captured when the panel
  opens, not on re-render); on a 409 keep the draft and show `<StaleUpdateNotice>`
  (`shared/ui/stale-update-notice.tsx`) with «Обновить».
- **Moving or adding a route:** the old page file becomes
  `redirectInWorkspace(props, "<new path>")` (`shared/workspace/legacy-redirect.ts`, keeps the
  query), and the admin e2e role table `apps/admin-e2e/src/role-matrix.ts` gets the route
  (`ROLE_MATRIX`) or the redirect (`LEGACY_REDIRECTS`) — the smoke suite derives the rest.
- Prefer a self-contained component (own fetch) over threading state through a large page.
- Verify: `npx tsc -p apps/admin/tsconfig.json --noEmit`. Visual QA needs the app running.

---

## 4. Mobile — Expo / React Native (`apps/mobile`)

Reference screen: `src/features/schedule/ClubScheduleScreen.tsx`.
Reference wrapper: `src/shared/api/groups.ts`.

- **API wrappers** in `src/shared/api/<resource>.ts`, same `getApiClient().request` pattern,
  types from `ApiTypes.*`.
- **Screens:** `useAuth()` → `{ workspace }`; theming via `useTheme()` +
  `useThemedStyles(makeStyles)` (never hard-code colors — use `theme.colors.*`,
  `theme.spacing()`, `theme.radius`, `theme.typography`). Navigation: the five bottom tabs
  (`MainTabs`, `MainTabParamList`) sit under one `Main` screen of the root NativeStack; every
  non-tab screen lives on the **root stack** — add the route to `RootStackParamList` in
  `src/app/navigation.ts` and register it in `src/app/App.tsx`. Tabs are entered only via
  `navigateToTab` / `navigate("Main", { screen }, { pop: true })` — never `navigate("<Tab>")`
  from a pushed screen (it would push a second tab bar). Tab screens stay mounted for the
  app's lifetime, so never memoize "now"/today in a tab (derive dates per render and put the
  date in the cache key). Plain `async` fetch + `useState`; render `<ErrorRetry>` on failure.
  Coach-of-a-group detection: `getMyGroups()` entries where `role === 'coach'`.
- **«Что нового»:** every user-visible release (web deploy or OTA) adds an entry on top of
  `src/features/whats-new/releases.ts` — short member/coach-facing bullets, class/coach words
  via the `(words) => …` form.
- Verify: `npx tsc -p apps/mobile/tsconfig.app.json --noEmit`. Metro strips types,
  so a type error is a runtime crash — never skip the tsc. Behavioral QA needs Expo running.

---

## 5. Prisma schema design (`apps/server/prisma/schema.prisma`)

- Multi-tenant root is `Workspace` (`WorkspaceType` enum: GRAPPLING/FITNESS/YOGA/DANCE/CUSTOM — the
  platform is intentionally multi-discipline; keep new models sport-agnostic). The type only picks the
  club's starting app sections (`defaultFeatureColumnsFor`) and its brand preset (`libs/ui-kit/brand`).
- Rosters key on **`User`**, not `WorkspaceMember` (matches `GroupMember`, `Group.coachId`;
  survives member removal; owner has no member row).
- Two relations between the same pair of models must both be `@relation("Name")`.
- `onDelete`: `SetNull` to preserve history when a parent is deleted (denormalize display
  fields so the row still renders); `Cascade` for owned children; `Restrict` for audit actors.
- Add `@@index` for every filtered/ordered read path; denormalize `workspaceId` onto hot
  child tables when a read is workspace-scoped but the FK path is indirect.
- New enums use string-literal values in queries. Future sport-variable data (ranks, etc.)
  should be **config-driven per workspace**, not a global enum.
- Never add `@unique`/`@@unique` to an EXISTING table — production `db push` refuses it without
  `--accept-data-loss`; put unique data in a new table.
