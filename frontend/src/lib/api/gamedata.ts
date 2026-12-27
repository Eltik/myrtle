/**
 * Which Arknights client the game-data endpoints should read.
 *
 * Every game-data route on the backend exists in two shapes: `/static/operators`
 * (the deployment's default client) and `/{server}/static/operators` (an explicit
 * one). The i18n manifest pins each locale to a client via `gamedata_server`, so
 * `/ja/operators` can show Japanese operator names instead of English ones under
 * translated chrome.
 *
 * Two rules keep this from breaking English:
 *
 * 1. {@link gamedataPath} returns the *unprefixed* path for the default server,
 *    so an English render's requests carry no server segment.
 * 2. {@link gamedataKey} contributes the server to every game-data query key,
 *    and *nothing* for the default server, so English cache entries keep the
 *    keys they already had while `ja` (-> `jp`) can never be served out of them.
 *
 * A locale with no game client of its own (fr, de) can read a community translation
 * of its server's text instead: {@link gamedataPath} adds `lang` and {@link gamedataKey}
 * a `lang:` segment, both from {@link ambientGameTextLang}, so no call site changes.
 */

/** The game regions the backend can serve, matching its `Server` enum. */
export const GAMEDATA_SERVERS = ["en", "jp", "kr", "cn", "tw", "bili"] as const;

export type GamedataServer = (typeof GAMEDATA_SERVERS)[number];

/**
 * The server reached by the unprefixed routes. This is `en` because that is
 * what the deployment's `SERVERS`/`BIN_SERVER` default to.
 */
export const DEFAULT_GAMEDATA_SERVER: GamedataServer = "en";

export function isGamedataServer(value: string | null | undefined): value is GamedataServer {
    return value != null && (GAMEDATA_SERVERS as readonly string[]).includes(value);
}

/**
 * Narrow an arbitrary string (a manifest value, or a `server` that crossed a
 * server-function boundary) to a server we can actually route to.
 *
 * An unrecognised value collapses to the default rather than throwing: a
 * mis-typed `gamedata_server` row should degrade to English data, not take the
 * page down.
 */
export function resolveGamedataServer(value: string | null | undefined): GamedataServer {
    return isGamedataServer(value) ? value : DEFAULT_GAMEDATA_SERVER;
}

/**
 * The backend path for one game-data resource on one server.
 *
 * `gamedataPath("en", "/operators/index")` -> `/operators/index`
 * `gamedataPath("jp", "/operators/index")` -> `/jp/operators/index`
 *
 * It also carries `lang` to the text endpoints when this render reads a community
 * translation of that server's text (see {@link ambientGameTextLang}), which is why no
 * call site passes it: every game-data request already goes through here.
 */
export function gamedataPath(server: string | null | undefined, path: string, gameText: IGameTextLang | null = ambientGameTextLang()): string {
    const resolved = resolveGamedataServer(server);
    const suffix = path.startsWith("/") ? path : `/${path}`;
    const routed = resolved === DEFAULT_GAMEDATA_SERVER ? suffix : `/${resolved}${suffix}`;
    return gameText?.server === resolved && isGameTextPath(suffix) ? withQueryParam(routed, "lang", gameText.lang) : routed;
}

/**
 * The server segment of a query key.
 *
 * Spread it into the key (`["operators", "index", ...gamedataKey(server)]`).
 * It is empty for the default server on purpose: English keys carry no server
 * segment, while no two servers can still share a cache entry. A render reading a
 * community translation of that server adds `lang:<code>`, so translated text and
 * the game's own never share an entry either.
 */
export function gamedataKey(server: string | null | undefined, gameText: IGameTextLang | null = ambientGameTextLang()): readonly string[] {
    const resolved = resolveGamedataServer(server);
    const segments: string[] = resolved === DEFAULT_GAMEDATA_SERVER ? [] : [resolved];
    if (gameText?.server === resolved) segments.push(`lang:${gameText.lang}`);
    return segments;
}

/**
 * A locale whose community translation of one server's game text a render reads: the
 * backend's `lang` query param. It only applies to requests for `server`; a CN-pinned
 * operator on a French page still reads plain CN.
 */
export interface IGameTextLang {
    lang: string;
    server: GamedataServer;
}

/** The manifest fields {@link gameTextLangFor} reads; `game_text` is absent on a backend older than it. */
interface IGameTextLocaleRow {
    code: string;
    gamedata_server: string;
    game_text?: boolean;
}

