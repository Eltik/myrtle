import { fitCodes, type IStoryChapterOgData } from "../storyChapter";
import { AccentStrip, BrandRow, FG, FG_06, FG_08, FG_45, FG_55, FG_70, FootRow, siteHost } from "./Frame";

const WIDE_GLYPH = /[ᄀ-ᇿ⺀-鿿가-힯豈-﫿＀-￯]/;

function visualLength(text: string): number {
    let n = 0;
    for (const ch of text) n += WIDE_GLYPH.test(ch) ? 1.9 : 1;
    return n;
}

function nameFontSize(name: string): number {
    const len = visualLength(name);
    if (len <= 14) return 84;
    if (len <= 22) return 68;
    if (len <= 32) return 56;
    return 46;
}

/** Crops the white keyline baked into the mainline posters' edges; see the story card. */
const PLATE_BLEED = 24;
/** The logotype is a 516x260 PNG; it is drawn at this box, contained and left-aligned. */
const LOGO_W = 380;
const LOGO_H = 170;

/**
 * The logotype cropped to its ink and fitted to the box, left-aligned with the
 * text under it. Without bounds (a PNG the reader does not decode) it is drawn
 * whole, contained.
 */
function Logotype({ url, box }: { url: string; box?: IStoryChapterOgData["titleBox"] }) {
    if (!box) {
        return (
            <div style={{ display: "flex", width: LOGO_W, height: LOGO_H }}>
                <img alt="" src={url} width={LOGO_W} height={LOGO_H} style={{ width: LOGO_W, height: LOGO_H, objectFit: "contain" }} />
            </div>
        );
    }
    const scale = Math.min(LOGO_W / box.w, LOGO_H / box.h);
    return (
        <div style={{ display: "flex", position: "relative", width: Math.round(box.w * scale), height: Math.round(box.h * scale), overflow: "hidden" }}>
            <img alt="" src={url} width={Math.round(box.width * scale)} height={Math.round(box.height * scale)} style={{ position: "absolute", left: -Math.round(box.x * scale), top: -Math.round(box.y * scale), width: Math.round(box.width * scale), height: Math.round(box.height * scale) }} />
        </div>
    );
}

/**
 * The plate, cover-fit to the right of the card. A mainline key visual is a
 * poster with the chapter's title typeset across its bottom fifth, which the
 * card already draws as the logotype: those are drawn 40% taller and anchored
 * to the top, so the baked-in title falls below the card's edge.
 */
function Plate({ data }: { data: IStoryChapterOgData }) {
    if (!data.artURL) {
        return <div style={{ position: "absolute", right: 56, top: 0, bottom: 0, display: "flex", alignItems: "center", fontFamily: "Geist Mono", fontWeight: 700, fontSize: 200, letterSpacing: "-0.04em", color: "rgba(255,255,255,0.045)", lineHeight: 1 }}>{data.watermark}</div>;
    }
    // Both sides scale, so the box keeps the card's aspect and cover-fit still
    // fills it by height: the extra 40% hangs below the 630 px edge.
    const tall = data.tallPlate ? 1.4 : 1;
    const w = Math.round(800 * tall) + 2 * PLATE_BLEED;
    const h = Math.round(630 * tall) + 2 * PLATE_BLEED;
    return (
        <div style={{ position: "absolute", left: 400, top: 0, width: 800, height: 630, display: "flex", overflow: "hidden" }}>
            <img alt="" src={data.artURL} width={w} height={h} style={{ position: "absolute", left: -PLATE_BLEED, top: -PLATE_BLEED, width: w, height: h, objectFit: "cover", objectPosition: data.tallPlate ? "50% 0%" : data.artPosition }} />
        </div>
    );
}

function CodePill({ code, accent, lead }: { code: string; accent: string; lead: boolean }) {
    return (
        <div
            style={{
                display: "flex",
                padding: "6px 10px",
                borderRadius: 7,
                fontFamily: "Geist Mono",
                fontWeight: 700,
                fontSize: 15,
                letterSpacing: "0.02em",
                lineHeight: 1,
                background: lead ? accent : FG_06,
                color: lead ? "#0b1116" : FG_70,
                border: `1px solid ${lead ? accent : FG_08}`,
            }}
        >
            {code}
        </div>
    );
}

