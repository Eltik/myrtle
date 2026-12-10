import { tileGrid } from "../silhouette";
import { type IPanelBar, type IPanelStat, type IPanelTile, type IUserTabOgData, USER_TAB_LABEL, type UserTabPanel } from "../userTab";
import { ArtScrim, BrandRow, CardRoot, Chip, emWidth, FG, FG_06, FG_08, FG_45, FG_55, FG_70, FootRow, Kicker, RARITY_COLOR, StarIcon, siteHost, TEAL_GLOW } from "./Frame";

const PANEL_LEFT = 560;
const PANEL_W = 1200 - PANEL_LEFT - 64;
const PANEL_TOP = 128;
const PANEL_H = 412;
const GAP = 8;
const NAME_MAX_W = 330;

function nicknameFontSize(nickname: string): number {
    const w = emWidth(nickname);
    for (const size of [52, 44, 38, 32]) if (w * size <= NAME_MAX_W) return size;
    return 28;
}

/** The profile's own background, drawn faintly behind the panel: it keeps the card the player's without fighting the data. */
function Backdrop({ url, position }: { url: string; position: string }) {
    return (
        <div style={{ position: "absolute", left: 380, top: 0, width: 820, height: 630, display: "flex", overflow: "hidden" }}>
            <img alt="" src={url} width={820} height={630} style={{ width: 820, height: 630, objectFit: "cover", objectPosition: position }} />
        </div>
    );
}

function StatGrid({ stats }: { stats: IPanelStat[] }) {
    return (
        <div style={{ display: "flex", flexWrap: "wrap", width: 432, marginTop: 26, background: FG_06, border: `1px solid ${FG_08}`, borderRadius: 14, overflow: "hidden" }}>
            {stats.map((s, i) => (
                <div
                    key={s.label}
                    style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 7,
                        width: stats.length % 2 === 1 && i === stats.length - 1 ? 430 : 215,
                        padding: "15px 18px",
                        borderLeft: i % 2 === 1 ? `1px solid ${FG_08}` : "none",
                        borderTop: i >= 2 ? `1px solid ${FG_08}` : "none",
                    }}
                >
                    <div style={{ display: "flex", fontFamily: "Geist Mono", fontSize: 11, letterSpacing: "0.2em", textTransform: "uppercase", color: FG_55 }}>{s.label}</div>
                    <div style={{ display: "flex", fontSize: 34, fontWeight: 700, lineHeight: 1, letterSpacing: "-0.02em", color: s.color ?? FG }}>{s.value}</div>
                </div>
            ))}
        </div>
    );
}

