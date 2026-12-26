# frontend (v4)

The from-scratch rewrite of myrtle.moe. v3 lives on `main` (and locally in the ignored `frontend-old/`); nothing here imports from it.

## Stack

| Piece | Choice | Why |
| --- | --- | --- |
| Framework | TanStack Start (Vite 8, nitro) | SSR for SEO and share cards, typed file routes, server routes for the BFF. RSC is optional rather than the default, which suits a data-heavy app that is mostly client interaction. |
| Server state | TanStack Query v5 | The `queryOptions` pattern keeps key and fetcher together, so one definition serves `useQuery`, loaders and SSR dehydration (`@tanstack/react-router-ssr-query`). |
| HTTP | native `fetch` | `AbortSignal.timeout`/`any` cover timeouts and cancellation; a wrapper library adds nothing the 200-line client does not. |
| Contract | ts-rs bindings in `src/types/generated` | Written by `bun run gen:types` from the Rust DTOs and checked by the backend's xtask tests. The backend serves no OpenAPI document, so these are the live contract. |
| Runtime checks | Zod 4 via Standard Schema | Opt-in per endpoint (`.validate(schema)`); any Standard Schema library works. |
| Tooling | TypeScript 7, Biome 2, Vitest 5, Bun | |

Research behind the picks (2026): State of JS 2025 has Next.js most used but with falling satisfaction; State of React 2026 shows TanStack gaining and doubts about server components; TanStack Start reached 1.0 in 2026; Zod leads validation and Standard Schema keeps the choice swappable.

## Commands

```sh
bun install
bun run dev          # http://localhost:3000, backend at BACKEND_URL or http://localhost:3060
bun run test         # vitest
bun run typecheck    # tsc --noEmit
bun run check        # biome
bun run build        # .output/, started with `bun run start`
bun run gen:types    # regenerate src/types/generated from the Rust DTOs
```

Environment:

| Variable | Side | Meaning |
| --- | --- | --- |
| `BACKEND_URL` | server | internal backend address. Required in production (the first backend call throws without it): the public origin would route SSR and BFF calls through the edge and put every visitor in one rate-limit bucket. Dev default `http://localhost:3060`, also the dev proxy target for `/api` |
| `VITE_BACKEND_URL` | build time, both | public backend origin; unset means same-origin `/api` |
| `MIGRATE_V3_SESSION_UNTIL` | server | ISO date, set at launch to launch + 21 days. Until then a v3 `site_token` issued before launch is honoured and reissued as `__Host-site_token`, so v3 visitors stay signed in. Unset: v3 visitors are signed out cleanly. The date and the issue-date check are enforced in code: the old name has no `__Host-` protection. Residual risk, by design: a token minted before launch and kept by an attacker can be planted under the old name until the cutoff |
| `TRUSTED_PROXY_HOPS` | server | proxies in front of this server (default 1, nginx); picks the visitor IP out of `x-forwarded-for` |

## Conventions

- Every `interface` starts with `I` (`IEndpoint`, `ILeaderboardQuery`); Biome's `useNamingConvention` fails the check otherwise. ts-rs output in `src/types/generated` is `type` aliases and keeps its Rust names.
- Query shapes the backend shares live once in `src/api/core/params.ts` (`ILangQuery`, `IPageQuery`): extend them, do not copy their fields.

## The API layer (`src/api`)

```
core/endpoint.ts   GET/POST/... builders: one backend route as typed data
core/client.ts     createClient: URL building, auth header, timeout, error mapping, schema checks
core/errors.ts     APIError (backend answered), TransportError (no answer), ContractError (wrong shape)
core/query.ts      createQueries: queryOptions / infiniteQueryOptions / mutationOptions from an endpoint
core/params.ts     query shapes several routes share (Lang, Paging extractors)
endpoints/impl/*.ts  one file per backend route module (backend/crates/api/src/routes/<module>.rs)
target.ts          where a request goes (backend directly, or the BFF)
bff.ts             the BFF forwarder; mounted at /bff by src/routes/bff/$.ts
match.ts           raw method + path -> declared endpoint (the BFF's allowlist)
index.ts           the app's configured `client` and `api`; import everything from "#/api"
```