export function StoryChapterTemplate(data: IStoryChapterOgData) {
    const { name, subtitle, categoryLabel, chapterTag, stats, accent, titleURL } = data;
    const { shown: codes, more: moreCodes } = fitCodes(data.codes, data.moreCodes);
    return (
        <div
            style={{
                width: 1200,
                height: 630,
                display: "flex",
                background: `radial-gradient(ellipse 70% 60% at 82% 35%, ${accent}24, transparent 65%), linear-gradient(135deg, #0e141a 0%, #15202a 60%, #0c1218 100%)`,
                color: FG,
                fontFamily: "Inter",
                position: "relative",
                overflow: "hidden",
            }}
        >
            <Plate data={data} />
            <div style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, display: "flex", background: "linear-gradient(90deg, #0d1216 0%, rgba(13,18,22,0.97) 34%, rgba(13,18,22,0.62) 52%, rgba(13,18,22,0.12) 76%, transparent 100%), linear-gradient(0deg, #0d1216 0%, transparent 30%)" }} />
            <div style={{ position: "absolute", left: 64, top: 56, width: 1072, display: "flex" }}>
                <BrandRow kicker="STORY · CHAPTER" kickerShadow="0 1px 8px rgba(0,0,0,0.7)" />
            </div>
            <div style={{ position: "absolute", left: 0, top: 0, width: 740, height: 630, padding: "56px 64px", display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", height: 28 }} />
                <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center", marginTop: 12 }}>
                    <div style={{ display: "flex", gap: 10, alignItems: "center", fontFamily: "Geist Mono", fontSize: 14, letterSpacing: "0.16em", textTransform: "uppercase", color: FG_55, marginBottom: 14 }}>
                        <div style={{ display: "flex", width: 22, height: 2, background: accent }} />
                        <div style={{ display: "flex", color: accent }}>{categoryLabel}</div>
                        {chapterTag ? <div style={{ display: "flex", color: FG_45 }}>·</div> : null}
                        {chapterTag ? <div style={{ display: "flex", color: FG_70 }}>{chapterTag}</div> : null}
                    </div>
                    {titleURL ? <Logotype url={titleURL} box={data.titleBox} /> : <div style={{ display: "flex", fontSize: nameFontSize(name), fontWeight: 700, lineHeight: 1.02, letterSpacing: "-0.025em", color: FG, maxWidth: 620 }}>{name}</div>}
                    {/* The logotype already spells the name, so beside it only the subtitle is printed. */}
                    {titleURL ? (
                        subtitle ? (
                            <div style={{ display: "flex", fontSize: 28, fontWeight: 700, lineHeight: 1.2, color: FG, letterSpacing: "-0.01em", marginTop: 18, maxWidth: 620 }}>{subtitle}</div>
                        ) : null
                    ) : subtitle ? (
                        <div style={{ display: "flex", fontSize: 26, lineHeight: 1.2, color: FG_70, marginTop: 14, maxWidth: 600 }}>{subtitle}</div>
                    ) : null}
                    {codes.length > 0 ? (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 22, maxWidth: 600 }}>
                            {codes.map((code, i) => (
                                <CodePill key={code} code={code} accent={accent} lead={i === 0} />
                            ))}
                            {moreCodes > 0 ? <div style={{ display: "flex", alignItems: "center", padding: "6px 4px", fontFamily: "Geist Mono", fontSize: 15, color: FG_55, lineHeight: 1 }}>{`+${moreCodes}`}</div> : null}
                        </div>
                    ) : null}
                    <div style={{ display: "flex", marginTop: 22, background: FG_06, border: `1px solid ${FG_08}`, borderRadius: 12, overflow: "hidden", width: 160 * stats.length + 40, maxWidth: 600 }}>
                        {stats.map((s, i) => (
                            <div key={s.label} style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, padding: "13px 18px", borderLeft: i === 0 ? "none" : `1px solid ${FG_08}` }}>
                                <div style={{ display: "flex", fontFamily: "Geist Mono", fontSize: 10, letterSpacing: "0.22em", textTransform: "uppercase", color: FG_55 }}>{s.label}</div>
                                <div style={{ display: "flex", fontSize: 24, fontWeight: 700, color: FG, lineHeight: 1, letterSpacing: "-0.01em" }}>{s.value}</div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
            <FootRow path={`${siteHost()} / stories`} />
            <AccentStrip color={accent} />
        </div>
    );
}
