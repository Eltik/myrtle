use std::collections::HashMap;
use std::path::Path;

use super::texture::{DecodedTexture, save_decoded_texture};

const ALPHA_SUFFIX: &str = "[alpha]";

/// Detect `[alpha]` pairs among decoded textures, merge them, and export all
/// results to `output_dir`. Returns the number of files written.
///
/// For each pair (`foo` + `foo[alpha]`):
///   - Saves merged RGBA as `foo.png`
///   - Saves the alpha texture as `foo[alpha].png`
///
/// Textures without a pair are saved as-is.
#[must_use]
pub fn merge_and_export(textures: HashMap<String, DecodedTexture>, output_dir: &Path) -> usize {
    merge_and_export_paired(textures, output_dir, &HashMap::new())
}

/// True when `UNPACKER_ALPHA_BY_NAME=1` asks for the name rule alone: the
/// kill switch for reference pairing, which restores the pre-2026-09-29 AVG
/// character PNGs exactly.
#[must_use]
pub fn alpha_by_name_only() -> bool {
    std::env::var("UNPACKER_ALPHA_BY_NAME").as_deref() == Ok("1")
}

/// Where each colour texture takes its alpha from: `colour -> alpha`, both by
/// texture name. An explicit `pairs` entry wins when both of its textures are
/// present (the AVG character hub's per-sprite `alphaTex`, which does not
/// follow names and may give several colours one alpha); every other colour
/// falls back to the name rule, `foo` + `foo[alpha]`. Sorted by colour name,
/// so a report built from it is deterministic.
#[must_use]
pub fn resolve_pairs<T>(
    textures: &HashMap<String, T>,
    pairs: &HashMap<String, String>,
) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = textures
        .keys()
        .filter_map(|colour| {
            let by_ref = pairs
                .get(colour)
                .filter(|a| !alpha_by_name_only() && textures.contains_key(a.as_str()))
                .cloned();
            let by_name = || {
                let a = format!("{colour}{ALPHA_SUFFIX}");
                textures.contains_key(&a).then_some(a)
            };
            by_ref.or_else(by_name).map(|a| (colour.clone(), a))
        })
        .collect();
    out.sort();
    out
}

/// [`merge_and_export`] with an explicit `colour -> alpha` pairing that wins
/// over the name rule (see [`resolve_pairs`]). The files written are the same
/// set either way, one PNG per texture under its own name: a paired colour is
/// written merged, every alpha texture and every unpaired colour as-is.
#[must_use]
pub fn merge_and_export_paired(
    textures: HashMap<String, DecodedTexture>,
    output_dir: &Path,
    pairs: &HashMap<String, String>,
) -> usize {
    let mut exported = 0;
    let resolved: HashMap<String, String> = resolve_pairs(&textures, pairs).into_iter().collect();

    for (name, tex) in &textures {
        let merged;
        let out = match resolved.get(name).and_then(|a| textures.get(a)) {
            Some(alpha) => {
                merged = combine_with_alpha(tex, alpha);
                &merged
            }
            None => tex,
        };
        match save_decoded_texture(out, output_dir) {
            Ok(()) => exported += 1,
            Err(e) => eprintln!("  error saving {name}: {e}"),
        }
    }

    exported
}

/// Top-level texture folders `--alpha-masks` covers when given no value: the
/// full operator and skin art, whose silhouettes the Silhouette Quiz draws.
pub const DEFAULT_MASK_ROOTS: &[&str] = &["chararts", "skinpack"];

/// Whether `sub` (a path under `textures/`) sits in one of `roots`, matched on
/// its first component. Empty `roots` covers nothing.
#[must_use]
pub fn mask_root_covers(roots: &[String], sub: &Path) -> bool {
    sub.components()
        .next()
        .and_then(|c| c.as_os_str().to_str())
        .is_some_and(|first| roots.iter().any(|r| r == first))
}

/// The `[alpha]` companion a colour texture would have had if the game
/// shipped its alpha separately: the texture's own alpha channel as an opaque
/// grey texture, R = G = B = alpha, the format the shipped companions decode
/// to. `None` when every pixel is opaque, which outlines nothing.
#[must_use]
pub fn alpha_mask(tex: &DecodedTexture) -> Option<DecodedTexture> {
    if tex.rgba.as_chunks::<4>().0.iter().all(|px| px[3] == 255) {
        return None;
    }
    let rgba = tex
        .rgba
        .as_chunks::<4>()
        .0
        .iter()
        .flat_map(|px| [px[3], px[3], px[3], 255])
        .collect();
    Some(DecodedTexture {
        name: format!("{}{ALPHA_SUFFIX}", tex.name),
        width: tex.width,
        height: tex.height,
        rgba,
    })
}

