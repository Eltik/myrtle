import { tileGrid } from "../silhouette";
import { type IPanelBar, type IPanelPortrait, type IPanelSkill, type IPanelStandingRow, type IPanelStat, type IPanelTile, type IUserTabOgData, USER_TAB_LABEL, type UserTabPanel } from "../userTab";
import { ArtScrim, BrandRow, CardRoot, Chip, emWidth, FG, FG_06, FG_08, FG_45, FG_55, FG_70, FootRow, Kicker, RARITY_COLOR, ServerPill, StarIcon, siteHost, TEAL_GLOW } from "./Frame";

const PANEL_LEFT = 560;
const PANEL_W = 1200 - PANEL_LEFT - 64;
const PANEL_TOP = 128;
const PANEL_H = 412;
const GAP = 8;
/** The profile's own background, drawn faintly behind the panel: it keeps the card the player's without fighting the data. */
function Backdrop({ url, position }: { url: string; position: string }) {
    return (
        <div style={{ position: "absolute", left: 380, top: 0, width: 820, height: 630, display: "flex", overflow: "hidden" }}>
            <img alt="" src={url} width={820} height={630} style={{ width: 820, height: 630, objectFit: "cover", objectPosition: position }} />
        </div>
    );
}

function StatGrid({ stats, width = 432, large }: { stats: IPanelStat[]; width?: number; large?: boolean }) {
    const cell = (width - 2) / 2;
    return (
        <div style={{ display: "flex", flexWrap: "wrap", width, marginTop: 26, background: FG_06, border: `1px solid ${FG_08}`, borderRadius: 14, overflow: "hidden" }}>
            {stats.map((s, i) => (
                <div
                    key={s.label}
                    style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 7,
                        width: stats.length % 2 === 1 && i === stats.length - 1 ? cell * 2 : cell,
                        padding: "15px 18px",
                        borderLeft: i % 2 === 1 ? `1px solid ${FG_08}` : "none",
                        borderTop: i >= 2 ? `1px solid ${FG_08}` : "none",
                    }}
                >
                    <div style={{ display: "flex", ...(large ? { fontSize: 18, fontWeight: 600, color: FG_70 } : { fontFamily: "Geist Mono", fontSize: 11, letterSpacing: "0.2em", textTransform: "uppercase", color: FG_55 }) }}>{s.label}</div>
                    <div style={{ display: "flex", fontSize: large ? 42 : 34, fontWeight: 700, lineHeight: 1, letterSpacing: "-0.02em", color: s.color ?? FG }}>{s.value}</div>
                </div>
            ))}
        </div>
    );
}

const SKILL_SIZE = 48;

/** A skill's icon: gold-ringed and in full colour at M3, faded with a grey ring below it. */
function SkillIcon({ skill }: { skill: IPanelSkill }) {
    const inner = SKILL_SIZE - 4;
    return (
        <div style={{ display: "flex", width: SKILL_SIZE, height: SKILL_SIZE, borderRadius: 7, overflow: "hidden", border: `2px solid ${skill.m3 ? "#ffc56b" : "rgba(255,255,255,0.2)"}`, background: "rgba(13,18,22,0.82)", ...(skill.m3 ? { boxShadow: "0 0 8px rgba(255,197,107,0.55)" } : {}) }}>
            <img alt="" src={skill.iconURL} width={inner} height={inner} style={{ width: inner, height: inner, objectFit: "cover", opacity: skill.m3 ? 1 : 0.4 }} />
        </div>
    );
}

