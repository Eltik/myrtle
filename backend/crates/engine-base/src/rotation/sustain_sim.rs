//! Rotation-sustainability check over a week of 12h blocks at game-true morale rates

use std::collections::{HashMap, HashSet};

use myrtle_gamedata_raw::tables::building::BuildingDataFile;

use crate::registry::{BuffResolutionStrategy, TargetedMoraleEffect};
use crate::rotation::shift::ShiftRotation;
use crate::scoring::clause::{ClauseKind, Metric, clauses_from_strategy};
use crate::types::{OperatorBaseProfile, UserBuilding};

pub const MORALE_MAX: f64 = 24.0;
const GAME_BASE_MORALE_DRAIN: f64 = 1.0;
const MIN_MORALE_DRAIN: f64 = 0.05;
/// Hours between two rotates
pub const SHIFT_HOURS: f64 = 12.0;
pub const SIM_HORIZON_HOURS: f64 = 168.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    HoldsUp,
    Depletes,
}

#[derive(Debug, Clone)]
pub struct DepletedOperator {
    pub char_id: String,
    pub at_hours: f64,
    pub slot_id: String,
}

#[derive(Debug, Clone)]
pub struct SustainabilityReport {
    pub verdict: Verdict,
    pub horizon_hours: f64,
    /// First depletion per operator
    pub depleted: Vec<DepletedOperator>,
    /// Peak resting operators the dorms could not seat at once
    pub dorm_overflow: usize,
    pub timeline: Vec<OperatorMoraleTimeline>,
    pub facilities: Vec<FacilityOutput>,
}

/// One production room's totals over the horizon
#[derive(Debug, Clone)]
pub struct FacilityOutput {
    pub slot_id: String,
    pub room_type: String,
    pub formula_type: Option<String>,
    /// In each room's own resource
    pub lmd: f64,
    pub gold: f64,
    pub exp: f64,
    pub idle_hours: f64,
}

/// Morale sampled at every 12h block boundary
#[derive(Debug, Clone)]
pub struct OperatorMoraleTimeline {
    pub char_id: String,
    pub home_slot_id: String,
    pub samples: Vec<f64>,
}

/// Working drain at game rates, points/h
#[must_use]
pub fn game_morale_drain(op: &OperatorBaseProfile, morale_drains: &HashMap<String, f64>) -> f64 {
    let modifier: f64 = op
        .available_buffs
        .iter()
        .filter_map(|b| morale_drains.get(b))
        .sum();
    (GAME_BASE_MORALE_DRAIN + modifier).max(MIN_MORALE_DRAIN)
}

#[must_use]
pub fn sustains_24h_block(op: &OperatorBaseProfile, morale_drains: &HashMap<String, f64>) -> bool {
    sustains_hours(op, morale_drains, 2.0 * SHIFT_HOURS)
}

#[must_use]
pub fn sustains_hours(
    op: &OperatorBaseProfile,
    morale_drains: &HashMap<String, f64>,
    hours: f64,
) -> bool {
    game_morale_drain(op, morale_drains) * hours <= MORALE_MAX + 1e-9
}

/// Morale one cycle of `worked_shifts` shifts costs
#[must_use]
pub fn cycle_need(drain_per_hour: f64, worked_shifts: usize) -> f64 {
    #[allow(clippy::cast_precision_loss)]
    let hours = SHIFT_HOURS * worked_shifts as f64;
    (drain_per_hour * hours).min(MORALE_MAX)
}

struct OpSchedule {
    /// `None` = resting that shift
    works: [Option<String>; 3],
    drain: f64,
}

#[must_use]
pub fn synced_live_morale(building_json: &serde_json::Value) -> HashMap<String, f64> {
    crate::types::live_morale_snapshot(building_json)
        .into_iter()
        .map(|(id, s)| (id, s.morale))
        .collect()
}

