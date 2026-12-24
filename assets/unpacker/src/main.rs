// Clippy: pedantic/nursery noise intentional for this asset-pipeline tool
// (byte/bit casts, long parser functions, single-char math vars, indicatif
// template strings, internal-only docs). See lib.rs for the rationale.
#![allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_possible_wrap,
    clippy::cast_precision_loss,
    clippy::missing_errors_doc,
    clippy::missing_panics_doc,
    clippy::too_long_first_doc_paragraph,
    clippy::implicit_hasher,
    clippy::option_if_let_else,
    clippy::manual_let_else,
    clippy::match_same_arms,
    clippy::items_after_statements,
    clippy::needless_pass_by_value,
    clippy::branches_sharing_code,
    clippy::or_fun_call,
    clippy::similar_names,
    clippy::too_many_lines,
    clippy::struct_excessive_bools,
    clippy::fn_params_excessive_bools,
    clippy::many_single_char_names,
    clippy::unreadable_literal,
    clippy::format_push_string,
    clippy::literal_string_with_formatting_args
)]

mod cli;

use unpacker::export;
use unpacker::unity;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use base64::Engine;
use clap::Parser;
use indicatif::{ProgressBar, ProgressStyle};
use rayon::prelude::*;
use walkdir::WalkDir;

use cli::{Cli, Command};
use export::alpha_merge;
use export::audio::export_audio;
use export::avg_hub;
use export::avg_sprites;
use export::music_m4a;
use export::portrait;
use export::spine;
use export::stage_preview;
use export::story_art;
use export::text_asset::export_text_asset;
use export::texture::{decode_texture_object, save_decoded_texture};
use export::video;
use unity::bundle::BundleFile;
use unity::object_reader::read_object;
use unity::serialized_file::SerializedFile;

fn main() {
    let cli = Cli::parse();

    match cli.command {
        Command::Extract(args) => cmd_extract(&args),
        Command::List(args) => cmd_list(&args),
        Command::Verify(args) => cmd_verify(&args),
        Command::BackfillHubs(args) => cmd_backfill_hubs(&args),
        Command::BackfillAvgFaces(args) => cmd_backfill_avg_faces(&args),
        Command::BackfillSprites(args) => cmd_backfill_sprites(&args),
        Command::BackfillStoryArt(args) => cmd_backfill_story_art(&args),
        Command::BackfillAlphaMasks(args) => cmd_backfill_alpha_masks(&args),
        Command::BackfillVideo(args) => cmd_backfill_video(&args),
        Command::BackfillMusic(args) => cmd_backfill_music(&args),
        Command::AvgEffect(args) => cmd_avg_effect(&args),
        Command::AvgUi(args) => cmd_avg_ui(&args),
        Command::AvgFont(args) => cmd_avg_font(&args),
        Command::SchemaSync(args) => cmd_schema_sync(&args),
        Command::SchemaGen(args) => cmd_schema_gen(&args),
    }
}

/// `unpacker schema-gen`; see `unpacker::schema::gen`.
fn cmd_schema_gen(args: &cli::SchemaGenArgs) {
    use unpacker::schema::r#gen;
    let opts = r#gen::Options {
        client: args.client.clone(),
        out: args.out.clone(),
        roots: args.roots.clone().unwrap_or_else(r#gen::default_roots_path),
        compare: args.compare.clone(),
        allow_diff: args.allow_diff.clone(),
        discover_only: args.discover,
    };
    let code = r#gen::run(&opts).unwrap_or_else(|e| {
        eprintln!("error: {e:#}");
        r#gen::exit_code(&e)
    });
    std::process::exit(code);
}

/// `unpacker schema-sync`; see `unpacker::schema::sync`.
fn cmd_schema_sync(args: &cli::SchemaSyncArgs) {
    use unpacker::schema::{
        reflect::{self, BfbsCache},
        self_check, store, sync,
    };
    let store_dir = args.store.clone().unwrap_or_else(store::default_store_dir);
    let code = if args.self_check {
        let cache_dir = args
            .cache
            .clone()
            .unwrap_or_else(reflect::default_cache_dir);
        match BfbsCache::new(&cache_dir)
            .and_then(|cache| self_check::run(&store_dir, &args.bundles, &cache))
        {
            Ok(0) => 0,
            Ok(n) => {
                eprintln!("self-check: {n} disagreeing verdicts");
                1
            }
            Err(e) => {
                eprintln!("error: {e:#}");
                1
            }
        }
    } else {
        let opts = sync::Options {
            generated: args.generated.clone(),
            store: store_dir,
            bundles: args.bundles.clone(),
            report: args.report.clone(),
            levels_sample: args.levels_sample,
            cache: args.cache.clone(),
            compare_dir: args.compare_dir.clone(),
        };
        match sync::run(&opts) {
            Ok(code) => code,
            Err(e) => {
                eprintln!("error: {e:#}");
                1
            }
        }
    };
    std::process::exit(code);
}

fn cmd_backfill_alpha_masks(args: &cli::BackfillAlphaMasksArgs) {
    let started = std::time::Instant::now();
    let verb = if args.dry_run { "would write" } else { "wrote" };
    let mut total = alpha_merge::MaskBackfill::default();
    let mut missing = Vec::new();
    for root in &args.roots {
        let dir = args.output.join("textures").join(root);
        if !dir.is_dir() {
            missing.push(dir.display().to_string());
            continue;
        }
        let r = alpha_merge::backfill_alpha_masks_in(&dir, args.dry_run);
        println!(
            "  {root}: {} colour PNGs, {} had a companion, {} opaque, {} stubs, {} failed, {verb} {} masks",
            r.colours, r.had_companion, r.opaque, r.stubs, r.failed, r.written
        );
        total.colours += r.colours;
        total.had_companion += r.had_companion;
        total.opaque += r.opaque;
        total.stubs += r.stubs;
        total.failed += r.failed;
        total.written += r.written;
    }
    println!(
        "alpha masks: {verb} {} of {} colour PNGs ({} had a companion, {} opaque, {} stubs, {} failed) in {:.1} s",
        total.written,
        total.colours,
        total.had_companion,
        total.opaque,
        total.stubs,
        total.failed,
        started.elapsed().as_secs_f64()
    );
    if !missing.is_empty() {
        eprintln!("error: no such folder: {}", missing.join(", "));
        std::process::exit(1);
    }
    if total.failed > 0 {
        std::process::exit(1);
    }
}

/// Transcode one server's cutscenes into an existing output tree without re-extracting
/// anything else. The same pass runs at the end of a full `extract`; here a missing `ffmpeg`
/// or a failed clip is an error, because transcoding is the whole job.
fn cmd_backfill_video(args: &cli::BackfillVideoArgs) {
    match video::transcode_tree(&args.input, &args.output, args.force) {
        Ok((report, _)) if report.failed == 0 => {}
        Ok(_) => std::process::exit(1),
        Err(video::TreeSkip::NoVideoDir) => {
            eprintln!(
                "error: no raw/video directory under {}",
                args.input.display()
            );
            std::process::exit(1);
        }
        Err(video::TreeSkip::NoFfmpeg) => std::process::exit(1),
    }
}

/// Write the `.m4a` beside every music `.ogg` in an existing output tree without re-extracting
/// anything. The same pass runs inside an `extract` that exports audio; here a missing `ffmpeg`
/// or a failed clip is an error, because transcoding is the whole job.
fn cmd_backfill_music(args: &cli::BackfillMusicArgs) {
    match music_m4a::transcode_tree(&args.output, args.force) {
        Ok(report) if report.failed == 0 => {}
        Ok(_) => std::process::exit(1),
        Err(music_m4a::TreeSkip::NoMusicDir) => {
            eprintln!("error: no music .ogg under {}/audio", args.output.display());
            std::process::exit(1);
        }
        Err(music_m4a::TreeSkip::NoFfmpeg) => std::process::exit(1),
    }
}

fn cmd_avg_ui(args: &cli::AvgUiArgs) {
    use export::avg_ui;
    let walked: Vec<PathBuf> = WalkDir::new(&args.input)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .map(walkdir::DirEntry::into_path)
        .collect();
    let mut prepass = walked.clone();
    prepass.extend(args.shaders.iter().cloned());
    let dep_files: Vec<PathBuf> = walked
        .iter()
        .filter(|p| p.extension().is_some_and(|e| e == "ab" || e == "bin"))
        .filter(|p| {
            let s = p.to_string_lossy().to_ascii_lowercase().replace('\\', "/");
            !s.contains("avg/animatedkv/") && !s.contains("avg/spellsticker/")
        })
        .cloned()
        .collect();
    let single = args.input.is_file();
    let mut bundles: Vec<PathBuf> = walked
        .into_iter()
        .filter(|p| p.extension().is_some_and(|e| e == "ab"))
        .filter(|p| {
            single
                || p.to_string_lossy()
                    .to_ascii_lowercase()
                    .replace('\\', "/")
                    .contains("avg/animatedkv/")
                || is_spell_bundle(p)
        })
        .collect();
    bundles.sort();
    let shader_map = export::shader_map::build_shader_map(&prepass);
    export::shader_map::set_shader_tex_defaults(export::shader_map::build_shader_tex_defaults(
        &prepass,
    ));
    avg_ui::set_ui_shader_states(avg_ui::build_ui_shader_states(&prepass));
    avg_ui::set_ui_clip_shaders(avg_ui::build_ui_clip_shaders(&prepass));
    let fx_textures = export::fx_textures::FxTextures::build(&[]);
    let deps = avg_ui::UiDeps::build(&dep_files, &shader_map);
    if !deps.is_empty() {
        println!("dependencies: {} serialized file(s)", deps.len());
    }
    for path in &bundles {
        let Some(stem) = path
            .file_stem()
            .and_then(|s| s.to_str())
            .map(|s| s.split('.').next().unwrap_or(s).to_string())
        else {
            continue;
        };
        let Ok(data) = std::fs::read(path) else {
            continue;
        };
        let Ok(bundle) = BundleFile::parse(data) else {
            export::failures::parse_failed(path);
            continue;
        };
        let mut resources = HashMap::new();
        for entry in &bundle.files {
            if is_resource_entry(&entry.path) {
                let filename = entry.path.rsplit('/').next().unwrap_or(&entry.path);
                resources.insert(filename.to_string(), entry.data.clone());
            }
        }
        let mut objects = read_scene_objects(
            &bundle,
            avg_ui::CLASS_IDS,
            &shader_map,
            &fx_textures,
            None,
            true,
        );
        let externals: Vec<String> = bundle
            .files
            .iter()
            .filter(|e| !is_resource_entry(&e.path))
            .find_map(|e| SerializedFile::parse(e.data.clone()).ok())
            .map(|sf| {
                sf.externals
                    .iter()
                    .map(|x| x.cab_name().to_string())
                    .collect()
            })
            .unwrap_or_default();
        avg_ui::link_externals(&mut objects, &externals, &deps);
        let s = if is_spell_bundle(path) {
            export::avg_spell::export_spell(&objects, &resources, &args.output, &stem)
        } else {
            avg_ui::export_ui(&objects, &resources, &args.output, &stem)
        };
        println!(
            "{stem}: {} node(s), {} graphic(s), {} clip(s), {} file(s)",
            s.nodes, s.graphics, s.clips, s.files
        );
        if s.unhonoured.count() > 0 {
            println!("  unhonoured: {}", s.unhonoured);
        }
        if let Some(why) = s.withheld {
            println!("  withheld: {why}");
        }
    }
}

fn is_spell_bundle(p: &std::path::Path) -> bool {
    p.to_string_lossy()
        .to_ascii_lowercase()
        .replace('\\', "/")
        .contains("avg/spellsticker/")
}

fn cmd_avg_font(args: &cli::AvgFontArgs) {
    use export::avg_font;
    let done = avg_font::export_fonts(
        &args.input,
        &args.output,
        &args.server,
        &avg_font::SPELL_FONTS,
    );
    for (name, path) in &done {
        println!("{}/{name}: {}", args.server, path.display());
    }
    for name in avg_font::SPELL_FONTS {
        if !done.iter().any(|(n, _)| n == name) {
            println!("{name}: not found");
        }
    }
}

