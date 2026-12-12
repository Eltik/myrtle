use serde_json::json;
use std::collections::HashMap;
use unpacker::export::{avg_font, avg_spell};

#[test]
fn slug_keeps_ascii_and_hexes_the_rest() {
    assert_eq!(avg_font::font_slug("RoHMinSinkStd-UB"), "rohminsinkstd-ub");
    assert_eq!(
        avg_font::font_slug("方正特雅宋_GBK"),
        "_65b9_6b63_7279_96c5_5b8b_5fgbk"
    );
}

#[test]
fn ext_follows_the_signature() {
    assert_eq!(avg_font::font_ext(b"OTTO...."), Some("otf"));
    assert_eq!(avg_font::font_ext(&[0, 1, 0, 0, 9]), Some("ttf"));
    assert_eq!(avg_font::font_ext(b"ttcf"), Some("ttc"));
    assert_eq!(avg_font::font_ext(b"wOFF"), None);
}

fn font_object(name: &str, lead: &[u8], blob: &[u8]) -> Vec<u8> {
    let mut raw = Vec::new();
    raw.extend((name.len() as u32).to_le_bytes());
    raw.extend(name.as_bytes());
    while raw.len() % 4 != 0 {
        raw.push(0);
    }
    raw.extend(lead);
    raw.extend((blob.len() as u32).to_le_bytes());
    raw.extend(blob);
    raw.extend([0u8; 8]);
    raw
}

#[test]
fn font_data_is_the_first_signed_blob_after_the_name() {
    let blob: Vec<u8> = b"OTTO"
        .iter()
        .copied()
        .chain(std::iter::repeat_n(7u8, 20))
        .collect();
    let decoy = [3u8, 0, 0, 0, b'O', b'T', b'T', b'O'];
    let raw = font_object("方正特雅宋_GBK", &decoy, &blob);
    let (name, data) = avg_font::font_of(&raw).expect("font");
    assert_eq!(name, "方正特雅宋_GBK");
    assert_eq!(data, blob.as_slice());
    assert!(avg_font::font_of(&font_object("x", &[], b"wOFF00000000")).is_none());
}

#[test]
fn spell_nodes_carry_text_and_layout_inputs() {
    let mut o: HashMap<i64, (i32, serde_json::Value)> = HashMap::new();
    o.insert(1, (1, json!({"m_Name": "root"})));
    o.insert(2, (1, json!({"m_Name": "group"})));
    o.insert(3, (1, json!({"m_Name": "text"})));
    o.insert(
        11,
        (
            224,
            json!({"m_GameObject": {"m_PathID": 1}, "m_Father": {"m_PathID": 0}}),
        ),
    );
    o.insert(
        12,
        (
            224,
            json!({"m_GameObject": {"m_PathID": 2}, "m_Father": {"m_PathID": 11}}),
        ),
    );
    o.insert(
        13,
        (
            224,
            json!({"m_GameObject": {"m_PathID": 3}, "m_Father": {"m_PathID": 12}}),
        ),
    );
    let go = |p: i64| json!({"m_PathID": p});
    o.insert(21, (114, json!({"m_GameObject": go(2), "m_Enabled": 1, "m_ChildControlWidth": 1, "m_ChildControlHeight": 1, "m_ChildForceExpandWidth": 0, "m_ChildForceExpandHeight": 0, "m_ChildScaleWidth": 1, "m_ChildScaleHeight": 1, "m_ChildAlignment": 6, "m_Spacing": 0.0, "m_Padding": {"m_Left": 1, "m_Right": 2, "m_Top": 3, "m_Bottom": 4}})));
    o.insert(22, (114, json!({"m_GameObject": go(2), "m_Enabled": 1, "m_HorizontalFit": 2, "m_VerticalFit": 0})));
    o.insert(23, (114, json!({"m_GameObject": go(2), "m_Enabled": 1, "m_IgnoreLayout": 0, "m_LayoutPriority": 1, "m_MinWidth": -1.0, "m_MinHeight": -1.0, "m_PreferredWidth": -1.0, "m_PreferredHeight": -1.0, "m_FlexibleWidth": -1.0, "m_FlexibleHeight": -1.0, "useMaxWidth": 1, "maxWidth": 300.0, "useMaxHeight": 0, "maxHeight": 0.0})));
    o.insert(24, (114, json!({"m_GameObject": go(3), "m_Enabled": 1, "m_Color": {"r": 1.0, "g": 1.0, "b": 1.0, "a": 0.5}, "m_InputText": "x", "m_FontData": {"m_FontSize": 16, "m_MinSize": 1, "m_MaxSize": 16, "m_BestFit": 1, "m_FontStyle": 2, "m_Alignment": 6, "m_AlignByGeometry": 1, "m_LineSpacing": 1.0, "m_RichText": 1, "m_HorizontalOverflow": 0, "m_VerticalOverflow": 0}})));
    o.insert(
        25,
        (
            114,
            json!({"m_GameObject": go(3), "m_Enabled": 1, "_fontName": "RoHMinSinkStd-UB"}),
        ),
    );
    let mut doc = json!({"nodes": [
        {"name": "root", "parent": null},
        {"name": "group", "parent": 0},
        {"name": "text", "parent": 1}
    ]});
    avg_spell::annotate(&mut doc, &o);
    let g = &doc["nodes"][1];
    assert_eq!(g["layoutGroup"]["padding"], json!([1, 2, 3, 4]));
    assert_eq!(g["fitter"], json!([2, 0]));
    assert_eq!(g["layoutElement"]["max"], json!([300.0, null]));
    let t = &doc["nodes"][2]["text"];
    assert_eq!(t["font"], "RoHMinSinkStd-UB");
    assert_eq!(t["size"], 16);
    assert_eq!(t["bestFit"], true);
    assert_eq!(t["color"], json!([1.0, 1.0, 1.0, 0.5]));
    assert!(doc["nodes"][0].get("text").is_none());
}

