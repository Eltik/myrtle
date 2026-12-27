import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, BarChart3, Check, ChevronDown, Copy, Eye, EyeOff, Flame, Heart, Lightbulb, RotateCcw, Shirt, SlidersHorizontal, Trophy } from "lucide-react";
import * as React from "react";
import { canRetryPost } from "#/components/tools/operator-quiz/impl/quiz";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Kbd } from "#/components/ui/kbd";
import { PageHeader } from "#/components/ui/page-header";
import { toastManager } from "#/components/ui/toast";
import { Toggle } from "#/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { useAuth } from "#/hooks/use-auth";
import { classifyFailure } from "#/lib/api/_shared";
import { postSilhouetteRunFn, silhouetteTiersQueryOptions, startSilhouetteRunFn } from "#/lib/api/silhouette-quiz";
import { type ISkinIndex, skinsIndexQueryOptions } from "#/lib/api/skins";
import { upcomingQueryOptions } from "#/lib/api/upcoming";
import { assetURL } from "#/lib/assets";
import { authActions } from "#/lib/auth/store";
import { useGamedataServer, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { professionLabel } from "#/lib/registry/operator-display";
import { ROLE_SOLID, type Role } from "#/lib/role-styles";
import { cn, serverNames } from "#/lib/utils";
import type { SilhouetteRunPosted } from "#/types/generated/SilhouetteRunPosted";
import type { SilhouetteSubmitRequest } from "#/types/generated/SilhouetteSubmitRequest";
import type { IOperatorIndexEntry } from "#/types/operators";
import type { messages as sharedMessages } from "../../../lib/i18n/shared.messages";
import type { IQuizOperator } from "../operator-quiz/impl/quiz";
import type { messages as operatorQuizMessages } from "../operator-quiz/OperatorQuiz.messages";
import type { messages as operatorPlannerDialogMessages } from "../planner/OperatorPlannerDialog.messages";
import { ModeToggleItems } from "./impl/components/ModeToggleItems";
import { RoundGrid } from "./impl/components/RoundGrid";
import { RunLinkActions } from "./impl/components/RunLinkActions";
import { SilhouetteLeaderboard } from "./impl/components/SilhouetteLeaderboard";
import { artKindLabel, difficultyLabel } from "./impl/labels";
import {
    ART_KINDS,
    artOf,
    artPath,
    type Bests,
    bestKey,
    canFallBack,
    canStart,
    cnOnlySources,
    currentRound,
    DEFAULT_CONFIG,
    discardRound,
    ENDLESS_STRIKES,
    effectiveConfig,
    fallBackToBaseArt,
    guess,
    HINTS,
    hasArtFor,
    hasCnData,
    type IRound,
    type IRun,
    type ISilhouetteConfig,
    isOver,
    MAX_FIXED_ROUNDS,
    MAX_GUESSES,
    maskPath,
    namedCount,
    nextRound,
    outfitsByWearer,
    POOLS,
    parseBests,
    parseConfig,
    roundLimit,
    roundPoints,
    type SilhouetteMode,
    score,
    shareGrid,
    silhouettePool,
    skip,
    startRun,
    streak,
    strikes,
    submittedRounds,
    suggest,
    takeHint,
    tierSet,
} from "./impl/silhouette";
import type { messages } from "./SilhouetteQuiz.messages";
import styles from "./SilhouetteQuiz.module.css";

const CONFIG_KEY = "myrtle:silhouette-quiz:config:v1";
const BEST_KEY = "myrtle:silhouette-quiz:best:v1";
/** Stable keys for the fixed rows of pips (lives, guesses, round progress). */
const SLOTS = Array.from({ length: Math.max(MAX_FIXED_ROUNDS, ENDLESS_STRIKES, MAX_GUESSES) }, (_, n) => `slot-${n}`);
/** Past this many rounds the progress pips would overflow the panel, so they join into one bar. */
const PIP_ROUNDS = 10;

type ArtServer = "en" | "cn";
type Feedback = { kind: "wrong"; name: string } | { kind: "repeat"; name: string } | { kind: "unknown" };
type Source = { status: "loading" } | { status: "ready"; url: string; mode: "luminance" | "alpha" } | { status: "failed" };
/**
 * A run's leaderboard ticket. `startedAt`/`endedAt` are `Date.now()` stamps: the clock starts when
 * the token is asked for, a little before the server stamps it, which the server's slack covers.
 */
interface ITicket {
    nonce: number;
    token: string | null;
    startedAt: number;
    endedAt: number | null;
}
/** A token is asked for this long after a run starts, then retried after each of these waits. */
const TOKEN_DELAY_MS = 1500;
const TOKEN_RETRY_MS = [3000, 10000];
/** Rounds in a row whose art failed to load before the page stops drawing and says so. */
const MAX_ART_FAILURES = 5;

function readStorage(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeStorage(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Storage blocked or full: the game still plays, it just forgets options and bests.
    }
}

/** CORS mode, so the cache entry is the one the stage's `crossOrigin` SVG image reuses. */
function loadImage(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve();
        img.onerror = () => reject(new Error(url));
        img.src = url;
    });
}

/**
 * The silhouette to draw: the `[alpha]` mask, read by luminance; failing that, the colour
 * art itself, read by its alpha (art extracted before `--alpha-masks` has no mask file);
 * failing both, `failed`, and the caller swaps the art.
 */
