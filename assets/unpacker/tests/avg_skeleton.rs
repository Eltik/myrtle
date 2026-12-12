use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};

use serde_json::{Value, json};
use unpacker::export::avg_skeleton::{AtlasPage, SkeletonFiles, atlas_pages, skeleton_json};

type Objects = HashMap<i64, (i32, Value)>;

fn pptr(pid: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": pid })
}

const ATLAS: &str = "\nkv.png\nsize: 64,32\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\nhair\n  rotate: false\n  xy: 0, 0\n  size: 8, 8\n  orig: 8, 8\n  offset: 0, 0\n  index: -1\n";

/// A `SkeletonGraphic` (pid 1) on its data asset (2), skeleton text (3), atlas asset (4), atlas text (5),
/// atlas material (6) bound to the page texture (7), the graphic's material (8) on an inline shader (9).
fn rig(keywords: &[&str], version: &str) -> Objects {
    let mut o = Objects::new();
    o.insert(
        1,
        (
            114,
            json!({
                "skeletonDataAsset": pptr(2), "m_Material": pptr(8), "startingAnimation": "loop", "startingLoop": 1,
                "timeScale": 1.5, "initialSkinName": "", "initialFlipX": 1, "initialFlipY": 0, "freeze": 0,
                "allowMultipleCanvasRenderers": 0, "enableSeparatorSlots": 0, "m_Enabled": 1, "m_Maskable": 0,
                "m_Color": { "r": 1.0, "g": 0.5, "b": 1.0, "a": 1.0 },
                "meshGenerator": { "settings": { "pmaVertexColors": 1, "tintBlack": 0, "useClipping": 1 } },
            }),
        ),
    );
    o.insert(
        2,
        (
            114,
            json!({ "scale": 0.01, "skeletonJSON": pptr(3), "atlasAssets": [pptr(4)], "skeletonDataModifiers": [] }),
        ),
    );
    let text = format!(r#"{{"skeleton":{{"spine":"{version}"}},"bones":[{{"name":"root"}}]}}"#);
    o.insert(3, (49, json!({ "m_Name": "kv", "m_Script": text })));
    o.insert(
        4,
        (114, json!({ "atlasFile": pptr(5), "materials": [pptr(6)] })),
    );
    o.insert(5, (49, json!({ "m_Name": "kv.atlas", "m_Script": ATLAS })));
    o.insert(
        6,
        (
            21,
            json!({ "m_SavedProperties": { "m_TexEnvs": { "_MainTex": { "m_Texture": pptr(7) } } } }),
        ),
    );
    let form = json!({ "m_Name": "Spine/SkeletonGraphic", "m_SubShaders": [{ "m_Passes": [{ "m_State": { "rtBlend0": {
        "srcBlend": { "name": "<noninit>", "val": 1.0 }, "destBlend": { "name": "<noninit>", "val": 10.0 } } } }] }] });
    o.insert(9, (48, json!({ "m_ParsedForm": form })));
    o.insert(
        8,
        (
            21,
            json!({ "m_Shader": pptr(9), "m_ValidKeywords": keywords,
                "m_SavedProperties": { "m_Colors": { "_Color": { "r": 1.0, "g": 1.0, "b": 1.0, "a": 0.5 } } } }),
        ),
    );
    o
}

const ALL: &[&str] = &[
    "UNITY_UI_ALPHACLIP",
    "_CANVAS_GROUP_COMPATIBLE",
    "_STRAIGHT_ALPHA_INPUT",
];

fn run(o: &Objects, size: [u32; 2]) -> (Result<Value, String>, std::path::PathBuf) {
    static RUN: AtomicUsize = AtomicUsize::new(0);
    let n = RUN.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!("avg_skeleton_{}_{n}", std::process::id()));
    let files = SkeletonFiles {
        dir: &dir,
        rel: "kv[ui]",
        stem: "skel3".into(),
    };
    let mut page = |pid: i64| (pid == 7).then_some((4usize, size));
    (skeleton_json(o, &o[&1].1, None, &mut page, &files), dir)
}

