//! Client fonts the story reader measures with, read from the player data (`sharedassets*.assets`).
use std::path::{Path, PathBuf};

use crate::unity::serialized_file::SerializedFile;

pub const FONT_ROOT: &str = "spine/avg/fonts";

pub const FONT_SERVERS: [&str; 5] = ["cn", "en", "jp", "kr", "tw"];

/// `DynFontLoader._fontName` of the spell sticker Texts (`sticker_*_fx_spell`, 2.8.01): sami main and sub, fire both.
pub const SPELL_FONTS: [&str; 3] = ["方正特雅宋_GBK", "RoHMinSinkStd-UB", "NotoSansHans-Medium"];

const FONT_CLASS: i32 = 128;

/// A file name for a logical font name: ASCII letters and digits lowercased, `-` kept, anything else as `_` plus its hex code point.
#[must_use]
pub fn font_slug(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if c == '-' {
            out.push('-');
        } else {
            out.push_str(&format!("_{:x}", u32::from(c)));
        }
    }
    out
}

/// The extension a font blob's signature names: `otf` for CFF, `ttf` for TrueType, `ttc` for a collection.
#[must_use]
pub fn font_ext(blob: &[u8]) -> Option<&'static str> {
    match blob.get(..4)? {
        b"OTTO" => Some("otf"),
        [0, 1, 0, 0] | b"true" => Some("ttf"),
        b"ttcf" => Some("ttc"),
        _ => None,
    }
}

fn u32_at(b: &[u8], i: usize) -> Option<usize> {
    let s = b.get(i..i + 4)?;
    usize::try_from(u32::from_le_bytes([s[0], s[1], s[2], s[3]])).ok()
}

/// `Font.m_Name` and `Font.m_FontData` of one serialized Font: the name is the leading aligned string,
/// the data the first length-prefixed blob that starts with a font signature and fits the object.
#[must_use]
pub fn font_of(raw: &[u8]) -> Option<(String, &[u8])> {
    let n = u32_at(raw, 0)?;
    let name = std::str::from_utf8(raw.get(4..4 + n)?).ok()?.to_string();
    let mut i = (4 + n + 3) & !3;
    while i + 8 <= raw.len() {
        if let Some(len) = u32_at(raw, i)
            && len >= 12
            && i + 4 + len <= raw.len()
            && font_ext(&raw[i + 4..]).is_some()
        {
            return Some((name, &raw[i + 4..i + 4 + len]));
        }
        i += 4;
    }
    None
}

fn f32_at(b: &[u8], i: usize) -> Option<f64> {
    let s = b.get(i..i + 4)?;
    Some(f64::from(f32::from_le_bytes([s[0], s[1], s[2], s[3]])))
}

/// The serialized `Font` fields the legacy `TextGenerator` lays text out with, at the import size `size`.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FontMetrics {
    pub name: String,
    pub file: String,
    pub face: String,
    pub size: f64,
    pub line_spacing: f64,
    pub ascent: f64,
    pub descent: f64,
    pub font_names: Vec<String>,
    pub fallback_fonts: usize,
    pub round_advance: bool,
    pub cmap: Vec<[u32; 2]>,
}

fn be16(b: &[u8], i: usize) -> Option<usize> {
    b.get(i..i + 2)
        .map(|s| usize::from(u16::from_be_bytes([s[0], s[1]])))
}

fn be32(b: &[u8], i: usize) -> Option<u32> {
    b.get(i..i + 4)
        .map(|s| u32::from_be_bytes([s[0], s[1], s[2], s[3]]))
}

fn format4(font: &[u8], s: usize, cps: &mut Vec<u32>) {
    let seg = be16(font, s + 6).unwrap_or(0) / 2;
    for j in 0..seg {
        let (Some(end), Some(start), Some(delta), Some(range)) = (
            be16(font, s + 14 + 2 * j),
            be16(font, s + 16 + 2 * seg + 2 * j),
            be16(font, s + 16 + 4 * seg + 2 * j),
            be16(font, s + 16 + 6 * seg + 2 * j),
        ) else {
            continue;
        };
        for c in start..=end.min(0xfffe) {
            let glyph = if range == 0 {
                (c + delta) & 0xffff
            } else {
                match be16(font, s + 16 + 6 * seg + 2 * j + range + 2 * (c - start)) {
                    Some(0) | None => 0,
                    Some(g) => (g + delta) & 0xffff,
                }
            };
            if glyph != 0 {
                cps.extend(u32::try_from(c));
            }
        }
    }
}