function Tile({ tile, size, fit, quiet }: { tile: IPanelTile; size: number; fit: "cover" | "contain"; quiet?: boolean }) {
    const color = tile.rarity > 0 ? (RARITY_COLOR[tile.rarity] ?? FG_55) : undefined;
    const pad = fit === "contain" ? Math.round(size * 0.1) : 0;
    const img = size - 2 - pad * 2;
    const captionSize = quiet ? 12 : Math.max(13, Math.round(size * 0.17));
    return (
        <div
            style={{
                display: "flex",
                position: "relative",
                width: size,
                height: size,
                borderRadius: Math.round(size * 0.12),
                overflow: "hidden",
                border: `1px solid ${FG_08}`,
                background: color && fit === "contain" ? `radial-gradient(circle at 50% 40%, ${color}30, rgba(13,18,22,0.85) 70%)` : "rgba(13,18,22,0.85)",
            }}
        >
            {tile.imageURL ? <img alt="" src={tile.imageURL} width={img} height={img} style={{ position: "absolute", left: pad, top: fit === "contain" ? Math.round(pad * 0.6) : 0, width: img, height: img, objectFit: fit }} /> : null}
            {tile.caption ? (
                <div style={{ display: "flex", position: "absolute", left: 0, bottom: color ? 3 : 0, width: size, height: Math.round(size * (quiet ? 0.3 : 0.36)), alignItems: "flex-end", justifyContent: "center", paddingBottom: 3, background: `linear-gradient(0deg, rgba(8,11,14,${quiet ? 0.7 : 0.92}), transparent)` }}>
                    <div style={{ display: "flex", fontFamily: "Geist Mono", fontWeight: quiet ? 500 : 700, fontSize: captionSize, color: quiet ? FG_70 : FG, lineHeight: 1, letterSpacing: "0.02em" }}>{tile.caption}</div>
                </div>
            ) : null}
            {tile.badge ? (
                <div
                    style={{
                        display: "flex",
                        position: "absolute",
                        right: 3,
                        top: 3,
                        padding: "2px 5px",
                        borderRadius: 5,
                        background: "rgba(13,18,22,0.78)",
                        color: quiet ? "rgba(255,206,149,0.85)" : "#ffce95",
                        fontFamily: "Geist Mono",
                        fontWeight: quiet ? 600 : 700,
                        fontSize: quiet ? 11 : Math.max(9, Math.round(size * 0.13)),
                        lineHeight: 1,
                    }}
                >
                    {tile.badge}
                </div>
            ) : null}
            {color ? <div style={{ display: "flex", position: "absolute", left: 0, bottom: 0, width: size, height: 3, background: color }} /> : null}
        </div>
    );
}

function PanelHead({ heading, accent, right }: { heading: string; accent: string; right?: string }) {
    return (
        <div style={{ display: "flex", width: PANEL_W, justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ display: "flex", width: 18, height: 2, background: accent }} />
                <Kicker size={12} color={FG_70}>
                    {heading}
                </Kicker>
            </div>
            {right ? (
                <Kicker size={12} color={FG_45}>
                    {right}
                </Kicker>
            ) : null}
        </div>
    );
}

function TilesPanel({ panel }: { panel: Extract<UserTabPanel, { kind: "tiles" }> }) {
    if (panel.tiles.length === 0) {
        return (
            <div style={{ display: "flex", width: PANEL_W, height: PANEL_H, alignItems: "center", justifyContent: "center", border: `1px dashed ${FG_08}`, borderRadius: 16 }}>
                <Kicker size={14}>{panel.empty}</Kicker>
            </div>
        );
    }
    const grid = tileGrid(panel.tiles.length, PANEL_W, PANEL_H - 34, GAP, 104);
    const gridW = grid.cols * grid.size + (grid.cols - 1) * GAP;
    return (
        <div style={{ display: "flex", flexDirection: "column", width: PANEL_W }}>
            <PanelHead heading={panel.heading} accent={panel.accent} right={panel.more > 0 ? `+${panel.more} more` : undefined} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: GAP, width: gridW }}>
                {panel.tiles.map((t, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: tiles are a ranked list; the place is the identity
                    <Tile key={i} tile={t} size={grid.size} fit={panel.fit} />
                ))}
            </div>
        </div>
    );
}

