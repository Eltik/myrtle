#![allow(clippy::manual_let_else, clippy::needless_collect)]
use std::collections::HashMap;
use std::path::PathBuf;

use unpacker::export::alpha_merge::merge_and_export;
use unpacker::export::texture::{DecodedTexture, decode_texture_object, save_decoded_texture};
use unpacker::unity::bundle::BundleFile;
use unpacker::unity::object_reader::read_object;
use unpacker::unity::serialized_file::SerializedFile;

/// Helper: parse a bundle and decode all `Texture2D` objects into a `HashMap`.
fn decode_all_textures(bundle_path: &str) -> HashMap<String, DecodedTexture> {
    let data = match std::fs::read(bundle_path) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("skip: {e}");
            return HashMap::new();
        }
    };

    let bundle = BundleFile::parse(data).unwrap();

    let mut resources = HashMap::new();
    for entry in &bundle.files {
        if entry.path.ends_with(".resS") || entry.path.ends_with(".resource") {
            let filename = entry.path.rsplit('/').next().unwrap_or(&entry.path);
            resources.insert(filename.to_string(), entry.data.clone());
        }
    }

    let mut textures = HashMap::new();
    for entry in &bundle.files {
        if entry.path.ends_with(".resS") || entry.path.ends_with(".resource") {
            continue;
        }
        let sf = match SerializedFile::parse(entry.data.clone()) {
            Ok(sf) => sf,
            Err(_) => continue,
        };
        for obj in &sf.objects {
            if obj.class_id != 28 {
                continue;
            }
            let val = match read_object(&sf, obj) {
                Ok(v) => v,
                Err(_) => continue,
            };
            if let Ok(Some(tex)) = decode_texture_object(&val, &resources) {
                textures.insert(tex.name.clone(), tex);
            }
        }
    }
    textures
}

