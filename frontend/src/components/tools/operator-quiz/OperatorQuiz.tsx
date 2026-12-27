import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, ChevronDown, Copy, Flag, Pause, Play, RotateCcw, SlidersHorizontal, Trophy } from "lucide-react";
import * as React from "react";
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { FilterChip } from "#/components/ui/filter-chip";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { PageHeader } from "#/components/ui/page-header";
import { Switch } from "#/components/ui/switch";
import { toastManager } from "#/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { useAuth } from "#/hooks/use-auth";
import { classifyFailure } from "#/lib/api/_shared";
import { type IChibiCharacter, operatorChibisQueryOptions } from "#/lib/api/chibis";
import { postQuizRunFn, startQuizRunFn } from "#/lib/api/operator-quiz";
import { authActions } from "#/lib/auth/store";
import { useGamedataServer, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { professionLabel } from "#/lib/registry/operator-display";
import { ROLE_SOLID, type Role } from "#/lib/role-styles";
import { archetypeLabel, cn, serverNames } from "#/lib/utils";
import type { QuizRunPosted } from "#/types/generated/QuizRunPosted";
import type { QuizSubmitRequest } from "#/types/generated/QuizSubmitRequest";
import type { IOperatorIndexEntry, OperatorProfession, OperatorRarity } from "#/types/operators";
import type { messages as sharedMessages } from "../../../lib/i18n/shared.messages";
import type { messages as filterSheetMessages } from "../birthdays/impl/components/FilterSheet.messages";
import type { messages as operatorPlannerDialogMessages } from "../planner/OperatorPlannerDialog.messages";
import type { messages as operatorFiltersPanelMessages } from "../randomizer/impl/components/OperatorFiltersPanel.messages";
import type { messages as resultCardMessages } from "../recruitment/impl/components/ResultCard.messages";
import type { messages as constantsMessages } from "../recruitment/impl/constants.messages";
import type { ArtServer } from "./impl/chibi-thumbs";
import { QuizBoard } from "./impl/components/QuizBoard";
import { QuizSprite } from "./impl/components/QuizCell";
import { QuizLeaderboard } from "./impl/components/QuizLeaderboard";
import { ALL_RARITIES, type BestTimes, buildIndex, buildPool, canRetryPost, closestName, emptySave, formatClock, groupPool, type IQuizConfig, type IQuizGroup, type IQuizSave, markPosted, matchInput, parseBestTimes, parseSave, poolSignature, type QuizGroupBy, type QuizOrder } from "./impl/quiz";
import type { messages } from "./OperatorQuiz.messages";

const STORAGE_KEY = "myrtle:operator-quiz:v1";
const BEST_KEY = "myrtle:operator-quiz:best:v1";
/** A token fetched later than this into a run would hold a start time the clock already passed; the server would refuse the run. */
const TOKEN_WINDOW_MS = 10_000;
/** Labelled buttons drop to a 40 px icon square on phones, so the bar's second row fits a 375 px screen. */
const ICON_ON_PHONE = "max-sm:size-10 max-sm:px-0";
/** How long a name that starts a longer one (`W`, `Ash`) waits for more letters before it locks in. */
const PENDING_MS = 900;
const FRESH_MS = 900;
const EMPTY: ReadonlySet<string> = new Set<string>();

type Feedback = { kind: "named"; name: string; count: number } | { kind: "already"; name: string } | { kind: "pending"; name: string } | { kind: "close"; name: string };

interface IClock {
    now(): number;
    start(): void;
    stop(): void;
    reset(ms: number): void;
    running(): boolean;
}

function createClock(): IClock {
    let base = 0;
    let startedAt: number | null = null;
    return {
        now: () => base + (startedAt === null ? 0 : performance.now() - startedAt),
        start() {
            if (startedAt === null) startedAt = performance.now();
        },
        stop() {
            if (startedAt !== null) base += performance.now() - startedAt;
            startedAt = null;
        },
        reset(ms) {
            base = ms;
            startedAt = null;
        },
        running: () => startedAt !== null,
    };
}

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
        // Storage blocked or full: the run still plays, it just won't survive a reload.
    }
}

function factionTone(name: string): string {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
    return `oklch(0.64 0.13 ${h})`;
}

function Timer({ clock, running }: { clock: IClock; running: boolean }): React.ReactElement {
    const [, tick] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        if (!running) return;
        const id = window.setInterval(tick, 250);
        return () => window.clearInterval(id);
    }, [running]);
    return <>{formatClock(clock.now())}</>;
}

interface IOperatorQuizProps {
    operators: IOperatorIndexEntry[];
}