// The Roster card's own layout: a narrow identity column on the left, and the right two thirds for the operators.
const ROSTER_LEFT = 56;
const ROSTER_LEFT_W = 360;
const STAGE_LEFT = 520;
const STAGE_TOP = 40;
const STAGE_W = 1200 - 40 - STAGE_LEFT;
const STAGE_H = 430;
const ROW_GAP = 10;
const ROW_TOP = STAGE_TOP + STAGE_H + 14;
const ROW_COUNT = 6;
const ROW_TILE = Math.floor((STAGE_W - ROW_GAP * (ROW_COUNT - 1)) / ROW_COUNT);
// How far each cut leans across the stage's height.
const LEAN = 36;
// Half the cutout between two panels: the card shows through the slant, which is the seam.
const CUT_GAP = 3;
// Every portrait is drawn at one size: as wide as the widest panel (a middle one, both wings included).
// The asset is 1:2, so at this width it shows ~85% of its height at a ~1.35x zoom, the visible "portrait" sitting just inside the real one.
const ART_W = Math.ceil(STAGE_W / 3 + LEAN - 2 * CUT_GAP) + 4;
const ART_TOP = -10;

interface ICut {
    top: number;
    bottom: number;
}

/**
 * The panel between two cuts, as a polygon in stage coordinates. A missing cut
 * is the stage's straight outer edge, so the first and last panels stay square
 * on the outside.
 */
function panelShape(left: ICut | null, right: ICut | null): { points: [number, number][]; minX: number; maxX: number } {
    const g = CUT_GAP;
    const points: [number, number][] = [
        [left ? left.top + g : 0, 0],
        [right ? right.top - g : STAGE_W, 0],
        [right ? right.bottom - g : STAGE_W, STAGE_H],
        [left ? left.bottom + g : 0, STAGE_H],
    ];
    const xs = points.map(([x]) => x);
    return { points, minX: Math.min(...xs), maxX: Math.max(...xs) };
}

/**
 * One of the big three. The portrait is drawn a little larger than the panel's
 * upright middle, so the art beyond that middle (the asset's own margin)
 * fills the slanted wings of the cut instead of a gap.
 */
function Portrait({ portrait, left, right }: { portrait: IPanelPortrait; left: ICut | null; right: ICut | null }) {
    const color = RARITY_COLOR[portrait.rarity] ?? FG_55;
    const { points, minX, maxX } = panelShape(left, right);
    const artLeft = Math.round((minX + maxX) / 2 - ART_W / 2);
    const clip = `polygon(${points.map(([x, y]) => `${Math.round(x)}px ${y}px`).join(", ")})`;
    const textLeft = Math.round((left ? left.bottom + CUT_GAP : 0) + 12);
    // The panel's narrowest run, at its foot: the name ellipsizes and the skills row fits inside it.
    const textW = Math.round((right ? right.bottom - CUT_GAP : STAGE_W) - textLeft - 10);
    // Long names step down to fit the panel before they ellipsize.
    const nameSize = [34, 30, 27, 24].find((size) => emWidth(portrait.name) * size <= textW) ?? 24;
    return (
        <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: STAGE_W, height: STAGE_H, clipPath: clip }}>
            <div style={{ display: "flex", position: "absolute", left: minX, top: 0, width: maxX - minX, height: STAGE_H, background: `radial-gradient(circle at 50% 35%, ${color}40, #10161b 75%)` }} />
            {portrait.imageURL ? <img alt="" src={portrait.imageURL} width={ART_W} height={ART_W * 2} style={{ position: "absolute", left: artLeft, top: ART_TOP, width: ART_W, height: ART_W * 2, objectFit: "cover" }} /> : null}
            <div style={{ display: "flex", position: "absolute", left: 0, bottom: 0, width: STAGE_W, height: 190, background: "linear-gradient(0deg, rgba(8,11,14,0.94) 40%, transparent)" }} />
            <div style={{ display: "flex", flexDirection: "column", position: "absolute", left: textLeft, bottom: 16, width: textW }}>
                <div style={{ display: "block", width: textW, fontSize: nameSize, fontWeight: 700, color: FG, lineHeight: 1.1, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{portrait.name}</div>
                {/* Fixed heights with or without a caption or skills, so all three names and levels sit on the same lines. */}
                <div style={{ display: "flex", alignItems: "center", height: 24, marginTop: 4, whiteSpace: "nowrap", fontSize: 20, fontWeight: 600, color: FG }}>{portrait.caption ?? ""}</div>
                <div style={{ display: "flex", gap: 5, height: SKILL_SIZE, marginTop: 10 }}>
                    {(portrait.skills ?? []).map((k, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: one icon per skill slot, in slot order
                        <SkillIcon key={i} skill={k} />
                    ))}
                </div>
            </div>
            <div style={{ display: "flex", position: "absolute", left: 0, bottom: 0, width: STAGE_W, height: 3, background: color }} />
        </div>
    );
}

