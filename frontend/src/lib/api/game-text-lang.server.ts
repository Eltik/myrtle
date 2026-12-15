import { AsyncLocalStorage } from "node:async_hooks";
import { getCookie } from "@tanstack/react-start/server";
import { fetchManifest, gameTextFromManifest } from "#/lib/i18n/catalog";
import { DEFAULT_LOCALE, GAMEDATA_SERVER_COOKIE, LOCALE_COOKIE, parseLocaleFromPath } from "#/lib/i18n/locale";
import { GAME_TEXT_HEADER, GAME_TEXT_STORE_KEY, gameTextLangFor, type IGameTextLang, parseGameTextLang } from "./gamedata";

type Holder = { [GAME_TEXT_STORE_KEY]?: AsyncLocalStorage<IGameTextLang | null> };

/** One store per process, on a global so a dev reload of this module keeps the store `gamedata.ts` already reads. */
function store(): AsyncLocalStorage<IGameTextLang | null> {
    const holder = globalThis as Holder;
    holder[GAME_TEXT_STORE_KEY] ??= new AsyncLocalStorage<IGameTextLang | null>();
    return holder[GAME_TEXT_STORE_KEY];
}

/**
 * The game text one incoming request reads.
 *
 * A page render works it out the way its bootstrap does: path locale, else the
 * remembered one, then the visitor's server pick. A server function call cannot (its URL
 * is `/_serverFn/...`), so the browser sends the page's value in a header; that value is
 * only kept when the manifest agrees, which bounds every cache keyed on it to the real
 * locales. API routes (`/api/*`: OG cards, images) never read one: their responses are
 * cached by URL and shared by every visitor.
 */
export async function requestGameText(request: Request, handlerType: "serverFn" | "router"): Promise<IGameTextLang | null> {
    if (handlerType === "serverFn") {
        const claimed = parseGameTextLang(request.headers.get(GAME_TEXT_HEADER));
        if (!claimed) return null;
        const manifest = await fetchManifest();
        const verified = gameTextLangFor(
            manifest?.locales.find((l) => l.code === claimed.lang),
            manifest?.default_locale,
            claimed.server,
        );
        return verified?.server === claimed.server ? verified : null;
    }
    const { locale, rest } = parseLocaleFromPath(new URL(request.url).pathname);
    if (rest === "/api" || rest.startsWith("/api/")) return null;
    const manifest = await fetchManifest();
    return gameTextFromManifest(manifest, locale ?? getCookie(LOCALE_COOKIE) ?? DEFAULT_LOCALE, DEFAULT_LOCALE, getCookie(GAMEDATA_SERVER_COOKIE));
}

/** Runs the rest of the request with `gameText` as what `ambientGameTextLang()` answers. */
export function runWithGameText<T>(gameText: IGameTextLang | null, fn: () => T): T {
    return store().run(gameText, fn);
}
