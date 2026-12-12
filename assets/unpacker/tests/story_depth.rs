use serde_json::{Value, json};
use unpacker::export::avg_effect::shape_reach;
use unpacker::export::avg_mesh::local_aabb;

fn still() -> Value {
    json!({ "minMaxState": 0, "scalar": 0.0, "minScalar": 0.0 })
}

fn bare() -> Value {
    json!({
        "moveWithTransform": 0,
        "InitialModule": { "startSpeed": still(), "gravityModifier": still() },
    })
}

fn shape(kind: i64, scale_z: f64) -> Value {
    let mut ps = bare();
    ps["ShapeModule"] = json!({
        "enabled": true,
        "type": kind,
        "m_Position": { "x": 3.0, "y": -2.0, "z": 0.0 },
        "m_Rotation": { "x": 0.0, "y": 0.0, "z": 45.0 },
        "m_Scale": { "x": 10.0, "y": 1.0, "z": scale_z },
        "randomPositionAmount": 0.0,
    });
    ps
}

fn with(mut ps: Value, path: &str, v: f64) -> Value {
    *ps.pointer_mut(path).expect("field") = json!(v);
    ps
}

#[test]
fn a_system_without_a_shape_module_emits_from_its_plane() {
    assert_eq!(shape_reach(Some(&bare())), Some("point"));
    let mut off = bare();
    off["ShapeModule"] = json!({ "enabled": false, "type": 0 });
    assert_eq!(shape_reach(Some(&off)), Some("point"));
    assert_eq!(shape_reach(None), None);
}

#[test]
fn a_system_that_moves_its_particles_or_leaves_them_in_the_world_stays_nowhere() {
    for base in [bare(), shape(5, 0.0)] {
        assert!(shape_reach(Some(&base)).is_some());
        for space in [1, 2] {
            let mut ps = base.clone();
            ps["moveWithTransform"] = json!(space);
            assert_eq!(shape_reach(Some(&ps)), None, "space {space}");
        }
        let mut unsaid = base.clone();
        unsaid
            .as_object_mut()
            .expect("system")
            .remove("moveWithTransform");
        assert_eq!(shape_reach(Some(&unsaid)), None);
        for field in ["startSpeed", "gravityModifier"] {
            for moving in [
                json!({ "minMaxState": 0, "scalar": 0.5, "minScalar": 0.0 }),
                json!({ "minMaxState": 3, "scalar": 0.0, "minScalar": -0.5 }),
                json!({ "minMaxState": 3, "scalar": 0.5, "minScalar": 0.0 }),
                json!({ "minMaxState": 1, "scalar": 0.0, "minScalar": 0.0 }),
                json!({ "minMaxState": 2, "scalar": 0.0, "minScalar": 0.0 }),
                json!({ "scalar": 0.0, "minScalar": 0.0 }),
                json!({ "minMaxState": 0 }),
                json!({ "minMaxState": 3, "scalar": 0.0 }),
            ] {
                let mut ps = base.clone();
                ps["InitialModule"][field] = moving.clone();
                assert_eq!(shape_reach(Some(&ps)), None, "{field} {moving}");
            }
            let mut two = base.clone();
            two["InitialModule"][field] =
                json!({ "minMaxState": 3, "scalar": 0.0, "minScalar": 0.0 });
            assert!(
                shape_reach(Some(&two)).is_some(),
                "{field} between two zeros"
            );
            let mut gone = base.clone();
            gone["InitialModule"]
                .as_object_mut()
                .expect("module")
                .remove(field);
            assert_eq!(shape_reach(Some(&gone)), None, "{field} missing");
        }
        for module in [
            "VelocityModule",
            "ForceModule",
            "NoiseModule",
            "ClampVelocityModule",
            "InheritVelocityModule",
            "ExternalForcesModule",
            "CollisionModule",
            "SubModule",
            "TrailModule",
            "TriggerModule",
        ] {
            let mut ps = base.clone();
            ps[module] = json!({ "enabled": true });
            assert_eq!(shape_reach(Some(&ps)), None, "{module}");
            ps[module] = json!({ "enabled": false });
            assert!(shape_reach(Some(&ps)).is_some(), "{module} off");
        }
        let mut other = base.clone();
        other["RotationModule"] = json!({ "enabled": true });
        other["SizeModule"] = json!({ "enabled": true });
        assert!(shape_reach(Some(&other)).is_some());
    }
}