fn test_output_dir(name: &str) -> PathBuf {
    let dir = PathBuf::from(format!("{}/test_output/{name}", env!("CARGO_MANIFEST_DIR")));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn test_alpha_merge_kalts_bundle() {
    let path = format!(
        "{}/tests/assets/chararts_char_003_kalts.ab",
        env!("CARGO_MANIFEST_DIR")
    );
    let textures = decode_all_textures(&path);
    if textures.is_empty() {
        eprintln!("skip: no textures decoded (asset file may be missing)");
        return;
    }

    // Verify we have the expected alpha pairs in the raw data
    let alpha_names: Vec<&String> = textures.keys().filter(|n| n.ends_with("[alpha]")).collect();
    assert!(
        !alpha_names.is_empty(),
        "bundle should contain [alpha] textures, got names: {:?}",
        textures.keys().collect::<Vec<_>>()
    );

    let dir = test_output_dir("alpha_merge_kalts");
    let count = merge_and_export(textures, &dir);
    assert!(count > 0, "should export at least one texture");

    // Check that merged files exist for known pairs
    for base in &["char_003_kalts", "char_003_kalts_1", "char_003_kalts_1b"] {
        let merged_path = dir.join(format!("{base}.png"));
        let alpha_path = dir.join(format!("{base}[alpha].png"));

        assert!(merged_path.exists(), "merged {base}.png should exist");
        assert!(alpha_path.exists(), "{base}[alpha].png should be preserved");

        // Verify merged image has proper alpha channel (not all 255)
        let img = image::open(&merged_path).unwrap().to_rgba8();
        let has_transparent = img.pixels().any(|p| p.0[3] < 255);
        let has_opaque = img.pixels().any(|p| p.0[3] > 0);
        assert!(
            has_transparent,
            "merged {base}.png should have some transparent pixels"
        );
        assert!(
            has_opaque,
            "merged {base}.png should have some opaque pixels"
        );
    }

    // Textures without alpha pair should still be exported
    let unpaired_path = dir.join("char_003_kalts_2.png");
    assert!(
        unpaired_path.exists(),
        "unpaired texture char_003_kalts_2.png should be exported as-is"
    );
}

#[test]
fn test_no_merge_exports_all_raw() {
    let path = format!(
        "{}/tests/assets/chararts_char_003_kalts.ab",
        env!("CARGO_MANIFEST_DIR")
    );
    let textures = decode_all_textures(&path);
    if textures.is_empty() {
        eprintln!("skip: no textures decoded");
        return;
    }

    let dir = test_output_dir("alpha_no_merge_kalts");

    // Export without merging (simulates --no-merge)
    let mut count = 0;
    for tex in textures.values() {
        if save_decoded_texture(tex, &dir).is_ok() {
            count += 1;
        }
    }
    assert!(count > 0);

    // Both base and alpha files should exist independently
    assert!(
        dir.join("char_003_kalts.png").exists(),
        "base texture should exist"
    );
    assert!(
        dir.join("char_003_kalts[alpha].png").exists(),
        "alpha texture should exist separately"
    );
}

mod alpha_masks {
    use std::collections::HashMap;
    use std::path::{Path, PathBuf};
    use std::process::Command;

    use unpacker::export::alpha_merge::{
        alpha_mask, backfill_alpha_masks_in, export_alpha_masks, mask_candidates, mask_root_covers,
        merge_and_export,
    };
    use unpacker::export::texture::{DecodedTexture, save_decoded_texture};

    fn fresh_dir(name: &str) -> PathBuf {
        let dir = PathBuf::from(format!("{}/test_output/{name}", env!("CARGO_MANIFEST_DIR")));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// 2x2: one clear pixel, one half, two solid; colours that differ from the alpha.
    fn cut_out(name: &str) -> DecodedTexture {
        DecodedTexture {
            name: name.into(),
            width: 2,
            height: 2,
            rgba: vec![
                9, 8, 7, 0, 200, 10, 10, 128, 10, 200, 10, 255, 10, 10, 200, 255,
            ],
        }
    }

    fn opaque(name: &str) -> DecodedTexture {
        DecodedTexture {
            name: name.into(),
            width: 1,
            height: 1,
            rgba: vec![1, 2, 3, 255],
        }
    }

    fn set(texs: Vec<DecodedTexture>) -> HashMap<String, DecodedTexture> {
        texs.into_iter().map(|t| (t.name.clone(), t)).collect()
    }

    #[test]
    fn mask_is_the_alpha_channel_as_opaque_grey() {
        let mask = alpha_mask(&cut_out("char_x_1")).unwrap();
        assert_eq!(mask.name, "char_x_1[alpha]");
        assert_eq!((mask.width, mask.height), (2, 2));
        assert_eq!(
            mask.rgba,
            vec![
                0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255, 255, 255, 255, 255
            ]
        );
    }

    #[test]
    fn opaque_texture_has_no_mask() {
        assert!(alpha_mask(&opaque("solid")).is_none());
    }

    /// Paired colours (by name or by reference) and alpha textures get no mask.
    #[test]
    fn candidates_are_colours_without_a_companion() {
        let textures: HashMap<String, ()> = ["a", "a[alpha]", "b", "c", "shared[alpha]", "d"]
            .into_iter()
            .map(|n| (n.to_owned(), ()))
            .collect();
        let pairs: HashMap<String, String> = [("c".to_owned(), "shared[alpha]".to_owned())].into();
        assert_eq!(mask_candidates(&textures, &pairs), ["b", "d"]);
        assert_eq!(mask_candidates(&textures, &HashMap::new()), ["b", "c", "d"]);
    }

    #[test]
    fn roots_match_the_first_path_component() {
        let roots = vec!["chararts".to_owned(), "skinpack".to_owned()];
        assert!(mask_root_covers(
            &roots,
            Path::new("chararts/char_002_amiya")
        ));
        assert!(mask_root_covers(
            &roots,
            Path::new("skinpack/char_017_huang")
        ));
        assert!(!mask_root_covers(&roots, Path::new("spritepack/chararts")));
        assert!(!mask_root_covers(&roots, Path::new("chararts_extra/x")));
        assert!(!mask_root_covers(&[], Path::new("chararts/char_002_amiya")));
    }

    /// Only the unpaired, transparent colour gains a file; the merge's own
    /// output is unchanged by the masks.
    #[test]
    fn export_writes_masks_for_unpaired_transparent_colours_only() {
        let dir = fresh_dir("alpha_masks_export");
        let mut paired = opaque("p");
        paired.rgba = vec![50, 60, 70, 255];
        let textures = set(vec![
            cut_out("loose"),
            opaque("solid"),
            paired,
            DecodedTexture {
                name: "p[alpha]".into(),
                width: 1,
                height: 1,
                rgba: vec![77, 77, 77, 255],
            },
        ]);
        assert_eq!(export_alpha_masks(&textures, &dir, &HashMap::new()), 1);
        assert!(dir.join("loose[alpha].png").exists());
        assert!(!dir.join("solid[alpha].png").exists());
        assert_eq!(merge_and_export(textures, &dir), 4);
        let mask = image::open(dir.join("loose[alpha].png"))
            .unwrap()
            .to_rgba8();
        assert_eq!(mask.get_pixel(1, 0).0, [128, 128, 128, 255]);
        let p = image::open(dir.join("p.png")).unwrap().to_rgba8();
        assert_eq!(p.get_pixel(0, 0).0, [50, 60, 70, 77]);
    }

    /// The backfill reads the exported PNGs and writes the bytes the extract
    /// writes; it skips stubs, companions and opaque art, and a second run
    /// writes nothing.
    #[test]
    fn backfill_matches_the_extract_byte_for_byte() {
        let extract = fresh_dir("alpha_masks_extract_ref");
        let textures = set(vec![cut_out("char_x_1")]);
        assert_eq!(export_alpha_masks(&textures, &extract, &HashMap::new()), 1);

        let tree = fresh_dir("alpha_masks_backfill");
        let op = tree.join("char_x");
        std::fs::create_dir_all(&op).unwrap();
        save_decoded_texture(&cut_out("char_x_1"), &op).unwrap();
        save_decoded_texture(&opaque("char_x_solid"), &op).unwrap();
        save_decoded_texture(&cut_out("char_x_2"), &op).unwrap();
        save_decoded_texture(&opaque("char_x_2[alpha]"), &op).unwrap();
        std::fs::write(op.join("char_x_stub.png"), b"").unwrap();

        let dry = backfill_alpha_masks_in(&tree, true);
        assert_eq!(
            (
                dry.colours,
                dry.had_companion,
                dry.opaque,
                dry.stubs,
                dry.failed,
                dry.written
            ),
            (4, 1, 1, 1, 0, 1)
        );
        assert!(
            !op.join("char_x_1[alpha].png").exists(),
            "a dry run writes nothing"
        );

        let real = backfill_alpha_masks_in(&tree, false);
        assert_eq!(real, dry);
        assert_eq!(
            std::fs::read(op.join("char_x_1[alpha].png")).unwrap(),
            std::fs::read(extract.join("char_x_1[alpha].png")).unwrap()
        );
        assert!(!op.join("char_x_stub[alpha].png").exists());

        let again = backfill_alpha_masks_in(&tree, false);
        assert_eq!((again.had_companion, again.written), (2, 0));
    }

    fn unpacker(args: &[&str]) -> (i32, String) {
        let out = Command::new(env!("CARGO_BIN_EXE_unpacker"))
            .args(args)
            .output()
            .unwrap();
        let text = format!(
            "{}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        );
        (out.status.code().unwrap_or(-1), text)
    }

    #[test]
    fn subcommand_walks_the_default_roots_and_fails_on_a_missing_one() {
        let tree = fresh_dir("alpha_masks_cli");
        let op = tree.join("textures/chararts/char_x");
        std::fs::create_dir_all(&op).unwrap();
        std::fs::create_dir_all(tree.join("textures/skinpack")).unwrap();
        save_decoded_texture(&cut_out("char_x_1"), &op).unwrap();
        let o = tree.to_str().unwrap();

        let (code, text) = unpacker(&["backfill-alpha-masks", "-o", o, "--dry-run"]);
        assert_eq!(code, 0, "{text}");
        assert!(text.contains("would write 1 of 1 colour PNGs"), "{text}");
        assert!(!op.join("char_x_1[alpha].png").exists());

        let (code, text) = unpacker(&["backfill-alpha-masks", "-o", o]);
        assert_eq!(code, 0, "{text}");
        assert!(op.join("char_x_1[alpha].png").exists(), "{text}");

        let (code, text) = unpacker(&["backfill-alpha-masks", "-o", o, "--roots", "chararts,nope"]);
        assert_eq!(code, 1, "{text}");
        assert!(text.contains("no such folder"), "{text}");
    }

    /// Bare `--alpha-masks` means the art folders; a value replaces them;
    /// absent writes no masks.
    #[test]
    fn extract_flag_parses_bare_listed_and_absent() {
        let input = fresh_dir("alpha_masks_flag_in");
        let out = fresh_dir("alpha_masks_flag_out");
        let (i, o) = (input.to_str().unwrap(), out.to_str().unwrap());

        let (code, text) = unpacker(&["extract", "-i", i, "-o", o, "--image", "--alpha-masks"]);
        assert_eq!(code, 0, "{text}");
        assert!(
            text.contains("Writing alpha masks under textures/{chararts,skinpack}"),
            "{text}"
        );

        let (code, text) = unpacker(&[
            "extract",
            "-i",
            i,
            "-o",
            o,
            "--image",
            "--alpha-masks",
            "skinpack",
        ]);
        assert_eq!(code, 0, "{text}");
        assert!(
            text.contains("Writing alpha masks under textures/{skinpack}"),
            "{text}"
        );

        let (code, text) = unpacker(&["extract", "-i", i, "-o", o, "--image"]);
        assert_eq!(code, 0, "{text}");
        assert!(!text.contains("Writing alpha masks"), "{text}");
    }
}