fn font_with_metrics(names: &[&str], fallbacks: u32, round: bool) -> Vec<u8> {
    let mut raw = Vec::new();
    raw.extend(4u32.to_le_bytes());
    raw.extend(b"Font");
    raw.extend(18.5625f32.to_le_bytes());
    raw.extend([0u8; 12]);
    raw.extend(16f32.to_le_bytes());
    raw.extend([0u8; 36]);
    let blob = b"\0\x01\0\0glyf-table-data";
    raw.extend((blob.len() as u32).to_le_bytes());
    raw.extend(blob);
    while raw.len() % 4 != 0 {
        raw.push(0);
    }
    raw.extend(13.9375f32.to_le_bytes());
    raw.extend((-4.625f32).to_le_bytes());
    raw.extend(0u32.to_le_bytes());
    raw.extend((names.len() as u32).to_le_bytes());
    for n in names {
        raw.extend((n.len() as u32).to_le_bytes());
        raw.extend(n.as_bytes());
        while raw.len() % 4 != 0 {
            raw.push(0);
        }
    }
    raw.extend(fallbacks.to_le_bytes());
    raw.extend(std::iter::repeat_n(0u8, 12 * fallbacks as usize));
    raw.extend(0i32.to_le_bytes());
    raw.extend([0u8, u8::from(round), 0, 0]);
    raw
}

#[test]
fn metrics_read_the_fields_around_the_font_data() {
    let m = avg_font::font_metrics(&font_with_metrics(&["FZYaSong-H-GBK", "abc"], 2, true))
        .expect("metrics");
    assert_eq!(m.name, "Font");
    assert_eq!(m.file, "font.ttf");
    assert_eq!(
        (m.size, m.line_spacing, m.ascent, m.descent),
        (16.0, 18.5625, 13.9375, -4.625)
    );
    assert_eq!(m.font_names, ["FZYaSong-H-GBK", "abc"]);
    assert_eq!(m.fallback_fonts, 2);
    assert!(m.round_advance);
    let plain = avg_font::font_metrics(&font_with_metrics(&[], 0, false)).expect("metrics");
    assert!(!plain.round_advance);
    assert!(plain.font_names.is_empty());
}