/** The Roster card's right side: three tall portraits split by slanted cutouts, and the next six beneath. */
function ShowcaseStage({ panel }: { panel: Extract<UserTabPanel, { kind: "showcase" }> }) {
    if (panel.portraits.length === 0) {
        return (
            <div style={{ position: "absolute", left: STAGE_LEFT, top: STAGE_TOP, width: STAGE_W, height: STAGE_H, display: "flex", alignItems: "center", justifyContent: "center", border: `1px dashed ${FG_08}`, borderRadius: 16 }}>
                <Kicker size={14}>{panel.empty}</Kicker>
            </div>
        );
    }
    const n = panel.portraits.length;
    const cuts: ICut[] = Array.from({ length: n - 1 }, (_, i) => {
        const mid = ((i + 1) * STAGE_W) / n;
        return { top: mid + LEAN / 2, bottom: mid - LEAN / 2 };
    });
    return (
        <>
            <div style={{ position: "absolute", left: STAGE_LEFT, top: STAGE_TOP, width: STAGE_W, height: STAGE_H, display: "flex", borderRadius: 6, overflow: "hidden" }}>
                {panel.portraits.map((p, i) => (
                    <Portrait key={p.name} portrait={p} left={cuts[i - 1] ?? null} right={cuts[i] ?? null} />
                ))}
            </div>
            {panel.tiles.length > 0 ? (
                <div style={{ position: "absolute", left: STAGE_LEFT, top: ROW_TOP, display: "flex", gap: ROW_GAP, width: STAGE_W }}>
                    {panel.tiles.slice(0, ROW_COUNT).map((t, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: tiles are a ranked list; the place is the identity
                        <Tile key={i} tile={t} size={ROW_TILE} fit="cover" quiet />
                    ))}
                </div>
            ) : null}
        </>
    );
}

function StandingRow({ row, accent }: { row: IPanelStandingRow; accent: string }) {
    return (
        <div style={{ display: "flex", alignItems: "center", width: PANEL_W - 12, height: 40, padding: "0 16px", borderRadius: 10, background: row.self ? `${accent}26` : "transparent", border: row.self ? `1px solid ${accent}88` : "1px solid transparent" }}>
            <div style={{ display: "flex", width: 96, fontFamily: "Geist Mono", fontSize: 17, fontWeight: 700, color: row.self ? accent : FG_55 }}>{`#${row.rank.toLocaleString("en-US")}`}</div>
            <div style={{ display: "flex", flex: 1, fontSize: 19, fontWeight: row.self ? 700 : 500, color: row.self ? FG : FG_70, overflow: "hidden", whiteSpace: "nowrap" }}>{row.name}</div>
            <div style={{ display: "flex", width: 84, justifyContent: "flex-end", fontFamily: "Geist Mono", fontSize: 17, fontWeight: 700, color: row.self ? FG : FG_55 }}>{row.score}</div>
        </div>
    );
}