### Using it

```tsx
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { api, endpoints } from "#/api";

// component
const { data } = useQuery(api.query(endpoints.announcements.detail, { params: { id }, query: { server: "en" } }));

// route loader: runs on the server for the first page view, so the data ships in the HTML
loader: ({ context }) => context.queryClient.query(api.query(endpoints.operators.ownership, { server: "cn" })),

// offset paging: say where a page keeps its rows and total, the layer counts offsets
const board = useInfiniteQuery(api.infinite(endpoints.leaderboard.leaderboard, (page) => ({ rows: page.entries, total: page.total }), { query: { limit: 50 } }));

// mutation that refreshes every cached variant of the plan list once it succeeds
const remove = useMutation(api.mutation(endpoints.planner.deletePlan, { invalidates: [endpoints.planner.list] }));
remove.mutate({ params: { operator_id: "char_002_amiya" } });
```

The input object is exactly what the route needs, enforced by types: `params` for path placeholders, `query`, `body`, and `server` only on endpoints marked `.server()`. If nothing is required the input is optional.

### Adding an endpoint

Declare it next to its siblings in `endpoints/impl/<module>.ts` (new modules also get a line in `endpoints/index.ts`), mirroring the Rust handler:

```ts
// endpoints/impl/announcements.ts and endpoints/impl/archives.ts, as declared
export const detail = GET("/announcements/{id}").query<IBoardQuery>().returns<Announcement>();
export const network = GET("/archives/network").server().returns<ArchiveNetwork>();
```

- path: the axum route without `/api`, placeholders unchanged (`{id}`, `{*path}`)
- auth: `Caller` extractor = `"required"`, `MaybeCaller` = `"optional"`, neither = omit
- `.server()` when the handler takes `ServerSel`: the client then sends `/api/{server}/...`
- `.returns<T>()` with the ts-rs type; `.text()`, `.blob()`, `.empty()` for other bodies
- import builders by their own names (`GET`, never `GET as get`): the bundler is told those names are pure (`PURE_BUILDERS`, `vite.config.ts`), which is what lets a page ship only the endpoints it uses instead of all of them. `src/api/treeshake.test.ts` fails if either side drifts.
- `src/api/endpoints/coverage.test.ts` compares the table with `backend/crates/api/src/routes`: every route declared once, nothing extra, and the auth mode and `.server()` flag the handler's extractors imply. A new backend route fails it until it is declared here.
- a response type with no ts-rs export is `.returns<Untyped>()`. Fix the gap in Rust (derive `TS`, run `gen:types`), never with a hand-written mirror. `grep -rn Untyped src/api/endpoints` lists the open gaps.

### Auth

The session token is the httpOnly `__Host-site_token` cookie (`site_token` on plain-http dev, where `__Host-` cannot be set), and page code never holds it. `__Host-` stops a sibling subdomain from planting a session of its own. A request middleware (`src/start.ts`, `sessionUpkeep`) keeps the cookies honest on every response: it reissues a v3 cookie inside its window, and clears a token past its own JWT `exp` (or no JWT at all) together with its indicator, so the page shows signed out instead of failing every call. Every session cookie expires with its token, never later.