#[test]
fn a_cone_base_a_circle_and_a_box_of_no_depth_are_flat() {
    for kind in [4, 10] {
        assert_eq!(
            Some("plane"),
            shape_reach(Some(&shape(kind, 1.0))),
            "type {kind}"
        );
    }
    for kind in [5, 15, 16] {
        assert_eq!(
            Some("plane"),
            shape_reach(Some(&shape(kind, 0.0))),
            "type {kind}"
        );
        assert_eq!(
            None,
            shape_reach(Some(&shape(kind, 0.5))),
            "type {kind} with depth"
        );
    }
}

#[test]
fn every_other_shape_type_is_not_flat() {
    for kind in [0, 1, 2, 3, 6, 7, 8, 9, 11, 12, 13, 14, 17, 18, 19, 20] {
        assert_eq!(None, shape_reach(Some(&shape(kind, 0.0))), "type {kind}");
    }
}

#[test]
fn a_shape_off_the_plane_turned_out_of_it_or_scattered_is_not_flat() {
    let flat = shape(5, 0.0);
    assert_eq!(Some("plane"), shape_reach(Some(&flat)));
    for path in [
        "/ShapeModule/m_Position/z",
        "/ShapeModule/m_Rotation/x",
        "/ShapeModule/m_Rotation/y",
        "/ShapeModule/randomPositionAmount",
    ] {
        assert_eq!(
            None,
            shape_reach(Some(&with(flat.clone(), path, 0.25))),
            "{path}"
        );
    }
    assert_eq!(
        Some("plane"),
        shape_reach(Some(&with(flat.clone(), "/ShapeModule/m_Rotation/z", 0.25)))
    );
    assert_eq!(
        Some("plane"),
        shape_reach(Some(&with(flat.clone(), "/ShapeModule/m_Position/x", 0.25)))
    );
    assert_eq!(
        Some("plane"),
        shape_reach(Some(&with(flat, "/ShapeModule/m_Position/y", 0.25)))
    );
}

#[test]
fn a_shape_with_a_field_missing_is_not_flat() {
    for gone in [
        "m_Position",
        "m_Rotation",
        "m_Scale",
        "randomPositionAmount",
        "type",
    ] {
        let mut ps = shape(5, 0.0);
        ps["ShapeModule"]
            .as_object_mut()
            .expect("module")
            .remove(gone);
        assert_eq!(None, shape_reach(Some(&ps)), "{gone}");
    }
}

#[test]
fn a_mesh_s_local_box_is_its_centre_then_its_extent() {
    let mesh = json!({ "m_LocalAABB": {
        "m_Center": { "x": 1.5, "y": -2.0, "z": 0.25 },
        "m_Extent": { "x": 4.0, "y": 5.0, "z": 6.0 },
    } });
    assert_eq!(local_aabb(&mesh), Some([1.5, -2.0, 0.25, 4.0, 5.0, 6.0]));
}

#[test]
fn a_mesh_without_a_whole_box_has_none() {
    assert_eq!(local_aabb(&json!({})), None);
    assert_eq!(
        local_aabb(&json!({ "m_LocalAABB": { "m_Center": { "x": 0.0, "y": 0.0, "z": 0.0 } } })),
        None
    );
    let partial = json!({ "m_LocalAABB": {
        "m_Center": { "x": 0.0, "y": 0.0, "z": 0.0 },
        "m_Extent": { "x": 1.0, "y": 1.0 },
    } });
    assert_eq!(local_aabb(&partial), None);
}