function useSilhouetteSource(round: IRound | undefined, server: ArtServer, nonce: number): Source {
    // Keyed by the art it describes: the render that shows a new round still holds the old
    // round's result, and acting on that would discard the new round unseen.
    const [state, setState] = React.useState<{ key: string; source: Source } | null>(null);
    const art = round ? assetURL(artPath(round), server) : "";
    const mask = round ? assetURL(maskPath(round), server) : "";
    // The nonce makes a new run reload art it shares with the last one, so a retry never inherits a failure.
    const key = `${nonce}:${art}`;
    React.useEffect(() => {
        if (!art) return;
        let live = true;
        const settle = (source: Source) => live && setState({ key, source });
        loadImage(mask)
            .then(() => settle({ status: "ready", url: mask, mode: "luminance" }))
            .catch(() =>
                loadImage(art)
                    .then(() => settle({ status: "ready", url: art, mode: "alpha" }))
                    .catch(() => settle({ status: "failed" })),
            );
        return () => {
            live = false;
        };
    }, [key, art, mask]);
    return state && state.key === key ? state.source : { status: "loading" };
}

function sameConfig(a: ISilhouetteConfig, b: ISilhouetteConfig): boolean {
    return bestKey(a) === bestKey(b);
}

interface ISilhouetteQuizProps {
    operators: IOperatorIndexEntry[];
    /** Undefined until loaded; only runs with outfit art wait for it. */
    skins: ISkinIndex | undefined;
    skinsFailed: boolean;
}

