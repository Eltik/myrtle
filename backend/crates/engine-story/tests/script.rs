#![allow(clippy::unwrap_used, clippy::expect_used, clippy::disallowed_methods)]

use myrtle_engine_story::script::{RefKind, walk_refs};
use myrtle_engine_story::{StoryAssetIndex, StoryCommand};

fn raw_cmd(kind: &str, args: &[(&str, &str)]) -> StoryCommand {
    StoryCommand {
        kind: kind.to_owned(),
        args: args
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect(),
        text: None,
        line: 0,
    }
}

/// Every key `walk_refs` reads, spelled as the EN corpus spells it (raw-case
/// census, all uses), with what it must collect. `dialogHead` is 1,653 of 1,653.
#[test]
fn walk_refs_reads_each_key_in_its_corpus_case_and_skips_keys_the_client_never_reads() {
    let collects: &[(&str, &str, Option<RefKind>)] = &[
        ("background", "image", Some(RefKind::Background)),
        ("largebg", "imagegroup", Some(RefKind::Background)),
        ("gridbg", "imagegroup", Some(RefKind::Background)),
        ("verticalbg", "imagegroup", Some(RefKind::Background)),
        ("largebg", "cggroup", Some(RefKind::Background)),
        ("image", "image", Some(RefKind::Image)),
        ("showitem", "image", Some(RefKind::Image)),
        ("cgitem", "image", Some(RefKind::Image)),
        ("blocker", "image", Some(RefKind::Image)),
        ("popupdialog", "dialogHead", Some(RefKind::Avatar)),
        ("playmusic", "key", Some(RefKind::Music)),
        ("playmusic", "intro", Some(RefKind::Music)),
        ("playsound", "key", Some(RefKind::Sound)),
        ("character", "name", Some(RefKind::Character)),
        ("character", "name2", Some(RefKind::Character)),
        ("charslot", "name", Some(RefKind::Character)),
        ("imagetween", "image", None),
        ("backgroundtween", "image", None),
        ("imagerotate", "image", None),
        ("largebg", "image", None),
        ("popupdialog", "dialoghead", None),
    ];
    let index = StoryAssetIndex::default();
    for (kind, key, want) in collects {
        let mut got = Vec::new();
        walk_refs(&[raw_cmd(kind, &[(key, "x")])], &index, |k, n| {
            got.push((k, n.to_owned()));
        });
        let want: Vec<(RefKind, String)> = want.iter().map(|k| (*k, "x".to_owned())).collect();
        assert_eq!(got, want, "{kind} {key}");
    }
}

use myrtle_engine_story::script::{
    KEY_CASE_EXACT, ScriptError, StoryScript, load_script, load_synopsis, parse_story,
    resolve_refs, script_facts,
};
use myrtle_gamedata_raw::{DirSource, TableSource};
use tempfile::TempDir;

fn tree(files: &[(&str, &str)]) -> (TempDir, DirSource) {
    let dir = tempfile::tempdir().unwrap();
    for (rel, text) in files {
        let path = dir.path().join("gamedata/story").join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
    let src = DirSource {
        root: dir.path().to_path_buf(),
    };
    (dir, src)
}

#[test]
fn script_probe_prefers_primary_and_accepts_swapped() {
    let (_d, src) = tree(&[
        ("act/x/a.txt.txt", "A summary line.\n"),
        ("[uc]info/act/x/a.txt.txt", "[Dialog]\n"),
        ("act/x/b.txt.txt", "[HEADER] primary\n"),
        ("[uc]info/act/x/b.txt.txt", "[HEADER] info\n"),
        ("act/x/c.txt.txt", "Only prose.\n"),
    ]);
    assert_eq!(load_script(&src, "act/x/a").unwrap(), "[Dialog]\n");
    assert_eq!(load_script(&src, "act/x/b").unwrap(), "[HEADER] primary\n");
    assert!(matches!(
        load_script(&src, "act/x/c"),
        Err(ScriptError::NotAScript { .. })
    ));
    assert!(matches!(
        load_script(&src, "act/x/nope"),
        Err(ScriptError::Missing { .. })
    ));
}

#[test]
fn a_script_that_is_not_utf8_reads_lossily() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("gamedata/story/act/x/a.txt.txt");
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, b"[Dialog]\n\xff\n").unwrap();
    let src = DirSource {
        root: dir.path().to_path_buf(),
    };
    assert!(
        load_script(&src, "act/x/a")
            .unwrap()
            .starts_with("[Dialog]")
    );
}

