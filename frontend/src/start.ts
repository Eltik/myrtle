import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { ambientGameTextLang, encodeGameTextLang, GAME_TEXT_HEADER } from "#/lib/api/gamedata";

// A start instance replaces Start's default request middleware, which was exactly this check.
const csrfMiddleware = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" });

/** Every request on the server runs with its game-text `lang` in scope; see `lib/api/game-text-lang.server.ts`. */
const gameTextRequestMiddleware = createMiddleware().server(async ({ request, handlerType, next }) => {
    const { requestGameText, runWithGameText } = await import("#/lib/api/game-text-lang.server");
    return runWithGameText(await requestGameText(request, handlerType), () => next());
});

/** A server function called from the browser tells the server which game text its page reads. */
const gameTextFunctionMiddleware = createMiddleware({ type: "function" }).client(({ next }) => {
    const gameText = ambientGameTextLang();
    return gameText ? next({ headers: { [GAME_TEXT_HEADER]: encodeGameTextLang(gameText) } }) : next();
});

export const startInstance = createStart(() => ({
    requestMiddleware: [csrfMiddleware, gameTextRequestMiddleware],
    functionMiddleware: [gameTextFunctionMiddleware],
}));
