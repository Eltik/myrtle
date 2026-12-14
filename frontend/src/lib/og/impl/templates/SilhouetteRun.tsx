import { type ISilhouetteOgTile, type ISilhouetteRunOgData, tileGrid } from "../silhouette";
import { DefaultTemplate } from "./Default";
import { BrandRow, CardRoot, Chip, CORAL, emWidth, FG, FG_06, FG_08, FG_45, FG_55, FG_70, FootRow, Kicker, siteHost, TEAL_GLOW } from "./Frame";

const NAMED = "#5dd39e";
const MISSED = CORAL;

/** The rounds panel: right of the score column, between the header and the footer. */
const PANEL_LEFT = 612;
const PANEL_W = 1200 - PANEL_LEFT - 64;
const PANEL_TOP = 132;
const PANEL_H = 404;
const GAP = 8;

function nameFontSize(name: string): number {
    const w = emWidth(name);
    for (const size of [40, 34, 30]) if (w * size <= 400) return size;
    return 26;
}

function Tile({ tile, size }: { tile: ISilhouetteOgTile; size: number }) {
    const inner = size - 4;
    const badge = Math.max(14, Math.round(size * 0.24));
    return (
        <div style={{ display: "flex", position: "relative", width: size, height: size, borderRadius: Math.round(size * 0.14), overflow: "hidden", border: `2px solid ${tile.named ? `${NAMED}cc` : `${MISSED}88`}`, background: FG_06 }}>
            {tile.avatarURL ? <img alt="" src={tile.avatarURL} width={inner} height={inner} style={{ width: inner, height: inner, objectFit: "cover" }} /> : null}
            {/* A miss is drawn as the silhouette it stayed: the face blacked out under a red wash. */}
            {tile.named ? null : <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: inner, height: inner, background: "linear-gradient(180deg, rgba(8,10,12,0.78), rgba(40,12,10,0.86))" }} />}
            <div
                style={{
                    display: "flex",
                    position: "absolute",
                    right: 3,
                    bottom: 3,
                    height: badge,
                    minWidth: badge,
                    padding: "0 4px",
                    borderRadius: badge,
                    alignItems: "center",
                    justifyContent: "center",
                    background: tile.named ? NAMED : "rgba(13,18,22,0.9)",
                    color: tile.named ? "#08130d" : MISSED,
                    fontFamily: "Geist Mono",
                    fontWeight: 700,
                    fontSize: Math.round(badge * 0.62),
                    lineHeight: 1,
                }}
            >
                {tile.named ? `+${tile.points}` : "×"}
            </div>
        </div>
    );
}

