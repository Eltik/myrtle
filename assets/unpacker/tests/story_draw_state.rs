use serde_json::{Value, json};
use std::collections::HashMap;
use unpacker::export::avg_effect::{BLEND_FACTORS_NEED, draw_state};
use unpacker::export::avg_mesh::draw_queue;
use unpacker::export::shader_map::{
    ShaderDraw, blend_of, material_draw, parsed_draw, queue_of_tag, set_shader_draws,
};

fn pass(kind: i64, src: (f32, &str), dst: (f32, &str)) -> Value {
    json!({ "m_Type": kind, "m_State": { "rtBlend0": {
        "srcBlend": { "val": src.0, "name": src.1 }, "destBlend": { "val": dst.0, "name": dst.1 }
    } } })
}

fn shader(name: &str, queue: Option<&str>, passes: Vec<Value>, props: Vec<(&str, f32)>) -> Value {
    let props: Vec<Value> = props
        .iter()
        .map(|(n, d)| json!({ "m_Name": n, "m_Type": 2, "m_DefValue[0]": d }))
        .collect();
    let tags = queue.map_or_else(
        || json!({ "RenderType": "Opaque" }),
        |q| json!({ "QUEUE": q }),
    );
    let other = json!({ "m_Tags": { "tags": { "QUEUE": "Overlay" } }, "m_Passes": [pass(0, (1.0, "<noninit>"), (1.0, "<noninit>"))] });
    json!({ "m_ParsedForm": { "m_Name": name, "m_PropInfo": { "m_Props": props }, "m_SubShaders": [{ "m_Tags": { "tags": tags }, "m_Passes": passes }, other] } })
}

fn fixed(v: f64) -> (f64, String, Option<f64>) {
    (v, "<noninit>".to_string(), None)
}

#[test]
fn a_queue_tag_is_a_named_base_with_a_signed_offset() {
    let rows = [
        ("Background", Some(1000)),
        ("Geometry", Some(2000)),
        ("AlphaTest", Some(2450)),
        ("GeometryLast", Some(2500)),
        ("Transparent", Some(3000)),
        ("Overlay", Some(4000)),
        ("Transparent+100", Some(3100)),
        ("AlphaTest+1", Some(2451)),
        ("Transparent-1", Some(2999)),
        ("transparent", Some(3000)),
        ("Transparent + 10", None),
        ("Transparent+", None),
        ("+5", None),
        ("Glass", None),
        ("", None),
    ];
    for (tag, want) in rows {
        assert_eq!(queue_of_tag(tag), want, "{tag}");
    }
}

#[test]
fn a_shader_s_draw_is_its_first_sub_shader_s_queue_and_drawn_passes() {
    let add = shader(
        "Torappu/Particles/Additive",
        Some("Transparent+100"),
        vec![
            pass(2, (1.0, "<noninit>"), (0.0, "<noninit>")),
            pass(0, (5.0, "<noninit>"), (1.0, "<noninit>")),
        ],
        vec![],
    );
    assert_eq!(
        parsed_draw(&add),
        Some((
            "Torappu/Particles/Additive".to_string(),
            ShaderDraw {
                queue: Some(3100),
                blends: vec![[fixed(5.0), fixed(1.0)]],
                states: vec![]
            }
        ))
    );
    let named = shader(
        "Torappu/Particles/Ram",
        None,
        vec![pass(0, (5.0, "<noninit>"), (10.0, "_DstBlend"))],
        vec![("_DstBlend", 1.0)],
    );
    let (_, draw) = parsed_draw(&named).unwrap();
    assert_eq!(draw.queue, Some(2000));
    assert_eq!(
        draw.blends,
        vec![[fixed(5.0), (10.0, "_DstBlend".to_string(), Some(1.0))]]
    );
    let odd = shader("odd", Some("Glass"), vec![], vec![]);
    assert_eq!(
        parsed_draw(&odd).unwrap().1,
        ShaderDraw {
            queue: None,
            blends: vec![],
            states: vec![]
        }
    );
    assert_eq!(parsed_draw(&json!({ "m_Name": "bare" })), None);
}