export function SilhouetteQuiz({ operators, skins, skinsFailed }: ISilhouetteQuizProps): React.ReactElement {
    const t: TypedT<typeof messages & typeof operatorQuizMessages & typeof operatorPlannerDialogMessages & typeof sharedMessages> = useT("tools");
    const gamedataServer = useGamedataServer();
    const artServer: ArtServer = gamedataServer === "cn" ? "cn" : "en";
    const uid = React.useId();
    const maskId = `${uid.replace(/[^\w-]/g, "")}-silhouette`;
    const inputRef = React.useRef<HTMLInputElement>(null);
    const nextRef = React.useRef<HTMLButtonElement>(null);

    const [hydrated, setHydrated] = React.useState(false);
    const [config, setConfigState] = React.useState<ISilhouetteConfig>(DEFAULT_CONFIG);
    const [bests, setBests] = React.useState<Bests>({});
    const [run, setRun] = React.useState<IRun | null>(null);
    const [input, setInput] = React.useState("");
    const [active, setActive] = React.useState(0);
    const [feedback, setFeedback] = React.useState<Feedback | null>(null);
    const [shaking, setShaking] = React.useState(false);
    const [showResults, setShowResults] = React.useState(false);
    const [newBest, setNewBest] = React.useState(false);
    const [copied, setCopied] = React.useState(false);
    const [optionsOpen, setOptionsOpen] = React.useState(false);
    const [artFailures, setArtFailures] = React.useState(0);
    const [runNonce, setRunNonce] = React.useState(0);
    const [ticket, setTicket] = React.useState<ITicket | null>(null);
    const [posted, setPosted] = React.useState<{ token: string; result: SilhouetteRunPosted | null } | null>(null);
    const [leaderboardOpen, setLeaderboardOpen] = React.useState(false);
    const postingToken = React.useRef<string | null>(null);
    const queryClient = useQueryClient();
    const { user } = useAuth();
    const viewerId = user?.id ?? null;

    const playConfig = effectiveConfig(config, gamedataServer);
    const cnAvailable = !hasCnData(gamedataServer);
    // With CN: CN-only operators, and their outfits from CN's skin list. Fetched only once asked for;
    // the leaderboard can show a with-CN board whatever this run is, so it names them too.
    const wantsCn = cnAvailable && (playConfig.withCn || !!run?.config.withCn);
    const upcomingQuery = useQuery({ ...upcomingQueryOptions(gamedataServer), enabled: hydrated && cnAvailable && (wantsCn || leaderboardOpen) });
    const cnSkinsQuery = useQuery({ ...skinsIndexQueryOptions("cn"), enabled: hydrated && wantsCn });
    const cnEntries = React.useMemo(() => cnOnlySources(upcomingQuery.data ?? []), [upcomingQuery.data]);
    const cnIds = React.useMemo<ReadonlySet<string>>(() => new Set(cnEntries.map((op) => op.id)), [cnEntries]);
    const cnNames = React.useMemo(() => new Map(cnEntries.map((op) => [op.id, op.name])), [cnEntries]);
    const entriesFor = React.useCallback((withCn: boolean) => (withCn ? operators.concat(cnEntries) : operators), [operators, cnEntries]);
    const runWithCn = run?.config.withCn ?? playConfig.withCn;

    const everyone = React.useMemo(() => silhouettePool(entriesFor(runWithCn)), [entriesFor, runWithCn]);
    const byId = React.useMemo(() => new Map(everyone.map((op) => [op.id, op])), [everyone]);
    const classNames = React.useMemo(() => serverNames(operators, "profession"), [operators]);
    const baseOutfits = React.useMemo(() => outfitsByWearer(Object.values(skins ?? {})), [skins]);
    // A CN-only operator takes CN's outfits; one the server has keeps its own, as the server rules.
    const cnOutfits = React.useMemo(() => {
        const merged = new Map(baseOutfits);
        for (const [wearer, list] of outfitsByWearer(Object.values(cnSkinsQuery.data ?? {}))) if (cnIds.has(wearer)) merged.set(wearer, list);
        return merged;
    }, [baseOutfits, cnSkinsQuery.data, cnIds]);
    const outfitsFor = React.useCallback((withCn: boolean) => (withCn ? cnOutfits : baseOutfits), [cnOutfits, baseOutfits]);
    const outfitName = React.useCallback((skinId: string) => skins?.[skinId]?.displaySkin.skinName ?? cnSkinsQuery.data?.[skinId]?.displaySkin.skinName ?? null, [skins, cnSkinsQuery.data]);
    const tiersQuery = useQuery(silhouetteTiersQueryOptions(gamedataServer));
    const tiers = tiersQuery.data;
    // Rounds after the first draw from the whole roster: the order is fixed at the start, and a
    // tier list refreshed at midnight must not strand an operator already in it.
    const fullPool = React.useMemo(() => silhouettePool(entriesFor(runWithCn), outfitsFor(runWithCn)), [entriesFor, outfitsFor, runWithCn]);
    const poolFor = React.useCallback((c: ISilhouetteConfig) => silhouettePool(entriesFor(c.withCn), outfitsFor(c.withCn), tierSet(c.pool, tiers)), [entriesFor, outfitsFor, tiers]);
    const begin = React.useCallback(
        (c: ISilhouetteConfig): IRun | null => {
            const started = startRun(c, poolFor(c));
            return started && c.pool !== "all" && tiers ? { ...started, tierDate: tiers.date } : started;
        },
        [poolFor, tiers],
    );
    const outfitsReady = !!skins || skinsFailed;
    const tiersReady = !!tiers;
    // The server gives CN-only operators CN's outfits, so an outfit run can't play on without them.
    const cnReadyFor = (c: ISilhouetteConfig) => !!upcomingQuery.data && (!c.art.includes("o") || !!cnSkinsQuery.data);
    const startable = (c: ISilhouetteConfig) => canStart(c, outfitsReady, tiersReady, cnReadyFor(c));

    React.useEffect(() => {
        setConfigState(parseConfig(readStorage(CONFIG_KEY)));
        setBests(parseBests(readStorage(BEST_KEY)));
        setHydrated(true);
    }, []);

    // Drawn on the client only: a server-drawn first round would not match the client's.
    const canBegin = startable(playConfig);
    React.useEffect(() => {
        if (hydrated && !run && operators.length > 0 && canBegin) setRun(begin(playConfig));
    }, [hydrated, run, operators.length, playConfig, begin, canBegin]);

    const round = run ? currentRound(run) : undefined;
    const target = round ? byId.get(round.id) : undefined;
    const settled = !!round && round.outcome !== "pending";
    const over = !!run && isOver(run);
    const roundServer: ArtServer = round && cnIds.has(round.id) ? "cn" : artServer;
    const source = useSilhouetteSource(round, roundServer, runNonce);
    const artURL = round ? assetURL(artPath(round), roundServer) : null;
    // Which settled round shows its silhouette again instead of the art; null shows the art.
    const [silhouetteRound, setSilhouetteRound] = React.useState<number | null>(null);
    const showingSilhouette = settled && !!run && silhouetteRound === run.rounds.length;
    const toggleReveal = () => run && setSilhouetteRound((n) => (n === run.rounds.length ? null : run.rounds.length));
    const suggestions = React.useMemo(() => (settled ? [] : suggest(input, everyone)), [input, everyone, settled]);
    const listOpen = suggestions.length > 0;

    React.useEffect(() => {
        if (source.status === "ready") setArtFailures(0);
        if (source.status !== "failed" || !run || round?.outcome !== "pending" || artFailures >= MAX_ART_FAILURES) return;
        if (canFallBack(round, run.config.art)) {
            setRun(fallBackToBaseArt(run));
            return;
        }
        setArtFailures((n) => n + 1);
        if (artFailures + 1 < MAX_ART_FAILURES) setRun(discardRound(run, fullPool));
    }, [source.status, run, round, fullPool, artFailures]);
    // A run whose every draw was discarded has no round left to show.
    const artBroken = artFailures >= MAX_ART_FAILURES || (!!run && run.rounds.length === 0);

    // Warm the colour art while the player thinks, so the reveal is instant.
    React.useEffect(() => {
        if (source.status === "ready" && source.mode === "luminance" && artURL) loadImage(artURL).catch(() => undefined);
    }, [source, artURL]);

    React.useEffect(() => {
        if (settled) nextRef.current?.focus();
    }, [settled]);

    React.useEffect(() => {
        if (!run || !isOver(run)) return;
        const key = bestKey(run.config);
        const total = score(run);
        setBests((prev) => {
            if (total <= (prev[key] ?? 0)) return prev;
            const next = { ...prev, [key]: total };
            writeStorage(BEST_KEY, JSON.stringify(next));
            setNewBest(true);
            return next;
        });
    }, [run]);

    // One token per run. The clock starts when the first round is drawn; the token is asked for a
    // moment later, so flicking through options doesn't spend the start route's rate limit, and is
    // retried twice. A retried token restarts the clock, or the time would outrun the token's age.
    const runStarted = !!run && run.rounds.length > 0;
    const tokenTimer = React.useRef<number | undefined>(undefined);
    React.useEffect(() => {
        if (!run || !runStarted || ticket?.nonce === runNonce) return;
        const nonce = runNonce;
        const body = { server: gamedataServer, mode: run.config.mode, art: run.config.art, pool: run.config.pool, ...(run.tierDate ? { tierDate: run.tierDate } : {}), ...(run.config.withCn ? { withCn: true } : {}) };
        setTicket({ nonce, token: null, startedAt: Date.now(), endedAt: null });
        const attempt = (n: number) => {
            const askedAt = Date.now();
            startSilhouetteRunFn({ data: body })
                .then(({ token }) => setTicket((prev) => (prev?.nonce === nonce && prev.endedAt === null ? { ...prev, token, startedAt: n === 0 ? prev.startedAt : askedAt } : prev)))
                .catch(() => {
                    if (n < TOKEN_RETRY_MS.length) tokenTimer.current = window.setTimeout(() => attempt(n + 1), TOKEN_RETRY_MS[n]);
                });
        };
        window.clearTimeout(tokenTimer.current);
        tokenTimer.current = window.setTimeout(() => attempt(0), TOKEN_DELAY_MS);
    }, [run, runStarted, runNonce, ticket?.nonce, gamedataServer]);
    React.useEffect(() => () => window.clearTimeout(tokenTimer.current), []);

    React.useEffect(() => {
        if (over && ticket?.nonce === runNonce && ticket.endedAt === null) setTicket({ ...ticket, endedAt: Date.now() });
    }, [over, ticket, runNonce]);

    // Hook-level callbacks, so they still run after Play again resets the mutation; `posted` is
    // keyed by token, so a post that lands during the next run marks only its own run.
    const post = useMutation({
        mutationFn: (body: SilhouetteSubmitRequest) => postSilhouetteRunFn({ data: body }),
        onSuccess: (outcome, body) => {
            if (outcome.ok) {
                setPosted({ token: body.token, result: outcome.posted });
                void queryClient.invalidateQueries({ queryKey: ["silhouette-quiz"] });
            } else if (outcome.status === 409) setPosted({ token: body.token, result: null });
        },
    });
    const submitRun = (body: SilhouetteSubmitRequest) => post.mutate(body);
    const submitRef = React.useRef(submitRun);
    submitRef.current = submitRun;
    const runTicket = ticket?.nonce === runNonce ? ticket : null;
    const postBody = (): SilhouetteSubmitRequest | null => {
        if (!run || !runTicket?.token || runTicket.endedAt === null) return null;
        return { token: runTicket.token, rounds: submittedRounds(run), discarded: run.discarded ?? 0, elapsedMs: Math.max(0, runTicket.endedAt - runTicket.startedAt) };
    };
    const postable = over && !!run && score(run) > 0 && !!runTicket?.token && runTicket.endedAt !== null && posted?.token !== runTicket.token;
    React.useEffect(() => {
        if (!postable || !viewerId || !runTicket?.token || postingToken.current === runTicket.token) return;
        const body = postBody();
        if (!body) return;
        postingToken.current = body.token;
        submitRef.current(body);
    });
    const retryPost = () => {
        const body = postBody();
        if (body) submitRef.current(body);
    };

    const focusInput = () => window.requestAnimationFrame(() => inputRef.current?.focus());

    const newRun = (raw: ISilhouetteConfig = config) => {
        const c = effectiveConfig(raw, gamedataServer);
        setArtFailures(0);
        setSilhouetteRound(null);
        setRunNonce((n) => n + 1);
        // Before the outfit list, the tiers or CN's roster arrive, leave it to the start effect, or the run would draw without them.
        setRun(startable(c) ? begin(c) : null);
        setInput("");
        setActive(0);
        setFeedback(null);
        setShowResults(false);
        setNewBest(false);
        post.reset();
        focusInput();
    };

    const untouched = !!run && run.rounds.length === 1 && round?.outcome === "pending" && round.wrong.length === 0 && round.hints === 0;

    const setConfig = (patch: Partial<ISilhouetteConfig>) => {
        const next = { ...config, ...patch };
        setConfigState(next);
        writeStorage(CONFIG_KEY, JSON.stringify(next));
        if (untouched) newRun(next);
    };

    const submit = (value: string) => {
        if (!run || settled) return;
        const { run: next, result } = guess(run, value, everyone);
        if (result.kind === "unknown") {
            setFeedback({ kind: "unknown" });
            return;
        }
        if (result.kind === "closed") return;
        setRun(next);
        setInput("");
        setActive(0);
        if (result.kind === "named") setFeedback(null);
        else {
            setFeedback({ kind: result.kind, name: result.name });
            if (result.kind === "wrong") {
                // Off for a frame first, so a second wrong name in a row replays the animation.
                setShaking(false);
                window.requestAnimationFrame(() => setShaking(true));
            }
        }
    };

    const submitCurrent = () => submit(listOpen ? suggestions[Math.min(active, suggestions.length - 1)].name : input);

    const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "ArrowDown" && listOpen) {
            e.preventDefault();
            setActive((i) => (i + 1) % suggestions.length);
        } else if (e.key === "ArrowUp" && listOpen) {
            e.preventDefault();
            setActive((i) => (i - 1 + suggestions.length) % suggestions.length);
        } else if (e.key === "Escape") {
            setInput("");
            setFeedback(null);
        }
    };

    const goNext = () => {
        if (!run) return;
        if (isOver(run)) setShowResults(true);
        else setRun(nextRound(run, fullPool));
        setFeedback(null);
        setInput("");
        focusInput();
    };

    const reveal = () => {
        if (!run) return;
        setRun(skip(run));
        setFeedback(null);
        setInput("");
    };

    const copyResult = async () => {
        if (!run) return;
        const text = `${t("silhouetteQuiz.share", { score: score(run), named: namedCount(run), total: run.rounds.length })} ${shareGrid(run)} · ${window.location.origin}/tools/silhouette-quiz`;
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
        } catch {
            toastManager.add({ id: `silhouette-copy-${Date.now()}`, title: t("silhouetteQuiz.copyFailed"), type: "error", timeout: 4000 });
        }
    };

    const classOf = (op: IQuizOperator) => classNames.get(op.profession) ?? professionLabel(op.profession);
    const toneOf = (op: IQuizOperator) => ROLE_SOLID[professionLabel(op.profession) as Role] ?? "var(--primary)";
    const hintText = (hint: (typeof HINTS)[number], op: IQuizOperator): string => {
        if (hint === "class") return t("silhouetteQuiz.hint.class", { value: classOf(op) });
        if (hint === "rarity") return t("silhouetteQuiz.hint.rarity", { value: t("silhouetteQuiz.rarityLabel", { rarity: op.rarity }) });
        return t("silhouetteQuiz.hint.initial", { value: (Array.from(op.name)[0] ?? "").toUpperCase() });
    };

    const pendingOptions = !!run && !sameConfig(run.config, playConfig) && !untouched;
    const best = run ? bests[bestKey(run.config)] : undefined;

    const header = (
        <PageHeader
            breadcrumbLabel="breadcrumb"
            breadcrumb={[t("silhouetteQuiz.breadcrumb.fun"), t("silhouetteQuiz.title")]}
            title={t("silhouetteQuiz.title")}
            description={t("silhouetteQuiz.intro")}
            actions={
                <Button variant="outline" size="sm" render={<Link to="/tools/silhouette-quiz/stats" />}>
                    <BarChart3 />
                    {t("silhouetteQuiz.stats.open")}
                </Button>
            }
        />
    );

    const options = (
        <>
            <div className="mt-5 flex items-center gap-2 md:hidden">
                <Button variant="outline" size="sm" aria-expanded={optionsOpen} aria-controls={`${uid}-options`} onClick={() => setOptionsOpen((open) => !open)}>
                    <SlidersHorizontal />
                    {t("silhouetteQuiz.options.title")}
                    <ChevronDown className={cn("transition-transform duration-200", optionsOpen && "rotate-180")} />
                </Button>
            </div>
            <fieldset id={`${uid}-options`} aria-label={t("silhouetteQuiz.options.title")} className={cn("m-0 mt-3 flex-col items-start gap-3 border-0 p-0 md:mt-6 md:flex md:flex-row md:flex-wrap md:items-center md:gap-x-6 md:gap-y-3", optionsOpen ? "flex" : "hidden")}>
                <div className="flex items-center gap-2">
                    <span className="w-18 shrink-0 text-muted-foreground text-sm md:w-auto">{t("silhouetteQuiz.options.mode")}</span>
                    <ToggleGroup aria-label={t("silhouetteQuiz.options.mode")} value={[config.mode]} onValueChange={(next) => next[0] && setConfig({ mode: next[0] as SilhouetteMode })} variant="outline" size="sm">
                        <ModeToggleItems t={t} />
                    </ToggleGroup>
                </div>
                <div className="flex items-center gap-2">
                    <span className="w-18 shrink-0 text-muted-foreground text-sm md:w-auto">{t("silhouetteQuiz.options.art")}</span>
                    <ToggleGroup
                        aria-label={t("silhouetteQuiz.options.art")}
                        multiple
                        value={[...config.art]}
                        onValueChange={(next) => {
                            const art = artOf(next as string[]);
                            if (art) setConfig({ art });
                        }}
                        variant="outline"
                        size="sm"
                    >
                        {ART_KINDS.map((kind) => (
                            <ToggleGroupItem key={kind} value={kind}>
                                {kind === "o" && <Shirt aria-hidden="true" />}
                                {artKindLabel(t, kind)}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                </div>
                <div className="flex items-center gap-2">
                    <span className="w-18 shrink-0 text-muted-foreground text-sm md:w-auto">{t("silhouetteQuiz.options.difficulty")}</span>
                    <ToggleGroup aria-label={t("silhouetteQuiz.options.difficulty")} value={[config.pool]} onValueChange={(next) => next[0] && setConfig({ pool: next[0] as ISilhouetteConfig["pool"] })} variant="outline" size="sm">
                        {POOLS.map((pool) => (
                            <ToggleGroupItem key={pool} value={pool}>
                                {difficultyLabel(t, pool)}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                </div>
                {cnAvailable && (
                    <Toggle variant="outline" size="sm" pressed={config.withCn} onPressedChange={(withCn) => setConfig({ withCn })}>
                        {t("silhouetteQuiz.options.withCn")}
                    </Toggle>
                )}
                {config.pool !== "all" && <p className="m-0 basis-full text-muted-foreground text-xs">{t("silhouetteQuiz.difficulty.note")}</p>}
                {playConfig.withCn && <p className="m-0 basis-full text-muted-foreground text-xs">{t("silhouetteQuiz.withCn.note")}</p>}
                {pendingOptions && (
                    <p className="m-0 flex items-center gap-2 text-muted-foreground text-sm">
                        {t("silhouetteQuiz.options.pending")}
                        <Button variant="link" size="sm" className="h-auto px-0" onClick={() => newRun()}>
                            {t("silhouetteQuiz.action.restart")}
                        </Button>
                    </p>
                )}
            </fieldset>
        </>
    );

    const leaderboardButton = (className?: string) => (
        <Button variant="outline" size="sm" className={className} onClick={() => setLeaderboardOpen(true)}>
            <Trophy />
            {t("operatorQuiz.leaderboard.open")}
        </Button>
    );
    const postedRunId = posted && posted.token === runTicket?.token ? (posted.result?.run.id ?? null) : null;
    const boardConfig = run?.config ?? playConfig;
    const leaderboard = (
        <SilhouetteLeaderboard
            open={leaderboardOpen}
            onOpenChange={setLeaderboardOpen}
            server={gamedataServer}
            mode={boardConfig.mode}
            art={boardConfig.art}
            pool={boardConfig.pool}
            withCn={boardConfig.withCn}
            viewerId={viewerId}
            nameOf={(id) => byId.get(id)?.name ?? cnNames.get(id) ?? id}
            highlightRunId={postedRunId}
        />
    );
    const renderPostStatus = (): React.ReactElement | null => {
        if (!run || score(run) === 0) return null;
        if (runTicket?.token && posted?.token === runTicket.token) return <p className="m-0 font-medium text-sm">{posted.result ? t("silhouetteQuiz.result.rank", { rank: posted.result.rank, count: posted.result.rankTotal }) : t("silhouetteQuiz.result.posted")}</p>;
        if (!runTicket?.token) return <p className="m-0 text-muted-foreground text-sm">{t("silhouetteQuiz.result.unpostable")}</p>;
        if (!viewerId)
            return (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                    <p className="m-0 text-sm">{t("silhouetteQuiz.result.signIn")}</p>
                    <Button size="sm" className="max-sm:w-full" onClick={() => authActions.openLoginDialog()}>
                        {t("common.shared.signIn")}
                    </Button>
                </div>
            );
        const failure = post.data && !post.data.ok ? ({ kind: "http", status: post.data.status, code: null, message: post.data.message } as const) : post.isError ? classifyFailure(post.error) : null;
        if (failure) {
            return (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                    <p role="alert" className="m-0 text-destructive-foreground text-sm">
                        {t("silhouetteQuiz.result.postFailed", { reason: failure.message })}
                    </p>
                    {canRetryPost(failure) && (
                        <Button size="sm" variant="outline" className="max-sm:w-full" onClick={retryPost}>
                            {t("silhouetteQuiz.action.retry")}
                        </Button>
                    )}
                </div>
            );
        }
        return (
            <p className="m-0 text-muted-foreground text-sm" aria-live="polite">
                {t("silhouetteQuiz.result.posting")}
            </p>
        );
    };

    if (artBroken) {
        return (
            <div className="page-shell [--page-max:1200px]">
                {header}
                {options}
                <div role="alert" className="mt-10 flex flex-col items-center gap-3 text-center">
                    <p className="m-0 text-muted-foreground">{t("silhouetteQuiz.artFailed")}</p>
                    <Button variant="outline" onClick={() => newRun()}>
                        <RotateCcw />
                        {t("silhouetteQuiz.action.retry")}
                    </Button>
                </div>
            </div>
        );
    }

    if (!run || !round || !target) {
        const cnFailed = playConfig.withCn && (upcomingQuery.isError || (playConfig.art.includes("o") && cnSkinsQuery.isError));
        return (
            <div className="page-shell [--page-max:1200px]">
                {header}
                {options}
                <p className="mt-10 text-center text-muted-foreground" aria-live="polite">
                    {cnFailed
                        ? t("silhouetteQuiz.cnFailed")
                        : playConfig.pool !== "all" && tiersQuery.isError
                          ? t("silhouetteQuiz.tiersFailed")
                          : !hydrated || operators.length === 0 || !canBegin
                            ? t("common.shared.loadingOperatorsEllipsis")
                            : playConfig.art === "o" && skinsFailed
                              ? t("silhouetteQuiz.outfitsFailed")
                              : poolFor(playConfig).some((op) => hasArtFor(playConfig.art, op))
                                ? t("common.shared.loadingOperatorsEllipsis")
                                : t("silhouetteQuiz.empty")}
                </p>
                {cnFailed && (
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                        <Button onClick={() => setConfig({ withCn: false })}>{t("silhouetteQuiz.action.withoutCn")}</Button>
                        <Button
                            variant="outline"
                            loading={upcomingQuery.isFetching || cnSkinsQuery.isFetching}
                            onClick={() => {
                                if (upcomingQuery.isError) void upcomingQuery.refetch();
                                if (cnSkinsQuery.isError) void cnSkinsQuery.refetch();
                            }}
                        >
                            {t("silhouetteQuiz.action.retry")}
                        </Button>
                    </div>
                )}
                {config.pool !== "all" && tiersQuery.isError && (
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                        <Button onClick={() => setConfig({ pool: "all" })}>{t("silhouetteQuiz.action.anyDifficulty")}</Button>
                        <Button variant="outline" loading={tiersQuery.isFetching} onClick={() => void tiersQuery.refetch()}>
                            {t("silhouetteQuiz.action.retry")}
                        </Button>
                    </div>
                )}
            </div>
        );
    }

    if (showResults) {
        const named = namedCount(run);
        return (
            <div className="page-shell [--page-max:1200px]">
                {header}
                {options}
                <section aria-labelledby={`${uid}-result`} className={cn("mt-8 rounded-2xl border bg-card p-5 sm:p-8", styles.enter)}>
                    <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                        <div>
                            <h2 id={`${uid}-result`} className="m-0 font-semibold text-muted-foreground text-sm uppercase tracking-wide">
                                {t("silhouetteQuiz.result.title")}
                            </h2>
                            <p className="m-0 mt-1 font-bold text-4xl tabular-nums sm:text-5xl">{t("silhouetteQuiz.result.score", { score: score(run) })}</p>
                            <p className="m-0 mt-1 text-muted-foreground">
                                {t("silhouetteQuiz.result.named", { named, total: run.rounds.length })}
                                {newBest && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 font-medium text-primary text-xs">{t("silhouetteQuiz.result.newBest")}</span>}
                            </p>
                            <h3 className="sr-only">{t("silhouetteQuiz.result.rounds")}</h3>
                            <div className="mt-3">
                                <RoundGrid rounds={run.rounds.map((r) => ({ ...r, named: r.outcome === "named", points: roundPoints(r), guesses: r.wrong }))} nameOf={(id) => byId.get(id)?.name ?? id} server={artServer} cnIds={cnIds} t={t} />
                            </div>
                            <div className="mt-4 flex flex-col items-start gap-3">
                                <div aria-live="polite">{renderPostStatus()}</div>
                                <div className="flex flex-wrap gap-2">
                                    {leaderboardButton()}
                                    {postedRunId && <RunLinkActions runId={postedRunId} />}
                                </div>
                            </div>
                        </div>
                        <div className="flex gap-2 max-sm:flex-col">
                            <Button variant="outline" onClick={copyResult}>
                                {copied ? <Check /> : <Copy />}
                                {copied ? t("silhouetteQuiz.action.copied") : t("silhouetteQuiz.action.share")}
                            </Button>
                            <Button onClick={() => newRun()} autoFocus>
                                <RotateCcw />
                                {t("silhouetteQuiz.action.again")}
                            </Button>
                        </div>
                    </div>
                    {leaderboard}
                </section>
            </div>
        );
    }

    const limit = roundLimit(run);
    const left = MAX_GUESSES - round.wrong.length;
    const missesLeft = Math.max(0, ENDLESS_STRIKES - strikes(run));
    const listId = `${uid}-suggestions`;
    const pts = roundPoints(round);

    return (
        <div className="page-shell [--page-max:1200px]">
            {header}
            {options}
            <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
                <div className="relative mx-auto w-full min-w-[min(100%,20rem)] max-w-[min(100%,calc(100vh-18rem))]">
                    <div key={`${round.id}-${run.rounds.length}`} className={cn("relative aspect-square overflow-hidden rounded-2xl border bg-[radial-gradient(circle_at_50%_38%,color-mix(in_oklch,var(--primary)_20%,transparent),transparent_68%)] bg-muted/30", styles.enter)}>
                        {source.status === "ready" && (
                            <svg role="img" aria-label={t("silhouetteQuiz.stage.label")} aria-hidden={settled && !showingSilhouette} className={cn("absolute inset-[5%] size-[90%] text-foreground transition-opacity duration-500", settled && !showingSilhouette && "opacity-0")}>
                                {/* An SVG mask, not CSS `mask-mode: luminance`: iOS Safari drops the luminance read and draws the opaque [alpha] PNG as a solid square. */}
                                <mask id={maskId} style={{ maskType: source.mode }}>
                                    <image href={source.url} crossOrigin="anonymous" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" />
                                </mask>
                                <rect width="100%" height="100%" fill="currentColor" mask={`url(#${maskId})`} />
                            </svg>
                        )}
                        {source.status !== "ready" && !settled && (
                            <div className="absolute inset-0 grid place-items-center text-muted-foreground text-sm" aria-live="polite">
                                <span className="flex items-center gap-2">
                                    <span aria-hidden="true" className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                                    {t("silhouetteQuiz.stage.loading")}
                                </span>
                            </div>
                        )}
                        {round.skin && (
                            <span className="pointer-events-none absolute top-3 left-3 z-10 inline-flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-full border bg-background/80 px-2.5 py-1 font-medium text-xs backdrop-blur-sm">
                                <Shirt className="size-3.5 shrink-0" aria-hidden="true" />
                                <span className="truncate">{settled ? (outfitName(round.skin) ?? t("silhouetteQuiz.stage.outfit")) : t("silhouetteQuiz.stage.outfit")}</span>
                            </span>
                        )}
                        {settled && artURL && (
                            <div className={cn("absolute inset-[5%] transition-opacity duration-300", showingSilhouette && "opacity-0")}>
                                <img src={artURL} alt={showingSilhouette ? "" : t("silhouetteQuiz.stage.revealed", { name: target.name })} crossOrigin="anonymous" decoding="async" className={cn("size-full object-contain", styles.reveal)} />
                            </div>
                        )}
                        {settled && (
                            <button type="button" aria-pressed={showingSilhouette} onClick={toggleReveal} className="group absolute inset-0 cursor-pointer rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                                <span className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full border bg-background/80 px-2.5 py-1 font-medium text-xs backdrop-blur-sm transition-colors group-hover:bg-background">
                                    {showingSilhouette ? <Eye className="size-3.5" aria-hidden="true" /> : <EyeOff className="size-3.5" aria-hidden="true" />}
                                    {showingSilhouette ? t("silhouetteQuiz.stage.showArt") : t("silhouetteQuiz.stage.showSilhouette")}
                                </span>
                            </button>
                        )}
                        {settled && (
                            <div className={cn("pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-background/95 via-background/70 to-transparent p-4 pt-16 sm:p-5 sm:pt-20", styles.enter)}>
                                <div className="min-w-0">
                                    <p className="m-0 truncate font-bold text-2xl sm:text-3xl">{target.name}</p>
                                    <p className="m-0 mt-0.5 flex items-center gap-2 text-sm">
                                        <span style={{ color: `var(--rarity-${target.rarity})` }}>{"★".repeat(target.rarity)}</span>
                                        <span className="text-muted-foreground">{classOf(target)}</span>
                                    </p>
                                </div>
                                <span className={cn("shrink-0 rounded-full px-3 py-1 font-semibold text-sm", round.outcome === "named" ? "bg-success/20 text-success-foreground" : "bg-destructive/15 text-destructive-foreground")} aria-live="polite">
                                    {round.outcome === "named" ? t("silhouetteQuiz.reveal.named", { points: pts }) : t("silhouetteQuiz.reveal.missed")}
                                </span>
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex flex-col gap-4">
                    <dl className="m-0 grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-xl border bg-card px-2 py-2.5">
                            <dt className="text-muted-foreground text-xs">{t("silhouetteQuiz.score.label")}</dt>
                            <dd className="m-0 font-semibold text-xl tabular-nums">{score(run)}</dd>
                        </div>
                        <div className="rounded-xl border bg-card px-2 py-2.5">
                            <dt className="flex items-center justify-center gap-1 text-muted-foreground text-xs">
                                <Flame className="size-3" aria-hidden="true" />
                                {t("silhouetteQuiz.streak.label")}
                            </dt>
                            <dd className="m-0 font-semibold text-xl tabular-nums">{streak(run)}</dd>
                        </div>
                        <div className="rounded-xl border bg-card px-2 py-2.5">
                            <dt className="flex items-center justify-center gap-1 text-muted-foreground text-xs">
                                <Trophy className="size-3" aria-hidden="true" />
                                {t("silhouetteQuiz.best.label")}
                            </dt>
                            <dd className="m-0 font-semibold text-xl tabular-nums">{best ?? "–"}</dd>
                        </div>
                    </dl>

                    <div className="flex items-center justify-between text-sm">
                        <span className="font-medium tabular-nums">{run.config.mode === "endless" ? t("silhouetteQuiz.roundEndless", { round: run.rounds.length }) : t("silhouetteQuiz.round", { round: run.rounds.length, total: limit })}</span>
                        {run.config.mode === "endless" ? (
                            <span className="flex items-center gap-1" role="img" aria-label={t("silhouetteQuiz.lives.label", { count: missesLeft })}>
                                {SLOTS.slice(0, ENDLESS_STRIKES).map((slot, i) => (
                                    <Heart key={slot} aria-hidden="true" className={cn("size-4", i < missesLeft ? "fill-destructive text-destructive" : "text-muted-foreground/40")} />
                                ))}
                            </span>
                        ) : (
                            <span className={cn("flex", limit > PIP_ROUNDS ? "h-1.5 w-28 overflow-hidden rounded-full bg-muted sm:w-40" : "gap-1")} aria-hidden="true">
                                {SLOTS.slice(0, limit).map((slot, i) => {
                                    const r = run.rounds[i];
                                    const tone = !r || r.outcome === "pending" ? (i === run.rounds.length - 1 ? "bg-foreground/60" : "bg-muted") : r.outcome === "named" ? "bg-success" : "bg-destructive";
                                    return <span key={slot} className={cn(limit > PIP_ROUNDS ? "h-full flex-1" : "h-1.5 w-3 rounded-full", tone)} />;
                                })}
                            </span>
                        )}
                    </div>

                    {settled ? (
                        <Button ref={nextRef} size="lg" className="w-full" onClick={goNext}>
                            {over ? t("silhouetteQuiz.action.results") : t("silhouetteQuiz.action.next")}
                            <ArrowRight />
                        </Button>
                    ) : (
                        <>
                            <div className="relative">
                                <form
                                    className={cn("flex gap-2", shaking && styles.shake)}
                                    onAnimationEnd={() => setShaking(false)}
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        submitCurrent();
                                    }}
                                >
                                    <Input
                                        ref={inputRef}
                                        autoFocus
                                        role="combobox"
                                        aria-label={t("silhouetteQuiz.input.label")}
                                        aria-expanded={listOpen}
                                        aria-controls={listId}
                                        aria-autocomplete="list"
                                        aria-activedescendant={listOpen ? `${listId}-${Math.min(active, suggestions.length - 1)}` : undefined}
                                        placeholder={t("silhouetteQuiz.input.placeholder")}
                                        autoComplete="off"
                                        autoCorrect="off"
                                        autoCapitalize="off"
                                        spellCheck={false}
                                        value={input}
                                        onChange={(e) => {
                                            setInput(e.target.value);
                                            setActive(0);
                                            if (feedback?.kind === "unknown") setFeedback(null);
                                        }}
                                        onKeyDown={onKeyDown}
                                        className="h-11 text-base"
                                    />
                                    <Button type="submit" className="h-11" disabled={input.trim().length === 0}>
                                        {t("silhouetteQuiz.action.guess")}
                                    </Button>
                                </form>
                                {listOpen && (
                                    <div id={listId} role="listbox" aria-label={t("silhouetteQuiz.suggestions.label")} className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border bg-popover p-1 shadow-lg">
                                        {suggestions.map((op, i) => (
                                            // biome-ignore lint/a11y/useKeyWithClickEvents: options are picked with the arrow keys and Enter in the combobox input, which keeps focus.
                                            <div
                                                key={op.id}
                                                id={`${listId}-${i}`}
                                                role="option"
                                                tabIndex={-1}
                                                aria-selected={i === active}
                                                className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm", i === active ? "bg-accent text-accent-foreground" : "hover:bg-accent/60")}
                                                onMouseDown={(e) => e.preventDefault()}
                                                onMouseEnter={() => setActive(i)}
                                                onClick={() => submit(op.name)}
                                            >
                                                <span className="truncate font-medium">{op.name}</span>
                                                {i === active && <Kbd>↵</Kbd>}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="flex min-h-5 items-center justify-between gap-3 text-sm" aria-live="polite">
                                <span className={cn(feedback?.kind === "wrong" ? "text-destructive-foreground" : "text-muted-foreground")}>
                                    {feedback?.kind === "wrong" && t("silhouetteQuiz.feedback.wrong", { name: feedback.name })}
                                    {feedback?.kind === "repeat" && t("silhouetteQuiz.feedback.repeat", { name: feedback.name })}
                                    {feedback?.kind === "unknown" && t("silhouetteQuiz.feedback.unknown")}
                                </span>
                                <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                                    {t("silhouetteQuiz.guesses.left", { count: left })}
                                    <span className="flex gap-0.5" aria-hidden="true">
                                        {SLOTS.slice(0, MAX_GUESSES).map((slot, i) => (
                                            <span key={slot} className={cn("size-2 rounded-full", i < left ? "bg-foreground/70" : "bg-destructive/60")} />
                                        ))}
                                    </span>
                                </span>
                            </div>

                            {round.wrong.length > 0 && (
                                <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                                    {round.wrong.map((id) => (
                                        <li key={id} className="rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-0.5 text-destructive-foreground text-xs line-through">
                                            {byId.get(id)?.name ?? id}
                                        </li>
                                    ))}
                                </ul>
                            )}

                            {round.hints > 0 && (
                                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                                    {HINTS.slice(0, round.hints).map((hint) => (
                                        <li key={hint} className={cn("flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm", styles.enter)}>
                                            <Lightbulb className="size-4 shrink-0" aria-hidden="true" style={{ color: hint === "class" ? toneOf(target) : hint === "rarity" ? `var(--rarity-${target.rarity})` : undefined }} />
                                            {hintText(hint, target)}
                                        </li>
                                    ))}
                                </ul>
                            )}

                            <div className="flex gap-2">
                                <Button variant="outline" className="flex-1" disabled={round.hints >= HINTS.length} onClick={() => setRun(takeHint(run))}>
                                    <Lightbulb />
                                    {t("silhouetteQuiz.action.hint")}
                                </Button>
                                <Button variant="outline" className="flex-1" onClick={reveal}>
                                    <Eye />
                                    {t("silhouetteQuiz.action.skip")}
                                </Button>
                            </div>
                            <p className="m-0 text-muted-foreground text-xs">{t("silhouetteQuiz.hint.cost")}</p>
                        </>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => newRun()}>
                            <RotateCcw />
                            {t("silhouetteQuiz.action.restart")}
                        </Button>
                        {leaderboardButton()}
                    </div>
                </div>
            </div>
            {leaderboard}
        </div>
    );
}