#[test]
fn synopsis_probe_reads_uc_info_and_passes_over_a_script() {
    let (_d, src) = tree(&[
        ("act/x/a.txt.txt", "[Dialog]\n"),
        (
            "[uc]info/act/x/a.txt.txt",
            "\u{feff}First paragraph.\r\nSecond.\r\n",
        ),
        ("act/x/b.txt.txt", "Swapped summary.\n"),
        ("[uc]info/act/x/b.txt.txt", "[HEADER] x\n"),
        ("act/x/c.txt.txt", "[Dialog]\n"),
        ("[uc]info/act/x/c.txt.txt", "  \n"),
    ]);
    assert_eq!(
        load_synopsis(&src, "info/act/x/a").as_deref(),
        Some("First paragraph.\nSecond.")
    );
    assert_eq!(
        load_synopsis(&src, "info/act/x/b").as_deref(),
        Some("Swapped summary.")
    );
    assert_eq!(load_synopsis(&src, "info/act/x/c"), None);
    assert_eq!(load_synopsis(&src, "info/act/x/nope"), None);
    assert_eq!(load_synopsis(&src, ""), None);
}

#[test]
fn script_facts_list_distinct_names_in_first_appearance_order() {
    let (_d, src) = tree(&[(
        "act/x/a.txt.txt",
        concat!(
            "[Background(image=\"bg_two\")]\n",
            "[charslot(slot=\"l\", name=\"avg_1_a_1#03$1\")]\n",
            "[Image(image=\"cg_one\")]\n",
            "[Background(image=\"bg_two\")]\n",
            "[charslot(slot=\"l\", name=\"avg_1_a_1#11$2\")]\n",
            "[character(name=\"char_002_amiya_1\")]\n",
            "[largebg(imagegroup=\"bg_p1/bg_p2\")]\n",
            "[Video(id=\"v\")]\n",
        ),
    )]);
    let facts = script_facts(&src, "act/x/a", &StoryAssetIndex::default()).unwrap();
    assert_eq!(facts.backgrounds, ["bg_two", "bg_p1", "bg_p2"]);
    assert_eq!(facts.images, ["cg_one"]);
    assert_eq!(facts.first_background(), Some("bg_two"));
    assert!(facts.has_video);
    let bases: Vec<&str> = facts.sprites.iter().map(|s| s.base.as_str()).collect();
    assert_eq!(bases, ["avg_1_a_1", "char_002_amiya_1"]);
    assert_eq!(facts.sprites[0].faces, ["3", "11"]);
    assert_eq!(facts.sprites[1].faces, ["1"]);
    assert!(script_facts(&src, "act/x/none", &StoryAssetIndex::default()).is_none());
}

#[test]
fn parse_story_collects_only_referenced_and_resolved_assets() {
    let index = StoryAssetIndex::default();
    let s = parse_story(
        "id",
        "Name",
        "grp",
        "[Background(image=\"bg_x\")]\n[name=\"A\"] one two\n[PlayMusic(key=\"$m\")]\n",
        &index,
    );
    assert_eq!(s.commands.len(), 3);
    assert_eq!(s.word_count, 2);
    assert!(s.assets.backgrounds.is_empty());
    assert!(s.assets.music.is_empty());
    let refs = resolve_refs(&s.commands, &index);
    assert_eq!(refs.backgrounds.get("bg_x"), Some(&None));
    assert_eq!(refs.music.get("$m"), Some(&None));
}

#[test]
fn an_interlude_that_names_no_sprite_is_an_image() {
    let dir = tempfile::tempdir().unwrap();
    for rel in [
        "textures/avg/imgs/x/cg_panel.png",
        "textures/avg/characters/avg_a_1/avg_a_1.png",
        "audio/audio/sound_beta_2/music/m_intro.ogg",
        "audio/audio/sound_beta_2/music/m_loop.ogg",
    ] {
        let path = dir.path().join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"").unwrap();
    }
    let src = DirSource {
        root: dir.path().to_path_buf(),
    };
    let index = StoryAssetIndex::build(&src, &src, &|tree| {
        DirSource {
            root: src.root.join(tree),
        }
        .list_assets()
        .unwrap_or_default()
    })
    .unwrap();
    let s = parse_story(
        "id",
        "Name",
        "grp",
        "[interlude(name=\"cg_panel\")]\n[interlude(name=\"avg_a_1\")]\n[PlayMusic(intro=\"m_intro\", key=\"m_loop\")]\n",
        &index,
    );
    assert!(s.assets.images.contains_key("cg_panel"));
    assert!(!s.assets.characters.contains_key("cg_panel"));
    assert!(s.assets.characters.contains_key("avg_a_1"));
    let cue = &s.assets.music["m_loop"];
    assert!(cue.intro.as_deref().unwrap().ends_with("m_intro.ogg"));
    assert!(cue.r#loop.as_deref().unwrap().ends_with("m_loop.ogg"));
}