/** The six categories as a 3x2 grid of thin bars: under the leaderboard the breakdown is detail, not the headline. */
function MiniBars({ bars }: { bars: IPanelBar[] }) {
    const cellW = Math.floor((PANEL_W - 2 * 22) / 3);
    return (
        <div style={{ display: "flex", flexWrap: "wrap", columnGap: 22, rowGap: 14, width: PANEL_W }}>
            {bars.map((b) => (
                <div key={b.label} style={{ display: "flex", flexDirection: "column", gap: 6, width: cellW }}>
                    <div style={{ display: "flex", justifyContent: "space-between", width: cellW }}>
                        <div style={{ display: "flex", fontSize: 15, fontWeight: 700, color: FG_70 }}>{b.label}</div>
                        <div style={{ display: "flex", fontFamily: "Geist Mono", fontSize: 15, fontWeight: 700, color: FG }}>{b.text}</div>
                    </div>
                    <div style={{ display: "flex", position: "relative", width: cellW, height: 8, borderRadius: 4, background: FG_06, overflow: "hidden" }}>
                        <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: Math.round(cellW * b.value), height: 8, background: b.color }} />
                    </div>
                </div>
            ))}
        </div>
    );
}

function Bar({ bar, labelW, height, star }: { bar: IPanelBar; labelW: number; height: number; star?: boolean }) {
    const trackW = PANEL_W - labelW - 120;
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 14, width: PANEL_W }}>
            <div style={{ display: "flex", alignItems: "center", gap: 3, width: labelW, fontSize: 18, fontWeight: 700, color: FG }}>
                {bar.label}
                {star ? <StarIcon size={15} color={bar.color} /> : null}
            </div>
            <div style={{ display: "flex", position: "relative", width: trackW, height, borderRadius: 6, background: FG_06, border: `1px solid ${FG_08}`, overflow: "hidden" }}>
                <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: Math.round(trackW * bar.value), height, background: bar.inner !== undefined ? `${bar.color}55` : `linear-gradient(90deg, ${bar.color}aa, ${bar.color})` }} />
                {bar.inner !== undefined ? <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: Math.round(trackW * bar.inner), height, background: bar.color }} /> : null}
            </div>
            <div style={{ display: "flex", width: 106, justifyContent: "flex-end", fontFamily: "Geist Mono", fontSize: 17, fontWeight: 700, color: FG_70 }}>{bar.text}</div>
        </div>
    );
}

function BarsPanel({ panel }: { panel: Extract<UserTabPanel, { kind: "bars" }> }) {
    return (
        <div style={{ display: "flex", flexDirection: "column", width: PANEL_W }}>
            <PanelHead heading={panel.heading} accent={panel.accent} />
            <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 6 }}>
                {panel.bars.map((b) => (
                    <Bar key={b.label} bar={b} labelW={44} height={30} star />
                ))}
            </div>
            <div style={{ display: "flex", gap: 20, marginTop: 20, marginLeft: 58 }}>
                {panel.legend.map((l) => (
                    <div key={l.label} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ display: "flex", width: 12, height: 12, borderRadius: 3, background: l.color }} />
                        <Kicker size={11}>{l.label}</Kicker>
                    </div>
                ))}
            </div>
        </div>
    );
}

function ScorePanel({ panel }: { panel: Extract<UserTabPanel, { kind: "score" }> }) {
    if (panel.standing.length > 0) {
        return (
            <div style={{ display: "flex", flexDirection: "column", width: PANEL_W }}>
                <PanelHead heading="Leaderboard" accent={panel.accent} right="Global" />
                <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: 6, borderRadius: 14, background: "rgba(11,14,18,0.8)", border: `1px solid ${FG_06}` }}>
                    {panel.standing.map((r) => (
                        <StandingRow key={`${r.rank}-${r.name}`} row={r} accent={panel.accent} />
                    ))}
                </div>
                <div style={{ display: "flex", marginTop: 26 }}>
                    <PanelHead heading="Score breakdown" accent={panel.accent} />
                </div>
                <MiniBars bars={panel.bars} />
            </div>
        );
    }
    return (
        <div style={{ display: "flex", flexDirection: "column", width: PANEL_W }}>
            <PanelHead heading="Score breakdown" accent={panel.accent} />
            <div style={{ display: "flex", flexDirection: "column", gap: 13, marginTop: 4 }}>
                {panel.bars.map((b) => (
                    <Bar key={b.label} bar={b} labelW={118} height={26} />
                ))}
            </div>
        </div>
    );
}

