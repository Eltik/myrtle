# i18n conventions

Read this before adding or changing any user-facing string.

## The shape

Three files per component that has text:

1. **`Foo.messages.ts`** — colocated, declares the English text.
2. **`Foo.tsx`** — calls `t("key")`; contains no English.
3. **`source-catalog.json`** — generated. Never hand-edit. `bun run i18n:extract`.

```ts
// Foo.messages.ts
import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "operators";

export const messages = {
    "filters.empty": {
        text: "No operators match your filters.",
        description: "Empty state under the operator grid when every result is filtered out.",
    },
    "list.count": {
        text: "{count, plural, one {# operator} other {# operators}}",
        description: "Result count above the grid.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
```

```tsx
// Foo.tsx
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages } from "./Foo.messages";

export function Foo({ total }: { total: number }): React.ReactElement {
    const t: TypedT<typeof messages> = useT("operators");
    return <p>{t("list.count", { count: total })}</p>;
}
```

The `TypedT<typeof messages>` annotation is what turns a typo into a compile
error. The `import type` means the messages module is erased from the bundle —
English text and translator notes never ship to the client; they reach runtime
only through the generated catalog.

## Namespaces

One per feature area, matching `components/`. A namespace is the unit a
translator works through and the unit a route can lazily load, so keep a
string in the namespace of the screen it appears on.

| namespace | covers |
|---|---|
| `common` | `components/ui/**`, `Footer`, `NotFound`, `LocaleSwitcher` — anything reused everywhere |
| `nav` | `components/header/**`, `lib/registry/**` |
| `meta` | page titles and descriptions passed to `seo()` in `routes/**` |
| `home` | `components/home/**` |
| `operators` | `components/operators/**` |
| `user` | `components/user/**` |
| `tools` | `components/tools/**` |
| `tierLists` | `components/tier-lists/**` |
| `stages` | `components/stages/**` |
| `story` | `components/story/**` (the reader and the story library) |
| `gallery` | `components/gallery/**` (In-Game Music) |
| `enemies` | `components/enemies/**` |
| `archives` | `components/archives/**` (the Archives: network, dossiers, statistics) |
| `gacha` | `components/gacha/**` |
| `stats` | `components/stats/**` |
| `changelog` | `components/changelog/**` |
| `skins` | `components/skins/**`, `components/export/**` |
| `settings` | `components/settings/**` |
| `oauth` | `components/oauth/**` (the consent page another site sends a player to) |
| `legal` | `components/legal/**` |
| `admin` | `components/admin/**` |

## Rules

**English output must not change.** Every conversion is a refactor, not a
rewrite. With only `en` enabled the rendered page must be byte-identical:
same words, same punctuation, same ellipsis character, same surrounding
whitespace. JSX collapses whitespace in some positions and preserves it in
others — check the significant spaces around inline elements.

**Translate what a person reads or hears.** That includes visible text,
`aria-label`, `alt`, `title`, `placeholder`, `label`, tooltip content, toast
titles and descriptions, empty states, validation messages, button and menu
labels, and option lists in `constants.ts` / registry modules.

**Do not translate** developer-facing strings that never reach a user:
`throw new Error("useSidebar must be used within a SidebarProvider")`,
`console.*`, `data-*` attribute values, `className` strings, query keys,
route ids, analytics event names, or an English word being used as an API
value (`sort=name`).

**Do not translate Arknights game vocabulary.** Operator names, skill and
talent text, stage names, item names, profession and faction labels
(`formatProfession`, `formatArchetype`, `formatNationId`, `formatGroupId`,
`formatTeamId` in `lib/utils.ts`) come from game data, which ships its own
translation per region. Those belong to the game-data layer, not this catalog.

**Numbers, dates and relative times are not messages.** Use `useFormatters()`
from `#/lib/i18n`, which binds `Intl` to the active locale. A bare
`.toLocaleString()` silently uses the *browser's* locale, not the page's, and
that mismatch is invisible until a second locale exists.

**Interpolate, never concatenate.** `t("x", { count })` with an ICU message,
not `` `${n} operators` `` and not `t("a") + n + t("b")` — word order differs
between languages and a split sentence cannot be reordered.

**Plurals are ICU.** `{count, plural, one {# operator} other {# operators}}`.
Do not write `n === 1 ? "operator" : "operators"`; English has two forms,
Polish has four, Japanese has one. `#` renders the number, locale-formatted.

**Write a description for anything ambiguous.** A translator sees the string
and your description, not the screen. "Open" as a verb and "Open" as a status
are different words in most languages, and a 6-character label in a
fixed-width tile needs to say so.