fn format12(font: &[u8], s: usize, cps: &mut Vec<u32>) {
    for j in 0..be32(font, s + 12).unwrap_or(0) as usize {
        let r = s + 16 + 12 * j;
        if let (Some(a), Some(z), Some(g)) = (be32(font, r), be32(font, r + 4), be32(font, r + 8)) {
            cps.extend((a..=z.min(0x0010_ffff)).filter(|c| g + (c - a) != 0));
        }
    }
}

/// The code points an sfnt's `cmap` (formats 4 and 12, every subtable) maps to a non-zero glyph, as sorted inclusive runs.
#[must_use]
pub fn cmap_runs(font: &[u8]) -> Vec<[u32; 2]> {
    let tables = be16(font, 4).unwrap_or(0);
    let Some(off) = (0..tables).find_map(|t| {
        let r = 12 + 16 * t;
        if font.get(r..r + 4) == Some(b"cmap") {
            be32(font, r + 8)
        } else {
            None
        }
    }) else {
        return Vec::new();
    };
    let off = off as usize;
    let mut cps: Vec<u32> = Vec::new();
    for k in 0..be16(font, off + 2).unwrap_or(0) {
        let Some(sub) = be32(font, off + 8 + 8 * k) else {
            continue;
        };
        let s = off + sub as usize;
        match be16(font, s) {
            Some(4) => format4(font, s, &mut cps),
            Some(12) => format12(font, s, &mut cps),
            _ => {}
        }
    }
    cps.sort_unstable();
    cps.dedup();
    let mut runs: Vec<[u32; 2]> = Vec::new();
    for c in cps {
        match runs.last_mut() {
            Some(r) if r[1] + 1 == c => r[1] = c,
            _ => runs.push([c, c]),
        }
    }
    runs
}

#[must_use]
pub fn sfnt_name(font: &[u8], id: usize) -> Option<String> {
    let tables = be16(font, 4)?;
    let off = (0..tables).find_map(|t| {
        let r = 12 + 16 * t;
        (font.get(r..r + 4) == Some(b"name")).then(|| be32(font, r + 8))?
    })? as usize;
    let (count, strings) = (be16(font, off + 2)?, be16(font, off + 4)?);
    (0..count).find_map(|i| {
        let r = off + 6 + 12 * i;
        let (platform, nid) = (be16(font, r)?, be16(font, r + 6)?);
        let (len, at) = (be16(font, r + 8)?, be16(font, r + 10)?);
        if nid != id {
            return None;
        }
        let raw = font.get(off + strings + at..off + strings + at + len)?;
        match platform {
            0 | 3 => String::from_utf16(
                &raw.as_chunks::<2>()
                    .0
                    .iter()
                    .map(|c| u16::from_be_bytes(*c))
                    .collect::<Vec<_>>(),
            )
            .ok(),
            1 => Some(raw.iter().map(|&b| char::from(b)).collect()),
            _ => None,
        }
    })
}