function Panel({ panel }: { panel: Exclude<UserTabPanel, { kind: "showcase" }> }) {
    if (panel.kind === "tiles") return <TilesPanel panel={panel} />;
    if (panel.kind === "bars") return <BarsPanel panel={panel} />;
    return <ScorePanel panel={panel} />;
}

/** Avatar, then `name#1234 [EN]` over `Level 120`: the site's own account chip, scaled up. */
function Identity({ user, maxNameW, avatar }: { user: IUserTabOgData["user"]; maxNameW: number; avatar: number }) {
    const art = user.art;
    const tag = user.nickNumber ? `#${user.nickNumber}` : "";
    const pillW = user.server ? 46 : 0;
    const nameSize = [40, 36, 32, 28, 24].find((size) => emWidth(user.nickname + tag) * size + pillW <= maxNameW) ?? 22;
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ display: "flex", width: avatar, height: avatar, flexShrink: 0, borderRadius: 999, overflow: "hidden", background: FG_06, border: `1px solid ${FG_08}` }}>
                {art?.avatarURL ? <img alt="" src={art.avatarURL} width={avatar - 2} height={avatar - 2} style={{ width: avatar - 2, height: avatar - 2, objectFit: "cover" }} /> : null}
            </div>
            <div style={{ display: "flex", flexDirection: "column", maxWidth: maxNameW }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ display: "flex", alignItems: "baseline", fontSize: nameSize, lineHeight: 1, letterSpacing: "-0.02em" }}>
                        <div style={{ display: "flex", fontWeight: 700, color: FG }}>{user.nickname}</div>
                        {tag ? <div style={{ display: "flex", fontWeight: 400, color: FG_55 }}>{tag}</div> : null}
                    </div>
                    {user.server ? <ServerPill server={user.server} /> : null}
                </div>
                {user.level != null ? <div style={{ display: "flex", marginTop: 8, fontSize: 20, color: FG_70 }}>Level {user.level}</div> : null}
            </div>
        </div>
    );
}

/**
 * The Roster card: identity, header and footer squeezed into the left third,
 * so the operators get the rest of the card.
 */
function RosterCard({ data, panel }: { data: IUserTabOgData; panel: Extract<UserTabPanel, { kind: "showcase" }> }) {
    const { user, tab } = data;
    const accent = panel.accent;
    const art = user.art;
    return (
        <CardRoot
            glows={[
                { color: `${accent}1c`, at: "80% 35%" },
                { color: TEAL_GLOW, at: "8% 95%" },
            ]}
        >
            {art?.heroURL ? <Backdrop url={art.heroURL} position={art.heroPosition} /> : null}
            <ArtScrim background="linear-gradient(90deg, #0d1216 0%, #0d1216 28%, rgba(13,18,22,0.9) 36%, rgba(13,18,22,0.86) 100%)" />
            <div style={{ position: "absolute", left: ROSTER_LEFT, top: 44, width: ROSTER_LEFT_W, display: "flex" }}>
                <BrandRow kicker={USER_TAB_LABEL[tab].toUpperCase()} />
            </div>
            <div style={{ position: "absolute", left: ROSTER_LEFT, top: 96, width: ROSTER_LEFT_W, height: 440, display: "flex", flexDirection: "column", justifyContent: "center" }}>
                <Identity user={user} maxNameW={ROSTER_LEFT_W - 72 - 16} avatar={72} />
                <div style={{ display: "flex", marginTop: 26, fontSize: 34, fontWeight: 700, lineHeight: 0.9, letterSpacing: "-0.02em", color: FG }}>{USER_TAB_LABEL[tab]}</div>
                <div style={{ display: "flex", width: 110, height: 3, marginTop: 14, background: `linear-gradient(90deg, ${accent}, ${accent}00)` }} />
                <StatGrid stats={panel.stats} width={ROSTER_LEFT_W} large />
            </div>
            <ShowcaseStage panel={panel} />
            {/* The column is narrow: the path drops "user", which the kicker and the card already say. */}
            <FootRow path={`${siteHost()} / ${tab}`} left={ROSTER_LEFT} right={1200 - ROSTER_LEFT - ROSTER_LEFT_W} />
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, width: 1200, height: 6, display: "flex", background: `linear-gradient(90deg, ${accent}00 0%, ${accent} 50%, ${accent}00 100%)` }} />
        </CardRoot>
    );
}