#[test]
fn bgeffect_names_resolve_through_variables_to_an_exported_effect() {
    let dir = tempfile::tempdir().unwrap();
    for (rel, bytes) in [
        (
            "spine/avg/effects/background/avg_rain_02/avg_rain_02[particles].json",
            &b"{}"[..],
        ),
        (
            "spine/avg/effects/background/avg_rain_02/tex/999a54387239f965.png",
            &b""[..],
        ),
        (
            "spine/avg/effects/background/avg_mohu_zhengyan_01/AVG_mohu_zhengyan_01.png",
            &b""[..],
        ),
        (
            "gamedata/story/story_variables.json.json",
            &br#"{"eb_rain": "AVG_rain_02", "eb_dim_openeye": "AVG_mohu_zhengyan_01"}"#[..],
        ),
    ] {
        let path = dir.path().join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }
    let src = DirSource {
        root: dir.path().to_path_buf(),
    };
    let index = StoryAssetIndex::build(&src, &src, &|tree| {
        DirSource {
            root: src.root.join(tree),
        }
        .list_assets()
        .unwrap_or_default()
    })
    .unwrap();
    let s = parse_story(
        "id",
        "Name",
        "grp",
        "[bgeffect(name=\"$eb_rain\", layer=1)]\n[bgeffect]\n[bgEffect(name=\"$eb_dim_openeye\", layer=2)]\n[bgeffect(name=\"$eb_missing\", layer=1)]\n[bgeffect(name=\"avg_RAIN_02\", layer=3)]\n",
        &index,
    );
    let effects = s.assets.effects.as_ref().unwrap();
    let rain = &effects["bgeffect:$eb_rain"];
    assert_eq!(
        rain.url,
        "/spine/avg/effects/background/avg_rain_02/avg_rain_02[particles].json"
    );
    assert_eq!(rain.stem, "avg_rain_02");
    assert_eq!(effects["bgeffect:avg_RAIN_02"], *rain);
    assert!(!effects.contains_key("bgeffect:$eb_dim_openeye"));
    assert!(!effects.contains_key("bgeffect:$eb_missing"));
    assert_eq!(effects.len(), 2, "kind-keyed names only");
    let json = serde_json::to_value(&s.assets).unwrap();
    assert!(json["effects"]["bgeffect:$eb_rain"]["url"].is_string());
}

#[test]
fn a_script_with_no_exported_bgeffect_sends_no_effects_field() {
    let s = parse_story(
        "id",
        "Name",
        "grp",
        "[bgeffect(name=\"$eb_rain\", layer=1)]\n[bgeffect]\n",
        &StoryAssetIndex::default(),
    );
    assert!(s.assets.effects.is_none());
    let json = serde_json::to_value(&s.assets).unwrap();
    assert!(json.get("effects").is_none());
}

#[test]
fn effect_names_resolve_to_an_fx_prefab_export() {
    let dir = tempfile::tempdir().unwrap();
    for (rel, bytes) in [
        (
            "spine/avg/effects/fx/avg_daoguang_spark_01_mid/avg_daoguang_spark_01_mid[particles].json",
            &b"{}"[..],
        ),
        (
            "gamedata/story/story_variables.json.json",
            &br#"{"e_spark_01_mid": "AVG_daoguang_spark_01_mid", "e_slash_01_l": "AVG_daoguang_attack_01_large"}"#[..],
        ),
    ] {
        let path = dir.path().join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }
    let src = DirSource {
        root: dir.path().to_path_buf(),
    };
    let index = StoryAssetIndex::build(&src, &src, &|tree| {
        DirSource {
            root: src.root.join(tree),
        }
        .list_assets()
        .unwrap_or_default()
    })
    .unwrap();
    let s = parse_story(
        "id",
        "Name",
        "grp",
        "[effect(name=\"$e_spark_01_mid\", layer=2, x=50)]\n[Effect(name=\"$e_slash_01_l\")]\n",
        &index,
    );
    let effects = s.assets.effects.as_ref().unwrap();
    assert_eq!(
        effects["effect:$e_spark_01_mid"].url,
        "/spine/avg/effects/fx/avg_daoguang_spark_01_mid/avg_daoguang_spark_01_mid[particles].json"
    );
    assert!(!effects.contains_key("effect:$e_slash_01_l"));
}