#[test]
fn atlas_pages_are_a_header_line_followed_by_size() {
    assert_eq!(
        atlas_pages(ATLAS),
        vec![AtlasPage {
            name: "kv.png".into(),
            size: [64, 32]
        }]
    );
    let two = format!("{ATLAS}\nb.png\nsize: 4, 8\nformat: RGBA8888\n");
    assert_eq!(atlas_pages(&two).len(), 2);
    assert_eq!(atlas_pages(&two)[1].size, [4, 8]);
}

#[test]
fn a_skeleton_graphic_exports_its_files_page_and_fields() {
    let o = rig(ALL, "3.8.99");
    let (got, dir) = run(&o, [64, 32]);
    let s = got.expect("drawn");
    assert_eq!(s["json"], "kv[ui]/skel3.json");
    assert_eq!(s["atlas"], "kv[ui]/skel3.atlas");
    assert_eq!(s["page"], 4);
    assert_eq!(s["pageName"], "kv.png");
    assert_eq!(s["scale"], 0.01);
    assert_eq!(s["animation"], "loop");
    assert_eq!(s["loop"], true);
    assert_eq!(s["timeScale"], 1.5);
    assert_eq!(s["flip"], json!([true, false]));
    assert_eq!(s["color"], json!([1.0, 0.5, 1.0, 1.0]));
    assert_eq!(s["maskable"], false);
    assert_eq!(s["pma"], true);
    assert_eq!(s["straight"], true);
    assert_eq!(s["canvasGroup"], true);
    assert_eq!(s["alphaClip"], true);
    assert_eq!(s["tint"], json!([1.0, 1.0, 1.0, 0.5]));
    assert_eq!(
        std::fs::read_to_string(dir.join("skel3.atlas")).unwrap(),
        ATLAS
    );
    assert!(
        std::fs::read_to_string(dir.join("skel3.json"))
            .unwrap()
            .contains("3.8.99")
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn what_the_reader_would_not_reproduce_is_refused_by_name() {
    let refused = |o: &Objects, size: [u32; 2]| {
        let (got, dir) = run(o, size);
        let _ = std::fs::remove_dir_all(&dir);
        got.expect_err("refused")
    };
    assert!(refused(&rig(ALL, "3.8.99"), [128, 32]).starts_with("page 128x32"));
    assert!(refused(&rig(ALL, "4.0.64"), [64, 32]).contains("spine 4.0"));
    assert!(refused(&rig(&["_STRAIGHT_ALPHA_INPUT"], "3.8.99"), [64, 32]).starts_with("keywords"));
    let (base, dir) = run(&rig(&[], "3.8.99"), [64, 32]);
    let _ = std::fs::remove_dir_all(&dir);
    assert_eq!(base.expect("base variant")["straight"], false);
    let mut frozen = rig(ALL, "3.8.99");
    frozen.get_mut(&1).unwrap().1["freeze"] = json!(1);
    assert_eq!(refused(&frozen, [64, 32]), "frozen");
    let mut two = rig(ALL, "3.8.99");
    two.get_mut(&5).unwrap().1["m_Script"] = json!(format!("{ATLAS}\nb.png\nsize: 4,4\n"));
    assert_eq!(refused(&two, [64, 32]), "2 atlas pages");
    let mut additive = rig(ALL, "3.8.99");
    additive.get_mut(&9).unwrap().1["m_ParsedForm"]["m_SubShaders"][0]["m_Passes"][0]["m_State"]
        ["rtBlend0"]["destBlend"]["val"] = json!(1.0);
    assert!(refused(&additive, [64, 32]).starts_with("blend"));
    let mut other = rig(ALL, "3.8.99");
    other.get_mut(&9).unwrap().1["m_ParsedForm"]["m_Name"] = json!("Spine/Skeleton");
    assert_eq!(refused(&other, [64, 32]), "shader Spine/Skeleton");
}