export function UserTabTemplate(data: IUserTabOgData) {
    const { user, tab, panel } = data;
    if (panel?.kind === "showcase") return <RosterCard data={data} panel={panel} />;
    const accent = panel?.accent ?? "#ec6f5d";
    const label = USER_TAB_LABEL[tab];
    const art = user.art;
    const grade = panel?.kind === "score" ? panel.grade : null;
    // Score leads with its number; the tab's name drops to a kicker.
    const hero = panel?.kind === "score" ? panel.stats[0] : undefined;
    const gridStats = hero && panel ? panel.stats.slice(1) : (panel?.stats ?? []);
    return (
        <CardRoot
            glows={[
                { color: `${accent}1c`, at: "80% 35%" },
                { color: TEAL_GLOW, at: "8% 95%" },
            ]}
        >
            {art?.heroURL ? <Backdrop url={art.heroURL} position={art.heroPosition} /> : null}
            <ArtScrim background="linear-gradient(90deg, #0d1216 0%, #0d1216 28%, rgba(13,18,22,0.9) 36%, rgba(13,18,22,0.86) 100%)" />
            <div style={{ position: "absolute", left: ROSTER_LEFT, top: 44, width: ROSTER_LEFT_W, display: "flex" }}>
                <BrandRow kicker={label.toUpperCase()} />
            </div>
            <div style={{ position: "absolute", left: ROSTER_LEFT, top: 96, width: ROSTER_LEFT_W, height: 440, display: "flex", flexDirection: "column", justifyContent: "center" }}>
                <Identity user={user} maxNameW={ROSTER_LEFT_W - 72 - 16} avatar={72} />
                {hero ? (
                    <div style={{ display: "flex", flexDirection: "column", marginTop: 22 }}>
                        <div style={{ display: "flex", fontSize: 18, fontWeight: 600, color: accent }}>{hero.label}</div>
                        <div style={{ display: "flex", alignItems: "flex-end", gap: 14, marginTop: 8 }}>
                            <div style={{ display: "flex", fontSize: 64, fontWeight: 700, lineHeight: 0.85, letterSpacing: "-0.04em", color: hero.color ?? FG }}>{hero.value}</div>
                            {grade ? <Chip label={`Grade ${grade}`} tint={accent} /> : null}
                        </div>
                    </div>
                ) : (
                    <div style={{ display: "flex", alignItems: "flex-end", gap: 14, marginTop: 26 }}>
                        <div style={{ display: "flex", fontSize: 34, fontWeight: 700, lineHeight: 0.9, letterSpacing: "-0.02em", color: FG }}>{label}</div>
                        {grade ? <Chip label={`Grade ${grade}`} tint={accent} /> : null}
                    </div>
                )}
                <div style={{ display: "flex", width: 110, height: 3, marginTop: 14, background: `linear-gradient(90deg, ${accent}, ${accent}00)` }} />
                {panel ? <StatGrid stats={gridStats} width={ROSTER_LEFT_W} large /> : null}
            </div>
            {panel ? (
                <div style={{ position: "absolute", left: PANEL_LEFT, top: PANEL_TOP, width: PANEL_W, height: PANEL_H, display: "flex", alignItems: "center" }}>
                    <Panel panel={panel} />
                </div>
            ) : null}
            <FootRow path={`${siteHost()} / ${tab}`} left={ROSTER_LEFT} right={1200 - ROSTER_LEFT - ROSTER_LEFT_W} />
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, width: 1200, height: 6, display: "flex", background: `linear-gradient(90deg, ${accent}00 0%, ${accent} 50%, ${accent}00 100%)` }} />
        </CardRoot>
    );
}