/// `m_LineSpacing` and `m_FontSize` lead the object after the name (with `m_DefaultMaterial` between them);
/// `m_Ascent`, `m_Descent`, `m_DefaultStyle`, `m_FontNames`, `m_FallbackFonts`, `m_FontRenderingMode`,
/// `m_UseLegacyBoundsCalculation` and `m_ShouldRoundAdvanceValue` follow `m_FontData`.
#[must_use]
pub fn font_metrics(raw: &[u8]) -> Option<FontMetrics> {
    let (name, blob) = font_of(raw)?;
    let head = (4 + u32_at(raw, 0)? + 3) & !3;
    let line_spacing = f32_at(raw, head)?;
    let size = f32_at(raw, head + 16)?;
    let blob_end = blob.as_ptr() as usize - raw.as_ptr() as usize + blob.len();
    let mut i = (blob_end + 3) & !3;
    let ascent = f32_at(raw, i)?;
    let descent = f32_at(raw, i + 4)?;
    i += 12;
    let count = u32_at(raw, i)?;
    i += 4;
    let mut font_names = Vec::new();
    for _ in 0..count {
        let n = u32_at(raw, i)?;
        font_names.push(
            std::str::from_utf8(raw.get(i + 4..i + 4 + n)?)
                .ok()?
                .to_string(),
        );
        i = (i + 4 + n + 3) & !3;
    }
    let fallback_fonts = u32_at(raw, i)?;
    i += 4 + 12 * fallback_fonts + 4;
    let round_advance = *raw.get(i + 1)? != 0;
    Some(FontMetrics {
        file: format!("{}.{}", font_slug(&name), font_ext(blob)?),
        face: sfnt_name(blob, 6).unwrap_or_default(),
        name,
        size,
        line_spacing,
        ascent,
        descent,
        font_names,
        fallback_fonts,
        round_advance,
        cmap: cmap_runs(blob),
    })
}

/// The serialized files of a player data directory, a `name.splitN` series joined in order under `name`.
#[must_use]
pub fn player_files(data_dir: &Path) -> Vec<(String, Vec<u8>)> {
    let mut paths: Vec<PathBuf> = std::fs::read_dir(data_dir)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .collect();
    paths.sort();
    let mut groups: std::collections::BTreeMap<String, Vec<(usize, PathBuf)>> =
        std::collections::BTreeMap::new();
    for p in paths {
        let file = p
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        let (stem, part) = match file.rsplit_once(".split") {
            Some((stem, n)) if !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()) => {
                (stem.to_string(), n.parse().unwrap_or(0))
            }
            _ => (file, 0),
        };
        groups.entry(stem).or_default().push((part, p));
    }
    groups
        .into_iter()
        .filter_map(|(stem, mut parts)| {
            parts.sort();
            let mut bytes = Vec::new();
            for (_, p) in parts {
                bytes.extend(std::fs::read(p).ok()?);
            }
            Some((stem, bytes))
        })
        .collect()
}

/// Every Font named in `wanted` found in the serialized files of `data_dir` (one server's client), written as
/// `<out>/<FONT_ROOT>/<server>/<slug>.<ext>` beside its `<slug>.json` metrics; the first file that holds a name wins.
/// Servers share the logical names but not the data: the EN `方正特雅宋_GBK` is Oswald DemiBold.
pub fn export_fonts(
    data_dir: &Path,
    out_root: &Path,
    server: &str,
    wanted: &[&str],
) -> Vec<(String, PathBuf)> {
    let mut done: Vec<(String, PathBuf)> = Vec::new();
    for (_, bytes) in player_files(data_dir) {
        if done.len() == wanted.len() {
            break;
        }
        let Ok(sf) = SerializedFile::parse(bytes) else {
            continue;
        };
        for obj in sf.objects.iter().filter(|o| o.class_id == FONT_CLASS) {
            let Ok(start) = usize::try_from(obj.byte_start) else {
                continue;
            };
            let Some(raw) = sf.data.get(start..start + obj.byte_size as usize) else {
                continue;
            };
            let Some((name, blob)) = font_of(raw) else {
                continue;
            };
            if !wanted.contains(&name.as_str()) || done.iter().any(|(n, _)| *n == name) {
                continue;
            }
            let Some(ext) = font_ext(blob) else {
                continue;
            };
            let dir = out_root.join(FONT_ROOT).join(server);
            let file = dir.join(format!("{}.{ext}", font_slug(&name)));
            let metrics = font_metrics(raw).and_then(|m| serde_json::to_string(&m).ok());
            if std::fs::create_dir_all(&dir).is_ok()
                && super::failures::write(&file, blob).is_ok()
                && metrics.is_some_and(|m| {
                    super::failures::write(dir.join(format!("{}.json", font_slug(&name))), m)
                        .is_ok()
                })
            {
                done.push((name, file));
            }
        }
    }
    done
}