/// Colour textures that carry no alpha companion, by reference or by name,
/// and whose mask name no texture of the set already uses. Sorted.
#[must_use]
pub fn mask_candidates<T>(
    textures: &HashMap<String, T>,
    pairs: &HashMap<String, String>,
) -> Vec<String> {
    let paired: std::collections::HashSet<String> = resolve_pairs(textures, pairs)
        .into_iter()
        .map(|(c, _)| c)
        .collect();
    let mut out: Vec<String> = textures
        .keys()
        .filter(|n| !n.ends_with(ALPHA_SUFFIX) && !paired.contains(*n))
        .filter(|n| !textures.contains_key(&format!("{n}{ALPHA_SUFFIX}")))
        .cloned()
        .collect();
    out.sort();
    out
}

/// Write a synthesized `foo[alpha].png` for every [`mask_candidates`] colour
/// that has transparency. Returns the number of files written.
#[must_use]
pub fn export_alpha_masks(
    textures: &HashMap<String, DecodedTexture>,
    output_dir: &Path,
    pairs: &HashMap<String, String>,
) -> usize {
    let mut written = 0;
    for name in mask_candidates(textures, pairs) {
        let Some(mask) = textures.get(&name).and_then(alpha_mask) else {
            continue;
        };
        match save_decoded_texture(&mask, output_dir) {
            Ok(()) => written += 1,
            Err(e) => eprintln!("  error saving {}: {e}", mask.name),
        }
    }
    written
}

/// What [`backfill_alpha_masks_in`] found in one folder walk.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct MaskBackfill {
    /// Colour PNGs looked at (every `*.png` that is not an `[alpha]` file).
    pub colours: usize,
    /// Already had an `[alpha]` companion on disk.
    pub had_companion: usize,
    /// Fully opaque: no silhouette, no mask.
    pub opaque: usize,
    /// Zero-byte placeholders (evicted bytes), skipped.
    pub stubs: usize,
    /// PNGs that failed to decode or to write.
    pub failed: usize,
    /// Masks written, or that would be written under a dry run.
    pub written: usize,
}

/// The `--alpha-masks` mask for every colour PNG under `dir` (recursively)
/// that has no `[alpha]` sibling, read back from the exported PNG instead of
/// the bundle. A PNG round-trips the decoded RGBA exactly, so the mask is the
/// one an extract with `--alpha-masks` writes.
#[must_use]
pub fn backfill_alpha_masks_in(dir: &Path, dry_run: bool) -> MaskBackfill {
    let mut report = MaskBackfill::default();
    let mut files: Vec<std::path::PathBuf> = walkdir::WalkDir::new(dir)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .map(walkdir::DirEntry::into_path)
        .filter(|p| p.extension().is_some_and(|e| e == "png"))
        .collect();
    files.sort();
    for path in files {
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()).map(str::to_owned) else {
            continue;
        };
        if stem.ends_with(ALPHA_SUFFIX) {
            continue;
        }
        report.colours += 1;
        let parent = path.parent().unwrap_or(dir);
        if parent.join(format!("{stem}{ALPHA_SUFFIX}.png")).exists() {
            report.had_companion += 1;
            continue;
        }
        if std::fs::metadata(&path).is_ok_and(|m| m.len() == 0) {
            report.stubs += 1;
            continue;
        }
        let Ok(img) = image::open(&path) else {
            report.failed += 1;
            continue;
        };
        let rgba = img.to_rgba8();
        let tex = DecodedTexture {
            name: stem,
            width: rgba.width(),
            height: rgba.height(),
            rgba: rgba.into_raw(),
        };
        let Some(mask) = alpha_mask(&tex) else {
            report.opaque += 1;
            continue;
        };
        if dry_run {
            report.written += 1;
            continue;
        }
        match save_decoded_texture(&mask, parent) {
            Ok(()) => report.written += 1,
            Err(e) => {
                eprintln!("  error saving {}: {e}", mask.name);
                report.failed += 1;
            }
        }
    }
    report
}