**Reuse a key before adding one.** Every key is a string each translator
handles once per language, so a second key with the same English is paid for in
every language. Before declaring a message, search `source-catalog.json` for
the text. Use the existing key when it is reachable (the same namespace, or
`common` through a second `const tc = useT("common")`; a `common.` key
passed to a `t` bound to another namespace does resolve) and it means the
same thing in the same grammatical role. Keep separate keys only where a
language could need different words: a verb against a status ("Open"), a
heading against a button, a label with a width limit. Two states of one screen
that say the same thing share one key; do not split a string by where the data
came from unless the wording differs.

A key declared in another module of the same namespace is typed in with an
intersection, importing that module's `messages` as a type:
`const t: TypedT<typeof messages & typeof otherMessages> = useT("tools")`.

A string used in more than one namespace lives in the common namespace and is called as `t("common....")` from any namespace. Type the translator as `TypedT<typeof messages & typeof sharedMessages>` when the shared module declares its keys with the `common.` prefix written out. When a key is renamed or merged, list the old full keys in `formerly` so the next sync carries the translations.
When a key gains a second use, rewrite its description to cover every use
(`Used in 2 places: (1) ... (2) ...`). The description is not part of the
staleness hash, so this costs translators nothing, and it is the only warning
the next person gets that changing the text changes several screens. Removing a
key only deactivates it in the database: its rows stay, and declaring the same
key again brings its translations back.

**Symbols and glue are not messages.** A string with no words in it, such as
`-`, `·`, `{key}: {value}`, `{a} / {b}` or `{rarity}★`, is written in the
component, not declared as a message. Percentages, counts and lists go through
`useFormatters()`, which already orders and punctuates them per locale. Declare
one only when a language would really arrange it differently, and say which in
the description.

**Placeholders are validated server-side.** A translation that drops a
declared `{token}` or invents a new one is rejected with a 422. That means the
set of placeholders in a message is part of its contract — changing them
invalidates existing translations for that key.

## Changing an existing string

Editing `text` changes its hash, which marks every existing translation of
that key stale in the admin panel — intentionally. Translators see what moved.
Renaming a *key* instead orphans the old one: it is deactivated, not deleted,
so its translations survive if the key comes back, but nothing inherits them.
Prefer editing text over renaming keys.

## English corrections from the admin panel

Anyone holding a grant on English can correct its wording in the admin
Translations panel, without a deploy. A correction is a `ui_messages` row in
the source locale, stamped with the hash of the code text it replaced.

- **Served at once**, to English and to every locale that falls back to it,
  because the `en` catalog outranks the bundled source (`resolve()` in
  `context.tsx`). Translators of other languages see the corrected English
  as the text to translate.
- **Only while the code agrees.** When a developer changes the same `text`,
  the hash moves and the correction stops being served (the code's new text
  wins). The panel lists it as *Outdated* until someone re-saves or reverts it.
- **Never a copy of the code.** Saving the code's own wording deletes the row.
- **Pulled back into the repo.** `bun run i18n:pull` writes every current
  correction into its `*.messages.ts` literal and regenerates the catalog.
  Commit that; the next `i18n:sync` finds the code saying the same thing and
  deletes the rows (`absorbed` in its output). A correction the server holds
  against different code text (a branch that changed the string, an unsynced
  deploy) is reported and skipped.

Pulling a correction into the code changes the text's hash, so translations of
that key go stale the same way any other edit does.

## Game text

Operator, item, enemy, stage and zone text, voice lines included, comes from
game data, not this catalog. Languages with no official game server (fr, de, ...) can translate it
in the admin panel's **Game text** tab, with the same per-language grants.

- **Keyed by the English, not by entity.** A translation belongs to the exact
  English string (its hash), so every identical string is translated once:
  skill levels that share a description, enemy variants, repeated names. When a
  game update rewords a string it simply reads as untranslated again.
- **Tokens are protected.** A translation must keep every `{value}` and every
  tag the renderer treats as markup (`<@ba.vup>`, `</>`, `<color=…>`,
  `<break>`, ...). The server refuses one that drops or invents any, and the
  panel checks the same rules before saving.
- **Served by the backend.** Game data requests carry `?lang=<locale>` when the
  manifest marks the locale `game_text` and the page reads that locale's own
  game server (`gamedataPath` adds it). The backend swaps translated strings
  while serializing, so search, sort, SSR and share cards agree. Any other
  `lang` gets the English body byte for byte.
- **Not offered** for English or for languages with their own game server
  (ja, ko, zh): they already have official text.
- **Bulk files:** Import / export in the Game text tab downloads
  `{ "<hash>": { "english": "...", "translation": "" } }`; fill in the
  translations and upload. Every upload is checked first and shows what it
  will change; empty translations are skipped.

## Commands

```
bun run i18n:extract   regenerate the source catalog
bun run i18n:check     fail if the catalog is stale (CI)
bun run i18n:sync      push keys to the backend (needs SERVICE_KEY + BACKEND_URL)
bun run i18n:pull      write the panel's English corrections into the code (same env)
```