#[test]
fn an_avgdisplay_bg_names_a_background() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir
        .path()
        .join("textures/avg/bg/avg_bkg_h1_bg_bl_0/bg_black.png");
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, b"").unwrap();
    let src = DirSource {
        root: dir.path().to_path_buf(),
    };
    let index = StoryAssetIndex::build(&src, &src, &|tree| {
        DirSource {
            root: src.root.join(tree),
        }
        .list_assets()
        .unwrap_or_default()
    })
    .unwrap();
    let s = parse_story(
        "id",
        "Name",
        "grp",
        "[avgdisplay(style=\"bg\", name=\"bg_black\", layer=1)]\n[avgdisplay(style=\"bgeffect\", name=\"bg_white\")]\n",
        &index,
    );
    assert!(
        s.assets.backgrounds["bg_black"].ends_with("avg_bkg_h1_bg_bl_0/bg_black.png"),
        "{:?}",
        s.assets.backgrounds
    );
    assert_eq!(s.assets.backgrounds.len(), 1);
}

/// `[imgeffect(name="$ib_screendistortion", image="66_i09")]` (`main_16-11_end` line 609): the
/// prefab under `effects/image`, and the picture the client puts into its quads, a CG.
#[test]
fn an_imgeffect_names_an_image_prefab_and_its_picture() {
    let dir = tempfile::tempdir().unwrap();
    for (rel, bytes) in [
        (
            "spine/avg/effects/image/avg_066_screen_distortion/avg_066_screen_distortion[particles].json",
            &br#"{"systems":[],"effect":{"fadeType":0}}"#[..],
        ),
        ("textures/avg/imgs/66_i09.png", &b""[..]),
        (
            "gamedata/story/story_variables.json.json",
            &br#"{"ib_screendistortion": "AVG_066_screen_distortion"}"#[..],
        ),
    ] {
        let path = dir.path().join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }
    let src = DirSource {
        root: dir.path().to_path_buf(),
    };
    let index = StoryAssetIndex::build(&src, &src, &|tree| {
        DirSource {
            root: src.root.join(tree),
        }
        .list_assets()
        .unwrap_or_default()
    })
    .unwrap();
    let s = parse_story(
        "id",
        "Name",
        "grp",
        "[imgeffect(name=\"$ib_screendistortion\", image=\"66_i09\")]\n[imgeffect]\n",
        &index,
    );
    let effects = s.assets.effects.as_ref().unwrap();
    assert_eq!(
        effects["imgeffect:$ib_screendistortion"].url,
        "/spine/avg/effects/image/avg_066_screen_distortion/avg_066_screen_distortion[particles].json"
    );
    assert_eq!(effects["imgeffect:$ib_screendistortion"].fade_type, Some(0));
    assert!(s.assets.images.contains_key("66_i09"));
}