export function OperatorQuiz({ operators }: IOperatorQuizProps): React.ReactElement {
    const t: TypedT<typeof messages & typeof resultCardMessages & typeof constantsMessages & typeof operatorFiltersPanelMessages & typeof filterSheetMessages & typeof operatorPlannerDialogMessages & typeof sharedMessages> = useT("tools");
    const gamedataServer = useGamedataServer();
    const artServer: ArtServer = gamedataServer === "cn" ? "cn" : "en";

    const uid = React.useId();
    const [clock] = React.useState(createClock);
    const inputRef = React.useRef<HTMLInputElement>(null);
    const pendingTimer = React.useRef<number | null>(null);
    const freshTimer = React.useRef<number | null>(null);

    const [hydrated, setHydrated] = React.useState(false);
    const [save, setSave] = React.useState<IQuizSave>(() => emptySave());
    const [best, setBest] = React.useState<BestTimes>({});
    const [running, setRunning] = React.useState(false);
    const [paused, setPaused] = React.useState(false);
    const [input, setInput] = React.useState("");
    const [feedback, setFeedback] = React.useState<Feedback | null>(null);
    const [closeShown, setCloseShown] = React.useState(false);
    const [fresh, setFresh] = React.useState<ReadonlySet<string>>(EMPTY);
    const [lastNamed, setLastNamed] = React.useState<string | null>(null);
    const [newBest, setNewBest] = React.useState(false);
    const [dialog, setDialog] = React.useState<"giveUp" | "reset" | null>(null);
    const [pendingRarities, setPendingRarities] = React.useState<OperatorRarity[] | null>(null);
    const [copied, setCopied] = React.useState(false);
    const [optionsOpen, setOptionsOpen] = React.useState(false);
    const [leaderboardOpen, setLeaderboardOpen] = React.useState(false);
    const [posted, setPosted] = React.useState<QuizRunPosted | null>(null);
    const runGen = React.useRef(0);
    const tokenInFlight = React.useRef(false);
    const postingToken = React.useRef<string | null>(null);
    const { user } = useAuth();
    const viewerId = user?.id ?? null;
    const queryClient = useQueryClient();

    const { config } = save;
    const pool = React.useMemo(() => buildPool(operators, config.rarities), [operators, config.rarities]);

    // An operator newer than the reader's server catalog (a CN-first release) is looked up in the CN catalog, fetched only then.
    const chibiQuery = useQuery({ ...operatorChibisQueryOptions(gamedataServer), enabled: hydrated });
    const primaryChibis = React.useMemo(() => (chibiQuery.data ? new Map(chibiQuery.data.characters.map((c) => [c.operatorCode, c])) : null), [chibiQuery.data]);
    const needsCn = gamedataServer !== "cn" && (chibiQuery.isError || (primaryChibis !== null && pool.some((op) => !primaryChibis.has(op.id))));
    const cnQuery = useQuery({ ...operatorChibisQueryOptions("cn"), enabled: hydrated && needsCn });
    const chibis = React.useMemo<Map<string, IChibiCharacter> | undefined>(() => {
        if (!primaryChibis && !chibiQuery.isError) return undefined;
        const merged = new Map<string, IChibiCharacter>();
        for (const c of cnQuery.data?.characters ?? []) merged.set(c.operatorCode, c);
        for (const [id, c] of primaryChibis ?? []) merged.set(id, c);
        return merged;
    }, [primaryChibis, chibiQuery.isError, cnQuery.data]);

    const index = React.useMemo(() => buildIndex(pool), [pool]);
    const byId = React.useMemo(() => new Map(pool.map((op) => [op.id, op])), [pool]);
    const groups = React.useMemo(() => groupPool(pool, config.groupBy, config.order), [pool, config.groupBy, config.order]);
    const guessed = React.useMemo(() => new Set(save.guessed), [save.guessed]);
    const named = React.useMemo(() => pool.reduce((n, op) => n + (guessed.has(op.id) ? 1 : 0), 0), [pool, guessed]);
    const total = pool.length;
    const finished = total > 0 && named === total;
    const ended = finished || save.gaveUp;
    const started = save.guessed.length > 0 || running || save.elapsedMs > 0;
    const showPaused = paused && !ended;
    const sig = poolSignature(config.rarities);

    const classNames = React.useMemo(() => serverNames(operators, "profession"), [operators]);
    const branchNames = React.useMemo(() => serverNames(operators, "subProfession"), [operators]);
    const labelOf = React.useCallback(
        (group: IQuizGroup): string => {
            if (config.groupBy === "class") return classNames.get(group.key) ?? professionLabel(group.key as OperatorProfession);
            if (config.groupBy === "subclass") return archetypeLabel({ subProfessionId: group.key, subProfessionName: branchNames.get(group.key) });
            if (config.groupBy === "rarity") return t("recruit.result.starFloor", { rarity: group.key });
            return group.key || t("operatorQuiz.group.noFaction");
        },
        [config.groupBy, classNames, branchNames, t],
    );
    const toneOf = React.useCallback(
        (group: IQuizGroup): string => {
            if (config.groupBy === "class" || config.groupBy === "subclass") {
                const profession = config.groupBy === "class" ? (group.key as OperatorProfession) : group.operators[0].profession;
                return ROLE_SOLID[professionLabel(profession) as Role] ?? "var(--primary)";
            }
            if (config.groupBy === "rarity") return `var(--rarity-${group.key})`;
            return group.key ? factionTone(group.key) : "var(--muted-foreground)";
        },
        [config.groupBy],
    );

    const persist = React.useCallback((next: IQuizSave) => writeStorage(STORAGE_KEY, JSON.stringify({ ...next, elapsedMs: Math.round(clock.now()) })), [clock]);

    React.useEffect(() => {
        const loaded = parseSave(readStorage(STORAGE_KEY));
        clock.reset(loaded.elapsedMs);
        setSave(loaded);
        setPaused(loaded.elapsedMs > 0 && !loaded.gaveUp);
        setBest(parseBestTimes(readStorage(BEST_KEY)));
        setHydrated(true);
    }, [clock]);

    React.useEffect(() => {
        if (hydrated) persist(save);
    }, [hydrated, save, persist]);

    // A running clock is saved every few seconds and on the way out, so a closed tab loses little.
    const saveRef = React.useRef(save);
    saveRef.current = save;
    React.useEffect(() => {
        if (!running) return;
        const flush = () => persist(saveRef.current);
        const onHide = () => {
            if (document.visibilityState === "hidden") flush();
        };
        const id = window.setInterval(flush, 5000);
        window.addEventListener("pagehide", flush);
        document.addEventListener("visibilitychange", onHide);
        return () => {
            window.clearInterval(id);
            window.removeEventListener("pagehide", flush);
            document.removeEventListener("visibilitychange", onHide);
        };
    }, [running, persist]);

    React.useEffect(
        () => () => {
            if (pendingTimer.current) window.clearTimeout(pendingTimer.current);
            if (freshTimer.current) window.clearTimeout(freshTimer.current);
        },
        [],
    );

    const requestToken = () => {
        if (tokenInFlight.current) return;
        tokenInFlight.current = true;
        const gen = runGen.current;
        startQuizRunFn({ data: { server: gamedataServer, rarities: config.rarities } })
            .then(({ token }) => {
                if (runGen.current === gen) setSave((prev) => (prev.token ? prev : { ...prev, token, tokenServer: gamedataServer }));
            })
            .catch(() => undefined) // the run plays on; it just can't be posted
            .finally(() => {
                if (runGen.current === gen) tokenInFlight.current = false;
            });
    };

    const post = useMutation({ mutationFn: (body: QuizSubmitRequest) => postQuizRunFn({ data: body }) });

    // Per-call callbacks, so a post still in flight when the run resets lands nowhere; the token check is the second lock.
    const submit = (body: QuizSubmitRequest) =>
        post.mutate(body, {
            onSuccess: (result) => {
                setSave((prev) => markPosted(prev, body.token, result.run.id));
                setPosted(result);
                void queryClient.invalidateQueries({ queryKey: ["operator-quiz"] });
            },
            onError: (err) => {
                if (classifyFailure(err).status === 409) setSave((prev) => markPosted(prev, body.token, prev.postedId ?? "posted"));
            },
        });

    const submitRef = React.useRef(submit);
    submitRef.current = submit;

    // An ended run posts itself once there is someone to post it as, including right after signing in.
    const postable = hydrated && ended && named > 0 && save.token !== null && save.postedId === null;
    React.useEffect(() => {
        if (!postable || !viewerId || !save.token || postingToken.current === save.token) return;
        postingToken.current = save.token;
        submitRef.current({ token: save.token, guessed: save.guessed, elapsedMs: Math.round(save.elapsedMs), assisted: save.assisted });
    }, [postable, viewerId, save.token, save.guessed, save.elapsedMs, save.assisted]);

    // A token only counts names against the pool of the server it was issued on.
    React.useEffect(() => {
        if (hydrated && !ended && save.token && save.tokenServer !== gamedataServer) setSave((prev) => ({ ...prev, token: null, tokenServer: null }));
    }, [hydrated, ended, save.token, save.tokenServer, gamedataServer]);

    const retryPost = () => {
        postingToken.current = null;
        post.reset();
    };

    // The last name in stops the clock. A save loaded already finished never runs, so nothing records twice.
    React.useEffect(() => {
        if (!finished || !clock.running()) return;
        clock.stop();
        setRunning(false);
        const ms = Math.round(clock.now());
        setSave((prev) => ({ ...prev, elapsedMs: ms }));
        if (save.assisted) return;
        const prevBest = best[sig];
        if (prevBest === undefined || ms < prevBest) {
            const next = { ...best, [sig]: ms };
            setBest(next);
            writeStorage(BEST_KEY, JSON.stringify(next));
            setNewBest(true);
        }
    }, [finished, clock, save.assisted, best, sig]);

    const clearPending = React.useCallback(() => {
        if (pendingTimer.current) window.clearTimeout(pendingTimer.current);
        pendingTimer.current = null;
    }, []);

    const commit = React.useCallback(
        (ids: string[]) => {
            clearPending();
            const ms = Math.round(clock.now());
            setSave((prev) => ({ ...prev, guessed: [...new Set([...prev.guessed, ...ids])], elapsedMs: ms }));
            setInput("");
            setCloseShown(false);
            setLastNamed(ids[0]);
            setFeedback({ kind: "named", name: byId.get(ids[0])?.name ?? "", count: ids.length });
            setFresh(new Set(ids));
            if (freshTimer.current) window.clearTimeout(freshTimer.current);
            freshTimer.current = window.setTimeout(() => setFresh(EMPTY), FRESH_MS);
        },
        [byId, clock, clearPending],
    );

    const onInput = (value: string) => {
        setInput(value);
        clearPending();
        setCloseShown(false);
        if (ended || showPaused) return;
        if (value.trim() === "") {
            setFeedback(null);
            return;
        }
        if (!clock.running()) {
            clock.start();
            setRunning(true);
            setPaused(false);
        }
        if (!save.token && clock.now() < TOKEN_WINDOW_MS) requestToken();
        const result = matchInput(value, pool, index, guessed);
        if (result.kind === "match") commit(result.ids);
        else if (result.kind === "pending") {
            setFeedback({ kind: "pending", name: byId.get(result.ids[0])?.name ?? "" });
            pendingTimer.current = window.setTimeout(() => commit(result.ids), PENDING_MS);
        } else if (result.kind === "already") setFeedback({ kind: "already", name: byId.get(result.ids[0])?.name ?? "" });
        else {
            const near = config.spellingHelp ? closestName(value, pool, guessed) : null;
            setFeedback(near ? { kind: "close", name: near.name } : null);
        }
    };

    const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
            e.preventDefault();
            const result = matchInput(input, pool, index, guessed);
            if (result.kind === "match" || result.kind === "pending") commit(result.ids);
        } else if (e.key === "Escape") {
            clearPending();
            setInput("");
            setFeedback(null);
        }
    };

    const focusInput = () => window.requestAnimationFrame(() => inputRef.current?.focus());

    const pause = () => {
        clearPending();
        clock.stop();
        setRunning(false);
        setPaused(true);
        setSave((prev) => ({ ...prev, elapsedMs: Math.round(clock.now()) }));
    };

    const resume = () => {
        setPaused(false);
        clock.start();
        setRunning(true);
        focusInput();
    };

    const giveUp = () => {
        clearPending();
        clock.stop();
        setRunning(false);
        setPaused(false);
        setInput("");
        setFeedback(null);
        const ms = Math.round(clock.now());
        setSave((prev) => ({ ...prev, gaveUp: true, elapsedMs: ms }));
        setDialog(null);
    };

    const reset = (nextConfig: IQuizConfig = config) => {
        runGen.current++;
        tokenInFlight.current = false;
        postingToken.current = null;
        setPosted(null);
        post.reset();
        clearPending();
        clock.reset(0);
        setRunning(false);
        setPaused(false);
        setInput("");
        setFeedback(null);
        setLastNamed(null);
        setNewBest(false);
        setFresh(EMPTY);
        setSave(emptySave(nextConfig));
        setDialog(null);
        setPendingRarities(null);
        focusInput();
    };

    const setConfig = (patch: Partial<IQuizConfig>) => {
        const untouched = save.guessed.length === 0 && clock.now() === 0;
        setSave((prev) => {
            const next = { ...prev.config, ...patch };
            const hints = next.shadows || next.spellingHelp;
            return { ...prev, config: next, assisted: untouched ? hints : prev.assisted || hints };
        });
    };

    const toggleRarity = (rarity: OperatorRarity) => {
        const next = config.rarities.includes(rarity) ? config.rarities.filter((r) => r !== rarity) : [...config.rarities, rarity];
        if (next.length === 0) return;
        if (started && !ended) setPendingRarities(next);
        else reset({ ...config, rarities: next });
    };

    const copyResult = async () => {
        const text = `${t("operatorQuiz.share", { named, total, time: formatClock(save.elapsedMs) })} · ${window.location.origin}/tools/operator-quiz`;
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
        } catch {
            toastManager.add({ id: `quiz-copy-${Date.now()}`, title: t("operatorQuiz.copyFailed"), type: "error", timeout: 4000 });
        }
    };

    const lastOp = lastNamed ? byId.get(lastNamed) : undefined;
    const missedGroups = save.gaveUp ? groups.map((g) => ({ group: g, operators: g.operators.filter((op) => !guessed.has(op.id)) })).filter((g) => g.operators.length > 0) : [];
    const missedCount = missedGroups.reduce((n, g) => n + g.operators.length, 0);
    const bestMs = best[sig];
    const leaderboardButton = (className: string) => (
        <Button variant="outline" size="sm" className={className} onClick={() => setLeaderboardOpen(true)}>
            <Trophy />
            {t("operatorQuiz.leaderboard.open")}
        </Button>
    );
    const renderPostStatus = (): React.ReactElement | null => {
        if (named === 0) return null;
        if (save.postedId) return <p className="m-0 font-medium text-sm">{posted && posted.run.id === save.postedId ? t("operatorQuiz.result.rank", { rank: posted.rank, count: posted.rankTotal }) : t("operatorQuiz.result.posted")}</p>;
        if (!save.token) return <p className="m-0 text-muted-foreground text-sm">{t("operatorQuiz.result.unpostable")}</p>;
        if (!viewerId)
            return (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                    <p className="m-0 text-sm">{t("operatorQuiz.result.signIn")}</p>
                    <Button size="sm" className="max-sm:w-full" onClick={() => authActions.openLoginDialog()}>
                        {t("common.shared.signIn")}
                    </Button>
                </div>
            );
        if (post.isError) {
            const failure = classifyFailure(post.error);
            const retryable = canRetryPost(failure);
            return (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                    <p role="alert" className="m-0 text-destructive-foreground text-sm">
                        {t("operatorQuiz.result.postFailed", { reason: failure.message })}
                    </p>
                    {retryable && (
                        <Button size="sm" variant="outline" className="max-sm:w-full" onClick={retryPost}>
                            {t("operatorQuiz.action.retry")}
                        </Button>
                    )}
                </div>
            );
        }
        return (
            <p className="m-0 flex items-center gap-2 text-muted-foreground text-sm" aria-live="polite">
                <span aria-hidden="true" className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                {t("operatorQuiz.result.posting")}
            </p>
        );
    };
    const chibiOf = (id: string) => (chibis === undefined ? undefined : (chibis.get(id) ?? null));

    return (
        <div className="page-shell [--page-max:1400px]">
            <PageHeader breadcrumbLabel="breadcrumb" breadcrumb={[t("operatorQuiz.breadcrumb.fun"), t("operatorQuiz.title")]} title={t("operatorQuiz.title")} description={t("operatorQuiz.intro")} />

            <div className="mt-5 flex items-center gap-2 md:hidden">
                <Button variant="outline" size="sm" aria-expanded={optionsOpen} aria-controls={`${uid}-options`} onClick={() => setOptionsOpen((open) => !open)}>
                    <SlidersHorizontal />
                    {t("operatorQuiz.options.title")}
                    <ChevronDown className={cn("transition-transform duration-200", optionsOpen && "rotate-180")} />
                </Button>
                {leaderboardButton("")}
            </div>
            <fieldset id={`${uid}-options`} aria-label={t("operatorQuiz.options.title")} className={cn("m-0 mt-3 flex-col items-start gap-3 border-0 p-0 md:mt-6 md:flex md:flex-row md:flex-wrap md:items-center md:gap-x-6 md:gap-y-3", optionsOpen ? "flex" : "hidden")}>
                <div className="flex items-center gap-2">
                    <span className="w-16 shrink-0 text-muted-foreground text-sm md:w-auto">{t("operatorQuiz.options.groupBy")}</span>
                    <ToggleGroup aria-label={t("operatorQuiz.options.groupBy")} value={[config.groupBy]} onValueChange={(next) => next[0] && setConfig({ groupBy: next[0] as QuizGroupBy })} variant="outline" size="sm">
                        <ToggleGroupItem value="class">{t("recruit.group.class")}</ToggleGroupItem>
                        <ToggleGroupItem value="subclass">{t("operatorQuiz.group.subclass")}</ToggleGroupItem>
                        <ToggleGroupItem value="rarity">{t("common.shared.rarity")}</ToggleGroupItem>
                        <ToggleGroupItem value="faction">{t("operatorQuiz.group.faction")}</ToggleGroupItem>
                    </ToggleGroup>
                </div>
                <div className="flex items-center gap-2">
                    <span className="w-16 shrink-0 text-muted-foreground text-sm md:w-auto">{t("operatorQuiz.options.order")}</span>
                    <ToggleGroup aria-label={t("operatorQuiz.options.order")} value={[config.order]} onValueChange={(next) => next[0] && setConfig({ order: next[0] as QuizOrder })} variant="outline" size="sm">
                        <ToggleGroupItem value="game">{t("operatorQuiz.order.game")}</ToggleGroupItem>
                        <ToggleGroupItem value="alpha">{t("operatorQuiz.order.alpha")}</ToggleGroupItem>
                    </ToggleGroup>
                </div>
                <div className="flex items-start gap-2 md:items-center">
                    <span className="w-16 shrink-0 text-muted-foreground text-sm max-md:pt-1.5 md:w-auto">{t("operatorQuiz.options.pool")}</span>
                    <div className="flex flex-wrap gap-1.5">
                        {ALL_RARITIES.map((rarity) => (
                            <FilterChip key={rarity} label={t("recruit.result.starFloor", { rarity })} active={config.rarities.includes(rarity)} onSelect={() => toggleRarity(rarity)} tone={`var(--rarity-${rarity})`} toneInk={`var(--rarity-${rarity}-ink)`} />
                        ))}
                    </div>
                </div>
                <div className="flex items-center gap-5">
                    <span className="flex items-center gap-2">
                        <Switch id={`${uid}-shadows`} checked={config.shadows} onCheckedChange={(on) => setConfig({ shadows: on })} />
                        <Label htmlFor={`${uid}-shadows`} className="cursor-pointer font-normal">
                            {t("operatorQuiz.options.shadows")}
                        </Label>
                    </span>
                    <span className="flex items-center gap-2">
                        <Switch id={`${uid}-spelling`} checked={config.spellingHelp} onCheckedChange={(on) => setConfig({ spellingHelp: on })} />
                        <Label htmlFor={`${uid}-spelling`} className="cursor-pointer font-normal">
                            {t("operatorQuiz.options.spelling")}
                        </Label>
                    </span>
                </div>
                {leaderboardButton("ml-auto max-md:hidden")}
            </fieldset>

            <div className="sticky top-(--site-header-height) z-20 -mx-2 mt-4 bg-background px-2 pt-2 pb-1 [@media(max-height:500px)]:static">
                <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-2 shadow-xs sm:rounded-2xl sm:p-2.5 lg:flex-row lg:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Input
                            ref={inputRef}
                            size="lg"
                            value={input}
                            onChange={(e) => onInput(e.target.value)}
                            onKeyDown={onKeyDown}
                            disabled={!hydrated || ended || showPaused}
                            placeholder={t("operatorQuiz.input.placeholder")}
                            aria-label={t("operatorQuiz.input.label")}
                            aria-describedby="quiz-feedback"
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="off"
                            spellCheck={false}
                            enterKeyHint="done"
                            className="min-w-0 flex-1"
                        />
                        {lastOp ? (
                            <span role="img" aria-label={t("operatorQuiz.lastNamed", { name: lastOp.name })} title={lastOp.name} className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/35">
                                <QuizSprite key={lastOp.id} op={lastOp} chibi={chibiOf(lastOp.id)} server={artServer} gamedataServer={gamedataServer} />
                            </span>
                        ) : (
                            <span aria-hidden="true" className="size-11 shrink-0 rounded-lg border border-border/60 border-dashed" />
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <output aria-label={t("operatorQuiz.counter.label")} className="flex h-10 min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-lg bg-muted/50 px-2 font-mono font-semibold text-sm tabular-nums sm:min-w-24 sm:flex-none sm:px-3 sm:text-base">
                            {t("operatorQuiz.counter", { named, total })}
                        </output>
                        <div className="flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-muted/50 px-2 sm:flex-none sm:px-3">
                            <span className="text-muted-foreground text-xs max-sm:sr-only">{t("operatorQuiz.timer.label")}</span>
                            <span className="font-mono font-semibold text-sm tabular-nums sm:text-base">
                                <Timer clock={clock} running={running} />
                            </span>
                        </div>
                        <div className="ml-auto flex shrink-0 items-center gap-1.5">
                            {!ended &&
                                (showPaused ? (
                                    <Button variant="default" onClick={resume} aria-label={t("operatorQuiz.action.resume")} className={ICON_ON_PHONE}>
                                        <Play />
                                        <span className="max-sm:hidden">{t("operatorQuiz.action.resume")}</span>
                                    </Button>
                                ) : (
                                    <Button variant="outline" onClick={pause} disabled={!running} aria-label={t("operatorQuiz.action.pause")} className={ICON_ON_PHONE}>
                                        <Pause />
                                        <span className="max-sm:hidden">{t("operatorQuiz.action.pause")}</span>
                                    </Button>
                                ))}
                            {!ended && (
                                <Button variant="outline" onClick={() => setDialog("giveUp")} disabled={!started} aria-label={t("operatorQuiz.action.giveUp")} className={ICON_ON_PHONE}>
                                    <Flag />
                                    <span className="max-sm:hidden">{t("operatorQuiz.action.giveUp")}</span>
                                </Button>
                            )}
                            <Button variant={ended ? "default" : "ghost"} onClick={() => (started && !ended ? setDialog("reset") : reset())} disabled={!started && !ended} aria-label={t("birthdays.sheet.reset")} className={cn(ended ? "max-sm:h-10" : ICON_ON_PHONE)}>
                                <RotateCcw />
                                <span className={cn(!ended && "max-sm:hidden")}>{t("birthdays.sheet.reset")}</span>
                            </Button>
                        </div>
                    </div>
                </div>
                <p id="quiz-feedback" aria-live="polite" className="m-0 flex min-h-7 flex-wrap items-center gap-x-2 px-2.5 py-0.5 text-sm sm:min-h-8 sm:px-3.5">
                    {feedback?.kind === "named" && <span className="font-medium text-foreground">{feedback.count > 1 ? t("operatorQuiz.feedback.namedMany", { name: feedback.name, count: feedback.count }) : t("operatorQuiz.feedback.named", { name: feedback.name })}</span>}
                    {feedback?.kind === "already" && <span className="text-muted-foreground">{t("operatorQuiz.feedback.already", { name: feedback.name })}</span>}
                    {feedback?.kind === "pending" && <span className="text-muted-foreground">{t("operatorQuiz.feedback.pending", { name: feedback.name })}</span>}
                    {feedback?.kind === "close" && (
                        <>
                            <span className="text-muted-foreground">{t("operatorQuiz.feedback.close")}</span>
                            {closeShown ? (
                                <span className="font-medium">{t("operatorQuiz.feedback.closeName", { name: feedback.name })}</span>
                            ) : (
                                <button type="button" className="cursor-pointer rounded px-1 font-medium text-primary underline-offset-2 hover:underline" onClick={() => setCloseShown(true)}>
                                    {t("operatorQuiz.feedback.closeReveal")}
                                </button>
                            )}
                        </>
                    )}
                    {!feedback && save.assisted && !ended && <span className="text-muted-foreground">{t("operatorQuiz.assisted")}</span>}
                </p>
            </div>

            {ended && (
                <section className="mt-2 mb-4 flex flex-col gap-4 rounded-2xl border border-primary/30 bg-primary/6 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                        <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">{finished ? <Trophy className="size-5" /> : <Flag className="size-5" />}</span>
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <h2 className="m-0 font-semibold text-lg">{finished ? t("operatorQuiz.result.done", { total }) : t("operatorQuiz.result.gaveUp", { named, total })}</h2>
                                <p className="m-0 flex flex-wrap gap-x-4 font-mono text-muted-foreground text-sm tabular-nums">
                                    <span>{t("operatorQuiz.result.time", { time: formatClock(save.elapsedMs) })}</span>
                                    {bestMs !== undefined && <span>{t("operatorQuiz.result.best", { time: formatClock(bestMs) })}</span>}
                                </p>
                                {finished && newBest && <p className="m-0 font-medium text-primary text-sm">{t("operatorQuiz.result.newBest")}</p>}
                                {finished && save.assisted && <p className="m-0 text-muted-foreground text-sm">{config.shadows ? t("operatorQuiz.result.tryShadowless") : t("operatorQuiz.result.assisted")}</p>}
                            </div>
                        </div>
                        <Button variant="outline" className="max-sm:w-full" onClick={() => void copyResult()}>
                            {copied ? <Check /> : <Copy />}
                            {copied ? t("operatorQuiz.action.copied") : t("operatorQuiz.action.copy")}
                        </Button>
                    </div>
                    <div className="flex flex-col gap-3 border-primary/20 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                        {renderPostStatus()}
                        {leaderboardButton("max-sm:w-full sm:h-9")}
                    </div>
                </section>
            )}

            <div className="relative mt-2 overflow-x-clip">
                <div className={cn(showPaused && "pointer-events-none select-none blur-lg")} aria-hidden={showPaused || undefined}>
                    {hydrated ? (
                        <QuizBoard groups={groups} guessed={guessed} fresh={fresh} revealMissed={save.gaveUp} shadows={config.shadows} chibis={chibis} server={artServer} gamedataServer={gamedataServer} labelOf={labelOf} toneOf={toneOf} />
                    ) : (
                        <p className="py-16 text-center text-muted-foreground">{t("common.shared.loadingOperatorsEllipsis")}</p>
                    )}
                </div>
                {showPaused && (
                    <div className="absolute inset-0 flex justify-center">
                        <div className="sticky top-[calc(var(--site-header-height)+9rem)] mx-4 mt-6 flex h-fit max-w-sm flex-col items-center gap-3 rounded-2xl border border-border bg-card/95 px-6 py-5 text-center shadow-lg sm:top-1/3 sm:mt-16 sm:px-8 sm:py-6">
                            <h2 className="m-0 font-semibold text-xl">{t("operatorQuiz.paused.title")}</h2>
                            <p className="m-0 text-muted-foreground text-sm">{t("operatorQuiz.paused.body")}</p>
                            <Button onClick={resume}>
                                <Play />
                                {t("operatorQuiz.action.resume")}
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            {missedCount > 0 && (
                <section className="mt-6" aria-labelledby="quiz-missed">
                    <h2 id="quiz-missed" className="mb-3 font-semibold text-base">
                        {t("operatorQuiz.result.missed", { count: missedCount })}
                    </h2>
                    <div className="flex flex-col gap-3">
                        {missedGroups.map(({ group, operators: ops }) => (
                            <div key={group.key} className="flex flex-col gap-1.5 sm:flex-row sm:gap-3">
                                <h3 className="m-0 flex w-36 shrink-0 items-center gap-2 pt-0.5 font-medium text-muted-foreground text-sm">
                                    <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: toneOf(group) }} />
                                    {labelOf(group)}
                                </h3>
                                <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                                    {ops.map((op) => (
                                        <li key={op.id}>
                                            <Link to="/operators/$id" params={{ id: op.id }} className="inline-flex rounded-md border border-border bg-card px-2 py-0.5 text-sm hover:border-primary/50 hover:bg-primary/6">
                                                {op.name}
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </div>
                </section>
            )}

            <QuizLeaderboard open={leaderboardOpen} onOpenChange={setLeaderboardOpen} server={gamedataServer} pool={sig} viewerId={viewerId} highlightRunId={save.postedId} hintsByDefault={ended && save.assisted} />

            <AlertDialog open={dialog === "giveUp"} onOpenChange={(open) => !open && setDialog(null)}>
                <AlertDialogPopup>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("operatorQuiz.dialog.giveUp.title")}</AlertDialogTitle>
                        <AlertDialogDescription>{t("operatorQuiz.dialog.giveUp.body")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogClose render={<Button type="button" variant="outline" />}>{t("operatorQuiz.action.cancel")}</AlertDialogClose>
                        <Button type="button" variant="destructive" onClick={giveUp}>
                            {t("operatorQuiz.action.giveUp")}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogPopup>
            </AlertDialog>

            <AlertDialog open={dialog === "reset"} onOpenChange={(open) => !open && setDialog(null)}>
                <AlertDialogPopup>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("operatorQuiz.dialog.reset.title")}</AlertDialogTitle>
                        <AlertDialogDescription>{t("operatorQuiz.dialog.reset.body", { count: named })}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogClose render={<Button type="button" variant="outline" />}>{t("operatorQuiz.action.cancel")}</AlertDialogClose>
                        <Button type="button" variant="destructive" onClick={() => reset()}>
                            {t("birthdays.sheet.reset")}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogPopup>
            </AlertDialog>

            <AlertDialog open={pendingRarities !== null} onOpenChange={(open) => !open && setPendingRarities(null)}>
                <AlertDialogPopup>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("operatorQuiz.dialog.pool.title")}</AlertDialogTitle>
                        <AlertDialogDescription>{t("operatorQuiz.dialog.pool.body", { count: named })}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogClose render={<Button type="button" variant="outline" />}>{t("operatorQuiz.action.cancel")}</AlertDialogClose>
                        <Button type="button" variant="destructive" onClick={() => pendingRarities && reset({ ...config, rarities: pendingRarities })}>
                            {t("operatorQuiz.dialog.pool.confirm")}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogPopup>
            </AlertDialog>
        </div>
    );
}