#[test]
fn a_blend_is_each_pass_s_factors_fixed_or_from_the_material_s_float() {
    let by = |k: &str| (k == "_DstBlend").then_some(1.0);
    let none = |_: &str| None;
    let named = [fixed(5.0), (10.0, "_DstBlend".to_string(), Some(10.0))];
    assert_eq!(blend_of(std::slice::from_ref(&named), by), Some([5, 1]));
    assert_eq!(blend_of(std::slice::from_ref(&named), none), Some([5, 10]));
    let lost = [fixed(5.0), (10.0, "_Dst".to_string(), None)];
    assert_eq!(blend_of(&[lost], none), None);
    let src = [(1.0, "_SrcBlend".to_string(), None), fixed(1.0)];
    assert_eq!(blend_of(std::slice::from_ref(&src), none), None);
    assert_eq!(blend_of(&[src], |_| Some(4.6)), Some([5, 1]));
    assert_eq!(
        blend_of(&[[fixed(5.0), fixed(1.0)], [fixed(5.0), fixed(1.0)]], none),
        Some([5, 1])
    );
    assert_eq!(
        blend_of(&[[fixed(5.0), fixed(1.0)], [fixed(5.0), fixed(10.0)]], none),
        None
    );
    assert_eq!(
        blend_of(&[[fixed(1.0), fixed(1.0)], [fixed(5.0), fixed(1.0)]], none),
        None
    );
    assert_eq!(blend_of(&[], none), None);
    assert_eq!(
        blend_of(&[[fixed(1.0), (0.0, String::new(), None)]], none),
        Some([1, 0])
    );
}

#[test]
fn a_material_draws_in_its_own_queue_else_its_shader_s() {
    set_shader_draws(HashMap::from([
        (
            "late".to_string(),
            ShaderDraw {
                queue: Some(3100),
                blends: vec![[fixed(5.0), (10.0, "_DstBlend".to_string(), Some(10.0))]],
                states: vec![],
            },
        ),
        (
            "tagless".to_string(),
            ShaderDraw {
                queue: None,
                blends: vec![],
                states: vec![],
            },
        ),
    ]));
    let mat = |shader: &str, queue: i64, dst: Option<f64>| {
        let mut m = json!({ "_shaderName": shader, "m_CustomRenderQueue": queue, "m_SavedProperties": { "m_Floats": {} } });
        if let Some(d) = dst {
            m["m_SavedProperties"]["m_Floats"]["_DstBlend"] = json!(d);
        }
        m
    };
    assert_eq!(
        material_draw(&mat("late", -1, None)),
        Some((Some(3100), Some([5, 10])))
    );
    assert_eq!(
        material_draw(&mat("late", 3000, Some(1.0))),
        Some((Some(3000), Some([5, 1])))
    );
    assert_eq!(
        material_draw(&mat("late", 0, None)),
        Some((Some(0), Some([5, 10])))
    );
    assert_eq!(material_draw(&mat("tagless", -1, None)), Some((None, None)));
    assert_eq!(
        material_draw(&mat("tagless", 2999, None)),
        Some((Some(2999), None))
    );
    assert_eq!(material_draw(&mat("unstaged", 3000, None)), None);
    assert_eq!(material_draw(&json!({ "m_CustomRenderQueue": 3000 })), None);

    assert_eq!(draw_queue(&mat("late", -1, None)), Some(3100));
    assert_eq!(draw_queue(&mat("late", 2000, None)), Some(2000));
    assert_eq!(draw_queue(&mat("tagless", -1, None)), None);
    assert_eq!(draw_queue(&mat("tagless", 5, None)), Some(5));
    assert_eq!(draw_queue(&mat("unstaged", -1, None)), None);
    assert_eq!(draw_queue(&mat("unstaged", 3001, None)), Some(3001));
}

#[test]
fn a_system_carries_its_queue_and_blend() {
    let mut sys = json!({ "renderQueue": 3000, "blend": "normal" });
    draw_state(&mut sys, Some(3100), Some([5, 1]));
    assert_eq!(
        sys,
        json!({ "renderQueue": 3100, "blendOps": [5, 1], "blend": "additive" })
    );
    let mut alpha = json!({ "blend": "additive" });
    draw_state(&mut alpha, None, Some([5, 10]));
    assert_eq!(alpha, json!({ "blendOps": [5, 10], "blend": "normal" }));
    for odd in [[1, 1], [5, 0], [1, 10], [10, 5], [5, 5], [0, 1]] {
        let mut s = json!({ "blend": "additive" });
        draw_state(&mut s, None, Some(odd));
        assert_eq!(
            s,
            json!({ "blendOps": odd, "blend": "additive", "storyNeeds": [BLEND_FACTORS_NEED] })
        );
    }
    let mut kept = json!({ "renderQueue": 3000 });
    draw_state(&mut kept, None, None);
    assert_eq!(kept, json!({ "renderQueue": 3000 }));
    let mut queue = json!({});
    draw_state(&mut queue, Some(2450), None);
    assert_eq!(queue, json!({ "renderQueue": 2450 }));
    let mut kept_blend = json!({ "renderQueue": 3000, "blend": "normal" });
    draw_state(&mut kept_blend, Some(3001), None);
    assert_eq!(
        kept_blend,
        json!({ "renderQueue": 3001, "blend": "normal" })
    );
}