/// `avg_fengsha_01` is two prefabs: `dyn/avg/effects/background/` (`[bgeffect]`,
/// `ResourceRouter.GetBackgroundEffectPath`) and `dyn/avg/effects/battle/` (`[effect]`,
/// `GetBattleEffectPath`, exported under `fx`). Each command, and an `[avgdisplay]` by its style,
/// gets its own under `<kind>:<name>`.
#[test]
fn each_effect_command_loads_from_its_own_folder() {
    let dir = tempfile::tempdir().unwrap();
    for (rel, bytes) in [
        (
            "spine/avg/effects/background/avg_fengsha_01/avg_fengsha_01[particles].json",
            &br#"{"systems":[],"effect":{"fadeType":0}}"#[..],
        ),
        (
            "spine/avg/effects/fx/avg_fengsha_01/avg_fengsha_01[particles].json",
            &br#"{"systems":[],"effect":{}}"#[..],
        ),
        (
            "gamedata/story/story_variables.json.json",
            &br#"{"eb_fengsha": "AVG_fengsha_01", "e_fengsha": "AVG_fengsha_01"}"#[..],
        ),
    ] {
        let path = dir.path().join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }
    let src = DirSource {
        root: dir.path().to_path_buf(),
    };
    let index = StoryAssetIndex::build(&src, &src, &|tree| {
        DirSource {
            root: src.root.join(tree),
        }
        .list_assets()
        .unwrap_or_default()
    })
    .unwrap();
    let s = parse_story(
        "id",
        "Name",
        "grp",
        "[bgeffect(name=\"$eb_fengsha\", layer=1)]\n[effect(name=\"$e_fengsha\")]\n[avgdisplay(id=1, name=\"$e_fengsha\", style=\"effect\", slot=\"charover\")]\n",
        &index,
    );
    let effects = s.assets.effects.as_ref().unwrap();
    let bg = "/spine/avg/effects/background/avg_fengsha_01/avg_fengsha_01[particles].json";
    let fx = "/spine/avg/effects/fx/avg_fengsha_01/avg_fengsha_01[particles].json";
    assert_eq!(effects["bgeffect:$eb_fengsha"].url, bg);
    assert_eq!(effects["bgeffect:$eb_fengsha"].fade_type, Some(0));
    assert_eq!(effects["effect:$e_fengsha"].url, fx);
    assert_eq!(effects["effect:$e_fengsha"].fade_type, None);
    assert!(
        !effects.contains_key("$e_fengsha"),
        "no bare key a lookup could fall back to"
    );
}

/// `[effect]` loads from `dyn/avg/effects/battle/` only: a stem exported only under `background/`
/// is not found, as `GetBattleEffectPath` would not find it.
#[test]
fn an_effect_whose_stem_exists_only_in_another_folder_resolves_to_nothing() {
    let dir = tempfile::tempdir().unwrap();
    for (rel, bytes) in [
        (
            "spine/avg/effects/background/avg_rain_02/avg_rain_02[particles].json",
            &br#"{"systems":[]}"#[..],
        ),
        (
            "gamedata/story/story_variables.json.json",
            &br#"{"e_rain": "AVG_rain_02"}"#[..],
        ),
    ] {
        let path = dir.path().join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }
    let src = DirSource {
        root: dir.path().to_path_buf(),
    };
    let index = StoryAssetIndex::build(&src, &src, &|tree| {
        DirSource {
            root: src.root.join(tree),
        }
        .list_assets()
        .unwrap_or_default()
    })
    .unwrap();
    let s = parse_story("id", "Name", "grp", "[effect(name=\"$e_rain\")]\n", &index);
    assert!(s.assets.effects.is_none());
}

#[test]
fn a_parsed_script_marks_its_keys_exact_and_an_old_payload_reads_without_the_mark() {
    let s = parse_story(
        "id",
        "Name",
        "grp",
        "[ImageTween(xFrom=1, Delay=2)]\n",
        &StoryAssetIndex::default(),
    );
    assert_eq!(s.key_case.as_deref(), Some(KEY_CASE_EXACT));
    assert_eq!(s.commands[0].args["xFrom"], "1");
    let json = serde_json::to_value(&s).unwrap();
    assert_eq!(json["keyCase"], "exact");
    let mut old = json;
    old.as_object_mut().unwrap().remove("keyCase");
    let back: StoryScript = serde_json::from_value(old).unwrap();
    assert_eq!(back.key_case, None);
}