fn cmd_avg_effect(args: &cli::AvgEffectArgs) {
    use export::avg_effect;
    let walked: Vec<PathBuf> = WalkDir::new(&args.input)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .map(walkdir::DirEntry::into_path)
        .collect();
    let mut prepass: Vec<PathBuf> = walked.clone();
    prepass.extend(args.shaders.iter().cloned());
    let shared_fx = avg_effect::shared_fx_files(&args.input);
    if !shared_fx.is_empty() {
        println!(
            "shared fx: {} bundle(s) from the refs/fx beside the input",
            shared_fx.len()
        );
    }
    prepass.extend(shared_fx);
    let is_shader = |p: &Path| {
        p.file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.to_ascii_lowercase().contains("shaders"))
    };
    let single = args.input.is_file();
    let mut bundles: Vec<PathBuf> = walked
        .into_iter()
        .filter(|p| p.extension().is_some_and(|e| e == "ab") && !is_shader(p))
        .filter(|p| {
            single
                || avg_effect::effect_rel_dir(p).is_some()
                || avg_effect::fx_kind_dir(p).is_some()
        })
        .collect();
    bundles.sort();
    if bundles.is_empty() {
        eprintln!(
            "error: no avg/effects/background|image or avg/fx bundles under {}",
            args.input.display()
        );
        std::process::exit(1);
    }

    let shader_map = export::shader_map::build_shader_map(&prepass);
    let (props, ranges, lists) = export::shader_map::build_shader_props(&prepass);
    println!(
        "shaders: {} name(s), {} declared-property set(s)",
        shader_map.len(),
        props.len()
    );
    export::shader_map::set_shader_props(props);
    export::shader_map::set_shader_ranges(ranges);
    export::shader_map::set_shader_prop_lists(lists);
    export::shader_map::set_shader_culls(export::shader_map::build_shader_culls(&prepass));
    export::shader_map::set_shader_draws(export::shader_map::build_shader_draws(&prepass));
    export::shader_map::set_shader_tex_defaults(export::shader_map::build_shader_tex_defaults(
        &prepass,
    ));
    let fx_textures = export::fx_textures::FxTextures::build(&prepass);
    let opts = avg_effect::Options {
        inactive_roots: if args.skip_inactive_roots {
            avg_effect::InactiveRoots::Skip
        } else {
            avg_effect::InactiveRoots::Export
        },
    };
    if let Some(dir) = &args.census {
        std::fs::create_dir_all(dir).ok();
    }

    let mut total_misses = avg_effect::ExternalMisses::default();
    let mut need_totals: std::collections::BTreeMap<String, (usize, usize)> =
        std::collections::BTreeMap::new();
    for path in &bundles {
        let rel = avg_effect::effect_rel_dir(path).unwrap_or_else(|| {
            let stem = path.file_stem().unwrap_or_default();
            Path::new(avg_effect::EFFECTS_ROOT)
                .join("background")
                .join(stem)
        });
        avg_effect::mark_client_bundle(&args.output, path, &[]);
        let data = match std::fs::read(path) {
            Ok(d) => d,
            Err(e) => {
                export::failures::read_failed(path, &e);
                continue;
            }
        };
        let Ok(bundle) = BundleFile::parse(data) else {
            export::failures::parse_failed(path);
            continue;
        };
        avg_effect::mark_client_bundle(&args.output, path, &container_paths(&bundle));
        let mut resources = HashMap::new();
        for entry in &bundle.files {
            if is_resource_entry(&entry.path) {
                let filename = entry.path.rsplit('/').next().unwrap_or(&entry.path);
                resources.insert(filename.to_string(), entry.data.clone());
            }
        }
        let mut misses = avg_effect::ExternalMisses::default();
        let objects = read_scene_objects(
            &bundle,
            avg_effect::CLASS_IDS,
            &shader_map,
            &fx_textures,
            Some(&mut misses),
            true,
        );
        total_misses.add(&misses);
        if !misses.is_empty() {
            println!("{}: unresolved external {misses}", path.display());
        }
        let summaries = match avg_effect::fx_kind_dir(path) {
            Some(kind) => {
                avg_effect::export_fx_roots(&objects, &resources, &args.output, &kind, opts)
                    .into_iter()
                    .map(|(stem, s)| (kind.join(stem), s))
                    .collect()
            }
            None => vec![(
                rel.clone(),
                avg_effect::export_effect(&objects, &resources, &args.output, &rel, opts),
            )],
        };
        for (rel, s) in &summaries {
            let item = s.effect_item.unwrap_or_default();
            println!(
                "{}: {} system(s), {} file(s), camera {:?}, duration {:?}, fadeType {:?}, type trees {}{}",
                rel.display(),
                s.systems,
                s.files,
                s.camera_ortho_size,
                item.duration,
                item.fade_type,
                s.type_trees,
                if s.skips.is_empty() {
                    String::new()
                } else {
                    format!(" [skipped: {}]", s.skips)
                }
            );
            for r in &s.roots {
                println!(
                    "  root '{}' active={} pos=({:.1},{:.1}) systems {}/{}{}",
                    r.name,
                    r.active,
                    r.pos_px[0],
                    r.pos_px[1],
                    r.exported,
                    r.systems,
                    if r.skipped_root {
                        " (skipped: inactive)"
                    } else {
                        ""
                    }
                );
            }
            if !s.unmatched.is_empty() {
                println!(
                    "  unmatched {} (not fitted to Unity): {}",
                    s.unmatched.len(),
                    s.unmatched.join(", ")
                );
            }
            if !s.unturned.is_empty() {
                println!(
                    "  unturned {} (stretch texture left as is): {}",
                    s.unturned.len(),
                    s.unturned.join(", ")
                );
            }
            for n in &s.sub_emitters {
                println!("  sub-emitter {n}");
            }
            for n in &s.anim.held_renderers {
                println!("  held renderer {n}");
            }
            if !s.unhonoured.is_empty() {
                println!("  unhonoured: {}", s.unhonoured);
            }
            for (need, names) in &s.unhonoured.needs {
                let t = need_totals.entry(need.clone()).or_default();
                t.0 += names.len();
                t.1 += 1;
            }
        }
        if let Some(dir) = &args.census {
            let stem = rel.file_name().unwrap_or_default().to_string_lossy();
            let text =
                serde_json::to_string_pretty(&avg_effect::census(&objects)).unwrap_or_default();
            let _ = export::failures::write(dir.join(format!("{stem}.census.json")), text);
        }
    }
    for (need, (systems, effects)) in &need_totals {
        println!("needs runtime feature {need}: {systems} systems in {effects} effects");
    }
    println!("unresolved external references: {total_misses}");
    let failures = export::failures::counts();
    println!("bundles that failed to parse: {}", failures.unparsed);
    if failures.lost_files() || failures.unparsed > 0 {
        std::process::exit(1);
    }
}

/// Write the Story Collection's art for one server without re-extracting
/// anything else. The `spritepack/mixstory_*` bundles are plain `Texture2D` +
/// full-rect `Sprite` pairs, one texture per sprite, so this is the ordinary
/// texture pass narrowed to those bundles: decode, alpha-merge, write
/// `textures/spritepack/<bundle>/<m_Name>.png`. The report is per KIND, by
/// stem, because each stem answers a different `stage_table` field.
fn cmd_backfill_story_art(args: &cli::BackfillStoryArtArgs) {
    let started = std::time::Instant::now();
    if let Some(jobs) = args.jobs {
        rayon::ThreadPoolBuilder::new()
            .num_threads(jobs)
            .build_global()
            .ok();
    }
    let mut bundles: Vec<PathBuf> = WalkDir::new(args.input.join("spritepack"))
        .min_depth(1)
        .into_iter()
        .filter_map(Result::ok)
        .map(walkdir::DirEntry::into_path)
        .filter(|p| p.extension().is_some_and(|e| e == "ab"))
        .filter(|p| {
            let sub = p.strip_prefix(&args.input).unwrap_or(p).with_extension("");
            story_art::is_story_art_bundle(&sub)
        })
        .collect();
    bundles.sort();
    if bundles.is_empty() {
        eprintln!(
            "error: no spritepack/mixstory_* bundles under {}",
            args.input.display()
        );
        std::process::exit(1);
    }
    println!("backfilling story art from {} bundles", bundles.len());

    let rows: Vec<(PathBuf, usize, Vec<String>)> = bundles
        .par_iter()
        .map(|path| {
            let sub = path
                .strip_prefix(&args.input)
                .unwrap_or(path)
                .with_extension("");
            let Ok(data) = std::fs::read(path) else {
                return (sub, 0, Vec::new());
            };
            let Ok(bundle) = BundleFile::parse(data) else {
                return (sub, 0, Vec::new());
            };
            let mut resources: HashMap<String, Vec<u8>> = HashMap::new();
            for entry in &bundle.files {
                if is_resource_entry(&entry.path) {
                    let filename = entry.path.rsplit('/').next().unwrap_or(&entry.path);
                    resources.insert(filename.to_string(), entry.data.clone());
                }
            }
            let mut textures: HashMap<String, export::texture::DecodedTexture> = HashMap::new();
            for entry in &bundle.files {
                if is_resource_entry(&entry.path) {
                    continue;
                }
                let Ok(sf) = SerializedFile::parse(entry.data.clone()) else {
                    continue;
                };
                for obj in &sf.objects {
                    if obj.class_id != 28 {
                        continue;
                    }
                    let Ok(val) = read_object(&sf, obj) else {
                        continue;
                    };
                    if let Ok(Some(tex)) = decode_texture_object(&val, &resources) {
                        textures.insert(tex.name.clone(), tex);
                    }
                }
            }
            let dir = args.output.join("textures").join(&sub);
            std::fs::create_dir_all(&dir).ok();
            // The names BEFORE the merge folds `<name>[alpha]` into `<name>`,
            // so the census counts plates, not companions.
            let mut stems: Vec<String> = textures
                .keys()
                .filter(|n| !n.ends_with("[alpha]"))
                .cloned()
                .collect();
            stems.sort();
            let written = if args.no_merge {
                let mut n = 0;
                for tex in textures.values() {
                    match save_decoded_texture(tex, &dir) {
                        Ok(()) => n += 1,
                        Err(e) => eprintln!("  error saving {}: {e}", tex.name),
                    }
                }
                n
            } else {
                alpha_merge::merge_and_export(textures, &dir)
            };
            (sub, written, stems)
        })
        .collect();

    let mut written = 0usize;
    let mut per_kind: HashMap<&'static str, usize> = HashMap::new();
    let mut empty: Vec<String> = Vec::new();
    for (sub, n, stems) in rows {
        if n == 0 {
            empty.push(sub.display().to_string());
            continue;
        }
        written += n;
        println!("  {} -> {n} files", sub.display());
        for stem in &stems {
            *per_kind.entry(story_art::art_kind(stem)).or_default() += 1;
        }
    }
    println!("story art written: {written} files");
    let mut kinds: Vec<(&str, usize)> = per_kind.into_iter().collect();
    kinds.sort_unstable_by_key(|(k, n)| (std::cmp::Reverse(*n), *k));
    for (kind, n) in kinds {
        println!("  {kind}: {n}");
    }
    if !empty.is_empty() {
        println!("bundles that yielded no texture: {empty:?}");
    }
    println!("wall time {:.1} s", started.elapsed().as_secs_f64());
}

/// Write the story image trees' `sprites.json` files for one server without
/// re-extracting a single texture. Reports folders written, sprite entries and
/// the pixels-per-unit census, because the PPU is what sizes a plate: an
/// absent `screenadapt` is `SetNativeSize` at the sprite's own PPU against the
/// canvas scaler's reference 100.
fn cmd_backfill_sprites(args: &cli::BackfillSpritesArgs) {
    let started = std::time::Instant::now();
    if let Some(jobs) = args.jobs {
        rayon::ThreadPoolBuilder::new()
            .num_threads(jobs)
            .build_global()
            .ok();
    }
    let mut bundles: Vec<PathBuf> = ["avg", "spritepack"]
        .iter()
        .flat_map(|root| WalkDir::new(args.input.join(root)).min_depth(1))
        .filter_map(Result::ok)
        .map(walkdir::DirEntry::into_path)
        .filter(|p| p.extension().is_some_and(|e| e == "ab"))
        .filter(|p| {
            let sub = p.strip_prefix(&args.input).unwrap_or(p).with_extension("");
            avg_sprites::is_avg_image_bundle(&sub)
        })
        .collect();
    bundles.sort();
    if bundles.is_empty() {
        eprintln!(
            "error: no story image bundles under {}",
            args.input.display()
        );
        std::process::exit(1);
    }
    println!("backfilling sprites.json for {} bundles", bundles.len());

    let rows: Vec<(PathBuf, avg_sprites::SpriteMetaMap, bool, bool)> = bundles
        .par_iter()
        .map(|path| {
            let sub = path
                .strip_prefix(&args.input)
                .unwrap_or(path)
                .with_extension("");
            let dir = args.output.join("textures").join(&sub);
            let exists = dir.is_dir();
            let sprites = std::fs::read(path)
                .ok()
                .and_then(|d| BundleFile::parse(d).ok())
                .as_ref()
                .map(avg_sprites::sprites_from_bundle)
                .unwrap_or_default();
            let ok = if !sprites.is_empty()
                && (exists || args.create_missing)
                && let Err(e) = avg_sprites::write_sprites_json(&dir, &sprites)
            {
                eprintln!("  error writing {}: {e}", dir.display());
                false
            } else {
                true
            };
            (sub, sprites, exists, ok)
        })
        .collect();

    let mut written = 0usize;
    let mut entries = 0usize;
    let mut empty = 0usize;
    let mut no_folder: Vec<String> = Vec::new();
    let mut failed: Vec<String> = Vec::new();
    // The PPU value as written, keyed to 4 decimals so 68.2464 is one bucket.
    let mut ppu: HashMap<String, usize> = HashMap::new();
    let mut off_pivot = 0usize;
    for (sub, sprites, exists, ok) in rows {
        let label = sub.display().to_string();
        if sprites.is_empty() {
            empty += 1;
            continue;
        }
        if !exists && !args.create_missing {
            no_folder.push(label);
            continue;
        }
        if !ok {
            failed.push(label);
            continue;
        }
        written += 1;
        entries += sprites.len();
        for meta in sprites.values() {
            *ppu.entry(format!("{:.4}", meta.ppu)).or_default() += 1;
            if (meta.pivot.x - 0.5).abs() > f32::EPSILON
                || (meta.pivot.y - 0.5).abs() > f32::EPSILON
            {
                off_pivot += 1;
            }
        }
    }
    println!(
        "sprites.json written to {written} folders, {entries} sprite entries; {empty} bundles carry no sprite, {} have no output folder, {} failed to write",
        no_folder.len(),
        failed.len()
    );
    let mut rows: Vec<(String, usize)> = ppu.into_iter().collect();
    rows.sort_unstable_by_key(|(v, n)| (std::cmp::Reverse(*n), v.clone()));
    let top: Vec<String> = rows
        .iter()
        .take(8)
        .map(|(v, n)| format!("{v} x {n}"))
        .collect();
    let shown: usize = rows.iter().take(8).map(|(_, n)| n).sum();
    println!(
        "pixels per unit: {} distinct values; {}; the other {} values cover {} entries",
        rows.len(),
        top.join(", "),
        rows.len().saturating_sub(8),
        entries - shown
    );
    println!("sprite entries whose pivot is not (0.5,0.5): {off_pivot}");
    if !no_folder.is_empty() {
        let head: Vec<&String> = no_folder.iter().take(10).collect();
        println!("first folders with no PNGs on disk: {head:?}");
    }
    println!("wall time {:.1} s", started.elapsed().as_secs_f64());
}