/// Project snapshots to `now_unix`
#[must_use]
pub fn project_morale(
    snapshots: &HashMap<String, crate::types::MoraleSnapshot>,
    now_unix: i64,
    building: &UserBuilding,
    profiles: &[OperatorBaseProfile],
    building_data: &BuildingDataFile,
    morale_drains: &HashMap<String, f64>,
) -> HashMap<String, f64> {
    let dorms: HashMap<String, f64> = crate::rotation::dorms::dorm_list(building, building_data)
        .into_iter()
        .map(|d| (d.slot_id, d.recovery_per_hour))
        .collect();
    let working: HashMap<&str, &str> = building
        .rooms
        .iter()
        .filter(|r| r.room_type != "DORMITORY")
        .flat_map(|r| {
            r.current_operators
                .iter()
                .map(move |id| (id.as_str(), r.slot_id.as_str()))
        })
        .collect();
    let profile_of: HashMap<&str, &OperatorBaseProfile> =
        profiles.iter().map(|p| (p.char_id.as_str(), p)).collect();
    snapshots
        .iter()
        .map(|(id, snap)| {
            let hours = ((now_unix - snap.at_unix).max(0) as f64) / 3600.0;
            let projected = if let Some(rate) = dorms.get(&snap.room_slot) {
                snap.morale + rate * hours
            } else if working.contains_key(id.as_str()) {
                let drain = profile_of
                    .get(id.as_str())
                    .map_or(MIN_MORALE_DRAIN, |p| game_morale_drain(p, morale_drains));
                drain.mul_add(-hours, snap.morale)
            } else {
                snap.morale
            };
            (id.clone(), projected.clamp(0.0, MORALE_MAX))
        })
        .collect()
}