/// Combine an RGB base texture with a separate alpha texture.
///
/// The alpha texture is converted to grayscale (R channel) and used as the
/// alpha channel of the output. If dimensions differ, the alpha texture is
/// resized to match the base using bilinear interpolation.
///
/// Pixels with alpha == 0 are set to `[0,0,0,0]` to prevent color bleeding.
#[must_use]
pub fn combine_with_alpha(rgb: &DecodedTexture, alpha: &DecodedTexture) -> DecodedTexture {
    let (w, h) = (rgb.width, rgb.height);

    // Extract grayscale alpha values, resizing if needed
    let alpha_values = if alpha.width == w && alpha.height == h {
        alpha.rgba.chunks(4).map(|px| px[0]).collect::<Vec<u8>>()
    } else {
        let resized = resize_rgba(&alpha.rgba, alpha.width, alpha.height, w, h);
        resized.chunks(4).map(|px| px[0]).collect::<Vec<u8>>()
    };

    let pixel_count = (w * h) as usize;
    let mut result = vec![0u8; pixel_count * 4];

    for i in 0..pixel_count {
        let a = alpha_values.get(i).copied().unwrap_or(0);
        let off = i * 4;
        if a == 0 {
            // Color bleeding fix: fully transparent → black
            result[off] = 0;
            result[off + 1] = 0;
            result[off + 2] = 0;
            result[off + 3] = 0;
        } else {
            result[off] = rgb.rgba[off]; // R
            result[off + 1] = rgb.rgba[off + 1]; // G
            result[off + 2] = rgb.rgba[off + 2]; // B
            result[off + 3] = a;
        }
    }

    DecodedTexture {
        name: rgb.name.clone(),
        width: w,
        height: h,
        rgba: result,
    }
}