/// One `avg/characters` bundle's share of the `backfill-avg-faces` census.
#[derive(Default)]
struct AvgFacesRow {
    stem: String,
    /// The folder's PNGs are on disk (or `--create-missing` was given).
    present: bool,
    /// Colour textures the hub pairs by `alphaTex` reference.
    by_ref: usize,
    /// ... of which the reference names the same alpha as the name rule.
    agree: usize,
    /// ... of which the name rule found NO alpha: the opaque faces.
    was_unpaired: Vec<String>,
    /// ... of which the name rule found a DIFFERENT alpha.
    was_other: Vec<String>,
    /// References whose alpha texture is not in the bundle's decoded set.
    dangling: usize,
    written: usize,
    failed: usize,
}

/// Rewrite the AVG character PNGs whose alpha pairing the hub's `alphaTex`
/// changes, and nothing else. Reports how many colour textures the hub pairs,
/// how many of those agree with the name rule, and how many the name rule had
/// left opaque or paired with another alpha.
fn cmd_backfill_avg_faces(args: &cli::BackfillAvgFacesArgs) {
    let started = std::time::Instant::now();
    if let Some(jobs) = args.jobs {
        rayon::ThreadPoolBuilder::new()
            .num_threads(jobs)
            .build_global()
            .ok();
    }
    let root = args.input.join("avg/characters");
    let mut bundles: Vec<PathBuf> = WalkDir::new(&root)
        .min_depth(1)
        .into_iter()
        .filter_map(Result::ok)
        .map(walkdir::DirEntry::into_path)
        .filter(|p| p.extension().is_some_and(|e| e == "ab"))
        .collect();
    bundles.sort();
    if bundles.is_empty() {
        eprintln!("error: no .ab bundles under {}", root.display());
        std::process::exit(1);
    }
    println!(
        "re-pairing AVG character alpha for {} bundles{}",
        bundles.len(),
        if alpha_merge::alpha_by_name_only() {
            " (UNPACKER_ALPHA_BY_NAME=1: name rule only)"
        } else {
            ""
        }
    );

    let rows: Vec<AvgFacesRow> = bundles
        .par_iter()
        .map(|path| backfill_avg_faces_bundle(path, args))
        .collect();

    let (mut present, mut by_ref, mut agree, mut dangling, mut written, mut failed) =
        (0, 0, 0, 0, 0, 0);
    let mut was_unpaired: Vec<String> = Vec::new();
    let mut was_other: Vec<String> = Vec::new();
    let mut folders_changed = 0usize;
    for r in rows {
        if !r.present {
            continue;
        }
        present += 1;
        by_ref += r.by_ref;
        agree += r.agree;
        dangling += r.dangling;
        written += r.written;
        failed += r.failed;
        if !r.was_unpaired.is_empty() || !r.was_other.is_empty() {
            folders_changed += 1;
        }
        was_unpaired.extend(r.was_unpaired.iter().map(|n| format!("{}/{n}", r.stem)));
        was_other.extend(r.was_other.iter().map(|n| format!("{}/{n}", r.stem)));
    }
    was_unpaired.sort();
    was_other.sort();
    if let Some(list) = &args.list {
        let mut lines: Vec<&String> = was_unpaired.iter().chain(&was_other).collect();
        lines.sort();
        let mut body = lines
            .iter()
            .map(|l| l.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        body.push('\n');
        if let Err(e) = std::fs::write(list, body) {
            eprintln!("error writing {}: {e}", list.display());
        }
    }
    println!(
        "{present} bundles with an output folder; {by_ref} colour textures paired by alphaTex, {agree} of them the same alpha the name rule finds, {dangling} references to a texture the bundle does not decode"
    );
    println!(
        "re-paired: {} colour textures in {folders_changed} folders, {} the name rule left OPAQUE and {} it paired with a different alpha",
        was_unpaired.len() + was_other.len(),
        was_unpaired.len(),
        was_other.len()
    );
    if !was_other.is_empty() {
        let head: Vec<&String> = was_other.iter().take(10).collect();
        println!("first re-paired from a different alpha: {head:?}");
    }
    if args.dry_run {
        println!("dry run: nothing written");
    } else {
        println!("PNGs written: {written}; failed: {failed}");
    }
    println!("wall time {:.1} s", started.elapsed().as_secs_f64());
    if failed > 0 {
        std::process::exit(1);
    }
}

fn backfill_avg_faces_bundle(path: &Path, args: &cli::BackfillAvgFacesArgs) -> AvgFacesRow {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_owned();
    let dir = args.output.join("textures/avg/characters").join(&stem);
    let mut row = AvgFacesRow {
        present: dir.is_dir() || args.create_missing,
        stem,
        ..AvgFacesRow::default()
    };
    if !row.present {
        return row;
    }
    let Some(bundle) = std::fs::read(path)
        .ok()
        .and_then(|d| BundleFile::parse(d).ok())
    else {
        return row;
    };
    let mut resources: HashMap<String, Vec<u8>> = HashMap::new();
    for entry in &bundle.files {
        if is_resource_entry(&entry.path) {
            let filename = entry.path.rsplit('/').next().unwrap_or(&entry.path);
            resources.insert(filename.to_string(), entry.data.clone());
        }
    }
    let mut textures: HashMap<String, export::texture::DecodedTexture> = HashMap::new();
    let mut tex_pid_names: HashMap<i64, String> = HashMap::new();
    for entry in &bundle.files {
        if is_resource_entry(&entry.path) {
            continue;
        }
        let Ok(sf) = SerializedFile::parse(entry.data.clone()) else {
            continue;
        };
        for obj in &sf.objects {
            if obj.class_id != 28 {
                continue;
            }
            let Ok(val) = read_object(&sf, obj) else {
                continue;
            };
            if let Ok(Some(tex)) = decode_texture_object(&val, &resources) {
                tex_pid_names.insert(obj.path_id, tex.name.clone());
                textures.insert(tex.name.clone(), tex);
            }
        }
    }
    let pairs = avg_hub::alpha_pairs_from_bundle(&bundle, &tex_pid_names);
    let by_name: HashMap<String, String> = alpha_merge::resolve_pairs(&textures, &HashMap::new())
        .into_iter()
        .collect();
    let resolved = alpha_merge::resolve_pairs(&textures, &pairs);
    row.by_ref = pairs.len();
    row.dangling = pairs
        .values()
        .filter(|a| !textures.contains_key(a.as_str()))
        .count();
    let mut changed_pairs: HashMap<String, String> = HashMap::new();
    for (colour, alpha) in &resolved {
        if !pairs.contains_key(colour) {
            continue;
        }
        match by_name.get(colour) {
            Some(a) if a == alpha => {
                row.agree += 1;
                continue;
            }
            Some(_) => row.was_other.push(format!("{colour}\t{alpha}")),
            None => row.was_unpaired.push(format!("{colour}\t{alpha}")),
        }
        changed_pairs.insert(colour.clone(), alpha.clone());
    }
    if args.dry_run {
        return row;
    }
    if args.all {
        std::fs::create_dir_all(&dir).ok();
        let n = textures.len();
        row.written = alpha_merge::merge_and_export_paired(textures, &dir, &pairs);
        row.failed = n - row.written;
        return row;
    }
    // Only the re-paired colours, each with its own alpha beside it so the
    // merge sees the pair; the alpha texture itself is NOT rewritten.
    for (colour, alpha) in &changed_pairs {
        if let (Some(c), Some(a)) = (textures.get(colour), textures.get(alpha)) {
            let merged = alpha_merge::combine_with_alpha(c, a);
            match save_decoded_texture(&merged, &dir) {
                Ok(()) => row.written += 1,
                Err(e) => {
                    eprintln!("  error saving {}/{colour}: {e}", row.stem);
                    row.failed += 1;
                }
            }
        }
    }
    row
}

/// Write the sprite-hub `hub.json` files for one server without re-extracting
/// a single texture. Reports the same census the phase-4 report quotes:
/// folders written, groups per folder, how many hubs are legacy sentinels.
fn cmd_backfill_hubs(args: &cli::BackfillHubsArgs) {
    let started = std::time::Instant::now();
    if let Some(jobs) = args.jobs {
        rayon::ThreadPoolBuilder::new()
            .num_threads(jobs)
            .build_global()
            .ok();
    }
    let root = args.input.join("avg/characters");
    let mut bundles: Vec<PathBuf> = WalkDir::new(&root)
        .min_depth(1)
        .into_iter()
        .filter_map(Result::ok)
        .map(walkdir::DirEntry::into_path)
        .filter(|p| p.extension().is_some_and(|e| e == "ab"))
        .collect();
    bundles.sort();
    if bundles.is_empty() {
        eprintln!("error: no .ab bundles under {}", root.display());
        std::process::exit(1);
    }
    println!("backfilling hubs for {} bundles", bundles.len());

    #[derive(Default)]
    struct Census {
        written: usize,
        no_hub: usize,
        no_folder: Vec<String>,
        failed: Vec<String>,
        legacy: usize,
        sentinel: usize,
        groups: HashMap<usize, usize>,
        sprites: usize,
        aliased: usize,
        whole_body: usize,
        unnamed: usize,
        /// Texture px -> how many `isWholeBody` entries are that square.
        body_px: HashMap<i64, usize>,
        /// Texture px -> how many face patches are that square.
        face_px: HashMap<i64, usize>,
        sized: usize,
        /// Every written hub's root-rect WIDTH in canvas px, for the census.
        root_w: Vec<f32>,
        /// Hubs whose bundle carries no root `RectTransform` to read.
        no_root: usize,
        /// Root rects that are not square, which the slot template never is.
        root_oblong: usize,
    }

    let rows: Vec<(String, Option<export::avg_hub::Hub>, bool, bool)> = bundles
        .par_iter()
        .map(|path| {
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or_default()
                .to_owned();
            let dir = args.output.join("textures/avg/characters").join(&stem);
            let exists = dir.is_dir();
            let hub = std::fs::read(path)
                .ok()
                .and_then(|d| BundleFile::parse(d).ok())
                .as_ref()
                .and_then(export::avg_hub::hub_from_bundle);
            let ok = if let Some(h) = hub.as_ref()
                && (exists || args.create_missing)
                && let Err(e) = export::avg_hub::write_hub_json(&dir, h)
            {
                eprintln!("  error writing {}: {e}", dir.display());
                false
            } else {
                true
            };
            (stem, hub, exists, ok)
        })
        .collect();

    let mut c = Census::default();
    for (stem, hub, exists, ok) in rows {
        let Some(hub) = hub else {
            c.no_hub += 1;
            continue;
        };
        if !exists && !args.create_missing {
            c.no_folder.push(stem);
            continue;
        }
        if !ok {
            c.failed.push(stem);
            continue;
        }
        c.written += 1;
        let stem_lc = stem.to_ascii_lowercase();
        if hub.legacy {
            c.legacy += 1;
        }
        if hub
            .groups
            .iter()
            .all(export::avg_hub::HubGroup::is_sentinel)
        {
            c.sentinel += 1;
        }
        match hub.root {
            Some(r) => {
                c.root_w.push(r.w);
                if (r.w - r.h).abs() > f32::EPSILON {
                    c.root_oblong += 1;
                }
            }
            None => c.no_root += 1,
        }
        *c.groups.entry(hub.groups.len()).or_default() += 1;
        for g in &hub.groups {
            c.sprites += g.sprites.len();
            c.aliased += g.sprites.iter().filter(|s| !s.alias.is_empty()).count();
            c.whole_body += g.sprites.iter().filter(|s| s.is_whole_body).count();
            c.unnamed += g.sprites.iter().filter(|s| s.name.is_empty()).count();
            // A BODY is the entry named after the bundle itself
            // (`avg_1037_amiya3_1$1`); everything else in the group is a face
            // patch. The `isWholeBody` flag is NOT that split: only 460 of
            // 12,114 entries carry it, while 2,130 entries are bodies.
            for sprite in &g.sprites {
                let Some(size) = sprite.size else { continue };
                c.sized += 1;
                let px = size.w.max(size.h) as i64;
                let bucket = if sprite.name.to_ascii_lowercase().starts_with(&stem_lc) {
                    &mut c.body_px
                } else {
                    &mut c.face_px
                };
                *bucket.entry(px).or_default() += 1;
            }
        }
    }
    let mut groups: Vec<(usize, usize)> = c.groups.into_iter().collect();
    groups.sort_unstable();
    let dist: Vec<String> = groups
        .iter()
        .map(|(n, k)| format!("{n} group(s) x {k}"))
        .collect();
    println!(
        "hub.json written to {} folders; {} bundles carry no hub; {} have no output folder; {} failed to write",
        c.written,
        c.no_hub,
        c.no_folder.len(),
        c.failed.len()
    );
    println!("groups per folder: {}", dist.join(", "));
    println!(
        "legacy `AVGCharacterSpriteHub` class {}; hubs whose every group is the (-1,-1)/(0,0) sentinel {}",
        c.legacy, c.sentinel
    );
    println!(
        "sprite entries {}, of which {} carry an alias, {} are flagged isWholeBody, {} have no in-bundle Sprite",
        c.sprites, c.aliased, c.whole_body, c.unnamed
    );
    let census = |rows: &Vec<(i64, usize)>| {
        rows.iter()
            .map(|(px, n)| format!("{px}px x {n}"))
            .collect::<Vec<_>>()
            .join(", ")
    };
    let head = |m: &HashMap<i64, usize>, n: usize| {
        let mut rows: Vec<(i64, usize)> = m.iter().map(|(k, v)| (*k, *v)).collect();
        rows.sort_unstable_by_key(|(px, n)| (std::cmp::Reverse(*n), *px));
        let total: usize = rows.iter().map(|(_, n)| n).sum();
        let shown: usize = rows.iter().take(n).map(|(_, n)| n).sum();
        format!(
            "{total} over {} distinct sizes; {}, the other {} sizes {}",
            rows.len(),
            census(&rows.iter().take(n).copied().collect()),
            rows.len().saturating_sub(n),
            total - shown
        )
    };
    println!(
        "sprite entries carrying an m_Rect size {} of {}; bodies: {}",
        c.sized,
        c.sprites,
        head(&c.body_px, 6)
    );
    println!("face patches: {}", head(&c.face_px, 6));
    // The prefab's own root rect, which BEATS the 1024 slot template: the
    // spread is what the character-size fix is worth.
    let mut widths = c.root_w;
    widths.sort_unstable_by(f32::total_cmp);
    if widths.is_empty() {
        println!("root rects: none read");
    } else {
        let at_1024 = widths.iter().filter(|w| (**w - 1024.0).abs() < 0.5).count();
        let median = widths[widths.len() / 2];
        println!(
            "root rects: {} read, {} carry none; {at_1024} are the 1024 slot template, min {}, max {}, median {median}; {} not square",
            widths.len(),
            c.no_root,
            widths[0],
            widths[widths.len() - 1],
            c.root_oblong
        );
    }
    if !c.no_folder.is_empty() {
        let head: Vec<&String> = c.no_folder.iter().take(10).collect();
        println!("first folders with no PNGs on disk: {head:?}");
    }
    println!("wall time {:.1} s", started.elapsed().as_secs_f64());
}

fn cmd_extract(args: &cli::ExtractArgs) {
    unpacker::flatbuffers_decode::set_yostar_first(cli::is_yostar_server(args.server.as_deref()));
    let should_extract_gamedata = args.gamedata || args.extract_all();

    if should_extract_gamedata {
        let idx_path = match &args.idx {
            Some(p) => p.clone(),
            None => match export::manifest::find_idx_file(&args.input) {
                Some(p) => {
                    println!("Auto-detected manifest: {}", p.display());
                    p
                }
                None => {
                    if args.gamedata {
                        // Only error if user explicitly requested gamedata
                        eprintln!("error: no .idx manifest found; use --idx <manifest.idx>");
                        std::process::exit(1);
                    } else {
                        // Silent skip when auto-extracting everything
                        println!("No .idx manifest found, skipping gamedata extraction");
                        std::path::PathBuf::new()
                    }
                }
            },
        };
        if !idx_path.as_os_str().is_empty() {
            std::fs::create_dir_all(&args.output).unwrap();
            // Exit status is load-bearing here. run.mjs treats exit 0 as a clean
            // extract and then runs sweepOrphans, which deletes every file in a
            // touched subtree that this run did not rewrite. Reporting success
            // after failing to write N tables is therefore an instruction to
            // delete those N tables, having just proved the disk cannot be
            // written. Fail instead: the watcher keeps the old output, records no
            // new stamp, and arms its backoff.
            match export::gamedata::export_gamedata(&args.input, &idx_path, &args.output) {
                Ok((count, 0)) => println!("Exported {count} gamedata files"),
                Ok((count, failed)) => {
                    eprintln!(
                        "error: exported {count} gamedata files but {failed} failed to write; \
                         refusing to report success (the output tree still holds the previous copies)"
                    );
                    std::process::exit(1);
                }
                Err(e) => {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            }
        }
        if !args.extract_all()
            && !args.image
            && !args.text
            && !args.audio
            && !args.spine
            && !args.portrait
        {
            return;
        }
    }

    // Configure rayon thread pool
    if let Some(jobs) = args.jobs {
        rayon::ThreadPoolBuilder::new()
            .num_threads(jobs)
            .build_global()
            .ok();
    }

    // Collect all files from input directory
    let files: Vec<_> = WalkDir::new(&args.input)
        .into_iter()
        .filter_map(std::result::Result::ok)
        .filter(|e| e.file_type().is_file())
        .map(walkdir::DirEntry::into_path)
        .collect();

    let pb = ProgressBar::new(files.len() as u64);
    pb.set_style(
        ProgressStyle::default_bar()
            .template("[{elapsed_precise}] [{bar:40}] {pos}/{len} ({per_sec}) {msg}")
            .unwrap()
            .progress_chars("=> "),
    );

    let extract_image = args.extract_all() || args.image;
    let extract_text = args.extract_all() || args.text;
    let extract_audio = args.extract_all() || args.audio;
    let extract_spine = args.extract_all() || args.spine;
    let extract_portrait = args.extract_all() || args.portrait;
    let merge_alpha = !args.no_merge && extract_image;
    let mask_roots: Vec<String> = if extract_image {
        args.alpha_masks.clone().unwrap_or_default()
    } else {
        Vec::new()
    };
    if !mask_roots.is_empty() {
        println!(
            "Writing alpha masks under textures/{{{}}}",
            mask_roots.join(",")
        );
    }

    if let Some(kinds) = &args.keep_stubs {
        export::stubs::enable(&args.output, kinds);
    }

    // Pre-pass: resolve shader names from any shader bundles in the input, so
    // dynchar particle materials (whose shader is an external ref into
    // `[uc]shaders.ab`) can be classified — notably the procedural
    // `VertexDisturb(CustomData)` targeting-ring reticles. Empty (feature off)
    // when no shader bundles are present.
    let shader_map = if extract_spine {
        let map = export::shader_map::build_shader_map(&files);
        if !map.is_empty() {
            println!(
                "Resolved {} shader name(s) for particle classification",
                map.len()
            );
        }
        // A shader's DECLARED property block — the only evidence for which colour
        // property a material is actually drawn with. Materials keep residue from
        // whatever shader they were authored against, so `m_SavedProperties` alone
        // mis-attributes 630 of them corpus-wide (`legacy_tint_scale`).
        let (props, ranges, lists) = export::shader_map::build_shader_props(&files);
        if !props.is_empty() {
            println!(
                "Read declared properties for {} shader(s), {} Range limits",
                props.len(),
                ranges.len()
            );
        }
        export::shader_map::set_shader_props(props);
        export::shader_map::set_shader_ranges(ranges);
        export::shader_map::set_shader_prop_lists(lists);
        export::shader_map::set_shader_culls(export::shader_map::build_shader_culls(&files));
        export::shader_map::set_shader_tex_defaults(export::shader_map::build_shader_tex_defaults(
            &files,
        ));
        map
    } else {
        std::collections::HashMap::new()
    };

    // Pre-pass: load the shared FX texture bundles (`refs/fx/*`) so dynchar
    // particle emitters that reference them externally (sparkles, streaks,
    // smoke, flow — currently `tex: null` and invisible) render their real
    // sprite. Empty (feature off) when the FX bundles aren't in the input.
    let fx_textures = if extract_spine {
        let fx = export::fx_textures::FxTextures::build(&files);
        if !fx.is_empty() {
            println!("Loaded shared FX texture bundles for external-texture resolution");
        }
        fx
    } else {
        export::fx_textures::FxTextures::default()
    };

    let exported = AtomicUsize::new(0);

    std::fs::create_dir_all(&args.output).unwrap();

    let input_dir = &args.input;
    files.par_iter().for_each(|file_path| {
        let count = process_bundle(
            file_path,
            input_dir,
            &args.output,
            extract_image,
            extract_text,
            extract_audio,
            extract_spine,
            extract_portrait,
            merge_alpha,
            &mask_roots,
            &shader_map,
            &fx_textures,
        );
        if count > 0 {
            let prev = exported.fetch_add(count, Ordering::Relaxed);
            let new_total = prev + count;
            // Print periodic progress to stdout for external tools (e.g., run.mjs)
            if new_total / 500 > prev / 500 {
                pb.suspend(|| println!("progress: {new_total} assets"));
            }
        }
        pb.inc(1);
    });

    pb.finish_with_message("done");
    let total = exported.load(Ordering::Relaxed);
    println!("Exported {total} assets");
    if let Some((files, bytes)) = export::stubs::kept() {
        println!("{files} unchanged stub(s) left evicted, {bytes} bytes not rewritten");
    }
    let duplicates = spine::duplicate_count();
    if duplicates > 0 {
        println!("{duplicates} skeleton path(s) written twice with identical bytes");
    }
    if extract_spine {
        // Regenerate the derived card placement fields into the fresh scene JSONs so an
        // install of this export cannot silently revert fielded cards to square.
        //
        // BEFORE the collision check, not after. This ran after the `exit(1)` until
        // 2026-09-10, so every collision-bearing export left all 72 scene JSONs with no
        // `backdropScale`/`backdropOffsetPx` at all: the abort skipped the merge. Keeping it
        // first means the fatal arm changes only the exit code, never the tree.
        export::cardfields::merge(&args.output);
    }
    let deduped = spine::deduped_count();
    if deduped > 0 {
        // Two assets in ONE bundle resolved to one output path and the collector kept the
        // larger. Reported, never fatal: it is upstream repeating a name, and the CN corpus
        // does it on seven enemies, five of which are the same rig exported twice.
        println!("{deduped} duplicate spine asset(s) dropped within a bundle");
        for line in spine::dedup_report() {
            println!("  {line}");
        }
    }
    let folded = export::texture::texture_collision_report();
    if !folded.is_empty() {
        // Two textures whose names differ only in case, on a filesystem that folds case: one
        // survives (the larger, then the byte-smaller name) and the other is named here. A
        // case-sensitive filesystem writes both and never reaches this.
        println!(
            "{} texture(s) dropped because the output filesystem folds their names onto another's",
            folded.len()
        );
        for line in folded {
            println!("  {line}");
        }
    }
    if extract_audio {
        // The `.m4a` beside each music `.ogg`, for browsers without Vorbis. After the audio
        // export, so it reads this run's `.ogg`s, and never fatal for the same reasons as the
        // cutscenes below: a missing ffmpeg warns once, a failed clip is reported on its row.
        // Every kept `.m4a` is written or touched here, so the orphan sweep keeps it.
        match music_m4a::transcode_tree(&args.output, false) {
            Ok(_) | Err(music_m4a::TreeSkip::NoFfmpeg) => {}
            Err(music_m4a::TreeSkip::NoMusicDir) => {
                println!("music: no music .ogg under the output, nothing to transcode");
            }
        }
    }
    if args.extract_all() {
        // The cutscenes, last, so every extract the watchers run leaves `video/` current with
        // no operator step. Never fatal: a missing ffmpeg warns once and a failed clip is
        // reported on its row, because `run.mjs` reads a non-zero exit as a failed extract and
        // backs off the whole server, and the story reader already tolerates a missing clip.
        // A failed clip's old outputs are not touched, so the orphan sweep removes them.
        match video::transcode_tree(&args.input, &args.output, false) {
            Ok(_) | Err(video::TreeSkip::NoFfmpeg) => {}
            Err(video::TreeSkip::NoVideoDir) => {
                println!("video: no raw/video under the input, nothing to transcode");
            }
        }
    }
    let collisions = spine::collision_count();
    if collisions > 0 {
        // Two assets resolved to one skeleton path with different bytes. The winner is the
        // lexicographically smaller source bundle, so the tree is reproducible, and the
        // loser is named here rather than only at the moment it happened: `run.mjs` reports
        // just the last 10 lines of output, so a line printed thousands of lines earlier
        // never reaches the operator.
        //
        // This is reported, NOT fatal. Every case in the CN corpus is upstream shipping one
        // asset name twice (an enemy repeated inside one `enm_art` pack, a skin's battle
        // skeleton under the base operator's name), and a duplicated upstream name must not
        // abort a whole region update. `SPINE_COLLISIONS_FATAL=1` restores the exit(1).
        eprintln!("{collisions} skeleton path collision(s): a second asset lost its path");
        for line in spine::collision_report() {
            eprintln!("  {line}");
        }
        if std::env::var("SPINE_COLLISIONS_FATAL").is_ok() {
            std::process::exit(1);
        }
    }
    // Last, like the gamedata check above and for the same reason: `run.mjs` treats exit 0
    // as a clean extract and then sweeps every file this run did not rewrite. A bundle
    // that could not be read or an output that could not be written means the tree still
    // holds an older copy of something this run should have replaced, so reporting success
    // would have the sweep delete that copy. Everything the run did write stays; only the
    // exit code changes. `EXTRACT_IO_FAILURES_FATAL=0` restores exit 0, for a tree that is
    // known to be whole.
    let failures = export::failures::counts();
    if failures.unparsed > 0 {
        eprintln!(
            "{} bundle(s) were read but did not parse, and were skipped",
            failures.unparsed
        );
    }
    if failures.lost_files() {
        eprintln!(
            "error: {} bundle(s) could not be read and {} output file(s) could not be written; \
             refusing to report success (the output tree still holds the previous copies)",
            failures.unreadable, failures.unwritten
        );
        if std::env::var("EXTRACT_IO_FAILURES_FATAL").as_deref() != Ok("0") {
            std::process::exit(1);
        }
    }
}

/// Search input dir and its parent for a .idx manifest file
/// One schema type's aggregated verification verdict across every gamedata
/// file that resolved to it.
#[derive(Default)]
struct VerifyRow {
    files: usize,
    cn_fail: usize,
    cn_err: Option<String>,
    /// `None` until a file with a Yostar variant is seen.
    yostar: Option<(usize, Option<String>)>,
    chosen: std::collections::BTreeMap<&'static str, usize>,
}

/// Report which schema every gamedata table in a bundle dir verifies against.
///
/// Verification only: nothing is decoded and nothing is written. The `chosen`
/// column comes from `flatbuffers_decode::verify_table`, which asks
/// `select_schema_by_verification` itself, so this cannot drift from what
/// `extract` does. Rows are aggregated per schema type because `prts___levels`
/// alone is ~2900 files. Always exits 0 — it is a report, not a gate.
fn cmd_verify(args: &cli::VerifyArgs) {
    unpacker::flatbuffers_decode::set_yostar_first(cli::is_yostar_server(args.server.as_deref()));
    let idx_path = if let Some(p) = args
        .idx
        .clone()
        .or_else(|| export::manifest::find_idx_file(&args.input))
    {
        p
    } else {
        eprintln!("error: no .idx manifest found; use --idx <manifest.idx>");
        return;
    };
    let manifest = match export::manifest::ResourceManifest::load(&idx_path) {
        Ok(m) => m,
        Err(e) => {
            eprintln!("error: cannot load {}: {e}", idx_path.display());
            return;
        }
    };

    let mut rows: std::collections::BTreeMap<&'static str, VerifyRow> =
        std::collections::BTreeMap::new();
    let mut skipped = 0usize;

    export::gamedata::for_each_gamedata_flatbuffer(&args.input, &manifest, |buf| {
        let real = buf.path.as_str();
        let name = buf.name.as_str();
        let fb = buf.data;
        let file_name = Path::new(real)
            .file_name()
            .and_then(|f| f.to_str())
            .unwrap_or(name);
        let verdict = unpacker::flatbuffers_decode::verify_table(&fb, file_name);
        if verdict.table == "unknown" {
            skipped += 1;
            return;
        }
        let row = rows.entry(verdict.table).or_default();
        row.files += 1;
        if let Some(err) = verdict.cn {
            row.cn_fail += 1;
            row.cn_err.get_or_insert(err);
        }
        match verdict.yostar {
            unpacker::flatbuffers_decode::YostarVerdict::NotRun => {}
            unpacker::flatbuffers_decode::YostarVerdict::Verified => {
                row.yostar.get_or_insert((0, None));
            }
            unpacker::flatbuffers_decode::YostarVerdict::Failed(err) => {
                let y = row.yostar.get_or_insert((0, None));
                y.0 += 1;
                y.1.get_or_insert(err);
            }
        }
        *row.chosen.entry(verdict.chosen).or_default() += 1;
    });

    for (table, r) in &rows {
        let label = if r.files == 1 {
            (*table).to_string()
        } else {
            format!("{table} x{}", r.files)
        };
        let cn = match (r.cn_fail, r.cn_err.as_deref()) {
            (0, _) => "PASS".to_string(),
            (n, err) if n == r.files => format!("FAIL {}", err.unwrap_or_default()),
            (n, err) => format!("FAIL {n}/{} {}", r.files, err.unwrap_or_default()),
        };
        let yostar = match &r.yostar {
            None => "n/a".to_string(),
            Some((0, _)) => "PASS".to_string(),
            Some((n, err)) if *n == r.files => {
                format!("FAIL {}", err.as_deref().unwrap_or_default())
            }
            Some((n, err)) => format!(
                "FAIL {n}/{} {}",
                r.files,
                err.as_deref().unwrap_or_default()
            ),
        };
        let chosen = r
            .chosen
            .iter()
            .map(|(k, v)| {
                if *v == r.files {
                    (*k).to_string()
                } else {
                    format!("{k} {v}")
                }
            })
            .collect::<Vec<_>>()
            .join(", ");
        println!("{label:<30} | CN: {cn:<58} | Yostar: {yostar:<50} | chosen: {chosen}");
    }
    println!(
        "{} schema types, {} gamedata buffers, {skipped} unrecognised",
        rows.len(),
        rows.values().map(|r| r.files).sum::<usize>()
    );
}

/// `.resS` / `.resource` bundle entries hold streamed payload bytes, not a
/// `SerializedFile`.
fn is_resource_entry(path: &str) -> bool {
    path.ends_with(".resS") || path.ends_with(".resource")
}

/// The `(m_FileID, m_PathID)` pair of a `PPtr` JSON object; `None` when either
/// field is missing.
fn pptr_ids(v: &serde_json::Value) -> Option<(i64, i64)> {
    Some((
        v.get("m_FileID").and_then(serde_json::Value::as_i64)?,
        v.get("m_PathID").and_then(serde_json::Value::as_i64)?,
    ))
}

fn external_cab(externals: &[unity::serialized_file::FileIdentifier], file_id: i64) -> String {
    usize::try_from(file_id - 1)
        .ok()
        .and_then(|i| externals.get(i))
        .map_or_else(|| "?".to_string(), |d| d.cab_name().to_string())
}

/// Class IDs needed for spine `MonoBehaviour` reference chain:
/// 1=GameObject (front/back classification), 114=MonoBehaviour, 49=TextAsset,
/// 21=Material, 28=Texture2D
const SPINE_CLASS_IDS: &[i32] = &[1, 114, 49, 21, 28];

/// Dynchars additionally need Transform (4), `MeshRenderer` (23), `MeshFilter` (33)
/// and Mesh (43) to locate, place and rasterize the background scene quads, plus
/// `AnimationClip` (74) to evaluate the idle pose the quads settle into, and
/// `ParticleSystem` (198) + `ParticleSystemRenderer` (199) + Camera (20) for the
/// `[particles]` export.
///
/// Animator (95) + `AnimatorController` (91) carry the clip→rig linkage: a clip's
/// binding path hashes are relative to the `GameObject` holding the Animator that
/// plays it (`m_Controller` → `m_AnimationClips`). Without them a hash that
/// collides across identical sibling rigs — Mlynar "Fields of Ruination" ships six
/// `static_offset/fixed/scale_01/scale02/glow_01` blade quads — cannot be scoped to
/// the one rig its clip actually drives (see `anim::build_clip_animator_gos`).
const DYNCHAR_SPINE_CLASS_IDS: &[i32] =
    &[1, 4, 20, 21, 23, 28, 33, 43, 49, 74, 91, 95, 114, 198, 199];

/// Map local (`m_FileID == 0`) object `path_ids` to their intended output directory,
/// taken from the bundle's `AssetBundle` (class 142) `m_Container`.
///
/// Some bundles co-pack many assets that share the same `m_Name` — e.g. the
/// seasonal voice packs `voice/extra_*.ab` hold a dozen operators' `CN_038`/
/// `CN_044` clips, where the per-operator identity lives only in the container
/// map (`dyn/audio/sound_beta_2/voice/char_002_amiya/cn_044.ogg → path_id`).
/// Naming output by `m_Name` alone would collide (last-write-wins) and land at
/// the bundle's name instead of the operator's path. We strip the `dyn/`
/// addressable prefix and keep the parent directory; callers pair it with the
/// object's `m_Name` for the filename (preserving its casing, e.g. `CN_044`).
/// The bundle's `m_Container` paths, readable when its objects are not.
fn container_paths(bundle: &BundleFile) -> Vec<String> {
    let mut out = Vec::new();
    for entry in bundle.files.iter().filter(|e| !is_resource_entry(&e.path)) {
        let Ok(sf) = SerializedFile::parse(entry.data.clone()) else {
            continue;
        };
        for obj in sf.objects.iter().filter(|o| o.class_id == 142) {
            if let Ok(val) = read_object(&sf, obj)
                && let Some(container) = val["m_Container"].as_object()
            {
                out.extend(container.keys().cloned());
            }
        }
    }
    out
}

fn build_container_dirs(sf: &SerializedFile) -> HashMap<i64, PathBuf> {
    let mut map = HashMap::new();
    for obj in &sf.objects {
        if obj.class_id != 142 {
            continue;
        }
        let Ok(val) = read_object(sf, obj) else {
            continue;
        };
        let Some(container) = val["m_Container"].as_object() else {
            continue;
        };
        for (asset_path, info) in container {
            let asset = &info["asset"];
            // Skip external references that point into dependency bundles.
            if asset["m_FileID"].as_i64().unwrap_or(0) != 0 {
                continue;
            }
            let Some(pid) = asset["m_PathID"].as_i64() else {
                continue;
            };
            let rel = asset_path.strip_prefix("dyn/").unwrap_or(asset_path);
            if let Some(parent) = Path::new(rel).parent()
                && !parent.as_os_str().is_empty()
            {
                map.insert(pid, parent.to_path_buf());
            }
        }
    }
    map
}

/// `story` (AVG effects only) counts unresolved externals and lets an additive external material keep an opaque `_MainTex`.
fn read_scene_objects(
    bundle: &BundleFile,
    spine_class_ids: &[i32],
    shader_map: &export::shader_map::ShaderMap,
    fx_textures: &export::fx_textures::FxTextures,
    mut story: Option<&mut export::avg_effect::ExternalMisses>,
    signed: bool,
) -> HashMap<i64, (i32, serde_json::Value)> {
    let mut spine_objects = HashMap::new();

    for entry in &bundle.files {
        if is_resource_entry(&entry.path) {
            continue;
        }
        let sf = match SerializedFile::parse(entry.data.clone()) {
            Ok(sf) => sf,
            Err(_) => continue,
        };
        let ranks = story.as_ref().map(|_| {
            let bundle_object = sf.objects.iter().find(|o| o.class_id == 142);
            bundle_object
                .and_then(|o| read_object(&sf, o).ok())
                .map(|v| export::avg_effect::mention_ranks(&v))
                .unwrap_or_default()
        });
        for obj in &sf.objects {
            // Only deserialize objects relevant to the spine reference chain
            if !spine_class_ids.contains(&obj.class_id) {
                continue;
            }
            let ui_clip = signed && story.is_none() && obj.class_id == 74;
            let read = if ui_clip || (signed && obj.class_id == 198) {
                unpacker::unity::object_reader::read_object_signed(&sf, obj)
            } else {
                read_object(&sf, obj)
            };
            let mut val = match read {
                Ok(v) => v,
                Err(_) => continue,
            };
            if let Some(ranks) = &ranks {
                let cab_of = |fid| external_cab(&sf.externals, fid);
                export::avg_effect::stash_draw_keys(&mut val, obj, &entry.path, ranks, &cab_of);
            }
            // Materials reference their shader externally; resolve the name
            // here (where this SerializedFile's `externals` are in scope) and
            // stash it so particle classification can read it downstream.
            if obj.class_id == 21 {
                if let Some((fid, pid)) = val.get("m_Shader").and_then(pptr_ids)
                    && let Some(name) =
                        export::shader_map::resolve_shader(&sf.externals, fid, pid, shader_map)
                {
                    val["_shaderName"] = serde_json::Value::String(name.to_string());
                }
                let shader = val
                    .get("_shaderName")
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or("");
                let is_ram = shader.contains("Ram/");
                let is_distortion = shader.contains("GrabPass")
                    || (shader.contains("Disturb") && !shader.contains("VertexDisturb"));
                let base_slots: &[&str] = if is_ram {
                    &[
                        "_MainTex",
                        "_RamTex",
                        "_DisturbTex",
                        "_DissolveTex",
                        "_VertexDisturbTex",
                        "_VertexDisturbWeightTex",
                    ]
                } else if is_distortion {
                    &[]
                } else {
                    &["_MainTex"]
                };
                let mut slots: Vec<&str> = base_slots.to_vec();
                if export::spine::is_l2d_compositor(shader) {
                    for mask in [
                        "_DissolveTex",
                        "_DisturbTex",
                        "_DissolveTex_01",
                        "_DissolveTex_02",
                        // The disturb WEIGHT map (see `SceneRam::weight_*`). Same reasoning
                        // as the numbered dissolve pair: a material that does not bind it
                        // skips, so this is inert for every other family.
                        "_WeightTex",
                    ] {
                        if !slots.contains(&mask) {
                            slots.push(mask);
                        }
                    }
                }
                if story.is_some() {
                    for mask in [
                        "_DisturTex",
                        "_DisturbTex",
                        "_DissolveTex",
                        "_WeightTex",
                        "_MaskTex",
                    ] {
                        if !slots.contains(&mask) {
                            slots.push(mask);
                        }
                    }
                }
                for slot in &slots {
                    let Some((fid, pid)) = val
                        .get("m_SavedProperties")
                        .and_then(|sp| sp.get("m_TexEnvs"))
                        .and_then(|te| te.get(*slot))
                        .and_then(|m| m.get("m_Texture"))
                        .and_then(pptr_ids)
                    else {
                        continue;
                    };
                    if fid == 0 {
                        continue; // already in-bundle
                    }
                    if let Some(m) = story.as_deref_mut()
                        && pid != 0
                        && !fx_textures.has_texture(&sf.externals, fid, pid)
                    {
                        m.texture(&external_cab(&sf.externals, fid));
                    }
                    // Masks are DATA maps, not sprites: a dissolve/disturb texture is
                    // legitimately opaque and would be thrown out by the sprite
                    // opacity gate, so it takes the raw path like the Ram slots do.
                    let decoded = if is_ram
                        || matches!(
                            *slot,
                            "_DissolveTex"
                                | "_DisturbTex"
                                | "_DisturTex"
                                | "_DissolveTex_01"
                                | "_DissolveTex_02"
                                | "_WeightTex"
                                | "_MaskTex"
                        ) {
                        fx_textures.resolve_decode_ram(&sf.externals, fid, pid)
                    } else {
                        fx_textures.resolve_decode(&sf.externals, fid, pid)
                    };
                    if let Some(decoded) = decoded {
                        let mut synth = serde_json::json!({
                            "m_Name": decoded.name,
                            "m_Width": decoded.width,
                            "m_Height": decoded.height,
                            "_decodedRGBA": base64::engine::general_purpose::STANDARD.encode(&decoded.rgba),
                        });
                        if story.is_some()
                            && let Some(ts) = fx_textures.texture_settings(&sf.externals, fid, pid)
                        {
                            synth["m_TextureSettings"] = ts;
                        }
                        spine_objects.insert(pid, (28, synth));
                        val["m_SavedProperties"]["m_TexEnvs"][*slot]["m_Texture"] =
                            serde_json::json!({ "m_FileID": 0, "m_PathID": pid });
                    }
                }
                if let Some((fid, pid)) = val
                    .get("m_SavedProperties")
                    .and_then(|sp| sp.get("m_TexEnvs"))
                    .and_then(|te| te.get("_MainTex"))
                    .and_then(|m| m.get("m_Texture"))
                    .and_then(pptr_ids)
                    && fid != 0
                    && let Some(decoded) = fx_textures.resolve_decode_ram(&sf.externals, fid, pid)
                {
                    let mut synth = serde_json::json!({
                        "m_Name": decoded.name,
                        "m_Width": decoded.width,
                        "m_Height": decoded.height,
                        "_decodedRGBA": base64::engine::general_purpose::STANDARD.encode(&decoded.rgba),
                    });
                    if story.is_some()
                        && let Some(ts) = fx_textures.texture_settings(&sf.externals, fid, pid)
                    {
                        synth["m_TextureSettings"] = ts;
                    }
                    spine_objects.insert(pid, (28, synth));
                    val["m_SavedProperties"]["m_TexEnvs"]["_MainTex"]["m_Texture"] =
                        serde_json::json!({ "m_FileID": 0, "m_PathID": pid });
                    val["_meshExtResolved"] = serde_json::Value::Bool(true);
                }
            }
            if obj.class_id == 199
                && let Some(mats) = val.get("m_Materials").and_then(|m| m.as_array()).cloned()
            {
                for (i, mref) in mats.iter().enumerate() {
                    let Some((mfid, mpid)) = pptr_ids(mref) else {
                        continue;
                    };
                    if mfid == 0 {
                        continue; // material already in-bundle
                    }
                    let Some((mat_cab, mut mat_json, mat_ext_cabs)) =
                        fx_textures.resolve_material_ref(&sf.externals, mfid, mpid)
                    else {
                        if let Some(m) = story.as_deref_mut()
                            && mpid != 0
                        {
                            m.material(&external_cab(&sf.externals, mfid));
                        }
                        continue;
                    };
                    if story.is_some()
                        && let Some((sfid, spid)) = mat_json.get("m_Shader").and_then(pptr_ids)
                        && let Some(cab) = if sfid == 0 {
                            Some(&mat_cab)
                        } else {
                            mat_ext_cabs.get((sfid - 1) as usize)
                        }
                    {
                        mat_json["_ref"] = export::avg_effect::object_ref(&mat_cab, mpid).into();
                        mat_json["_shaderRef"] = export::avg_effect::object_ref(cab, spid).into();
                        if let Some(name) = shader_map.get(&(cab.clone(), spid)) {
                            mat_json["_shaderName"] = serde_json::Value::String(name.clone());
                        }
                    }
                    let main_ref = mat_json
                        .get("m_SavedProperties")
                        .and_then(|sp| sp.get("m_TexEnvs"))
                        .and_then(|te| te.get("_MainTex"))
                        .and_then(|m| m.get("m_Texture"))
                        .and_then(pptr_ids);
                    if let Some(m) = story.as_deref_mut()
                        && let Some((tfid, tpid)) = main_ref
                        && tpid != 0
                        && !fx_textures.has_material_texture(&mat_cab, &mat_ext_cabs, tfid, tpid)
                    {
                        let cab = if tfid == 0 {
                            mat_cab.clone()
                        } else {
                            mat_ext_cabs
                                .get((tfid - 1) as usize)
                                .cloned()
                                .unwrap_or_default()
                        };
                        m.texture(&cab);
                    }
                    // An additive program adds black as nothing, so the opacity gate does not apply.
                    let ungated =
                        export::avg_effect::external_main_ungated(story.is_some(), &mat_json);
                    // Resolve the material's own `_MainTex`, in the SAME FX bundle
                    // (`file_id==0`) or a FURTHER one it references (`file_id>0`).
                    if let Some((tfid, tpid)) = main_ref
                        && let Some(decoded) = if ungated {
                            fx_textures.material_texture_raw(&mat_cab, &mat_ext_cabs, tfid, tpid)
                        } else {
                            fx_textures.material_texture(&mat_cab, &mat_ext_cabs, tfid, tpid)
                        }
                    {
                        let mut synth = serde_json::json!({
                            "m_Name": decoded.name,
                            "m_Width": decoded.width,
                            "m_Height": decoded.height,
                            "_decodedRGBA": base64::engine::general_purpose::STANDARD.encode(&decoded.rgba),
                        });
                        if story.is_some()
                            && let Some(ts) = fx_textures.material_texture_settings(
                                &mat_cab,
                                &mat_ext_cabs,
                                tfid,
                                tpid,
                            )
                        {
                            synth["m_TextureSettings"] = ts;
                        }
                        spine_objects.insert(tpid, (28, synth));
                        mat_json["m_SavedProperties"]["m_TexEnvs"]["_MainTex"]["m_Texture"] =
                            serde_json::json!({ "m_FileID": 0, "m_PathID": tpid });
                    }
                    spine_objects.insert(mpid, (21, mat_json));
                    val["m_Materials"][i] = serde_json::json!({ "m_FileID": 0, "m_PathID": mpid });
                }
            }
            spine_objects.insert(obj.path_id, (obj.class_id, val));
        }
    }
    spine_objects
}

#[allow(clippy::too_many_arguments)]
fn process_bundle(
    file_path: &Path,
    input_dir: &Path,
    output_dir: &Path,
    extract_image: bool,
    extract_text: bool,
    extract_audio: bool,
    extract_spine: bool,
    extract_portrait: bool,
    merge_alpha: bool,
    mask_roots: &[String],
    shader_map: &export::shader_map::ShaderMap,
    fx_textures: &export::fx_textures::FxTextures,
) -> usize {
    if extract_spine {
        let subdir = file_path.strip_prefix(input_dir).unwrap_or(file_path);
        export::avg_effect::mark_client_bundle(output_dir, subdir, &[]);
    }
    let data = match std::fs::read(file_path) {
        Ok(d) => d,
        Err(e) => {
            // Counted: `cmd_extract` fails the run on it (see `export::failures`).
            export::failures::read_failed(file_path, &e);
            return 0;
        }
    };

    let bundle = match BundleFile::parse(data) {
        Ok(b) => b,
        Err(_) => {
            export::failures::parse_failed(file_path);
            return 0;
        }
    };

    if bundle.files.is_empty() {
        return 0;
    }

    // Derive subdirectory from bundle's relative path (e.g., "chararts/char_002_amiya")
    let bundle_subdir = file_path
        .strip_prefix(input_dir)
        .unwrap_or(file_path)
        .with_extension("");

    // Build resource map from .resS / .resource entries
    let mut resources = HashMap::new();
    for entry in &bundle.files {
        if is_resource_entry(&entry.path) {
            let filename = entry.path.rsplit('/').next().unwrap_or(&entry.path);
            resources.insert(filename.to_string(), entry.data.clone());
        }
    }

    let mut exported = 0;
    let is_enemy_spine_bundle =
        extract_spine && spine::detect_enemy_spine_bundle(&bundle_subdir, input_dir);
    let is_spine_bundle = (extract_spine && spine::detect_spine_bundle(&bundle_subdir, input_dir))
        || is_enemy_spine_bundle;
    let is_portrait_bundle =
        extract_portrait && portrait::detect_portrait_bundle(&bundle_subdir, input_dir);
    let needs_phase2 = extract_image || extract_text || extract_audio;

    // Phase 1: Spine extraction (only read spine-relevant class_ids).
    // Dynchars bundles also need the scene graph (Transform=4, MeshRenderer=23,
    // MeshFilter=33) to reach and place the standalone background layer.
    let is_dynchar_bundle =
        is_spine_bundle && spine::detect_dynchar_bundle(&bundle_subdir, input_dir);
    let spine_class_ids: &[i32] = if is_dynchar_bundle {
        DYNCHAR_SPINE_CLASS_IDS
    } else {
        SPINE_CLASS_IDS
    };
    let spine_claimed_pids: HashSet<i64> = if is_spine_bundle {
        let spine_objects = read_scene_objects(
            &bundle,
            spine_class_ids,
            shader_map,
            fx_textures,
            None,
            false,
        );

        let (spine_assets, claimed) = if is_enemy_spine_bundle {
            spine::collect_enemy_spine_assets(&spine_objects)
        } else {
            spine::collect_spine_assets(&spine_objects, &resources)
        };
        if !spine_assets.is_empty() {
            // Enemy pack bundles hold many enemies; each asset derives its own
            // directory from its skel name instead of the bundle name.
            let char_name =
                (!is_enemy_spine_bundle).then(|| spine::char_name_from_bundle(&bundle_subdir));
            let count = spine::export_spine_assets(
                &spine_assets,
                output_dir,
                char_name.as_deref(),
                &resources,
                &bundle_subdir.to_string_lossy(),
            );
            exported += count;
        }
        // Drop spine_objects before Phase 2 to free memory
        drop(spine_objects);
        claimed
    } else {
        HashSet::new()
    };

    // Rewritten on every run, so the orphan sweep keeps these files.
    if extract_spine && let Some(rel) = export::avg_effect::effect_rel_dir(&bundle_subdir) {
        let objects = read_scene_objects(
            &bundle,
            export::avg_effect::CLASS_IDS,
            shader_map,
            fx_textures,
            Some(&mut export::avg_effect::ExternalMisses::default()),
            true,
        );
        exported += export::avg_effect::export_effect(
            &objects,
            &resources,
            output_dir,
            &rel,
            export::avg_effect::Options::default(),
        )
        .files;
    } else if extract_spine && let Some(kind) = export::avg_effect::fx_kind_dir(&bundle_subdir) {
        export::avg_effect::mark_client_bundle(
            output_dir,
            &bundle_subdir,
            &container_paths(&bundle),
        );
        let objects = read_scene_objects(
            &bundle,
            export::avg_effect::CLASS_IDS,
            shader_map,
            fx_textures,
            Some(&mut export::avg_effect::ExternalMisses::default()),
            true,
        );
        exported += export::avg_effect::export_fx_roots(
            &objects,
            &resources,
            output_dir,
            &kind,
            export::avg_effect::Options::default(),
        )
        .iter()
        .map(|(_, s)| s.files)
        .sum::<usize>();
    }

    // Phase 1.5: Portrait extraction.
    //
    // Supports two layouts:
    //   - Unity Sprite (class 213) atlases — current hot-update bundles
    //     (`spritepack/char_portrait_*.ab`). Each Sprite references an RGB
    //     Texture2D (and optionally a separate alpha Texture2D) by path_id.
    //   - Legacy SpritePacker MonoBehaviour (class 114) with `_sprites` +
    //     `_atlas` — older `charportraits/portraits_hub.ab` style bundles.
    let portrait_claimed_pids: HashSet<i64> = if is_portrait_bundle {
        let mut all_objects: HashMap<i64, (i32, serde_json::Value)> = HashMap::new();

        for entry in &bundle.files {
            if is_resource_entry(&entry.path) {
                continue;
            }
            let sf = match SerializedFile::parse(entry.data.clone()) {
                Ok(sf) => sf,
                Err(_) => continue,
            };
            for obj in &sf.objects {
                // 114 = MonoBehaviour (legacy SpritePacker), 213 = Sprite, 28 = Texture2D
                if obj.class_id == 114 || obj.class_id == 213 || obj.class_id == 28 {
                    let val = match read_object(&sf, obj) {
                        Ok(v) => v,
                        Err(_) => continue,
                    };
                    all_objects.insert(obj.path_id, (obj.class_id, val));
                }
            }
        }

        let mut claimed = HashSet::new();

        // Preferred path: Unity Sprite (class 213) objects.
        let mut sprites = Vec::new();
        for (pid, (class_id, val)) in &all_objects {
            if *class_id == 213
                && let Some(sprite) = portrait::parse_sprite(val)
            {
                claimed.insert(*pid);
                claimed.insert(sprite.texture_pid);
                if sprite.alpha_pid != 0 {
                    claimed.insert(sprite.alpha_pid);
                }
                sprites.push(sprite);
            }
        }

        // Fallback / additional path: legacy SpritePacker MonoBehaviours.
        let mut packers = Vec::new();
        for (pid, (class_id, val)) in &all_objects {
            if *class_id == 114
                && let Some(packer) = portrait::parse_sprite_packer(val)
            {
                claimed.insert(*pid);
                claimed.insert(packer.texture_pid);
                if packer.alpha_pid != 0 {
                    claimed.insert(packer.alpha_pid);
                }
                packers.push(packer);
            }
        }

        if !sprites.is_empty() || !packers.is_empty() {
            // Decode every Texture2D claimed by either path. Also decode all
            // Texture2Ds so the `{name}a` alpha-fallback lookup can resolve
            // alpha atlases that aren't referenced by explicit path_id.
            let mut decoded: HashMap<i64, export::texture::DecodedTexture> = HashMap::new();
            for (pid, (class_id, val)) in &all_objects {
                if *class_id == 28 {
                    match decode_texture_object(val, &resources) {
                        Ok(Some(tex)) => {
                            decoded.insert(*pid, tex);
                        }
                        Ok(None) => {}
                        Err(e) => eprintln!("  error decoding portrait texture: {e}"),
                    }
                }
            }

            let dir = output_dir.join("portraits");
            std::fs::create_dir_all(&dir).ok();
            if !sprites.is_empty() {
                exported += portrait::extract_sprites(&sprites, &decoded, &dir);
            }
            if !packers.is_empty() {
                exported += portrait::extract_portraits(&packers, &decoded, &dir);
            }

            // Claim every Texture2D we decoded so Phase 2 doesn't also emit
            // them as raw atlas dumps.
            for pid in decoded.keys() {
                claimed.insert(*pid);
            }
        }

        drop(all_objects);
        claimed
    } else {
        HashSet::new()
    };

    // Combine claimed path_ids from spine + portrait phases
    let claimed_pids: HashSet<i64> = spine_claimed_pids
        .iter()
        .chain(portrait_claimed_pids.iter())
        .copied()
        .collect();

    // Phase 2: Normal per-object export (skip claimed assets by path_id)
    if needs_phase2 {
        // Buffer decoded textures for alpha merging
        let mut decoded_textures: HashMap<String, export::texture::DecodedTexture> = HashMap::new();

        // Voice bundles are resolved by exact path (VoiceAsset → file path), so
        // co-packed clips must land at their real per-operator path from the
        // container map. SFX resolve by stem, so they stay under the bundle name.
        let is_voice_bundle = bundle_subdir.components().any(|c| {
            c.as_os_str()
                .to_str()
                .is_some_and(|s| s == "voice" || s.starts_with("voice_"))
        });

        // Opaque `anon/<hash>` bundles carry no meaningful path in their
        // filename, so textures would otherwise land under `textures/anon/<hash>/`.
        // Recover a friendly directory from each asset's container address
        // (e.g. `dyn/mouse/glow` -> `mouse`). Named bundles already encode their
        // path and are left untouched.
        let bundle_is_anon = bundle_subdir.starts_with("anon");
        // Per-texture output subdir (relative to `textures/`), keyed by m_Name.
        // Only populated for anon bundles; absent entries fall back to bundle_subdir.
        let mut tex_dirs: HashMap<String, PathBuf> = HashMap::new();
        // `Texture2D` path ID -> `m_Name`, so the AVG character hub's
        // per-sprite `alphaTex` references can be turned into name pairs.
        let mut tex_pid_names: HashMap<i64, String> = HashMap::new();

        for entry in &bundle.files {
            if is_resource_entry(&entry.path) {
                continue;
            }

            let sf = match SerializedFile::parse(entry.data.clone()) {
                Ok(sf) => sf,
                Err(_) => continue,
            };

            let has_audio = extract_audio && sf.objects.iter().any(|o| o.class_id == 83);
            // The AssetBundle container map disambiguates co-packed audio and
            // recovers friendly directories for opaque anon texture bundles.
            // Only built when one of those consumers needs it.
            let container_dirs = if has_audio || (extract_image && bundle_is_anon) {
                build_container_dirs(&sf)
            } else {
                HashMap::new()
            };

            // An anon bundle usually represents a single addressable (e.g. the
            // prefab `dyn/mouse/pc_mouse_mgr`); its leaf textures/sprites aren't
            // individually registered in m_Container. Mirror AssetStudio by
            // propagating that lone container directory to every co-packed
            // texture — but only when the bundle maps to exactly one directory,
            // so ambiguous multi-asset bundles fall back to the hashed name.
            let anon_dir: Option<PathBuf> = if bundle_is_anon {
                let dirs: std::collections::HashSet<&PathBuf> = container_dirs.values().collect();
                (dirs.len() == 1)
                    .then(|| dirs.into_iter().next().cloned())
                    .flatten()
            } else {
                None
            };

            // Audio pass: export AudioClips, disambiguating shared bundles via
            // the AssetBundle container map.
            if has_audio {
                let audio: Vec<(i64, serde_json::Value)> = sf
                    .objects
                    .iter()
                    .filter(|o| o.class_id == 83 && !claimed_pids.contains(&o.path_id))
                    .filter_map(|o| read_object(&sf, o).ok().map(|v| (o.path_id, v)))
                    .collect();

                // Count output filenames to detect intra-bundle m_Name collisions.
                let mut name_counts: HashMap<&str, u32> = HashMap::new();
                for (_, v) in &audio {
                    *name_counts
                        .entry(v["m_Name"].as_str().unwrap_or("unnamed"))
                        .or_default() += 1;
                }

                for (pid, val) in &audio {
                    let name = val["m_Name"].as_str().unwrap_or("unnamed");
                    let collides = name_counts.get(name).copied().unwrap_or(0) > 1;
                    // Use the container path when co-packed (collision) or in a
                    // voice bundle; for per-character voice bundles the container
                    // dir equals bundle_subdir, so this is a no-op there.
                    let dir = match container_dirs.get(pid) {
                        Some(cdir) if collides || is_voice_bundle => {
                            output_dir.join("audio").join(cdir)
                        }
                        _ => output_dir.join("audio").join(&bundle_subdir),
                    };
                    std::fs::create_dir_all(&dir).ok();
                    match export_audio(val, &dir, &resources) {
                        Ok(()) => exported += 1,
                        Err(e) => eprintln!("  error exporting {name}: {e}"),
                    }
                }
            }

            // Texture/text pass.
            for obj in &sf.objects {
                // Skip assets claimed by spine/portrait extraction
                if !claimed_pids.is_empty() && claimed_pids.contains(&obj.path_id) {
                    continue;
                }

                // Only deserialize objects we'll actually export
                match obj.class_id {
                    28 if extract_image => {}
                    49 if extract_text => {}
                    _ => continue,
                }

                let val = match read_object(&sf, obj) {
                    Ok(v) => v,
                    Err(_) => continue,
                };

                let name = val["m_Name"].as_str().unwrap_or("unnamed");

                match obj.class_id {
                    28 => {
                        // Buffer textures instead of saving immediately
                        match decode_texture_object(&val, &resources) {
                            Ok(Some(tex)) => {
                                // For opaque anon bundles, route each texture to
                                // its container directory (e.g. `dyn/mouse/glow`
                                // -> `mouse`) instead of the hashed bundle name,
                                // preferring a per-asset entry and falling back
                                // to the bundle's single addressable directory.
                                if let Some(cdir) = container_dirs
                                    .get(&obj.path_id)
                                    .cloned()
                                    .or_else(|| anon_dir.clone())
                                {
                                    tex_dirs.insert(tex.name.clone(), cdir);
                                }
                                tex_pid_names.insert(obj.path_id, tex.name.clone());
                                decoded_textures.insert(tex.name.clone(), tex);
                            }
                            Ok(None) => {}
                            Err(e) => eprintln!("  error decoding {name}: {e}"),
                        }
                    }
                    49 => {
                        let dir = output_dir.join("text").join(&bundle_subdir);
                        std::fs::create_dir_all(&dir).ok();
                        match export_text_asset(&val, &dir, None) {
                            Ok(()) => exported += 1,
                            Err(e) => eprintln!("  error exporting {name}: {e}"),
                        }
                    }
                    _ => unreachable!(),
                }
            }
        }

        // Export buffered textures (with or without alpha merging).
        if !decoded_textures.is_empty() {
            // Group textures by their resolved output subdir. Named bundles yield
            // a single group (`bundle_subdir`), preserving prior behavior; anon
            // bundles split assets into their container directories. Alpha pairs
            // share a container, so grouping keeps `foo`/`foo[alpha]` together.
            let mut groups: HashMap<PathBuf, HashMap<String, export::texture::DecodedTexture>> =
                HashMap::new();
            for (name, tex) in decoded_textures {
                let sub = tex_dirs
                    .get(&name)
                    .cloned()
                    .unwrap_or_else(|| bundle_subdir.clone());
                groups.entry(sub).or_default().insert(name, tex);
            }

            // Unsquash stage mappreview thumbnails: Arknights packs these as
            // 512×512 squares of 16:9 renders.
            let is_mappreview = stage_preview::detect_mappreview_bundle(&bundle_subdir);

            // An AVG character's faces take their alpha from the hub's
            // per-sprite `alphaTex`, which does not follow the `foo[alpha]`
            // names; every other texture family keeps the name rule alone.
            let alpha_pairs = if merge_alpha && avg_hub::is_avg_character_bundle(&bundle_subdir) {
                avg_hub::alpha_pairs_from_bundle(&bundle, &tex_pid_names)
            } else {
                HashMap::new()
            };

            for (sub, mut texs) in groups {
                let dir = output_dir.join("textures").join(&sub);
                std::fs::create_dir_all(&dir).ok();

                if is_mappreview {
                    for tex in texs.values_mut() {
                        stage_preview::unsquash_mappreview_texture(tex);
                    }
                }

                if alpha_merge::mask_root_covers(mask_roots, &sub) {
                    exported += alpha_merge::export_alpha_masks(&texs, &dir, &alpha_pairs);
                }

                if merge_alpha {
                    exported += alpha_merge::merge_and_export_paired(texs, &dir, &alpha_pairs);
                } else {
                    for tex in texs.values() {
                        match save_decoded_texture(tex, &dir) {
                            Ok(()) => exported += 1,
                            Err(e) => eprintln!("  error saving {}: {e}", tex.name),
                        }
                    }
                }
            }
        }
    }

    // The sprite hub: where a face patch sits on its body. A first-class
    // output of the texture pass, rewritten on every extract so the orphan
    // sweep never reaps it, and the only thing under
    // `textures/avg/characters/<folder>/` that is not a PNG.
    if extract_image
        && avg_hub::is_avg_character_bundle(&bundle_subdir)
        && let Some(hub) = avg_hub::hub_from_bundle(&bundle)
    {
        let dir = output_dir.join("textures").join(&bundle_subdir);
        match avg_hub::write_hub_json(&dir, &hub) {
            Ok(()) => exported += 1,
            Err(e) => eprintln!(
                "  error writing hub.json for {}: {e}",
                bundle_subdir.display()
            ),
        }
    }

    // The image sprites: a plate's own rect, pixels-per-unit and pivot. Same
    // deal as the hub, for the story's background and CG trees, because an
    // absent `screenadapt` sizes a plate at its OWN PPU and the PNG alone does
    // not carry it.
    if extract_image && avg_sprites::is_avg_image_bundle(&bundle_subdir) {
        let sprites = avg_sprites::sprites_from_bundle(&bundle);
        if !sprites.is_empty() {
            let dir = output_dir.join("textures").join(&bundle_subdir);
            match avg_sprites::write_sprites_json(&dir, &sprites) {
                Ok(()) => exported += 1,
                Err(e) => eprintln!(
                    "  error writing sprites.json for {}: {e}",
                    bundle_subdir.display()
                ),
            }
        }
    }

    exported
}

fn cmd_list(args: &cli::ListArgs) {
    let data = match std::fs::read(&args.input) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("error reading {}: {e}", args.input.display());
            std::process::exit(1);
        }
    };

    let bundle = match BundleFile::parse(data) {
        Ok(b) => b,
        Err(e) => {
            eprintln!("error parsing bundle: {e}");
            std::process::exit(1);
        }
    };

    println!("Bundle: {} file(s)", bundle.files.len());

    for (i, entry) in bundle.files.iter().enumerate() {
        println!(
            "\n--- File {i}: {} ({} bytes) ---",
            entry.path,
            entry.data.len()
        );

        if is_resource_entry(&entry.path) {
            println!("  (resource data)");
            continue;
        }

        let sf = match SerializedFile::parse(entry.data.clone()) {
            Ok(sf) => sf,
            Err(e) => {
                println!("  (parse error: {e})");
                continue;
            }
        };

        println!(
            "  Unity {}, platform {}, {} objects",
            sf.unity_version,
            sf.target_platform,
            sf.objects.len()
        );

        if std::env::var("ANIM_DEBUG").is_ok() {
            debug_anim(&sf);
            continue;
        }

        for obj in &sf.objects {
            let class_name = class_id_name(obj.class_id);
            let name = match read_object(&sf, obj) {
                Ok(val) => val["m_Name"].as_str().unwrap_or("").to_string(),
                Err(_) => String::new(),
            };

            println!(
                "  [{:>4}] {:<20} path_id={:<12} size={:>8}  {}",
                obj.class_id, class_name, obj.path_id, obj.byte_size, name
            );
        }
    }
}

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in bytes {
        crc ^= b as u32;
        for _ in 0..8 {
            if crc & 1 != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

fn get_pid(v: &serde_json::Value) -> Option<i64> {
    v.get("m_PathID").and_then(serde_json::Value::as_i64)
}

fn debug_anim(sf: &SerializedFile) {
    use std::collections::HashMap;
    // pid -> (class_id, value)
    let mut objs: HashMap<i64, (i32, serde_json::Value)> = HashMap::new();
    for obj in &sf.objects {
        if let Ok(v) = read_object(sf, obj) {
            objs.insert(obj.path_id, (obj.class_id, v));
        }
    }

    // GameObject pid -> name
    let mut go_name: HashMap<i64, String> = HashMap::new();
    // Transform pid -> (go pid, father transform pid)
    let mut tr_go: HashMap<i64, i64> = HashMap::new();
    let mut tr_father: HashMap<i64, i64> = HashMap::new();
    let mut go_to_tr: HashMap<i64, i64> = HashMap::new();
    // GameObject pid -> m_IsActive
    let mut go_active: HashMap<i64, bool> = HashMap::new();
    // GameObject pid -> set of class ids of its components (we care about 23,198,199,137)
    let mut go_has_mesh: HashMap<i64, bool> = HashMap::new();
    let mut go_has_ps: HashMap<i64, bool> = HashMap::new();

    for (pid, (cid, v)) in &objs {
        match cid {
            1 => {
                go_name.insert(
                    *pid,
                    v.get("m_Name")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string(),
                );
                go_active.insert(
                    *pid,
                    v.get("m_IsActive")
                        .and_then(serde_json::Value::as_bool)
                        .unwrap_or(true),
                );
            }
            4 | 224 => {
                if let Some(go) = v.get("m_GameObject").and_then(get_pid) {
                    tr_go.insert(*pid, go);
                    go_to_tr.insert(go, *pid);
                }
                if let Some(f) = v.get("m_Father").and_then(get_pid) {
                    tr_father.insert(*pid, f);
                }
            }
            23 => {
                if let Some(go) = v.get("m_GameObject").and_then(get_pid) {
                    go_has_mesh.insert(go, true);
                }
            }
            198 | 199 => {
                if let Some(go) = v.get("m_GameObject").and_then(get_pid) {
                    go_has_ps.insert(go, true);
                }
            }
            _ => {}
        }
    }

    // Build transform path -> go pid via CRC32 of slash-joined names.
    // path for a transform = join(root..self) of go names.
    fn tr_path(
        tr: i64,
        tr_go: &HashMap<i64, i64>,
        tr_father: &HashMap<i64, i64>,
        go_name: &HashMap<i64, String>,
    ) -> String {
        let mut chain: Vec<String> = Vec::new();
        let mut cur = tr;
        let mut guard = 0;
        loop {
            guard += 1;
            if guard > 100 {
                break;
            }
            let go = match tr_go.get(&cur) {
                Some(g) => *g,
                None => break,
            };
            let nm = go_name.get(&go).cloned().unwrap_or_default();
            chain.push(nm);
            match tr_father.get(&cur) {
                Some(f) if *f != 0 && tr_go.contains_key(f) => cur = *f,
                _ => break,
            }
        }
        chain.reverse();
        chain.join("/")
    }

    // Register every ancestor-relative subpath so we match whatever root Unity
    // hashed against. Also path=0 (empty string) -> the animator/root GO.
    let mut hash_to_go: HashMap<u32, i64> = HashMap::new();
    let mut hash_to_path: HashMap<u32, String> = HashMap::new();
    for tr in tr_go.keys() {
        // build full name chain root..self
        let mut chain: Vec<String> = Vec::new();
        let mut cur = *tr;
        let mut guard = 0;
        loop {
            guard += 1;
            if guard > 100 {
                break;
            }
            let go = match tr_go.get(&cur) {
                Some(g) => *g,
                None => break,
            };
            chain.push(go_name.get(&go).cloned().unwrap_or_default());
            match tr_father.get(&cur) {
                Some(f) if *f != 0 && tr_go.contains_key(f) => cur = *f,
                _ => break,
            }
        }
        chain.reverse();
        // for each start index, subpath = chain[start..].join("/")
        for start in 0..chain.len() {
            let p = chain[start..].join("/");
            let h = crc32(p.as_bytes());
            hash_to_go.entry(h).or_insert(tr_go[tr]);
            hash_to_path.entry(h).or_insert(p);
        }
    }
    // path=0 => root GO(s): transforms whose father is not a known transform.
    for (tr, go) in &tr_go {
        let is_root = tr_father
            .get(tr)
            .is_none_or(|f| *f == 0 || !tr_go.contains_key(f));
        if is_root {
            hash_to_go.entry(0).or_insert(*go);
            hash_to_path.entry(0).or_insert(String::from("<root>"));
        }
    }
    let _ = &tr_path;

    let total_mesh_quads = go_has_mesh.len();
    let total_ps = go_has_ps.len();
    println!(
        "  === ANIM DEBUG ===  mesh-quad GOs={total_mesh_quads}  particle GOs={total_ps}  GOs total={}",
        go_name.len()
    );
    let inactive: Vec<&String> = go_active
        .iter()
        .filter(|(_, a)| !**a)
        .filter_map(|(g, _)| go_name.get(g))
        .collect();
    println!(
        "  GameObjects starting m_IsActive=false: {} -> {:?}",
        inactive.len(),
        inactive
    );

    for (pid, (cid, v)) in &objs {
        if *cid != 74 {
            continue;
        }
        let name = v.get("m_Name").and_then(|x| x.as_str()).unwrap_or("");
        // legacy curves
        let legacy_pos = v
            .get("m_PositionCurves")
            .and_then(|x| x.as_array())
            .map_or(0, |a| a.len());
        let legacy_rot = v
            .get("m_RotationCurves")
            .and_then(|x| x.as_array())
            .map_or(0, |a| a.len());
        let legacy_euler = v
            .get("m_EulerCurves")
            .and_then(|x| x.as_array())
            .map_or(0, |a| a.len());
        let legacy_scale = v
            .get("m_ScaleCurves")
            .and_then(|x| x.as_array())
            .map_or(0, |a| a.len());
        let legacy_float = v
            .get("m_FloatCurves")
            .and_then(|x| x.as_array())
            .map_or(0, |a| a.len());
        let legacy_pptr = v
            .get("m_PPtrCurves")
            .and_then(|x| x.as_array())
            .map_or(0, |a| a.len());

        // optimized muscle clip
        let muscle = v.get("m_MuscleClip");
        let clip = muscle
            .and_then(|m| m.get("m_Clip"))
            .and_then(|c| c.get("data"));
        let streamed = clip
            .and_then(|c| c.get("m_StreamedClip"))
            .and_then(|s| s.get("data"))
            .and_then(|d| d.as_array())
            .map_or(0, |a| a.len());
        let dense = clip.and_then(|c| c.get("m_DenseClip"));
        let dense_count = dense
            .and_then(|d| d.get("m_CurveCount"))
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(0);
        let const_clip = clip
            .and_then(|c| c.get("m_ConstantClip"))
            .and_then(|s| s.get("data"))
            .and_then(|d| d.as_array())
            .map_or(0, |a| a.len());
        let has_muscle = muscle.is_some();

        println!("\n  CLIP '{name}' pid={pid}");
        println!(
            "    legacy: pos={legacy_pos} rot={legacy_rot} euler={legacy_euler} scale={legacy_scale} float={legacy_float} pptr={legacy_pptr}"
        );
        println!(
            "    optimized: has_muscle={has_muscle} streamedData={streamed} denseCurveCount={dense_count} constData={const_clip}"
        );
        if std::env::var("ANIM_KEYS").is_ok() {
            if let Some(c) = clip {
                println!(
                    "    m_Clip keys: {:?}",
                    c.as_object().map(|o| o.keys().cloned().collect::<Vec<_>>())
                );
                if let Some(sc) = c.get("m_StreamedClip") {
                    println!(
                        "      streamed keys: {:?} dataLen={:?}",
                        sc.as_object()
                            .map(|o| o.keys().cloned().collect::<Vec<_>>()),
                        sc.get("data").and_then(|d| d.as_array()).map(|a| a.len())
                    );
                }
                if let Some(dc) = c.get("m_DenseClip") {
                    println!("      dense: {dc}");
                }
                if let Some(cc) = c.get("m_ConstantClip") {
                    println!(
                        "      constant keys: {:?} dataLen={:?}",
                        cc.as_object()
                            .map(|o| o.keys().cloned().collect::<Vec<_>>()),
                        cc.get("data").and_then(|d| d.as_array()).map(|a| a.len())
                    );
                }
            }
            if let Some(m) = muscle {
                let refpose = m
                    .get("m_ValueArrayReferencePose")
                    .and_then(|x| x.as_array())
                    .map_or(0, |a| a.len());
                let idxarr = m
                    .get("m_IndexArray")
                    .and_then(|x| x.as_array())
                    .map_or(0, |a| a.len());
                let data = clip.and_then(|c| c.get("data"));
                let data_kind = match data {
                    Some(serde_json::Value::String(s)) => format!("string/blob len~{}", s.len()),
                    Some(serde_json::Value::Array(a)) => format!("array len {}", a.len()),
                    Some(o) => format!(
                        "obj keys {:?}",
                        o.as_object().map(|m| m.keys().cloned().collect::<Vec<_>>())
                    ),
                    None => "none".into(),
                };
                println!("    m_Clip.data={data_kind}  refPoseLen={refpose} indexArrLen={idxarr}");
            }
        }

        // generic bindings
        let gb = v
            .get("m_ClipBindingConstant")
            .and_then(|b| b.get("genericBindings"))
            .and_then(|x| x.as_array());
        let Some(gb) = gb else {
            println!("    no genericBindings");
            continue;
        };
        if let Some(first) = gb.first() {
            println!(
                "    binding keys: {:?}",
                first
                    .as_object()
                    .map(|o| o.keys().cloned().collect::<Vec<_>>())
            );
        }
        // tally by (typeID, customType); collect attribute hashes for transforms
        let mut tally: HashMap<(i64, i64), usize> = HashMap::new();
        let mut transform_targets: HashMap<i64, usize> = HashMap::new(); // go pid -> curve count
        let mut attr_counts: HashMap<i64, usize> = HashMap::new();
        let mut tr_unresolved = 0;
        for b in gb {
            let type_id = b
                .get("typeID")
                .or_else(|| b.get("classID"))
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(-1);
            let custom = b
                .get("customType")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(-1);
            let attr = b
                .get("attribute")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(-1);
            let path = b
                .get("path")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(-1);
            *tally.entry((type_id, custom)).or_default() += 1;
            if type_id == 4 {
                *attr_counts.entry(attr).or_default() += 1;
                if let Some(go) = hash_to_go.get(&(path as u32)) {
                    *transform_targets.entry(*go).or_default() += 1;
                } else {
                    tr_unresolved += 1;
                }
            }
        }
        if tr_unresolved > 0 {
            println!("    transform bindings UNRESOLVED path-hash: {tr_unresolved}");
        }
        let mut tally_v: Vec<_> = tally.into_iter().collect();
        tally_v.sort();
        println!("    binding tally (typeID,customType)->count: {tally_v:?}");
        if !attr_counts.is_empty() {
            let mut av: Vec<_> = attr_counts.into_iter().collect();
            av.sort();
            println!("    transform attribute-hash counts: {av:?}");
        }
        if !transform_targets.is_empty() {
            let mut resolved_mesh = 0;
            let mut resolved_ps = 0;
            let mut samples: Vec<String> = Vec::new();
            for (go, cnt) in &transform_targets {
                if go_has_mesh.contains_key(go) {
                    resolved_mesh += 1;
                }
                if go_has_ps.contains_key(go) {
                    resolved_ps += 1;
                }
                if samples.len() < 8 {
                    let kind = if go_has_mesh.contains_key(go) {
                        "MESH"
                    } else if go_has_ps.contains_key(go) {
                        "PS"
                    } else {
                        "other"
                    };
                    samples.push(format!(
                        "{}[{kind}]x{cnt}",
                        go_name.get(go).cloned().unwrap_or_default()
                    ));
                }
            }
            println!(
                "    transform-target GOs: {} (mesh={resolved_mesh} ps={resolved_ps}) samples={samples:?}",
                transform_targets.len()
            );
        }
    }
}

const fn class_id_name(id: i32) -> &'static str {
    match id {
        1 => "GameObject",
        4 => "Transform",
        21 => "Material",
        23 => "MeshRenderer",
        28 => "Texture2D",
        33 => "MeshFilter",
        43 => "Mesh",
        48 => "Shader",
        49 => "TextAsset",
        54 => "Rigidbody2D",
        65 => "BoxCollider2D",
        74 => "AnimationClip",
        83 => "AudioClip",
        91 => "AnimatorController",
        95 => "Animator",
        114 => "MonoBehaviour",
        115 => "MonoScript",
        128 => "Font",
        142 => "AssetBundle",
        150 => "PreloadData",
        152 => "MovieTexture",
        156 => "TerrainData",
        184 => "AudioMixerGroup",
        186 => "AudioMixer",
        198 => "ParticleSystem",
        199 => "ParticleSystemRenderer",
        213 => "Sprite",
        224 => "RectTransform",
        225 => "CanvasGroup",
        226 => "Canvas",
        228 => "CanvasRenderer",
        258 => "TextMeshPro",
        _ => "Unknown",
    }
}
