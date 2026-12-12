use serde_json::{Value, json};
use unpacker::export::avg_mesh::{MESH_CULL_FRONT_NEED, cull_hold};
use unpacker::export::shader_map::{cull_of, parsed_culls};

fn pass(kind: i64, val: f32, name: &str) -> Value {
    json!({ "m_Type": kind, "m_State": { "m_Name": "", "culling": { "val": val, "name": name } } })
}

fn shader(name: &str, passes: Vec<Value>, props: Vec<(&str, f32)>) -> Value {
    let props: Vec<Value> = props
        .iter()
        .map(|(n, d)| json!({ "m_Name": n, "m_Type": 2, "m_DefValue[0]": d }))
        .collect();
    json!({ "m_ParsedForm": { "m_Name": name, "m_PropInfo": { "m_Props": props }, "m_SubShaders": [{ "m_LOD": 0, "m_Passes": passes }, { "m_LOD": 0, "m_Passes": [pass(0, 1.0, "<noninit>")] }] } })
}

#[test]
fn a_shader_s_culls_are_those_of_the_drawn_passes_of_its_first_sub_shader() {
    let fixed = shader(
        "Torappu/Particles/Additive",
        vec![pass(0, 0.0, "<noninit>")],
        vec![],
    );
    assert_eq!(
        parsed_culls(&fixed),
        Some((
            "Torappu/Particles/Additive".to_string(),
            vec![(0.0, "<noninit>".to_string(), None)]
        ))
    );
    let named = shader(
        "Torappu/Particles/Ram/Disturb(CustomData)",
        vec![pass(0, 0.0, "_CullMode")],
        vec![("_CullMode", 2.0), ("_Amount", 0.5)],
    );
    let (name, culls) = parsed_culls(&named).unwrap();
    assert_eq!(name, "Torappu/Particles/Ram/Disturb(CustomData)");
    assert_eq!(culls, vec![(0.0, "_CullMode".to_string(), Some(2.0))]);
    let grab = shader(
        "Torappu/Particles/Disturb/Disturb GrabPass",
        vec![pass(2, 0.0, "<noninit>"), pass(0, 2.0, "<noninit>")],
        vec![],
    );
    assert_eq!(
        parsed_culls(&grab).unwrap().1,
        vec![(2.0, "<noninit>".to_string(), None)]
    );
    assert_eq!(parsed_culls(&json!({ "m_Name": "bare" })), None);
}

#[test]
fn a_material_s_cull_is_the_pass_value_or_its_named_float() {
    let none = |_: &str| None;
    let fixed = |v: f64| vec![(v, "<noninit>".to_string(), None)];
    assert_eq!(cull_of(&fixed(0.0), none), Some(0));
    assert_eq!(cull_of(&fixed(2.0), none), Some(2));
    assert_eq!(cull_of(&[(1.0, String::new(), None)], none), Some(1));
    let named = vec![(0.0, "_CullMode".to_string(), Some(2.0))];
    assert_eq!(
        cull_of(&named, |k| (k == "_CullMode").then_some(1.0)),
        Some(1)
    );
    assert_eq!(
        cull_of(&named, |k| (k == "_CullMode").then_some(0.0)),
        Some(0)
    );
    assert_eq!(cull_of(&named, none), Some(2));
    assert_eq!(cull_of(&[(0.0, "_Cull".to_string(), None)], none), None);
    let two = vec![
        (0.0, "<noninit>".to_string(), None),
        (2.0, "<noninit>".to_string(), None),
    ];
    assert_eq!(cull_of(&two, none), None);
    let same = vec![
        (2.0, "<noninit>".to_string(), None),
        (0.0, "_Cull".to_string(), Some(0.0)),
    ];
    assert_eq!(cull_of(&same, |k| (k == "_Cull").then_some(2.0)), Some(2));
    assert_eq!(cull_of(&[], none), None);
}

#[test]
fn a_mesh_that_culls_its_front_faces_is_held_only_under_a_mirroring_chain() {
    assert_eq!(cull_hold(Some(1), true), Some(MESH_CULL_FRONT_NEED));
    assert_eq!(cull_hold(Some(1), false), None);
    assert_eq!(MESH_CULL_FRONT_NEED, "meshCullFront");
    for other in [None, Some(0), Some(2), Some(3), Some(-1)] {
        for mirrored in [false, true] {
            assert_eq!(cull_hold(other, mirrored), None, "{other:?} {mirrored}");
        }
    }
}