#[must_use]
pub fn simulate_rotation(
    rotation: &ShiftRotation,
    profiles: &[OperatorBaseProfile],
    building: &UserBuilding,
    building_data: &BuildingDataFile,
    registry: &HashMap<String, BuffResolutionStrategy>,
    morale_drains: &HashMap<String, f64>,
    targeted: &HashMap<String, TargetedMoraleEffect>,
) -> SustainabilityReport {
    simulate_rotation_from(
        rotation,
        profiles,
        building,
        building_data,
        registry,
        morale_drains,
        targeted,
        None,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn simulate_rotation_from(
    rotation: &ShiftRotation,
    profiles: &[OperatorBaseProfile],
    building: &UserBuilding,
    building_data: &BuildingDataFile,
    registry: &HashMap<String, BuffResolutionStrategy>,
    morale_drains: &HashMap<String, f64>,
    targeted: &HashMap<String, TargetedMoraleEffect>,
    initial_morale: Option<&HashMap<String, f64>>,
) -> SustainabilityReport {
    let profile_by_id: HashMap<&str, &OperatorBaseProfile> =
        profiles.iter().map(|p| (p.char_id.as_str(), p)).collect();

    let own_drain_increase = |id: &str| -> f64 {
        profile_by_id.get(id).map_or(0.0, |p| {
            p.available_buffs
                .iter()
                .filter_map(|b| building_data.buffs.get(b))
                .map(|buff| {
                    crate::registry::parse_morale_drain_increase(&buff.description).unwrap_or(0.0)
                        + crate::registry::parse_morale_loss_increase(&buff.description)
                            .unwrap_or(0.0)
                })
                .sum()
        })
    };
    let aura_total = |id: &str, metric: &Metric| -> f64 {
        profile_by_id.get(id).map_or(0.0, |p| {
            p.available_buffs
                .iter()
                .filter_map(|b| {
                    let buff = building_data.buffs.get(b)?;
                    let strategy = registry.get(b)?;
                    Some(
                        clauses_from_strategy(b, buff, strategy)
                            .into_iter()
                            .filter(|c| &c.metric == metric)
                            .filter(|c| matches!(c.kind, ClauseKind::SelfValue))
                            .map(|c| c.value)
                            .sum::<f64>(),
                    )
                })
                .sum()
        })
    };

    let mut room_aura: HashMap<(String, usize), f64> = HashMap::new();
    let mut dorm_aura_by_shift = [0.0f64; 3];
    for (k, shift) in rotation.shifts.iter().enumerate().take(3) {
        for room in shift.rooms.iter().filter(|r| r.active) {
            let aura: f64 = room
                .recommended
                .iter()
                .map(|id| aura_total(id, &Metric::MoraleDrainAura))
                .sum();
            if aura != 0.0 {
                room_aura.insert((room.slot_id.clone(), k), aura);
            }
            for id in &room.recommended {
                let d = aura_total(id, &Metric::DormRecoveryAura);
                if d > dorm_aura_by_shift[k] {
                    dorm_aura_by_shift[k] = d;
                }
            }
        }
    }

    let mut targeted_delta: HashMap<(String, usize), f64> = HashMap::new();
    for (k, shift) in rotation.shifts.iter().enumerate().take(3) {
        for room in shift.rooms.iter().filter(|r| r.active) {
            for owner_id in &room.recommended {
                let Some(p) = profile_by_id.get(owner_id.as_str()) else {
                    continue;
                };
                for b in &p.available_buffs {
                    let Some(eff) = targeted.get(b) else { continue };
                    let applies_here = building_data
                        .buffs
                        .get(b)
                        .is_some_and(|buff| buff.room_type == room.room_type);
                    if !applies_here {
                        continue;
                    }
                    match eff {
                        TargetedMoraleEffect::Rider {
                            target: Some(t),
                            delta,
                        } if room.recommended.contains(t) => {
                            *targeted_delta.entry((t.clone(), k)).or_insert(0.0) += delta;
                        }
                        TargetedMoraleEffect::NegatesOwnLoss { target: Some(t) }
                            if room.recommended.contains(t) =>
                        {
                            *targeted_delta.entry((t.clone(), k)).or_insert(0.0) -=
                                own_drain_increase(t);
                        }
                        TargetedMoraleEffect::NegatesFactionOwnLoss { faction } => {
                            for member in &room.recommended {
                                let is_kin = profile_by_id
                                    .get(member.as_str())
                                    .is_some_and(|m| m.faction_tags.iter().any(|t| t == faction));
                                if is_kin {
                                    *targeted_delta.entry((member.clone(), k)).or_insert(0.0) -=
                                        own_drain_increase(member);
                                }
                            }
                        }
                        TargetedMoraleEffect::SelfAuraImmunity => {
                            let aura = room_aura
                                .get(&(room.slot_id.clone(), k))
                                .copied()
                                .unwrap_or(0.0);
                            if aura != 0.0 {
                                *targeted_delta.entry((owner_id.clone(), k)).or_insert(0.0) -= aura;
                            }
                        }
                        TargetedMoraleEffect::SelfFormulaDrain { targets, delta } => {
                            let produces_target = room
                                .formula_type
                                .as_deref()
                                .is_some_and(|f| targets.iter().any(|t| t == f));
                            if produces_target {
                                *targeted_delta.entry((owner_id.clone(), k)).or_insert(0.0) +=
                                    delta;
                            }
                        }
                        _ => {}
                    }
                }
            }
        }
    }

    let cc_recovery_total = |id: &str, base_wide: bool| -> f64 {
        profile_by_id.get(id).map_or(0.0, |p| {
            p.available_buffs
                .iter()
                .filter_map(|b| {
                    let buff = building_data.buffs.get(b)?;
                    (buff.room_type == "CONTROL").then_some(())?;
                    let strategy = registry.get(b)?;
                    Some(
                        clauses_from_strategy(b, buff, strategy)
                            .into_iter()
                            .filter(|c| c.metric == Metric::MoraleRecovery { base_wide })
                            .filter(|c| matches!(c.kind, ClauseKind::SelfValue))
                            .map(|c| c.value)
                            .sum::<f64>(),
                    )
                })
                .sum()
        })
    };
    let mut cc_room_recovery = [0.0f64; 3];
    let mut base_wide_recovery = [0.0f64; 3];
    let mut cc_slot: [Option<String>; 3] = [None, None, None];
    for (k, shift) in rotation.shifts.iter().enumerate().take(3) {
        if let Some(cc) = shift
            .rooms
            .iter()
            .find(|r| r.room_type == "CONTROL" && r.active)
        {
            cc_slot[k] = Some(cc.slot_id.clone());
            cc_room_recovery[k] = cc
                .recommended
                .iter()
                .map(|id| cc_recovery_total(id, false))
                .sum();
            base_wide_recovery[k] = cc
                .recommended
                .iter()
                .map(|id| cc_recovery_total(id, true))
                .sum();
        }
    }

    let op_drain = |id: &str| -> f64 {
        profile_by_id.get(id).map_or(GAME_BASE_MORALE_DRAIN, |p| {
            game_morale_drain(p, morale_drains)
        })
    };

    let mut schedules: HashMap<String, OpSchedule> = HashMap::new();
    let mut dorm_cells: HashMap<(String, usize), Vec<String>> = HashMap::new();
    for (k, shift) in rotation.shifts.iter().enumerate().take(3) {
        for room in shift.rooms.iter().filter(|r| r.active) {
            if room.room_type == "DORMITORY" {
                dorm_cells.insert((room.slot_id.clone(), k), room.recommended.clone());
                continue;
            }
            for id in &room.recommended {
                let entry = schedules.entry(id.clone()).or_insert_with(|| OpSchedule {
                    works: [None, None, None],
                    drain: op_drain(id),
                });
                entry.works[k] = Some(room.slot_id.clone());
            }
        }
    }

    let mut planned_rest: [HashSet<String>; 3] = Default::default();
    let residents: HashMap<(String, usize), Vec<String>> = dorm_cells
        .into_iter()
        .map(|(key, ids)| {
            let (rotating, pure): (Vec<String>, Vec<String>) =
                ids.into_iter().partition(|id| schedules.contains_key(id));
            planned_rest[key.1].extend(rotating);
            (key, pure)
        })
        .collect();

    for id in &rotation.sustained {
        schedules.remove(id);
    }
    for id in &rotation.parked {
        schedules.remove(id);
    }

    let dorm_list = crate::rotation::dorms::dorm_list(building, building_data);
    let resident_aura = |slot: &str, k: usize, single: bool| -> f64 {
        residents.get(&(slot.to_string(), k)).map_or(0.0, |ids| {
            ids.iter()
                .filter_map(|id| profile_by_id.get(id.as_str()))
                .map(|p| {
                    if single {
                        crate::rotation::dorms::dorm_single_value(p, registry, building_data)
                    } else {
                        crate::rotation::dorms::dorm_aura_value(p, registry, building_data)
                    }
                })
                .fold(0.0, f64::max)
        })
    };

    let mut morale: HashMap<String, f64> = schedules
        .keys()
        .map(|id| {
            let start = initial_morale
                .and_then(|m| m.get(id))
                .copied()
                .unwrap_or(MORALE_MAX);
            (id.clone(), start)
        })
        .collect();
    let mut depleted: Vec<DepletedOperator> = Vec::new();
    let mut dorm_overflow = 0usize;
    let mut samples: HashMap<String, Vec<f64>> = schedules
        .keys()
        .map(|id| {
            (
                id.clone(),
                vec![morale.get(id).copied().unwrap_or(MORALE_MAX)],
            )
        })
        .collect();

    let level_of: HashMap<&str, i32> = building
        .rooms
        .iter()
        .map(|r| (r.slot_id.as_str(), r.level))
        .collect();
    let mut facility_acc: HashMap<String, FacilityOutput> = HashMap::new();

    const EPS: f64 = 1e-9;
    let work_drain = |id: &String, sched: &OpSchedule, k: usize| -> Option<f64> {
        let slot = sched.works[k].as_ref()?;
        let aura = room_aura.get(&(slot.clone(), k)).copied().unwrap_or(0.0);
        let recovery_aura = if cc_slot[k].as_deref() == Some(slot.as_str()) {
            cc_room_recovery[k]
        } else {
            base_wide_recovery[k]
        };
        let pair_delta = targeted_delta.get(&(id.clone(), k)).copied().unwrap_or(0.0);
        Some((sched.drain + aura - recovery_aura + pair_delta).max(MIN_MORALE_DRAIN))
    };
    let cycle_cost: HashMap<&String, f64> = schedules
        .iter()
        .map(|(id, sched)| {
            let hourly: f64 = (0..3).filter_map(|k| work_drain(id, sched, k)).sum();
            (id, (hourly * SHIFT_HOURS).min(MORALE_MAX))
        })
        .collect();

    let free_beds = |k: usize| -> usize {
        dorm_list
            .iter()
            .map(|d| {
                let held = residents.get(&(d.slot_id.clone(), k)).map_or(0, Vec::len);
                d.capacity.saturating_sub(held)
            })
            .sum()
    };

    let blocks = (SIM_HORIZON_HOURS / SHIFT_HOURS) as usize;
    for block in 0..blocks {
        let shift = block % 3;
        let t0 = block as f64 * SHIFT_HOURS;

        let mut alive_frac: HashMap<&str, f64> = HashMap::new();

        for (id, sched) in &schedules {
            let (Some(slot), Some(drain)) = (&sched.works[shift], work_drain(id, sched, shift))
            else {
                continue;
            };
            let m = morale.get_mut(id).expect("scheduled op has morale");
            let before = *m;
            *m = (before - drain * SHIFT_HOURS).max(0.0);
            alive_frac.insert(id.as_str(), (before / (drain * SHIFT_HOURS)).min(1.0));
            if before < drain * SHIFT_HOURS - EPS && !depleted.iter().any(|d| &d.char_id == id) {
                depleted.push(DepletedOperator {
                    char_id: id.clone(),
                    at_hours: t0 + before / drain,
                    slot_id: slot.clone(),
                });
            }
        }

        for room in rotation
            .shifts
            .get(shift)
            .map(|s| s.rooms.as_slice())
            .unwrap_or_default()
            .iter()
            .filter(|r| crate::util::is_production_room(&r.room_type))
        {
            let acc = facility_acc
                .entry(room.slot_id.clone())
                .or_insert_with(|| FacilityOutput {
                    slot_id: room.slot_id.clone(),
                    room_type: room.room_type.clone(),
                    formula_type: room.formula_type.clone(),
                    lmd: 0.0,
                    gold: 0.0,
                    exp: 0.0,
                    idle_hours: 0.0,
                });
            if !room.active || room.recommended.is_empty() {
                acc.idle_hours += SHIFT_HOURS;
                continue;
            }
            #[allow(clippy::cast_precision_loss)]
            let crew_frac = room
                .recommended
                .iter()
                .map(|id| alive_frac.get(id.as_str()).copied().unwrap_or(1.0))
                .sum::<f64>()
                / room.recommended.len() as f64;
            let level = level_of.get(room.slot_id.as_str()).copied().unwrap_or(1);
            let y = crate::scoring::yield_model::room_yield(
                &room.room_type,
                room.formula_type.as_deref(),
                level,
                room.efficiency.unwrap_or(0.0),
                0.0,
                room.recommended.len(),
                None,
            );
            let day_frac = SHIFT_HOURS / 24.0 * crew_frac;
            acc.lmd = y.lmd_per_day.mul_add(day_frac, acc.lmd);
            acc.gold = y.gold_per_day.mul_add(day_frac, acc.gold);
            acc.exp = y.exp_per_day.mul_add(day_frac, acc.exp);
            acc.idle_hours = SHIFT_HOURS.mul_add(1.0 - crew_frac, acc.idle_hours);
        }

        let must_rest_now = |id: &str| -> bool {
            schedules
                .get(id)
                .is_some_and(|s| s.works[(shift + 1) % 3].is_some())
        };
        let needs_bed = |id: &String, morale: &HashMap<String, f64>| {
            cycle_cost
                .get(id)
                .is_some_and(|cost| morale[id] < cost - EPS)
        };
        let planned_here = |id: &String| planned_rest[shift].contains(id);
        let morale_then_plan = |a: &&String, b: &&String| {
            morale[a.as_str()]
                .total_cmp(&morale[b.as_str()])
                .then_with(|| planned_here(b).cmp(&planned_here(a)))
                .then_with(|| a.cmp(b))
        };
        let mut resting: Vec<&String> = schedules
            .iter()
            .filter(|(id, s)| s.works[shift].is_none() && morale[id.as_str()] < MORALE_MAX)
            .map(|(id, _)| id)
            .collect();
        let next = (shift + 1) % 3;
        let due_next = schedules
            .iter()
            .filter(|(_, s)| s.works[next].is_none() && s.works[(shift + 2) % 3].is_some())
            .filter(|(id, _)| needs_bed(id, &morale))
            .count();
        let mut can_wait: Vec<&String> = resting
            .iter()
            .copied()
            .filter(|id| !must_rest_now(id) && needs_bed(id, &morale))
            .collect();
        can_wait.sort_by(morale_then_plan);
        let early: HashSet<&String> = can_wait
            .into_iter()
            .take(due_next.saturating_sub(free_beds(next))) // next block cannot seat these
            .collect();
        let tier = |id: &String| match (needs_bed(id, &morale), must_rest_now(id)) {
            (true, true) => 0,
            (true, false) if early.contains(id) => 1,
            (false, true) => 2,
            (true, false) => 3,
            (false, false) => 4,
        };
        resting.sort_by(|a, b| tier(a).cmp(&tier(b)).then_with(|| morale_then_plan(a, b)));
        let mut queue = resting.into_iter();
        let mut unseated = 0usize;
        for dorm in &dorm_list {
            let held = residents
                .get(&(dorm.slot_id.clone(), shift))
                .map_or(0, Vec::len);
            let free = dorm.capacity.saturating_sub(held);
            let rate = dorm.recovery_per_hour
                + resident_aura(&dorm.slot_id, shift, false)
                + dorm_aura_by_shift[shift];
            let single = resident_aura(&dorm.slot_id, shift, true);
            for taken in 0..free {
                let Some(id) = queue.next() else { break };
                let boost = if taken == 0 { single } else { 0.0 };
                let m = morale.get_mut(id.as_str()).expect("rester has morale");
                *m = (rate + boost).mul_add(SHIFT_HOURS, *m).min(MORALE_MAX);
            }
        }
        unseated += queue
            .filter(|id| must_rest_now(id) && needs_bed(id, &morale))
            .count();
        dorm_overflow = dorm_overflow.max(unseated);

        for (id, track) in &mut samples {
            track.push(morale.get(id.as_str()).copied().unwrap_or(MORALE_MAX));
        }
    }

    let flat = vec![MORALE_MAX; blocks + 1];
    let mut timeline: Vec<OperatorMoraleTimeline> = samples
        .into_iter()
        .map(|(char_id, track)| {
            let home = schedules
                .get(&char_id)
                .and_then(|s| {
                    let mut counts: HashMap<&String, usize> = HashMap::new();
                    for slot in s.works.iter().flatten() {
                        *counts.entry(slot).or_insert(0) += 1;
                    }
                    counts
                        .into_iter()
                        .max_by_key(|(slot, n)| (*n, std::cmp::Reverse(slot.as_str())))
                        .map(|(slot, _)| slot.clone())
                })
                .unwrap_or_default();
            OperatorMoraleTimeline {
                char_id,
                home_slot_id: home,
                samples: track,
            }
        })
        .collect();
    for ((slot, k), ids) in &residents {
        if *k != 0 {
            continue;
        }
        for id in ids {
            timeline.push(OperatorMoraleTimeline {
                char_id: id.clone(),
                home_slot_id: slot.clone(),
                samples: flat.clone(),
            });
        }
    }
    for id in &rotation.sustained {
        let home = rotation
            .shifts
            .first()
            .and_then(|s| {
                s.rooms
                    .iter()
                    .find(|r| r.recommended.iter().any(|o| o == id))
                    .map(|r| r.slot_id.clone())
            })
            .unwrap_or_default();
        timeline.push(OperatorMoraleTimeline {
            char_id: id.clone(),
            home_slot_id: home,
            samples: flat.clone(),
        });
    }

    depleted.sort_by(|a, b| {
        a.at_hours
            .partial_cmp(&b.at_hours)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.char_id.cmp(&b.char_id))
    });
    timeline.sort_by(|a, b| a.char_id.cmp(&b.char_id));
    let mut facilities: Vec<FacilityOutput> = facility_acc.into_values().collect();
    facilities.sort_by(|a, b| a.slot_id.cmp(&b.slot_id));
    SustainabilityReport {
        verdict: if depleted.is_empty() {
            Verdict::HoldsUp
        } else {
            Verdict::Depletes
        },
        horizon_hours: SIM_HORIZON_HOURS,
        depleted,
        dorm_overflow,
        timeline,
        facilities,
    }
}