/**
 * The `lang` a render sends, or `null`: only when the locale has community game text
 * (`game_text`), is not the source, and the visitor reads that locale's own server. A
 * visitor who picked another server gets that server's own text, untouched.
 */
export function gameTextLangFor(row: IGameTextLocaleRow | undefined, sourceLocale: string | undefined, activeServer: string): IGameTextLang | null {
    if (!row || row.game_text !== true || row.code === (sourceLocale ?? DEFAULT_GAMEDATA_LOCALE)) return null;
    if (!isGamedataServer(row.gamedata_server) || row.gamedata_server !== activeServer) return null;
    return { lang: row.code, server: row.gamedata_server };
}

/** The source locale when the manifest is unavailable; mirrors `DEFAULT_LOCALE` without importing the i18n layer. */
const DEFAULT_GAMEDATA_LOCALE = "en";

/**
 * The endpoints whose text the backend translates: the static tables, including voices, the operator
 * index, roster and records, one enemy, and one stage's detail. Anything else would only
 * fork the backend's cache on a param it ignores.
 */
const GAME_TEXT_PATHS: readonly RegExp[] = [/^\/static\/(?:operators|skills|modules|materials|stages|zones|enemies|handbook|voices)$/, /^\/operators\/(?!recruitment$|ownership$|cn-changes$)[^/]+$/, /^\/voices\/[^/]+$/, /^\/enemies\/[^/]+$/, /^\/stages\/[^/]+\/detail$/];

/** Whether an unprefixed backend path is one of the translated text endpoints. */
export function isGameTextPath(path: string): boolean {
    const bare = path.split(/[?#]/, 1)[0];
    return GAME_TEXT_PATHS.some((re) => re.test(bare));
}

/** `path` with `key=value` appended to its query string, before any fragment. */
export function withQueryParam(path: string, key: string, value: string): string {
    const hashAt = path.indexOf("#");
    const base = hashAt < 0 ? path : path.slice(0, hashAt);
    const hash = hashAt < 0 ? "" : path.slice(hashAt);
    const sep = !base.includes("?") ? "?" : base.endsWith("?") || base.endsWith("&") ? "" : "&";
    return `${base}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}${hash}`;
}

/**
 * Where a server function call from the browser carries the page's {@link IGameTextLang}:
 * the call's own URL says nothing about the page's locale. The server checks it against
 * the manifest before using it (`game-text-lang.server.ts`).
 */
export const GAME_TEXT_HEADER = "x-myrtle-game-text";

const GAME_TEXT_VALUE = /^([a-z]+):([a-z]{2}(?:-[A-Za-z]{2,4})?)$/;

/** `en:fr`: the form the header and the document attribute carry. */
export function encodeGameTextLang(value: IGameTextLang): string {
    return `${value.server}:${value.lang}`;
}

export function parseGameTextLang(raw: string | null | undefined): IGameTextLang | null {
    const match = raw ? GAME_TEXT_VALUE.exec(raw) : null;
    if (!match || !isGamedataServer(match[1])) return null;
    return { server: match[1], lang: match[2] };
}

/**
 * The per-request store the server installs (`game-text-lang.server.ts`), found through a
 * global rather than an import so this module stays free of server-only code.
 */
export const GAME_TEXT_STORE_KEY = Symbol.for("myrtle.gameTextLang");

interface IGameTextStore {
    getStore(): IGameTextLang | null | undefined;
}

/**
 * This render's {@link IGameTextLang}. In the browser it is the `data-game-text` the
 * server rendered on `<html>`: one visitor per page, and a language or server switch is
 * a full page load, so the attribute cannot go stale. On the server it is the request's
 * own value from an `AsyncLocalStorage`, never module state, so concurrent renders for
 * different visitors cannot see each other's.
 */
export function ambientGameTextLang(): IGameTextLang | null {
    if (typeof document !== "undefined") return parseGameTextLang(document.documentElement.dataset.gameText);
    const store = (globalThis as { [GAME_TEXT_STORE_KEY]?: IGameTextStore })[GAME_TEXT_STORE_KEY];
    return store?.getStore() ?? null;
}

/**
 * Which server one operator's data lives on.
 *
 * `/operators/{id}` tags every operator with the client it resolved on, and a
 * CN-exclusive operator exists *only* there - so that pin wins over the locale.
 * Everything else follows the locale's server, which is what makes a `ja`
 * render show Japanese names instead of English ones.
 */
export function operatorGamedataServer(operatorServer: string | null | undefined, localeServer: string | null | undefined): GamedataServer {
    return operatorServer === "cn" ? "cn" : resolveGamedataServer(localeServer);
}