When a session call through the BFF gets a 401, the BFF checks the token against `/auth/verify` (a 401 can also be a game server's refusal, which must not sign anyone out). If the token is dead it clears the cookies and sets `x-session-ended: 1`; the client then runs `sessionChanged` in this tab and, through the channel, in the others. Server side, the client reads the cookie and calls the backend directly. In the browser, public endpoints go straight to the backend (cacheable, no extra hop) and endpoints that need the session go to `/bff/api/...`, where the frontend server swaps the cookie for a bearer header. `auth_indicator=1` is the readable twin that tells the browser a session exists.

Signing in and out:

```ts
// login endpoints are declared `.startsSession<LoginResponse>()`, last in the chain: the BFF stores the token in
// the cookie and returns `{ uid, server }`, and the mutation drops everything the previous session cached
// (inside its mutationFn, so a caller's own `onSuccess` does not switch that off)
const login = useMutation(api.mutation(endpoints.auth.login));

await signOut(queryClient); // POST /bff/session/end clears the cookies, then the cache
```

`.endsSession()` (account deletion) clears the cookies once the backend says it succeeded. `sessionChanged` also runs every `onSessionChange` listener; the router registers `router.invalidate()` there, so loader data reloads as the new session, and `syncSessionAcrossTabs` (also registered by the router) posts the change on a `BroadcastChannel` so every other tab of the site forgets the old session too. Sign-out ends the session in this browser only: the backend has no revocation route, so a token copied out earlier stays valid until it expires (7 days). Session routes are browser-only: a server render cannot set the cookie, so the client refuses them there. For an account switch outside these paths, call `sessionChanged(queryClient)`: every query from an `optional` or `required` endpoint resets (mounted ones refetch as the new session) and finished mutations are dropped; public data stays.

The BFF forwards only declared endpoints that take a session (auth `optional` or `required`, or `.startsSession()`); anything else is a 404, so public routes cannot use the frontend's address to dodge the backend's per-IP limits. Writes must carry `Sec-Fetch-Site: same-origin` or an `Origin` on this host. It sends the visitor's IP as the single `x-forwarded-for` entry (as SSR calls do), passes `x-session-id` and the `mtl_sid` view cookie, never forwards other cookies or the backend's `set-cookie`, and marks every answer `private, no-store`. Bodies over the route's limit get a 413: a declared length before reading, a streamed one as soon as it passes the limit (2 MiB, or what `.maxBody()` says where the backend raises it; the coverage test reads `DefaultBodyLimit` from the Rust routes). A body still arriving at its deadline gets a 408; the deadline scales with the limit (at least 15 s, ~1 Mbit/s: 16 s for 2 MiB, about 2 minutes for a 16 MiB import). An unreachable backend comes back as the usual error envelope: 503 `SERVICE_UNAVAILABLE`, or 504 `TIMEOUT` when no headers arrive within 35 s, above the backend's 30 s handler limit, and a write is never cut off because the visitor left: only reads pass the browser's abort upstream. Every deadline in the chain is on headers, not bodies, and each waits longer than the one behind it: backend 30 s, BFF 35 s plus the upload deadline, browser client the BFF's budget plus 5 s (40 s for direct calls). A slow write that commits therefore comes back as a success.

Every page served to a visitor with a session cookie is `private, no-store` with `Vary: cookie` (request middleware in `src/start.ts`, decided before rendering), so no shared cache serves one visitor's dehydrated data to another, however late a streamed render fetches it.

### Deploy requirements

- nginx in front of the frontend must accept the bodies the BFF forwards: `client_max_body_size 16m;` on the `myrtle.moe` server block (admin i18n imports are 16 MiB; nginx's default is 1 MiB, and production set none as of 2026-12-20). `proxy_read_timeout` must exceed the longest budget (~170 s for a 16 MiB import); production's 300 s does.
- `BACKEND_URL` set to the backend's internal address; `MIGRATE_V3_SESSION_UNTIL` set at launch.

### Errors, retries, caching

- Branch on `error.code` (`isAPIError(error, "NOT_FOUND")`), never on message text. `GAME_MAINTENANCE` carries `endsAt`.
- `shouldRetry` is the browser's retry policy: network failures, timeouts and 5xx retry twice; 4xx, 429, maintenance, aborts and contract breaks never do. Server renders never retry (`retryPolicy`) and give each call 10 s instead of 40 s, so a dead backend fails a render fast and the browser retries after hydration.
- `client.url(endpoint, input)` builds `<img src>` URLs on the public origin, identical in SSR and hydration. It refuses non-GET and non-public endpoints, which a bare URL cannot authorize.
- Query keys are `["api", path, server, params, query]`. `api.key(endpoint)` is a prefix of every variant, so invalidating it refreshes them all. Default `staleTime` is 60 s; `.stale(ms)` overrides per endpoint. Each SSR request gets its own QueryClient (`src/router.tsx`), so cached data never crosses visitors.
- A `.validate(schema)` mismatch throws in dev and is reported (raw body returned) in production.