#[test]
fn split_series_join_in_part_order() {
    let dir = std::env::temp_dir().join(format!("avg_font_split_{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    for (name, body) in [
        ("a.assets.split10", "k"),
        ("a.assets.split2", "c"),
        ("a.assets.split0", "a"),
        ("a.assets.split1", "b"),
        ("level4", "z"),
    ] {
        std::fs::write(dir.join(name), body).unwrap();
    }
    let files = avg_font::player_files(&dir);
    std::fs::remove_dir_all(&dir).unwrap();
    let got: Vec<(&str, &[u8])> = files
        .iter()
        .map(|(n, b)| (n.as_str(), b.as_slice()))
        .collect();
    assert_eq!(
        got,
        [
            ("a.assets", b"abck".as_slice()),
            ("level4", b"z".as_slice())
        ]
    );
}

fn be(v: &[u32], width: usize) -> Vec<u8> {
    v.iter()
        .flat_map(|x| x.to_be_bytes()[4 - width..].to_vec())
        .collect()
}

#[test]
fn cmap_runs_join_formats_4_and_12() {
    let mut f4 = be(&[4, 0, 0, 4, 0, 0, 0], 2);
    f4.extend(be(&[0x43, 0xffff, 0, 0x41, 0xffff], 2));
    f4.extend(be(&[0xffc0, 1, 0, 0], 2));
    let mut f12 = be(&[12, 0], 2);
    f12.extend(be(&[0, 0, 2, 0x1f600, 0x1f601, 10, 0x44, 0x44, 0], 4));
    let mut cmap = be(&[0, 2, 3, 1], 2);
    cmap.extend(be(&[20], 4));
    cmap.extend(be(&[3, 10], 2));
    cmap.extend(be(&[20 + f4.len() as u32], 4));
    cmap.extend(&f4);
    cmap.extend(&f12);
    let mut font = vec![0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
    font.extend(b"cmap");
    font.extend(be(&[0, 28, cmap.len() as u32], 4));
    font.extend(&cmap);
    assert_eq!(
        avg_font::cmap_runs(&font),
        [[0x41, 0x43], [0x1f600, 0x1f601]]
    );
    assert!(avg_font::cmap_runs(b"\0\x01\0\0\0\0").is_empty());
}

fn name_table_font(records: &[(u32, u32, &[u8])]) -> Vec<u8> {
    let mut table = be(&[0, records.len() as u32, 6 + 12 * records.len() as u32], 2);
    let mut at = 0;
    for (platform, id, raw) in records {
        table.extend(be(&[*platform, 0, 0, *id, raw.len() as u32, at], 2));
        at += raw.len() as u32;
    }
    for (_, _, raw) in records {
        table.extend(*raw);
    }
    let mut font = vec![0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
    font.extend(b"name");
    font.extend(be(&[0, 28, table.len() as u32], 4));
    font.extend(table);
    font
}

#[test]
fn sfnt_names_decode_unicode_and_mac_records() {
    let utf16: Vec<u8> = "Oswald-DemiBold"
        .encode_utf16()
        .flat_map(u16::to_be_bytes)
        .collect();
    let font = name_table_font(&[(1, 4, b"Oswald DemiBold"), (3, 6, &utf16)]);
    assert_eq!(
        avg_font::sfnt_name(&font, 6).as_deref(),
        Some("Oswald-DemiBold")
    );
    assert_eq!(
        avg_font::sfnt_name(&font, 4).as_deref(),
        Some("Oswald DemiBold")
    );
    assert_eq!(avg_font::sfnt_name(&font, 1), None);
    assert_eq!(avg_font::sfnt_name(b"OTTO", 6), None);
}

#[test]
fn a_client_without_the_fonts_writes_no_server_directory() {
    assert_eq!(avg_font::FONT_SERVERS, ["cn", "en", "jp", "kr", "tw"]);
    let out = std::env::temp_dir().join(format!("avg_font_servers_{}", std::process::id()));
    let data = out.join("data");
    std::fs::create_dir_all(&data).unwrap();
    std::fs::write(data.join("level0"), b"not a serialized file").unwrap();
    assert!(avg_font::export_fonts(&data, &out, "jp", &avg_font::SPELL_FONTS).is_empty());
    assert!(!out.join(avg_font::FONT_ROOT).join("jp").exists());
    std::fs::remove_dir_all(&out).unwrap();
}