function Tile({ tile, size, fit }: { tile: IPanelTile; size: number; fit: "cover" | "contain" }) {
    const color = tile.rarity > 0 ? (RARITY_COLOR[tile.rarity] ?? FG_55) : undefined;
    const pad = fit === "contain" ? Math.round(size * 0.1) : 0;
    const img = size - 2 - pad * 2;
    const captionSize = Math.max(13, Math.round(size * 0.17));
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
                <div style={{ display: "flex", position: "absolute", left: 0, bottom: color ? 3 : 0, width: size, height: Math.round(size * 0.36), alignItems: "flex-end", justifyContent: "center", paddingBottom: 3, background: "linear-gradient(0deg, rgba(8,11,14,0.92), transparent)" }}>
                    <div style={{ display: "flex", fontFamily: "Geist Mono", fontWeight: 700, fontSize: captionSize, color: FG, lineHeight: 1, letterSpacing: "0.02em" }}>{tile.caption}</div>
                </div>
            ) : null}
            {tile.badge ? (
                <div style={{ display: "flex", position: "absolute", right: 3, top: 3, padding: "2px 5px", borderRadius: 5, background: "rgba(13,18,22,0.88)", color: "#ffce95", fontFamily: "Geist Mono", fontWeight: 700, fontSize: Math.max(9, Math.round(size * 0.13)), lineHeight: 1 }}>{tile.badge}</div>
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

function Panel({ panel }: { panel: UserTabPanel }) {
    if (panel.kind === "tiles") return <TilesPanel panel={panel} />;
    if (panel.kind === "bars") return <BarsPanel panel={panel} />;
    return <ScorePanel panel={panel} />;
}

export function UserTabTemplate(data: IUserTabOgData) {
    const { user, tab, panel } = data;
    const accent = panel?.accent ?? "#ec6f5d";
    const label = USER_TAB_LABEL[tab];
    const art = user.art;
    const grade = panel?.kind === "score" ? panel.grade : null;
    return (
        <CardRoot
            glows={[
                { color: `${accent}1c`, at: "80% 35%" },
                { color: TEAL_GLOW, at: "8% 95%" },
            ]}
        >
            {art?.heroURL ? <Backdrop url={art.heroURL} position={art.heroPosition} /> : null}
            <ArtScrim background="linear-gradient(90deg, #0d1216 0%, #0d1216 32%, rgba(13,18,22,0.9) 48%, rgba(13,18,22,0.84) 100%), linear-gradient(0deg, #0d1216 0%, transparent 30%)" />
            <div style={{ position: "absolute", left: 64, top: 56, width: 1072, display: "flex" }}>
                <BrandRow kicker={`PLAYER · ${label.toUpperCase()}`} />
            </div>
            <div style={{ position: "absolute", left: 64, top: 112, width: 440, height: 440, display: "flex", flexDirection: "column", justifyContent: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                    <div style={{ display: "flex", width: 76, height: 76, flexShrink: 0, borderRadius: 12, overflow: "hidden", background: FG_06, border: `1px solid ${FG_08}` }}>
                        {art?.avatarURL ? <img alt="" src={art.avatarURL} width={74} height={74} style={{ width: 74, height: 74, objectFit: "cover" }} /> : null}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", maxWidth: NAME_MAX_W }}>
                        <div style={{ display: "flex", fontSize: nicknameFontSize(user.nickname), fontWeight: 700, lineHeight: 1, letterSpacing: "-0.025em", color: FG }}>{user.nickname}</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, fontFamily: "Geist Mono", fontSize: 16, letterSpacing: "0.06em", color: FG_55 }}>
                            {[user.nickNumber ? `#${user.nickNumber}` : null, user.server, user.level != null ? `LV ${user.level}` : null]
                                .filter((part): part is string => Boolean(part))
                                .flatMap((part, i) => [
                                    i > 0 ? (
                                        <div key={`dot${part}`} style={{ display: "flex", color: FG_45 }}>
                                            ·
                                        </div>
                                    ) : null,
                                    <div key={part} style={{ display: "flex" }}>
                                        {part}
                                    </div>,
                                ])}
                        </div>
                    </div>
                </div>
                <div style={{ display: "flex", alignItems: "flex-end", gap: 16, marginTop: 30 }}>
                    <div style={{ display: "flex", fontSize: 64, fontWeight: 700, lineHeight: 0.9, letterSpacing: "-0.035em", color: FG }}>{label}</div>
                    {grade ? <Chip label={`Grade ${grade}`} tint={accent} /> : null}
                </div>
                <div style={{ display: "flex", width: 120, height: 3, marginTop: 14, background: `linear-gradient(90deg, ${accent}, ${accent}00)` }} />
                {panel ? <StatGrid stats={panel.stats} /> : null}
            </div>
            {panel ? (
                <div style={{ position: "absolute", left: PANEL_LEFT, top: PANEL_TOP, width: PANEL_W, height: PANEL_H, display: "flex", alignItems: "center" }}>
                    <Panel panel={panel} />
                </div>
            ) : null}
            <FootRow path={`${siteHost()} / user / ${tab}`} />
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, width: 1200, height: 6, display: "flex", background: `linear-gradient(90deg, ${accent}00 0%, ${accent} 50%, ${accent}00 100%)` }} />
        </CardRoot>
    );
}