/// Resize RGBA pixel data using bilinear interpolation (Triangle filter).
fn resize_rgba(data: &[u8], src_w: u32, src_h: u32, dst_w: u32, dst_h: u32) -> Vec<u8> {
    let img = image::RgbaImage::from_raw(src_w, src_h, data.to_vec())
        .expect("RGBA buffer size mismatch in resize");
    let resized =
        image::imageops::resize(&img, dst_w, dst_h, image::imageops::FilterType::Triangle);
    resized.into_raw()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn combine_synthetic_2x2() {
        // 2x2 red RGB texture (fully opaque)
        let rgb = DecodedTexture {
            name: "test_rgb".into(),
            width: 2,
            height: 2,
            rgba: vec![
                255, 0, 0, 255, 0, 255, 0, 255, // row 0: red, green
                0, 0, 255, 255, 255, 255, 0, 255, // row 1: blue, yellow
            ],
        };

        // 2x2 alpha: top-left transparent, rest opaque
        let alpha = DecodedTexture {
            name: "test_rgb[alpha]".into(),
            width: 2,
            height: 2,
            rgba: vec![
                0, 0, 0, 255, 200, 200, 200, 255, // row 0: alpha=0, alpha=200
                128, 128, 128, 255, 255, 255, 255, 255, // row 1: alpha=128, alpha=255
            ],
        };

        let merged = combine_with_alpha(&rgb, &alpha);
        assert_eq!(merged.width, 2);
        assert_eq!(merged.height, 2);
        assert_eq!(merged.name, "test_rgb");

        // Pixel 0: alpha=0 → all zeros (color bleeding fix)
        assert_eq!(&merged.rgba[0..4], &[0, 0, 0, 0]);

        // Pixel 1: alpha=200, RGB from green
        assert_eq!(&merged.rgba[4..8], &[0, 255, 0, 200]);

        // Pixel 2: alpha=128, RGB from blue
        assert_eq!(&merged.rgba[8..12], &[0, 0, 255, 128]);

        // Pixel 3: alpha=255, RGB from yellow
        assert_eq!(&merged.rgba[12..16], &[255, 255, 0, 255]);
    }

    #[test]
    fn combine_different_dimensions() {
        // 4x4 base (all white, opaque)
        let rgb = DecodedTexture {
            name: "base".into(),
            width: 4,
            height: 4,
            rgba: vec![255u8; 4 * 4 * 4],
        };

        // 2x2 alpha (all mid-gray)
        let alpha = DecodedTexture {
            name: "base[alpha]".into(),
            width: 2,
            height: 2,
            rgba: vec![
                128, 128, 128, 255, 128, 128, 128, 255, // row 0
                128, 128, 128, 255, 128, 128, 128, 255, // row 1
            ],
        };

        let merged = combine_with_alpha(&rgb, &alpha);
        assert_eq!(merged.width, 4);
        assert_eq!(merged.height, 4);

        // All pixels should have alpha around 128 (resized from 2x2 uniform)
        for chunk in merged.rgba.chunks(4) {
            assert!(chunk[3] > 100 && chunk[3] < 160, "alpha={}", chunk[3]);
        }
    }

    fn tex(name: &str, px: [u8; 4]) -> DecodedTexture {
        DecodedTexture {
            name: name.into(),
            width: 1,
            height: 1,
            rgba: px.to_vec(),
        }
    }

    /// An explicit pair wins over the name rule, one alpha may serve several
    /// colours, and a colour with no explicit pair keeps the name rule.
    #[test]
    fn explicit_pairs_win_over_names() {
        let textures: HashMap<String, ()> = [
            "1$1",
            "1$2",
            "2$1",
            "2$1[alpha]",
            "3$1",
            "1$[alpha]",
            "2$[alpha]",
        ]
        .into_iter()
        .map(|n| (n.to_owned(), ()))
        .collect();
        let pairs: HashMap<String, String> = [
            ("1$1", "1$[alpha]"),
            ("1$2", "2$[alpha]"),
            ("3$1", "1$[alpha]"),
            // Names a texture that is not there: falls back to the name rule.
            ("2$1", "9$[alpha]"),
        ]
        .into_iter()
        .map(|(c, a)| (c.to_owned(), a.to_owned()))
        .collect();
        let got = resolve_pairs(&textures, &pairs);
        let want: Vec<(String, String)> = [
            ("1$1", "1$[alpha]"),
            ("1$2", "2$[alpha]"),
            ("2$1", "2$1[alpha]"),
            ("3$1", "1$[alpha]"),
        ]
        .into_iter()
        .map(|(c, a)| (c.to_owned(), a.to_owned()))
        .collect();
        assert_eq!(got, want);
        // With no explicit pairs only the name rule pairs.
        assert_eq!(
            resolve_pairs(&textures, &HashMap::new()),
            [("2$1".to_owned(), "2$1[alpha]".to_owned())]
        );
    }

    /// The written files carry the referenced alpha: `1$2` takes `2$[alpha]`'s
    /// value, which the name rule would have left at 255.
    #[test]
    fn merge_and_export_paired_writes_the_referenced_alpha() {
        let dir = std::path::PathBuf::from(format!(
            "{}/test_output/alpha_merge_paired",
            env!("CARGO_MANIFEST_DIR")
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let mut textures = HashMap::new();
        for t in [
            tex("1$2", [10, 20, 30, 255]),
            tex("2$[alpha]", [64, 64, 64, 255]),
            tex("1$[alpha]", [0, 0, 0, 255]),
        ] {
            textures.insert(t.name.clone(), t);
        }
        let pairs: HashMap<String, String> = [("1$2".to_owned(), "2$[alpha]".to_owned())].into();
        assert_eq!(merge_and_export_paired(textures, &dir, &pairs), 3);
        let px = image::open(dir.join("1$2.png")).unwrap().to_rgba8();
        assert_eq!(px.get_pixel(0, 0).0, [10, 20, 30, 64]);
        assert!(dir.join("2$[alpha].png").exists() && dir.join("1$[alpha].png").exists());
    }

    #[test]
    fn merge_and_export_pairs_and_orphans() {
        let dir = std::path::PathBuf::from(format!(
            "{}/test_output/alpha_merge_unit",
            env!("CARGO_MANIFEST_DIR")
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let mut textures = HashMap::new();

        // Paired: "foo" + "foo[alpha]"
        textures.insert(
            "foo".into(),
            DecodedTexture {
                name: "foo".into(),
                width: 1,
                height: 1,
                rgba: vec![255, 0, 0, 255],
            },
        );
        textures.insert(
            "foo[alpha]".into(),
            DecodedTexture {
                name: "foo[alpha]".into(),
                width: 1,
                height: 1,
                rgba: vec![128, 128, 128, 255],
            },
        );

        // Orphan base: "bar" (no alpha)
        textures.insert(
            "bar".into(),
            DecodedTexture {
                name: "bar".into(),
                width: 1,
                height: 1,
                rgba: vec![0, 255, 0, 255],
            },
        );

        let count = merge_and_export(textures, &dir);
        assert_eq!(count, 3); // foo (merged) + foo[alpha] + bar

        assert!(dir.join("foo.png").exists(), "merged foo.png should exist");
        assert!(
            dir.join("foo[alpha].png").exists(),
            "alpha texture should be preserved"
        );
        assert!(
            dir.join("bar.png").exists(),
            "orphan base should be exported"
        );
    }
}