export function SilhouetteRunTemplate(data: ISilhouetteRunOgData) {
    if (data.preset) return DefaultTemplate(data.preset);
    const { playerName, avatarURL, score, named, rounds, clock, day, tiles, moreRounds, modeLabel, artLabel, poolLabel, server, withCn } = data;
    const accuracy = rounds > 0 ? named / rounds : 0;
    const shown = tiles.length + (moreRounds > 0 ? 1 : 0);
    const grid = tileGrid(shown, PANEL_W, PANEL_H - 30, GAP);
    const gridW = grid.cols * grid.size + (grid.cols - 1) * GAP;

    return (
        <CardRoot
            glows={[
                { color: "rgba(93,211,158,0.10)", at: "82% 40%" },
                { color: TEAL_GLOW, at: "8% 92%" },
            ]}
        >
            <div style={{ position: "absolute", left: 64, top: 56, width: 1072, display: "flex" }}>
                <BrandRow kicker="SILHOUETTE QUIZ · RUN" />
            </div>
            <div style={{ position: "absolute", left: 64, top: 120, width: 500, height: 430, display: "flex", flexDirection: "column", justifyContent: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                    <div style={{ display: "flex", width: 64, height: 64, borderRadius: 12, overflow: "hidden", background: FG_06, border: `1px solid ${FG_08}`, flexShrink: 0 }}>{avatarURL ? <img alt="" src={avatarURL} width={62} height={62} style={{ width: 62, height: 62, objectFit: "cover" }} /> : null}</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <div style={{ display: "flex", fontSize: nameFontSize(playerName), fontWeight: 700, lineHeight: 1, letterSpacing: "-0.02em" }}>{playerName}</div>
                        <div style={{ display: "flex", fontFamily: "Geist Mono", fontSize: 14, letterSpacing: "0.12em", color: FG_55 }}>{day}</div>
                    </div>
                </div>
                <div style={{ display: "flex", alignItems: "flex-end", gap: 14, marginTop: 26 }}>
                    <div style={{ display: "flex", fontSize: 132, fontWeight: 700, lineHeight: 0.86, letterSpacing: "-0.05em", color: FG }}>{String(score)}</div>
                    <Kicker size={14} color={FG_70} style={{ marginBottom: 10 }}>
                        points
                    </Kicker>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 26, width: 440 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                            <div style={{ display: "flex", fontSize: 28, fontWeight: 700, color: NAMED, lineHeight: 1 }}>{`${named}/${rounds}`}</div>
                            <Kicker size={11}>named</Kicker>
                        </div>
                        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                            <Kicker size={11}>time</Kicker>
                            <div style={{ display: "flex", fontFamily: "Geist Mono", fontSize: 24, fontWeight: 700, color: FG, lineHeight: 1 }}>{clock}</div>
                        </div>
                    </div>
                    <div style={{ display: "flex", width: 440, height: 8, borderRadius: 8, background: FG_08, overflow: "hidden" }}>
                        <div style={{ display: "flex", width: Math.round(440 * accuracy), height: 8, background: `linear-gradient(90deg, ${NAMED}99, ${NAMED})` }} />
                    </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 24 }}>
                    <Chip label={modeLabel} tint={NAMED} />
                    <Chip label={artLabel} />
                    <Chip label={poolLabel} />
                    <Chip label={withCn ? `${server.toUpperCase()} + CN` : server.toUpperCase()} />
                </div>
            </div>
            <div style={{ position: "absolute", left: PANEL_LEFT, top: PANEL_TOP, width: PANEL_W, height: PANEL_H, display: "flex", flexDirection: "column", alignItems: "flex-end", justifyContent: "center" }}>
                <div style={{ display: "flex", width: gridW, justifyContent: "space-between", marginBottom: 12 }}>
                    <Kicker size={11} color={FG_70}>
                        rounds
                    </Kicker>
                    <div style={{ display: "flex", gap: 14 }}>
                        <Kicker size={11} color={NAMED}>
                            {`${named} named`}
                        </Kicker>
                        <Kicker size={11} color={MISSED}>
                            {`${rounds - named} missed`}
                        </Kicker>
                    </div>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: GAP, width: gridW }}>
                    {tiles.map((t, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: a round's place is its identity; an operator can come up twice
                        <Tile key={i} tile={t} size={grid.size} />
                    ))}
                    {moreRounds > 0 ? (
                        <div
                            style={{ display: "flex", width: grid.size, height: grid.size, borderRadius: Math.round(grid.size * 0.14), border: `1px dashed ${FG_45}`, alignItems: "center", justifyContent: "center", fontFamily: "Geist Mono", fontWeight: 700, fontSize: Math.round(grid.size * 0.26), color: FG_70 }}
                        >{`+${moreRounds}`}</div>
                    ) : null}
                </div>
            </div>
            <FootRow path={`${siteHost()} / silhouette-quiz`} />
            <div style={{ position: "absolute", left: 0, bottom: 0, width: 1200, height: 6, display: "flex" }}>
                <div style={{ display: "flex", width: `${accuracy * 100}%`, height: 6, background: NAMED }} />
                <div style={{ display: "flex", flex: 1, height: 6, background: `${MISSED}aa` }} />
            </div>
        </CardRoot>
    );
}
