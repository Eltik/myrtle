use serde_json::json;
use unpacker::export::avg_effect::operator_counted;

// Alone in its binary: the switch is process state, and the other operator tests read it unset.
#[test]
fn the_switch_leaves_a_rate_over_distance_on_the_old_count() {
    let sys = json!({ "emission": { "enabled": true, "rate": { "mode": "const", "v": 10.0 } }, "duration": 5.0, "looping": true, "maxParticles": 100, "rateOverDistance": { "mode": "const", "v": 0.02 } });
    let mut ps = json!({
        "looping": true,
        "prewarm": false,
        "simulationSpeed": 1.0,
        "startDelay": { "minMaxState": 0, "scalar": 0.0 },
        "EmissionModule": { "rateOverTime": { "minMaxState": 0, "scalar": 10.0 }, "m_Bursts": [], "rateOverDistance": { "minMaxState": 0, "scalar": 2.0 } },
    });
    assert!(operator_counted(&sys, &ps));
    // SAFETY: the only test in this binary, so no other thread reads the environment.
    unsafe { std::env::set_var("DYNCHAR_OP_ROAM", "0") };
    assert!(!operator_counted(&sys, &ps));
    ps["EmissionModule"]["rateOverDistance"]["scalar"] = json!(0.0);
    assert!(
        operator_counted(&sys, &ps),
        "a system with no rate over distance is untouched"
    );
}