/// `[avgdisplay(style=animekv)]` and `[spellsticker]` carry their exported `[ui].json` under
/// `uiPrefabs`, keyed by prefab name and by style; a script with neither exported sends no field.
#[test]
fn animekv_and_spell_sticker_prefabs_resolve_to_their_ui_exports() {
    let dir = tempfile::tempdir().unwrap();
    for rel in [
        "spine/avg/animatedkv/act49side_02/act49side_02[ui].json",
        "spine/avg/spellsticker/sticker_fire_fx_spell/sticker_fire_fx_spell[ui].json",
    ] {
        let path = dir.path().join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"{}").unwrap();
    }
    let src = DirSource {
        root: dir.path().to_path_buf(),
    };
    let index = StoryAssetIndex::build(&src, &src, &|tree| {
        DirSource {
            root: src.root.join(tree),
        }
        .list_assets()
        .unwrap_or_default()
    })
    .unwrap();
    let s = parse_story(
        "id",
        "Name",
        "grp",
        "[avgdisplay(id=\"1\", name=\"act49side_02\", style=\"animekv\", slot=\"cgover\")]\n[avgdisplay(id=\"2\", name=\"act3mainss_02\", style=\"animekv\", slot=\"cgover\")]\n[spellsticker(id=\"s\", style=\"fire\")]x\n[spellsticker(id=\"t\")]y\n",
        &index,
    );
    let ui = s.assets.ui_prefabs.as_ref().unwrap();
    assert_eq!(
        ui["animekv:act49side_02"],
        "/spine/avg/animatedkv/act49side_02/act49side_02[ui].json"
    );
    assert!(ui["spellsticker:fire"].ends_with("sticker_fire_fx_spell[ui].json"));
    assert_eq!(ui.len(), 2, "unexported prefabs and styles are left out");
    let none = parse_story(
        "id",
        "Name",
        "grp",
        "[spellsticker(id=\"s\")]x\n",
        &StoryAssetIndex::default(),
    );
    assert!(
        serde_json::to_value(&none.assets)
            .unwrap()
            .get("uiPrefabs")
            .is_none()
    );
}

/// A script with `[spellsticker]` carries its server's extracted client fonts of the sticker Texts
/// under `fonts`, by `DynFontLoader._fontName`; one without spell stickers carries none, and an
/// index with no font server set resolves none.
#[test]
fn spell_sticker_scripts_carry_their_servers_client_fonts() {
    let dir = tempfile::tempdir().unwrap();
    for rel in [
        "spine/avg/fonts/en/_65b9_6b63_7279_96c5_5b8b_5fgbk.ttf",
        "spine/avg/fonts/en/rohminsinkstd-ub.otf",
        "spine/avg/fonts/en/notosanshans-medium.ttf",
        "spine/avg/fonts/en/notosanshans-medium.json",
        "spine/avg/fonts/en/notes.txt",
        "spine/avg/fonts/jp/_65b9_6b63_7279_96c5_5b8b_5fgbk.ttf",
        "spine/avg/fonts/rohminsinkstd-ub.otf",
    ] {
        let path = dir.path().join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"x").unwrap();
    }
    let src = DirSource {
        root: dir.path().to_path_buf(),
    };
    let mut index = StoryAssetIndex::build(&src, &src, &|tree| {
        DirSource {
            root: src.root.join(tree),
        }
        .list_assets()
        .unwrap_or_default()
    })
    .unwrap();
    assert!(index.resolve_font("RoHMinSinkStd-UB").is_none());
    index.set_font_server("EN");
    assert_eq!(
        index.resolve_font("RoHMinSinkStd-UB").as_deref(),
        Some("/spine/avg/fonts/en/rohminsinkstd-ub.otf")
    );
    assert!(index.resolve_font("notes").is_none());
    let s = parse_story(
        "id",
        "Name",
        "grp",
        "[spellsticker(id=\"s\", style=\"fire\")]x\n",
        &index,
    );
    let fonts = s.assets.fonts.as_ref().unwrap();
    assert_eq!(
        fonts["方正特雅宋_GBK"],
        "/spine/avg/fonts/en/_65b9_6b63_7279_96c5_5b8b_5fgbk.ttf"
    );
    assert_eq!(
        fonts["NotoSansHans-Medium"],
        "/spine/avg/fonts/en/notosanshans-medium.ttf"
    );
    assert_eq!(fonts.len(), 3);
    index.set_font_server("jp");
    let jp = parse_story(
        "id",
        "Name",
        "grp",
        "[spellsticker(id=\"s\", style=\"sami\")]x\n",
        &index,
    );
    let fonts = jp.assets.fonts.as_ref().unwrap();
    assert_eq!(
        fonts["方正特雅宋_GBK"],
        "/spine/avg/fonts/jp/_65b9_6b63_7279_96c5_5b8b_5fgbk.ttf"
    );
    assert_eq!(fonts.len(), 1);
    let plain = parse_story("id", "Name", "grp", "[dialog]\nhi\n", &index);
    assert!(
        serde_json::to_value(&plain.assets)
            .unwrap()
            .get("fonts")
            .is_none()
    );
}
