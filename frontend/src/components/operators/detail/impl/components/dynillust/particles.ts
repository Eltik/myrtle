import * as PIXI from "pixi.js";
import { type DecodedImage, decodedSize, loadDecoded } from "#/lib/utils";
import type { IAnimationBounds } from "../chibi/helpers";
import { baseTextureOf, maskTextureOf } from "../chibi/helpers";
import { GrabMesh } from "./grabMesh";
import { type GrabParams, type GrabTextures, grabMoved, grabParams, grabShader, type IGrab, setGrabTime } from "./grabPass";
import { applyPassState, type IPassState, passOut } from "./passState";
import { DISSOLVE_EVEN_ON, pooledTextureURL, ROUND_EVEN_GLSL, sampleColorCurve } from "./sceneMesh";
import { inheritBirth, moduleMatrix, type StageLawWide, type StageWords, stageBasis, stageWideStep, type WideWorld, wideScrollTick, wideWorld, wordsBasis } from "./stageLawModules";
import { circleLocal, type LaneBody, type LaneCurve, type LaneMods, type LaneNoise, type LaneVelocity, type LaneWorld, laneAnim, laneCurve, laneMove, lanePreStep, laneSized, noiseOffsets, noiseScroll, seedDraws, shapeFinish, VELOCITY_DRAW } from "./uiLaneModules";

/**
 * Live simulator for the Unity ParticleSystems in `dyn_illust_*` prefabs (bubbles, sparkles,
 * embers, motes). The unpacker exports an approximation of each emitter to
 * `…[particles].json` (+ `…[particles]/<n>.png`); re-simulated here as billboarded sprites in
 * the same space as the scene meshes (spine-authored px, Y-up, origin at skeleton root).
 * Covers emission, shape, start speed/size/colour, colour/size-over-life, velocity, rotation.
 * A hard global particle cap keeps it cheap.
 */

// Exported JSON value shapes, see assets/.../particle_export_spec.md

export type MMScalar = { mode: "const"; v: number } | { mode: "range"; min: number; max: number } | { mode: "curve"; curve: ICurvePoint[] } | { mode: "rangeCurve"; min: ICurvePoint[]; max: ICurvePoint[] };

/** Story: the keys a table was cut from, `[time, value, inSlope, outSlope]` rows; `s` is the scalar Unity folds in, `m` and `a` take the read to the table's unit, `p` marks Unity's polynomial form. */
export interface ICurveKeys {
    keys: number[][];
    s: number;
    m: number;
    a?: number;
    p?: boolean;
}

export type IAxisKeys = ICurveKeys | { c: number };

interface ICurvePoint {
    t: number;
    v: number;
    k?: ICurveKeys;
}

interface IVolPoint {
    t: number;
    x: number;
    y: number;
    k?: { ax: IAxisKeys[]; b: number[][] };
}

/** Unity `MinMaxGradient`. `twoColors` is `RandomBetweenTwoColors`: each particle
 *  draws ONE colour uniformly between the two authored endpoints at birth (Skadi2
 *  iteration's `xian` threads are authored red->cyan; taking only the "max" side
 *  locked every thread cyan). Constant/gradient states are unchanged. */
export type MMColor =
    | { mode: "color"; r: number; g: number; b: number; a: number }
    | { mode: "twoColors"; min: IRGBA; max: IRGBA }
    | { mode: "gradient"; stops: IColorStop[]; table?: boolean; stopsMin?: IColorStop[]; stopsFixed?: IColorStop[]; pick?: boolean; keys?: IJointKeys; keysMin?: IJointKeys; bakePair?: boolean };

interface IColorStop {
    t: number;
    r: number;
    g: number;
    b: number;
    a: number;
}

export interface IParticleSystemData {
    name?: string;
    sort: number;
    /** True when the material is a plain display program (`Additive`, `AlphaBlend`,
     *  `RGBsplit`), whose `_MainTex` is the picture the system shows and never a flow or
     *  distortion input. The flow-map and desaturated-panel rules are scoped away from such
     *  systems (see `displayTexOn`). Absent in older exports, which keeps them as they were. */
    displayTex?: boolean;
    /** Depth relative to the skeleton root in Unity units, positive when the emitter is
     *  FARTHER from the camera than the character. Decides the seat of a system whose `sort`
     *  ties `characterSort` (see `behindCharacter`). Absent in older exports. */
    zRel?: number | null;
    /** `[particles]` texture index, or null when the material carries no `_MainTex` -
     *  an UNTEXTURED material, which Unity draws in its own colour (see the mesh-render
     *  handling in {@link loadParticles}). */
    tex: number | null;
    /** Untextured systems only: the texture slots the material's shader DECLARES and the
     *  subset it BINDS, from the exporter's `m_TexEnvs` census. Tells a colour program whose
     *  main sampler is merely unbound (Virtuosa's `quad_p` declares `_MainTex`) from a
     *  distortion-only program (Shu "nlc#1" `wave_distub_*` declares `_DisturTex` and
     *  `_MaskTex`, no `_MainTex`), see `isDistortionOnlyMaterial`. Absent in older exports. */
    matTexSlots?: { declared: string[]; bound: string[] } | null;
    /** Mesh-render-mode geometry (ice crystals, ribbons): flat mesh-LOCAL triangle
     *  geometry the exporter emits for `renderMode:"mesh"` systems. Each particle
     *  instances it, scaled by the particle's size. Absent for billboard/stretch. */
    mesh?: IStoryMesh;
    meshes?: (IStoryMesh | null)[];
    meshWeights?: number[];
    blend: "additive" | "normal";
    renderMode?: string;
    /** Unity `ParticleSystemRenderer.pivot` - the quad's pivot as a MULTIPLIER of particle
     *  size, `[x, y]` in Unity's Y-UP frame. Unity holds the pivot at the particle's position
     *  and rotates the quad about it, so this both offsets the sprite and moves its rotation
     *  centre. Absent (the overwhelming majority) means the centred default. */
    pivot?: [number, number] | null;
    /** Story effects only: a billboard moves by +pivot x size, as Unity does. */
    pivotUnity?: boolean;
    /** Story effects only: skip the long-life velocity gate and the grey-cell blanking. */
    storyExact?: boolean;
    /** Story effects only: the material's draw pass, drawn with exactly these factors, operations and colour mask. */
    pass?: IPassState | null;
    /** Story effects only: Unity sub-emitters, by export index of the child system. */
    subEmitters?: { sys: number; type: "birth" | "death" }[] | null;
    pos: [number, number];
    rot?: number;
    duration: number;
    looping: boolean;
    /** Cinematic start delay (s): the emitter stays dormant until the system's elapsed
     *  time reaches this, then begins as if just created. The `_Start` cinematic gates its
     *  effect groups (`_delayTime` activators + `m_IsActive` switch-ons) - e.g. the apple's
     *  golden sparks fire at ~6–7s when it falls, not at t=0. Absent/0 = emit immediately. */
    delay?: number;
    /** Story: the lower end of a start delay Unity draws between two constants at each play; `delay` is the upper. */
    delayMin?: number;
    /** Unity's main-module `simulationSpeed`: the multiple of REAL time this system's own
     *  clock advances at. It scales everything downstream of the clock - the emission
     *  interval, particle age, every over-lifetime curve, rotation and velocity - so a
     *  system authored at 0.3 ran 3.3x too fast while we ignored it. Absent = 1 (Unity's
     *  default), which is the overwhelming majority. */
    simSpeed?: number;
    /** Unity's main-module `prewarm`: a LOOPING system opens already in steady state, as if
     *  it had run one full `duration` before t=0, instead of building up from empty.
     *  Absent = false. */
    prewarm?: boolean;
    prewarmSec?: number;
    /** Operator systems: the wake time without the start delay, which Play counts on the system's own clock and does not draw on a prewarm system. */
    warmDelay?: number;
    uiWarm?: boolean;
    /** Story: a canvas system played again by its own node's activation under a running UIParticle, which neither clears nor pauses it: Play's pre-roll is kept, not the renderer's first frame. */
    uiReplay?: boolean;
    uiCameraFrame?: boolean;
    uiStretch?: { l2w: number[]; lossy: number[]; toPx: number[] } | null;
    emitLaw?: boolean;
    emitDelay?: number[];
    emitRepeat?: number[][];
    birthSpread?: boolean;
    subId?: number;
    subLinks?: { childId: number; probability: number }[] | null;
    simulationSpace?: "local" | "world";
    maxParticles: number;
    gravity?: MMScalar;
    /** Story effects only: gravity is in world units, so it does not scale with the hierarchy. */
    gravityWorld?: boolean;
    /** Story: `gravity` is drawn per particle (a range at birth) or at the system's cycle position (a curve), as Unity does. */
    gravityPerParticle?: boolean;
    /** Story: a stretched billboard or trail takes its own drift (`velocityOverLife.curve`) as its velocity, not the representative `x`/`y`. */
    volStretch?: boolean;
    /** Story: a random-between `velocityClamp.magnitude` is drawn per particle, as Unity does. */
    clampPerParticle?: boolean;
    lifetime: MMScalar;
    startSpeed: MMScalar;
    startSize: MMScalar;
    /** Unity `size3D`'s separate HEIGHT scalar (px). Exported only when the system
     *  authors a genuinely non-uniform particle, so the quad is `startSize` wide and
     *  `startSizeY` tall instead of square - Mlynar's `fangkuai_*` city slabs are
     *  0.5 × 2.0 units, a 1:4 bar that a single scalar renders 4× too short. */
    startSizeY?: MMScalar | null;
    startSize3?: boolean;
    cull?: number;
    startRotation?: MMScalar;
    /** Unity `rotation3D` start rotations about X and Y (degrees), emitted only under the
     *  exporter's `DYNCHAR_TUMBLE`: a per-particle random tumble the flat quad cannot show.
     *  The viewer's `?tumble=1` arm foreshortens the quad by |cos| of each (see `tumbleOf`). */
    startRotationX?: MMScalar;
    startRotationY?: MMScalar;
    startColor?: MMColor;
    /** The material's `_TintColor`, ALREADY doubled by the exporter - Torappu's ports of
     *  Unity's legacy particle shaders sample `2 × _TintColor × vertexColor × tex`, which
     *  is why every one of them declares the property's default as (0.5, 0.5, 0.5, 0.5).
     *  Exported only when the material is authored AWAY from that neutral (`null`
     *  otherwise), so every already-faithful system is untouched. Mlynar's `bao_01`
     *  transformation blast is (1, 1, 1, 1) - double-neutral in all four channels - so
     *  its additive output (`rgb × a`) is 4× what an untinted draw produces. */
    tint?: [number, number, number, number] | null;
    /** The RAW, UNDOUBLED `_TintColor` of a NON-additive plain-mode material, null at the
     *  neutral. `tint` is gated on additive, so alpha-blend systems carry nothing and we
     *  multiply by 1, while both Unity programs compute `2 * _TintColor` identically
     *  (`vs_COLOR0 = in_COLOR0 * _TintColor` then `vs_COLOR0 + vs_COLOR0`). Applied only
     *  under `?abtint=1`; the renderer owns the x2 and the alpha clamp. */
    abTint?: [number, number, number, number] | null;
    emission: {
        rate?: MMScalar;
        bursts?: { t: number; count: number; parts?: number[]; draws?: number[][]; src?: number[] }[];
        lawBursts?: { t: number; count: number; parts?: number[]; draws?: number[][]; src?: number[] }[];
        fileBursts?: { t: number; count: number; parts?: number[]; draws?: number[][]; src?: number[] }[];
    };
    /** The `_Start` cinematic's ANIMATED emission rate (particles/s over absolute
     *  cinematic seconds), when a clip drives `EmissionModule.rateOverTime` directly -
     *  Mlynar's sword-flourish confetti/stars have serialized rates of 60–150/s that
     *  the clips hold at 0 outside the ~7–13s flourish. Replaces the constant rate. */
    rateCurve?: ICurvePoint[] | null;
    /** `EmissionModule.rateOverDistance`, particles per PX of emitter travel - trail
     *  emission for rigs riding a moving anchor (Virtuosa's falling-apple comet dust,
     *  rate-over-TIME 0). Applied on the emitter container's per-frame movement. */
    rateOverDistance?: MMScalar | null;
    /** Story effects only: a World system's continuous spawns sit along the emitter's path over the frame, as Unity places them. */
    distancePath?: boolean;
    /** Story effects only: px per world unit of a system that reads its emitter's velocity; the stage then writes `storyAt` each step. */
    emitterUnit?: number;
    /** Story effects only: the emitter node's world place, px, y up. */
    storyAt?: readonly number[] | null;
    /** Story effects only: the transform routine's words for the system's chain as the stage poses it this frame (its world place in world units), where the exported ones do not stand. */
    storyWords?: StageWords | null;
    /** Story effects only: a Local Birth parent's chain words as the stage poses them, which turn its particles' local velocity into the word its law children inherit. */
    storyKidWords?: StageWords | null;
    /** Story canvas systems only: the place its UIParticle's Set stored, which a prewarm system's first canvas frame takes its emitter velocity from. */
    storySet?: readonly number[] | null;
    shape?: { type: string; radius?: number; radiusThickness?: number; angleDeg?: number; arcDeg?: number; box?: [number, number]; scale?: [number, number]; posOffset?: [number, number]; rotDeg?: number; cone3d?: ICone3d };
    /** Faithful screen-space (Y-up) cone emission direction for camera-facing (tilted)
     *  emitters whose flat `rot` is degenerate. Exported ONLY for such cones (Skadi2's
     *  `xiaoyu`/`guang` red streaks); when present the cone aims along it instead of the
     *  `rot`-derived "local +Y" direction. Absent -> byte-identical legacy path. */
    emitDir?: [number, number] | null;
    /** Screen images (Y-up px per local unit, scale stripped) of a LOCAL-aligned mesh
     *  emitter's x and y axes, `[bx.x, bx.y, by.x, by.y]`, exported only when the emitter is
     *  turned out of the screen plane (foreshortened, edge-on or mirrored). Absent for every
     *  in-plane emitter, which keeps the z-angle path byte-identical. */
    meshBasis?: [number, number, number, number] | null;
    /** Story: Unity's alignment frame times the scaling mode's scale over the one `startSize` carries, row-major 3x3, Y-up. */
    alignFrame?: number[] | null;
    /** Story: Unity `rotation3D` start rotations about X and Y (degrees). */
    startRotation3?: { x?: MMScalar | null; y?: MMScalar | null } | null;
    /** Story: separate-axes rotation over lifetime about X and Y (deg/s). */
    rotOverLife3?: { x?: MMScalar | null; y?: MMScalar | null } | null;
    /** Story: Unity `size3D` depth (px) of a mesh particle. */
    startSizeZ?: MMScalar | null;
    /** Story: the scaling mode's scale, applied inside the particle's turn; `alignFrame` is then the bare alignment frame. */
    alignScale?: number[] | null;
    /** Story: the frame and the angle (degrees) folded into a flat Local billboard's start rotation; a system Unity turns per axis (its builders' 3D form even at zero X and Y); the system's own axes; a UI prefab's node. */
    foldFrame?: number[] | null;
    foldTurn?: number;
    turn3D?: boolean;
    cue?: { axes3?: number[][] | null } | null;
    uiNode?: number;
    uiSort?: number;
    uiLane?: IUiLane | null;
    /** Story: Unity's own shape draw in 3D, carried through the emitter's matrix. */
    spawn3?: IStorySpawn | null;
    /** Story: the share of particles whose start rotation and spin Unity turns the other way. */
    flipRotation?: number;
    /** Story effects only: the main tiling a clip drives, `[scaleX, scaleY, offsetX, offsetY]`, set by the stage each step. */
    storyST?: number[] | null;
    uvScroll?: IUvScroll | null;
    culling?: IStoryCulling | null;
    /** Story effects only: a clip drives this system's properties, and its pre-roll asks for the values it woke with (`true`), then for the clip's again. */
    storyPose?: (warm: boolean) => void;
    /** Story effects only: a sub-emitter past its parent's second link keeps no emission remainder; Unity rebuilds it from the clock at these scalar rates, per second and per px. */
    subTally?: [number, number];
    /** Story effects only: the start lifetime scalar of a sub-emitter; Unity bears nothing in it while its parent still owes that much time or more. */
    subLife?: number;
    /** Story effects only: a sub-emitter's start delay between two constants in Unity's own order, drawn on the parent particle's delay word. */
    subDelay?: [number, number] | null;
    /** Story effects only: px per world unit of a sub-emitter that counts births over its parent particle's travel. */
    subUnit?: number;
    /** Story effects only: a camera-facing quad in a turned Local container, sized by its node's own width and height ratios now; the stage sets it each step. */
    viewScale?: [number, number] | null;
    /** Story effects only: the effect root's place in the frame holding the emitter's container, set by the stage. */
    storyRoot?: readonly number[] | null;
    /** Story effects only: the cue root (y-up px) a World law system's bodies carry, as the engine's record place does; the stage sets it with the words posed there. */
    storyLawRoot?: readonly number[] | null;
    /** Story UI only: px per world unit of the UIParticle's frame a World law system's bodies are posed in, its root then three px (`storyLawRoot`, the frame's world place times this); the rig sets both each frame. */
    storyLawUnit?: number;
    /** Story UI only: px per world unit of the UIParticle's frame, where a World system's births step back along its travel. */
    emitterPx?: number;
    /** Story UI only: the bake sorts the triangles by each particle's world z, its law body's. */
    uiWorldDepth?: boolean;
    /** Story effects only: a Local system whose living particles turn with `spawn3.lin`. */
    localSpun?: boolean;
    /** Story: the eight custom vertex-stream floats in payload order, each read per particle. */
    customData?: (MMScalar | null)[] | null;
    /** Story: the share of particles whose quad reads its texture mirrored along U, and along V. */
    flip?: [number, number] | null;
    /** Story: a stretched billboard runs back from the particle, as Unity builds it. */
    stretchHead?: boolean;
    exactST?: boolean;
    /** Story: what Unity simulates in depth, read through `spawn3.lin`; a stretched quad shortens and skews by it. */
    depth?: IStoryDepth | null;
    /** Story: a billboard whose alignment frame is built from each particle's velocity, as Unity's Velocity alignment does. */
    alignVelocity?: boolean;
    /** Unity `StretchedBillboard` renderer scales (`renderMode:"stretch"` only). The quad is
     *  elongated along the particle's screen velocity to `|lengthScale|·size + velocityScale·speed`
     *  px (the px unit cancels, so no world->screen conversion). `lengthScale` is the size-proportional
     *  stretch (the dominant term for nearly every system - rain, embers), `velocityScale` the
     *  speed-proportional one (only Angelina's skin uses it). Absent -> Unity defaults (lengthScale 2,
     *  velocityScale 0). This replaces a single invented speed factor that over-stretched fast,
     *  tiny specks into long foreground streaks. */
    stretch?: { lengthScale: number; velocityScale: number; cameraVelocityScale: number; unit?: number } | null;
    colorOverLife?: MMColor | null;
    sizeOverLife?: ICurvePoint[] | null;
    sizeOverLifeMin?: ICurvePoint[] | null;
    sizeAxes?: { y: MMScalar; z?: MMScalar } | null;
    maxWorldSize?: number | null;
    /** Unity `velocityOverLifetime`, in px/s. `x`/`y` are the representative (largest)
     *  vector, used where a single constant is needed (stretch length, spawn-cull
     *  trajectory, pile-density). `space:"screen"` means the exporter already projected
     *  the authored LOCAL 3-vector through the emitter's full world basis into the
     *  screen (Y-up) frame - the `rot` rotation below must NOT be re-applied. `curve`
     *  is the per-lifetime vector at normalized particle age; without it the drift is
     *  the constant `x`/`y` (the legacy shape). Skadi2 iteration's crown ring is the
     *  case both parts exist for: its x and z axes trace a CIRCLE over the lifetime,
     *  which flattening to one number turned into a straight drift ("2–3 loose birds"). */
    velocityOverLife?: { x: number; y: number; space?: string; curve?: IVolPoint[]; curveMin?: IVolPoint[] } | null;
    /** Unity `ForceModule` - a constant ACCELERATION in px/s², integrated into the
     *  particle's velocity every frame (unlike {@link velocityOverLife}, which is a
     *  velocity offset). `space:"screen"` is a local force the exporter already projected
     *  through the emitter's world basis; `space:"world"` is world-aligned already. Drives
     *  the slow lateral drift on Skadi the Corrupting Heart's thread/fish systems. */
    forceOverLife?: { x: number; y: number; space?: string; curve?: IVolPoint[]; curveMin?: IVolPoint[] } | null;
    /** Unity `ClampVelocityModule` ("Limit Velocity over Lifetime"): a per-step
     *  damped speed clamp. `magnitude` is the speed LIMIT (px/s) over normalized
     *  life; each frame a particle over the limit has its velocity lerped toward
     *  the limit by `dampen`. Mlynar's `weapon_star_*` glint uses a huge startSpeed
     *  reined in by this clamp into a tight stationary cluster - without it the
     *  burst scatters into faint motes. Absent for systems with no such module. */
    velocityClamp?: { dampen: number; magnitude: MMScalar; drag?: MMScalar | null; dragSize?: boolean; dragSpeed?: boolean; unit?: number; local?: boolean } | null;
    /** Unity `rotationOverLifetime`, ANGULAR VELOCITY in deg/s, sampled at normalized life.
     *  Usually a CURVE (0 at birth, ramping later), so it must be integrated per frame - a
     *  constant at the curve's peak spins the particle from birth and visibly tumbles
     *  long-lived sprites (Virtuosa's falling apple). Older exports emit a bare number;
     *  {@link rotRateAt} accepts both. */
    rotOverLifeDegPerSec?: number | MMScalar | null;
    /** `_MainTex_ST` UV tiling/offset `[scaleX, scaleY, offsetX, offsetY]` from the
     *  material. When present the emitter crops its sprite to this sub-rectangle of
     *  the (flipbook-atlas) texture - the material's way of selecting ONE cell
     *  without a Texture Sheet module. Ignoring it draws the whole atlas as one
     *  giant sprite (Hoshiguma the Breacher's wave "plumes"). See {@link cropByMainST}. */
    mainST?: [number, number, number, number];
    /** Story: `Dissolve Add (VertexColor Major)`, whose vertex alpha is the dissolve threshold. */
    vertexDissolve?: { tex: number | null; st: [number, number, number, number]; border: number } | null;
    /** Ancestor GameObject-name chain (nearest->root) from the Unity prefab. When
     *  one of these names is a real spine bone, the emitter is parented under that
     *  bone (spine-unity's `SkeletonUtilityBone`, named after the bone) and its
     *  effect drifts with the character's idle sway in-game - see {@link driftWithBone}. */
    boneChain?: string[];
    /** Explicit spine-bone attachment from a serialized spine-unity `BoneFollower`
     *  on the effect rig's clone root (the director-instantiated `_effects`, e.g.
     *  Virtuosa's entrance `start_apple_01(Clone)` -> `L_C_Apple_F`). The rig's
     *  baked `pos` is only an editor pose the follower overrides at runtime - the
     *  emitter's true position is `bone(t) + followOffset`. Only used when the
     *  `boneChain` heuristic can't attach (no ancestor names a real bone); see
     *  {@link driftWithBone}. */
    followBone?: string | null;
    /** The follower's `followBoneRotation`: false = translation-only tracking. */
    followBoneRot?: boolean;
    /** Emitter offset (export px, Y-up) within the followed rig. */
    followOffset?: [number, number] | null;
    noise?: INoise | null;
    /** Story effects only: Unity `sortMode`, 2 OldestInFront, 3 YoungestInFront; 4 Depth draws the particle farthest along the camera's axis first, and so does 1 Distance: under an orthographic camera Unity keys both by the depth along its axis. */
    sortMode?: number;
    /** Story effects only: the system keeps Unity's particle array order and single-precision ages and sorts with Unity's sorter; the value is the story camera's near plane in world units, where the depth key starts. */
    arrayOrder?: number;
    stepAge?: boolean;
    /** Story effects only: Unity applies it in World simulation alone; only `initial` is drawn. */
    inheritVelocity?: { mode: "initial" | "current"; k: number; kMin?: number } | null;
    trail?: ITrail | null;
    sheet?: { tilesX: number; tilesY: number; frameOverTime?: ICurvePoint[] | null; cycles?: number; frameMin?: ICurvePoint[] | null; startFrame?: MMScalar | null; row?: number | "random"; bakeCells?: boolean; noCycles?: boolean } | null;
    /** Material params for the "Ram" shader family (ramp-tint + dissolve +
     *  UV-disturb sprite compositor). When present, the emitter is rendered by
     *  {@link RamEmitter} with a GLSL port of the real shader instead of as a
     *  plain tinted billboard - this is what makes SilverAsh the Reignfrost's
     *  crisp cyan energy rings/arcs (and any Ram effect) render faithfully. */
    ram?: IRamData;
    /** Story effects only: a `Disturb GrabPass` head, which samples a copy of the scene target moved by its two maps. */
    grab?: IGrab;
    /** Per-particle Ram DISSOLVE-amount curve over normalized lifetime, from the
     *  `CustomDataModule`'s Vector stream (shader vs_TEXCOORD2.x, added to `_Amount`).
     *  Virtuosa's entrance apples crumble away with it (−0.12 -> 1 by ~30% of life). */
    ramDissolveCurve?: ICurvePoint[] | null;
    /** Per-particle DISSOLVE-UV offset over normalized lifetime as `[t, u, v]` triples, from the
     *  CustomData floats that land in `in_TEXCOORD1.xy`. Absent when nothing authors it. */
    ramDissolveUVCurve?: [number, number, number][] | null;
    /** Per-particle MAIN-UV offset (payload 1,2) and DISTURB-UV offset (payload 7,8) over
     *  normalized lifetime, same [t, u, v] shape. */
    ramMainUVCurve?: [number, number, number][] | null;
    ramDisturbUVCurve?: [number, number, number][] | null;
    /** Per-particle DISTURB INTENSITY (payload 6) as [t, v] pairs. */
    ramDisturbIntensityCurve?: ICurvePoint[] | null;
    /** ENTRANCE material-colour animation, `[t, r, g, b, a]` in absolute cinematic seconds -
     *  the particle twin of a scene layer's `colorCurve`. REPLACES {@link tint} while it runs
     *  (the exporter resolves the curve against that same static tint, so applying both would
     *  count it twice). Absent unless the `_Start` clip animates this emitter's material. */
    colorCurve?: [number, number, number, number, number][] | null;
    /** The `_Start` cinematic's animated SCALE FACTOR on an effect-host ancestor
     *  (multiplier of the baked resting pose, keyed in absolute cinematic seconds).
     *  Virtuosa "Diversity in Oneness": the crown host scales 1.0->0.28 over 9.4–12.43s
     *  - a big golden halo shrinking into the small crown. Applied about {@link
     *  scalePivot} on the emitter container, COMPOSED with any bone-follow delta. */
    scaleCurve?: ICurvePoint[] | null;
    /** The fixed point the {@link scaleCurve} pivots about (export px, Y-up) - the host
     *  transform's origin in the baked (editor) frame, before the bone-follow delta. */
    scalePivot?: [number, number] | null;
    /** The host's animated LOCAL position as a px OFFSET of {@link scalePivot} from its
     *  resting spot (Y-up), keyed in absolute cinematic seconds. */
    posCurve?: { t: number; x: number; y: number }[] | null;
}

/** Exported `_MainTex_ST`-style tiling/offset: [scaleX, scaleY, offsetX, offsetY]. */
type RamST = [number, number, number, number];

export interface IRamData {
    /** `dissolve` is the `Torappu/Particles-L2D/Dissolve/…` family: two multiplied masks, no
     *  disturb warp, no ramp, `_TintColor` in place of `_MainColor`. Verified against the
     *  decompiled `Dissolve Add Double` program.
     *
     *  `plainDisturb` is the `Particles-L2D/Disturb/Disturb(CustomData)` family, routed through
     *  this port by default (`?plaindisturb=0` reverts, see `plainDisturbOn`). Its fragment is
     *  the Ram one with the ramp multiply absent and the offset masked by `_WeightTex`, so the
     *  port reproduces it once `uHasRam` is 0. See the exporter's `plain_disturb` gate.
     *
     *  `uvTween` is `Dissolve/Dissolve Add UVTween` (2026-09-06): one mask, colour x2, both
     *  lookups scrolled by `mainSpeed` / `dissolveSpeed` under the program's own `fract`; the
     *  sampler then filters with the texture's own wrap (operator heads force Repeat). */
    kind: "disturb" | "vertexDisturb" | "dissolve" | "plainDisturb" | "uvTween" | "dissolveCd" | "anchor" | "origin";
    mainColorACtrl?: number;
    mainTex: number | null;
    mainST: RamST;
    ramTex: number | null;
    ramST: RamST;
    disturbTex: number | null;
    /** `_WeightTex`: MASKS the disturb offset per axis. Declared ONLY by the plain
     *  `Disturb/Disturb(CustomData)` variant (16 mentions against 0 in both `Ram/` variants), so a
     *  Ram material leaves it null and the multiply becomes a no-op. */
    weightTex?: number | null;
    weightST?: RamST;
    /** `_Rotation0..3` as DEGREES, `[main, dissolve, ram, disturb]`. The material never
     *  serializes these; a MonoBehaviour writes them at runtime, so the exporter reads the
     *  component off the GameObject (see the exporter's `uv_rotation_of_go`, shared with the
     *  scene path's `SceneRam::uv_rot`). Absent or all-zero on every unrotated system. */
    uvRot?: [number, number, number, number];
    disturbST: RamST;
    dissolveTex: number | null;
    dissolveST: RamST;
    /** SECOND dissolve map (`_DissolveTex_02`) and its own threshold/border. Null on the
     *  single-mask `Ram/` and `Disturb/` families. */
    dissolveTex2?: number | null;
    dissolveST2?: RamST;
    amount2?: number;
    borderWidth2?: number;
    mainColor: [number, number, number, number];
    /** The `_Start` cinematic's animated `_MainColor`, keyed in absolute cinematic
     *  seconds as `[t, r, g, b, a]` - the particle twin of a scene layer's
     *  `colorCurve`. Replayed each frame, REPLACING `mainColor`; absent = the static
     *  serialized colour holds for the whole shot. RGB is exported HDR-unclamped. */
    mainColorCurve?: [number, number, number, number, number][] | null;
    /** Story effects only, as `sheetRam` below: a clip's `_Amount` as `[t, v]` in `mainColorCurve`'s seconds. */
    amountCurve?: [number, number][] | null;
    sheetRam?: boolean;
    opacity: number;
    borderWidth: number;
    amount: number;
    intensityU: number;
    intensityV: number;
    disturbInfluenceDissolveUV: number;
    /** Story only: per-axis influence when the dissolve map's tiling ratio to the main map differs by axis. */
    disturbInfluenceDissolveUVxy?: [number, number];
    disturbInfluenceMainUV: number;
    mainSpeed: [number, number];
    dissolveSpeed: [number, number];
    disturbSpeed: [number, number];
    vertexDisturbTex: number | null;
    vertexDisturbWeightTex: number | null;
    vertexDisturbIntensity: [number, number, number];
    vertexDisturbSpeed: [number, number];
}

interface INoise {
    strength: number;
    /** `separateAxes` Y strength (px), story effects only. Absent = isotropic. */
    strengthY?: number;
    /** Story: the whole strength curve, read over each particle's life with its own random. */
    strengthCurve?: MMScalar;
    strengthYCurve?: MMScalar;
    frequency: number;
    scrollSpeed: number;
    octaves?: number;
    damping?: boolean;
    sizeAmount?: number;
    rotationAmount?: number;
}

interface ITrail {
    tex: number | null;
    /** Unity `ParticleSystemTrailMode`. `perParticle` drags a ribbon behind EACH
     *  particle; `ribbon` threads ONE polyline through the system's live particles
     *  ordered by age (see {@link RibbonTrail}). Absent in older exports -> perParticle. */
    mode?: "perParticle" | "ribbon";
    /** Interleaved ribbon count (ribbon mode): particle `i` belongs to ribbon `i % n`. */
    ribbonCount?: number;
    blend: "additive" | "normal";
    ratio: number;
    /** Point lifetime as a FRACTION of the particle's lifetime. Emitted by the exporter as a
     *  bare number; older exports of `widthOverTrail` are bare numbers too. Read both through
     *  {@link scalarOf} - never `sampleScalar`, which switches on `.mode` and returns
     *  `undefined` for a plain number. */
    lifetime: number | MMScalar;
    minVertexDistance: number;
    /** Width multiplier ALONG the trail (0 = tail end, 1 = head), on top of the
     *  particle size when {@link sizeAffectsWidth}. */
    widthOverTrail?: number | MMScalar | null;
    /** Story: `widthOverTrail` is read along a per-particle trail, 0 at the particle. */
    taper?: boolean;
    colorOverLifetime?: MMColor | null;
    /** Colour banded along the trail - independent of the particle's own colour. */
    colorOverTrail?: MMColor | null;
    sizeAffectsWidth?: boolean;
    sizeLifetime?: number;
    inheritParticleColor?: boolean;
    dieWithParticles: boolean;
    worldSpace: boolean;
    /** Story: the trail material's own draw pass; the trail draws with it in place of the head's. */
    pass?: IPassState | null;
    /** Story: the trail material's Ram block; the trail draws through the Ram program. */
    ram?: IRamData | null;
    /** Story: Unity `ParticleSystemTrailTextureMode` (0 Stretch, 1 Tile, 2 DistributePerSegment, 3 RepeatPerSegment). */
    textureMode?: number;
    /** Story: px per trail-space unit, the length Tile mode repeats over. */
    unitPx?: number;
    /** Story: a non-Ram trail material's float colour (the program's x2 folded in); the trail draws per-vertex colour through the story trail program. */
    tint?: number[] | null;
    /** Story: a clip's colour on the renderer, the program's x2 folded in, in place of `tint` while it writes. */
    clipTint?: number[] | null;
    mainST?: [number, number, number, number];
    /** Story: `Dissolve Add (VertexColor Major)`, whose vertex alpha is the dissolve threshold. */
    vertexDissolve?: { tex: number | null; st: [number, number, number, number]; border: number } | null;
    /** Story: the trail is Unity's own strip. Px a unit of trail width takes, px a unit of particle size became, the minimum vertex distance in the points' own units with the matrix that takes px to them, the story camera's distance and a world unit in canvas px, and for a ribbon the width its short-segment test measures against. */
    joints?: IJoints | null;
}
interface IJoints {
    width: number;
    size?: number;
    min: number;
    inv?: number[] | null;
    cam: number;
    unit: number;
    full?: number;
    life?: IJointKeys | null;
    band?: IJointKeys | null;
    own?: { start: IJointKeys; life?: IJointKeys | null } | null;
}
interface IJointKeys {
    color?: number[];
    c?: number[][];
    a?: number[][];
    lo?: number[];
    pick?: boolean;
    fixed?: boolean;
}

export interface IParticlesData {
    cameraSizePx: number;
    skeletonScale: number;
    characterSort: number;
    /** Sorting orders of the skeleton's SEPARATOR PARTS, ascending (see the scene data's
     *  `separatorSlots`). Virtuosa: [0, 20]. Empty when the skin has no separator. */
    separatorPartSorts?: number[] | null;
    textureCount: number;
    /** Index -> path relative to the skin directory when the exporter's texture pool wrote
     *  this set (see `ISceneData.textures` in sceneMesh.ts); absent on the legacy export. */
    textures?: string[];
    /** Unity's authored per-texture wrap mode, parallel to the saved PNG indices:
     *  0 Repeat, 1 Clamp, 2 Mirror. Consumed only by the RAM slots - see {@link applyWrap}. */
    textureWrap?: number[];
    textureSampler?: number[][];
    systems: IParticleSystemData[];
}

/** `?ramaddalpha=0` restores the old behaviour (additive Ram fragments writing their alpha
 *  into the HDR target, where it occludes the environment). Diagnostic/revert only. */
function ramAdditiveAlphaFix(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("ramaddalpha") !== "0";
}
/** Global live-particle ceiling across every emitter (perf guard). */
const GLOBAL_MAX_PARTICLES = 1400;
/** DIAGNOSTIC (`?pbudget=<n>`): override the global ceiling.
 *
 *  The ceiling counts PARTICLES, not painted area, so a single quad that draws the entire
 *  background competes with a one-pixel snow mote on equal terms. Civilight Eterna's seven
 *  background planes are each `maxParticles: 1` with a 5 s life and a staggered `delay`, and
 *  every one of them stops drawing forever the moment its first particle dies - which is what a
 *  saturated budget looks like from the outside. This knob separates "the budget starved it"
 *  from "the emitter never tried". */
function globalMaxParticles(): number {
    if (typeof window === "undefined") return GLOBAL_MAX_PARTICLES;
    const v = Number.parseInt(new URLSearchParams(window.location.search).get("pbudget") ?? "", 10);
    return Number.isFinite(v) && v > 0 ? v : GLOBAL_MAX_PARTICLES;
}
/** TUMBLE ARM (`?tumble=1`, exactly "1"; absent = off, byte-identical). A `rotation3D` system
 *  whose X or Y start rotation is a RANGE tumbles every particle at a random attitude in the
 *  game; drawn flat here, each quad covers its full area. The projected extent of a quad turned
 *  by `ay` about Y shrinks its width by |cos ay| and by `ax` about X its height by |cos ax| (a
 *  rectangle stands in for the true parallelogram). Both angles derive from the particle's
 *  existing `rand` (the second through the shader hash `fract(sin(r * 12.9898) * 43758.5453)`),
 *  so the arm draws no extra `Math.random()` and never re-phases the seeded simulation.
 *  Predicted on whitw2 sale#15 (seven `lizi_yb*` systems, X and Y ranges 0..2pi): less coverage,
 *  the direction of her over-draw row; expected mean area 0.405 of flat. */
function tumbleOn(): boolean {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("tumble") === "1";
}
function tumbleOf(d: IParticleSystemData, rand: number, nt: number): [number, number] {
    if (!tumbleOn() || (!d.startRotationX && !d.startRotationY)) return [1, 1];
    const r2 = Math.abs(Math.sin(rand * 12.9898) * 43758.5453) % 1;
    const ax = d.startRotationX ? sampleScalar(d.startRotationX, rand, nt) * DEG : 0;
    const ay = d.startRotationY ? sampleScalar(d.startRotationY, r2, nt) * DEG : 0;
    return [Math.abs(Math.cos(ay)), Math.abs(Math.cos(ax))];
}

/** ⛔ REFUTED, default OFF (`?meshyflip=1` to try it). Unity mesh local space is Y-up and this
 *  vertex buffer is Y-down, so negating the mesh's local Y here LOOKS required - the billboard
 *  branch does carry that flip in its corner order (vertex 0 is (-hx,-hy), screen top, with
 *  uv (0,0)). Measured on Civilight Eterna, whose 2:1 background planes are the most sensitive
 *  case in the corpus: **31.186 with the flip vs 30.848 without**. The mesh path's non-negated Y
 *  is therefore CORRECT as it stands, and this closes "the mesh geometry is inverted" as an
 *  explanation for the unmechanised `?ramflip=uv` gain. */
function meshYFlip(): boolean {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("meshyflip") === "1";
}

/** DIAGNOSTIC (`?ramflip=u|v|uv`): mirror the RAM sampler's UV. The mesh these planes use has
 *  u = 1 at its LEFT edge, so the ramp texture is read horizontally mirrored; whether that is
 *  authored or a lost flip is what this settles. */
function ramFlip(): [number, number] {
    const v = typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("ramflip") ?? "");
    return [v.includes("u") ? 1 : 0, v.includes("v") ? 1 : 0];
}

/** DIAGNOSTIC (`?ramrgb2=<f>`): scale the RGB half of the Ram shader's `col += col`. 1 = shipped. */
function ramRgb2(): number {
    if (typeof window === "undefined") return 1;
    const v = Number.parseFloat(new URLSearchParams(window.location.search).get("ramrgb2") ?? "");
    return Number.isFinite(v) && v >= 0 ? v : 1;
}

/** DIAGNOSTIC (`?ramalpha2=<f>`): scale the ALPHA half of the Ram shader's `col += col`.
 *  1 = shipped (alpha doubles with rgb); 0.5 = the doubling applies to RGB only. */
function ramAlpha2(): number {
    if (typeof window === "undefined") return 1;
    const v = Number.parseFloat(new URLSearchParams(window.location.search).get("ramalpha2") ?? "");
    return Number.isFinite(v) && v >= 0 ? v : 1;
}

/** Reinhard strength for the Ram shader (`?ramtonemap=<k>`, shipped 0.5, 0 = none).
 *  ⚠️ The REAL shader has no compression at all - the decompiled fragment ends
 *  `SV_Target0.xyz = u_xlat16_1.xyz` - because the game feeds this into an HDR bloom pass we do
 *  not run. Ours is a deliberate stand-in for that pass, and it is the only place this port
 *  knowingly diverges. */
function ramTonemap(): number {
    if (typeof window === "undefined") return 0.5;
    const v = parseFloat(new URLSearchParams(window.location.search).get("ramtonemap") ?? "");
    return Number.isFinite(v) && v >= 0 ? v : 0.5;
}

/** DIAGNOSTIC (`?psdelay=<f>`): scale every emitter's cinematic start delay (0 = all systems
 *  run from t=0). Separates "the wash is a DELAYED system we hold dormant too long" from "the
 *  wash is not a particle at all": if the game paints a region early that our delayed systems
 *  would eventually paint, `?psdelay=0` lights it at t=2; if the region stays dark, no particle
 *  in the export can produce it at any delay. */
function psDelayScale(): number {
    if (typeof window === "undefined") return 1;
    const v = Number.parseFloat(new URLSearchParams(window.location.search).get("psdelay") ?? "");
    return Number.isFinite(v) && v >= 0 ? v : 1;
}

/** DIAGNOSTIC (`?ptclweight=0`): ignore `_WeightTex` and run the disturb offset unmasked, which
 *  is what the port did before the sampler existed. */
function ptclWeightOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("ptclweight") !== "0";
}

/** Per-lookup UV ROTATION scale for the PARTICLE path. **DEFAULT 0, OFF.** `?uvrot=1` enables
 *  it, `?uvrot=-1` negates the angle. Deliberately the SAME `uvrot` parameter the scene path
 *  reads, so the subsystem is one switch rather than two: the 100 `_HG_UV_ROTATION` materials
 *  split across both renderer kinds and turning on half of it would measure neither half.
 *
 *  Read as a MISSING parameter, never a falsy one: `Number.parseFloat("")` is NaN so the
 *  `Number.isFinite` guard returns 0, and `?uvrot=0` is an explicit, honoured zero. */
function ptclUvRotScale(): number {
    if (typeof window === "undefined") return 0;
    const v = Number.parseFloat(new URLSearchParams(window.location.search).get("uvrot") ?? "");
    return Number.isFinite(v) ? v : 0;
}

/** Pack a UV rotation (DEGREES) the way the Unity vertex program reads it: `dot(uv, R.xz)` /
 *  `dot(uv, R.yw)`, i.e. the matrix is `[[R.x, R.z], [R.y, R.w]]`. Identity for 0, so an
 *  unrotated system is bit-identical. Mirrors sceneMesh's `rotMat2`. */
function ptclRotMat2(deg: number): [number, number, number, number] {
    if (!deg) return [1, 0, 0, 1];
    const a = (deg * Math.PI) / 180;
    return [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a)];
}

const ROT_ID: [number, number, number, number] = [1, 0, 0, 1];
const DISTURB_CD_KINDS = ["disturb", "plainDisturb", "vertexDisturb"];
/** `FxUVRotation._CalculateMatrix` writes `(cos, -sin, sin, cos)`; plain Disturb's third slot turns `_WeightTex`, the Ram programs' `_RamTex`. */
function storyRots(ram: IRamData): [number, number, number, number][] {
    const m = (deg = 0): [number, number, number, number] => {
        if (!deg || !DISTURB_CD_KINDS.includes(ram.kind)) return ROT_ID;
        const a = (deg * Math.PI) / 180;
        return [Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a)];
    };
    const r = ram.uvRot ?? [0, 0, 0, 0];
    const weight = ram.kind === "plainDisturb";
    return [m(r[0]), m(r[1]), weight ? ROT_ID : m(r[2]), m(r[3]), weight ? m(r[2]) : ROT_ID];
}

/** DIAGNOSTIC (`?geomdump=<system name>`): dump `RamEmitter.writeGeometry`'s inputs for the
 *  named system, once per emitter. Read as a MISSING parameter; empty disables. */
function geomDumpName(): string {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("geomdump") ?? "";
}

/** SHIPPED, default ON (`?plaindisturb=0` reverts): plain `Disturb/` particle materials get the
 *  Ram/Disturb treatment the scene path already gives the same family, instead of the plain
 *  sprite path. Ruled correct from the material family (2026-09-02): reed2's `fire_balck_*`
 *  black fire drew as the bare orange flame, cell 199.0 -> 102.1 against the art's 86.0 with
 *  the treatment. Settled corpus: 50 rows bit-identical, kalts_sale#14 30.54 -> 23.99,
 *  whitw2_2 30.75 -> 22.40, reed2 22.94 -> 19.22; ines_as#5 17.66 -> 18.27 and the entrance
 *  costs on cel and whitw2 are open items in the register. Read as "is the string 0". */
function plainDisturbOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("plaindisturb") !== "0";
}

/** DIAGNOSTIC (`?ramtex=0`): drop the Ram shader's RAMP multiply, to tell "the ramp texture is
 *  bound and contributing" apart from "we are only seeing the warped MAIN texture". */
function ramTexOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("ramtex") !== "0";
}

/** DIAGNOSTIC (`?ramdist=<off|bipolar|N>`): how the Ram shader consumes its disturb map.
 *  Shipped default is the one-sided read the port was written with. */
function ramDisturb(): { bias: number; gain: number } {
    const v = typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("ramdist") ?? "");
    if (v === "off") return { bias: 0, gain: 0 };
    if (v === "bipolar") return { bias: 0.5, gain: 1 };
    const g = parseFloat(v);
    return Number.isFinite(g) ? { bias: 0, gain: g } : { bias: 0, gain: 1 };
}

/** Apply Unity's AUTHORED wrap mode (`m_TextureSettings.m_WrapU`, exported as `textureWrap`)
 *  to a RAM-shader slot. That shader SCROLLS its samplers every frame (`uMainScroll`,
 *  `uDissolveScroll`, `uDisturbScroll`) and tiles them via the `mainST`/`dissolveST` scale
 *  factors, so it reads UVs well outside [0, 1]. Pixi defaults to CLAMP, which edge-smears
 *  there: once the scroll carries the sampled range off the texture the emitter freezes into a
 *  flat field and never recovers. Civilight Eterna's `bg_01_Particle_01` does exactly that -
 *  its mean locks to 100.0 from t=6.0 and never changes again for eleven seconds.
 *
 *  Scene layers already set REPEAT for the same reason (see `loadTexture` in `sceneMesh.ts`).
 *
 *  ⚠️ Blanket REPEAT is NOT the answer and was measured: cet 32.138 -> 31.784 and
 *  mly 17.974 -> 17.957, but **cel 17.630 -> 17.762**. These bundles genuinely author both modes
 *  (Civilight Eterna's `bg_window_01_1` is Clamp while her background sheets are Repeat), so the
 *  authored value is what ships. Applied to RAM slots and to story heads (an `exactST` head's UVs
 *  leave [0, 1]); operator sprite paths keep their UVs inside it, where the mode cannot matter.
 *  `?ptclwrap=0` restores Pixi's default CLAMP. */
function applyWrap(t: PIXI.Texture | null, wrap: number | undefined): PIXI.Texture | null {
    if (!t) return t;
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("ptclwrap") === "0") return t;
    // Unity WrapMode: 0 Repeat, 1 Clamp, 2 Mirror. Absent (older exports) keeps Pixi's default.
    if (wrap === 0) t.baseTexture.wrapMode = PIXI.WRAP_MODES.REPEAT;
    else if (wrap === 2) t.baseTexture.wrapMode = PIXI.WRAP_MODES.MIRRORED_REPEAT;
    else if (wrap === 1) t.baseTexture.wrapMode = PIXI.WRAP_MODES.CLAMP;
    return t;
}

/** Per-emitter cap; see {@link capOf} for the systems that pass it. */
const PER_SYSTEM_CAP = 250;
/** DIAGNOSTIC (`?pscap=<n>`): raise/lower {@link PER_SYSTEM_CAP}. It BINDS on Mlynar's `sys20`
 *  - a large additive haze authoring `rate 1000/s x lifetime 0.35-0.5s`, i.e. a steady state of
 *  ~425-500 particles - so we draw barely half its population. His particle contribution at t=4
 *  measures +1.05 against the game's +10.73, and that 9.7 deficit matches the -9.2 frame-wide
 *  DC darkness of the beat. No other system on the three references comes close to the cap
 *  (next highest steady state is 90). */
/** Most particles a system can hold at once: one lifetime of its top rate plus every burst that can fire inside that lifetime. Null where its own data does not bound the count: a rate over distance, a clip-driven rate, a repeating burst. */
export function populationBound(d: IParticleSystemData): number | null {
    if (d.rateOverDistance || d.rateCurve?.length || d.emitRepeat?.length) return null;
    const life = Math.max(MIN_PARTICLE_LIFE, scalarMax(d.lifetime));
    const loops = d.looping && d.duration > 0 ? Math.floor(life / d.duration) + 1 : 1;
    const burst = (d.emission?.bursts ?? []).reduce((a, b) => a + (b.draws ? b.draws.reduce((x, [, hi]) => x + Math.max(0, Math.trunc(hi)), 0) : b.count), 0);
    const n = Math.ceil(scalarMax(d.emission?.rate ?? undefined) * life) + burst * loops;
    return Number.isFinite(n) ? n : null;
}
/** The unit quad with its corners on the texture's: a billboard of the particle's size already draws it. */
export const unitQuad = (m: { pos: ArrayLike<number>; uv: ArrayLike<number>; idx: ArrayLike<number> }): boolean =>
    m.pos.length === 8 &&
    m.idx.length === 6 &&
    [0, 1, 2, 3].every((i) => Math.abs(m.pos[i * 2]) === 0.5 && Math.abs(m.pos[i * 2 + 1]) === 0.5 && m.uv[i * 2] === m.pos[i * 2] + 0.5 && m.uv[i * 2 + 1] === m.pos[i * 2 + 1] + 0.5) &&
    new Set([0, 1, 2, 3].map((i) => `${m.pos[i * 2]},${m.pos[i * 2 + 1]}`)).size === 4 &&
    new Set(Array.from(m.idx)).size === 4;
/** A Uint16 index reaches 65535, so a quad system holds this many particles at most. */
const INDEX16_QUADS = Math.floor(65535 / 4);
/** A story system's own `maxParticles` is its only cap, as in Unity. An operator system takes its own too, held to its population where its data bounds one (`?opcap=0` restores the per-emitter cap; an explicit `?pscap` wins). */
export const capOf = (d: IParticleSystemData): number => {
    if (d.storyExact && d.maxParticles > 0) return d.maxParticles;
    const base = perSystemCap();
    if (!OP_CAP_ON || d.storyExact || pscapSet() || d.maxParticles <= base) return base;
    const bound = populationBound(d);
    return Math.max(base, Math.min(d.maxParticles, bound ?? d.maxParticles, INDEX16_QUADS));
};
/** An operator system whose cap rose past the per-emitter cap. */
const raisedCap = (d: IParticleSystemData): boolean => !d.storyExact && capOf(d) > perSystemCap();
/** What a system counts against the shared budget: an operator system's particles past the per-emitter cap are its own, so no other system loses room to them. */
export const budgetShare = (d: IParticleSystemData, live: number): number => (OP_CAP_ON && !d.storyExact ? Math.min(live, perSystemCap()) : live);
const pscapSet = (): boolean => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("pscap") !== null;

function perSystemCap(): number {
    if (typeof window === "undefined") return PER_SYSTEM_CAP;
    const v = parseInt(new URLSearchParams(window.location.search).get("pscap") ?? "", 10);
    return Number.isFinite(v) && v > 0 ? v : PER_SYSTEM_CAP;
}
/** Number of ribbon points per particle trail. */
const TRAIL_POINTS = 12;

/** Spacing (px) between a trail's recorded history points.
 *
 *  Unity's Trails module bounds a ribbon by its point LIFETIME - each point lives
 *  `particleLifetime × trail.lifetime` seconds - so the ribbon spans roughly
 *  `speed × that`. `minVertexDistance` is only the SAMPLING threshold: how far the head
 *  must travel before a new vertex is laid down. It does not bound the length.
 *
 *  Recording at `minVertexDistance` into a fixed {@link TRAIL_POINTS} buffer conflated the
 *  two and capped every ribbon at `(TRAIL_POINTS − 1) × minVertexDistance`, regardless of
 *  what was authored. Across the three reference skins that truncated **22 of 28** trail
 *  systems, several catastrophically: the worst records a vertex every 1 px, so 12 points
 *  spanned 11 px where Unity draws ~2137 (194×), and Skadi's crossing red threads spanned
 *  55 px against an authored ~2000 (37×) - which is why her long red streak is missing
 *  entirely rather than merely short.
 *
 *  Spread the SAME vertex budget over the authored span instead: the ribbon keeps its
 *  length while the cost stays fixed at 12 points. Never sample finer than the authored
 *  `minVertexDistance` (that is a real floor), and clamp the span so a pathological
 *  speed×lifetime cannot stretch one ribbon across the whole scene. */
function trailSpacing(spanPx: number, minVertexDistance: number): number {
    const span = Math.min(Math.max(spanPx, 0), TRAIL_MAX_SPAN);
    return Math.max(minVertexDistance || 1, span / (TRAIL_POINTS - 1));
}

/** Raw trail-history slots per particle, as `[x, y, age]` triples newest-first. Unity
 *  expires a trail vertex by AGE, so the history has to retain every sample inside the
 *  authored window - at a 33 ms tick, 96 slots cover ~3.2 s, past every authored trail
 *  lifetime in the corpus. Beyond that the oldest samples are dropped and the ribbon is
 *  simply shorter than authored. */
const TRAIL_HIST_MAX = 96;

/** Scratch polyline (flat `[x,y,…]`, head first) reused across particles and frames so the
 *  per-frame resample allocates nothing. */
const TRAIL_LINE: number[] = [];

/** Per-segment texture modes: each resampled point's fractional index into the laid vertices, the last index, and each vertex's age. */
const TRAIL_SEG = new Float32Array(TRAIL_HIST_MAX + 1);
let trailSegDen = 0;
const TRAIL_AGE: number[] = [];
/** History cap for a per-segment trail, which lays a vertex every frame when `minVertexDistance` is 0. */
const TRAIL_SEG_HIST_MAX = 1024;

function segOf(t: ITrail | null | undefined): Float32Array | undefined {
    return t?.textureMode === 2 || t?.textureMode === 3 ? TRAIL_SEG : undefined;
}

function histCap(t: ITrail | null | undefined): number {
    return segOf(t) ? TRAIL_SEG_HIST_MAX : TRAIL_HIST_MAX;
}

const STORY_TRAIL_HZ = 60;

/** Unity tests a trail vertex once per frame, so a story trail lays the frames of the client's default 60 Hz (`VSyncLogic`), each interpolated between this frame and the last, whatever the display rate. */
function layStoryTrail(hist: number[], last: number[], x: number, y: number, age: number, minD: number): void {
    const [x0, y0, a0] = last;
    for (let k = Math.floor(a0 * STORY_TRAIL_HZ + 1e-6) + 1; k <= age * STORY_TRAIL_HZ + 1e-6; k++) {
        const t = k / STORY_TRAIL_HZ;
        const f = age > a0 ? (t - a0) / (age - a0) : 1;
        const tx = x0 + (x - x0) * f;
        const ty = y0 + (y - y0) * f;
        if ((tx - hist[0]) ** 2 + (ty - hist[1]) ** 2 >= minD * minD) hist.unshift(tx, ty, t);
    }
    if (hist.length > TRAIL_SEG_HIST_MAX * 3) hist.length = TRAIL_SEG_HIST_MAX * 3;
    last[0] = x;
    last[1] = y;
    last[2] = age;
}

/** Resample the retained history polyline into a FIXED ribbon-point budget, evenly by
 *  arclength, head first.
 *
 *  The two are independent: history length is set by the authored vertex lifetime (which
 *  varies per particle and per frame rate), while the rope has {@link TRAIL_POINTS} slots.
 *  Walking the polyline decouples them, so a ribbon keeps its authored LENGTH whether that
 *  window holds 3 samples or 60, and the cost per particle stays constant.
 *
 *  `hist` is `[x, y, age]` newest-first and `n` is the count of live triples. Fewer than two
 *  live samples means the particle has not moved yet: every output collapses onto the head,
 *  which `RopeGeometry` renders as a zero-area strip (invisible) - the correct look for a
 *  trail with no history, and not a width problem. */
function resampleTrail(line: number[], n: number, out: PIXI.Point[], segOut?: Float32Array): void {
    if (segOut) {
        segOut.fill(0);
        trailSegDen = n - 1;
    }
    if (n < 2) {
        for (const q of out) q.set(line[0], -line[1]);
        return;
    }
    let total = 0;
    for (let i = 1; i < n; i++) {
        total += Math.hypot(line[i * 2] - line[(i - 1) * 2], line[i * 2 + 1] - line[(i - 1) * 2 + 1]);
    }
    if (total < 1e-6) {
        for (const q of out) q.set(line[0], -line[1]);
        return;
    }
    const step = total / (out.length - 1);
    let seg = 1;
    let segStart = 0;
    let segLen = Math.hypot(line[2] - line[0], line[3] - line[1]);
    for (let k = 0; k < out.length; k++) {
        const target = k * step;
        while (target > segStart + segLen && seg < n - 1) {
            segStart += segLen;
            seg++;
            segLen = Math.hypot(line[seg * 2] - line[(seg - 1) * 2], line[seg * 2 + 1] - line[(seg - 1) * 2 + 1]);
        }
        const f = segLen > 1e-6 ? Math.min(1, Math.max(0, (target - segStart) / segLen)) : 0;
        const ax = line[(seg - 1) * 2];
        const ay = line[(seg - 1) * 2 + 1];
        out[k].set(ax + (line[seg * 2] - ax) * f, -(ay + (line[seg * 2 + 1] - ay) * f));
        if (segOut) segOut[k] = seg - 1 + f;
    }
}

/** Upper bound (px) on an authored trail span, in the scene's own pixel space. Guards a
 *  degenerate `speed × lifetime` product; well above any real authored ribbon (the longest
 *  across the reference skins is ~2400). */
const TRAIL_MAX_SPAN = 4000;
/** Floor (scene px) on a trail's thickness - a ribbon thinner than a pixel cannot be
 *  rasterised, and vanishing is further from the game than a hairline. */
const MIN_TRAIL_WIDTH = 1;

/** Angular velocity (deg/s) at normalized life `lf`. Accepts the legacy bare number
 *  (a true constant) and the `MMScalar` the exporter emits now. */
function rotRateAt(v: number | MMScalar | undefined | null, rand: number, lf: number): number {
    if (v == null) return 0;
    return typeof v === "number" ? v : sampleScalar(v, rand, lf);
}

/** Diagnostic-only scale on every per-particle ribbon width (`?trailw=<f>`), and an
 *  absolute override (`?trailwabs=<f>`). Both are inert unless the query param is present;
 *  they exist so a width A/B can be run without editing the source out from under a
 *  comparison. Read once - the query string cannot change within a recording. */
const TRAIL_W_DIAG: { scale: number; abs: number | null; spanModel: boolean } = (() => {
    if (typeof window === "undefined") return { scale: 1, abs: null, spanModel: false };
    const q = new URLSearchParams(window.location.search);
    const s = Number(q.get("trailw"));
    const a = Number(q.get("trailwabs"));
    return { scale: Number.isFinite(s) && s > 0 ? s : 1, abs: Number.isFinite(a) && a > 0 ? a : null, spanModel: q.get("trailmodel") === "span" };
})();

/** Authored thickness (scene px) of a per-particle trail at the particle's CURRENT size.
 *
 *  Unity's width is `widthOverTrail × particle size` (when `sizeAffectsWidth`).
 *  `PIXI.SimpleRope` cannot express it: `_render` reassigns the geometry width to
 *  `texture.height` every frame, and its guard fires for ANY custom width - so every ribbon
 *  drew at whatever its trail atlas page happened to be. Skadi's `xian` threads authored
 *  1.0–1.25 px drew at 64 px, a median 6.3× too wide across 129 systems in 23 skins. Hence
 *  {@link RopeMesh}. `widthOverTrail` sampled mid-trail: a range is a per-particle random
 *  (Unity RandomBetweenTwoConstants, hence `rand`); a curve varies along the ribbon and one
 *  rope has a single width, so its midpoint is the representative. */
function storyTrailSpan(trail: ITrail, size: number): number {
    return scalarOf(trail.lifetime, typeof trail.lifetime === "number" ? 0 : Math.random(), 0) * (trail.sizeLifetime ? size / trail.sizeLifetime : 1);
}

function farFirst(ps: readonly { z?: number }[], n: number): number[] {
    return Array.from({ length: n }, (_, i) => i).sort((a, b) => (ps[b].z ?? 0) - (ps[a].z ?? 0) || a - b);
}

const recipStep = (d: number, x: number): number => Math.fround(x * Math.fround(2 - d * x));

/** A start lifetime's inverse as Unity stores it: the reciprocal's table estimate refined twice, not the rounded quotient. */
export function unityRecip(life: number, floor = 1e-5): number {
    const d = Math.max(Math.fround(life), Math.fround(floor));
    const f = new Float32Array([d]);
    const w = new Uint32Array(f.buffer);
    const est = (Math.floor(524288 / ((256 + ((w[0] >>> 15) & 255)) * 2 + 1)) + 1) >> 1;
    w[0] = ((253 - ((w[0] >>> 23) & 255)) << 23) | ((est & 255) << 15);
    return recipStep(d, recipStep(d, f[0]));
}

const AGE_TOP = 100 + 2 ** -17;

/** One step of Unity's age percent in single precision; a particle past 100 keeps its value until the kill pass takes it. */
export const unityAge = (pct: number, dt: number, inv: number): number => (pct > 100 ? pct : Math.min(Math.fround(pct + Math.fround(Math.fround(Math.fround(dt) * 100) * inv)), AGE_TOP));

/** Unity's sorter over float keys compared as unsigned words, `down` largest first: a quicksort on the median of three (of nine past 65 entries) while a range holds 32 or more and the depth budget lasts, a heap sort for a range still that long, an insertion sort for the rest. Equal keys leave it in the order these steps put them, which is what this returns. */
export function unitySort(keys: Float32Array, n: number, down: boolean): number[] {
    const k = new Uint32Array(keys.buffer, keys.byteOffset, n);
    const a = Array.from({ length: n }, (_, i) => i);
    const before = down ? (x: number, y: number): boolean => k[x] > k[y] : (x: number, y: number): boolean => k[x] < k[y];
    const swap = (i: number, j: number): void => {
        const t = a[i];
        a[i] = a[j];
        a[j] = t;
    };
    const sort3 = (p: number, q: number, r: number): void => {
        if (before(a[q], a[p])) swap(p, q);
        if (before(a[r], a[q])) swap(q, r);
        if (before(a[q], a[p])) swap(p, q);
    };
    const sift = (lo: number, root: number, m: number, lastParent: number): void => {
        const pick = (c: number): number => (c + 1 < m && before(a[lo + c], a[lo + c + 1]) ? c + 1 : c);
        let child = pick(2 * root + 1);
        if (before(a[lo + child], a[lo + root])) return;
        const saved = a[lo + root];
        let hole = root;
        for (;;) {
            a[lo + hole] = a[lo + child];
            hole = child;
            if (lastParent < child) break;
            child = pick(2 * child + 1);
            if (before(a[lo + child], saved)) break;
        }
        a[lo + hole] = saved;
    };
    const heap = (lo: number, hi: number): void => {
        let m = hi - lo;
        const top = (m - 2) >> 1;
        for (let root = top; root >= 0; root--) sift(lo, root, m, top);
        for (; m > 1; m--) {
            swap(lo, lo + m - 1);
            if (m > 2) sift(lo, 0, m - 1, Math.max(m - 3, 0) >> 1);
        }
    };
    const sort = (from: number, to: number, depth: number): void => {
        let [lo, hi, budget] = [from, to, depth];
        while (budget >= 1 && hi - lo >= 32) {
            const m = hi - lo - 1;
            const [last, mid, s] = [hi - 1, lo + (m >> 1), m >> 3];
            if (m > 64) {
                sort3(lo, lo + s, lo + 2 * s);
                sort3(mid - s, mid, mid + s);
                sort3(last - 2 * s, last - s, last);
                sort3(lo + s, mid, last - s);
            } else sort3(lo, mid, last);
            swap(mid, last);
            let [i, j] = [-1, m];
            for (;;) {
                do i++;
                while (i < m && before(a[lo + i], a[last]));
                do j--;
                while (j > 0 && before(a[last], a[lo + j]));
                if (i >= j) break;
                swap(lo + i, lo + j);
            }
            swap(lo + i, last);
            budget = (budget >> 1) + (budget >> 2);
            if (i < hi - lo - i - 1) {
                sort(lo, lo + i, i);
                lo += i + 1;
            } else {
                sort(lo + i + 1, hi, hi - lo - i - 1);
                hi = lo + i;
            }
        }
        if (hi - lo > 31) heap(lo, hi);
        else for (let i = lo + 1; i < hi; i++) for (let j = i; j > lo && before(a[j], a[j - 1]); j--) swap(j, j - 1);
    };
    sort(0, n, n);
    return a;
}

/** The client runtime's array sort over a comparison, as its UI bake runs it on a system's triangles: an insertion sort up to 16 entries, a median of three above, a heap sort once the depth budget is spent. Returns the original indices in their sorted order; where it leaves equal keys is the point. */
export function triSort(n: number, cmp: (x: number, y: number) => number): number[] {
    const a = Array.from({ length: n }, (_, i) => i);
    const swap = (i: number, j: number): void => {
        const t = a[i];
        a[i] = a[j];
        a[j] = t;
    };
    const order = (i: number, j: number): void => {
        if (i !== j && cmp(a[i], a[j]) > 0) swap(i, j);
    };
    const sink = (from: number, m: number, lo: number): void => {
        const d = a[lo + from - 1];
        let i = from;
        while (i <= m >> 1) {
            let child = 2 * i;
            if (child < m && cmp(a[lo + child - 1], a[lo + child]) < 0) child++;
            if (!(cmp(d, a[lo + child - 1]) < 0)) break;
            a[lo + i - 1] = a[lo + child - 1];
            i = child;
        }
        a[lo + i - 1] = d;
    };
    const sort = (from: number, to: number, depth: number): void => {
        let [lo, hi, budget] = [from, to, depth];
        while (hi > lo) {
            const size = hi - lo + 1;
            if (size === 2) order(lo, hi);
            else if (size === 3) {
                order(lo, hi - 1);
                order(lo, hi);
                order(hi - 1, hi);
            } else if (size <= 16) {
                for (let i = lo; i < hi; i++) {
                    const t = a[i + 1];
                    let j = i;
                    for (; j >= lo && cmp(t, a[j]) < 0; j--) a[j + 1] = a[j];
                    a[j + 1] = t;
                }
            }
            if (size <= 16) return;
            if (budget === 0) {
                for (let i = size >> 1; i >= 1; i--) sink(i, size, lo);
                for (let i = size; i > 1; i--) {
                    swap(lo, lo + i - 1);
                    sink(1, i - 1, lo);
                }
                return;
            }
            budget--;
            const mid = lo + ((hi - lo) >> 1);
            order(lo, mid);
            order(lo, hi);
            order(mid, hi);
            const pivot = a[mid];
            swap(mid, hi - 1);
            let [l, r] = [lo, hi - 1];
            while (l < r) {
                do l++;
                while (cmp(a[l], pivot) < 0);
                do r--;
                while (cmp(pivot, a[r]) < 0);
                if (l >= r) break;
                swap(l, r);
            }
            swap(l, hi - 1);
            sort(l + 1, hi, budget);
            hi = l - 1;
        }
    };
    if (n >= 2) sort(0, n - 1, 2 * (32 - Math.clz32(n)));
    return a;
}

const TRI_NO_LIFE = Math.fround(1e-5);

/** The age the bake sorts a particle by under an age mode, from the step's percent and inverse lifetime as the engine hands them to the client: `(start - remaining) / start` in single precision, 0 for a start lifetime of nothing. */
export function triAge(pct: number, inv: number): number {
    const f = Math.fround;
    const start = f(1 / f(inv));
    const left = f(start * f(f(f(pct) * f(-0.01)) + 1));
    return Math.abs(start) <= TRI_NO_LIFE ? 0 : f(f(start - left) / start);
}

const singleCompare = (x: number, y: number): number => (x < y ? -1 : x > y ? 1 : x === y ? 0 : Number.isNaN(x) ? (Number.isNaN(y) ? 0 : -1) : 1);

/** The order the bake writes a system's triangles in, as slots `2 x particle + triangle`, where every triangle ties on depth: the sort's own moves alone under no sort mode; under an age mode the age (3 oldest first, 2 youngest first), then the particle, a quad's own pair left to the sort. */
export function triOrder(mode: number, ages: ArrayLike<number>): number[] {
    if (mode !== 2 && mode !== 3) return triSort(2 * ages.length, () => 0);
    return triSort(2 * ages.length, (x, y) => (mode === 3 ? singleCompare(ages[y >> 1], ages[x >> 1]) : singleCompare(ages[x >> 1], ages[y >> 1])) || (x >> 1) - (y >> 1));
}

/** Unity's kill pass over its particle array: groups of four from the front, the dead of a group taken from its top down, each replaced by the array's last particle, and the group read again while it lost one. */
export function arrayKill<T>(a: T[], dead: (p: T) => boolean): void {
    for (let i = 0; i < a.length; ) {
        const hit = [0, 1, 2, 3].map((k) => i + k < a.length && dead(a[i + k]));
        for (let k = 3; k >= 0; k--) {
            if (!hit[k]) continue;
            a[i + k] = a[a.length - 1];
            a.pop();
        }
        if (!hit.includes(true)) i += 4;
    }
}

/** Unity's emit into its particle array: the newborn are written from the next multiple of four, then the last of them are moved down into the gap that left. */
export function arrayEmit<T>(a: T[], born: readonly T[]): void {
    const gap = Math.min(-a.length & 3, born.length);
    a.push(...born.slice(born.length - gap), ...born.slice(0, born.length - gap));
}

interface ISeated {
    x?: number;
    y?: number;
    z?: number;
    life: number;
    pct?: number;
    inv?: number;
}

/** Unity's sort key of one particle: the remaining lifetime for the two age modes, else the depth past the near plane along the camera's axis, in single precision and never above -1e-6. */
export function seatKey(d: IParticleSystemData, p: ISeated): number {
    if (d.sortMode === 2 || d.sortMode === 3) return Math.fround(Math.max(Math.fround(100 - (p.pct ?? 0)), 0) / (p.inv ?? 1));
    const unit = d.depth?.unit ?? 100;
    const base = Math.fround(Math.fround(d.arrayOrder ?? 0) - Math.fround((d.depth?.cam ?? 0) / unit));
    return Math.min(Math.fround(base - Math.fround((p.z ?? 0) / unit)), Math.fround(-1e-6));
}

/** Unity's inverse square root of a normal positive float: the table estimate, refined `steps` times by its fused step. */
function unityRsqrt(x: number, steps: number): number {
    const f = new Float32Array([x]);
    const w = new Uint32Array(f.buffer);
    const [exp, frac] = [(w[0] >>> 23) & 255, w[0] & 0x7fffff];
    const a = exp & 1 ? 128 + (frac >>> 16) : 256 + (frac >>> 15);
    const b = a < 256 ? a * 2 + 1 : (((a >> 1) << 1) + 1) << 1;
    let r = 512;
    while (b * (r + 1) * (r + 1) < 2 ** 28) r++;
    w[0] = (((380 - exp) >> 1) << 23) | ((((r + 1) >> 1) & 255) << 15);
    let y = f[0];
    for (let i = 0; i < steps; i++) y = Math.fround(y * Math.fround((3 - Math.fround(x * y) * y) / 2));
    return y;
}

const SEAT_SCALE = 1.0019569396972656;

/** Unity's stretched quad takes `1 / speed` as the table estimate without a refining step, times a fixed gain; 0 for a squared speed of 1e-30 or less. */
export function stretchEst(vx: number, vy: number, vz: number): number {
    const f = Math.fround;
    const n2 = f(f(f(f(vy) * f(vy)) + f(f(vz) * f(vz))) + f(f(vx) * f(vx)));
    return n2 > f(1e-30) ? f(unityRsqrt(n2, 0) * f(SEAT_SCALE)) : 0;
}

/** The two factors of the velocity in Unity's stretched quad, in single precision: tail to head, and the head's lead on the particle. `size` and the velocity are in Unity's units. */
export function stretchFactors(st: { lengthScale: number; velocityScale: number }, size: number, pivot: number, vx: number, vy: number, vz: number): [number, number] {
    const f = Math.fround;
    const est = stretchEst(vx, vy, vz);
    return [f(f(st.velocityScale) + f(f(f(st.lengthScale) * f(size)) * est)), f(f(size) * f(f(f(pivot) + f(pivot)) * est))];
}

/** The unit side of Unity's stretched quad, `cross(tail, head)` in the view plane: the table estimate of the inverse length refined twice, each step in single precision; no side for a squared length of 1e-30 or less. */
export function stretchSide(h: readonly number[], t: readonly number[]): [number, number] {
    const f = Math.fround;
    const sx = f(f(f(h[2]) * f(t[1])) - f(f(h[1]) * f(t[2])));
    const sy = f(f(f(h[0]) * f(t[2])) - f(f(h[2]) * f(t[0])));
    const n2 = f(f(sx * sx) + f(sy * sy));
    if (!(n2 > f(1e-30))) return [0, 0];
    const r = unityRsqrt(n2, 2);
    return [f(sx * r), f(sy * r)];
}

const UI_STRETCH_EPS = Math.fround(1e-5);

export function uiStretchInv(d: readonly number[]): number {
    const f = Math.fround;
    const len = f(Math.sqrt(f(f(f(d[0] * d[0]) + f(d[1] * d[1])) + f(d[2] * d[2]))));
    return Math.abs(len) <= UI_STRETCH_EPS ? 0 : f(1 / len);
}

export function uiStretchFactors(st: { lengthScale: number; velocityScale: number }, size: number, pivot: number, vx: number, vy: number, vz: number): [number, number] {
    const f = Math.fround;
    const inv = uiStretchInv([f(vx), f(vy), f(vz)]);
    return [f(f(f(f(size) * f(st.lengthScale)) * inv) + f(st.velocityScale)), f(f(size) * f(f(f(pivot) + f(pivot)) * inv))];
}

export function uiStretchSide(h: readonly number[], t: readonly number[]): [number, number] {
    const f = Math.fround;
    const cx = f(f(f(h[2]) * f(t[1])) - f(f(h[1]) * f(t[2])));
    const cy = f(f(f(t[2]) * f(h[0])) - f(f(h[2]) * f(t[0])));
    const l = f(Math.sqrt(f(f(f(cx * cx) + f(cy * cy)) + 0)));
    return l > UI_STRETCH_EPS ? [f(cx / l), f(cy / l)] : [0, 0];
}

const mulVector = (m: readonly number[], v: readonly number[]): number[] => [0, 1, 2].map((i) => Math.fround(Math.fround(Math.fround(m[i] * v[0]) + Math.fround(m[4 + i] * v[1])) + Math.fround(m[8 + i] * v[2])));
const mulPoint = (m: readonly number[], v: readonly number[]): number[] => mulVector(m, v).map((c, i) => Math.fround(m[12 + i] + c));

/** The UI bake's stretched quad, its inverse length by an exact square root and its side by a division ({@link uiStretchInv}, {@link uiStretchSide}), on `P` the world position, `V` velocity plus animated velocity, `k` size.y, velocityScale, lengthScale, twice the pivot's x and y and half the width, the camera term and column-major local-to-camera, world-to-camera, camera-to-world and side matrices: vertices A, B, C, D (texcoords (0, 1), (1, 1), (1, 0), (0, 0)). */
export function uiStretchQuad(P: readonly number[], V: readonly number[], k: readonly number[], pivoted: boolean, cam: readonly number[], l2c: readonly number[], w2c: readonly number[], c2w: readonly number[], sideTo: readonly number[]): number[] {
    const f = Math.fround;
    const [sizeY, velocityScale, lengthScale, twoX, twoY, half] = k;
    const d = mulVector(l2c, V).map((c, i) => f(c - cam[i]));
    const [len, q] = uiStretchFactors({ lengthScale, velocityScale }, sizeY, twoY / 2, d[0], d[1], d[2]);
    let hc = mulPoint(w2c, P);
    if (pivoted) hc = hc.map((c, i) => f(c + f(d[i] * q)));
    const tc = hc.map((c, i) => f(c - f(d[i] * len)));
    const [n0, n1] = uiStretchSide(hc, tc);
    const s = [f(half * n0), f(half * n1), f(half * 0)];
    const o = s.map((c) => f(twoX * c));
    const head = pivoted
        ? mulPoint(
              c2w,
              hc.map((c, i) => f(c + o[i])),
          )
        : P.map(f);
    const tail = mulPoint(c2w, pivoted ? tc.map((c, i) => f(c + o[i])) : tc);
    const sd = mulVector(sideTo, s);
    return [head, tail, tail, head].flatMap((p, j) => p.map((c, i) => f(j === 0 || j === 1 ? c + sd[i] : c - sd[i])));
}

const UI_W2C = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, -100, 1];
const UI_C2W = [1, 0, -0, 0, 0, 1, -0, 0, 0, 0, -1, 0, 0, 0, -100, 1];

const mul4 = (a: readonly number[], b: readonly number[]): number[] =>
    Array.from({ length: 16 }, (_, n) => {
        const f = Math.fround;
        const [c, r] = [n >> 2, n & 3];
        return f(f(f(f(a[r] * b[4 * c]) + f(a[4 + r] * b[4 * c + 1])) + f(a[8 + r] * b[4 * c + 2])) + f(a[12 + r] * b[4 * c + 3]));
    });

/** {@link uiStretchQuad} of a local particle under a node of world matrix `l2w` (column-major) and lossy scale `lossy`: local-to-camera is world-to-camera times `l2w`, the length argument lengthScale x lossy x, the side matrix camera-to-world with column j times lossy j, the size as stored. */
export function uiBakedStretch(l2w: readonly number[], lossy: readonly number[], pos: readonly number[], V: readonly number[], size: readonly [number, number], st: { lengthScale: number; velocityScale: number }, pivot: readonly [number, number]): number[] {
    const f = Math.fround;
    const side = UI_C2W.map((v, i) => (i < 12 ? f(v * f(lossy[i >> 2])) : v));
    const [twoX, twoY] = [f(2 * pivot[0]), f(2 * pivot[1])];
    const k = [f(size[1]), f(st.velocityScale), f(f(st.lengthScale) * f(lossy[0])), twoX, twoY, f(f(size[0]) * 0.5)];
    return uiStretchQuad(mulPoint(l2w, pos), V, k, twoX !== 0 || twoY !== 0, [0, 0, 0], mul4(UI_W2C, l2w), UI_C2W, UI_C2W, side);
}

/** A lane particle's baked quad as a sprite matrix in the container's px (`toPx` from world x, y), a `w` x `h` texture with its anchor at the corner: the texture's corners on the bake's B, C, D, A, its velocity plus animated velocity. */
export function uiBakedSprite(
    b: { l2w: readonly number[]; lossy: readonly number[]; toPx: readonly number[] },
    lane: { p: readonly number[]; v: readonly number[]; a: readonly number[] },
    size: readonly [number, number],
    st: { lengthScale: number; velocityScale: number },
    pivot: readonly [number, number],
    w: number,
    h: number,
): number[] {
    const V = [0, 1, 2].map((i) => Math.fround(lane.v[i] + lane.a[i]));
    const q = uiBakedStretch(b.l2w, b.lossy, lane.p, V, size, st, pivot);
    const [A, B, C] = [0, 3, 6].map((o) => [b.toPx[0] * q[o] + b.toPx[2] * q[o + 1] + b.toPx[4], b.toPx[1] * q[o] + b.toPx[3] * q[o + 1] + b.toPx[5]]);
    return [(C[0] - B[0]) / w, (C[1] - B[1]) / w, (A[0] - B[0]) / h, (A[1] - B[1]) / h, B[0], B[1]];
}

/** Writes a display object's local matrix from its position, a scale and a turn's cosine and sine as given, where PIXI would take the turn through its own sine and cosine. It stands until the next change of position, scale or rotation. */
function storyPlace(s: PIXI.DisplayObject, turn: readonly number[], sx: number, sy: number): void {
    storyPose(s, turn[0] * sx, -turn[1] * sx, turn[1] * sy, turn[0] * sy);
}

function viewUndo(box: PIXI.Container): number[] | null {
    box.transform.updateLocalTransform();
    const m = box.transform.localTransform;
    const det = m.a * m.d - m.b * m.c;
    return det ? [m.d / det, -m.b / det, -m.c / det, m.a / det] : null;
}

function viewSpot(inv: readonly number[], x: number, y: number, c: number, s: number): number[] {
    const [u, v] = [x * c - y * s, x * s + y * c];
    return [inv[0] * u + inv[2] * v, -(inv[1] * u + inv[3] * v)];
}

/** {@link storyPlace} for a quad Unity draws in the camera's frame inside a Local container: the container's turn and scale are taken back off, so only its translation carries the quad. */
function viewPlace(s: PIXI.DisplayObject, box: PIXI.Container, turn: readonly number[], sx: number, sy: number): void {
    box.transform.updateLocalTransform();
    const m = box.transform.localTransform;
    const det = m.a * m.d - m.b * m.c;
    const [a, b, c, d] = [turn[0] * sx, -turn[1] * sx, turn[1] * sy, turn[0] * sy];
    if (det) storyPose(s, (m.d * a - m.c * b) / det, (m.a * b - m.b * a) / det, (m.d * c - m.c * d) / det, (m.a * d - m.b * c) / det);
    else storyPose(s, a, b, c, d);
}

function storyPose(s: PIXI.DisplayObject, a: number, b: number, c: number, d: number): void {
    const t = s.transform as unknown as { _localID: number; _currentLocalID: number; _parentID: number };
    s.transform.localTransform.set(a, b, c, d, s.position.x - (s.pivot.x * a + s.pivot.y * c), s.position.y - (s.pivot.x * b + s.pivot.y * d));
    t._currentLocalID = t._localID;
    t._parentID = -1;
}

const QUAD_TURN = -0.15915493667125702;
const QUAD_WAVE = [-76.56861877441406, 81.60182189941406, -41.34165954589844, 6.283185005187988, 39.65703201293945];

const quadWave = (x: number): number => {
    const f = Math.fround;
    const big = x < 0 || Object.is(x, -0) ? -8388608 : 8388608;
    const z = f(0.25 - Math.abs(f(x - f(f(x + big) - big))));
    const z2 = f(z * z);
    const z4 = f(z2 * z2);
    const lo = f(f(f(z2 * QUAD_WAVE[2]) + QUAD_WAVE[3]) + f(z4 * f(f(z2 * QUAD_WAVE[0]) + QUAD_WAVE[1])));
    return f(z * f(f(f(z4 * z4) * QUAD_WAVE[4]) + lo));
};

/** The cosine and sine Unity's billboard builders take of a particle's turn: the angle in turns, folded to a quarter turn, through an odd polynomial of degree 9, in single precision. The builder of a system with 3D rotation folds its sine the other way (`three`). */
export function quadTurn(rad: number, three = false): [number, number] {
    const f = Math.fround;
    const x = f(f(rad) * QUAD_TURN);
    const s = quadWave(f(x + (three ? -0.25 : 0.25)));
    return [quadWave(x), three ? -s : s];
}

export function quatFrame(q: readonly number[]): number[] {
    const f = Math.fround;
    const [x, y, z, w] = q.map(f);
    const [x2, y2, z2] = [f(2 * x), f(2 * y), f(2 * z)];
    const diag = (a: number, a2: number, b: number, b2: number) => f(f(f(a * -a2) + f(b * -b2)) + 1);
    const off = (a: number, a2: number, b: number, b2: number) => f(f(a * a2) + f(b * b2));
    return [diag(y, y2, z, z2), off(w, -z2, y, x2), off(z, x2, w, y2), off(y, x2, w, z2), diag(x, x2, z, z2), off(y, z2, w, -x2), off(w, -y2, x, z2), off(y, z2, w, x2), diag(x, x2, y, y2)];
}

const halfTurn = (rad: number): [number, number] => {
    const h = Math.fround(Math.fround(Math.fround(rad) * 0.5) * -QUAD_TURN);
    return [quadWave(h), quadWave(Math.fround(h - 0.25))];
};

/** Unity's mesh particle turn as a quaternion: the three Euler turns by their half angles, each cosine and sine by the builders' polynomial. */
export function turnQuat(rx: number, ry: number, rz: number): number[] {
    const f = Math.fround;
    const [[cx, sx], [cy, sy], [cz, sz]] = [halfTurn(rx), halfTurn(ry), halfTurn(rz)];
    return [f(f(f(cz * sx) * cy) + f(sy * f(sz * cx))), f(f(sy * f(cz * cx)) - f(f(sz * sx) * cy)), f(f(f(sz * cx) * cy) - f(sy * f(cz * sx))), f(f(f(cz * cx) * cy) + f(sy * f(sz * sx)))];
}

export function axisQuat(axis: readonly number[], rad: number): number[] {
    const f = Math.fround;
    const [x, y, z] = axis.map(f);
    const r = unityRsqrt(Math.max(f(f(f(x * x) + f(y * y)) + f(z * z)), f(1e-30)), 2);
    const [c, s] = halfTurn(rad);
    return [f(f(x * r) * s), f(f(y * r) * s), f(f(z * r) * s), c];
}

/** What Unity's mesh builders hand their vertex kernel, row-major: `F . (R . diag(scale x size))`, the turn's columns scaled before the frame multiplies. */
export function meshBlock(frame: readonly number[], scale: readonly number[], size: readonly number[], q: readonly number[]): number[] {
    const f = Math.fround;
    const [F, R] = [frame.map(f), quatFrame(q)];
    const out = new Array<number>(9);
    for (let j = 0; j < 3; j++) {
        const c = [0, 3, 6].map((r) => f(f(R[r + j] * f(scale[j])) * f(size[j])));
        for (let i = 0; i < 3; i++) out[i * 3 + j] = f(f(F[i * 3] * c[0]) + f(f(F[i * 3 + 1] * c[1]) + f(F[i * 3 + 2] * c[2])));
    }
    return out;
}

export function meshSpot(b: readonly number[], x: number, y: number, z: number): number[] {
    const f = Math.fround;
    const [X, Y, Z] = [f(x), f(y), f(z)];
    return [0, 3, 6].map((i) => f(f(b[i] * X) + f(f(b[i + 1] * Y) + f(b[i + 2] * Z))));
}

/** Unity's billboard frame `G . R` in single precision, row-major: `R` the turn about z alone, or the builders' turn in 3D. The angles are the particle's own, which the builders take the other way round. */
export function frameTurn(g: readonly number[], rx: number, ry: number, rz: number, three: boolean): number[] {
    const f = Math.fround;
    const G = g.map(f);
    const [cz, pz] = quadTurn(rz, three);
    const a = new Array<number>(9);
    if (!three) {
        for (let i = 0; i < 9; i += 3) [a[i], a[i + 1], a[i + 2]] = [f(f(G[i] * cz) - f(G[i + 1] * pz)), f(f(G[i] * pz) + f(G[i + 1] * cz)), G[i + 2]];
        return a;
    }
    const [[cx, px], [cy, py]] = [quadTurn(rx, true), quadTurn(ry, true)];
    const [sx, sy, sz] = [-px, -py, -pz];
    const cc = f(cz * cy);
    const r = [f(cc + f(sz * f(sx * sy))), f(sz * cx), f(f(sz * f(cy * sx)) - f(cz * sy)), f(f(sy * f(cz * sx)) - f(sz * cy)), f(cz * cx), f(f(sx * cc) + f(sz * sy)), f(cx * sy), f(cx * cy)];
    for (let i = 0; i < 9; i += 3) {
        const [g0, g1, g2] = [G[i], G[i + 1], G[i + 2]];
        a[i] = f(f(g0 * r[0]) + f(f(g1 * r[1]) + f(g2 * r[2])));
        a[i + 1] = f(f(g0 * r[3]) + f(f(g1 * r[4]) + f(g2 * r[5])));
        a[i + 2] = f(f(g0 * r[6]) + f(f(g2 * r[7]) - f(g1 * sx)));
    }
    return a;
}

export function frameSpot(a: readonly number[], x: number, y: number, z = 0): number[] {
    const f = Math.fround;
    const [X, Y, Z] = [f(x), f(y), f(z)];
    return [0, 3, 6].map((i) => f(f(X * a[i]) + f(f(Z * a[i + 2]) + f(Y * a[i + 1]))));
}

/** The two upper corners of Unity's billboard without a pivot or a second size, turned about z alone: the turn is scaled by the half size before the frame multiplies. The lower corners are these mirrored through the centre. */
export function framePlain(g: readonly number[], rz: number, half: number): number[][] {
    const f = Math.fround;
    const [c, s] = quadTurn(rz);
    const [ch, sh] = [f(c * f(half)), f(s * f(half))];
    const [p, q, r] = [f(sh - ch), f(ch + sh), f(ch - sh)];
    return [[0, 3, 6].map((i) => f(f(f(g[i]) * p) + f(f(g[i + 1]) * q))), [0, 3, 6].map((i) => f(f(f(g[i]) * q) + f(f(g[i + 1]) * r)))];
}

/** Unity's Velocity alignment frame in single precision, row-major `[X | Z x X | Z]`: Z the velocity made a unit twice over by the refined estimate, X the unit of `(-v.y, v.x, 0)`. Null for a particle with no velocity across the screen. */
export function velocityTurn(v: readonly number[], m?: readonly number[]): number[] | null {
    const f = Math.fround;
    const unit = (a: number[]): number[] | null => {
        const l2 = f(f(a[0] * a[0]) + f(f(a[1] * a[1]) + f(a[2] * a[2])));
        const r = l2 > 0 ? unityRsqrt(l2, 2) : 0;
        return r > 0 && Number.isFinite(r) ? a.map((c) => f(c * r)) : null;
    };
    const n = unit(v.map(f));
    const via = (a: number[]) => (m ? [0, 1, 2].map((i) => f(f(a[0] * f(m[i])) + f(f(a[1] * f(m[3 + i])) + f(a[2] * f(m[6 + i]))))) : a);
    const [w, u] = [n && unit(via(n)), n && unit(m ? [0, 1, 2].map((i) => f(f(n[0] * f(m[3 + i])) - f(n[1] * f(m[i])))) : [-n[1], n[0], 0])];
    if (!w || !u) return null;
    const y = [f(f(w[1] * u[2]) - f(w[2] * u[1])), f(f(w[2] * u[0]) - f(w[0] * u[2])), f(f(w[0] * u[1]) - f(w[1] * u[0]))];
    return [u[0], y[0], w[0], u[1], y[1], w[1], u[2], y[2], w[2]];
}

const FRAME_ROWS = [0, 2, 1];

/** A billboard frame times the transform's scale as Unity's builders take it, before the turn: each row by the scale's x, z, y, or under Velocity alignment each column by x, y, z. */
export function frameScale(g: readonly number[], sc: readonly number[], columns = false): number[] {
    return g.map((v, i) => Math.fround(Math.fround(sc[columns ? i % 3 : FRAME_ROWS[(i / 3) | 0]]) * Math.fround(v)));
}

const BAKE_DEG = 57.295780181884766;
const BAKE_TURN = -0.01745329238474369;
const BAKE_ONE = [1, 1, 1];

function bakeQuat(x: number, y: number, z: number): number[] {
    const f = Math.fround;
    const [a, b, c] = [f(x * 0.5), f(y * 0.5), f(z * 0.5)];
    const [sx, cx, sy, cy, sz, cz] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)].map(f);
    const [nx, ny, mx, my] = [f(cx * 0), f(cy * 0), f(sx * 0), f(sy * 0)];
    const tx = f(my + f(nx + f(sx * cy)));
    const ty = f(mx + f(f(cx * sy) + ny));
    const tz = f(f(f(nx + ny) + 0) - f(sx * sy));
    const tw = f(f(f(cx * cy) - mx) - my);
    const [ox, oy, oz, ow] = [f(tx * 0), f(ty * 0), f(tz * 0), f(tw * 0)];
    return [f(f(f(sz * ty) + f(f(cz * tx) + ow)) - oz), f(f(oz + f(f(cz * ty) + ow)) - f(sz * tx)), f(f(ox + f(f(sz * tw) + f(cz * tz))) - oy), f(f(f(f(cz * tw) - ox) - oy) - f(sz * tz))];
}

/** The block the client's own UI particle baker turns a billboard's corners by, row-major in single precision: `G . diag(scale) . R`, `R` the engine's Euler quaternion (z, x, y, its zero terms kept) of the particle's turn taken the other way round, each angle read through degrees. */
export function bakeTurn(g: readonly number[], sc: readonly number[], rx: number, ry: number, rz: number, three: boolean): number[] {
    const f = Math.fround;
    const lane = (rad: number) => f(f(f(rad) * BAKE_DEG) * BAKE_TURN);
    const [x, y, z, w] = bakeQuat(three ? lane(rx) : -0, three ? lane(ry) : -0, lane(rz));
    const [x2, y2, z2] = [f(x + x), f(y + y), f(z + z)];
    const [xx, yy, zz, xy, yz, xz, wx, wy, wz] = [f(x * x2), f(y * y2), f(z * z2), f(x * y2), f(y * z2), f(x * z2), f(w * x2), f(w * y2), f(w * z2)];
    const r = [f(1 - f(yy + zz)), f(xy - wz), f(xz + wy), f(xy + wz), f(1 - f(xx + zz)), f(yz - wx), f(xz - wy), f(yz + wx), f(1 - f(xx + yy))];
    const m = g.map((v, i) => f(f(sc[i % 3]) * f(v)));
    return m.map((_, k) => f(f(f(f(m[k - (k % 3)] * r[k % 3]) + f(m[k - (k % 3) + 1] * r[3 + (k % 3)])) + f(m[k - (k % 3) + 2] * r[6 + (k % 3)])) + 0));
}

export function startLane(s: MMScalar | null | undefined, u: number): number | null {
    if (s?.mode !== "range") return null;
    const f = Math.fround;
    const [lo, hi] = [f(s.min * DEG), f(s.max * DEG)];
    return f(lo + f(f(u) * f(hi - lo))) / DEG;
}
const SEAT_THIRD = 0.33333298563957214;

interface ISeatFrame {
    axis: number[];
    base: number;
    inv?: number[];
    z?: number;
}

/** The frame Unity keys a Local system's depth in, in single precision and in its order of operations. `cols` are the three columns of view x local-to-world and `at` the system's origin in view space. The axis is the unit local vector the view axis comes from; `base` is the near plane less the camera's place along it. Null where the matrix has no cross-product inverse. */
export function seatFrame(cols: readonly number[][], at: readonly number[], near: number): ISeatFrame | null {
    const f = Math.fround;
    const sq = (v: readonly number[]): number => f(f(f(v[0] * v[0]) + f(v[1] * v[1])) + f(v[2] * v[2]));
    const cross = (a: number[], b: number[]): number[] => [f(f(a[1] * b[2]) - f(b[1] * a[2])), f(f(a[2] * b[0]) - f(b[2] * a[0])), f(f(a[0] * b[1]) - f(b[0] * a[1]))];
    const C = cols.map((c) => c.map(f));
    const mean = f(f(f(sq(C[0]) + sq(C[1])) + sq(C[2])) * SEAT_THIRD);
    let back = [0, 1, 2].map(() => [0, 0, 0]);
    if (!(mean < f(1e-30))) {
        const k = f(unityRsqrt(mean, 0) * SEAT_SCALE);
        const [c0, c1, c2] = C.map((c) => c.map((x) => f(x * k)));
        const rows = [cross(c1, c2), cross(c2, c0), cross(c0, c1)];
        const det = f(f(f(c0[0] * rows[0][0]) + f(c0[1] * rows[0][1])) + f(c0[2] * rows[0][2]));
        if (!(Math.abs(det) > f(1e-6))) return null;
        const r = f(1 / det);
        back = [0, 1, 2].map((i) => rows.map((v) => f(k * f(v[i] * r))));
    }
    const n = at.map((t) => -f(t));
    const cam = [0, 1, 2].map((i) => f(f(back[0][i] * n[0]) + f(f(back[1][i] * n[1]) + f(back[2][i] * n[2]))));
    const len = sq(back[2]);
    const axis = len > f(1e-30) ? back[2].map((x) => f(x * unityRsqrt(len, 2))) : [0, 0, 1];
    return { axis, base: f(f(near) - f(f(cam[2] * axis[2]) + f(f(cam[0] * axis[0]) + f(cam[1] * axis[1])))) };
}

export function seatLocal(fr: ISeatFrame, x: number, y: number, z: number): number {
    const f = Math.fround;
    const [a, i] = [fr.axis, fr.inv];
    const p = i ? [0, 3, 6].map((r) => f(i[r] * x + i[r + 1] * y + i[r + 2] * (z - (fr.z ?? 0)))) : [f(x), f(y), f(z)];
    return Math.min(f(fr.base + f(f(f(a[0] * p[0]) + f(a[1] * p[1])) + f(a[2] * p[2]))), f(-1e-6));
}

/** The key frame of a Local story system sorted by depth, from the px its local units take and the story camera's place in the container. */
export function seatFrameOf(d: IParticleSystemData, c: PIXI.Container): ISeatFrame | null {
    const lin = d.spawn3?.lin;
    if (!lin || !d.depth || d.depth.world || (d.sortMode !== 1 && d.sortMode !== 4)) return null;
    const [ox, oy, far] = storyCamera(c, d.depth.cam) ?? [0, 0, d.depth.cam];
    const unit = (far * d.depth.unit) / d.depth.cam;
    const z = d.depth.z ?? 0;
    const fr = seatFrame(
        [0, 1, 2].map((j) => [lin[j] / unit, lin[3 + j] / unit, -lin[6 + j] / unit]),
        [-ox / unit, oy / unit, -(far + z) / unit],
        d.arrayOrder ?? 0,
    );
    return fr && { ...fr, inv: inv3(lin), z };
}

const seatDies = (seats: unknown, p: ISeated & { age: number }, dt: number): boolean => (seats ? unityAge(p.pct ?? 0, dt, p.inv ?? 0) > 100 : p.age + dt >= p.life);

/** Story: the life Unity's modules read, the carried percent times 0.01 in single precision. */
export const pctLife = (pct: number | undefined): number => Math.fround(Math.fround(pct ?? 0) * Math.fround(0.01));
const lifeOf = (d: IParticleSystemData, p: { age: number; life: number; pct?: number }): number => (d.stepAge ? pctLife(p.pct) : p.age / p.life);
const lifeOver = (d: IParticleSystemData, p: { pct?: number }): boolean => !!d.stepAge && (p.pct ?? 0) >= 100;

/** A story system's live particles in the order of Unity's array. A frame's deaths leave before its births, as Unity's step runs ahead of its emit, and before any birth: a pooled particle can die and be born again inside one frame. */
class Seats<T extends ISeated> {
    readonly live: T[] = [];
    private born: T[] = [];
    private readonly gone = new Set<T>();

    add(p: T): void {
        this.reap();
        p.pct = 0;
        p.inv = unityRecip(p.life);
        this.born.push(p);
    }

    drop(p: T): void {
        this.gone.add(p);
    }

    private reap(): void {
        if (this.gone.size) arrayKill(this.live, (p) => this.gone.has(p));
        this.born = this.born.filter((p) => !this.gone.has(p));
        this.gone.clear();
    }

    settle(): void {
        this.reap();
        arrayEmit(this.live, this.born);
        this.born = [];
    }

    order(d: IParticleSystemData, fr?: ISeatFrame | null): T[] {
        const keys = Float32Array.from(this.live, (p) => (fr ? seatLocal(fr, p.x ?? 0, p.y ?? 0, p.z ?? 0) : seatKey(d, p)));
        return unitySort(keys, keys.length, d.sortMode !== 3).map((i) => this.live[i]);
    }
}

function trailWidth(trail: ITrail, size: number, rand: number, exact = false): number {
    if (TRAIL_W_DIAG.abs != null) return TRAIL_W_DIAG.abs;
    const mul = trail.widthOverTrail && !trail.taper ? scalarOf(trail.widthOverTrail, rand, 0.5) : 1;
    const base = (trail.sizeAffectsWidth ?? true) ? size : (trail.unitPx ?? 1);
    return Math.max(exact ? 0 : MIN_TRAIL_WIDTH, base * mul) * TRAIL_W_DIAG.scale;
}

export const J = { line: [] as number[], pos: new Float32Array(0), u: new Float32Array(0), col: new Float32Array(0), single: false };
const JOINT_SLOPE = 1e5;
const jointSlope = (v: number): number => Math.min(JOINT_SLOPE, Math.max(-JOINT_SLOPE, v));
const jointUnit = (x: number, y: number): [number, number] => {
    const l = Math.hypot(x, y);
    return l > 0 ? [x / l, y / l] : [Number.NaN, Number.NaN];
};

/** Unity's side and miter routine, the one its TrailRenderer shares, over camera-space points in world units: each segment's side faces the eye at its far point, segments shorter than `full` blend theirs, an interior point sits on the single-precision miter of its two segments and an end on its own segment's side. */
export function jointSides(P: readonly number[][], full: number): { off: [number, number][]; dist: number[] } {
    const n = P.length;
    const f32 = Math.fround;
    const floor = n > 2 ? 1e-5 : 1e-30;
    const [dist, ratio, side]: [number[], number[], [number, number][]] = [[], [], []];
    let keep: number[] | null = null;
    for (let k = 0; k < n; k++) {
        const j = Math.max(k, 1);
        let d = [P[j - 1][0] - P[j][0], P[j - 1][1] - P[j][1], P[j - 1][2] - P[j][2]];
        const sq = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        const len = Math.sqrt(sq);
        dist.push(k > 0 ? len : 0);
        ratio.push(len / full);
        if (sq < floor) {
            const next = j < n - 1 ? [P[j][0] - P[j + 1][0], P[j][1] - P[j + 1][1], P[j][2] - P[j + 1][2]] : d;
            if (next[0] * next[0] + next[1] * next[1] + next[2] * next[2] < floor) d = keep ?? [1, 0, 0];
            else keep = d = next;
        } else keep = d;
        const e = P[k].map((v) => (v < 0 || Object.is(v, -0) ? -1 : 1) * Math.max(Math.abs(v), 0.01));
        side.push(jointUnit(d[2] * e[1] - d[1] * e[2], d[0] * e[2] - d[2] * e[0]));
        if (k > 0 && len < full) {
            const w = Math.max(ratio[k] - 0.5, 0) * 2;
            const [a, b] = [side[k - 1], side[k]];
            const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            for (const [at, v] of [
                [k - 1, a],
                [k, b],
            ] as [number, [number, number]][]) {
                const m = [mid[0] + (v[0] - mid[0]) * w, mid[1] + (v[1] - mid[1]) * w];
                if (m[0] * m[0] + m[1] * m[1] > 1e-30) side[at] = jointUnit(m[0], m[1]);
            }
        }
    }
    const off: [number, number][] = [];
    for (let i = 0; i < n; i++) {
        if (i === 0 || i === n - 1) {
            const s = side[Math.min(i + 1, n - 1)];
            off.push([-s[0], -s[1]]);
            continue;
        }
        const lim = Math.max(Math.min(Math.max(ratio[i - 1], 0), 1) * 3, 1);
        const [a, b] = [side[i].map(f32), side[i + 1].map(f32)];
        const [m1, m2] = [jointSlope(f32(-a[0] / a[1])), jointSlope(f32(b[0] / -b[1]))];
        let m: [number, number] = [-a[0], -a[1]];
        if (!(Math.abs(f32(m1 - m2)) < 1e-5)) {
            const [c1, c2] = [f32(-a[1] - f32(m1 * -a[0])), f32(-b[1] - f32(-b[0] * m2))];
            const x = f32(f32(c2 - c1) / f32(m1 - m2));
            const y = f32(c1 + f32(m1 * x));
            const fade = Math.min(1, ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) * 50, ((a[0] + b[0]) ** 2 + (a[1] + b[1]) ** 2) * 50);
            m = [f32(a[0] + x) * fade - a[0], f32(a[1] + y) * fade - a[1]];
        }
        const l = Math.hypot(m[0], m[1]);
        off.push(l > lim ? [(m[0] / l) * lim, (m[1] / l) * lim] : m);
    }
    return { off, dist };
}

/** Unity's side and miter routine in single precision, each step in the engine's order, over camera-space points `[x, y, z]` and half the full width: every point's side (not a number where a segment has no direction to give), each interior point's miter (index `i` for point `i + 1`), each point's distance from the one before and their sum, held at 1e-6. */
export function jointSides32(P: readonly number[][], half: number): { side: number[][]; miter: number[][]; dist: number[]; total: number } {
    const f = Math.fround;
    const n = P.length;
    const full = f(f(half) + f(half));
    const per = full === 0 ? Number.POSITIVE_INFINITY : unityRecip(full, 0);
    const floor = f(n > 2 ? 1e-5 : 1e-30);
    const sq = (d: number[]) => f(f(f(d[0] * d[0]) + f(d[1] * d[1])) + f(d[2] * d[2]));
    const unit = (m: number[], least?: number, held?: number[]): number[] => {
        const l2 = f(f(m[0] * m[0]) + f(m[1] * m[1]));
        if (held && !(l2 > (least ?? 0))) return held;
        const r = l2 === 0 ? Number.POSITIVE_INFINITY : unityRsqrt(l2, 2);
        return [f(m[0] * r), f(m[1] * r)];
    };
    const [dist, ratio, side]: [number[], number[], number[][]] = [[], [], []];
    let [total, seen, keep] = [0, false, [0, 0, 0]];
    for (let k = 0; k < n; k++) {
        const j = k || 1;
        let d = [0, 1, 2].map((c) => f(P[j - 1][c] - P[j][c]));
        const len = f(Math.sqrt(sq(d)));
        dist.push(k ? len : 0);
        if (k) total = f(len + total);
        ratio.push(f(per * len));
        if (floor > sq(d)) {
            const next = n - 1 > j ? [0, 1, 2].map((c) => f(P[j][c] - P[j + 1][c])) : d;
            const small = floor > sq(next);
            d = small ? (seen ? keep : [1, 0, 0]) : next;
            if (!small) [keep, seen] = [next, true];
        } else [keep, seen] = [d, true];
        const e = P[k].map((v) => (v < 0 || Object.is(v, -0) ? -1 : 1) * Math.max(Math.abs(v), f(0.01)));
        side.push(unit([f(f(d[2] * e[1]) - f(d[1] * e[2])), f(f(d[0] * e[2]) - f(d[2] * e[0]))]));
        if (k && full > len) {
            const w0 = Math.max(f(ratio[k] - 0.5), 0);
            const w = f(w0 + w0);
            const [a, b] = [side[k - 1], side[k]];
            const mid = [f(f(a[0] + b[0]) * 0.5), f(f(a[1] + b[1]) * 0.5)];
            side[k - 1] = unit([f(mid[0] + f(f(a[0] - mid[0]) * w)), f(mid[1] + f(f(a[1] - mid[1]) * w))], f(1e-30), a);
            side[k] = unit([f(mid[0] + f(f(b[0] - mid[0]) * w)), f(mid[1] + f(f(b[1] - mid[1]) * w))], f(1e-30), b);
        }
    }
    const miter: number[][] = [];
    for (let i = 0; i < n - 2; i++) {
        const lim = Math.max(f(Math.min(Math.max(ratio[i], 0), 1) * 3), 1);
        const [a, b] = [side[i + 1], side[i + 2]];
        const [m1, m2] = [jointSlope(f(-a[0] / a[1])), jointSlope(f(b[0] / -b[1]))];
        let m = [-a[0], -a[1]];
        if (!(Math.abs(f(m1 - m2)) < f(1e-5))) {
            const [c1, c2] = [f(-a[1] - f(m1 * -a[0])), f(-b[1] - f(-b[0] * m2))];
            const x = f(f(c2 - c1) / f(m1 - m2));
            const y = f(c1 + f(m1 * x));
            const apart = f(f(f(f(b[0] - a[0]) ** 2) + f(f(b[1] - a[1]) ** 2)) * 50);
            const along = f(f(f(f(-b[0] - a[0]) ** 2) + f(f(-b[1] - a[1]) ** 2)) * 50);
            const fade = Math.min(Math.min(Math.max(apart, 0), 1), Math.min(Math.max(along, 0), 1));
            m = [f(f(f(a[0] + x) * fade) - a[0]), f(f(f(a[1] + y) * fade) - a[1])];
        }
        const l2 = f(f(m[0] * m[0]) + f(m[1] * m[1]));
        if (l2 > f(lim * lim)) {
            const r = unityRsqrt(l2, 2);
            m = [f(lim * f(m[0] * r)), f(lim * f(m[1] * r))];
        }
        miter.push(m);
    }
    return { side, miter, dist, total: Math.max(total, f(1e-6)) };
}

/** Unity's trail strip in camera space, single precision: per point its place along the line, U per texture mode, and the V = 1 and V = 0 vertices, `width(t, k)` wide and pushed along the camera's axis by `shift` widths. */
export function jointVerts(P: readonly number[][], half: number, mode: number, width: (t: number, k: number) => number, shift = 0): { a: number[][]; b: number[][]; u: number[]; t: number[]; dist: number[] } {
    const f = Math.fround;
    const n = P.length;
    const s = jointSides32(P, half);
    const seg = mode === 2 || mode === 3;
    const total = seg ? n - 1 : s.total;
    const per = unityRecip(total, 0);
    const out = { a: [] as number[][], b: [] as number[][], u: [] as number[], t: [] as number[], dist: s.dist };
    let along = 0;
    for (let k = 0; k < n; k++) {
        along = f(along + s.dist[k]);
        const t = f(per * (seg ? k : along));
        const w = f(width(Math.min(Math.max(t, 0), 1), k));
        const z = f(f(f(shift) * w) + P[k][2]);
        const h = f(w * 0.5);
        const inner = k > 0 && k < n - 1;
        const m = inner ? s.miter[k - 1] : s.side[Math.min(k + 1, n - 1)];
        const o = [f(h * m[0]), f(h * m[1])];
        const [up, down] = [
            [f(P[k][0] + o[0]), f(P[k][1] + o[1]), z],
            [f(P[k][0] - o[0]), f(P[k][1] - o[1]), z],
        ];
        out.a.push(inner ? down : up);
        out.b.push(inner ? up : down);
        out.u.push(f((mode === 1 || mode === 3 ? total : 1) * t));
        out.t.push(t);
    }
    return out;
}

export function jointXf(m: readonly number[], p: readonly number[]): number[] {
    const f = Math.fround;
    return [0, 1, 2].map((i) => f(f(f(m[i] * p[0]) + f(m[4 + i] * p[1])) + f(f(m[8 + i] * p[2]) + m[12 + i])));
}

/** Unity's trail job over one line in the units its points are kept in: the points go through the camera's matrix, the strip is built in camera space and comes back through the inverse. */
export function jointSpan(line: readonly number[][], cam: readonly number[], back: readonly number[], half: number, mode: number, width: (t: number, k: number) => number, shift = 0): ReturnType<typeof jointVerts> {
    const v = jointVerts(
        line.map((p) => jointXf(cam, p.map(Math.fround))),
        half,
        mode,
        width,
        shift,
    );
    return { ...v, a: v.a.map((p) => jointXf(back, p)), b: v.b.map((p) => jointXf(back, p)) };
}

/** Unity's minimum vertex distance test in single precision: the newest point and the particle, both in the units the distance is measured in, stand strictly farther apart than `min`. */
export function jointFar(q: readonly number[], at: readonly number[], min: number): boolean {
    const f = Math.fround;
    const d = [0, 1, 2].map((c) => f(f(q[c]) - f(at[c])));
    return f(f(f(d[0] * d[0]) + f(d[1] * d[1])) + f(d[2] * d[2])) > f(f(min) * f(min));
}

/** How far Unity draws a trail's oldest point toward the one after it, in single precision; not a number when the two were laid at one time. */
export function jointPull(now: number, life: number, old: number, next: number): number {
    const f = Math.fround;
    return Math.min(Math.max(f(f(f(f(now) - f(life)) - f(old)) / f(f(next) - f(old))), 0), 1);
}

/** Unity's trail expiry: the oldest point leaves once the one after it has outlived `life`, the last once it has itself. */
function jointExpire(hist: number[], zs: number[], now: number, life: number): number {
    let n = zs.length;
    const f = Math.fround;
    const out = J.single ? (t: number) => f(now) > f(f(life) + f(t)) : (t: number) => now - t > life;
    while (n >= 2 && out(hist[(n - 2) * 3 + 2])) n--;
    if (n === 1 && out(hist[2])) n = 0;
    hist.length = n * 3;
    zs.length = n;
    return n;
}

/** Unity's trail update, once an engine frame: old points leave, then a point is laid when the trail is empty or the particle stands farther than the minimum distance from the newest. `hist` holds `[x, y, time]` newest first with the depths in `zs`; `last` is the particle a tick ago and the next frame's time; `inv` turns px into the units the distance is measured in. `once` is a pre-roll step: Unity updates the trail once for it, at its end, however long it is. */
export function layJoint(hist: number[], zs: number[], last: number[], x: number, y: number, z: number, age: number, minD: number, step: number, life: number, inv?: readonly number[] | null, once = false): void {
    if (last.length < 5) {
        hist.unshift(x, y, age);
        zs.unshift(z);
        last.splice(0, last.length, x, y, age, z, age + step);
        return;
    }
    const [x0, y0, a0, z0] = last;
    if (once) last[4] = age;
    for (; last[4] <= age + 1e-9; last[4] += step) {
        const f = last[4] < age - 1e-9 ? (last[4] - a0) / (age - a0) : 1;
        const [tx, ty, tz] = J.single && f === 1 ? [x, y, z] : [x0 + (x - x0) * f, y0 + (y - y0) * f, z0 + (z - z0) * f];
        if (jointExpire(hist, zs, last[4], life)) {
            const d = [tx - hist[0], ty - hist[1], tz - zs[0]];
            const [a, b, c] = inv ? [0, 3, 6].map((r) => inv[r] * d[0] + inv[r + 1] * d[1] + inv[r + 2] * d[2]) : d;
            const to = (v: number[]) => (inv ? [0, 3, 6].map((r) => inv[r] * v[0] + inv[r + 1] * v[1] + inv[r + 2] * v[2]) : v);
            if (!(J.single ? jointFar(to([hist[0], hist[1], zs[0]]), to([tx, ty, tz]), minD) : a * a + b * b + c * c > minD * minD)) continue;
        }
        hist.unshift(tx, ty, last[4]);
        zs.unshift(tz);
    }
    last.splice(0, 4, x, y, age, z);
}

/** Unity's trail line into the scratch: the head, the points from the newest, and the oldest drawn in by how far it has outlived `life`. Returns the point count, 0 for no trail. */
export function jointLine(hist: number[], zs: number[], head: readonly number[], now: number, life: number): number {
    const n = jointExpire(hist, zs, now, life);
    if (!n) return 0;
    const L = J.line;
    L.length = 0;
    L.push(head[0], head[1], head[2]);
    for (let i = 0; i < n; i++) L.push(hist[i * 3], hist[i * 3 + 1], zs[i]);
    if (n >= 2) {
        const [old, next] = [hist[(n - 1) * 3 + 2], hist[(n - 2) * 3 + 2]];
        const k = J.single ? jointPull(now, life, old, next) : Math.min(1, Math.max(0, (now - life - old) / (next - old)));
        const r = Math.fround;
        for (let c = 0; c < 3; c++) L[n * 3 + c] = J.single ? r(r(L[n * 3 + c]) + r(r(r(L[(n - 1) * 3 + c]) - r(L[n * 3 + c])) * k)) : L[n * 3 + c] + (L[(n - 1) * 3 + c] - L[n * 3 + c]) * k;
    }
    return n + 1;
}

/** Unity's particle trail strip over the scratch line (`[x, y up, depth]` px, `n` points) into the scratch buffers: per point the V = 0 vertex then the V = 1 vertex in the container's y-down frame, U per texture mode with Tile in world units, and the colour. False when the line has no length. */
export function jointStrip(n: number, j: IJoints, cam: readonly number[] | null, full: number, mode: number, half: (t: number, k: number) => number, tint: (t: number, k: number) => number[]): boolean {
    const [cx, cy, far] = cam ?? [0, 0, j.cam];
    const unit = (far * j.unit) / j.cam;
    const L = J.line;
    const P: number[][] = [];
    for (let k = 0; k < n; k++) P.push([(L[k * 3] - cx) / unit, (L[k * 3 + 1] + cy) / unit, -(far + L[k * 3 + 2]) / unit]);
    const seg = mode === 2 || mode === 3;
    if (J.single) {
        const r = Math.fround;
        const [tx, ty, tz] = [r(-cx / unit), r(cy / unit), r(-far / unit)];
        const v = jointSpan(
            P.map((_, k) => [L[k * 3] / unit, L[k * 3 + 1] / unit, L[k * 3 + 2] / unit]),
            [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, tx, ty, tz, 1],
            [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, -tx, -ty, tz, 1],
            full / unit / 2,
            mode,
            (t, k) => (2 * half(t, k)) / unit,
        );
        if (!seg && !v.dist.some((d) => d > 0)) return false;
        if (J.u.length < n) [J.pos, J.u, J.col] = [new Float32Array(n * 8), new Float32Array(n * 2), new Float32Array(n * 8)];
        for (let k = 0; k < n; k++) {
            J.pos.set([v.b[k][0] * unit, -v.b[k][1] * unit, v.a[k][0] * unit, -v.a[k][1] * unit], k * 4);
            J.u[k] = v.u[k];
            J.col.set(tint(Math.min(1, Math.max(0, v.t[k])), k), k * 4);
        }
        return true;
    }
    const { off, dist } = jointSides(P, full / unit);
    let total = 0;
    for (const v of dist) total += v;
    if (!seg && !(total > 0)) return false;
    if (J.u.length < n) [J.pos, J.u, J.col] = [new Float32Array(n * 8), new Float32Array(n * 2), new Float32Array(n * 8)];
    let along = 0;
    for (let k = 0; k < n; k++) {
        along += dist[k];
        const t = seg ? k / (n - 1) : along / total;
        const tc = Math.min(1, Math.max(0, t));
        const h = half(tc, k);
        const [x, y, ox, oy] = [L[k * 3], L[k * 3 + 1], off[k][0] * h, off[k][1] * h];
        J.pos.set([x + ox, -(y + oy), x - ox, -(y - oy)], k * 4);
        J.u[k] = t * (mode === 1 ? total : mode === 3 ? n - 1 : 1);
        J.col.set(tint(tc, k), k * 4);
    }
    return true;
}

const jointByte = (v: number): number => Math.trunc(Math.fround(Math.fround(Math.min(1, Math.max(0, v)) * 255) + 0.5));
const jointMul = (a: number, b: number): number => ((a + 1) * b) >> 8;
const JOINT_RGBA = ["r", "g", "b", "a"] as const;

/** One track of Unity's blended gradient in single precision: the time on its 16-bit grid held inside the track's ends, then the first key at or past it against the key before. A track of one key reads 1. */
export function jointTrack(keys: readonly number[][], t: number, ch: number): number {
    const n = keys.length;
    if (n < 2) return 1;
    const f32 = Math.fround;
    const at = Math.min(Math.max(f32(f32(t) * 65535), keys[0][0]), keys[n - 1][0]);
    let i = 1;
    while (i < n - 1 && at > keys[i][0]) i++;
    const [p, q] = [keys[i - 1], keys[i]];
    const k = Math.min(f32(f32(at - p[0]) / Math.max(q[0] - p[0], f32(1e-6))), 1);
    return f32(p[ch] + f32(k * f32(q[ch] - p[ch])));
}

/** One track of Unity's Fixed gradient: the first key whose time is at or past the time on the 16-bit grid, the last key past the end. A track of one key reads 1. */
export function jointStep(keys: readonly number[][], t: number, ch: number): number {
    if (keys.length < 2) return 1;
    const at = Math.min(Math.fround(Math.fround(t) * 65535), keys[keys.length - 1][0]);
    return (keys.find((k) => at <= k[0]) ?? keys[keys.length - 1])[ch];
}

interface IGradTable {
    t: number[];
    c: number[][];
    r: number[];
    fixed: boolean;
}

const GRAD_GRID = 0.000015259021893143654;
const GRAD_TABLES = new WeakMap<object, IGradTable>();

/** The table Unity's Colour over Lifetime reads in place of its gradient: the distinct key times of both tracks and the end, the gradient's byte colour at each, and each span's reciprocal refined twice. Colour key times are multiplied onto 0..1, alpha key times divided, so one grid time can stand twice. */
export function gradTable(k: IJointKeys, memo: object = k): IGradTable {
    const hit = GRAD_TABLES.get(memo);
    if (hit) return hit;
    const f = Math.fround;
    const [c, a, fixed] = [k.c ?? [], k.a ?? [], !!k.fixed];
    const own = new Set([...c.map((q) => f(f(q[0]) * GRAD_GRID)), ...a.map((q) => f(f(q[0]) / 65535))]);
    const t = [...own].map((v) => (fixed ? f(v - GRAD_GRID) : v)).sort((x, y) => x - y);
    t.push(1);
    const read = fixed ? jointStep : jointTrack;
    const cols = t.map((v) => [jointByte(read(c, v, 1)), jointByte(read(c, v, 2)), jointByte(read(c, v, 3)), jointByte(read(a, v, 1))]);
    const tb = { t, c: cols, r: t.map((v, i) => (i ? unityRecip(v - t[i - 1], 1e-6) : 0)), fixed };
    GRAD_TABLES.set(memo, tb);
    return tb;
}

const byteMix = (lo: readonly number[], hi: readonly number[], fr: number): number[] => lo.map((p, i) => (p + ((fr * (hi[i] - p) + 128) >> 8)) & 255);

/** The table read at a time in 0..1, in bytes. Blend walks the spans up to the first key past the time, mixing each pair of byte colours by an 8-bit fraction; Fixed takes the first key past the time. */
export function gradRead(tb: IGradTable, t: number): number[] {
    const n = tb.t.length;
    if (tb.fixed) {
        const k = tb.t.findIndex((v) => v > t);
        return tb.c[k < 0 ? n - 1 : k];
    }
    const f = Math.fround;
    let out = [255, 255, 255, 255];
    for (let k = 1; k < n; k++) {
        const fr = Math.trunc(f(f(tb.r[k] * Math.min(Math.max(f(t - tb.t[k - 1]), 0), 1)) * 255));
        out = byteMix(tb.c[k - 1], tb.c[k], fr);
        if (tb.t[k] > t) break;
    }
    return out;
}

const stopKeys = (stops: IColorStop[]): IJointKeys => ({ c: stops.map((s) => [Math.round(s.t * 65535), s.r, s.g, s.b]), a: stops.map((s) => [Math.round(s.t * 65535), s.a]) });

/** A particle's colour as Unity's renderer prepares it, in bytes: the start colour times Colour over Lifetime read at the age percent (`round(a b / 255)`), between two gradients mixed at the particle's draw. Null for the states and key counts this law does not cover. */
export function storyTint(col: MMColor | null | undefined, pct: number | undefined, rand: number, start: IRGBA): number[] | null {
    return tintAt(col, Math.max(pctLife(pct), 0), rand, start);
}

/** {@link storyTint} read at a life fraction `t` in 0..1. */
export function tintAt(col: MMColor | null | undefined, t: number, rand: number, start: IRGBA): number[] | null {
    if (col?.mode !== "gradient" || col.pick) return null;
    const hi = gradTable(col.keys ?? stopKeys(col.stops), col.keys ?? col.stops);
    const low = col.keysMin || col.stopsMin ? gradTable(col.keysMin ?? stopKeys(col.stopsMin ?? []), col.keysMin ?? col.stopsMin) : null;
    if (hi.t.length > 13 || (low && (low.t.length > 13 || low.fixed || hi.fixed))) return null;
    const life = low ? byteMix(gradRead(low, t), gradRead(hi, t), Math.trunc(Math.fround(Math.fround(rand) * 255))) : gradRead(hi, t);
    return JOINT_RGBA.map((k, i) => byteMul(jointByte(start[k]), life[i]));
}

/** A story particle's start colour in Unity's bytes: two colours mixed in single precision at the particle's draw, a gradient read at that draw (Random Color) or on the clock. Null for one colour and for two gradients. */
export function storyStart(c: MMColor | null | undefined, t: number, u?: number): number[] | null {
    if (c?.mode === "twoColors") return jointStart({ lo: JOINT_RGBA.map((k) => c.min[k]), color: JOINT_RGBA.map((k) => c.max[k]) }, u ?? Math.random());
    if (c?.mode !== "gradient" || c.stopsMin || c.keysMin) return null;
    return jointStart(c.keys ?? stopKeys(c.stops), c.pick ? (u ?? Math.random()) : t);
}

/** Operator systems read colour through the same byte table and single-precision start mix as story ones; `?colortable=0` keeps the float blend. */
const COLOR_TABLE_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("colortable") !== "0";

/** An operator gradient is its merged stops: fewer than two rebuild no track, the exporter marks `table: false` on a Fixed gradient or one the engine loads differently, and a colour that carries `pick`, `stopsMin` or raw keys keeps the float blend. */
const opTable = (d: IParticleSystemData, c: MMColor | null | undefined): boolean => COLOR_TABLE_ON && !d.storyExact && (c?.mode !== "gradient" || (c.stops.length >= 2 && c.table !== false && !c.pick && !c.stopsMin && !c.keys && !c.keysMin));

/** An operator Random Color start reads its place in the gradient off the size roll through the shader hash, so the pick adds no draw and later particles keep their phase. */
export const opPickRoll = (d: IParticleSystemData, roll: number): number | undefined => (!d.storyExact && d.startColor?.mode === "gradient" && d.startColor.pick && !d.startColor.stopsMin ? Math.abs(Math.sin(roll * 12.9898) * 43758.5453) % 1 : undefined);

function storyBirth(d: IParticleSystemData, t: number, draw: number | undefined): IRGBA {
    const b = d.stepAge || opTable(d, d.startColor) ? storyStart(d.startColor, t, draw) : null;
    return b ? { r: b[0] / 255, g: b[1] / 255, b: b[2] / 255, a: b[3] / 255 } : sampleColor(d.startColor, t, draw);
}

export const meshShade = (c: number, m: number): number => jointMul(Math.round(m * 255), jointByte(c)) / 255;

/** Colour over Lifetime mixes two gradients at a draw of its own, which Rotation over Lifetime's range does not share. */
const storyMix = (d: IParticleSystemData): number | undefined => (d.colorOverLife?.mode === "gradient" && (d.colorOverLife.keysMin || d.colorOverLife.stopsMin) ? Math.random() : undefined);

function storyOwn(d: IParticleSystemData, p: { pct?: number; rand: number; mix?: number }, start: IRGBA, lf: number): IRGBA | null {
    const b = d.stepAge ? storyTint(d.colorOverLife, p.pct, p.mix ?? p.rand, start) : opTable(d, d.colorOverLife) ? tintAt(d.colorOverLife, lf, p.mix ?? p.rand, start) : null;
    return b && { r: b[0] / 255, g: b[1] / 255, b: b[2] / 255, a: b[3] / 255 };
}

/** A UI particle's colour as the engine hands it to the client's bake: Colour over Lifetime read from its key tracks at the struct's age, into the start colour's bytes as `(a + 1) b >> 8`. */
function bakeOwn(d: IParticleSystemData, p: { pct?: number; inv?: number; mix?: number }, start: IRGBA): IRGBA | null {
    const col = d.colorOverLife;
    if (d.uiNode === undefined || !d.stepAge || col?.mode !== "gradient" || !col.keys || col.pick) return null;
    const low = col.bakePair === true && !col.keys.fixed && !col.keysMin?.fixed ? col.keysMin : undefined;
    if (!low && (col.keysMin || col.stopsMin)) return null;
    const t = jointAge(p.pct ?? 0, p.inv ?? 1);
    const life = low ? bakePair(low, col.keys, t, Math.floor((p.mix ?? 0) * BAKE_DRAWS)) : (jointBytes(col.keys, null, t, 0) ?? []);
    const b = JOINT_RGBA.map((k, i) => jointMul(life[i], jointByte(start[k])));
    return { r: b[0] / 255, g: b[1] / 255, b: b[2] / 255, a: b[3] / 255 };
}

const BAKE_DRAW = 1.1920930376163597e-7;
const BAKE_DRAWS = 8388608;

export function bakePair(lo: IJointKeys, hi: IJointKeys, t: number, k: number): number[] {
    const fr = Math.trunc(Math.fround(Math.fround(k * BAKE_DRAW) * 255));
    return byteMix(jointBytes(lo, null, t, 0) ?? [], jointBytes(hi, null, t, 0) ?? [], fr);
}

function jointBytes(keys: IJointKeys | null | undefined, c: MMColor | undefined | null, t: number, rand: number): number[] | null {
    if (keys?.color) return keys.color.map(jointByte);
    const read = keys?.fixed ? jointStep : jointTrack;
    if (keys?.c && keys.a) return [...[1, 2, 3].map((ch) => jointByte(read(keys.c ?? [], t, ch))), jointByte(read(keys.a, t, 1))];
    if (!c) return null;
    const v = sampleColor(c, t, rand);
    return JOINT_RGBA.map((k) => jointByte(v[k]));
}

/** Unity's trail vertex colour, multiplied in bytes as `(a + 1) b >> 8`: the trail's colour over lifetime into the particle's colour when inherited (white otherwise), then that into the colour over the trail at `t`. Each gradient is read from its raw key tracks when the export carries them. */
export function jointTint(trail: ITrail, lf: number, rand: number, own: IRGBA | readonly number[]): (t: number) => number[] {
    const life = jointBytes(trail.joints?.life, trail.colorOverLifetime, lf, rand);
    const mine = "r" in own ? JOINT_RGBA.map((c) => jointByte(own[c])) : own;
    const base = mine.map((c, i) => jointMul(life ? life[i] : 255, trail.inheritParticleColor ? c : 255));
    return (t) => {
        const band = jointBytes(trail.joints?.band, trail.colorOverTrail, t, rand);
        return base.map((v, i) => jointMul(v, band ? band[i] : 255) / 255);
    };
}

/** The time Unity's trail job reads a particle's lifetime gradients at, from its age percent and inverse lifetime: the start lifetime less what remains, over the start lifetime, each step in single precision. */
export function jointAge(pct: number, inv: number): number {
    const f = Math.fround;
    const life = f(1 / inv);
    const left = f(life * f(f(pct * f(-0.01)) + 1));
    return life === 0 ? 0 : Math.max(f(f(life - left) / life), 0);
}

/** A particle's start colour as Unity's initial module stores it, in bytes: a constant, a mix of two colours at the particle's draw `u`, or a gradient read at that draw. */
export function jointStart(k: IJointKeys, u: number): number[] {
    const f = Math.fround;
    const lo = k.lo;
    if (k.c && k.a) return jointBytes(k, null, u, 0) ?? [];
    return (k.color ?? [1, 1, 1, 1]).map((v, i) => jointByte(lo ? f(f(lo[i]) + f(f(u) * f(f(v) - f(lo[i])))) : v));
}

export function jointMine(j: IJoints | null | undefined, start: readonly number[] | undefined, t: number, a: IRGBA, b: IRGBA): IRGBA | readonly number[] {
    if (!j?.own || !start) return jointOwn(a, b);
    const life = jointBytes(j.own.life, null, t, 0);
    return life ? start.map((c, i) => jointMul(life[i], c)) : start;
}

const jointClock = (p: { pct?: number; inv?: number }, lf: number): number => (p.inv ? jointAge(p.pct ?? 0, p.inv) : lf);
const jointDraw = (j: IJoints | null | undefined): boolean => !!(j?.own && (j.own.start.lo || j.own.start.pick));

const jointWidth = (trail: ITrail, j: IJoints, size: number): number => ((trail.sizeAffectsWidth ?? true) ? size / (j.size || 1) : 1) * j.width;
const jointOwn = (a: IRGBA, b: IRGBA): IRGBA => ({ r: a.r * b.r, g: a.g * b.g, b: a.b * b.b, a: a.a * b.a });
const jointHeld = (p: { hist?: number[] }): IDriftable => ({ x: 0, y: 0, vx: 0, vy: 0, hist: p.hist });

interface IRibbonPoint {
    x: number;
    y: number;
    z: number;
    size: number;
    rand: number;
    lf: number;
    key: number;
    own: IRGBA | readonly number[];
}

/** A ribbon's point with Unity's sort key, the age in single precision as `percent of life / inverse lifetime`. */
export function ribbonPoint(p: { x: number; y: number; age: number; life: number; rand: number; pct?: number; inv?: number }, z: number, size: number, own: IRGBA | readonly number[]): IRibbonPoint {
    const key = p.inv ? Math.fround((p.pct ?? 0) / p.inv) : Math.fround(Math.fround((100 * p.age) / p.life) / Math.fround(1 / p.life));
    return { x: p.x, y: p.y, z, size, rand: p.rand, lf: jointClock(p, p.age / p.life), key, own };
}

/** One particle's trail through its rope: false once no point is left. */
export function jointRope(rope: RamRope, trail: ITrail, cam: readonly number[] | null, hist: number[], zs: number[], head: readonly number[], now: number, life: number, size: number, rand: number, lf: number, own: IRGBA | readonly number[]): boolean {
    const j = trail.joints as IJoints;
    const n = jointLine(hist, zs, head, now, life);
    const w = jointWidth(trail, j, size);
    const half = (t: number) => (trail.widthOverTrail ? scalarOf(trail.widthOverTrail, rand, t) : 1) * w * 0.5;
    rope.strip(n > 0 && jointStrip(n, j, cam, 2 * w, trail.textureMode ?? 0, half, jointTint(trail, lf, rand, own)) ? n : 0);
    return n > 0;
}

/** A rope whose width is ours to set - `PIXI.SimpleRope` minus the one line that forces
 *  `width = texture.height`. `updateVertices()` is driven from the emitter update instead of
 *  PIXI's autoUpdate, so the width can track `sizeOverLife`. */
/** A dead particle's trail, kept until its last vertex is older than the trail's vertex lifetime (Unity `dieWithParticles` false). */
interface IAfterTrail {
    rope: RopeMesh;
    pts: PIXI.Point[];
    hist: number[];
    age: number;
    life: number;
    width: number;
    taper?: (u: number) => number;
    joint?: { trail: ITrail; cam: () => number[] | null; zs: number[]; head: number[]; size: number; rand: number; own: IRGBA | readonly number[] };
}

function ageAfterTrail(o: IAfterTrail, dt: number): boolean {
    o.age += dt;
    if (o.joint) return jointRope(o.rope as RamRope, o.joint.trail, o.joint.cam(), o.hist, o.joint.zs, o.joint.head, o.age, o.life, o.joint.size, o.joint.rand, 1, o.joint.own);
    const cutoff = o.age - o.life;
    if (o.hist[2] < cutoff) return false;
    let n = 0;
    for (let i = 0; i < o.hist.length / 3; i++) {
        TRAIL_LINE[n * 2] = o.hist[i * 3];
        TRAIL_LINE[n * 2 + 1] = o.hist[i * 3 + 1];
        n++;
        if (o.hist[i * 3 + 2] < cutoff) break;
    }
    resampleTrail(TRAIL_LINE, n, (o.rope.geometry as PIXI.RopeGeometry).points as PIXI.Point[]);
    o.rope.setWidth(o.width, o.taper);
    return true;
}

class RopeMesh extends PIXI.Mesh<PIXI.MeshMaterial> {
    constructor(texture: PIXI.Texture, points: PIXI.Point[], width: number) {
        super(new PIXI.RopeGeometry(width, points, 0), new PIXI.MeshMaterial(texture));
    }
    setWidth(w: number, taper?: (u: number) => number): void {
        const g = this.geometry as PIXI.RopeGeometry;
        g._width = w;
        g.updateVertices();
        if (!taper) return;
        const v = g.buffers[0].data;
        const n = g.points.length;
        for (let i = 0; i < n; i++) {
            const m = taper(n > 1 ? i / (n - 1) : 0);
            const { x, y } = g.points[i];
            v[i * 4] = x + (v[i * 4] - x) * m;
            v[i * 4 + 1] = y + (v[i * 4 + 1] - y) * m;
            v[i * 4 + 2] = x + (v[i * 4 + 2] - x) * m;
            v[i * 4 + 3] = y + (v[i * 4 + 3] - y) * m;
        }
        g.buffers[0].update();
    }
}

/** Fixed step (s) the prewarm pre-roll simulates at - fine enough that a 2/s emitter lands
 *  its particles on the right ages, coarse enough that a 5 s pre-roll is 150 steps. */
const PREWARM_STEP = 1 / 30;
/** Hard cap on pre-roll steps, so a pathological `duration` cannot stall the load. */
const PREWARM_MAX_STEPS = 300;

/** Honour Unity's `simulationSpeed` / `prewarm`? **`simSpeed` is ON since 2026-08-12
 *  (`?simspeed=0` disables); `prewarm` stays OFF (`?prewarm=1`).** The sections below are the
 *  history in order, each measured; the last one is the current verdict.
 *
 *  Corpus census (`probe_simspeed`, 13069 systems / 83 bundles): **1700 systems below 1x, 403
 *  above, 3057 prewarmed** (963 both), touching **80 of 83 skins**.
 *
 *  ## RETRACTED: "both fields are inert in the client"
 *
 *  The old note here concluded that an L2D player driving emitters from a director clock
 *  (`Simulate(dt)` rather than `Play()`) triggers neither field, so our model was "correct on
 *  every count". **The client binary says otherwise.** The IL2CPP dump has TWO particle paths:
 *
 *    - `Torappu.UI.UIParticleRenderer::_Simulate` steps systems by hand with
 *      `Simulate(dt, withChildren: false, restart: false, fixedTimeStep: false)` - but its
 *      callers are all UI SCREENS (item select, missions, activity plugins), not dynchars.
 *    - Dynchar effects come from `DynIllustEffectHolder::_LoadEffect`, which just instantiates
 *      a prefab and parents it. There is NO `ParticleSystem.Play` call anywhere in the dynchar
 *      code because the systems author `playOnAwake`, and the scene is rendered by a camera
 *      into a RenderTexture. They run on Unity's NATIVE simulation, which reads both fields
 *      from the serialized data in C++ - never through the C# property. (A caller census
 *      showing `get_prewarm`/`get_simulationSpeed` with zero non-XLua callers therefore proves
 *      nothing: that is exactly what a natively-consumed field looks like.)
 *
 *  So the engine DOES apply both to dynchar systems, and the earlier measured regression was
 *  our bug, not Unity's semantics.
 *
 *  ## The two bugs that were fixed
 *
 *  1. **Clock contamination.** `this.time` is the SYSTEM clock (scaled by `speed`), yet it was
 *     also fed to `driftWithBone`/`sampleColorCurve` as "absolute seconds since `_Start`" for
 *     the DIRECTOR's curves. At `simSpeed = 0.3` those cinematic curves ran 3.3x slow. Split
 *     out as {@link Emitter.cineTime} - real timeline, never scaled, never advanced by the
 *     pre-roll.
 *  2. **Truncated pre-roll.** The roll was `ceil(duration / PREWARM_STEP)` steps capped at
 *     `PREWARM_MAX_STEPS`, so any `duration` over 10 s silently stopped short of steady state -
 *     the exact failure prewarm exists to prevent. The step now adapts so the cap can never
 *     truncate, and the last step is partial so the roll lands exactly on `duration`.
 *
 *  ## Verified: steady state is now actually reached
 *
 *  `quad_p` (Virtuosa's diamond rings, `simSpeed` 0.3, prewarmed, lifetime 5 s) drawn alone at
 *  t=12, isolated against the particle-free plate:
 *
 *      flags OFF (shipped)          17697 px   extent 466x235
 *      simSpeed ONLY                  942 px   extent 116x 89   <- collapsed, the old failure
 *      simSpeed + prewarm (fixed)   20084 px   extent 494x241   <- full size
 *
 *  Note `simSpeed` alone still collapses it, and SHOULD: a non-prewarmed system at 0.3x has
 *  genuinely not filled by t=12. The pair is what has to be judged, and the pair is correct.
 *  Measured against the game's own ring edges (same centre, metric and box), the fix also spans
 *  the right radial range for the first time - GAME->ours 7.3 -> **5.7 px**, span 43-143 ->
 *  47-175 against the game's 45-171. The shipped build misses the outermost ring entirely.
 *
 *  ## Why it is still OFF by default
 *
 *      variant          mly       cel       ska       sum
 *      baseline (off) 17.525    19.270    10.530    47.325
 *      BOTH (fixed)   17.522    19.460    10.502    47.484
 *
 *  Mlynar and Skadi improve; Virtuosa regresses, and **all of it is one beat** - t=10 costs
 *  +1.704 while her other six beats improve or are neutral (t=12 -0.168, t=14 -0.163,
 *  t=17 -0.060). t=10 is the diamond-ring beat, and what differs there is the emission PHASE,
 *  which is UNMATCHABLE by construction: a dynchar system starts on `playOnAwake` when its
 *  prefab finishes loading, then advances on real frame deltas, so its phase is set by runtime
 *  asset-load timing - not serialised, and not reproducible between two runs of the game.
 *  Turning these on trades one arbitrary phase for another, so the net MADC is measuring noise
 *  in a degree of freedom we cannot win.
 *
 *  ## THE CORPUS RENDER - run, and it settles the default
 *
 *  **77 of the 82 deployed skins carry these fields** (1171 systems with `simSpeed`, 2572
 *  prewarmed, of 4560). Every affected skin rendered twice, shipped vs candidate, at
 *  t = 2/6/10/14 - 154 renders, 616 frames. No game reference exists for 74 of them, so this is
 *  not a parity score; it asks whether the change DESTROYS or BLOWS OUT any skin.
 *
 *  **75 of 77 are neutral** (60+ move < 0.2 luma; the rest are background/fog layers at a
 *  different phase, no saturation, no content loss). **One is destroyed:**
 *  `char_4080_lin_nian#10` at t=6 goes 139.62 -> 154.85 frame mean with the saturated fraction
 *  DOUBLING, 0.145 -> 0.284, over half the frame - her snow globe blows to a white blob and the
 *  character inside disappears.
 *
 *  `psonly` attribution puts it almost entirely in her **sys0**, which is `maxParticles: 1`:
 *  ONE additive Ram-dissolve mesh at `startSize` 1938 px covering half the frame, rate 1/s,
 *  lifetime = duration = 1 s. With a single continuously-replaced particle the render IS that
 *  particle's age - `fmod(6, 1) = 0.0` at speed 1, versus `(1.0 prewarm + 0.3*6) = 2.8 -> 0.8`
 *  at speed 0.3. Same dissolve ring, different point in its cycle. **So it is the unmatchable
 *  emission phase again, not a simulation error** - a `maxParticles: 1` system has no steady
 *  state to average into, so "steady-state neutral" says nothing about it. It is still not safe
 *  to ship: the frame genuinely hides the character and no capture exists to say which phase is
 *  right.
 *
 *  ## A prewarm GATE was built, swept, and REVERTED - do not re-derive it
 *
 *  Gating `simSpeed` on `prewarmOf` (honour the speed only where the system reaches steady
 *  state) is the obvious response, and it is wrong. Built it, re-ran the full 77-skin sweep:
 *
 *      char_4080_lin_nian#10   ungated +15.23 (dSat +0.1388)   gated +15.23 (dSat +0.1387)
 *      flagged skins           ungated 2                       gated 2
 *      mean |dMean|            ungated 0.605                   gated 0.632   (WORSE)
 *      improved 11 skins, worsened 7, left 59 byte-unchanged
 *
 *  The destructive skin does not move, because 14 of lin's 15 `simSpeed` systems ALREADY
 *  prewarm - the gate excludes exactly one. Its only wins were narrow (`mlynar_epoque#28`
 *  +1.89 -> +0.08; benchmark sum 47.463 vs 47.484) and did not pay for coupling the two flags
 *  behind a non-obvious rule, so it was reverted.
 *
 *  **No gate on the data can fix this case**: the failing system is `maxParticles: 1`, so its
 *  appearance is purely its single particle's AGE. There is no steady state to reach, which is
 *  exactly why the steady-state argument the gate rests on does not apply - and the phase is
 *  not in the data at all.
 *
 *  ## Verdict before 2026-08-12: both stay OFF (inverted for `simSpeed` below)
 *
 *      variant          mly       cel       ska       sum
 *      baseline (off) 17.525    19.270    10.530    47.325
 *      BOTH           17.522    19.460    10.502    47.484
 *      (gated variant 17.514    19.436    10.513    47.463 - reverted, see above)
 *
 *  Mlynar and Skadi improve; Virtuosa regresses, all of it at t=10, the diamond-ring beat whose
 *  residual is the same unmatchable phase. Enabling these trades one arbitrary phase for another
 *  and destroys one skin outright. `?simspeed=1` / `?prewarm=1`, independently, to re-test.
 *
 *  ✅ **RE-MEASURED 2026-08-12 AND ENABLED - the verdict above is INVERTED for `simSpeed`.**
 *  Unity applies `simulationSpeed`; ignoring it was simply wrong, and every premise of the old
 *  veto has since flipped:
 *
 *   • **The destructive case is now the DISABLED state.** `char_4080_lin_nian#10` at t=2 renders
 *     as a blown white blob with hard banding that washes the character out with the flag OFF, and
 *     clean - character, snow globe and cloud detail all legible - with it ON. At t=6, the old
 *     failure beat, mean goes 126.56 -> 124.39 and the saturated fraction FALLS 0.115 -> 0.098
 *     (it used to rise 0.145 -> 0.284). Other fixes since 2026-08-03 changed that picture.
 *   • **Virtuosa's t=10 IMPROVES**, and it was the loudest objection: 42.95 -> 41.07 MAD at that
 *     beat, and 18.006 -> 17.518 over her whole beat set. The `quad_p` mesh that draws her
 *     diamond ring carries `simSpeed 0.3` and spins at 45 deg/s, so running it at 1.0x put the
 *     ring at a wholly different angle.
 *   • **The corpus of measured references improves**: 12.778 -> 12.716, with cel -0.488,
 *     cet -0.151, wis -0.029 against ska/mly +0.039 and mue +0.087.
 *
 *  ⚠️ `prewarm` stays OFF and was re-measured separately: on Virtuosa's t=10 it is WORSE
 *  (42.95 -> 43.84) and it dominates when combined (both = 43.84). The two flags were bundled in
 *  the original sweep, which is why the good half was never adopted. `?simspeed=0` disables. */
const SIM_SPEED_ON = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("simspeed") !== "0" : true;
function simSpeedOf(d: IParticleSystemData): number {
    if (!SIM_SPEED_ON) return 1;
    const s = d.simSpeed;
    return typeof s === "number" && Number.isFinite(s) && s > 0 ? s : 1;
}

/** See {@link simSpeedOf} - disabled by default; `?prewarm=1` re-enables. Only LOOPING
 *  systems prewarm; Unity ignores the flag on one-shots. A system that carries `prewarmSec`
 *  pre-rolls that length whatever this says (`?warmlaw=0`, see {@link dropOperatorLaw}); the
 *  veto above was scored on a one-duration roll. */
const PREWARM_ON = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("prewarm") === "1";
/** Pose a Local-aligned mesh particle through the emitter's exported screen basis
 *  (`meshBasis`, see `IParticleSystemData`) instead of the flat z angle. OPT-IN:
 *  `?meshbasis=1` (or `alt`) enables it; a MISSING parameter keeps the z-angle path and
 *  every recorded number. Gated 2026-09-08 (register, twenty-seventh run): the exported
 *  basis reaches only this emitter, not the ram emitter's own mesh draw, and on the
 *  reachable systems the clips read cel +0.160 (all of it the ring's spin sense at t=17,
 *  phase-confounded), mue -0.089 settled, wis -2.108 on a below-floor settled clip with
 *  the DC moving further past the game. Not shipped; the ram path is the missing half. */
const MESH_BASIS_ON = typeof window !== "undefined" && ["1", "alt"].includes(new URLSearchParams(window.location.search).get("meshbasis") ?? "");
/** `?meshbasis=alt`: the other handedness. The geometry is built with Y negated, so a basis
 *  exported in Y-up px can be applied as `B` or as `D B D` (D = diag(1, -1)); the two agree
 *  on every pure rotation, which is why the in-plane null cannot tell them apart, and differ
 *  on a mirror or a foreshortening. One bit, pinned by the clip, never by preference. */
const MESH_BASIS_ALT = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("meshbasis") === "alt";
/** The ram emitter's own mesh draw takes the same basis under the same `?meshbasis` opt-in;
 *  `?rambasis=0` withholds it from that path alone, for attribution between the two halves.
 *  Read as a MISSING parameter. 294 of the 427 exported bases sit on this path, every
 *  edge-on ray and foreshortened sheet on the tail keys among them. */
const RAM_BASIS_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("rambasis") !== "0";
function prewarmOf(d: IParticleSystemData): boolean {
    if (!PREWARM_ON && !d.storyExact && d.prewarmSec === undefined) return false;
    return !!d.prewarm && d.looping && d.duration > 0;
}

/** Restart the emission accumulator at each loop wrap? **DISABLED - MEASURED AND REJECTED.**
 *
 *  The question was well posed: we carry the fractional `emitAcc` remainder across a looping
 *  system's duration boundary, so emission times are `k / rate` from t=0 - a GLOBAL phase. If
 *  Unity instead restarts the accumulator each cycle the times are `cycleStart + k / rate`, a
 *  phase pinned to the loop. The two differ by `duration mod (1/rate)`, which is 1.0 s on
 *  Virtuosa's `rainbow_large_01` (duration 5, rate 0.5) - the single system that carries her
 *  whole `prewarm` regression, so a loop-pinned phase was the natural explanation.
 *
 *  It is wrong, and the test is unambiguous: the reset moves that system to the SAME phase
 *  `prewarm` does, not back to the game's.
 *
 *      cel t=10        control 24.936   loopacc alone 26.708   prewarm alone 26.624
 *      cel whole       control 19.422   loopacc alone 19.617   loopacc+simSpeed+prewarm 19.559
 *      mly / ska       17.721 / 10.505  ->  17.720 / 10.514  (untouched)
 *
 *  So the GLOBAL phase we already ship is the one the game matches, and Unity carries the
 *  accumulator across loop boundaries exactly as we do. That also settles the open question
 *  left by {@link simSpeedOf}: `prewarm`'s cost is not a phase-pinning difference we could correct,
 *  it is that adding one `duration` of emission history genuinely re-phases any system whose
 *  duration is not a whole number of emission intervals.
 *
 *  `?loopacc=1` re-enables it for a re-test. */
const LOOP_ACC_RESET = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("loopacc") === "1";
function loopAccReset(): boolean {
    return LOOP_ACC_RESET;
}

/** Floor on a spawned particle's lifetime (s), guarding degenerate authored data. */
const MIN_PARTICLE_LIFE = 0.05;

/** Opacity for a world-space ambient system (rain) promoted IN FRONT of the
 *  character to un-occlude it (see `unoccludeOverlap`). Drawn over the body at full
 *  strength it reads as prominent streaks; the game shows only a faint sheen there, so
 *  the over-body copy is dimmed to this while the background rain stays untouched. */
const FOREGROUND_SHEEN_ALPHA = 0.4;

const DEG = Math.PI / 180;

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

/** Cheap smooth pseudo-noise in [-1,1] - enough for organic particle wander. */
function fbmNoise(x: number, y: number): number {
    return (Math.sin(x) + Math.sin(y * 1.3 + 1.7) + Math.sin((x + y) * 0.7 + 4.2)) / 3;
}

type KeyForm = { rows: number[][]; low: number[]; high: number[]; knee: number };
const keyForms = new WeakMap<ICurveKeys, KeyForm>();

/** Unity's cached cubic for the segment `a` to `b`, in single precision: `c3 + x (c2 + x (c1 + x c0))` around `a`'s time. A stepped segment holds `a`'s value, or `b`'s when the infinite slope is negative. */
function keyCubic(a: readonly number[], b: readonly number[]): number[] {
    const f = Math.fround;
    if (a[3] === Infinity || b[2] === Infinity) return [0, 0, 0, a[1]];
    if (a[3] === -Infinity || b[2] === -Infinity) return [0, 0, 0, b[1]];
    const dx = Math.max(f(b[0] - a[0]), f(1e-4));
    const dy = f(b[1] - a[1]);
    const inv = f(1 / dx);
    const [m1, m2] = [f(a[3] * dx), f(dx * b[2])];
    const c1 = f(f(f(f(dy + f(dy + dy)) - m1) - m1) - m2);
    const c0 = f(f(f(m1 + m2) - dy) - dy);
    const inv2 = f(inv * inv);
    return [f(inv * f(inv2 * c0)), f(inv2 * c1), a[3], a[1]];
}

function keyForm(k: ICurveKeys): KeyForm {
    const had = keyForms.get(k);
    if (had) return had;
    const f = Math.fround;
    const rows = k.keys.map((r) => r.map(f));
    const s = f(k.s);
    const fold = (c: number[]): number[] => c.map((x) => f(x * s));
    const one = rows.length < 2 ? [0, 0, 0, rows[0]?.[1] ?? 0] : keyCubic(rows[0], rows[1]);
    const form = { rows, low: fold(one), high: fold(rows.length === 3 ? keyCubic(rows[1], rows[2]) : one), knee: rows.length === 3 ? rows[1][0] : 1 };
    keyForms.set(k, form);
    return form;
}

/** Unity's read of a keyed curve in single precision, scalar included: the two-segment polynomial where it builds one, the full evaluator otherwise. */
export function keysRaw(k: ICurveKeys, t: number): number {
    const f = Math.fround;
    const { rows, low, high, knee } = keyForm(k);
    const at = f(t);
    const horner = (c: number[], x: number): number => f(c[3] + f(x * f(c[2] + f(x * f(c[1] + f(x * c[0]))))));
    if (k.p) return Math.min(at, f(0.99999)) >= knee ? horner(high, f(at - knee)) : horner(low, at);
    const n = rows.length;
    const s = f(k.s);
    if (n < 2) return f((rows[0]?.[1] ?? 0) * s);
    if (at >= rows[n - 1][0]) return f(rows[n - 1][1] * s);
    if (at < rows[0][0]) return f(rows[0][1] * s);
    let i = 0;
    while (i + 2 < n && rows[i + 1][0] <= at) i++;
    return f(horner(keyCubic(rows[i], rows[i + 1]), f(at - rows[i][0])) * s);
}

function keysAt(k: ICurveKeys, t: number): number {
    return keysRaw(k, t) * k.m + (k.a ?? 0);
}

export function keysBetween(lo: ICurveKeys, hi: ICurveKeys, t: number, rand: number): number {
    const f = Math.fround;
    if (lo.m !== hi.m || (lo.a ?? 0) !== (hi.a ?? 0)) return lerp(keysAt(lo, t), keysAt(hi, t), rand);
    const [a, b] = [keysRaw(lo, t), keysRaw(hi, t)];
    return f(a + f(f(rand) * f(b - a))) * hi.m + (hi.a ?? 0);
}

function sampleBetween(lo: ICurvePoint[], hi: ICurvePoint[], t: number, rand: number): number {
    const [a, b] = [lo[0]?.k, hi[0]?.k];
    return a && b ? keysBetween(a, b, t, rand) : lerp(sampleCurve(lo, t), sampleCurve(hi, t), rand);
}

export function mapCurve<T extends { t: number; v: number; k?: ICurveKeys }>(curve: T[], g: (v: number) => number): T[] {
    const [zero, gain] = [g(0), g(1) - g(0)];
    return curve.map((p) => {
        const q = { ...p, v: g(p.v) };
        if (p.k) q.k = { ...p.k, m: p.k.m * gain, a: (p.k.a ?? 0) * gain + zero };
        return q;
    });
}

export function sampleCurve(curve: ICurvePoint[], t: number): number {
    if (curve.length === 0) return 0;
    const k = curve[0].k;
    if (k) return keysAt(k, t);
    if (t <= curve[0].t) return curve[0].v;
    const last = curve[curve.length - 1];
    if (t >= last.t) return last.v;
    for (let i = 1; i < curve.length; i++) {
        if (t <= curve[i].t) {
            const a = curve[i - 1];
            const b = curve[i];
            const f = (t - a.t) / (b.t - a.t || 1);
            return lerp(a.v, b.v, f);
        }
    }
    return last.v;
}

/** Read a value the exporter may emit either as a bare number or as an `MMScalar`.
 *
 *  `sampleScalar` switches on `s.mode`; handed a plain number it matches no case and returns
 *  `undefined`. That silently poisoned every per-particle trail: `trail.lifetime` is emitted
 *  as a bare number, so the ribbon span went `speed × life × undefined` = NaN, `trailSpacing`
 *  returned NaN, and the "has the head moved far enough for a new history point" test
 *  (`d² >= step²`) is FALSE against NaN forever. No history ever accumulated, all
 *  {@link TRAIL_POINTS} collapsed onto the particle, and the rope drew zero-area geometry -
 *  invisible, while still reporting a large bounding box because the emitters are spread out.
 *  That is why Skadi the Corrupting Heart's `xian` threads never appeared. */
function scalarOf(v: number | MMScalar | undefined | null, rand: number, t: number): number {
    if (v == null) return 0;
    return typeof v === "number" ? v : sampleScalar(v, rand, t);
}

/** Evaluate a MinMaxCurve. `rand` in [0,1) picks within ranges; `t` in [0,1] samples curves. */
export function sampleScalar(s: MMScalar | undefined, rand: number, t: number): number {
    if (!s) return 0;
    switch (s.mode) {
        case "const":
            return s.v;
        case "range":
            return lerp(s.min, s.max, rand);
        case "curve":
            return sampleCurve(s.curve, t);
        case "rangeCurve":
            return sampleBetween(s.min, s.max, t, rand);
    }
}

interface IRGBA {
    r: number;
    g: number;
    b: number;
    a: number;
}

function sampleGradient(stops: IColorStop[], t: number): IRGBA {
    if (stops.length === 0) return { r: 1, g: 1, b: 1, a: 1 };
    if (t <= stops[0].t) return stops[0];
    const last = stops[stops.length - 1];
    if (t >= last.t) return last;
    for (let i = 1; i < stops.length; i++) {
        if (t <= stops[i].t) {
            const a = stops[i - 1];
            const b = stops[i];
            const f = (t - a.t) / (b.t - a.t || 1);
            return { r: lerp(a.r, b.r, f), g: lerp(a.g, b.g, f), b: lerp(a.b, b.b, f), a: lerp(a.a, b.a, f) };
        }
    }
    return last;
}

/** A Fixed gradient holds the first stop at or past the time, the last one past the end. */
export function stepGradient(stops: IColorStop[], t: number): IRGBA {
    return stops.find((s) => t <= s.t) ?? stops[stops.length - 1] ?? { r: 1, g: 1, b: 1, a: 1 };
}

/** Sample a `MinMaxGradient` at normalized time `t`. `rand` is the particle's own
 *  0..1 draw, used ONLY by the `twoColors` (Unity `RandomBetweenTwoColors`) state,
 *  which picks one colour per PARTICLE - pass the particle's stored `rand` for
 *  per-frame sampling so its colour is stable over its life; omit it at spawn to
 *  draw a fresh one. Every other state ignores `rand` and consumes no randomness,
 *  so single-colour/gradient systems stay byte-identical. */
function sampleColor(c: MMColor | undefined | null, t: number, rand?: number): IRGBA {
    if (!c) return { r: 1, g: 1, b: 1, a: 1 };
    if (c.mode === "twoColors") {
        const f = rand ?? Math.random();
        return { r: lerp(c.min.r, c.max.r, f), g: lerp(c.min.g, c.max.g, f), b: lerp(c.min.b, c.max.b, f), a: lerp(c.min.a, c.max.a, f) };
    }
    if (c.mode === "gradient" && (c.stopsMin || c.pick)) return storyGradient(c.stopsFixed ?? c.stops, c.stopsMin, c.pick === true, t, rand ?? Math.random(), !!c.stopsFixed);
    return c.mode === "color" ? c : c.stopsFixed ? stepGradient(c.stopsFixed, t) : sampleGradient(c.stops, t);
}

/** Unity's Random Color reads the gradient at the particle's draw instead of the clock; between two gradients the draw mixes the lower and the upper, each read at the same place. */
function storyGradient(stops: IColorStop[], low: IColorStop[] | undefined, pick: boolean, t: number, rand: number, fixed = false): IRGBA {
    const at = pick ? rand : t;
    const hi = fixed ? stepGradient(stops, at) : sampleGradient(stops, at);
    if (!low) return hi;
    const lo = sampleGradient(low, at);
    return { r: lerp(lo.r, hi.r, rand), g: lerp(lo.g, hi.g, rand), b: lerp(lo.b, hi.b, rand), a: lerp(lo.a, hi.a, rand) };
}

function rgbToHex(c: IRGBA): number {
    const q = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
    return (q(c.r) << 16) | (q(c.g) << 8) | q(c.b);
}

interface IParticle {
    x: number;
    y: number;
    pct?: number;
    inv?: number;
    mix?: number;
    vx: number;
    vy: number;
    age: number;
    life: number;
    size: number;
    /** Height / width of the quad - 1 unless the system authors `startSizeY`. */
    aspectY: number;
    rot: number;
    rotVel: number;
    back?: boolean;
    rand: number;
    volRand?: number;
    volR?: number[];
    forceR?: number[];
    szY?: number;
    szZ?: number;
    lenY?: number;
    solRand?: number;
    gravRand?: number;
    clampRand?: number;
    noiseRand?: number;
    volX?: number;
    volY?: number;
    /** Foreshortening of the quad's x and y extents from the tumble arm; 1 when off. */
    tumX: number;
    tumY: number;
    rx?: number;
    ry?: number;
    aspectZ?: number;
    vz?: number;
    z?: number;
    volZ?: number;
    zl?: number;
    vzl?: number;
    lane?: LaneBody;
    pace?: number;
    paceLead?: number;
    dr?: number[];
    nzSize?: number;
    cullSeed?: number;
    cullAnim?: number[];
    cullSize?: number;
    nzBody?: LaneBody;
    axis?: number[];
    sheetPick?: SheetPick;
    born?: number;
    kid?: IKidClock;
    flip?: number;
    lenSz?: number;
    startCol: IRGBA;
    /** Per-particle display object: a billboard Sprite, or a Mesh instance for
     *  mesh-render systems (see {@link MeshEmitter}). */
    sprite: PIXI.Sprite | PIXI.Mesh;
    tri?: PIXI.Sprite[];
    // Trail (only for particles that draw one): the rope, its points, and a
    // distance-gated history of `[x, y, age]` triples, newest first, Y-up.
    trailPts?: PIXI.Point[];
    rope?: RopeMesh;
    hist?: number[];
    /** Spacing (px) between this particle's recorded history points. Derived per
     *  particle from the AUTHORED trail lifetime - see {@link trailSpacing}. */
    trailSpace?: number;
    /** Seconds a trail vertex survives for THIS particle: `particleLifetime ×
     *  trail.lifetime`. This - not vertex spacing - is what bounds a Unity trail. */
    trailLife?: number;
    trailLast?: number[];
    histZ?: number[];
    joint?: { size: number; own: IRGBA | readonly number[] };
    own0?: number[];
}

/** The follow bone's LIVE world matrix this frame (pixi-spine `bone.matrix`);
 *  null when the skeleton has no such bone. */
export type FindBone = (name: string) => PIXI.Matrix | null;

/** Crop a texture to the material's `_MainTex_ST` sub-rectangle so the sprite
 *  shows the ONE atlas cell the material selects, instead of the whole flipbook
 *  atlas (the fix for Hoshiguma the Breacher's wave "plumes"). Unity UVs are
 *  bottom-left origin `u∈[ox,ox+sx], v∈[oy,oy+sy]`; Pixi frames are top-left, so
 *  `y = (1-oy-sy)·H`. Scales ≤ 1 crop; a (rare) scale > 1 would tile - we just
 *  clamp to the texture bounds rather than repeat. Returns the input unchanged
 *  for an absent or identity ST. */
function cropByMainST(tex: PIXI.Texture, st?: [number, number, number, number]): PIXI.Texture {
    if (!st) return tex;
    const [sx, sy, ox, oy] = st;
    if (Math.abs(sx - 1) < 1e-4 && Math.abs(sy - 1) < 1e-4 && Math.abs(ox) < 1e-4 && Math.abs(oy) < 1e-4) return tex;
    const base = tex.baseTexture;
    const W = base.width;
    const H = base.height;
    const rx = Math.max(0, Math.min(W - 1, ox * W));
    const ry = Math.max(0, Math.min(H - 1, (1 - oy - sy) * H));
    const rw = Math.max(1, Math.min(W - rx, sx * W));
    const rh = Math.max(1, Math.min(H - ry, sy * H));
    return new PIXI.Texture(base, new PIXI.Rectangle(rx, ry, rw, rh));
}

/** Per-emitter bone-follow state, resolved lazily on first update: the follow
 *  bone's name (null once resolved to "none") and its REFERENCE world matrix
 *  (the pose the authored `pos` was baked at) whose inverse builds the delta. */
interface IBoneAnchor {
    resolved: boolean;
    boneName: string | null;
    ref: PIXI.Matrix | null;
    /** Rebase mode (explicit `BoneFollower`): translation-only tracking. */
    transOnly?: boolean;
}

/** Explicit spine-bone attachment (exporter `followBone` fields), pre-digested. */
interface IFollow {
    bone: string;
    rot: boolean;
    off: [number, number] | null;
}

/** Build the {@link IFollow} for a system, or undefined when it has none. */
function followOf(d: IParticleSystemData): IFollow | undefined {
    return d.followBone ? { bone: d.followBone, rot: !!d.followBoneRot, off: d.followOffset ?? null } : undefined;
}

/** Longest lifetime (s) that still gets `velocityOverLifetime` drift. See below. */
const VELOCITY_MAX_LIFE = 0.8;

/** The shape transform's non-uniform SCALE (Unity `ShapeModule.scale`), which stretches a
 *  RADIAL emission volume into an ellipse around `radius`. Unity applies it to every shape
 *  type, not just boxes (whose size it already IS - `shape.box`, in px). Ignoring it packs a
 *  wide, thin shower into a small disc: Mlynar's rain hemispheres are radius-0.2 scaled up to
 *  (2.0, 1.4), so unscaled they emit ~1.6x too densely over half the authored width and read
 *  as clustered patches over the bare trees. Legacy exports (and every default (1,1) shape)
 *  return the identity, leaving those systems byte-identical. */
function shapeScale(shape: NonNullable<IParticleSystemData["shape"]>): [number, number] {
    const s = shape.scale;
    return s ? [s[0], s[1]] : [1, 1];
}

/** THE CONE'S BASE DISC TAKES THE SHAPE SCALE (2026-09-06). Unity's shape transform scale
 *  stretches every shape's emission volume, cone included; the spawn had left the cone alone
 *  on one measurement (Virtuosa 33.626 -> 33.640, a 0.014 move) and Chongyue All-Round
 *  Actor's `spark gold 03` then emitted its 30 live sparks from an 11 px spot on his face:
 *  a radius-18 cone scaled 18 x 15. The direction cone keeps its authored angle; only the
 *  base disc is stretched. `?conescale=0` restores the unscaled disc. */
function coneScaleOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("conescale") !== "0";
}

/** Unity `ShapeModule.radiusThickness`: the fraction of the radius the emission volume
 *  occupies, measured inward from the surface - 1 fills the whole disc, 0 emits on the
 *  SHELL only (Skadi2's `smoke_01`/`tri_weapon_01` bursts, which we scattered through the
 *  interior instead of ringing the rim). Returns the sampled radius as a fraction of
 *  `radius`, uniform in AREA over the annulus, consuming exactly one `Math.random()` so a
 *  full-volume (thickness 1) shape draws the identical value it always did. */
function radialFrac(shape: NonNullable<IParticleSystemData["shape"]>): number {
    const inner = 1 - Math.min(Math.max(shape.radiusThickness ?? 1, 0), 1);
    const i2 = inner * inner;
    return Math.sqrt(i2 + (1 - i2) * Math.random());
}

/** Story effects only: a Unity cone in its own shape space (axis +Z); `arcMode` absent is Random. */
export interface ICone3d {
    angleDeg: number;
    radius: number;
    radiusThickness: number;
    arcDeg: number;
    arcMode?: "loop" | "burstSpread";
    arcSpeed?: number;
    arcSpread?: number;
    length: number;
    emitFrom: "base" | "volume";
    randomDirection: number;
    spherize: number;
    disc: [[number, number], [number, number]];
    axes: [[number, number, number], [number, number, number]];
    origin: [number, number];
    /** Story effects only: the shape's own scale, which Unity applies to the point along the cone and to the direction, normalised again. */
    scale3?: [number, number, number];
}

const unit3 = (v: number[], or: number[]) => {
    const n = Math.hypot(v[0], v[1], v[2]);
    return n > 1e-12 ? [v[0] / n, v[1] / n, v[2] / n] : or;
};
const blend3 = (v: number[], to: number[], t: number) => unit3([v[0] + (to[0] - v[0]) * t, v[1] + (to[1] - v[1]) * t, v[2] + (to[2] - v[2]) * t], v);
const dot3 = (m: number[], v: number[]) => m[0] * v[0] + m[1] * v[1] + m[2] * v[2];

function arcPlace(c: ICone3d, clock: number, [i, n]: [number, number]): number | undefined {
    if (c.arcMode === "loop") {
        const v = clock * (c.arcSpeed ?? 1);
        return v - Math.floor(v);
    }
    return c.arcMode === "burstSpread" ? i / n : undefined;
}

function cycleClock(d: IParticleSystemData, t: number): number {
    return d.duration > 0 ? ((t % d.duration) + d.duration) % d.duration : t;
}

/** Where the emitter's `pos` stands in its container's parent, so a follow that turns the container about it is not read as travel. */
function emitterAt(c: PIXI.Container, pos: readonly [number, number]): [number, number] {
    c.transform.updateLocalTransform();
    const p = c.transform.localTransform.apply(new PIXI.Point(pos[0], -pos[1]));
    return [p.x, p.y];
}

function pathBack(prev: PIXI.Matrix | null, st: IWorldSpaceState, pos: readonly [number, number]): [number, number] {
    if (!prev || !st.prev) return [0, 0];
    const m = st.prev.clone().invert().append(prev);
    return [m.a * pos[0] - m.c * pos[1] + m.tx - pos[0], -(m.b * pos[0] - m.d * pos[1] + m.ty) - pos[1]];
}

/** Radius fraction f is area-uniform over [1 - radiusThickness, 1] and tan(tilt) = f tan(angle), as Unity's cone. */
function coneSpawn(c: ICone3d, arcU?: number): [number, number, number, number] {
    const inner = 1 - Math.min(Math.max(c.radiusThickness, 0), 1);
    const f = Math.sqrt(inner * inner + (1 - inner * inner) * Math.random());
    const u = arcU ?? Math.random();
    const step = c.arcSpread ?? 0;
    const phi = c.arcDeg * DEG * (step > 0 ? Math.floor(u / step + 1e-9) * step : u);
    const [cp, sp] = [Math.cos(phi), Math.sin(phi)];
    const a = Math.min(Math.max(c.angleDeg, 0), 90) * DEG;
    const d0 = unit3([f * Math.sin(a) * cp, f * Math.sin(a) * sp, Math.cos(a)], [0, 0, 1]);
    const k = c.emitFrom === "volume" ? (c.length * Math.random()) / (d0[2] > 1e-6 ? d0[2] : 1) : 0;
    const push = [d0[0] * k, d0[1] * k, d0[2] * k];
    let d = c.spherize > 0 ? blend3(d0, unit3([c.radius * f * cp + push[0], c.radius * f * sp + push[1], push[2]], d0), c.spherize) : d0;
    if (c.randomDirection > 0) {
        const z = 2 * Math.random() - 1;
        const t = 2 * Math.PI * Math.random();
        const r = Math.sqrt(1 - z * z);
        d = blend3(d, [r * Math.cos(t), r * Math.sin(t), z], c.randomDirection);
    }
    const [ax, ay] = c.axes;
    const sc = c.scale3;
    const way = sc ? unit3([d[0] * sc[0], d[1] * sc[1], d[2] * sc[2]], [0, 0, 1]) : d;
    const far = sc ? [push[0] * sc[0], push[1] * sc[1], push[2] * sc[2]] : push;
    const [ux, uy] = [dot3(ax, way), dot3(ay, way)];
    const rf = c.radius * f;
    return [c.origin[0] + rf * (c.disc[0][0] * cp + c.disc[0][1] * sp) + dot3(ax, far), c.origin[1] + rf * (c.disc[1][0] * cp + c.disc[1][1] * sp) + dot3(ay, far), Math.atan2(uy, ux), Math.hypot(ux, uy)];
}

/** `?hazeback=0`: keep a haze panel on a skeleton without separators in the wash between the
 *  scene background and the spine (the previous placement) instead of behind the scene
 *  background. See the placement note at `sheetTarget`. Read as the string "0". */
function hazeBehindOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("hazeback") !== "0";
}

/** A DISPLAYED TEXTURE IS NOT A FLOW MAP (2026-09-06). The flow-map skip and the desaturated
 *  panel rule keep shader INPUTS (a distortion field, a soft mask) from being stamped as
 *  sprites, and they classify by pixels alone, so a picture that happens to be grey fails
 *  them: Nian cfa#1's ten `02` stage screens (posters on `RGBsplit`, 269..845 px, her whole
 *  painted backdrop), Wang's `Left BG 01`, Vina Victoria's `bg_building`, Rosmon's `baoqi`.
 *  The exporter now marks a system whose material is a plain display program
 *  (`displayTex`), where `_MainTex` can only be the shown image, and both rules stand down
 *  for it; the compositor families keep them. `?disptex=0` restores the pixel-only rules. */
function displayTexOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("disptex") !== "0";
}

/** A SORT TIE IS BROKEN BY DEPTH (2026-09-06). Unity orders transparent renderers that share
 *  a sorting order back to front by their distance from the camera, and 271 systems in the
 *  corpus share the character's sorting order exactly; the viewer had seated every one of
 *  them in front. The exporter now carries each emitter's depth relative to the skeleton root
 *  (`zRel`, positive = farther), so a tied system that sits behind the character by its own
 *  transform goes behind: Pozemka's birds and `xing_dm` stars (17), Ch'en's petals (12), Yu's
 *  and Surtr's lights. A tie at equal depth stays in front, as before, because the data cannot
 *  say more. `?sortz=0` restores the sort-only seat. */
function sortZOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("sortz") !== "0";
}

/** Whether a system draws BEHIND the character: below its sorting order, or at the same order
 *  and farther from the camera (see `sortZOn`). */
function behindCharacter(sys: IParticleSystemData, data: IParticlesData): boolean {
    if (sys.sort < data.characterSort) return true;
    if (sys.sort === data.characterSort && sortZOn() && typeof sys.zRel === "number") {
        if (sys.zRel > 1e-6) return true;
        // AN EXACT TIE (same sort, same depth, no sorting fudge) is undefined in the data:
        // Unity's own order for it is renderer registration, which the export cannot read.
        // Ian's ruling (2026-09-06, Chongyue All-Round Actor's `vein` grain over his face
        // during Interact): a NORMAL-blend system at an exact tie goes BEHIND the character,
        // because in front it can only occlude him, while an additive one stays in front,
        // because it only adds light. `?tiebehind=0` keeps every exact tie in front.
        if (Math.abs(sys.zRel) <= 1e-6 && sys.blend !== "additive" && tieBehindOn()) return true;
    }
    return false;
}

function tieBehindOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("tiebehind") !== "0";
}

/** `?bdp=0` disables the {@link isBackdropParticle} demotion (diagnostic). */
function backdropDemoteEnabled(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("bdp") !== "0";
}

/** DIAGNOSTIC (`?psize=<f>`, default 1): scale every particle's spawn size.
 *
 *  Motivation, measured 2026-08-12: at the 99th-percentile threshold the game draws ~2.8x as many
 *  distinct bright blobs as we do, each ~3x SMALLER in area (count ratio 0.358, size ratio 3.007
 *  over all eight references), while the PRODUCT - the total bright area - matches to ~8%. Same
 *  light, wrong granularity. One candidate cause is a systematic over-size at spawn; this sweeps
 *  it directly. Applied at BOTH `sampleScalar(d.startSize, ...)` sites so the sprite and mesh/ram
 *  paths move together (a one-path knob reads as "the size is fine" no matter what it is). */
function psizeMul(): number {
    if (typeof window === "undefined") return 1;
    const v = parseFloat(new URLSearchParams(window.location.search).get("psize") ?? "");
    return Number.isFinite(v) && v > 0 ? v : 1;
}

/** DIAGNOSTIC (`?customuv=1`, default OFF): also apply the per-particle MAIN-UV (payload 1,2) and
 *  DISTURB-UV (payload 7,8) offsets from the CustomData payload.
 *
 *  The positional decode itself is proven - the DISSOLVE offset at payload 3,4 is what fixed
 *  Wiš'adel's ending stroke (12.643 -> 6.779). These two siblings are decoded the same way and are
 *  exported, but applying them MEASURED WORSE on both references that author them
 *  (cel 18.006 -> 18.018, cet 18.059 -> 18.082; the other six bit-identical), and the only skins
 *  authoring the disturb pair have no capture at all, so nothing can validate them. Kept off by
 *  default for the same reason as `DYNCHAR_UVSCROLL_ALL`: shader-correct is necessary evidence,
 *  never sufficient. Turn on only alongside a corpus render of the affected skins. */
function customUVOn(): boolean {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("customuv") === "1";
}

/** SHIPPED, default ON (`?rambbv=0` reverts): billboard quads on the Ram path carry v=0 on
 *  their screen-top corners, and the Ram vertex program then applies `1.0 - v` to every lookup.
 *  That flip is what a MESH particle needs (Unity mesh UVs are bottom-up), but on a billboard
 *  it samples the PNG's bottom row at the screen top: Virtuosa's apple copy drew stem-down
 *  where the game's is stem-up (crops, 2026-09-02). With this on, the billboard corners carry
 *  v=1 at the top so the shader's flip lands the PNG upright; mesh particles are untouched.
 *  Measured on the entrance corpus before shipping: zero pixels move on 9 of 12 keys; wis t=12
 *  moves toward the game on the pixels it changes (mean |luma - game| 65.59 -> 51.21); cet
 *  t=17 moves away by 1.0 over 73 percent of her frame, an open item in the register, not an
 *  accepted cost. Read as "is the string 0", never as truthiness. */
function ramBillboardVOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("rambbv") !== "0";
}
/** DIAGNOSTIC (`?rambbvskip=<i,j,...>`): system indices that keep the OLD (pre-flip) billboard
 *  V, to attribute a frame's residual to one Ram billboard system at a time. Measurement
 *  only; absent parameter = the shipped default for every system. */
function ramBillboardVSkip(): Set<number> {
    if (typeof window === "undefined") return new Set();
    const raw = new URLSearchParams(window.location.search).get("rambbvskip");
    return new Set(
        (raw ?? "")
            .split(",")
            .map((t) => Number.parseInt(t, 10))
            .filter((n) => Number.isFinite(n)),
    );
}

/** `?uniskip=0` restores the old flat 150 flow-map luminance cut (diagnostic). */
function uniformFieldSkipOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("uniskip") !== "0";
}

/** DIAGNOSTIC (`?sheethold=<i>`): pin every mesh flipbook to frame <i>. See the use site. */
function sheetHold(): number | null {
    if (typeof window === "undefined") return null;
    const v = Number.parseInt(new URLSearchParams(window.location.search).get("sheethold") ?? "", 10);
    return Number.isFinite(v) && v >= 0 ? v : null;
}

/** `?meshtile=0` restores the old behaviour where a MESH-render texture-sheet system sampled the
 *  whole atlas instead of its live tile (diagnostic). */
function sheetMeshTilingOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("meshtile") !== "0";
}

/** DIAGNOSTIC (`?ramtile=0`): revert the RAM slot to flipping V on the COMPOSED sheet
 *  coordinate (the pre-2026-08-10 behaviour) instead of within the tile. */
function ramTileFlipOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("ramtile") !== "0";
}

/** `?nocull=1` disables the off-screen spawn cull (diagnostic). */
function cullDisabled(): boolean {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("nocull") === "1";
}

/** An emitter's LIVE emission rate (particles/s): the cinematic's animated rate curve
 *  when the exporter captured one (sampled at the emitter clock - rate-curve systems
 *  carry no start delay, so the clock IS cinematic time), else the serialized constant. */
function emissionRate(d: IParticleSystemData, constRate: number, time: number, step = false): number {
    // A clip-driven `rateCurve` (absolute cinematic seconds) wins wherever one exists.
    if (d.rateCurve?.length) return Math.max(0, sampleCurve(d.rateCurve, time));
    if (step && d.storyExact && (d.emission?.rate?.mode === "range" || d.emission?.rate?.mode === "rangeCurve")) return Math.max(0, sampleScalar(d.emission.rate, Math.random(), cycleAt(d, time)));
    // Unity evaluates `EmissionModule.rateOverTime` at the system's NORMALIZED cycle
    // position, so a curve-mode rate must be re-sampled every frame. It was instead frozen
    // at the value the constructor took once, `sampleScalar(rate, 0.5, 0)` - the curve at
    // t=0. The standard authoring pattern ramps IN from zero, so that constant is exactly
    // 0.0 and those systems emitted NOTHING for their entire life, however large the
    // plateau. Virtuosa's four `_Start` systems each ask for a 5/s plateau over 3-6s (~15
    // particles) and produced none. Corpus census: 104 systems across 15 composites.
    const r = d.emission?.rate;
    if (r && (r.mode === "curve" || r.mode === "rangeCurve")) {
        const dur = d.duration > 0 ? d.duration : 1;
        const cyc = time / dur;
        // Looping systems wrap; a one-shot clamps so its tail holds the curve's last key.
        const n = d.looping ? cyc - Math.floor(cyc) : Math.min(1, Math.max(0, cyc));
        return Math.max(0, sampleScalar(r, 0.5, n));
    }
    return constRate;
}

/** velocityOverLifetime drift, in WORLD space (px/s).
 *
 *  Unity's `velocityOverLifetime` here is a CONSTANT push we integrate over the
 *  particle's lifetime. Over a LONG lifetime that's a huge straight-line fly-off the
 *  in-game archive never shows (Hoshiguma the Breacher's `fire_p` systems: lifetime
 *  5–6s, ~100px/s -> a 500–600px sweep across the frame; that particular system has no
 *  `ClampVelocityModule` to arrest it - one that DOES (e.g. Mlynar's star glint) is now
 *  modeled via {@link IParticleSystemData.velocityClamp}). So a plain BILLBOARD without a
 *  clamp keeps a short-lifetime gate - its ambient flame
 *  stays contained. But a STREAK system (`renderMode:"stretch"` or one carrying a ribbon
 *  `trail`) is authored so the travel IS the effect (Skadi2 iteration's near-body
 *  fish-shoal / starlight streaks, vol 750–1000px/s, life 2–8s; Virtuosa's rain), so it
 *  keeps its drift at any lifetime. Property-driven, no per-skin value.
 *
 *  The exported vector lives in the emitter's frame: a `space:"local"` vector must be
 *  rotated into world by the emitter rotation `d.rot` (the same rotation `spawn` applies
 *  to the shape offset + startSpeed direction) - most of Skadi2's streak vectors are
 *  local with a non-zero `d.rot`, so unrotated they point up/off-frame and never reach
 *  her body. A `space:"world"` vector is already world-aligned and passes through raw. */
function worldVelocityOverLife(d: IParticleSystemData): { x: number; y: number } | null {
    const vol = d.velocityOverLife;
    if (!vol || (vol.x === 0 && vol.y === 0)) return null;
    const isStreak = d.renderMode === "stretch" || d.trail != null;
    if (!isStreak && !d.storyExact && scalarMax(d.lifetime) > VELOCITY_MAX_LIFE) return null;
    // `world` (authored in world space) and `screen` (a local vector the exporter already
    // projected through the emitter's world basis) are both world-aligned already.
    if (vol.space === "world" || vol.space === "screen") return { x: vol.x, y: vol.y };
    const a = (d.rot ?? 0) * DEG;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return { x: vol.x * c - vol.y * s, y: vol.x * s + vol.y * c };
}

/** `forceOverLifetime` as a world-aligned acceleration (px/s²), or null when absent/zero.
 *  Both exported spaces are already world-aligned: `screen` was projected through the
 *  emitter basis by the exporter, `world` was authored that way. */
function worldForceOverLife(d: IParticleSystemData): { x: number; y: number } | null {
    const f = d.forceOverLife;
    if (!f || (f.x === 0 && f.y === 0)) return null;
    // Only the world-aligned spaces are usable. A legacy `space:"local"` export shipped the
    // RAW emitter-local axes with no basis to interpret them, so consuming it would apply an
    // arbitrarily rotated acceleration; those exports stay inert until the skin is
    // re-extracted.
    if (f.space !== "screen" && f.space !== "world") return null;
    return { x: f.x, y: f.y };
}

/** Linear-sample a `velocityOverLife.curve` (already world/screen-aligned px/s) at
 *  normalized particle age. Only systems whose authored curves the exporter judged
 *  lossy under a single constant carry one; everything else keeps the constant
 *  {@link worldVelocityOverLife}. */
export function sampleVolCurve(curve: IVolPoint[], t: number): { x: number; y: number } {
    if (curve.length === 0) return { x: 0, y: 0 };
    const k = curve[0].k;
    if (k) {
        const v = k.ax.map((a) => ("c" in a ? a.c : keysRaw(a, t)));
        const row = (r: number[]): number => r[0] * v[0] + r[1] * v[1] + r[2] * v[2];
        return { x: row(k.b[0]), y: row(k.b[1]) };
    }
    if (t <= curve[0].t) return curve[0];
    const last = curve[curve.length - 1];
    if (t >= last.t) return last;
    for (let i = 1; i < curve.length; i++) {
        if (t <= curve[i].t) {
            const a = curve[i - 1];
            const b = curve[i];
            const f = (t - a.t) / (b.t - a.t || 1);
            return { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f) };
        }
    }
    return last;
}

/** Story features this runtime draws as Unity does; the reader holds back a system whose `storyNeeds` are not all listed. */
type IStoryMesh = { pos: number[]; uv: number[]; idx: number[]; col?: number[]; uv2?: number[]; uv2At?: number; z?: number[] };

export const STORY_FEATURES: readonly string[] = [
    "stepAge",
    "grabPass",
    "stretchEst",
    "sizeAxesMesh",
    "volRange",
    "volAxes",
    "forceCurve",
    "sizeAxes",
    "volCurveRam",
    "sizeRange",
    "maxWorldSize",
    "distancePath",
    "inheritRange",
    "gravityRange",
    "volStretch",
    "clampRange",
    "noiseRange",
    "trailTaper",
    "ramTrail",
    "trailUnitWidth",
    "hdrTint",
    "dissolveXY",
    "trailOutlive",
    "trailColor",
    "trailSegmentUV",
    "vertexAlphaDissolve",
    "straightSample",
    "ramMeshColor",
    "customPayload",
    "meshChoice",
    "uv2Stream",
    "uvRotation",
    "storyPrewarm",
    "disturbV",
    "alignFrame",
    "rotation3D",
    "ramEmitDir",
    "alignScale",
    "customData",
    "flipUV",
    "sheetRandom",
    "spawn3",
    "stretchHead",
    "turnAxis",
    "wrapV",
    "depth",
    "stretchRam",
    "velocityDrag",
    "velocityAlign",
    "frameTurned",
    "noiseKinds",
    "emitDraws",
    "velocityOrbit",
    "velocityPace",
    "shapeMesh",
    "flipRotation",
    "shapeMeshColor",
    "spawnArc",
    "mainSTTrack",
    "uiStretchDepth",
    "clampUneven",
    "localSpun",
    "prewarmLife",
    "prewarmCoarse",
    "subEmitter",
    "trailSizeLifetime",
    "colorTwoGradients",
    "startColorRandom",
    "particleTrack",
    "sortDistance",
    "coneShapeScale",
    "trailJoints",
    "arrayOrder",
    "curveKeys",
    "uiSort",
    "uiLane",
    "uiWorldDepth",
    "uiWarm",
    "uiColorPair",
    "uiSheetCell",
    "uiHeadBlend",
    "emitCount",
    "exactST",
    "uvScroll",
    "culling",
    "cullFace",
    "noiseLaw",
    "kidLaw",
];

const NO_TURN: MMScalar = { mode: "const", v: 0 };
const turnAt = (d: IParticleSystemData, s: MMScalar | null | undefined, u: number, nt: number): number => (d.stepAge ? startLane(s, u) : null) ?? sampleScalar(s ?? NO_TURN, u, nt);
const startTurn3 = (d: IParticleSystemData, nt: number): [number, number] => {
    const s = d.startRotation3;
    return s ? [turnAt(d, s.x, Math.random(), nt), turnAt(d, s.y, Math.random(), nt)] : [0, 0];
};
const storyThree = (d: IParticleSystemData): boolean => !!(d.startRotation3 || d.rotOverLife3 || d.turn3D);
const storyBasis = (d: IParticleSystemData): number[] | null | undefined => d.alignFrame ?? (d.stepAge ? (d.foldFrame ?? (d.turn3D && d.renderMode === "billboard" ? UNIT_LIN : null)) : null);
const PLAIN_PIVOT = 0.000009999999747378752;
const storyPlain = (d: IParticleSystemData): boolean => {
    const f = Math.fround;
    const [x, y] = (d.pivot ?? [0, 0]).map(f);
    return !storyThree(d) && !(f(f(x * x) + f(y * y)) > PLAIN_PIVOT) && !d.startSizeY && !d.sizeAxes && d.uiNode === undefined;
};
const storyFlip = (p: { rot: number; rx?: number; ry?: number; back?: boolean }, back: boolean): void => {
    p.back = back || undefined;
    if (!back) return;
    p.rot = -p.rot;
    if (p.rx !== undefined) p.rx = -p.rx;
    if (p.ry !== undefined) p.ry = -p.ry;
};
const turn3 = (d: IParticleSystemData, p: { rx?: number; ry?: number; rand: number }, lf: number, dt: number): void => {
    const r = d.rotOverLife3;
    if (!r) return;
    p.rx = (p.rx ?? 0) + rotRateAt(r.x, p.rand, lf) * dt;
    p.ry = (p.ry ?? 0) + rotRateAt(r.y, p.rand, lf) * dt;
};

function storyTurn(f: number[], x: number, y: number, z: number): number[] {
    const [sx, cx] = [Math.sin(x * DEG), Math.cos(x * DEG)];
    const [sy, cy] = [Math.sin(y * DEG), Math.cos(y * DEG)];
    const [sz, cz] = [Math.sin(z * DEG), Math.cos(z * DEG)];
    const r = [cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx, cx * sz, cx * cz, -sx, -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx];
    const m = new Array<number>(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] = f[i * 3] * r[j] + f[i * 3 + 1] * r[3 + j] + f[i * 3 + 2] * r[6 + j];
    return m;
}

interface IStorySpawn {
    type: number;
    lin: number[];
    unit: number;
    rot: number[];
    scale: number[];
    pos: number[];
    radius: number;
    thickness: number;
    arc: number;
    boxThickness: number[];
    randomDir: number;
    spherical: number;
    randomPos: number;
    points?: number[];
    triangles?: number[];
    colors?: number[];
    arcSpeed?: number;
    axis?: boolean;
    angle?: number;
    length?: number;
    arcMode?: number;
    arcSpread?: number;
    radiusSpread?: number;
}
interface IDepthPush {
    axes: (MMScalar | null)[];
    world: boolean;
}
/** A cone or cone-volume UI system the bake sorts by each particle's own z: the shape's Euler turn in degrees, the start speed in its own units, and m22 and m23 of the bake's local-to-world, which the reader sets each frame. */
export interface IUiLane {
    turn: number[];
    speed: MMScalar;
    row?: number[] | null;
    box?: { scale: number[]; pos: number[] };
    mods?: LaneMods | null;
    inverse?: number[] | null;
}
type StageLaw = LaneMods & { wide?: StageLawWide | null };
interface IStoryDepth {
    cam: number;
    z?: number;
    unit: number;
    world?: boolean;
    vol?: IDepthPush | null;
    force?: IDepthPush | null;
    noise?: IDepthNoise | null;
    pace?: MMScalar | null;
    orbit?: { rate: number[]; centre: number[]; radial: number } | null;
    law?: StageLaw | null;
}
interface IDepthNoise {
    strength: (MMScalar | null)[];
    frequency: number;
    scroll: MMScalar | null;
    damping: boolean;
    quality?: number;
    octaves?: number;
    octaveMultiplier?: number;
    octaveScale?: number;
    position?: MMScalar | null;
    turn?: MMScalar | null;
    turnSign?: number;
    size?: MMScalar | null;
}
interface IDepthClock {
    lin: number[];
    inv: number[];
    at: number[] | null;
    scroll: number;
}
interface IDepthParticle {
    x: number;
    y: number;
    z?: number;
    zl?: number;
    vx: number;
    vy: number;
    vz?: number;
    volX?: number;
    volY?: number;
    volZ?: number;
    dr?: number[];
    clampRand?: number;
    rot?: number;
    rx?: number;
    ry?: number;
    nzSize?: number;
    pace?: number;
    nzBody?: LaneBody;
}
type SheetPick = [number, number, number];
interface IStoryBirth {
    x: number;
    y: number;
    ang: number;
    flat: number;
    vz: number;
    z: number;
    way: number[];
    axis?: number[];
    tint?: number[];
}

const AXIS_Z = [0, 0, 1];
const mul3 = (m: number[], v: number[]): number[] => [0, 3, 6].map((i) => m[i] * v[0] + m[i + 1] * v[1] + m[i + 2] * v[2]);
const onSphere = (): number[] => {
    const a = Math.random() * Math.PI * 2;
    const z = Math.random() * 2 - 1;
    const q = Math.sqrt(Math.max(0, 1 - z * z));
    return [Math.cos(a) * q, Math.sin(a) * q, z];
};

const CBRT_F = new Float32Array(1);
const CBRT_I = new Int32Array(CBRT_F.buffer);

/** The cube root Unity takes for a sphere's radius: its quick log2 and exp2 polynomials, in single precision. */
function unityCbrt(u: number): number {
    const f = Math.fround;
    CBRT_F[0] = u;
    const bits = CBRT_I[0];
    CBRT_I[0] = (bits & 0x007fffff) | 0x3f800000;
    const x = f(CBRT_F[0] - 1);
    const lg = f(f(f((bits >> 23) - 127) + f(x * 1.437907099723816)) + f(f(x * x) * f(f(x * 0.19438113272190094) - 0.6322882175445557)));
    const y = Math.max(f(lg * 0.3333333432674408), -127);
    const whole = Math.floor(y);
    const part = f(y - whole);
    return f(f(f(f(part * part) * 0.3177299201488495) + f(f(part * 0.6822701096534729) + 1)) * 2 ** whole);
}

const MESH_AREAS = new WeakMap<number[], number[]>();

const byteMul = (a: number, b: number): number => {
    const m = a * b + 128;
    return (m + (m >> 8)) >> 8;
};

const meshTint = (c: IRGBA, t: number[]): IRGBA => {
    const mul = (v: number, b: number) => byteMul(Math.round(Math.min(1, Math.max(0, v)) * 255), b) / 255;
    return { r: mul(c.r, t[0]), g: mul(c.g, t[1]), b: mul(c.b, t[2]), a: mul(c.a, t[3]) };
};

/** A Mesh shape's point: a vertex, each as likely, or with `tri` a point of the surface, each triangle as likely as its area. With `col` the mesh's colour there, which Unity multiplies into the start colour byte by byte: the vertex's own, or the three corners' weighed in bytes and added. */
function meshPoint(q: number[], tri?: number[], col?: number[]): [number[], number[] | undefined] {
    const at = (i: number) => [q[i * 3], q[i * 3 + 1], q[i * 3 + 2]];
    if (!tri) {
        const i = Math.min(q.length / 3 - 1, Math.floor(Math.random() * (q.length / 3)));
        return [at(i), col?.slice(i * 4, i * 4 + 4)];
    }
    let sums = MESH_AREAS.get(tri);
    if (!sums) {
        sums = [];
        for (let k = 0, sum = 0; k + 2 < tri.length; k += 3) {
            const [a, b, c] = [at(tri[k]), at(tri[k + 1]), at(tri[k + 2])];
            const [e, g] = [b.map((v, i) => v - a[i]), c.map((v, i) => v - a[i])];
            sum += Math.hypot(e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]) / 2;
            sums.push(sum);
        }
        MESH_AREAS.set(tri, sums);
    }
    const pick = Math.random() * sums[sums.length - 1];
    const k =
        Math.max(
            0,
            sums.findIndex((v) => pick < v),
        ) * 3;
    let [u, v] = [Math.random(), Math.random()];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const [a, b, c] = [at(tri[k]), at(tri[k + 1]), at(tri[k + 2])];
    const share = [1 - u - v, u, v].map((w) => Math.trunc(w * 255));
    const tint =
        col &&
        [0, 1, 2, 3].map((ch) =>
            Math.min(
                255,
                share.reduce((sum, w, n) => sum + byteMul(col[tri[k + n] * 4 + ch], w), 0),
            ),
        );
    return [a.map((x, i) => x + (b[i] - x) * u + (c[i] - x) * v), tint];
}

const PI_F = Math.fround(Math.PI);
const DEG_F = Math.fround(0.017453292);

const arcShare = (turn: number[], pace: number[]): number[] => [turn[0], turn[1], Math.min(1, Math.max(0, Math.fround(Math.fround(pace[0]) * Math.fround(pace[1] + pace[2]++))))];

function orbitTurn(v: number[], a: number[]): number[] {
    const [sx, cx, sy, cy, sz, cz] = [Math.sin(a[0]), Math.cos(a[0]), Math.sin(a[1]), Math.cos(a[1]), Math.sin(a[2]), Math.cos(a[2])];
    const x1 = v[0] * cz - v[1] * sz;
    const y1 = v[0] * sz + v[1] * cz;
    const y2 = y1 * cx - v[2] * sx;
    const z2 = y1 * sx + v[2] * cx;
    return [x1 * cy + z2 * sy, y2, z2 * cy - x1 * sy];
}

/** Unity's ShapeModule for a sphere (0), hemisphere (2), cone (4), box (5), a mesh placed at random (6), cone volume (8), circle (10), single-sided edge (12), box shell (15), box edge (16) and no shape (-1, the origin, +Z): a point and a unit direction in the shape's frame, then through the shape's own matrix and the emitter's. */
export function storySpawn(s: IStorySpawn, batch?: [number, number], loop?: number[], drew?: number[]): IStoryBirth {
    const r = drew ? () => drew[drew.push(laneDraw(Math.random())) - 1] : Math.random;
    let p = [0, 0, 0];
    let d = [0, 0, 1];
    let own = false;
    let tint: number[] | undefined;
    const arc = (): number => {
        if (s.arcMode === 1 && loop) {
            const span = Math.fround(Math.fround(s.arc) * DEG_F);
            const snap = Math.fround(span * Math.fround(s.arcSpread ?? 0));
            const free = (loop[1] + loop[1]) * PI_F * loop[2] + (loop[0] + loop[0]) * PI_F * (1 - loop[2]);
            const a = Math.fround((snap > 0 ? Math.floor(free / snap) * snap : free) % span);
            return a >= 0 ? a : Math.fround(a + span);
        }
        const whole = s.arc * DEG;
        const step = (s.arcSpread ?? 0) * whole;
        if (s.arcMode === 3 && batch) {
            const a = (whole * batch[0]) / (s.arc === 360 ? batch[1] : Math.max(1, batch[1] - 1));
            return step > 0 ? Math.floor(a / step) * step : a;
        }
        return step > 0 ? Math.floor(r() * Math.ceil(whole / step)) * step : r() * whole;
    };
    if (s.type === 4 || s.type === 8) {
        const a = arc();
        const f = Math.sqrt(1 + (Math.max(0.01, 1 - s.thickness) - 1) * r());
        const [px, py] = [Math.cos(a) * f, Math.sin(a) * f];
        let [dx, dy] = [px, py];
        if (s.type === 4 && s.randomDir) {
            own = true;
            const b = r() * Math.PI * 2;
            const g = Math.sqrt(1 - 0.99 * r());
            dx = px + (g * Math.cos(b) - px) * s.randomDir;
            dy = py + (g * Math.sin(b) - py) * s.randomDir;
        }
        const tilt = (s.angle ?? 0) * DEG;
        d = [dx * Math.sin(tilt), dy * Math.sin(tilt), Math.cos(tilt)];
        p = [px * s.radius, py * s.radius, 0];
        if (s.type === 8) {
            const along = r() * (s.length ?? 0);
            const u = unit3(d, [0, 0, 0]);
            p = p.map((v, i) => v + u[i] * along);
        }
    } else if (s.type === 0 || s.type === 2) {
        const a = arc();
        const z = s.type === 0 ? r() * 2 - 1 : r();
        const q = Math.sqrt(Math.max(0, 1 - z * z));
        d = [Math.cos(a) * q, Math.sin(a) * q, z];
        const f = unityCbrt(1 + ((1 - s.thickness) ** 3 - 1) * r());
        p = d.map((v) => v * f * s.radius);
    } else if (s.type === 10) {
        const a = arc();
        const rho = s.radius + (Math.max(0.01, s.radius - s.radius * s.thickness) - s.radius) * r();
        p = [Math.cos(a) * rho, Math.sin(a) * rho, 0];
        d = p;
    } else if (s.type === 12) {
        const step = (s.radiusSpread ?? 0) * s.radius;
        const u = step > 0 ? Math.floor(r() * Math.ceil(s.radius / step)) * step : r() * s.radius;
        p = [u * 2 - s.radius, 0, 0];
        d = [0, 1, 0];
    } else if (s.type === 5) {
        const z = 0.5 - r();
        const y = 0.5 - r();
        p = [0.5 - r(), y, z];
    } else if (s.type === 15 || s.type === 16) {
        const u = [r(), r(), r()];
        const face = Math.min(2, Math.floor(r() * 3));
        for (let i = 0; i < 3; i++) if ((i === face) === (s.type === 15)) u[i] = u[i] >= 0.5 ? 1 : 0;
        p = u.map((v, i) => v * (1 - r() * s.boxThickness[i]) - 0.5);
    } else if (s.type === 6 && s.points) {
        [p, tint] = meshPoint(s.points, s.triangles, s.colors);
    }
    d = unit3(d, AXIS_Z);
    if (s.randomDir && !own) {
        const o = onSphere();
        d = d.map((v, i) => v + (o[i] - v) * s.randomDir);
    }
    if (s.spherical) {
        const o = unit3(p, AXIS_Z);
        d = d.map((v, i) => v + (o[i] - v) * s.spherical);
    }
    if (s.randomPos) {
        const o = onSphere();
        p = p.map((v, i) => v + o[i] * s.randomPos);
    }
    const at = mul3(
        s.rot,
        p.map((v, i) => v * s.scale[i]),
    ).map((v, i) => v + s.pos[i]);
    const way = unit3(
        mul3(
            s.rot,
            d.map((v, i) => v * s.scale[i]),
        ),
        AXIS_Z,
    );
    const out = mul3(s.lin, way).map((v) => v / s.unit);
    const [x, y, z] = mul3(s.lin, at);
    let axis: number[] | undefined;
    if (s.axis) {
        let a = [-d[1], d[0]];
        if (a[0] * a[0] + a[1] * a[1] <= 0.01) a = [-at[1], at[0]];
        const m = Math.hypot(a[0], a[1]);
        axis = m * m <= 0.01 ? [0, 1, 0] : [a[0] / m, a[1] / m, 0];
    }
    return { x, y, ang: Math.atan2(out[1], out[0]), flat: Math.hypot(out[0], out[1]), vz: out[2], z, way, axis, tint };
}

const LANE_EPS = 1.1920930376163597e-7;
const LANE_UNIT = Math.fround(1e-30);
const LANE_THIN = Math.fround(0.01);
const LANE_FLOOR = Math.fround(1e-6);
const LANE_FEW = Math.fround(1e-4);
const LANE_LIFE = Math.fround(1e-5);

export const laneDraw = (u: number): number => Math.fround(Math.floor(u * 8388608) * LANE_EPS);

export function laneMinMax(m: MMScalar, u: number): number {
    const f = Math.fround;
    if (m.mode !== "range") return f(sampleScalar(m, u, 0));
    return f(f(m.min) + f(f(f(m.max) - f(m.min)) * f(u)));
}

export const laneLife = (m: MMScalar, u: number): number => Math.max(LANE_LIFE, laneMinMax(m, laneDraw(u)));

const laneUnit = (d: readonly number[]): number[] => {
    const f = Math.fround;
    const l2 = f(f(d[0] * d[0]) + f(f(d[1] * d[1]) + f(d[2] * d[2])));
    if (!(l2 > LANE_UNIT)) return [0, 0, 1];
    const k = unityRsqrt(l2, 2);
    return d.map((v) => f(v * k));
};

/** The shape's rows as Unity's shape module builds them, row-major: each Euler half angle through the routines' polynomial, the quaternion, its rows with the identity's zero added off the diagonal, each column times the shape's scale, then the caller's identity times each column, which leaves a zero positive wherever one of its terms is. */
export function laneRows(deg: readonly number[], scale: readonly number[]): number[] {
    return callerRows(UNIT_LIN, shapeRows(deg, scale));
}

const shapeRows = (deg: readonly number[], scale: readonly number[]): number[] => {
    const f = Math.fround;
    const [[cx, sx], [cy, sy], [cz, sz]] = deg.map((d) => halfTurn(f(f(d) * DEG_F)));
    const q = [f(f(f(cz * sx) * cy) - f(sy * f(sz * cx))), f(f(f(sz * sx) * cy) + f(sy * f(cz * cx))), f(f(f(sz * cx) * cy) - f(sy * f(cz * sx))), f(f(f(cz * cx) * cy) + f(sy * f(sz * sx)))];
    return quatFrame(q).map((v, i) => f((i % 4 === 0 ? v : f(v + 0)) * f(scale[i % 3])));
};

/** The caller's 3x3 `c` (column j at 3j) times the shape rows `m`, each entry `fl(c_i0 m_0j) + fl(fl(c_i1 m_1j) + fl(c_i2 m_2j))`. */
const callerRows = (c: readonly number[], m: readonly number[]): number[] => {
    const f = Math.fround;
    return m.map((_, n) => {
        const [i, j] = [Math.trunc(n / 3), n % 3];
        return f(f(c[i] * m[j]) + f(f(c[3 + i] * m[3 + j]) + f(c[6 + i] * m[6 + j])));
    });
};

/** A cone (4) or cone volume (8) particle's z and its velocity's unit z in the system's frame, from the same draws (arc, radius, length) as Unity's shape routines take them in single precision; `m` is {@link laneRows}. */
export function laneBirth(s: IStorySpawn, m: readonly number[], r: readonly number[], local?: number[][]): [number, number] {
    const f = Math.fround;
    const t = f(f(f(s.angle ?? 0) * DEG_F) * -QUAD_TURN);
    const [sa, ca] = [quadWave(f(t - 0.25)), quadWave(t)];
    const at = f(f(f(f(s.arc) * DEG_F) * r[0]) * -QUAD_TURN);
    const fr = f(Math.sqrt(f(f(Math.max(f(1 - f(s.thickness)), LANE_THIN) * r[1]) + f(1 - r[1]))));
    const [x, y] = [f(fr * quadWave(at)), f(fr * quadWave(f(at - 0.25)))];
    const d = [f(sa * x), f(sa * y), ca];
    let p = [f(f(s.radius) * x), f(f(s.radius) * y), 0];
    if (s.type === 8) {
        const l2 = f(f(d[0] * d[0]) + f(f(ca * ca) + f(d[1] * d[1])));
        const k = unityRsqrt(l2, 2);
        const along = f(f(s.length ?? 0) * r[2]);
        p = p.map((v, i) => f(i < 2 ? v + f(f(d[i] * k) * along) : f(d[2] * k) * along));
    }
    local?.push(p, d);
    const z = f(f(p[0] * m[6]) + f(f(p[1] * m[7]) + f(f(p[2] * m[8]) + f(s.pos[2]))));
    const u = laneUnit(d);
    const w = [0, 3, 6].map((i) => f(f(u[0] * m[i]) + f(f(u[1] * m[i + 1]) + f(u[2] * m[i + 2]))));
    const n = laneUnit(w);
    return [z, f(f(n[0] * 0) + f(f(n[1] * 0) + n[2]))];
}

/** A box (5) particle's z and its velocity's unit z, from three successive draws for x, y and z, each `(1 - r) / 2 - r / 2`, the direction +Z through the rows; the caller's identity product on both. */
export function laneBox(m: readonly number[], pos: readonly number[], r: readonly number[]): [number, number] {
    const f = Math.fround;
    const c = r.map((v) => f(f(f(1 - v) * 0.5) - f(v * 0.5)));
    const p = [0, 3, 6].map((i, k) => f(f(c[0] * m[i]) + f(f(c[1] * m[i + 1]) + f(f(c[2] * m[i + 2]) + f(pos[k])))));
    const u = laneUnit([0, 0, 1]);
    const n = laneUnit([0, 3, 6].map((i) => f(f(u[0] * m[i]) + f(f(u[1] * m[i + 1]) + f(u[2] * m[i + 2])))));
    const last = (v: readonly number[]): number => f(f(v[0] * 0) + f(f(v[1] * 0) + v[2]));
    return [last(p), last(n)];
}

/** A newborn's part step is `v x (mod x dt)`, every later step `(v x mod) x dt`, as Unity's two routines take them (their animated velocity along z is zero for these systems). */
export function laneStep(z: number, v: number, mod: number, dt: number, fresh: boolean): number {
    const f = Math.fround;
    return f(z + (fresh ? f(f(v) * f(f(mod) * f(dt))) : f(f(f(v) * f(mod)) * f(dt))));
}

export function laneCount(t: number, acc: number, step: number, duration: number, rate: number): [number, number, number, number] {
    const f = Math.fround;
    const dur = f(duration);
    const from = step < dur ? Math.min(t, dur) : f(Math.min(t, dur) + LANE_FLOOR);
    let to = f(t + step);
    while (dur > 0 && to >= dur) to = f(to - dur);
    const [r, p, c] = [f(rate), Math.max(from, 0), Math.max(to, 0)];
    const amount = !(r > 0) ? 0 : c < p ? f(f(c * r) + f(f(dur - p) * r)) : f(f(c - p) * r);
    return [to, f(amount + acc), amount, amount < LANE_FEW ? 1 : f(1 / amount)];
}

export const laneShare = (a: number, b: number, k: number, dt: number): number => Math.fround(Math.fround(dt) * Math.min(1, Math.max(LANE_FLOOR, Math.fround(a * Math.fround(b + k)))));

export const emitOn = (t: number, step: number, duration: number): boolean => Math.fround(t + step) < Math.fround(duration);

export interface IEmitterMove {
    at?: number[];
    v: number[];
}

/** Unity's emitter velocity: the node's travel since the last synced frame over the frame's own time, per axis in world units and single precision; held through a frame of 1e-4 s or less, nothing on the first frame after Play, and a frame of no time moves the place without syncing. */
export function emitterStep(m: IEmitterMove, at: readonly number[] | null | undefined, unit: number, dt: number): void {
    const f = Math.fround;
    if (!at) return;
    const cur = [0, 1, 2].map((j) => f((at[j] ?? 0) / unit));
    const t = f(dt);
    if (t === 0) {
        if (m.at) m.at = cur;
        return;
    }
    const prev = m.at ?? cur;
    m.at = cur;
    if (t > LANE_FEW) m.v = cur.map((c, j) => f(f(c - prev[j]) / t));
}

/** An operator system's emitter rides its container: its place in the container's parent, y up, in px. */
function operatorFeed(m: IEmitterMove, c: PIXI.Container, d: IParticleSystemData, dt: number): void {
    const at = emitterAt(c, d.pos);
    emitterStep(m, [at[0], -at[1], 0], d.emitterUnit ?? 1, dt);
}

export function emitterFeed(m: IEmitterMove, d: IParticleSystemData, dt: number): void {
    const pos = lawInherits(d) ? d.storyWords?.pos : undefined;
    emitterStep(m, pos ?? d.storyAt, pos ? 1 : (d.emitterUnit ?? 1), dt);
}

/** Unity's rate over distance, counted once a frame ahead of its steps on the remainder it shares with the rate over time: the births, their spacing pair and the remainder left. */
export function distanceCount(rod: number, step: number, v: readonly number[], acc: number): [number, number, number] {
    const f = Math.fround;
    const mag = f(Math.sqrt(f(f(f(v[0] * v[0]) + f(v[1] * v[1])) + f(v[2] * v[2]))));
    const amount = f(f(Math.max(rod, 0) * step) * mag);
    const sum = f(acc + amount);
    const n = Math.min(Math.trunc(sum), 4294967295);
    return [n, amount < LANE_FEW ? 1 : f(1 / amount), f(sum - n)];
}

/** The rate over distance the frame's count reads, per world unit: a constant at the px a unit stands for, or one curve at fl(t / D) with t = fl(fl(owed + step) + clock) (wrapped when looping, else at most D); 0 while the scalar is not above 0. */
export function distanceRate(r: MMScalar | null | undefined, unit: number, clock: number, owed: number, step: number, duration: number, looping: boolean): number {
    const f = Math.fround;
    if (r?.mode === "const") return f(r.v * unit);
    const k = r?.mode === "curve" ? r.curve[0]?.k : undefined;
    if (!k || !(f(k.s) > 0)) return 0;
    const dur = f(duration);
    const t = f(f(f(owed) + f(step)) + f(clock));
    return keysRaw(k, f((looping ? f(t % dur) : Math.min(dur, t)) / dur));
}

function storyShift(c: PIXI.Container, w: readonly number[]): number[] {
    c.transform.updateLocalTransform();
    const m = c.transform.localTransform;
    const det = m.a * m.d - m.b * m.c;
    const [x, y] = [w[0], -w[1]];
    return det ? [(m.d * x - m.c * y) / det, -(m.a * y - m.b * x) / det, w[2]] : [0, 0, w[2]];
}

/** The step Unity cuts a frame of `unit` system seconds into: the whole frame, or equal parts no longer than its maximum particle timestep. */
export const lawStep = (unit: number): number => (unit <= STORY_FIXED_STEP ? unit : Math.fround(unit / Math.fround(Math.ceil(Math.fround(unit / STORY_FIXED_STEP)))));

/** The births a curve rate owes from `p` to `c`: the value at the new clock over the duration, and across a wrap the value at 1 for the span before it. */
export const curveAmount = (p: number, c: number, dur: number, at: (x: number) => number): number => {
    const f = Math.fround;
    return c < p ? f(f(c * at(f(c / dur))) + f(f(dur - p) * at(1))) : f(f(c - p) * at(f(c / dur)));
};

export function curveCount(t: number, acc: number, step: number, duration: number, at: (x: number) => number): [number, number, number, number] {
    const f = Math.fround;
    const dur = f(duration);
    const from = step < dur ? Math.min(t, dur) : f(Math.min(t, dur) + LANE_FLOOR);
    let to = f(t + step);
    while (dur > 0 && to >= dur) to = f(to - dur);
    const amount = curveAmount(Math.max(from, 0), Math.max(to, 0), dur, at);
    return [to, f(amount + acc), amount, amount < LANE_FEW ? 1 : f(1 / amount)];
}

/** {@link laneCount} with the span [from, to) a burst fires in; a one-shot system counts only while {@link emitOn}, so its clock never wraps here. */
export function emitCount(t: number, acc: number, step: number, duration: number, rate: number | ((x: number) => number)): number[] {
    const f = Math.fround;
    const dur = f(duration);
    const c = typeof rate === "number" ? laneCount(t, acc, step, duration, rate) : curveCount(t, acc, step, duration, rate);
    return [...c, Math.max(step < dur ? Math.min(t, dur) : f(Math.min(t, dur) + LANE_FLOOR), 0), Math.max(c[0], 0)];
}

/** A burst fires when its time lies in the step's span, or, across a loop wrap, before the new clock or from the old one to just past the duration. */
export function emitBurst(from: number, to: number, duration: number, at: number): boolean {
    const t = Math.fround(at);
    return to < from ? (t >= 0 && t < to) || (t >= from && t < Math.fround(Math.fround(duration) + LANE_FEW)) : t >= from && t < to;
}

/** Whether a burst at `at`, `cycles` times `gap` apart, fires in the step's span as Unity's count reads it: at its time, then once in a step whose new clock passes the old one's repeat index below the last cycle; across a loop wrap only at its time. */
export function repeatFires(from: number, to: number, duration: number, [at, cycles, gap]: number[]): boolean {
    const f = Math.fround;
    const b = f(at);
    const again = (p: number, c: number): boolean => {
        if (!(b < p) || cycles === 1) return false;
        const q = f(f(p - b) / f(gap));
        return (cycles === 0 || q < f(cycles - 1)) && Math.trunc(f(f(c - b) / f(gap))) > Math.trunc(q);
    };
    if (to < from) return (b >= 0 && b < to) || again(0, to) || (b >= from && b < f(f(duration) + LANE_FEW));
    return (b >= from && b < to) || again(from, to);
}

/** A keyed rate curve as the count reads it: never below 0, and nothing at all while its scalar is not above 0. */
export const curveRate =
    (k: ICurveKeys) =>
    (x: number): number => {
        const v = Math.fround(k.s) > 0 ? keysAt(k, x) : 0;
        return v > 0 ? v : 0;
    };
const lawRate = (d: IParticleSystemData, rate: number, time: number): number | ((x: number) => number) => {
    const r = d.emission?.rate;
    if (r?.mode === "range") {
        const v = laneMinMax(r, laneDraw(Math.random()));
        return Math.fround(r.max) > 0 ? v : 0;
    }
    const k = r?.mode === "curve" ? r.curve[0]?.k : undefined;
    return k ? curveRate(k) : emissionRate(d, rate, time, true);
};

export function laneKey(row: readonly number[], z: number): number {
    const f = Math.fround;
    const w = f(f(row[1]) + f(f(row[0]) * f(z)));
    return f(-10 - f(f(f(w + w) + w) / 3));
}

export function laneOrder(row: readonly number[], zs: readonly number[]): number[] {
    const keys = zs.map((z) => laneKey(row, z));
    return triSort(2 * zs.length, (x, y) => singleCompare(keys[x >> 1], keys[y >> 1]));
}

function laneBorn(d: IParticleSystemData, lane: IUiLane, p: IParticle, drew: readonly number[], su: number, sizeRand: number): void {
    const s = d.spawn3 as IStorySpawn;
    if (lane.mods) {
        laneBody(d, lane, lane.mods, s, p, drew, laneMinMax(lane.speed, laneDraw(su)), sizeRand);
        return;
    }
    const [z, dz] = lane.box ? laneBox(laneRows(lane.turn, lane.box.scale), lane.box.pos, drew) : laneBirth(s, laneRows(lane.turn, s.scale), drew);
    p.zl = z;
    p.vzl = Math.fround(laneMinMax(lane.speed, laneDraw(su)) * dz);
}

/** A lane particle Unity's modules move in all three axes: the shape's point and direction through its rows, the start speed along that direction, its own seed word, and for a drag scaled by size its start size from the size draw; it draws where its point lies through the spawn's matrix. */
function laneBody(d: IParticleSystemData, lane: IUiLane, m: LaneMods, s: IStorySpawn, p: IParticle, drew: readonly number[], speed: number, sizeRand: number): void {
    const f = Math.fround;
    const rows = laneRows(lane.turn, lane.box?.scale ?? s.scale);
    const local: number[][] = [];
    if (lane.box)
        local.push(
            drew.slice(0, 3).map((v) => f(f(f(1 - v) * 0.5) - f(v * 0.5))),
            [0, 0, 1],
        );
    else if (m.circle) {
        const at = circleLocal(m.circle, drew);
        local.push(at, at);
    } else laneBirth(s, rows, drew, local);
    const [at, dir] = shapeFinish(local[0], local[1], rows, lane.box?.pos ?? s.pos);
    p.lane = { p: at, v: dir.map((v) => f(speed * v)), a: [0, 0, 0], seed: Math.floor(Math.random() * 4294967296) >>> 0 };
    if (m.limit?.size) {
        p.lane.start = laneCurve(m.limit.size.start, 0, laneDraw(sizeRand));
        p.lane.size = p.lane.start;
    }
    p.zl = at[2];
    p.vzl = p.lane.v[2];
    laneDrawn3(d, s, p, at);
}

function laneDrawn3(d: IParticleSystemData, s: IStorySpawn, p: IParticle, at: readonly number[]): void {
    const [x, y] = mul3(s.lin, [...at]);
    p.x = d.pos[0] + x;
    p.y = d.pos[1] + y;
}

const NZ_PERM = [
    151, 160, 137, 91, 90, 15, 131, 13, 201, 95, 96, 53, 194, 233, 7, 225, 140, 36, 103, 30, 69, 142, 8, 99, 37, 240, 21, 10, 23, 190, 6, 148, 247, 120, 234, 75, 0, 26, 197, 62, 94, 252, 219, 203, 117, 35, 11, 32, 57, 177, 33, 88, 237, 149, 56, 87, 174, 20, 125, 136, 171, 168, 68, 175, 74, 165, 71, 134, 139, 48, 27,
    166, 77, 146, 158, 231, 83, 111, 229, 122, 60, 211, 133, 230, 220, 105, 92, 41, 55, 46, 245, 40, 244, 102, 143, 54, 65, 25, 63, 161, 1, 216, 80, 73, 209, 76, 132, 187, 208, 89, 18, 169, 200, 196, 135, 130, 116, 188, 159, 86, 164, 100, 109, 198, 173, 186, 3, 64, 52, 217, 226, 250, 124, 123, 5, 202, 38, 147, 118,
    126, 255, 82, 85, 212, 207, 206, 59, 227, 47, 16, 58, 17, 182, 189, 28, 42, 223, 183, 170, 213, 119, 248, 152, 2, 44, 154, 163, 70, 221, 153, 101, 155, 167, 43, 172, 9, 129, 22, 39, 253, 19, 98, 108, 110, 79, 113, 224, 232, 178, 185, 112, 104, 218, 246, 97, 228, 251, 34, 242, 193, 238, 210, 144, 12, 191, 179, 162,
    241, 81, 51, 145, 235, 249, 14, 239, 107, 49, 192, 214, 31, 181, 199, 106, 157, 184, 84, 204, 176, 115, 121, 50, 45, 127, 4, 150, 254, 138, 236, 205, 93, 222, 114, 67, 29, 24, 72, 243, 141, 128, 195, 78, 66, 215, 61, 156, 180,
];
const NZ_GRAD = [1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 1, 1, 0, -1, 1, 0, 0, -1, 1, 0, -1, -1];

/** The slopes along x and y of Unity's 3D gradient noise, times the frequency; the lattice point is found in single precision, as the engine finds it. */
function noiseSlopes(x: number, y: number, z: number, f: number): [number, number] {
    const P = (n: number) => NZ_PERM[n & 255];
    const G = NZ_GRAD;
    const q = [Math.fround(x * f), Math.fround(y * f), Math.fround(z * f)];
    const c = q.map(Math.floor);
    const t = q.map((v, i) => v - c[i]);
    const [i, j, k] = c.map((v) => v & 255);
    const [A, B] = [P(i) + j, P(i + 1) + j];
    const h = [P(P(A) + k), P(P(B) + k), P(P(A + 1) + k), P(P(B + 1) + k), P(P(A) + k + 1), P(P(B) + k + 1), P(P(A + 1) + k + 1), P(P(B + 1) + k + 1)].map((v) => (v & 15) * 3);
    const n = h.map((g, m) => G[g] * (t[0] - (m & 1)) + G[g + 1] * (t[1] - ((m >> 1) & 1)) + G[g + 2] * (t[2] - (m >> 2)));
    const fade = (v: number) => v * v * v * (v * (v * 6 - 15) + 10);
    const slope = (v: number) => 30 * v * v * (v * (v - 2) + 1);
    const [u, v, w] = t.map(fade);
    const tri = (o: number) => lerp(lerp(lerp(G[h[0] + o], G[h[1] + o], u), lerp(G[h[2] + o], G[h[3] + o], u), v), lerp(lerp(G[h[4] + o], G[h[5] + o], u), lerp(G[h[6] + o], G[h[7] + o], u), v), w);
    const dU = lerp(lerp(n[1] - n[0], n[3] - n[2], v), lerp(n[5] - n[4], n[7] - n[6], v), w);
    const dV = lerp(lerp(n[2] - n[0], n[3] - n[1], u), lerp(n[6] - n[4], n[7] - n[5], u), w);
    return [f * (tri(0) + slope(t[0]) * dU), f * (tri(1) + slope(t[1]) * dV)];
}

const NZ_DIAG = Math.fround(Math.SQRT1_2);
const NZ_GRAD2 = [1, 0, -1, 0, 0, 1, 0, -1, NZ_DIAG, NZ_DIAG, -NZ_DIAG, NZ_DIAG, NZ_DIAG, -NZ_DIAG, -NZ_DIAG, -NZ_DIAG];
const nzFade = (v: number): number => v * v * v * (v * (v * 6 - 15) + 10);
const nzSlope = (v: number): number => 30 * v * v * (v * (v - 2) + 1);

/** Unity's Low and Medium quality kernels: the slope of the 1D gradient noise times twice the frequency, and the two slopes of the 2D one times root two the frequency. */
function noiseSlopesFlat(quality: number, x: number, y: number, f: number): [number, number] {
    const P = (n: number) => NZ_PERM[n & 255];
    const qx = Math.fround(x * f);
    const tx = qx - Math.floor(qx);
    const i = Math.floor(qx) & 255;
    if (quality === 0) {
        const [g0, g1] = [P(i) & 1 ? -1 : 1, P(i + 1) & 1 ? -1 : 1];
        return [2 * f * (g0 + (g1 - g0) * nzFade(tx) + (g1 * (tx - 1) - g0 * tx) * nzSlope(tx)), 0];
    }
    const qy = Math.fround(y * f);
    const ty = qy - Math.floor(qy);
    const j = Math.floor(qy) & 255;
    const G = NZ_GRAD2;
    const [a, b, c, d] = [P(P(i) + j), P(P(i + 1) + j), P(P(i) + j + 1), P(P(i + 1) + j + 1)].map((v) => (v & 7) * 2);
    const [na, nb, nc, nd] = [G[a] * tx + G[a + 1] * ty, G[b] * (tx - 1) + G[b + 1] * ty, G[c] * tx + G[c + 1] * (ty - 1), G[d] * (tx - 1) + G[d + 1] * (ty - 1)];
    const [u, v] = [nzFade(tx), nzFade(ty)];
    const k = na - nb - nc + nd;
    const s = Math.SQRT2 * f;
    const along = (o: number, slope: number, edge: number, w: number) => s * (G[a + o] + u * (G[b + o] - G[a + o]) + v * (G[c + o] - G[a + o]) + u * v * (G[a + o] - G[b + o] - G[c + o] + G[d + o]) + slope * (edge - na + k * w));
    return [along(0, nzSlope(tx), nb, v), along(1, nzSlope(ty), nc, u)];
}

/** One sample of the noise by quality (2: 3D, 1: 2D, 0: 1D), summed over the octaves: each at `octaveScale` times the frequency and `octaveMultiplier` times the weight, over the sum of the weights. */
function noiseSample(nz: IDepthNoise, a: number, b: number, c: number, f: number): [number, number] {
    const q = nz.quality ?? 2;
    const at = (g: number): [number, number] => (q === 2 ? noiseSlopes(a, b, c, g) : noiseSlopesFlat(q, a, b, g));
    const first = at(f);
    const octaves = nz.octaves ?? 1;
    if (octaves <= 1) return first;
    const [scale, mul] = [Math.fround(nz.octaveScale ?? 2), Math.fround(nz.octaveMultiplier ?? 0.5)];
    let [s0, s1, amp, sum, g] = [first[0], first[1], 1, 1, f];
    for (let o = 1; o < octaves; o++) {
        g = Math.fround(g * scale);
        amp = Math.fround(amp * mul);
        sum += amp;
        const n = at(g);
        s0 += amp * n[0];
        s1 += amp * n[1];
    }
    return [s0 / sum, s1 / sum];
}

const inv3 = (m: number[]): number[] => {
    const [a, b, c, d, e, f, g, h, i] = m;
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g) || 1;
    return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / det);
};
const UNIT_LIN = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const NO_RAND = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];

const depthBorn = (dp: IStoryDepth, p: IDepthParticle, s3: IStoryBirth | null): void => {
    p.z = (dp.z ?? 0) + (s3 ? s3.z : 0);
    p.vz ??= 0;
    p.dr = NO_RAND.map(() => Math.random());
    const nz = dp.noise;
    if (nz && (nz.position || nz.turn || nz.size)) p.dr.push(Math.random(), Math.random(), Math.random());
    p.nzSize = undefined;
    if (dp.pace) p.pace = Math.random();
};

/** Once a frame: the emitter's matrix and its inverse, the system's place in the noise field, and the field's scroll while particles live. */
function depthTick(d: IParticleSystemData, dp: IStoryDepth, c: IDepthClock | null, time: number, dt: number, live: boolean): IDepthClock {
    const lin = d.spawn3?.lin ?? UNIT_LIN;
    const k = c ?? { lin, inv: inv3(lin), at: null, scroll: 0 };
    if (k.lin !== lin) {
        k.lin = lin;
        k.inv = inv3(lin);
    }
    if (dp.noise) {
        k.at ??= [Math.random() * 100, Math.random() * 100, Math.random() * 100];
        if (live) k.scroll += sampleScalar(dp.noise.scroll ?? undefined, 1, cycleAt(d, time)) * dt;
    }
    return k;
}

/** Unity's limit drag: the whole speed drops by `drag x dt`, times the particle's area and its speed squared when the module says so, in the system's units. */
function storyDrag(lim: NonNullable<IParticleSystemData["velocityClamp"]>, v: number[], o: number[], size: number, rand: number, lf: number, dt: number, inv?: number[]): number[] {
    const u = lim.unit ?? 1;
    const w = [v[0] + o[0], v[1] + o[1], v[2] + o[2]];
    const sp = inv ? Math.hypot(...mul3(inv, w)) : Math.hypot(w[0], w[1], w[2]) / u;
    let drag = sampleScalar(lim.drag ?? undefined, rand, lf);
    if (lim.dragSize) drag *= Math.PI * (size / u / 2) ** 2;
    if (lim.dragSpeed) drag *= sp * sp;
    const to = sp > 1e-15 ? Math.max(0, sp - drag * dt) / sp : 0;
    return [w[0] * to - o[0], w[1] * to - o[1], w[2] * to - o[2]];
}

/** One step of a particle in depth, in Unity's module order: force, then the noise, Velocity over Lifetime and orbit pushes (the orbit a turn about Z, then X, then Y), the limit on their sum with the particle's own velocity, the move, which the speed modifier scales. `lf` is the life the step starts from. */
function depthStep(d: IParticleSystemData, dp: IStoryDepth, c: IDepthClock, p: IDepthParticle, lf: number, dt: number, size: number): void {
    const r = p.dr ?? NO_RAND;
    const through = (q: IDepthPush, at: number): number[] => {
        const v = [0, 1, 2].map((i) => sampleScalar(q.axes[i] ?? undefined, r[at + i], lf));
        return q.world ? v.map((x) => x * dp.unit) : mul3(c.lin, v);
    };
    let v = [p.vx, p.vy, p.vz ?? 0];
    if (dp.force) v = through(dp.force, 0).map((f, i) => v[i] + f * dt);
    const o = [0, 0, 0];
    const nz = dp.noise;
    if (nz && c.at) {
        const at = (dp.world ? [p.x / dp.unit, p.y / dp.unit, (p.z ?? 0) / dp.unit] : mul3(c.inv, [p.x - d.pos[0], p.y - d.pos[1], (p.z ?? 0) - (dp.z ?? 0)])).map((q, i) => Math.fround(q + (c.at as number[])[i]));
        const f = Math.fround(Math.max(nz.frequency, 1e-6));
        const far = Math.fround(at[0] + 100);
        const q = nz.quality ?? 2;
        const on = (v: number): number => Math.fround(v + c.scroll);
        const n1 = q === 2 ? noiseSample(nz, at[2], at[1], on(at[0]), f) : q === 1 ? noiseSample(nz, at[2], on(at[1]), 0, f) : noiseSample(nz, on(at[2]), 0, 0, f);
        const n2 = q === 2 ? noiseSample(nz, far, at[2], on(at[1]), f) : q === 1 ? noiseSample(nz, far, on(at[2]), 0, f) : noiseSample(nz, on(far), 0, 0, f);
        const n3 = q === 2 ? noiseSample(nz, at[1], far, on(at[2]), f) : q === 1 ? noiseSample(nz, at[1], on(far), 0, f) : noiseSample(nz, on(at[1]), 0, 0, f);
        const damp = nz.damping ? 1 / f : 1;
        const curl = [n3[0] - n2[1], n1[0] - n3[1], n2[0] - n1[1]].map((q, i) => q * damp * sampleScalar(nz.strength[nz.strength.length > 1 ? i : 0] ?? undefined, r[6 + (nz.strength.length > 1 ? i : 0)], lf));
        const moved = nz.position ? curl.map((q) => q * sampleScalar(nz.position ?? undefined, r[9] ?? 0.5, lf)) : curl;
        const push = dp.world ? moved.map((q) => q * dp.unit) : mul3(c.lin, moved);
        for (let i = 0; i < 3; i++) o[i] += push[i];
        if (nz.turn) {
            const k = sampleScalar(nz.turn, r[10] ?? 0.5, lf) * dt;
            p.rot = (p.rot ?? 0) + k * curl[2] * (nz.turnSign ?? 1);
            if (p.rx !== undefined) {
                p.rx += k * curl[0];
                p.ry = (p.ry ?? 0) + k * curl[1];
            }
        }
        if (nz.size) p.nzSize = Math.max(0, 1 + sampleScalar(nz.size, r[11] ?? 0.5, lf) * curl[0]);
    }
    if (dp.vol)
        through(dp.vol, 3).forEach((q, i) => {
            o[i] += q;
        });
    const step = dp.pace ? dt * sampleScalar(dp.pace, p.pace ?? 0.5, lf) : dt;
    const orb = dp.orbit;
    if (orb && dt > 1e-6 && Math.abs(step) > 1e-9 * dt) {
        const rel = mul3(c.inv, [p.x - d.pos[0], p.y - d.pos[1], (p.z ?? 0) - (dp.z ?? 0)]).map((q, i) => q - orb.centre[i]);
        const turned = orbitTurn(
            rel,
            orb.rate.map((w) => w * step),
        );
        const far = Math.hypot(turned[0], turned[1], turned[2]);
        const out = far * far > 1e-30 ? (orb.radial * step) / far : 0;
        mul3(
            c.lin,
            turned.map((q, i) => q + q * out - rel[i]),
        ).forEach((q, i) => {
            o[i] += q / step;
        });
    }
    const lim = d.velocityClamp;
    const damp = lim ? Math.min(1, Math.max(0, lim.dampen)) : 0;
    if (lim && damp > 0) {
        const max = sampleScalar(lim.magnitude, p.clampRand ?? 0.5, lf);
        const sp = lim.local ? Math.hypot(...mul3(c.inv, [v[0] + o[0], v[1] + o[1], v[2] + o[2]])) * (lim.unit ?? 1) : Math.hypot(v[0] + o[0], v[1] + o[1], v[2] + o[2]);
        if (max < sp) {
            const to = (sp + (max - sp) * (1 - (1 - damp) ** (30 * Math.abs(dt)))) / sp;
            v = v.map((q, i) => (q + o[i]) * to - o[i]);
        }
    }
    if (lim?.drag) v = storyDrag(lim, v, o, size, p.clampRand ?? 0.5, lf, dt, lim.local ? c.inv : undefined);
    [p.vx, p.vy, p.vz] = v;
    p.x += (v[0] + o[0]) * step;
    p.y += (v[1] + o[1]) * step;
    p.z = (p.z ?? 0) + (v[2] + o[2]) * step;
    [p.volX, p.volY, p.volZ] = o;
}

const STORY_CANVAS_Z = 90;

function lawInherits(d: IParticleSystemData): boolean {
    return !!d.depth?.law?.wide?.inherit && !!d.depth.law.wide.world;
}

/** The start routine's way for a shapeless Local newborn: the identity frame's +Z times its frsqrte-and-two-steps unit length (0x81e204), exactly +Z. Its place is the frame's origin. */
const STORY_START_WAY = [0, 0, 1];
const STORY_START_AT = [0, 0, 0];

/** A World kid's place as the start routine (0x7e5650) forms it: the Birth record's place word `at` plus the shape's term (the spawn's offset from the seat `from`, in world units), less the step back `back`. */
export interface IKidAt {
    at: number[];
    back: number[];
    from: number[];
}

const kidAt = (k: IKidAt, p: IDepthParticle, unit: number, shape?: readonly number[]): number[] => {
    const f = Math.fround;
    const off = [p.x - k.from[0], p.y - k.from[1], (p.z ?? 0) - k.from[2]];
    return k.at.map((w, i) => f(f(w + (shape ? shape[i] : f(off[i] / unit))) - k.back[i]));
};

const KID_TURN_FLOOR = new Float32Array(new Uint32Array([0x0da24260]).buffer)[0];

/** State +0x10c as 0x7e14e8 writes it from the node's local rotation words `q` (x, y, z, w): normalised over `(x2 + y2) + (z2 + w2)` and its square root, the identity turn at or under 0x0da24260, then 0x69e828's 3x3, column j at 3j. */
export function kidTurn(q: readonly number[]): number[] {
    const f = Math.fround;
    const v = q.map(f);
    const d = f(f(f(v[0] * v[0]) + f(v[1] * v[1])) + f(f(v[2] * v[2]) + f(v[3] * v[3])));
    const r = f(Math.sqrt(d));
    const [x, y, z, w] = d > KID_TURN_FLOOR ? v.map((c) => f(c / r)) : [0, 0, 0, 1];
    const [x2, y2, z2] = [f(x + x), f(y + y), f(z + z)];
    const [xx, yy, zz, xy, xz, yz] = [f(x * x2), f(y * y2), f(z * z2), f(x * y2), f(x * z2), f(y * z2)];
    const [wx, wy, wz] = [f(x2 * w), f(y2 * w), f(w * z2)];
    return [f(1 - f(yy + zz)), f(xy + wz), f(xz - wy), f(xy - wz), f(1 - f(xx + zz)), f(yz + wx), f(xz + wy), f(yz - wx), f(1 - f(xx + yy))];
}

/** The sub-emit frame 0x7e4f0c builds with 0x6a67c8 on the command velocity `v` under the kid's columns, in single precision (columns x, y, forward); null where it takes the identity (0x6a620c). */
export function kidLook(v: readonly number[], l2w: readonly number[]): number[] | null {
    const f = Math.fround;
    const dot = (a: readonly number[], b: readonly number[]): number => f(f(f(a[0] * b[0]) + f(a[1] * b[1])) + f(a[2] * b[2]));
    const cross = (a: readonly number[], b: readonly number[]): number[] => [f(f(a[1] * b[2]) - f(a[2] * b[1])), f(f(a[2] * b[0]) - f(a[0] * b[2])), f(f(a[0] * b[1]) - f(a[1] * b[0]))];
    const w = v.map(f);
    const n = f(Math.sqrt(dot(w, w)));
    if (!(n > LANE_LIFE)) return null;
    const n1 = w.map((c) => f(c / n));
    const n2 = f(Math.sqrt(dot(n1, n1)));
    const fwd = n1.map((c) => f(c / n2));
    const [Y, Z] = [l2w.slice(3, 6).map(f), l2w.slice(6, 9).map(f)];
    const d = Math.abs(dot(n1, Z));
    const side = cross(
        [0, 1, 2].map((k) => f(f(Y[k] * d) + f(Z[k] * f(1 - d)))),
        fwd,
    );
    const m = f(Math.sqrt(dot(side, side)));
    if (!(m > LANE_FLOOR)) return null;
    const x = side.map((c) => f(c / m));
    return [...x, ...cross(fwd, x), ...fwd];
}

/** The 3x3 StartParticles is handed for a World kid under Local scaling: the look frame times state +0x10c (0x6a63c4), each column then times the node's scale (+0x154, 0x69cb38). */
export function kidCaller(v: readonly number[], words: StageWords & { rot: readonly number[] }): number[] {
    const f = Math.fround;
    const look = kidLook(v, words.l2w) ?? UNIT_LIN;
    const turn = kidTurn(words.rot);
    return turn.map((_, n) => {
        const [c, r] = [Math.trunc(n / 3), n % 3];
        return f(f(f(f(look[r] * turn[3 * c]) + f(look[3 + r] * turn[3 * c + 1])) + f(look[6 + r] * turn[3 * c + 2])) * f(words.scale[c]));
    });
}

/** Whether a kid's spawn is the cone the start's shape term is ported for: no random direction, spherize, random place or arc mode, an unturned shape, and the node's rotation words. */
const kidShaped = (d: IParticleSystemData): boolean => {
    const s = d.spawn3 as IStorySpawn | undefined;
    const rot = d.depth?.law?.wide?.words?.rot;
    return !!s && !!rot && s.type === 4 && !s.randomDir && !s.spherical && !s.randomPos && !s.arcMode && !s.arcSpread && s.rot.every((v, i) => v === UNIT_LIN[i]);
};

const kidShapeOf = (d: IParticleSystemData, v?: readonly number[], drew?: readonly number[]): number[] | undefined => {
    const own = d.depth?.law?.wide?.words;
    if (!v || !drew || drew.length < 2 || !own?.rot || !kidShaped(d)) return undefined;
    return kidShapeAt(d.spawn3 as IStorySpawn, { ...(d.storyWords ?? own), rot: own.rot }, v, drew);
};

/** The shape dispatcher's (0x974de8) place for a World kid's cone on the lattice draws `drew` (arc, radius) under {@link kidCaller}: the cone's point through the caller times the shape rows, the shape's place added last in each row; the start adds it to the record's place. */
export function kidShapeAt(s: IStorySpawn, words: StageWords & { rot: readonly number[] }, v: readonly number[], drew: readonly number[]): number[] {
    const f = Math.fround;
    const local: number[][] = [];
    laneBirth(s, UNIT_LIN, drew, local);
    const m = callerRows(kidCaller(v, words), shapeRows([0, 0, 0], s.scale));
    const p = local[0];
    return [0, 1, 2].map((i) => f(f(p[0] * m[3 * i]) + f(f(p[1] * m[3 * i + 1]) + f(f(p[2] * m[3 * i + 2]) + f(s.pos[i])))));
}

/** The direction 0x974de8 leaves in a World kid's velocity lanes: the cone's direction made unit, through the shape rows, made unit again, then through {@link kidCaller} with no third unit. */
export function kidWay(s: IStorySpawn, words: StageWords & { rot: readonly number[] }, v: readonly number[], drew: readonly number[]): number[] {
    const f = Math.fround;
    const local: number[][] = [];
    laneBirth(s, UNIT_LIN, drew, local);
    const [m, c] = [shapeRows([0, 0, 0], s.scale), kidCaller(v, words)];
    const u = laneUnit(local[1]);
    const n = laneUnit([0, 3, 6].map((i) => f(f(u[0] * m[i]) + f(f(u[1] * m[i + 1]) + f(u[2] * m[i + 2])))));
    return [0, 1, 2].map((i) => f(f(n[0] * c[i]) + f(f(n[1] * c[3 + i]) + f(n[2] * c[6 + i]))));
}

/** A shaped kid's start velocity as 0x7ea58c forms it: the start speed word (two constants mixed on the lattice draw `su`) times each lane of {@link kidWay}. */
const kidStartOf = (d: IParticleSystemData, v?: readonly number[], drew?: readonly number[], su?: number): number[] | undefined => {
    const own = d.depth?.law?.wide?.words;
    const sp = own?.speed;
    if (!v || !drew || drew.length < 2 || su === undefined || !own?.rot || !sp || (sp[0] !== "const" && sp[0] !== "two") || !kidShaped(d)) return undefined;
    const speed = sp[0] === "two" ? laneMinMax({ mode: "range", min: sp[1], max: sp[2] }, su) : Math.fround(sp[1]);
    return kidWay(d.spawn3 as IStorySpawn, { ...(d.storyWords ?? own), rot: own.rot }, v, drew).map((c) => Math.fround(speed * c));
};

/** A stage particle the engine's law moves: where the spawn put it and its velocity, in its system's units (a World system's: world units about the canvas plane) and single precision, an animated velocity of zero and its own seed word; a block with the start speed word takes the start routine's place and velocity words instead, and a World kid with a place word `seat` its start place, its shape term in the engine's words where the spawn's lattice draws `drew` are given ({@link kidShapeAt}); a World system's Initial inherited velocity then adds the emitter's velocity word `ev`. */
export function stageLawBorn(d: IParticleSystemData, dp: IStoryDepth, p: IDepthParticle, ev?: readonly number[], seat?: IKidAt, drew?: readonly number[], su?: number): void {
    const world = !!dp.law?.wide?.world;
    const inv = inv3(d.spawn3?.lin ?? UNIT_LIN);
    const start = world ? null : dp.law?.wide?.start;
    const r = world ? lawRoot(d) : null;
    const ui = world ? uiLawFrame(d) : null;
    const unit = ui?.unit ?? dp.unit;
    const at =
        start != null
            ? STORY_START_AT
            : ui
              ? [(p.x + ui.root[0]) / unit, (p.y + ui.root[1]) / unit, ((p.z ?? 0) + ui.root[2]) / unit]
              : world
                ? seat
                    ? kidAt(seat, p, dp.unit, kidShapeOf(d, ev, drew))
                    : r
                      ? [(p.x + r[0]) / dp.unit, (p.y + r[1]) / dp.unit, STORY_CANVAS_Z + (p.z ?? 0) / dp.unit]
                      : [p.x / dp.unit, p.y / dp.unit, STORY_CANVAS_Z + (p.z ?? 0) / dp.unit]
                : mul3(inv, [p.x - d.pos[0], p.y - d.pos[1], (p.z ?? 0) - (dp.z ?? 0)]);
    const kidStart = world && !ui && seat ? kidStartOf(d, ev, drew, su) : undefined;
    const to = start != null ? STORY_START_WAY.map((w) => Math.fround(Math.fround(start) * w)) : (kidStart ?? (world ? [p.vx / unit, p.vy / unit, (p.vz ?? 0) / unit] : mul3(inv, [p.vx, p.vy, p.vz ?? 0])));
    const body = { p: at.map(Math.fround), v: to.map(Math.fround), a: [0, 0, 0], seed: Math.floor(Math.random() * 4294967296) >>> 0 };
    const iv = dp.law?.wide?.inherit;
    if (iv && world && ev) body.v = inheritBirth(body.v, ev, iv, body.seed);
    p.nzBody = body;
    if (d.uiWorldDepth) p.zl = body.p[2];
}

/** The UIParticle frame a World law system's bodies are posed in under the canvas, when the rig gave one. */
const uiLawFrame = (d: IParticleSystemData): { unit: number; root: readonly number[] } | null => {
    const [unit, root] = [d.storyLawUnit, d.storyLawRoot];
    return unit !== undefined && root && root.length === 3 ? { unit, root } : null;
};

/** The cue root a World law system's bodies carry, or null at the origin (the bodies then stand as before, bit for bit). */
export const lawRoot = (d: IParticleSystemData): readonly number[] | null => {
    const r = d.storyLawRoot;
    return r && (r[0] !== 0 || r[1] !== 0) ? r : null;
};

export const kidVelocity = (b: ISubBirth, unit: number): number[] => b.v.map((q) => Math.fround(q / unit));

const turnWord = (l2w: readonly number[], s: readonly number[]): number[] => {
    const f = Math.fround;
    return [0, 1, 2].map((i) => f(f(f(f(l2w[i]) * s[0]) + f(f(l2w[3 + i]) * s[1])) + f(f(l2w[6 + i]) * s[2])));
};

/** The Birth record's (0x7d7ed4) command velocity of a Local parent particle: velocity plus animated velocity lane by lane, then each lane `fl(fl(fl(c0 x) + fl(c1 y)) + fl(c2 z))` over the chain's local-to-world columns (column j at 3j). */
export function kidCommand(v: readonly number[], a: readonly number[], l2w: readonly number[]): number[] {
    return turnWord(
        l2w,
        [0, 1, 2].map((k) => Math.fround(Math.fround(v[k]) + Math.fround(a[k]))),
    );
}

export const kidSpot = (p: readonly number[], l2w: readonly number[], pos: readonly number[]): number[] => turnWord(l2w, p.map(Math.fround)).map((q, i) => Math.fround(Math.fround(pos[i]) + q));

const kidWords = (d: IParticleSystemData): StageWords | null | undefined => {
    const wide = d.depth?.law?.wide;
    return wide?.start != null ? (d.storyKidWords ?? d.storyWords ?? wide.words) : undefined;
};

/** {@link kidCommand} for a live kid law parent particle's law body under its system's chain words (posed, else the export's). */
export function kidWord(d: IParticleSystemData, p: IDepthParticle): number[] | undefined {
    const words = kidWords(d);
    return words && p.nzBody ? kidCommand(p.nzBody.v, p.nzBody.a, words.l2w) : undefined;
}

/** A kid law parent particle's velocity plus animated velocity lane by lane, in its own space. */
export function kidLocalWord(d: IParticleSystemData, p: IDepthParticle): number[] | undefined {
    const b = kidWords(d) ? p.nzBody : undefined;
    return b && [0, 1, 2].map((k) => Math.fround(Math.fround(b.v[k]) + Math.fround(b.a[k])));
}

/** {@link kidSpot} for the same particle, where the words carry the place: the posed chain's at the cue root, else the export's. */
export function kidPlaceWord(d: IParticleSystemData, p: IDepthParticle): number[] | undefined {
    const words = d.depth?.law?.wide?.start != null ? (d.storyKidWords ?? d.depth.law.wide.words) : undefined;
    return words?.pos && p.nzBody ? kidSpot(p.nzBody.p, words.l2w, words.pos) : undefined;
}

const stageLawClock = (d: IParticleSystemData, laneT: number, time: number): number => (d.emitLaw ? laneT : Math.fround(d.looping && d.duration > 0 ? time % d.duration : Math.min(Math.max(time, 0), d.duration)));

function stageLawTick(k: LaneWorld | undefined, m: StageLaw, dt: number, live: boolean, d: IParticleSystemData, dp: IStoryDepth, clock: number): LaneWorld {
    const off = (): number[] => noiseOffsets(m.seed ?? Math.floor(Math.random() * 4294967296) >>> 0);
    if (m.wide) {
        const words = d.storyWords ?? m.wide.words;
        const w = (k as WideWorld | undefined) ?? wideWorld(m.wide, off(), d.duration, words ? wordsBasis(words) : stageBasis(m.wide.basis, dp.unit));
        if (d.storyWords && w.posed !== d.storyWords) {
            w.basis = wordsBasis(d.storyWords);
            w.matrix = moduleMatrix(m.wide.world, false, w.basis);
            w.posed = d.storyWords;
        }
        w.clock = clock;
        wideScrollTick(m.wide, w, dt, live);
        return w;
    }
    const w = k ?? { scroll: 0, off: off(), w: UNIT_LIN };
    if (m.noise && live) w.scroll = noiseScroll(w.scroll, dt, laneCurve(m.noise.scrollSpeed, 0, 0));
    return w;
}

/** One update of such a particle in the engine's order, `pct` the age percent the step starts from: the animated velocity cleared, Velocity over Lifetime, the noise push, Limit Velocity rewriting the velocity, then the step. It draws where its place lies through the system's matrix (a World system's through the world unit), with that velocity and animated velocity. A rotation or size amount adds to the particle's turn and scales its size. */
export function stageLawStep(d: IParticleSystemData, dp: IStoryDepth, m: StageLaw, s: LaneWorld, p: IDepthParticle, pct: number, dt: number, fresh: boolean): void {
    const b = p.nzBody;
    if (!b) return;
    if (m.wide) {
        const after = stageWideStep(m.wide, b, s as WideWorld, pct, dt, fresh);
        if (after.rotation !== null) p.rot = (p.rot ?? 0) + after.rotation * (d.renderMode === "billboard" || d.renderMode === "stretch" ? -1 : 1);
        if (after.sizeFactor !== null) p.nzSize = after.sizeFactor;
        if (m.wide.world) {
            const r = lawRoot(d);
            const ui = uiLawFrame(d);
            const unit = ui?.unit ?? dp.unit;
            [p.x, p.y, p.z] = ui ? [b.p[0] * unit - ui.root[0], b.p[1] * unit - ui.root[1], b.p[2] * unit - ui.root[2]] : r ? [b.p[0] * dp.unit - r[0], b.p[1] * dp.unit - r[1], (b.p[2] - STORY_CANVAS_Z) * dp.unit] : [b.p[0] * dp.unit, b.p[1] * dp.unit, (b.p[2] - STORY_CANVAS_Z) * dp.unit];
            [p.vx, p.vy, p.vz] = b.v.map((q) => q * unit);
            [p.volX, p.volY, p.volZ] = b.a.map((q) => q * unit);
            if (d.uiWorldDepth) p.zl = b.p[2];
            return;
        }
    } else {
        lanePreStep(m, b, s, pct, dt, 1, 0);
        laneMove(b, 1, dt, fresh);
    }
    const lin = d.spawn3?.lin ?? UNIT_LIN;
    const at = mul3(lin, b.p);
    [p.x, p.y, p.z] = [d.pos[0] + at[0], d.pos[1] + at[1], (dp.z ?? 0) + at[2]];
    [p.vx, p.vy, p.vz] = mul3(lin, b.v);
    [p.volX, p.volY, p.volZ] = mul3(lin, b.a);
}

/** The story camera's axis in a container's y-down frame and its distance there, from the nearest ancestor marked `storyView`: `true` for an axis through that ancestor's origin, or the axis' place among its children with their px per canvas px. */
function storyCamera(c: PIXI.Container, dist: number): [number, number, number] | null {
    const m = new PIXI.Matrix();
    let at: PIXI.Container | null = c;
    for (; at && !(at as { storyView?: unknown }).storyView; at = at.parent) {
        at.transform.updateLocalTransform();
        m.prepend(at.transform.localTransform);
    }
    if (!at) return null;
    const view = (at as { storyView?: boolean | { x: number; y: number; k: number } }).storyView;
    const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
    if (typeof view === "object") {
        const off = m.applyInverse(new PIXI.Point(view.x, view.y));
        return [off.x, off.y, (dist * view.k) / k];
    }
    const o = m.applyInverse(new PIXI.Point(0, 0));
    return [o.x, o.y, dist / k];
}

/** A Local system's living particles turn with their emitter: each place and velocity goes through the new matrix over the old one. */
function storySpun(d: IParticleSystemData, c: IDepthClock, live: IDepthParticle[]): void {
    const lin = d.spawn3?.lin ?? UNIT_LIN;
    if (c.lin === lin) return;
    const t = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => lin[i * 3] * c.inv[j] + lin[i * 3 + 1] * c.inv[3 + j] + lin[i * 3 + 2] * c.inv[6 + j]));
    const z0 = d.depth?.z ?? 0;
    for (const p of live) {
        const at = mul3(t, [p.x - d.pos[0], p.y - d.pos[1], (p.z ?? 0) - z0]);
        [p.vx, p.vy, p.vz] = mul3(t, [p.vx, p.vy, p.vz ?? 0]);
        [p.x, p.y, p.z] = [at[0] + d.pos[0], at[1] + d.pos[1], at[2] + z0];
    }
}

/** Unity's texcoords at a story head's corners under its main tiling, in PIXI's corner order on the texture's top-down rows: the sheet cell's corners by the bake's law (the whole texture without a sheet), times the scale plus the offset, V stored as 1 - v, each step in single precision. A stretched quad lays U along its length. */
export function storyCellST(tilesX: number, tilesY: number, cell: number, st: readonly number[], stretched: boolean): number[] {
    const f = Math.fround;
    const [sx, sy, ox, oy] = st.map(f);
    const c = bakeCellUV(tilesX, tilesY, cell);
    const u = (x: number): number => f(f(x * sx) + ox);
    const v = (y: number): number => f(1 - f(f(y * sy) + oy));
    const [u0, u1, vt, vb] = [u(c[0]), u(c[2]), v(c[1]), v(c[5])];
    return stretched ? [u1, vt, u1, vb, u0, vb, u0, vt] : [u0, vt, u1, vt, u1, vb, u0, vb];
}

function storyCellTexture(base: PIXI.BaseTexture, words: readonly number[]): PIXI.Texture {
    const t = new PIXI.Texture(base, undefined, new PIXI.Rectangle(0, 0, 1, 1));
    const uv = new Float32Array(words);
    const own = t.updateUvs.bind(t);
    t.updateUvs = () => {
        own();
        t._uvs.uvsFloat32.set(uv);
    };
    t.updateUvs();
    return t;
}

const ST_TILED = new WeakMap<PIXI.Texture, { key: string; out: PIXI.Texture }>();

/** A texture's frame under Unity's `uv x scale + offset`, the quad's own size kept; the exporter admits only tilings that stay inside the texture. */
function storyTiled(t: PIXI.Texture, st: readonly number[]): PIXI.Texture {
    const key = st.join();
    const hit = ST_TILED.get(t);
    if (hit?.key === key) return hit.out;
    const b = t.baseTexture;
    const x = Math.max(0, t.frame.x * st[0] + st[2] * b.width);
    const y = Math.max(0, b.height - (b.height - t.frame.y) * st[1] - st[3] * b.height);
    const frame = new PIXI.Rectangle(x, y, Math.min(t.frame.width * st[0], b.width - x), Math.min(t.frame.height * st[1], b.height - y));
    const out = new PIXI.Texture(b, frame, t.orig, t.trim ?? new PIXI.Rectangle(0, 0, t.orig.width, t.orig.height), t.rotate);
    ST_TILED.set(t, { key, out });
    return out;
}

/** Unity's stretched quad in its container's y-down frame: its unit side (the texture's V runs to it, U from head to tail), the unit way it moves, the signed length from tail to head and the head's lead on the particle. The side is `cross(tail, head)` in view space, so a particle moving in depth off the camera's axis is sheared. */
function stretchQuad(d: IParticleSystemData, p: { x: number; y: number; z?: number }, own: number, vx: number, vy: number, vz: number, cam: number[] | null): number[] | null {
    const st = d.stretch;
    const flat = Math.hypot(vx, vy);
    const full = Math.hypot(flat, vz);
    if (!(full > 0) || flat < Math.min(1e-6, full * 1e-3)) return null;
    const u = st?.unit;
    const ui = d.uiNode !== undefined;
    if (ui && d.uiCameraFrame !== true) return null;
    const [tail, lead] = st && u ? (ui ? uiStretchFactors : stretchFactors)(st, own / u, d.pivot?.[1] ?? 0, vx / u, vy / u, vz / u) : [0, 0];
    const k = st && u ? tail : ((st ? st.lengthScale : 2) * own) / full + (st ? st.velocityScale : 0);
    const far = cam ? cam[2] + (p.z ?? 0) : 1;
    const wx = cam ? far * vx - (p.x - cam[0]) * vz : vx;
    const wy = cam ? far * vy - (-p.y - cam[1]) * vz : vy;
    const n = Math.hypot(wx, wy) * (k < 0 ? -1 : 1);
    if (n === 0 || k === 0) return null;
    if (st && u) {
        const f = Math.fround;
        const v = [f(vx / u), f(vy / u), f(vz / u)];
        const at = cam ? [(p.x - cam[0]) / u, (-p.y - cam[1]) / u, far / u] : [0, 0, 1];
        const h = v.map((c, i) => f(f(at[i]) + f(c * lead)));
        const to = h.map((c, i) => f(c - f(v[i] * tail)));
        const side = (ui ? uiStretchSide : stretchSide)(h, to);
        return [side[0], side[1], vx / flat, vy / flat, flat * k, lead * flat];
    }
    return [-wy / n, wx / n, vx / flat, vy / flat, flat * k, u ? lead * flat : (2 * (d.pivot?.[1] ?? 0) * own * flat) / full];
}

/** Unity's Velocity alignment: Z along the particle's velocity, X across it in the screen plane, Y = Z x X; the camera's own axes for a particle at rest. */
function velocityFrame(p: Partial<IDepthParticle>): number[] {
    const z = unit3([(p.vx ?? 0) + (p.volX ?? 0), (p.vy ?? 0) + (p.volY ?? 0), (p.vz ?? 0) + (p.volZ ?? 0)], AXIS_Z);
    const x = unit3([-z[1], z[0], 0], [1, 0, 0]);
    return [x[0], z[1] * x[2] - z[2] * x[1], z[0], x[1], z[2] * x[0] - z[0] * x[2], z[1], x[2], z[0] * x[1] - z[1] * x[0], z[2]];
}

/** `A . R . diag(scale)`: `R` the particle's Euler turn, or its turn about the axis its shape handed a mesh particle. */
function storyFrame(d: IParticleSystemData, p: { rx?: number; ry?: number; rot: number; axis?: number[] } & Partial<IDepthParticle>): number[] {
    const f = d.alignVelocity ? velocityFrame(p) : (d.alignFrame as number[]);
    let m: number[];
    if (p.axis) {
        const [x, y, z] = p.axis;
        const [s, c] = [Math.sin(p.rot * DEG), Math.cos(p.rot * DEG)];
        const k = 1 - c;
        const r = [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
        m = new Array<number>(9);
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] = f[i * 3] * r[j] + f[i * 3 + 1] * r[3 + j] + f[i * 3 + 2] * r[6 + j];
    } else m = storyTurn(f, p.rx ?? 0, p.ry ?? 0, p.rot);
    const sc = d.alignScale;
    if (sc) for (let i = 0; i < 9; i++) m[i] *= sc[i % 3];
    return m;
}

/** `storyFrame` for a billboard as Unity's builders multiply it, in single precision; null where the older product stands. */
function storyQuad(d: IParticleSystemData, p: { rx?: number; ry?: number; rot: number } & Partial<IDepthParticle>): number[] | null {
    const frame = storyBasis(d);
    if (!d.stepAge || !frame) return null;
    const three = storyThree(d);
    if (d.uiNode !== undefined) return bakeTurn(frame, d.alignScale ?? BAKE_ONE, (p.rx ?? 0) * DEG, (p.ry ?? 0) * DEG, storyLane(d, p), three);
    const g = !d.alignVelocity ? frame : three ? storyAlong(d, [(p.vx ?? 0) + (p.volX ?? 0), (p.vy ?? 0) + (p.volY ?? 0), (p.vz ?? 0) + (p.volZ ?? 0)]) : null;
    if (!g) return null;
    return frameTurn(storyGrid(d, g), (p.rx ?? 0) * DEG, (p.ry ?? 0) * DEG, storyLane(d, p), three);
}

const storySpin = (d: IParticleSystemData, rot: number): number[] => (d.uiNode === undefined ? quadTurn(-rot * DEG, storyThree(d)) : bakeTurn(UNIT_LIN, BAKE_ONE, 0, 0, -rot * DEG, false));

const sizeDraw = (d: IParticleSystemData, shared: number): number => (d.stepAge && d.startSize3 ? Math.random() : shared);
const storyLane = (d: IParticleSystemData, p: { rot: number }): number => (d.foldTurn && !d.alignFrame ? (d.foldTurn - p.rot) * DEG : -p.rot * DEG);
const storyGrid = (d: IParticleSystemData, g: number[]): number[] => (d.alignScale && d.uiNode === undefined ? frameScale(g, d.alignScale, !!d.alignVelocity) : g);

function storyAlong(d: IParticleSystemData, v: number[]): number[] | null {
    const ax = d.cue?.axes3;
    if (!ax || d.simulationSpace === "world") return velocityTurn(v);
    const [x, y] = ax;
    const sc = d.alignScale ?? [1, 1, 1];
    const cols = [x, y, [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]];
    return velocityTurn(
        cols.map((c, j) => (c[0] * v[0] + c[1] * v[1] + c[2] * v[2]) / sc[j]),
        cols.flatMap((c, j) => c.map((k) => k * sc[j])),
    );
}

/** `storyFrame` with a mesh particle's three sizes inside, the block Unity's mesh builders hand their kernel; null where the older product stands. */
function storyBlock(d: IParticleSystemData, p: { rx?: number; ry?: number; rot: number; axis?: number[] }, size: readonly number[]): number[] | null {
    if (!d.stepAge || d.alignVelocity || !d.alignFrame) return null;
    const q = p.axis ? axisQuat(p.axis, p.rot * DEG) : turnQuat((p.rx ?? 0) * DEG, (p.ry ?? 0) * DEG, p.rot * DEG);
    return meshBlock(d.alignFrame, d.alignScale ?? [1, 1, 1], size, q);
}

const sheetPicked = (d: IParticleSystemData): SheetPick | undefined => {
    const s = d.sheet;
    if (!s || (!s.frameMin && !s.startFrame && s.row === undefined)) return undefined;
    return [s.frameMin ? Math.random() : 0, s.startFrame ? (d.stepAge && s.frameOverTime ? Math.random() : sampleScalar(s.startFrame, Math.random(), 0)) : 0, s.row === "random" ? (s.bakeCells === true ? Math.random() : Math.min(s.tilesY - 1, Math.floor(Math.random() * s.tilesY))) : (s.row ?? 0)];
};

/** Unity's cell: `frac(frameOverTime x cycles + startFrame)` over the sheet, or over one row of a Single Row sheet. */
export function storyCell(s: NonNullable<IParticleSystemData["sheet"]>, pick: SheetPick, lf: number): number {
    const hi = s.frameOverTime ? sampleCurve(s.frameOverTime, lf) : lf;
    const f = (s.frameMin ? (s.frameOverTime ? sampleBetween(s.frameMin, s.frameOverTime, lf, pick[0]) : lerp(sampleCurve(s.frameMin, lf), hi, pick[0])) : hi) * (s.cycles && s.cycles > 0 ? s.cycles : 1) + pick[1];
    const frac = f - Math.floor(f);
    if (s.row === undefined) return Math.min(s.tilesX * s.tilesY - 1, Math.floor(frac * s.tilesX * s.tilesY));
    return pick[2] * s.tilesX + Math.min(s.tilesX - 1, Math.floor(frac * s.tilesX));
}

/** An operator sheet cell as Unity reads it, in single precision: a frame curve at `frac(cycles x life)`, a constant or drawn frame times the cycles the load step left it, then the start frame; a Custom row is held on the sheet. A curve is told from a constant by its keys, which the exporter writes equal only for a constant. */
export function opCell(s: NonNullable<IParticleSystemData["sheet"]>, pick: SheetPick, lf: number): number {
    const f = Math.fround;
    const cycles = f(s.cycles && s.cycles > 0 ? s.cycles : 1);
    const top = s.frameOverTime;
    const flat = !top || top.every((k) => k.v === top[0].v);
    const turn = f(cycles * f(lf));
    const at = flat ? lf : f(turn - Math.floor(turn));
    const hi = f(top ? sampleCurve(top, at) : lf);
    const frame = s.frameMin ? f(lerp(f(sampleCurve(s.frameMin, at)), hi, pick[0])) : hi;
    const v = f(f(flat ? f(frame * cycles) : frame) + f(pick[1]));
    const frac = f(v - Math.floor(v));
    if (s.row === undefined) return Math.min(s.tilesX * s.tilesY - 1, Math.floor(f(frac * (s.tilesX * s.tilesY))));
    return Math.min(s.tilesY - 1, Math.max(0, pick[2])) * s.tilesX + Math.min(s.tilesX - 1, Math.floor(f(frac * s.tilesX)));
}

/** A cycled frame curve on an operator system reads through {@link opCell} with no pick of its own. */
const cycledCurve = (d: IParticleSystemData): boolean => !d.storyExact && SHEET_PICK_ON && !!d.sheet?.frameOverTime && d.sheet.cycles !== undefined && d.sheet.cycles !== 1 && d.sheet.frameOverTime.some((k) => k.v !== d.sheet?.frameOverTime?.[0].v);

const NO_PICK: SheetPick = [0, 0, 0];

/** Unity's texture sheet value of a particle, in [0, 1) over the whole sheet, in single precision. A frame curve is read at `frac(cycles x life)`; a constant frame is multiplied by the cycles only on a whole sheet beside a constant start frame, and a frame between two constants never is. A Custom row goes through `floor(rows x (span x row))`, which lands a row lower where the span rounds under `1 / rows`. `pick` holds the particle's frame draw, start draw and random row. The cell is the whole part of the value times the cell count, held on the sheet. */
export function sheetLane(s: NonNullable<IParticleSystemData["sheet"]>, pick: SheetPick, pct: number | undefined): number {
    const f = Math.fround;
    const frac = (v: number): number => f(v - Math.floor(v));
    const fot = s.frameOverTime ?? [];
    const [lo, start, cyc] = [s.frameMin, s.startFrame, f(s.cycles ?? 1)];
    let frame: number;
    if (fot[0]?.k) {
        const t = frac(f(cyc * Math.max(pctLife(pct), 0)));
        frame = f(lo ? sampleBetween(lo, fot, t, pick[0]) : sampleCurve(fot, t));
    } else if (lo) frame = f(f(lo[0].v) + f(f(pick[0]) * f(f(fot[0].v) - f(lo[0].v))));
    else frame = s.row === undefined && (!start || start.mode === "const") ? f(f(fot[0].v) * cyc) : f(fot[0].v);
    const first = !start ? 0 : start.mode === "const" ? f(start.v) : start.mode === "range" ? f(f(start.min) + f(f(pick[1]) * f(f(start.max) - f(start.min)))) : f(sampleScalar(start, pick[1], 0));
    const at = frac(f(first + frame));
    if (s.row === undefined) return at;
    const span = f(f(1 / f(s.tilesX * s.tilesY)) * f(s.tilesX));
    const row = s.row === "random" ? pick[2] : Math.floor(f(f(s.tilesY) * f(span * Math.min(Math.max(s.row, 0), s.tilesY - 1))));
    const base = f(span * row);
    return f(base + f(f(f(span + base) - base) * at));
}

export function bakeLane(s: NonNullable<IParticleSystemData["sheet"]>, pick: SheetPick): number | null {
    const f = Math.fround;
    const fot = s.frameOverTime ?? [];
    const start = s.startFrame;
    const row = s.bakeCells === true && s.row === "random";
    if ((s.row !== undefined && !row) || !fot.length || fot[0].k) return null;
    const mix = (lo: number, hi: number, t: number): number => f(f(lo) + f(f(Math.min(Math.max(t, 0), 1)) * f(f(hi) - f(lo))));
    const frame = s.frameMin ? mix(s.frameMin[0].v, fot[0].v, pick[0]) : f(fot[0].v);
    const first = !start ? 0 : start.mode === "const" ? f(start.v) : start.mode === "range" ? mix(start.min, start.max, pick[1]) : null;
    if (first === null) return null;
    const v = f(first + f(frame * Math.trunc(s.cycles ?? 1)));
    const at = f(v - Math.trunc(v));
    if (!row) return at;
    const iy = f(1 / s.tilesY);
    const base = f(iy * Math.floor(f(f(pick[2]) * s.tilesY)));
    return f(base + f((at < 0 ? 0 : Math.min(at, 1)) * f(f(iy + base) - base)));
}

const floor32 = (x: number): number => (x === Number.POSITIVE_INFINITY ? -(2 ** 31) : Number.isNaN(x) ? 0 : Math.max(-(2 ** 31), Math.min(2 ** 31 - 1, Math.floor(x))));

/** The bake's texcoords for a UI particle's frame index, Unity's (u, v) at the quad's four corners in order, in single precision. The cell comes from the index and its row from the index over the columns, neither held on the sheet. */
export function bakeCellUV(tilesX: number, tilesY: number, index: number): number[] {
    const f = Math.fround;
    const [us, vs] = [f(1 / tilesX), f(1 / tilesY)];
    const row = floor32(f(us * index));
    const u0 = f(us * f((floor32(index) - row * tilesX) | 0));
    const vb = f(f(1 - vs) - f(vs * f(row)));
    const vt = f(vs + vb);
    const u1 = f(us + u0);
    return [u0, vt, u1, vt, u1, vb, u0, vb];
}

function bakeTexture(cell: PIXI.Texture, uv: readonly number[]): PIXI.Texture & { bakeUV: Float32Array } {
    const t = new PIXI.Texture(cell.baseTexture, cell.frame.clone());
    const topDown = new Float32Array(uv.map((v, i) => (i & 1 ? 1 - v : v)));
    const own = t.updateUvs.bind(t);
    t.updateUvs = () => {
        own();
        t._uvs.uvsFloat32.set(topDown);
    };
    t.updateUvs();
    return Object.assign(t, { bakeUV: new Float32Array(uv) });
}

const sheetValue = (d: IParticleSystemData, s: NonNullable<IParticleSystemData["sheet"]>, pick: SheetPick, pct: number | undefined): number => (d.uiNode === undefined ? null : bakeLane(s, pick)) ?? sheetLane(s, pick, pct);

export const sheetCell = (s: { tilesX: number; tilesY: number }, lane: number): number => Math.min(s.tilesX * s.tilesY - 1, Math.floor(Math.fround(Math.fround(s.tilesX * s.tilesY) * lane)));

const flipPicked = (d: IParticleSystemData): number | undefined => (d.flip ? (Math.random() < d.flip[0] ? 1 : 0) | (Math.random() < d.flip[1] ? 2 : 0) : undefined);
const customPicked = (d: IParticleSystemData): number[] | undefined => d.customData?.map((m) => (m && (m.mode === "range" || m.mode === "rangeCurve") ? Math.random() : 0));

/** A burst's counts as Unity draws them at each firing: a part fires on its probability, with a whole count between its two ends, each as likely; a part that is not `live` draws nothing. */
const burstDraw = (draws: number[][], live?: boolean[] | null): number[] =>
    draws.map(([lo, hi, chance], i) => {
        if (live && !live[i]) return 0;
        const from = Math.trunc(lo);
        return chance >= 1 || Math.random() < chance ? from + Math.min(Math.trunc(hi) - from, Math.floor(Math.random() * (Math.trunc(hi) + 1 - from))) : 0;
    });

/** Unity fires a burst at most once in a step: a repeat whose burst already fired in this step is dropped. */
const burstOnce = (src: number[], fired: Set<number>, fire?: boolean[] | null): boolean[] => src.map((s) => (!fire || fire[s]) && !fired.has(s) && !!fired.add(s));
const STORY_FIXED_STEP = Math.fround(0.0333333);
/** Unity pre-rolls a looping system for `sec` in fixed steps, a second or a fifth of a second at a go while more than ten or five seconds are owed; what is left over is stepped with the first frame. The time owed is `sec` over the simulation speed and times it again, each in single precision. */
export const storyWarmSteps = (sec: number, duration: number, speed = 1): { steps: number[]; owed: number[]; left: number } => {
    const steps: number[] = [];
    const owed: number[] = [];
    let left = Math.fround(Math.fround(Math.fround(sec) / Math.max(Math.fround(speed), Math.fround(0.001))) * Math.fround(speed));
    let step = STORY_FIXED_STEP;
    while (left >= step) {
        const coarse = left > 10 ? 1 : left > 5 ? Math.fround(0.2) : 0;
        step = coarse ? (step > coarse ? step : Math.fround(Math.min(duration, coarse))) : Math.min(left, STORY_FIXED_STEP);
        steps.push(step);
        owed.push(left);
        left = Math.fround(left - step);
    }
    return { steps, owed, left };
};
const storyWarmStart = (sec: number, duration: number): number => (Math.ceil(sec / duration) * duration - sec) % duration;
/** `speed` per second on the offset's x and y; `fract` wraps it to [0, 1); `keep` starts from the material's own offset, else from 0; `stopAfter` is the tween time of a tween that does not repeat. */
export interface IUvScroll {
    speed: [number, number];
    fract: boolean;
    keep: boolean;
    stopAfter?: number | null;
    /** The material is the scene's one managed copy, whose offset `at` carries from one showing to the next. */
    shared?: boolean;
    at?: { z: number; w: number } | null;
}
export interface IUvScrollState {
    z: number;
    w: number;
    elapsed: number;
    frames: number;
}
export function uvScrollStart(s: IUvScroll, st: readonly number[]): IUvScrollState {
    const f = Math.fround;
    return { z: s.keep ? f(st[2] ?? 0) : 0, w: s.keep ? f(st[3] ?? 0) : 0, elapsed: 0, frames: 0 };
}
/** One stage frame of the behaviour in single precision: the effect's first frame draws the offset its wake left, each later frame adds 2 dt speed once. */
export function uvScrollFrame(s: IUvScroll, at: IUvScrollState, dt: number): void {
    const f = Math.fround;
    at.frames += 1;
    if (at.frames === 1) return;
    const step = f(dt);
    if (s.stopAfter != null) {
        if (at.elapsed > f(s.stopAfter)) return;
        at.elapsed = f(step + at.elapsed);
    }
    const sx = f(s.speed[0]);
    const sy = f(s.speed[1]);
    if (sx === 0 && sy === 0) return;
    let z = f(f(f(step * sx) * 2) + at.z);
    let w = f(f(f(step * sy) * 2) + at.w);
    if (s.fract) {
        z = f(z - Math.floor(z));
        w = f(w - Math.floor(w));
    }
    at.z = z;
    at.w = w;
}
export const storyCulls = (d: IParticleSystemData): boolean => !!d.storyExact && d.renderMode === "mesh" && (d.cull === 1 || d.cull === 2);

/** Story: Unity's Cull Front (1) or Back (2) on a mesh head, whose front face runs clockwise on the picture. GL takes the winding in its window, which is the picture under a projection that flips y and its mirror under one that does not (a render texture), so the front face is chosen at each draw. */
export function cullSide(m: PIXI.DisplayObject & { state: PIXI.State }, cull: number): void {
    type Drawn = { _render(r: PIXI.Renderer): void };
    const own = m as unknown as Drawn;
    const draw = own._render.bind(m);
    m.state.culling = true;
    own._render = (r) => {
        m.state.clockwiseFrontFace = r.projection.projectionMatrix.d < 0 === (cull === 2);
        draw(r);
    };
}

/** Story: a Local system Unity culls by its renderer's box under Pause, PauseAndCatchup or (`box` only) a looping Automatic; `pause` when it comes back without catching up; `life` the start lifetime scalar a one-shot is judged by when it comes back. The live particles' box grows by `grow` (by the pivot, then by 0.71 x size, in the system's units), a stretched one by each particle's velocity tail (`stretch`: velocity scale, length scale); a procedural system's static `box` (min xyz, max xyz) sits in its own `frame` (px per unit) at `at`. `align`: View, World or Facing alignment, whose scene box evens out the system's `scale` (own or lossy, world units). */
export interface IStoryCulling {
    pause: boolean;
    grow?: [number, number];
    life: number;
    stretch?: [number, number] | null;
    box?: number[] | null;
    frame?: number[] | null;
    at?: number[] | null;
    align?: boolean;
    scale?: number[] | null;
    anim?: ICullAnim | null;
}
/** What a stretched box's tail reads under a Noise module: the last step's animated velocity (Velocity over Lifetime from zero, `speed` its modifier, then the noise push) and the start size in the system's units, `seed` the system seed the noise field's offset draws from (none: one draw a play). */
interface ICullAnim {
    seed?: number | null;
    velocity: LaneVelocity | null;
    speed: number;
    noise: LaneNoise;
    size: LaneCurve;
}
interface ICullNoise {
    scroll: number;
    off: number[];
}
interface ICullClock {
    first: boolean;
    opened: boolean;
    seen: boolean;
    culled: boolean;
    stopped: boolean;
    gap: number;
    box: number[][] | null;
}
type Cullable = Emitter | RamEmitter;
type CullPoint = { x: number; y: number; z?: number; v?: readonly number[]; a?: readonly number[]; size?: number; unitSize?: number; u?: readonly number[]; w?: readonly number[] };
/** The story camera's six culling planes at the reference screen, `[x, y, z, distance]` in world units. */
export const CULL_PLANES: readonly number[][] = [
    [1, 0, 0, 6.4],
    [-1, 0, 0, 6.4],
    [0, 1, 0, 3.6],
    [0, -1, 0, 3.6],
    [-0, -0, 1, 9.7],
    [0, 0, -1, 990],
].map((p) => p.map(Math.fround));
/** Whether the scene culler lists a world box `(centre, extent)`: no plane has it wholly behind, each sum in the engine's order and precision. */
export function cullListed(c: readonly number[], e: readonly number[]): boolean {
    const f = Math.fround;
    return CULL_PLANES.every(([x, y, z, w]) => {
        const reach = f(f(f(Math.abs(x) * e[0]) + f(Math.abs(y) * e[1])) + f(Math.abs(z) * e[2]));
        const at = f(f(f(f(x * c[0]) + w) + f(y * c[1])) + f(z * c[2]));
        return !(f(reach + at) < 0);
    });
}
/** The box Unity grows from a Local system's live particles, `[min, max]` in its units: each particle through `inv` about the system's origin (and with `tail`, velocity scale, length scale and px per unit, a stretched particle's tail too), grown by the pivot then by size; a 1e-5 point at the origin when none live. */
export function cullLocalBox(pts: readonly CullPoint[], inv: readonly number[], origin: readonly number[], grow: readonly number[], tail?: readonly number[] | null): number[][] {
    const f = Math.fround;
    if (!pts.length) return [[-1e-5, -1e-5, -1e-5].map(f), [1e-5, 1e-5, 1e-5].map(f)];
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    const take = (q: readonly number[]) => {
        for (let i = 0; i < 3; i++) {
            const v = f(q[i]);
            if (v < lo[i]) lo[i] = v;
            if (v > hi[i]) hi[i] = v;
        }
    };
    for (const p of pts) {
        const q = p.u ? p.u.map(f) : mul3(inv as number[], [p.x - origin[0], p.y - origin[1], (p.z ?? 0) - origin[2]]).map(f);
        take(q);
        if (tail) {
            const v = p.w ? p.w.map(f) : mul3(inv as number[], [...(p.v ?? [0, 0, 0])]).map(f);
            take(cullTail(q, p.a ? v.map((x, i) => f(x + (p.a as readonly number[])[i])) : v, p.unitSize ?? f((p.size ?? 0) / tail[2]), tail[0], tail[1]));
        }
    }
    const [gp, g] = grow.map(f);
    return [lo.map((v) => f(f(v - gp) - g)), hi.map((v) => f(f(v + gp) + g))];
}
/** A stretched particle's tail in its system's units, Unity's bounds law in single precision: back from `p` along its velocity `v` by `velocityScale + size x lengthScale / |v|`, the inverse length the table estimate refined twice, none for a squared speed of 1e-30 or less. */
export function cullTail(p: readonly number[], v: readonly number[], size: number, velocityScale: number, lengthScale: number): number[] {
    const f = Math.fround;
    const sq = f(f(v[0] * v[0]) + f(f(v[1] * v[1]) + f(v[2] * v[2])));
    const r = f(1e-30) >= sq ? 0 : unityRsqrt(sq, 2);
    const k = f(f(velocityScale) + f(f(size) * f(f(lengthScale) * r)));
    return p.map((c, i) => f(c - f(v[i] * k)));
}
/** A local box through the system's frame (`lin` about `origin`, the container's y-up px), the container's matrix to the effect canvas and the canvas at the reference screen (scale 0.01, z 90): world `[centre, extent]`; `align` scales each column by the largest of the system's scales over its own before the extent, as the scene box does for View, World and Facing alignment: the frame's `scale`, or the columns' lengths without one. */
export function cullWorldBox(box: readonly number[][], lin: readonly number[], origin: readonly number[], m: { a: number; b: number; c: number; d: number; tx: number; ty: number }, align = false, scale?: readonly number[] | null): number[][] {
    const f = Math.fround;
    const s = f(0.01);
    const c = [0, 1, 2].map((i) => f(f(box[0][i] + box[1][i]) * 0.5));
    const e = [0, 1, 2].map((i) => f(f(box[1][i] - box[0][i]) * 0.5));
    const at = mul3(lin as number[], c).map((v, i) => v + origin[i]);
    const r = [
        [s * m.a, -s * m.c, 0],
        [-s * m.b, s * m.d, 0],
        [0, 0, s],
    ];
    const t = [s * m.tx, -s * m.ty, 90];
    const w = r.map((row) => [0, 1, 2].map((j) => row[0] * lin[j] + row[1] * lin[3 + j] + row[2] * lin[6 + j]));
    const sc = [0, 1, 2].map((j) => f(scale ? scale[j] : Math.hypot(w[0][j], w[1][j], w[2][j])));
    const top = Math.max(...sc.map(Math.abs));
    const k = sc.map((v) => (align && Math.abs(v) > f(1e-9) ? f(top / v) : 1));
    return [r.map((row, i) => f(row[0] * at[0] + row[1] * at[1] + row[2] * at[2] + t[i])), w.map((row) => f(Math.abs(row[0] * k[0]) * e[0] + Math.abs(row[1] * k[1]) * e[1] + Math.abs(row[2] * k[2]) * e[2]))];
}
/** The same box through the transform words the engine writes for the system's chain, every product and sum in single precision, column j of `l2w` at 3j: the words' `pos` is the system's world place; without it (the exported words carry none) the place is the container's, formed in single precision too. */
export function cullWorldBoxWords(box: readonly number[][], words: { l2w: readonly number[]; pos?: readonly number[]; scale?: readonly number[] }, origin: readonly number[], m: { a: number; b: number; c: number; d: number; tx: number; ty: number } | null, align = false, scale?: readonly number[] | null): number[][] {
    const f = Math.fround;
    const c = [0, 1, 2].map((i) => f(f(box[0][i] + box[1][i]) * 0.5));
    const e = [0, 1, 2].map((i) => f(f(box[1][i] - box[0][i]) * 0.5));
    const w = [0, 1, 2].map((i) => [0, 1, 2].map((j) => f(words.l2w[3 * j + i])));
    const sc = [0, 1, 2].map((j) => f(scale ? scale[j] : words.scale ? words.scale[j] : Math.hypot(w[0][j], w[1][j], w[2][j])));
    const top = Math.max(...sc.map(Math.abs));
    const k = sc.map((v) => (align && Math.abs(v) > f(1e-9) ? f(top / v) : 1));
    const place = words.pos ? words.pos.map(f) : cullPlace3(origin, m as NonNullable<typeof m>);
    const centre = w.map((row, i) => f(f(f(f(row[0] * c[0]) + f(row[1] * c[1])) + f(row[2] * c[2])) + place[i]));
    const extent = w.map((row) => f(f(f(Math.abs(f(row[0] * k[0])) * e[0]) + f(Math.abs(f(row[1] * k[1])) * e[1])) + f(Math.abs(f(row[2] * k[2])) * e[2])));
    return [centre, extent];
}
/** The container's place for a system origin in px, y up: the chain's matrix to the effect canvas at the reference screen (scale 0.01, z 90), in single precision. */
function cullPlace3(origin: readonly number[], m: { a: number; b: number; c: number; d: number; tx: number; ty: number }): number[] {
    const f = Math.fround;
    const s = f(0.01);
    return [f(f(f(f(s * m.a) * origin[0]) + f(f(-s * m.c) * origin[1])) + f(s * m.tx)), f(f(f(f(-s * m.b) * origin[0]) + f(f(s * m.d) * origin[1])) + f(-s * m.ty)), f(f(s * origin[2]) + 90)];
}
function cullFrame(c: PIXI.Container): PIXI.Matrix | null {
    const m = new PIXI.Matrix();
    let at: PIXI.Container | null = c;
    for (; at && !(at as { storyView?: unknown }).storyView; at = at.parent) {
        at.transform.updateLocalTransform();
        m.prepend(at.transform.localTransform);
    }
    return at && (at as { storyView?: unknown }).storyView === true ? m : null;
}
const cullData = (e: Cullable): IParticleSystemData => (e as unknown as { data: IParticleSystemData }).data;
const cullOrigin = (d: IParticleSystemData): number[] => [d.pos[0], d.pos[1], d.depth?.z ?? 0];
const cullLin = (d: IParticleSystemData, cu: IStoryCulling): number[] | null => (cu.box ? (cu.frame ?? null) : (d.spawn3?.lin ?? null));
const cullAt = (d: IParticleSystemData, cu: IStoryCulling): number[] => (cu.box && cu.at ? cu.at : cullOrigin(d));
function cullClock(e: Cullable): ICullClock {
    const o = e as unknown as { cullClock?: ICullClock };
    o.cullClock ??= { first: true, opened: false, seen: false, culled: false, stopped: false, gap: 0, box: null };
    return o.cullClock;
}
function cullLive(e: Cullable, stretched: boolean): CullPoint[] {
    const o = e as unknown as { pool?: IParticle[]; particles?: IRamParticle[]; volWorld?: { x: number; y: number } | null };
    const live: (IParticle | IRamParticle)[] = o.particles ?? (o.pool ?? []).filter((p) => p.sprite.visible);
    const law = cullData(e).depth?.law;
    const stored = (p: IParticle | IRamParticle): Pick<CullPoint, "u"> => (law && !law.wide?.world && p.nzBody ? { u: p.nzBody.p } : {});
    if (!stretched) return law ? live.map((p) => ({ x: p.x, y: p.y, z: p.z, ...stored(p) })) : live;
    if (cullData(e).culling?.anim && !o.particles) {
        const own = cullLawBox(cullData(e));
        return (live as IParticle[]).map((p) => (own && p.nzBody ? { x: p.x, y: p.y, z: p.z, u: p.nzBody.p, w: p.nzBody.v, a: p.nzBody.a, size: p.size, unitSize: p.cullSize } : { x: p.x, y: p.y, z: p.z, v: [p.vx, p.vy, p.vz ?? 0], a: p.cullAnim ?? [0, 0, 0], size: p.size, unitSize: p.cullSize, ...stored(p) }));
    }
    const vw = o.volWorld;
    return live.map((p) => ({ x: p.x, y: p.y, z: p.z, v: [p.vx + (p.volX ?? vw?.x ?? 0), p.vy + (p.volY ?? vw?.y ?? 0), (p.vz ?? 0) + (p.volZ ?? 0)], size: p.size, ...stored(p) }));
}
function cullShown(e: Cullable, lin: readonly number[], origin: readonly number[], box: readonly number[][], cu: IStoryCulling): boolean {
    const m = cullFrame(e.container);
    const d = cullData(e);
    const words = d.storyWords ?? d.depth?.law?.wide?.words ?? null;
    if (words && words.l2w.length >= 9 && (words.pos || m)) {
        const [c, x] = cullWorldBoxWords(box, words, origin, m, !!cu.align, cu.scale);
        return cullListed(c, x);
    }
    if (!m) return true;
    const [c, x] = cullWorldBox(box, lin, origin, m, !!cu.align, cu.scale);
    return cullListed(c, x);
}
export const cullLawBox = (d: IParticleSystemData): boolean => !!d.depth?.law && !d.depth.law.wide?.world;
/** A particle of a stretched box under a Noise module at birth: its seed word, which also draws Velocity over Lifetime's axes for its drawn motion, and its start size from the size draw. */
function cullBorn(a: ICullAnim, p: IParticle, sizeRand: number, law: boolean): void {
    p.cullSize = laneCurve(a.size, 0, laneDraw(sizeRand));
    if (law) return;
    p.cullSeed = Math.floor(Math.random() * 4294967296) >>> 0;
    p.cullAnim = [0, 0, 0];
    const dr = p.dr;
    if (a.velocity && dr)
        seedDraws((p.cullSeed + VELOCITY_DRAW) >>> 0, 3).forEach((r, i) => {
            dr[3 + i] = r;
        });
}
function cullAnimOf(d: IParticleSystemData, a: ICullAnim, k: ICullNoise, inv: readonly number[], p: IParticle, pct: number, dt: number): number[] {
    const o = cullOrigin(d);
    const q = mul3(inv as number[], [p.x - o[0], p.y - o[1], (p.z ?? 0) - o[2]]).map(Math.fround);
    return laneAnim(a.velocity, a.speed, a.noise, q, p.cullSeed ?? 0, pct, dt, k.off, k.scroll);
}
/** A culled system's transform still moves with its node: its container follows the bone without a step. */
function cullPlace(e: Cullable, findBone?: FindBone, restBone?: RestBone, restAtt?: RestAttachment): void {
    const d = cullData(e);
    const o = e as unknown as { boneAnchor: IBoneAnchor; follow?: IFollow; cineTime: number };
    driftWithBone(e.container, d.boneChain, d.pos, d.simulationSpace, findBone, o.boneAnchor, restBone, o.follow, d.scaleCurve ? d : undefined, o.cineTime, restAtt);
}
function cullReplay(e: Cullable): void {
    const m = (e as unknown as { move?: IEmitterMove }).move;
    if (m) m.at = undefined;
}
/** After a frame's step, the scene culler's test of the system's renderer box. Every system that can cull is culled at the end of its first frame, Unity's visible bit still clear, and unculled at once (Play, so the next frame takes no emitter velocity) when that frame lists it; one never listed since it was made is culled from that moment, so no time is lost. */
function cullSeen(e: Cullable, dt: number): void {
    const d = cullData(e);
    const cu = d.storyExact ? d.culling : null;
    const lin = cu ? cullLin(d, cu) : null;
    if (!cu || !lin || !(dt > 0)) return;
    const k = cullClock(e);
    k.box = cu.box ? [cu.box.slice(0, 3), cu.box.slice(3, 6)] : cullLocalBox(cullLive(e, !!cu.stretch), inv3(lin), cullOrigin(d), cu.grow ?? [0, 0], cu.stretch ? [cu.stretch[0], cu.stretch[1], d.stretch?.unit ?? d.spawn3?.unit ?? 100] : null);
    k.seen = cullShown(e, lin, cullAt(d, cu), k.box, cu);
    if (k.opened) return;
    k.opened = true;
    if (k.seen) cullReplay(e);
    else {
        k.culled = true;
        k.gap = 0;
    }
}
/** Unity's return of a culled system: a one-shot whose time ran out meanwhile is cleared and stopped; PauseAndCatchup simulates the time it missed (modulo the duration when looping) in the pre-roll's steps, the remainder owed to the next frame; Pause only resumes. */
function cullBack(e: Cullable, d: IParticleSystemData, cu: IStoryCulling, k: ICullClock, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): void {
    const time = (e as unknown as { time: number }).time;
    if (!d.looping && k.gap + time > d.duration + cu.life) {
        const o = e as unknown as { clearLive?: () => void; particles?: IRamParticle[] };
        if (o.particles) o.particles.length = 0;
        else o.clearLive?.call(e);
        e.container.renderable = false;
        k.stopped = true;
        return;
    }
    const f = Math.fround;
    const t = d.looping ? f(f(k.gap) % f(d.duration)) : f(k.gap);
    if (cu.pause || !(t > 0)) return;
    const pace = simSpeedOf(d);
    const warm = storyWarmSteps(t, d.duration, pace);
    const law = e as unknown as { lawPiece?: number };
    e.once = !!d.trail?.joints;
    for (const [i, h] of warm.steps.entries()) {
        e.owes = warm.owed[i];
        if (d.emitLaw) law.lawPiece = h;
        e.update(h / pace, findBone, restBone, displayBox, restAtt);
        if (e.kids) e.driveKids(h / pace, true, findBone, restBone, displayBox, restAtt);
    }
    if (d.emitLaw) law.lawPiece = undefined;
    e.owes = undefined;
    e.once = false;
    e.owed = warm.left;
}
/** Before a frame's step, Unity's cull of a system whose renderer the last frame's cull did not list (never on the frame it is made): no step while culled, its frozen box retested each frame; listed again, it comes back by its mode. `true` when the frame does not step the system. */
function cullHeld(e: Cullable, dt: number, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): boolean {
    const d = cullData(e);
    const cu = d.storyExact ? d.culling : null;
    const lin = cu ? cullLin(d, cu) : null;
    if (!cu || !lin || !(dt > 0)) return false;
    const k = cullClock(e);
    if (k.stopped) return true;
    if (k.first) {
        k.first = false;
        return false;
    }
    if (!k.culled) {
        if (k.seen) return false;
        k.culled = true;
        k.gap = 0;
    } else k.gap += dt;
    cullPlace(e, findBone, restBone, restAtt);
    if (!k.box || !cullShown(e, lin, cullAt(d, cu), k.box, cu)) return true;
    k.culled = false;
    k.seen = true;
    cullBack(e, d, cu, k, findBone, restBone, displayBox, restAtt);
    cullReplay(e);
    return true;
}
export function uiWarmClock(sec: number, duration: number): number {
    const f = Math.fround;
    const dur = f(duration);
    let start = f(-f(sec));
    if (start < 0) start = f(start + f(dur * f(Math.ceil(f(-start / dur)))));
    return f(start % dur);
}
/** The canvas renderer's first unskipped frame of a prewarm system: Simulate(dt + min(duration, 10)) on top of the pre-roll's leftover, cut as the frame loop cuts it without the fixed-step flag, in single precision. */
export function uiWarmSteps(left: number, dt: number, duration: number): number[] {
    const f = Math.fround;
    const t = f(f(dt) + Math.min(f(duration), 10));
    const step = t <= STORY_FIXED_STEP ? t : f(t / f(Math.ceil(f(t / STORY_FIXED_STEP))));
    const steps: number[] = [];
    for (let owed = f(f(left) + t); owed >= LANE_FLOOR; owed = f(owed - steps[steps.length - 1])) steps.push(owed < step ? owed : step);
    return steps;
}
const startDelay = (d: IParticleSystemData): number => (d.delayMin === undefined ? (d.delay ?? 0) : d.delayMin + ((d.delay ?? 0) - d.delayMin) * Math.random());
/** The activator's wait on the reader's clock, and the start delay Play draws: its constant, or its two constants on one 23-bit draw. */
function lawDelay(d: IParticleSystemData, e: number[]): [number, number] {
    const wait = e.length > 1 ? laneMinMax({ mode: "range", min: e[0], max: e[1] }, laneDraw(Math.random())) : Math.fround(e[0]);
    return [(d.delay ?? 0) - Math.max(...e) / simSpeedOf(d), wait];
}
const subBurst = (d: IParticleSystemData): number => {
    const bursts = d.emission?.bursts ?? [];
    if (!bursts.some((b) => b.draws)) return bursts.reduce((a, b) => a + b.count, 0) || 1;
    return bursts.reduce((a, b) => a + (b.draws ? burstDraw(b.draws).reduce((x, y) => x + y, 0) : b.count), 0);
};

interface ISubBirth {
    x: number;
    y: number;
    z: number | null;
    v: number[];
    step: number;
    t: number;
    ev?: number[];
    at?: IKidAt;
}
interface IStoryKid {
    e: Emitter | RamEmitter;
    d: IParticleSystemData;
    prob: number;
    lead: boolean;
}
interface IKidClock {
    luck: number;
    wait: number;
    acc: number[];
}
const kidClock = (): IKidClock => ({ luck: Math.random(), wait: Math.random(), acc: [] });
const cross3 = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Unity seats a sub-emitter's births in a frame that looks along the parent particle's velocity, its up leaning from the child's Z to its Y as the velocity nears that Z; a particle at rest leaves the frame unturned. The child's scale stays on the columns. */
function kidFrame(lin: number[], v: number[], unit: number): number[] {
    const col = (j: number): number[] => [lin[j], lin[3 + j], lin[6 + j]];
    const len = [0, 1, 2].map((j) => Math.hypot(...col(j)));
    const speed = Math.hypot(v[0], v[1], v[2]);
    let axes = [[1, 0, 0], [0, 1, 0], AXIS_Z];
    if (speed > 1e-5 * unit) {
        const f = v.map((q) => q / speed);
        const [up, on] = [unit3(col(1), [0, 1, 0]), unit3(col(2), AXIS_Z)];
        const lean = Math.abs(f[0] * on[0] + f[1] * on[1] + f[2] * on[2]);
        const side = cross3(
            up.map((q, i) => q * lean + on[i] * (1 - lean)),
            f,
        );
        const far = Math.hypot(side[0], side[1], side[2]);
        if (far > 1e-6) {
            const x = side.map((q) => q / far);
            axes = [x, cross3(f, x), f];
        }
    }
    return [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => axes[c][r] * len[c]));
}

/** Unity's Birth sub-emitter: the child's own emission runs on each parent particle's clock, counted from the child's start delay after that particle's birth, and each birth stands back along the particle's path by its share of the step, which it is then stepped for. One draw per particle settles the emit probability of every child, another every delay. */
function storyBear(kids: IStoryKid[], from: PIXI.Container, c: IKidClock, age: number, at: (number | null)[], v: number[], h: number, life: number, owed: number, pct?: number, inv?: number, word?: number[], spot?: number[], local?: number[]): void {
    for (const [i, k] of kids.entries()) {
        const d = k.d;
        if (d.emitLaw && pct !== undefined && inv) {
            kidBear(k, i, from, c, pct, inv, at, v, h, owed, word, spot, local);
            continue;
        }
        const now = age - (d.delayMin === undefined ? (d.delay ?? 0) : d.delayMin + ((d.delay ?? 0) - d.delayMin) * c.wait);
        if (c.luck > k.prob || now < 0 || (!d.looping && now >= d.duration)) continue;
        const then = Math.max(0, now - h);
        const shares: number[] = [];
        if (d.subTally) {
            const turns = now * (d.subTally[0] + Math.hypot(v[0], v[1], v[2]) * d.subTally[1]);
            c.acc[i] = turns - Math.floor(turns);
        }
        const run = (amount: number): void => {
            const sum = (c.acc[i] ?? 0) + amount;
            const n = Math.floor(sum);
            c.acc[i] = sum - n;
            for (let j = 0; j < n; j++) shares.push(Math.min(1, Math.max(1e-6, (amount < 1e-4 ? 1 : 1 / amount) * (sum - n + j))));
        };
        if (d.rateOverDistance) run(sampleScalar(d.rateOverDistance, 0.5, d.duration > 0 ? Math.min(1, now / d.duration) : 0) * Math.hypot(v[0], v[1], v[2]) * h);
        run(emissionRate(d, d.emission?.rate ? sampleScalar(d.emission.rate, 0.5, 0) : 0, now, true) * (now - then));
        for (const b of d.emission?.bursts ?? []) {
            if (b.t < then || b.t >= now) continue;
            const n = b.draws ? burstDraw(b.draws).reduce((x, y) => x + y, 0) : b.count;
            for (let j = 0; j < n; j++) shares.push(1e-6);
        }
        if (!shares.length || (d.subLife !== undefined && owed >= d.subLife)) continue;
        kidPlace(k, from, at, v, shares, h, now / life, false);
    }
}

/** The start routine's (0x7e5650) step back of a World newborn along the emitter velocity `ev`, per lane `fl(fl(fl(h / speed) x fl(0 + share)) x ev)`. */
export function kidBack(ev: readonly number[], h: number, share: number, pace: number): number[] {
    const f = Math.fround;
    const k = f(f(f(h) / f(pace)) * f(0 + f(share)));
    return ev.map((q) => f(k * f(q)));
}

/** Each share's birth, stood back along the parent's path. With the command word `word` under unturned containers the kid takes it as `ev`, and with the record's place word `spot` also that place and {@link kidBack}. */
function kidPlace(k: IStoryKid, from: PIXI.Container, at: (number | null)[], v: number[], shares: readonly number[], h: number, t: number, exact: boolean, word?: number[], spot?: number[]): void {
    const f = Math.fround;
    from.transform.updateLocalTransform();
    k.e.container.transform.updateLocalTransform();
    const m = k.e.container.transform.localTransform.clone().invert().append(from.transform.localTransform);
    const pace = simSpeedOf(k.d);
    const ev = word && m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 ? word : undefined;
    for (const s of shares) {
        const [x, y] = [(at[0] ?? 0) - (v[0] * h * s) / pace, (at[1] ?? 0) - (v[1] * h * s) / pace];
        const b: ISubBirth = {
            x: m.a * x - m.c * y + m.tx,
            y: -(m.b * x - m.d * y + m.ty),
            z: at[2] === null ? null : at[2] - (v[2] * h * s) / pace,
            v: [m.a * v[0] - m.c * v[1], -(m.b * v[0] - m.d * v[1]), v[2]],
            step: exact ? f(h * s) : h * s,
            t,
        };
        if (ev) b.ev = ev;
        if (ev && spot && exact) b.at = { at: spot, back: kidBack(ev, h, s, pace), from: [b.x, b.y, b.z ?? 0] };
        k.e.bear(b);
    }
}

export interface IKidPass {
    ncl: number;
    nprev: number;
    clock: number;
    prev: number;
    span: number;
    dist: [number, number, number] | null;
    time: [number, number, number, number];
    acc: number;
}

const KID_TOP = 3.4028234663852886e38;
const KID_PCT = Math.fround(0.01);
const frac32 = (x: number): number => Math.fround(x - Math.trunc(x));
const mag32 = (v: readonly number[]): number => {
    const f = Math.fround;
    return f(Math.sqrt(f(f(f(v[0] * v[0]) + f(v[1] * v[1])) + f(v[2] * v[2]))));
};

/** One parent particle's pass over one Birth child as Unity's sub-emitter module takes it, in single precision: the child's clock is the particle's age percent less the delay, it emits while that lies in the particle's life and the child's duration, over distance at `speed` (world units per second: the particle's own, then in the world) and over time on the clock's span; a child past the parent's second link rebuilds its remainder from the clock. Null while the child does not emit. */
export function kidPass(d: IParticleSystemData, pct: number, inv: number, dt: number, delay: number, acc: number, speed: readonly number[], fired: (from: number, to: number) => number): IKidPass | null {
    const f = Math.fround;
    const dur = d.looping ? KID_TOP : f(d.duration);
    const lag = f(inv * delay);
    const ncl = f(f(pct * KID_PCT) - lag);
    const clock = f(ncl / inv);
    if (!(ncl >= 0 && ncl < 1 && clock < dur)) return null;
    const nprev = f(f(f(pct + f(inv * f(f(dt) * -100))) * KID_PCT) - lag);
    const prev = f(nprev / inv);
    const span = f(clock - prev);
    const unit = d.subUnit ?? 1;
    let left = d.subTally ? frac32(f(clock * f(f(d.subTally[0]) + f(speed[0] * f(d.subTally[1] * unit))))) : acc;
    const r = d.rateOverDistance;
    const keyed = r?.mode === "curve" ? r.curve[0]?.k : undefined;
    const rod = keyed ? f(keyed.s) : r?.mode === "const" ? f(r.v * unit) : 0;
    let dist: IKidPass["dist"] = null;
    if (rod > 0) {
        const at = keyed ? keysRaw(keyed, f(clock / dur)) : rod;
        const amount = f(f(Math.max(at, 0) * span) * speed[1]);
        const sum = f(left + amount);
        const n = Math.trunc(sum);
        left = f(sum - n);
        dist = [n, amount < LANE_FEW ? 1 : f(1 / amount), left];
    }
    const [p0, c0] = [Math.max(prev, 0), Math.max(clock, 0)];
    const rate = d.emission?.rate?.mode === "const" ? f(d.emission.rate.v) : 0;
    const amount = rate > 0 ? f(f(c0 - p0) * rate) : 0;
    const sum = f(amount + left);
    const n = Math.trunc(sum);
    left = f(sum - n);
    return { ncl, nprev, clock, prev, span, dist, time: [n + fired(p0, c0), n, amount < LANE_FEW ? 1 : f(1 / amount), left], acc: left };
}

export function kidFired(d: IParticleSystemData, from: number, to: number): number {
    const dur = d.looping ? KID_TOP : Math.fround(d.duration);
    const fire = d.emitRepeat ? d.emitRepeat.map((r) => repeatFires(from, to, dur, r)) : null;
    const once = new Set<number>();
    let n = 0;
    for (const b of d.emission?.bursts ?? []) {
        if (!(fire ? !!b.src?.some((s) => fire[s] && !once.has(s)) : Math.fround(b.t) >= from && Math.fround(b.t) < to)) continue;
        const live = b.src && fire ? burstOnce(b.src, once, fire) : null;
        const drawn = b.draws ? burstDraw(b.draws, live) : live ? (b.parts ?? [b.count]).map((c, j) => (live[j] ? c : 0)) : null;
        n += drawn ? drawn.reduce((x, y) => x + y, 0) : b.count;
    }
    return n;
}

export const kidDelay = (d: IParticleSystemData, word: number): number => (d.subDelay ? laneMinMax({ mode: "range", min: d.subDelay[0], max: d.subDelay[1] }, laneDraw(word)) : Math.fround(d.delay ?? 0));

/** The two speeds the Birth pass reads off a law parent particle's words: |velocity + animated velocity| in its own space (the remainder a later link rebuilds) and |command velocity| in the world (the distance count). */
export const kidSpeeds = (local: readonly number[], word: readonly number[]): [number, number] => [mag32(local), mag32(word)];

/** {@link kidPass} on a live parent particle: its probability and delay words, its remainder for the first two links, its speed in its own space and in the world, then the two emit commands with their spacing pairs. */
function kidBear(k: IStoryKid, i: number, from: PIXI.Container, c: IKidClock, pct: number, inv: number, at: (number | null)[], v: number[], dt: number, owed: number, word?: number[], spot?: number[], local?: number[]): void {
    const f = Math.fround;
    const d = k.d;
    if (!(f(k.prob) > 0) || laneDraw(c.luck) > f(k.prob)) return;
    const delay = kidDelay(d, c.wait);
    const unit = d.subUnit ?? 1;
    from.transform.updateLocalTransform();
    const m = from.transform.localTransform;
    const world = [m.a * v[0] - m.c * v[1], -(m.b * v[0] - m.d * v[1]), v[2]];
    const speeds = local && word ? kidSpeeds(local, word) : [mag32(v.map((q) => f(q / unit))), mag32(world.map((q) => f(q / unit)))];
    const pass = kidPass(d, pct, inv, dt, delay, c.acc[i] ?? 0, speeds, (lo, hi) => kidFired(d, lo, hi));
    if (!pass) return;
    if (!d.subTally) c.acc[i] = pass.acc;
    if (!pass.time[0] && !pass.dist?.[0]) return;
    if (d.subLife !== undefined && owed >= d.subLife) return;
    const share = (a: number, b: number, j: number): number => Math.min(1, Math.max(LANE_FLOOR, f(a * f(b + j))));
    const shares: number[] = [];
    if (pass.dist) for (let j = 0; j < pass.dist[0]; j++) shares.push(share(pass.dist[1], pass.dist[2], j));
    for (let j = 0; j < pass.time[0]; j++) shares.push(j < pass.time[1] ? share(pass.time[2], pass.time[3], j) : LANE_FLOOR);
    kidPlace(k, from, at, v, shares, pass.span, pass.ncl, true, word, spot);
}

const gravityRanged = (d: IParticleSystemData): boolean => !!d.gravityPerParticle && (d.gravity?.mode === "range" || d.gravity?.mode === "rangeCurve");
const noiseStrength = (n: INoise, p: { noiseRand?: number }, lf: number): [number, number] => {
    const x = n.strengthCurve ? sampleScalar(n.strengthCurve, p.noiseRand ?? 0.5, lf) : n.strength;
    return [x, n.strengthYCurve ? sampleScalar(n.strengthYCurve, p.noiseRand ?? 0.5, lf) : (n.strengthY ?? x)];
};

function cycleAt(d: IParticleSystemData, time: number): number {
    const cyc = time / (d.duration > 0 ? d.duration : 1);
    return d.looping ? cyc - Math.floor(cyc) : Math.min(1, Math.max(0, cyc));
}

const meshPick = (cum: number[] | null, n: number, r: number): number => {
    if (!cum || !(cum[n - 1] > 0)) return Math.min(n - 1, Math.floor(r * n));
    let i = 0;
    while (i < n - 1 && r * cum[n - 1] >= cum[i]) i++;
    return i;
};

/** Unity samples a two-constant multiplier once per particle at birth. */
const inheritK = (iv: { k: number; kMin?: number }): number => (iv.kMin === undefined ? iv.k : iv.kMin + (iv.k - iv.kMin) * Math.random());

/** Story: Force over Lifetime at the life a step starts from, each ranged axis at the particle's own draw. */
function storyForce(lo: IVolPoint[] | null, hi: IVolPoint[], t: number, r: readonly number[] | undefined): { x: number; y: number } {
    return lo ? axesBetween(lo, hi, t, r ?? AXIS_DRAWS) : sampleVolCurve(hi, t);
}

function volBetween(lo: { t: number; x: number; y: number }[], hi: { t: number; x: number; y: number }[], t: number, r: number): { x: number; y: number } {
    const a = sampleVolCurve(lo, t);
    const b = sampleVolCurve(hi, t);
    return { x: lerp(a.x, b.x, r), y: lerp(a.y, b.y, r) };
}

/** Unity mixes a ranged Velocity or Force over Lifetime axis by the particle's own draw for that axis, in single precision, then projects the three. */
export function axesBetween(lo: IVolPoint[], hi: IVolPoint[], t: number, r: readonly number[]): { x: number; y: number } {
    const [a, b] = [lo[0]?.k, hi[0]?.k];
    if (!a || !b) return volBetween(lo, hi, t, r[0] ?? 0);
    const f = Math.fround;
    const read = (q: IAxisKeys): number => ("c" in q ? f(q.c) : keysRaw(q, t));
    const v = b.ax.map((q, i) => {
        const low = read(a.ax[i]);
        return f(low + f(f(r[i] ?? 0) * f(read(q) - low)));
    });
    const row = (m: number[]): number => m[0] * v[0] + m[1] * v[1] + m[2] * v[2];
    return { x: row(b.b[0]), y: row(b.b[1]) };
}

const AXIS_DRAWS = [0, 0, 0];
const ranged = (s: MMScalar): boolean => s.mode === "range" || s.mode === "rangeCurve";

/** Story: Size over Lifetime per axis, from the x side before the renderer's size limit and the y side at birth: both sides under the limit (the larger meets it, both shrink alike), the y side before it, which a stretched quad's length takes, and the shrink. */
export function storySides(d: IParticleSystemData, x0: number, y1: number, lf: number, r: number | undefined, nz: number | undefined): [number, number, number, number] {
    const y0 = y1 * sampleScalar(d.sizeAxes?.y, r ?? 0, lf) * (nz ?? 1);
    const k = d.maxWorldSize ? Math.min(1, d.maxWorldSize / Math.max(Math.abs(x0), Math.abs(y0))) : 1;
    return [x0 * k, y0 * k, y0, k];
}

export function storyGrow(d: IParticleSystemData, lf: number, r: number | undefined): number {
    const hi = d.sizeOverLife ? sampleCurve(d.sizeOverLife, lf) : 1;
    return d.sizeOverLifeMin ? (d.sizeOverLife ? sampleBetween(d.sizeOverLifeMin, d.sizeOverLife, lf, r ?? 0) : lerp(sampleCurve(d.sizeOverLifeMin, lf), hi, r ?? 0)) : hi;
}

/** Every bone's REFERENCE-pose world matrix, keyed by bone name - captured once
 *  (the pose the authored particle positions were baked at). Used to pick the
 *  follow bone (nearest to the emitter's spawn point) and as the delta reference.
 *  See {@link driftWithBone}. */
export type RestBone = ReadonlyMap<string, PIXI.Matrix>;
/** Setup-pose CENTRE of each spine attachment, keyed by attachment name (skeleton world,
 *  Y-down - the same frame as {@link RestBone}). Used to hand a `BoneFollower` prop off from
 *  the ART rather than the bone ORIGIN; see {@link driftWithBone}. */
export type RestAttachment = ReadonlyMap<string, { x: number; y: number }>;

/** Linear-sample a `{t,x,y}` position curve into `[x,y]` at time `t`. */
function samplePosCurve(curve: { t: number; x: number; y: number }[], t: number): [number, number] {
    if (curve.length === 0) return [0, 0];
    if (t <= curve[0].t) return [curve[0].x, curve[0].y];
    const last = curve[curve.length - 1];
    if (t >= last.t) return [last.x, last.y];
    for (let i = 1; i < curve.length; i++) {
        if (t <= curve[i].t) {
            const a = curve[i - 1];
            const b = curve[i];
            const f = (t - a.t) / (b.t - a.t || 1);
            return [lerp(a.x, b.x, f), lerp(a.y, b.y, f)];
        }
    }
    return [last.x, last.y];
}

/** The `_Start` cinematic scale-in matrix `H` (see {@link IParticleSystemData.scaleCurve}):
 *  a uniform scale `m` about the host pivot plus its animated position offset, in the
 *  emitter's SCREEN (Y-down) frame. Composed as `base · H` so it operates in the baked frame
 *  before any bone-follow delta carries the rig to its live position. Identity at rest. */
function haloMatrix(d: IParticleSystemData, ct: number): PIXI.Matrix {
    const m = d.scaleCurve?.length ? sampleCurve(d.scaleCurve, ct) : 1;
    const [cx, cy] = d.scalePivot ?? [0, 0]; // Y-up px
    let dx = 0;
    let dy = 0;
    if (d.posCurve?.length) {
        const [px, py] = samplePosCurve(d.posCurve, ct);
        dx = px;
        dy = py;
    }
    // Screen (Y-down): pivot=(cx,-cy), offset=(dx,-dy). Scale about pivot, then translate:
    // final = m·local + [pivot·(1−m) + offset].
    return new PIXI.Matrix(m, 0, 0, m, cx * (1 - m) + dx, -cy * (1 - m) - dy);
}

/** Rigidly bond a bone-parented emitter's whole effect to the character bone it
 *  rides, so it tracks that bone through Idle AND Special animations - SilverAsh
 *  the Reignfrost's purple sword-flame stays on the blade as it sweeps, Hoshiguma's
 *  face fire tracks her head.
 *
 *  Applies the follow bone's FULL world-matrix DELTA `D = Mₙₒw · Mᵣₑf⁻¹` to the
 *  emitter container (translation + ROTATION + scale). Translation-only was wrong:
 *  it kept every spawn point at a fixed world orientation, so as the blade rotated
 *  the flame slid off the edge (the fixed-distance drift). At the reference pose
 *  `D = identity`, so the container is untouched and the flame sits exactly where
 *  its baked `pos` placed it.
 *
 *  Follow-bone selection: emitters whose exporter `boneChain` names a real spine
 *  bone are followed; additionally, a `simulationSpace:"local"` system (Unity's
 *  convention for moving with its parent transform) gets the same nearest-bone
 *  search even with no literal chain-name match. Mlynar's sword-tip sparkle burst
 *  (`weapon_star_*`) is exactly this: authored local-space, generic FX-rig chain
 *  names, no `followBone`; without it, the emitter stays frozen at its baked
 *  rest-pose position while the sword swings and camera dollies, drifting hundreds
 *  of px off-canvas by the time it fires. Un-parented world-fixed emitters - bg
 *  sparks, magic circles - use `"world"`, name none, and stay put. Among followed
 *  emitters, we track the bone PHYSICALLY NEAREST the emitter's spawn `pos`, i.e.
 *  the bone driving the visual the flame sits on - the named `Sword_Fx` is only an
 *  FX-anchor that may not rotate with the rendered blade. */
function driftWithBone(container: PIXI.Container, chain: string[] | undefined, pos: readonly [number, number], simSpace: string | undefined, find: FindBone | undefined, st: IBoneAnchor, restBone?: RestBone, follow?: IFollow, halo?: IParticleSystemData, ct?: number, restAtt?: RestAttachment): void {
    if (!st.resolved) {
        st.resolved = true;
        st.boneName = null;
        st.ref = null;
        if (follow && find && restBone?.has(follow.bone)) {
            // Explicit `BoneFollower` attachment (entrance effect rigs): the chain
            // names no real bone - the rig rides the follower's named bone, REBASED
            // there (the baked `pos` is only an editor pose). Doctor the reference
            // translation so the delta `T = M_now.t − ref.t` lands the emitter at
            // `bone_now + followOffset` exactly: `ref.t := pos_ydown − off_ydown`.
            const m = (restBone.get(follow.bone) as PIXI.Matrix).clone();
            const off = follow.off ?? [0, 0];
            // PROP HANDOFF. `followOffset` is measured to the bone's ORIGIN, but when the
            // followed bone also names an ATTACHMENT the rig is continuing that piece of
            // spine art (Virtuosa's apple: the entrance fades attachment `L_C_Apple_F` out
            // at the exact beat the particle copy spawns). The art sits off its bone origin,
            // so anchoring to the origin drops the particle by that offset - measured +15.1
            // screen px, constant, for the whole fall. Re-anchor onto the ART's setup centre;
            // derived from the skeleton, so it carries no per-skin constant and is a no-op
            // for every follower whose bone names no attachment.
            const art = restAtt?.get(follow.bone);
            const dax = art ? art.x - m.tx : 0;
            const day = art ? art.y - m.ty : 0;
            m.tx = pos[0] - off[0] - dax;
            m.ty = -pos[1] + off[1] - day; // Y-up export offsets -> Y-down container space
            st.boneName = follow.bone;
            st.ref = m;
            st.transOnly = !follow.rot;
        } else if (find && restBone && (chain?.some((n) => restBone.has(n)) || simSpace === "world")) {
            let best: string | null = null;
            let bestDist = Number.POSITIVE_INFINITY;
            for (const [name, m] of restBone) {
                const dx = m.tx - pos[0];
                const dy = -m.ty - pos[1]; // bone matrix is Y-down; `pos` is Y-up
                const dd = dx * dx + dy * dy;
                if (dd < bestDist) {
                    bestDist = dd;
                    best = name;
                }
            }
            if (best) {
                st.boneName = best;
                st.ref = (restBone.get(best) as PIXI.Matrix).clone();
            }
        }
    }
    // Base matrix `B`: the bone-follow delta (identity when the emitter follows no bone).
    let base: PIXI.Matrix | null = null;
    if (st.boneName && st.ref && find) {
        const now = find(st.boneName);
        if (now) {
            base = st.transOnly
                ? // `followBoneRotation` off: translate the rig, don't spin it.
                  new PIXI.Matrix(1, 0, 0, 1, now.tx - st.ref.tx, now.ty - st.ref.ty)
                : // pixi-spine bone matrices are already in the skeleton's Y-DOWN world
                  // space - the SAME space the particle sprites live in - so the bone's
                  // rigid delta applies DIRECTLY. Conjugating it by a Y-flip double-flips
                  // the rotation (slides the flame off a rotating blade).
                  now.clone().append(st.ref.clone().invert());
        }
    }
    // Scale-in host (`scaleCurve`): compose `base · H` and apply fresh every frame - the
    // halo scales in the baked frame, then `base` carries it to the live bone position.
    if (halo?.scaleCurve?.length) {
        const b = base ?? PIXI.Matrix.IDENTITY.clone();
        container.transform.setFromMatrix(b.append(haloMatrix(halo, ct ?? 0)));
        return;
    }
    if (!base) return;
    container.transform.setFromMatrix(base);
}

/** Mutable state {@link holdWorldSpace} keeps between frames (the emitter container's
 *  transform as of the previous frame). One per emitter. */
export interface IWorldSpaceState {
    prev: PIXI.Matrix | null;
}

/** The minimum a particle must expose to be carried by {@link holdWorldSpace}. */
export interface IDriftable {
    x: number;
    y: number;
    vx: number;
    vy: number;
    /** Trail history as `[x, y, age]` triples, newest first (Y-up), when the particle ribbons. */
    hist?: number[];
    trailLast?: number[];
}

/** Unity `ParticleSystemSimulationSpace.World`: once emitted, a particle is INDEPENDENT
 *  of its emitter - the emitter keeps moving and the particle stays where it was born.
 *  (`Local` is the opposite: the whole cloud is parented to the emitter and rides along.)
 *
 *  Our particles are children of the emitter container, whose transform {@link driftWithBone}
 *  drives from the followed bone - so they ride it, i.e. every system simulates LOCAL. For a
 *  world-space system, re-express each live particle in the container's NEW frame so it holds
 *  the screen position it already had: `p' = M_now⁻¹ · M_prev · p`. Velocities take the same
 *  linear part, keeping their direction world-fixed as the emitter rotates.
 *
 *  This is what leaves a TRAIL behind a moving emitter: Virtuosa "Diversity in Oneness"'s
 *  falling apple sheds sparks (`rateOverDistance`) all the way down its plunge instead of
 *  dragging the whole cloud with it as a tight blob. No-op - the early return - for a static
 *  emitter, which is most of them, and never reached by a `local` system. */
export function holdWorldSpace(container: PIXI.Container, st: IWorldSpaceState, particles: readonly IDriftable[], root?: readonly number[] | null): void {
    container.transform.updateLocalTransform();
    const now = root ? new PIXI.Matrix(1, 0, 0, 1, root[0], root[1]).append(container.transform.localTransform) : container.transform.localTransform;
    const prev = st.prev;
    st.prev = now.clone();
    if (!prev) return;
    // Untransformed emitter (identical frames) - nothing to compensate.
    if (prev.a === now.a && prev.b === now.b && prev.c === now.c && prev.d === now.d && prev.tx === now.tx && prev.ty === now.ty) return;
    const delta = now.clone().invert().append(prev);
    for (const p of particles) {
        // Particle coords are Y-UP; the container transform is Pixi's Y-DOWN screen frame.
        const x = delta.a * p.x + delta.c * -p.y + delta.tx;
        const y = delta.b * p.x + delta.d * -p.y + delta.ty;
        p.x = x;
        p.y = -y;
        const vx = delta.a * p.vx + delta.c * -p.vy;
        const vy = delta.b * p.vx + delta.d * -p.vy;
        p.vx = vx;
        p.vy = -vy;
        if (p.hist) {
            // `[x, y, age]` triples: step 3 and leave the age slot alone.
            for (let i = 0; i + 1 < p.hist.length; i += 3) {
                const hx = delta.a * p.hist[i] + delta.c * -p.hist[i + 1] + delta.tx;
                const hy = delta.b * p.hist[i] + delta.d * -p.hist[i + 1] + delta.ty;
                p.hist[i] = hx;
                p.hist[i + 1] = -hy;
            }
        }
        const last = p.trailLast;
        if (last) {
            const hx = delta.a * last[0] + delta.c * -last[1] + delta.tx;
            last[1] = -(delta.b * last[0] + delta.d * -last[1] + delta.ty);
            last[0] = hx;
        }
    }
}

/** Aggregate ribbon state over an emitter's pool - see {@link IEmitterProbe.rope}. */
function ropeStats(pool: IParticle[]): IEmitterProbe["rope"] {
    let n = 0;
    let vis = 0;
    let wsum = 0;
    let span = 0;
    let distinct = 0;
    for (const p of pool) {
        if (!p.rope || !p.trailPts) continue;
        n++;
        if (p.rope.visible) vis++;
        wsum += (p.rope.geometry as PIXI.RopeGeometry & { _width: number })._width;
        const pts = p.trailPts;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let d = pts.length > 0 ? 1 : 0;
        for (let i = 0; i < pts.length; i++) {
            const q = pts[i];
            minX = Math.min(minX, q.x);
            maxX = Math.max(maxX, q.x);
            minY = Math.min(minY, q.y);
            maxY = Math.max(maxY, q.y);
            if (i > 0 && (Math.abs(q.x - pts[i - 1].x) > 1e-6 || Math.abs(q.y - pts[i - 1].y) > 1e-6)) d++;
        }
        if (pts.length > 0) span += Math.max(maxX - minX, maxY - minY);
        distinct += d;
    }
    if (n === 0) return null;
    const first = pool.find((p) => p.rope)?.rope;
    const texRes = first ? (first.shader.texture as PIXI.Texture) : null;
    let asum = 0;
    let tints = 0;
    for (const p of pool) {
        if (!p.rope) continue;
        asum += p.rope.alpha;
        tints += typeof p.rope.tint === "number" ? p.rope.tint : 0;
    }
    return {
        n,
        vis,
        w: wsum / n,
        span: span / n,
        pts: distinct / n,
        alpha: asum / n,
        tint: Math.round(tints / n)
            .toString(16)
            .padStart(6, "0"),
        tex: texRes ? `${texRes.width}x${texRes.height}${texRes.baseTexture.valid ? "" : " INVALID"}` : "none",
        blend: first ? first.blendMode : -1,
    };
}

/** One live billboard emitter: owns a sprite pool inside a container. */
const TRI_CORNERS = [new Uint16Array([0, 1, 3]), new Uint16Array([1, 2, 3])];
type TriDrawn = { _render(r: PIXI.Renderer): void };
type TriLayer = PIXI.Container & { halves: PIXI.Sprite[] };

/** A UI system's quads as the client's bake draws them: the layer sends each triangle down its sprite's own batch path, in the baked order. */
function triLayer(): TriLayer {
    const layer: TriLayer = Object.assign(new PIXI.Container(), { halves: [] });
    (layer as unknown as TriDrawn)._render = (r) => {
        for (const h of layer.halves) (h as unknown as TriDrawn)._render(r);
    };
    return layer;
}

/** The sprite stops drawing itself and hands over its two triangles, corners (0, 1, 3) and (1, 2, 3) as the bake cuts a quad. */
function triHalves(s: PIXI.Sprite): PIXI.Sprite[] {
    const own = s as unknown as TriDrawn;
    const draw = own._render;
    own._render = () => undefined;
    return TRI_CORNERS.map((indices) => Object.create(s, { indices: { value: indices }, _render: { value: draw }, calculateVertices: { value: () => s.calculateVertices() } }));
}

const triDraw = (mode: number, live: readonly IParticle[]): PIXI.Sprite[] =>
    triOrder(
        mode,
        live.map((p) => triAge(p.pct ?? 0, p.inv ?? 1)),
    ).flatMap((s) => live[s >> 1].tri?.[s & 1] ?? []);

const laneDrawn = (row: readonly number[] | null | undefined, live: readonly IParticle[]): PIXI.Sprite[] =>
    row
        ? laneOrder(
              row,
              live.map((p) => p.zl ?? 0),
          ).flatMap((k) => live[k >> 1].tri?.[k & 1] ?? [])
        : [];

/** A World particle's world z (its law body's, in `zl`) is the depth the bake keys, so its row is the identity. */
export const worldDrawn = (live: readonly IParticle[]): PIXI.Sprite[] => laneDrawn([1, 0], live);

export const uiTriOrder = (d: IParticleSystemData, live: readonly IParticle[]): PIXI.Sprite[] => (d.uiLane ? laneDrawn(d.uiLane.row, live) : d.uiWorldDepth ? (uiLawFrame(d) ? worldDrawn(live) : []) : triDraw(d.uiSort ?? 0, live));

class Emitter {
    protected readonly data: IParticleSystemData;
    protected readonly texture: PIXI.Texture;
    readonly container = new PIXI.Container();
    readonly pool: IParticle[] = [];
    private readonly free: IParticle[] = [];
    private time = 0;
    protected get clock(): number {
        return this.time;
    }
    /** Absolute seconds since the `_Start` began, on the REAL timeline - never scaled by
     *  `simulationSpeed` and never advanced by the prewarm pre-roll. Drives the DIRECTOR's
     *  curves (`scaleCurve`, the Ram `_MainColor` ramp); {@link time} drives the simulation. */
    private cineTime = 0;
    /** Whole-emitter colour sampled from {@link IParticleSystemData.colorCurve} at
     *  {@link cineTime}, or null when the clip does not animate this material. Replaces the
     *  static `tint` in the per-particle colour. */
    private sysColor: [number, number, number, number] | null = null;
    private emitAcc = 0;
    /** Has this system EVER had a live particle? See {@link liveCount}. */
    everLive = false;
    /** How many times `spawn()` was CALLED. Separates "never tried" (delay, zero rate, an
     *  unreached window) from "tried and CULLED" (off-frame spawn, exhausted budget) - the two
     *  read identically as `everLive: false` and need completely different follow-up. */
    spawnTried = 0;
    private births = 0;
    private laneBatch = 0;
    private laneT = 0;
    private lawWait = 0;
    private lawLeft = 0;
    private lawPiece?: number;
    private laneHead = 0;
    private laneState?: LaneWorld;
    /** A lane system's noise field offset (three draws of its seed, the serialized one or one a play) and its scroll, which a step with live particles moves; gravity's inverse matrix as the reader gives it, none while it has none. */
    private laneTick(lane: IUiLane, m: LaneMods, dt: number, live: boolean): LaneWorld | null {
        this.laneState ??= { scroll: 0, off: noiseOffsets(m.seed ?? Math.floor(Math.random() * 4294967296) >>> 0), w: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
        const k = this.laneState;
        if (m.noise && live) k.scroll = noiseScroll(k.scroll, dt, laneCurve(m.noise.scrollSpeed, 0, 0));
        if (!m.gravity) return k;
        if (!lane.inverse) return null;
        k.w = lane.inverse;
        return k;
    }
    private lawWorld?: LaneWorld;
    private cullNoise?: ICullNoise;
    private cullTick(a: ICullAnim, dt: number, live: boolean): ICullNoise {
        this.cullNoise ??= { scroll: 0, off: noiseOffsets(a.seed ?? Math.floor(Math.random() * 4294967296) >>> 0) };
        const k = this.cullNoise;
        if (live) k.scroll = noiseScroll(k.scroll, dt, laneCurve(a.noise.scrollSpeed, 0, 0));
        return k;
    }
    private seats?: Seats<IParticle>;
    private tris?: TriLayer;
    /** One-shot latch for the {@link prewarmOf} pre-roll. */
    private prewarmed = false;
    once = false;
    owed?: number;
    owes?: number;
    private due = 0;
    /** The pre-roll's leftover, stepped after the first frame as Unity's accumulator carries it. */
    settle(dt: number, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): void {
        if (this.data.emitLaw) {
            this.lawSettle(dt, findBone, restBone, displayBox, restAtt);
            return;
        }
        const speed = simSpeedOf(this.data);
        const step = Math.min(dt * speed, STORY_FIXED_STEP);
        const cine = this.cineTime;
        this.once = !!this.data.trail?.joints;
        const lane = this.data.uiLane ? Math.fround(dt * speed) : 0;
        for (let left = lane ? Math.fround(Math.fround((this.owed ?? 0) + lane) - lane) : (this.owed ?? 0); left >= (lane ? LANE_FLOOR : 1e-6) && step > 0; left = lane ? Math.fround(left - Math.fround(step)) : left - step) {
            this.owes = left;
            this.update(Math.min(left, step) / speed, findBone, restBone, displayBox, restAtt);
        }
        this.owed = undefined;
        this.owes = undefined;
        this.once = false;
        this.cineTime = cine;
    }
    /** The rest of the frame's owed system time after its first step, in steps of {@link lawStep}; what is left under 1e-6 waits for the next frame. */
    private lawSettle(dt: number, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): void {
        const f = Math.fround;
        const speed = simSpeedOf(this.data);
        const unit = f(f(dt) * f(speed));
        const step = lawStep(unit);
        const cine = this.cineTime;
        this.once = !!this.data.trail?.joints;
        let left = f(f((this.owed ?? 0) + unit) - step);
        while (left >= LANE_FLOOR) {
            const s = left < step ? left : step;
            this.owes = left;
            this.lawPiece = s;
            this.update(s / speed, findBone, restBone, displayBox, restAtt);
            left = f(left - s);
        }
        this.lawPiece = undefined;
        this.lawLeft = left;
        this.owed = undefined;
        this.owes = undefined;
        this.once = false;
        this.cineTime = cine;
    }
    private firedBursts = new Set<number>();
    private lastCycleT = -1;
    private readonly rate: number;

    private readonly trailTexture: PIXI.Texture | null;
    private readonly trailLayer: PIXI.Container | null;
    /** Ribbon-mode trail (see {@link RibbonTrail}); null for per-particle trails. */
    private readonly ribbon: RibbonTrail | null;
    private readonly trailRam: IRamTrail | null;
    private afterTrails: IAfterTrail[] | null = null;
    private spareTrails: { rope: RopeMesh; pts: PIXI.Point[] }[] | null = null;
    private jointCam: number[] | null = null;
    private readonly trailSpace: IWorldSpaceState = { prev: null };

    /** Effective blend for particle sprites (may differ from data.blend). */
    protected readonly blend: "additive" | "normal";

    /** velocityOverLifetime drift, short-lived particles only (see {@link worldVelocityOverLife}). */
    private readonly volWorld: { x: number; y: number } | null;
    /** Per-lifetime velocityOverLifetime vector (px/s, world-aligned), when the exporter
     *  couldn't represent the authored curves as one constant - see
     *  {@link IParticleSystemData.velocityOverLife}. Null -> the constant `volWorld` is used.
     *  Gated on `volWorld` so the same short-life/streak rules apply. */
    private readonly volCurve: { t: number; x: number; y: number }[] | null;
    /** Bone-follow state so the effect drifts with its parent bone (see {@link driftWithBone}). */
    private readonly boneAnchor: IBoneAnchor = { resolved: false, boneName: null, ref: null };
    /** Explicit BoneFollower attachment (see {@link followOf} / {@link driftWithBone}). */
    private readonly follow: IFollow | undefined;
    /** `rateOverDistance` (particles per px of emitter travel) and the emitter's
     *  last container position, for distance-based trail emission (Virtuosa's
     *  falling-apple comet dust). */
    private readonly rodRate: number;
    private lastEmitterPos: { x: number; y: number } | null = null;
    private emitterVel: [number, number] = [0, 0];
    private arcBatch: [number, number] = [0, 1];
    private arcClock = 0;
    private arcTurn?: number[];
    private arcLoop?: number[];
    private stepFired?: Set<number>;
    private cam: [number, number, number] | null = null;
    private depthClock: IDepthClock | null = null;
    private pathShift: number[] | null = null;
    private move?: IEmitterMove;
    private lastPathAt: [number, number] | null = null;
    private lastEmitterAt: [number, number] | null = null;
    /** World-space simulation state - see {@link holdWorldSpace}. */
    private readonly worldSpace: IWorldSpaceState = { prev: null };
    /** Live authored display box (mesh-local px, Y-down) for the current frame - see
     *  {@link ILoadedParticles.update}. Null = no cull (e.g. no framing data yet). */
    private displayBox: IAnimationBounds | null = null;

    /** Texture Sheet Animation frames (sub-rectangles of the base texture), when
     *  the emitter flipbooks through a tile grid; empty for a plain sprite. */
    protected readonly frames: PIXI.Texture[] = [];
    /** Width of one sprite (a sheet frame's, else the whole texture) - the scale
     *  divisor so `startSize` maps to on-screen pixels regardless of tiling. */
    protected readonly spriteW: number;
    /** Height of one sprite, the divisor for a `startSizeY` quad. The sprite is NOT
     *  square in general: the material's `_MainTex_ST` crop or a sheet cell can already
     *  carry the aspect (Virtuosa's `star_large_01` samples a 512×128 strip), so a
     *  non-uniform size has to divide each axis by its own extent. */
    protected readonly spriteH: number;
    protected readonly storyHdr: Float32Array | null;

    constructor(
        data: IParticleSystemData,
        texture: PIXI.Texture,
        trailTexture: PIXI.Texture | null,
        blend: "additive" | "normal",
        private readonly getBudget: () => number,
        trailRam: IRamTrail | null = null,
        protected readonly vad: IVertexDissolve | null = null,
    ) {
        this.data = data;
        this.trailRam = trailRam;
        this.storyHdr = storyHdrOf(data) ? new Float32Array([1, 1, 1, 1]) : null;
        // Start dormant through the cinematic delay: `time` counts up from `-delay` to 0,
        // so once active all the `time`-based emission logic below sees time starting at 0.
        // `?psdt=<s>` shifts ONLY this clock (see psDt) - the camera and spine keep their own,
        // which is what makes it a phase measurement rather than a retime of the whole shot.
        const [wake, wait] = data.emitLaw && data.emitDelay ? lawDelay(data, data.emitDelay) : [startDelay(data), 0];
        this.time = -wake * psDelayScale() + psDt();
        this.lawWait = wait;
        this.cineTime = psDt();
        // Crop to the material's `_MainTex_ST` cell first, so both the whole-sprite
        // path and the sheet-slicing below operate on the selected atlas region
        // (a cropped system carries no Texture Sheet, except an `exactST` head: its frames are the cells under the ST).
        const tiled = data.exactST && data.mainST ? data.mainST : null;
        const cellOf = (base: PIXI.BaseTexture, cell: number, st: readonly number[]): PIXI.Texture => storyCellTexture(base, storyCellST(data.sheet?.tilesX ?? 1, data.sheet?.tilesY ?? 1, cell, st, data.renderMode === "stretch"));
        texture = tiled ? cellOf(texture.baseTexture, 0, tiled) : cropByMainST(texture, data.mainST);
        this.texture = texture;
        this.trailTexture = trailTexture;
        this.blend = blend;
        this.container.sortableChildren = (data.sortMode ?? 0) >= 1 && (data.sortMode ?? 0) <= 4;
        if (data.uiSort !== undefined && data.uiNode !== undefined && data.arrayOrder) this.tris = this.container.addChild(triLayer());
        this.follow = followOf(data);
        this.rodRate = data.rateOverDistance ? sampleScalar(data.rateOverDistance, 0.5, 0) : 0;
        this.volWorld = worldVelocityOverLife(data);
        this.volCurve = this.volWorld && data.velocityOverLife?.curve?.length ? data.velocityOverLife.curve : null;
        this.rate = data.emission?.rate ? sampleScalar(data.emission.rate, 0.5, 0) : 0;
        this.trailLayer = data.trail ? new PIXI.Container() : null;
        if (this.trailLayer) this.container.addChild(this.trailLayer);
        if (this.trailLayer) applyTrailPass(this.trailLayer, data);
        if (this.trailLayer && this.container.sortableChildren) this.trailLayer.zIndex = Number.NEGATIVE_INFINITY;
        // Ribbon mode is one polyline through the whole system, not a ribbon per
        // particle, so it replaces the per-particle rope path entirely.
        this.ribbon = data.trail?.mode === "ribbon" && this.trailLayer ? new RibbonTrail(data.trail, trailTexture ?? this.texture, this.trailLayer, Math.min(data.maxParticles || capOf(data), capOf(data)), trailRam, raisedCap(data)) : null;

        // Texture Sheet Animation: slice the atlas into tile frames so each
        // particle shows one animating cell, not the whole grid stamped at once
        // (e.g. SilverAsh the Reignfrost's 7×3 purple-sword flipbook `tex6`).
        const sheet = data.sheet;
        const tx = sheet?.tilesX ?? 1;
        const ty = sheet?.tilesY ?? 1;
        if (sheet && tx * ty > 1) {
            const base = texture.baseTexture;
            const fw = Math.floor(base.width / tx);
            const fh = Math.floor(base.height / ty);
            // Some flipbook atlases carry a few cells that are opaque, desaturated
            // grey FILLS (flow/fade frames, not shaped sprites) - landing a particle
            // on one stamps a hard grey rectangle over the scene (Hoshiguma Alter's
            // tex1 3×15 ice-strand sheet has 4). Detect and blank those cells so the
            // particle simply vanishes on them, like the whole-texture flow-map skip.
            const bad = data.storyExact ? new Set<number>() : sheetBadCells(base, tx, ty);
            for (let row = 0; row < ty; row++) {
                for (let col = 0; col < tx; col++) {
                    const cell = row * tx + col;
                    this.frames.push(bad.has(cell) ? PIXI.Texture.EMPTY : tiled ? cellOf(base, cell, tiled) : new PIXI.Texture(base, new PIXI.Rectangle(col * fw, row * fh, fw, fh)));
                }
            }
            this.spriteW = tiled ? 1 : fw || 1;
            this.spriteH = tiled ? 1 : fh || 1;
        } else {
            this.spriteW = texture.width || 1;
            this.spriteH = texture.height || 1;
        }
    }

    /** The texture frame for a particle at life-fraction `lf` (sheet flipbook). */
    protected frameAt(lf: number, pick?: SheetPick, pct?: number): PIXI.Texture {
        if (this.frames.length === 0) return this.texture;
        const sheet = this.data.sheet;
        if (sheet?.frameOverTime && this.data.stepAge) {
            const lane = sheetValue(this.data, sheet, pick ?? NO_PICK, pct);
            return sheet.bakeCells === true && this.data.uiNode !== undefined ? this.bakeCell(sheet, lane) : this.frames[sheetCell(sheet, lane)];
        }
        if (sheet && pick) return this.frames[(this.data.storyExact ? storyCell : opCell)(sheet, pick, lf)];
        if (sheet && cycledCurve(this.data)) return this.frames[opCell(sheet, NO_PICK, lf)];
        const prog = sheet?.frameOverTime ? sampleCurve(sheet.frameOverTime, lf) : lf;
        const cycles = sheet?.cycles && sheet.cycles > 0 ? sheet.cycles : 1;
        const idx = Math.min(this.frames.length - 1, Math.max(0, Math.floor(prog * cycles * this.frames.length) % this.frames.length));
        return this.frames[idx];
    }

    /** Create the per-particle display object. Overridden by {@link MeshEmitter}
     *  to instance a mesh instead of a billboard sprite. */
    protected createParticleDisp(): PIXI.Sprite | PIXI.Mesh {
        if (this.vad) {
            const pv = this.data.pivot;
            const ps = this.data.pivotUnity ? -1 : 1;
            const [ax, ay] = [0.5 + ps * (pv ? pv[0] : 0), 0.5 - ps * (pv ? pv[1] : 0)];
            const hdr = this.storyHdr ?? STORY_HDR_ONE;
            const quad = vadCellQuad(this.vad, this.spriteW, this.spriteH, ax, ay, hdr, this.vadWords(0));
            if (this.frames.length > 1) Object.assign(quad, { vadCell: 0 });
            quad.blendMode = this.blend === "additive" ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
            return quad as unknown as PIXI.Mesh;
        }
        const hdr = this.storyHdr ? new (storyHdrSprite())(this.frames[0] ?? this.texture) : null;
        if (hdr && this.storyHdr) hdr.storyHdr = this.storyHdr;
        const sprite = hdr ?? new PIXI.Sprite(this.frames[0] ?? this.texture);
        // PIXI's anchor is the texture point pinned to the sprite's position AND the point it
        // rotates about - precisely Unity's particle pivot. Unity's +Y is up, PIXI's is down,
        // hence the sign flip on y. Default (0.5, 0.5) is the centred quad.
        const pv = this.data.pivot;
        const ps = this.data.pivotUnity && this.data.renderMode !== "stretch" ? -1 : 1;
        sprite.anchor.set(0.5 + ps * (pv ? pv[0] : 0), 0.5 - ps * (pv ? pv[1] : 0));
        sprite.blendMode = this.blend === "additive" ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
        // Additive billboards carry Unity's ×2 additive factor via a boosted batch plugin;
        // `tint` cannot express it (it clamps at 1.0). No-op while the boost is 1.
        if (this.blend === "additive" && additiveSpriteBoost() !== 1 && !this.storyHdr) sprite.pluginName = ADDITIVE_BOOST_PLUGIN;
        // Unity render mode "None": the particle draws NO head sprite - only its trail
        // ribbon (Skadi2 iteration's `xian` threads). Drawing the head anyway stamps a
        // bright sprite at the ribbon's tip that the game never shows. The particle still
        // simulates (and still lays its trail); only the head is invisible.
        if (this.data.renderMode === "none") sprite.renderable = false;
        return sprite;
    }

    /** Apply the per-frame transform + colour to a particle's display object.
     *  Overridden by {@link MeshEmitter}. `sz` is the particle's current size (px),
     *  `hex`/`alpha` its tint and opacity, `lf` its life-fraction (sheet frame). */
    protected applyDisp(disp: PIXI.Sprite | PIXI.Mesh, p: IParticle, sz: number, hex: number, alpha: number, lf: number): void {
        const s = disp as PIXI.Sprite;
        if (this.frames.length) s.texture = this.frameAt(lf, p.sheetPick, p.pct);
        if (p.flip) s.texture = this.mirrored(this.frames.length ? s.texture : this.texture, p.flip);
        if (this.data.storyST) s.texture = storyTiled(this.frames.length || p.flip ? s.texture : this.texture, this.data.storyST);
        s.position.set(p.x, -p.y);
        const base = (sz * p.tumX) / this.spriteW;
        // A STRETCHED billboard already derives its length from `lengthScale · size`
        // along the screen velocity (below), so Unity's per-axis `size3D` height is not
        // a second Y scale there - only a plain billboard uses it as the quad's height.
        // The quad is `size` wide by `size · aspectY` tall in SCENE px, so each axis
        // divides by its own sprite extent - scaling Y by the WIDTH divisor would apply
        // the sprite's own aspect a second time. Only a system that actually authors
        // `startSizeY` switches to the per-axis divisor; every other system keeps the
        // single `base` scale (which preserves the sprite's own aspect) untouched.
        const sized3D = !!this.data.startSizeY && this.data.renderMode !== "stretch";
        const baseY = p.szY !== undefined ? (p.szY * p.tumY) / this.spriteH : sized3D ? (sz * p.aspectY * p.tumY) / this.spriteH : (sz * p.tumY) / (this.data.storyExact ? this.spriteH : this.spriteW);
        if (this.data.renderMode === "stretch") {
            // Unity "Stretched Billboard" (rain streaks, spark trails): elongate the sprite ALONG
            // its screen velocity to the AUTHORED length `|lengthScale|·size + velocityScale·speed`
            // (px; see IParticleSystemData.stretch). lengthScale carries the stretch for nearly
            // every system (a fixed multiple of the sprite, speed-independent - so fast rain stays
            // a short streak, not a long one); velocityScale adds a speed term only where authored.
            // Gated to renderMode "stretch"; no per-skin value. Absent -> Unity defaults (2, 0).
            const st = this.data.stretch;
            const lenScale = st ? Math.abs(st.lengthScale) : 2;
            const velScale = st ? st.velocityScale : 0;
            const vx = p.vx + (p.volX ?? this.volWorld?.x ?? 0);
            const vyScreen = -(p.vy + (p.volY ?? this.volWorld?.y ?? 0)); // screen Y is -p.y
            const spd = Math.hypot(vx, vyScreen);
            const len = lenScale * sz + velScale * spd;
            if (this.data.stretchHead && p.lane && this.data.uiLane?.mods) {
                this.layBaked(s, p, sz);
            } else if (this.data.stretchHead) {
                this.layStretched(s, p, sz, base, vx, vyScreen);
            } else if (spd > 1 && len > sz) {
                s.rotation = Math.atan2(vyScreen, vx) - Math.PI / 2; // sprite local +Y -> velocity
                s.scale.set(base, (len / sz) * base);
            } else {
                s.scale.set(base, baseY);
                s.rotation = -p.rot * DEG;
            }
        } else if (storyBasis(this.data)) {
            const quad = storyQuad(this.data, p);
            const m = quad ?? storyFrame(this.data, p);
            s.transform.setFromMatrix(new PIXI.Matrix(m[0] * base, -m[3] * base, -m[1] * baseY, m[4] * baseY, p.x, -p.y));
            if (quad) storyPose(s, m[0] * base, -m[3] * base, -m[1] * baseY, m[4] * baseY);
        } else {
            s.scale.set(base, baseY);
            s.rotation = -p.rot * DEG;
            if (this.data.stepAge) {
                const [c, n] = storySpin(this.data, p.rot);
                const vs = this.data.viewScale;
                if (vs) viewPlace(s, this.container, [c, -n], base * vs[0], baseY * vs[1]);
                else storyPlace(s, [c, -n], base, baseY);
            }
        }
        s.tint = hex;
        s.alpha = alpha;
        if (this.vad) setVadTint(disp as PIXI.Mesh, hex);
        if (this.vad && this.frames.length > 1) this.vadCellAt(disp as PIXI.Mesh & { vadCell?: number }, this.frames.indexOf(this.frameAt(lf, p.sheetPick, p.pct)));
    }

    private vadWords(cell: number): number[][] {
        return vadCellWords(this.data.sheet?.tilesX ?? 1, this.data.sheet?.tilesY ?? 1, cell, this.data.mainST, this.vad?.st ?? [1, 1, 0, 0]);
    }

    private vadCellAt(m: PIXI.Mesh & { vadCell?: number }, cell: number): void {
        if (cell < 0 || m.vadCell === cell) return;
        m.vadCell = cell;
        const words = this.vadWords(cell);
        m.geometry.getBuffer("aUV").update(new Float32Array(words[0]) as unknown as BufArg);
        m.geometry.getBuffer("aDissolveUV").update(new Float32Array(words[1]) as unknown as BufArg);
    }

    private mirrors: Map<PIXI.Texture, PIXI.Texture[]> | null = null;
    private bakedCells: Map<string, PIXI.Texture> | null = null;

    private bakeCell(sheet: { tilesX: number; tilesY: number }, lane: number): PIXI.Texture {
        const uv = bakeCellUV(sheet.tilesX, sheet.tilesY, Math.fround(Math.fround(sheet.tilesX * sheet.tilesY) * lane));
        this.bakedCells ??= new Map();
        const key = uv.join();
        const t = this.bakedCells.get(key) ?? bakeTexture(this.frames[0], uv);
        this.bakedCells.set(key, t);
        return t;
    }

    /** The same cell read the other way round: bit 1 mirrors Unity's U, bit 2 its V; a stretched quad's U runs along the sprite's Y. */
    private mirrored(t: PIXI.Texture, bits: number): PIXI.Texture {
        this.mirrors ??= new Map();
        const list = this.mirrors.get(t) ?? [];
        this.mirrors.set(t, list);
        const along = this.data.renderMode === "stretch" ? ((bits & 1) << 1) | (bits >> 1) : bits;
        list[bits] ??= new PIXI.Texture(t.baseTexture, t.frame, t.orig, t.trim, [0, PIXI.groupD8.MIRROR_HORIZONTAL, PIXI.groupD8.MIRROR_VERTICAL, PIXI.groupD8.W][along]);
        return list[bits];
    }

    /** Unity's stretched quad: its head edge on the particle (moved by twice the pivot), its tail `lengthScale x size.y` along the unit velocity plus `velocityScale x velocity` behind. */
    private layStretched(s: PIXI.Sprite, p: IParticle, sz: number, base: number, vx: number, vy: number): void {
        const q = stretchQuad(this.data, p, p.lenY ?? (p.lenSz ?? sz) * p.aspectY, vx, vy, (p.vz ?? 0) + (p.volZ ?? 0), this.cam);
        if (!q) {
            s.scale.set(0);
            return;
        }
        const along = q[4] / this.spriteH;
        s.transform.setFromMatrix(new PIXI.Matrix(-q[0] * base, -q[1] * base, q[2] * along, q[3] * along, p.x, -p.y));
        s.anchor.set(0.5 + (this.data.pivot?.[0] ?? 0), 1 - q[5] / q[4]);
    }

    private layBaked(s: PIXI.Sprite, p: IParticle, sz: number): void {
        const d = this.data;
        const b = d.uiStretch;
        const st = d.stretch;
        const lane = p.lane;
        const u = st?.unit;
        if (!b || !st || !lane || !u) {
            s.scale.set(0);
            return;
        }
        const f = Math.fround;
        const own = p.lenY ?? (p.lenSz ?? sz) * p.aspectY;
        const m = uiBakedSprite(b, lane, [f(sz / u), f(own / u)], st, [d.pivot?.[0] ?? 0, d.pivot?.[1] ?? 0], s.texture.width || 1, s.texture.height || 1);
        s.anchor.set(0, 0);
        s.position.set(m[4], m[5]);
        storyPose(s, m[0], m[1], m[2], m[3]);
    }

    private warmFrame?: [number, number];
    subs: SubEmitter[] = [];
    subOnly = false;
    unitScale = 1;
    kids?: IStoryKid[];
    driven = false;
    private waiting?: ISubBirth[];
    private seat?: ISubBirth;
    private mini = false;
    private born?: number;
    private laps?: { born?: number }[];
    private lapping = false;
    /** Unity counts rate over distance ahead of the frame's step with a spacing pair of its own on the shared remainder, so these births take their share of the step and then the whole step with everything else. */
    private shed(far: number, dt: number, back?: [number, number]): void {
        this.emitAcc += far;
        const n = Math.floor(this.emitAcc);
        this.emitAcc -= n;
        this.lapping = true;
        for (let i = 0; i < n; i++) {
            const s = Math.min(1, Math.max(1e-6, (far < 1e-4 ? 1 : 1 / far) * (this.emitAcc + i)));
            this.born = s * dt;
            if (back) this.pathShift = [s * back[0], s * back[1]];
            this.spawn();
        }
        this.lapping = false;
        this.pathShift = null;
    }
    /** {@link distanceCount}'s births: each takes its share of the frame's step, and in World space sits back along the frame's straight path by that share of its travel. */
    private roam(step: number, speed: number, m: IEmitterMove): void {
        const d = this.data;
        const f = Math.fround;
        const unit = d.emitterUnit ?? 1;
        const r = d.rateOverDistance;
        const rod = distanceRate(r, unit, this.laneT, this.lawLeft, step, d.duration, d.looping);
        if (!(rod > 0)) return;
        const [n, a, b] = distanceCount(rod, step, m.v, this.emitAcc);
        this.emitAcc = b;
        const back = f(step / f(speed));
        const px = d.emitterPx ?? unit;
        this.lapping = true;
        for (let i = 0; i < n; i++) {
            const share = Math.min(1, Math.max(LANE_FLOOR, f(a * f(b + i))));
            this.born = f(step * share);
            this.pathShift =
                d.simulationSpace === "world"
                    ? storyShift(
                          this.container,
                          m.v.map((q) => -f(f(back * share) * q) * px),
                      )
                    : null;
            this.spawn();
        }
        this.lapping = false;
        this.pathShift = null;
        this.born = undefined;
    }
    bear(b: ISubBirth): void {
        this.waiting ??= [];
        this.waiting.push(b);
    }
    adopt(): void {
        this.subOnly = true;
        this.driven = true;
        this.time = 0;
    }
    rest(dt: number): void {
        this.cineTime -= dt;
    }
    /** Steps the sub-emitters this system leads straight after its own step, as Unity chains a child's update behind its parent's; `still` leaves their director clock where it was, as a pre-roll does. */
    driveKids(dt: number, still: boolean, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): void {
        for (const k of this.kids ?? []) {
            if (!k.lead) continue;
            k.e.once = still && !!k.d.trail?.joints;
            k.e.update(dt, findBone, restBone, displayBox, restAtt);
            if (still) k.e.rest(dt);
            k.e.driveKids(dt, still, findBone, restBone, displayBox, restAtt);
        }
    }
    private sit(b: ISubBirth): void {
        const d = this.data;
        const [px, py] = d.pos;
        const vel = this.emitterVel;
        [d.pos[0], d.pos[1], this.seat, this.born, this.emitterVel] = [b.x, b.y, b, b.step, [b.v[0], b.v[1]]];
        this.spawn();
        [d.pos[0], d.pos[1], this.seat, this.born, this.emitterVel] = [px, py, undefined, undefined, vel];
    }

    emitAt(x: number, y: number): void {
        const d = this.data;
        const n = subBurst(d);
        const [px, py] = d.pos;
        d.pos[0] = x;
        d.pos[1] = y;
        for (let i = 0; i < Math.min(n, capOf(d)); i++) this.spawn();
        d.pos[0] = px;
        d.pos[1] = py;
    }

    private spawn(): void {
        this.spawnTried++;
        if (this.pool.length - this.free.length >= Math.min(this.data.maxParticles || capOf(this.data), capOf(this.data))) return;
        if (!this.data.storyExact && this.getBudget() <= 0 && !(OP_CAP_ON && this.pool.length - this.free.length >= perSystemCap())) return;

        const d = this.data;
        const nt = this.seat ? this.seat.t : d.duration > 0 ? (this.time % d.duration) / d.duration : 0;

        // Shape: emit position offset + initial direction (Y-up local frame).
        const shape = d.shape;
        const cone = shape?.cone3d ? coneSpawn(shape.cone3d, arcPlace(shape.cone3d, this.arcClock, this.arcBatch)) : null;
        let ox = 0;
        let oy = 0;
        let dirAng = 90 * DEG; // default: upward
        const drew: number[] | undefined = d.uiLane || (this.seat?.at && kidShaped(d)) ? [] : undefined;
        // An operator system carries `spawn3` for its sub-emitter births alone: one whose parent was not built plays on its own, as it always did.
        const s3 = d.spawn3 && (d.storyExact || this.seat) ? storySpawn(this.seat ? { ...d.spawn3, lin: kidFrame(d.spawn3.lin, this.seat.v, d.spawn3.unit) } : d.spawn3, this.arcBatch, this.arcLoop, drew) : null;
        if (shape && !cone && !s3) {
            const arc = (shape.arcDeg ?? 360) * DEG;
            const a = Math.random() * arc;
            const [sx, sy] = shapeScale(shape);
            const r = (shape.radius ?? 0) * radialFrac(shape);
            switch (shape.type) {
                case "sphere":
                case "hemisphere":
                case "circle":
                    ox = Math.cos(a) * r * sx;
                    oy = Math.sin(a) * r * sy;
                    dirAng = Math.atan2(oy, ox);
                    break;
                case "box":
                    if (drew && d.uiLane?.box) {
                        for (let k = 0; k < 3; k++) drew.push(laneDraw(Math.random()));
                        ox = (0.5 - drew[0]) * (shape.box?.[0] ?? 0);
                        oy = (0.5 - drew[1]) * (shape.box?.[1] ?? 0);
                    } else {
                        ox = (Math.random() - 0.5) * (shape.box?.[0] ?? 0);
                        oy = (Math.random() - 0.5) * (shape.box?.[1] ?? 0);
                    }
                    dirAng = 90 * DEG;
                    break;
                case "edge":
                    ox = (Math.random() - 0.5) * (shape.radius ?? 0) * 2;
                    oy = 0;
                    dirAng = 90 * DEG;
                    break;
                default: {
                    // cone / none: spread around up by angleDeg. The cone's BASE DISC takes
                    // the shape scale (see `coneScaleOn`); the emission direction does not.
                    const spread = (shape.angleDeg ?? 0) * DEG;
                    dirAng = 90 * DEG + (Math.random() - 0.5) * 2 * spread;
                    const rr = (shape.radius ?? 0) * radialFrac(shape);
                    const [cx, cy] = coneScaleOn() ? [sx, sy] : [1, 1];
                    ox = Math.cos(a) * rr * cx;
                    oy = Math.sin(a) * rr * cy;
                }
            }
        }
        const rotDeg = (d.rot ?? 0) + (shape?.rotDeg ?? 0);
        const cos = Math.cos(rotDeg * DEG);
        const sin = Math.sin(rotDeg * DEG);
        const posOff = shape?.posOffset ?? [0, 0];

        const su = Math.random();
        const speed0 = sampleScalar(d.startSpeed, d.uiLane ? laneDraw(su) : su, nt);
        const speed = speed0 * (cone ? cone[3] : s3 ? s3.flat : 1);
        const lu = Math.random();
        const life = d.uiLane ? laneLife(d.lifetime, lu) : Math.max(d.storyExact ? 1e-4 : MIN_PARTICLE_LIFE, sampleScalar(d.lifetime, lu, nt));
        // ONE per-particle roll drives BOTH size axes, as Unity's `size3D` does - and,
        // just as importantly, it keeps the number of `Math.random()` draws per spawn
        // fixed, so a system that gains a `startSizeY` does not re-phase the seeded
        // simulation of every particle after it.
        const sizeRand = Math.random();
        const size = sampleScalar(d.startSize, sizeRand, nt) * psizeMul();
        const rot = turnAt(d, d.startRotation, Math.random(), nt);
        const draw = jointDraw(d.trail?.joints) ? Math.random() : opPickRoll(d, sizeRand);
        const startCol = s3?.tint ? meshTint(sampleColor(d.startColor, nt, draw), s3.tint) : storyBirth(d, nt, draw);

        const lx = ox + posOff[0];
        const ly = oy + posOff[1];
        let wx = cone ? d.pos[0] + cone[0] : d.pos[0] + lx * cos - ly * sin;
        let wy = cone ? d.pos[1] + cone[1] : d.pos[1] + lx * sin + ly * cos;
        if (s3) {
            wx = d.pos[0] + s3.x;
            wy = d.pos[1] + s3.y;
        }
        if (this.pathShift) {
            wx += this.pathShift[0];
            wy += this.pathShift[1];
        }
        // Cone direction: legacy path rotates the local emission angle by the emitter's flat
        // `rot`. For camera-facing (tilted) cone emitters that `rot` is degenerate noise, so
        // the exporter supplies a faithful screen-space `emitDir`; aim the cone along it (with
        // the authored `angleDeg` spread), bypassing `rot`. Position offset above still uses
        // `rot`. Systems without `emitDir` keep the exact legacy direction.
        let wDir = cone ? cone[2] : dirAng + rotDeg * DEG;
        if (d.emitDir && !cone) {
            const spread = (shape?.angleDeg ?? 0) * DEG;
            wDir = Math.atan2(d.emitDir[1], d.emitDir[0]) + (Math.random() - 0.5) * 2 * spread;
        }
        if (s3) wDir = s3.ang;

        // Edge-clip cull. A static spawn position can be baked for an older, narrower framing
        // and fall outside the live display box (the settled idle box, or the entrance camera's
        // live zoom/pan box) for the whole shot, drawing particles clipped hard at the canvas
        // edge. Reject spawns ENTIRELY outside that box, with a small box-relative margin;
        // partial spawns are left to canvas clipping.
        // Gated on `!this.boneAnchor.boneName` (resolved by `driftWithBone` earlier in this
        // `update()`), not only on `simulationSpace`: an emitter riding a live bone (Virtuosa's
        // `followBone:"L_C_Apple_F"` comet-trail dust) has `wx`/`wy` in the bone's REST frame
        // until the container's bone-follow transform applies, so a screen-box test would
        // wrongly thin the apple trail as it plunges. A static ambient system (Mlynar's rain,
        // whose `boneChain` names are rig labels, not spine bones) has no bone, so `wx,-wy` IS
        // the screen position.
        // Only particles small relative to the box are culled. A large glow/wash anchored far
        // off-frame on purpose (cello's crown backdrop, systems sized 700–1360px) paints into
        // frame: culling cello's panel removed real, game-matching deep-blue content against
        // the game recording. Mlynar's rain tops out around 140–270px.
        const smallEnoughToClip = this.displayBox ? size < 0.5 * Math.min(this.displayBox.width, this.displayBox.height) : false;
        // DIAGNOSTIC (`?nocull=1`): disable the off-screen spawn cull, so "is this silent system
        // silent because it is genuinely OFF-FRAME, or because we are wrongly clipping it?" can
        // be answered directly. A system that is truly off-frame changes no pixel when un-culled.
        // MEASURED: mly 17.405 -> 17.387, cel 17.167 -> 17.177, ska 10.404 -> 10.451 - two-signed
        // and net WORSE, so the cull stays. The corpus census's 56 demanded-but-silent systems
        // are therefore mostly off-frame by authoring, not mis-clipped.
        if (!cullDisabled() && d.simulationSpace === "local" && this.displayBox && !this.boneAnchor.boneName && smallEnoughToClip) {
            const box = this.displayBox;
            // Widen the margin by the particle's own half-size so an edge-adjacent centre
            // isn't hard-culled.
            const margin = 0.05 * Math.max(box.width, box.height) + size / 2;
            const sx = wx;
            const sy = -wy;
            // Trajectory-aware: test the whole spawn->death SEGMENT against the box, not just
            // the spawn point. A stationary particle (speed 0, no vol) degenerates to the exact
            // same point test as before (Mlynar's static rain discs: unchanged, still culled at
            // the widened edge). A particle that DRIFTS toward the box - via its initial velocity
            // AND/OR its `velocityOverLife` (`this.volWorld`, already rotated into world) - now
            // correctly survives if its trajectory ever crosses into the box, even though its
            // spawn point starts outside it (Skadi2's fish-shoal/starlight streak systems have
            // startSpeed 0, so ALL their travel is the vol push - omitting vol here point-culled
            // them at their off-frame spawn). Screen-space velocity: `wx`/`wy` grow by
            // `(cos(wDir),sin(wDir))·speed + volWorld` per second in world Y-up space (see the
            // particle push below); screen Y is negated, so `sy` moves by the negated Y rate.
            const segEndX = sx + (Math.cos(wDir) * speed + (this.volWorld?.x ?? 0)) * life;
            const segEndY = sy - (Math.sin(wDir) * speed + (this.volWorld?.y ?? 0)) * life;
            const segMinX = Math.min(sx, segEndX);
            const segMaxX = Math.max(sx, segEndX);
            const segMinY = Math.min(sy, segEndY);
            const segMaxY = Math.max(sy, segEndY);
            if (segMaxX < box.x - margin || segMinX > box.x + box.width + margin || segMaxY < box.y - margin || segMinY > box.y + box.height + margin) {
                return;
            }
        }

        let p = this.free.pop();
        if (!p) {
            const disp = this.createParticleDisp();
            this.container.addChild(disp);
            p = { x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 0, size: 0, aspectY: 1, rot: 0, rotVel: 0, rand: 0, tumX: 1, tumY: 1, startCol, sprite: disp };
            if (this.tris) p.tri = triHalves(disp as PIXI.Sprite);
            this.pool.push(p);
        }
        p.x = wx;
        p.y = wy;
        p.vx = Math.cos(wDir) * speed;
        p.vy = Math.sin(wDir) * speed;
        let lift: number | undefined;
        // An operator sub-emitter child carries `inheritVelocity` for its seated births alone, whose emitter velocity is the parent particle's.
        if (d.inheritVelocity?.mode === "initial" && d.simulationSpace === "world" && !lawInherits(d) && (d.storyExact || d.subId === undefined || this.seat)) {
            const k = inheritK(d.inheritVelocity);
            const add =
                this.move && d.storyExact
                    ? storyShift(
                          this.container,
                          this.move.v.map((q) => Math.fround(q * k) * (d.emitterUnit ?? 1)),
                      )
                    : [k * this.emitterVel[0], k * this.emitterVel[1]];
            p.vx += add[0];
            p.vy += add[1];
            lift = add[2];
        }
        p.age = 0;
        p.life = life;
        p.size = size;
        // `startSizeY` (Unity size3D): the quad is TALLER than it is wide. Carried as a
        // ratio so the sprite path can stretch only its Y scale; 1 for every uniform system.
        p.aspectY = d.startSizeY ? sampleScalar(d.startSizeY, sizeDraw(d, sizeRand), nt) / Math.max(1e-6, size) : 1;
        if (d.startSizeZ) p.aspectZ = sampleScalar(d.startSizeZ, sizeDraw(d, sizeRand), nt) / Math.max(1e-6, size);
        p.rot = rot; // degrees
        p.rotVel = typeof d.rotOverLifeDegPerSec === "number" ? d.rotOverLifeDegPerSec : 0; // legacy const
        p.rand = Math.random();
        if (d.velocityOverLife?.curveMin) p.volRand = Math.random();
        if (d.velocityOverLife?.curveMin?.[0]?.k) p.volR = [p.volRand ?? 0, Math.random(), Math.random()];
        if (d.forceOverLife?.curveMin) p.forceR = AXIS_DRAWS.map(() => Math.random());
        if (d.sizeOverLifeMin || (d.sizeAxes && (ranged(d.sizeAxes.y) || (d.sizeAxes.z && ranged(d.sizeAxes.z))))) p.solRand = Math.random();
        if (gravityRanged(d)) p.gravRand = Math.random();
        if (d.clampPerParticle) p.clampRand = Math.random();
        if (d.noise?.strengthCurve || d.noise?.strengthYCurve) p.noiseRand = Math.random();
        if (d.volStretch && this.volCurve) {
            const lo = d.velocityOverLife?.curveMin;
            const v = lo ? (p.volR ? axesBetween(lo, this.volCurve, 0, p.volR) : volBetween(lo, this.volCurve, 0, p.volRand ?? 0)) : sampleVolCurve(this.volCurve, 0);
            p.volX = v.x;
            p.volY = v.y;
        }
        [p.tumX, p.tumY] = tumbleOf(d, p.rand, nt);
        p.startCol = startCol;
        const jo = d.trail?.joints;
        if (jo || d.stepAge || this.kids?.some((k) => k.d.emitLaw)) [p.pct, p.inv] = [0, unityRecip(p.life)];
        if (d.stepAge) p.mix = storyMix(d);
        if (jo?.own) p.own0 = s3?.tint ? JOINT_RGBA.map((k) => jointByte(startCol[k])) : jointStart(jo.own.start, draw ?? 0);
        p.sprite.visible = true;
        for (const s of this.subs) if (s.type === "birth") s.emitter.emitAt(p.x, p.y);
        if (this.container.sortableChildren) p.sprite.zIndex = (d.sortMode === 3 ? 1 : -1) * ++this.births;
        if (d.arrayOrder) {
            this.seats ??= new Seats();
            this.seats.add(p);
        }

        // Pooled ropes stay hidden unless this particle rolls a trail.
        const trail = d.trail;
        if (trail && trail.mode !== "ribbon" && this.trailLayer && Math.random() < (trail.ratio ?? 1)) {
            const spare = p.rope ? undefined : this.spareTrails?.pop();
            if (spare) {
                p.trailPts = spare.pts;
                p.rope = spare.rope;
            }
            if (!p.trailPts || !p.rope) {
                p.trailPts = Array.from({ length: d.storyExact ? TRAIL_HIST_MAX + 1 : TRAIL_POINTS }, () => new PIXI.Point(wx, -wy));
                p.rope = this.trailRam ? new RamRope(p.trailPts, 0, this.trailRam, trail.blend === "additive") : new RopeMesh(this.trailTexture ?? this.texture, p.trailPts, trailWidth(trail, p.size, p.rand, d.storyExact));
                p.rope.blendMode = trail.blend === "additive" ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
                this.trailLayer.addChild(p.rope);
            }
            for (const pt of p.trailPts) pt.set(wx, -wy);
            p.hist = [wx, wy, 0];
            if (d.storyExact) p.trailLast = [wx, wy, 0];
            if (trail.joints) [p.hist, p.histZ, p.trailLast] = [[], [], []];
            p.rope.visible = true;
            // Unity's Trails module bounds a ribbon by how long each VERTEX lives:
            // `particleLifetime × trail.lifetime` seconds. Sampled per particle because
            // `trail.lifetime` may be a random range.
            const span = d.storyExact ? storyTrailSpan(trail, p.size) : scalarOf(trail.lifetime, p.rand, 0);
            p.trailLife = Math.max(1e-4, p.life * span);
            // Span this ribbon over the AUTHORED trail length (see `trailSpacing`). Speed
            // includes the constant drift, matching what the stretched-billboard path uses,
            // so a system whose motion comes from `velocityOverLife` rather than
            // `startSpeed` still gets a correctly-sized ribbon.
            const sp0 = Math.hypot(p.vx + (p.volX ?? this.volWorld?.x ?? 0), p.vy + (p.volY ?? this.volWorld?.y ?? 0));
            p.trailSpace = trailSpacing(sp0 * p.life * span, trail.minVertexDistance);
        } else if (p.rope) {
            p.rope.visible = false;
        }
        if (d.startRotation3 || d.rotOverLife3) [p.rx, p.ry] = startTurn3(d, nt);
        if (d.flipRotation) storyFlip(p, Math.random() < d.flipRotation);
        if (s3?.tint && startCol.a === 0) p.age = p.life;
        if (!d.storyExact) {
            if ((d.emitLaw && BORN_STEP_ON) || this.seat) p.born = this.born;
            if (this.kids) p.kid = kidClock();
            p.sheetPick = sheetPicked(d);
            p.mix = storyMix(d);
        }
        if (d.storyExact) {
            p.vz = s3 ? s3.vz * speed0 : undefined;
            p.axis = s3?.axis;
            p.sheetPick = sheetPicked(d);
            p.flip = flipPicked(d);
            if (d.depth) depthBorn(d.depth, p, s3);
            if (d.culling?.anim) cullBorn(d.culling.anim, p, sizeRand, cullLawBox(d));
            if (lift !== undefined && p.vz !== undefined) p.vz += lift;
            if (this.pathShift && this.pathShift.length > 2 && p.z !== undefined) p.z += this.pathShift[2];
            if (d.uiLane && drew) {
                laneBorn(d, d.uiLane, p, drew, su, sizeRand);
                if ((this.laneBatch++ & 3) === 0) this.laneHead = p.pace ?? 0;
                p.paceLead = this.laneHead;
            }
            p.born = this.born;
            if (this.lapping) this.laps = [...(this.laps ?? []), p];
            p.kid = this.kids ? kidClock() : undefined;
            if (this.seat && this.seat.z !== null && p.z !== undefined) p.z += this.seat.z - (d.depth?.z ?? 0);
            if (d.depth?.law) stageLawBorn(d, d.depth, p, this.seat ? (this.seat.ev ?? kidVelocity(this.seat, d.depth.unit)) : this.move?.v, this.seat?.at, drew, laneDraw(su));
        }
    }

    update(dt: number, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): void {
        const d = this.data;
        const frame = dt;
        this.displayBox = displayBox ?? null;
        if (this.waiting?.length && !this.mini) {
            this.mini = true;
            this.update(0, findBone, restBone, displayBox, restAtt);
            this.mini = false;
        }
        // CINEMATIC CLOCK - absolute seconds since the `_Start` began, on the REAL timeline.
        // Advanced before any early-out so it keeps running through the start delay, and NEVER
        // scaled by `simulationSpeed`. See the clock split documented on {@link simSpeedOf}.
        this.cineTime += dt;
        // Whole-emitter colour from the `_Start` clip, resampled each frame (see
        // IParticleSystemData.colorCurve). Null when the clip does not animate this material.
        this.sysColor = d.colorCurve?.length ? sampleColorCurve(d.colorCurve, this.cineTime) : null;
        // MAIN-MODULE CLOCK (`simulationSpeed` + `prewarm`).
        //
        // `simulationSpeed` scales the system's OWN clock, so everything keyed on it - the
        // emission accumulator, particle age, the over-lifetime curves, rotation and velocity -
        // slows or speeds together. The cinematic `delay` deliberately stays on the REAL clock:
        // it is sequencing handed to us by the director/`_Start` gating, not part of the
        // system's simulation, so scaling it would re-time the whole cinematic.
        const speed = simSpeedOf(d);
        const unit = Math.fround(Math.fround(dt) * Math.fround(speed));
        if (d.spawn3?.arcSpeed !== undefined) {
            const now = this.arcTurn?.[0] ?? 0;
            this.arcTurn = [now + Math.fround(Math.fround(dt * speed) * Math.fround(d.spawn3.arcSpeed)), now];
        }
        if (speed !== 1) {
            if (this.time < 0) {
                this.time += dt;
                if (this.time < 0) return;
                dt = this.time; // the slice of this frame left after the delay elapsed
                this.time = 0;
            }
            dt *= speed;
        }
        this.time += dt;
        // Dormant until the cinematic start delay elapses (no emission, no particles yet).
        if (this.time < 0) return;
        if (d.birthSpread && speed === 1 && this.time < dt) dt = this.time;
        if (d.emitLaw) {
            dt = this.mini ? 0 : (this.lawPiece ?? lawStep(unit));
            if (this.lawPiece === undefined && (this.lawLeft > 0 || dt < unit)) this.owed ??= this.lawLeft;
            if (this.lawPiece === undefined && dt < unit) this.time -= unit - dt;
        }
        const warmed = this.warmFrame;
        const tracks = !!d.emitterUnit && (this.lawPiece === undefined || warmed !== undefined) && this.owes === undefined && !this.mini;
        if (tracks) this.move ??= { v: [0, 0, 0] };
        if (tracks && this.move) emitterFeed(this.move, d, warmed ? warmed[0] : frame);
        const held = this.lawWait > 0;
        if (this.lawWait > 0) {
            const left = Math.fround(this.lawWait - dt);
            this.lawWait = left < 0 ? 0 : left;
            if (!(left < 0)) return;
            dt = this.time = -left;
        }
        // A prewarmed LOOPING system opens in steady state. Pre-roll one full `duration`
        // ONCE, the first frame it is live; `duration` is a whole number of loops, so the
        // emission phase and every `time % duration` curve land exactly where they would
        // have, while the particle ages become the steady-state spread instead of empty.
        if (!this.prewarmed && d.prewarmSec !== undefined && prewarmOf(d)) {
            this.prewarmed = true;
            const cine = this.cineTime;
            this.time = storyWarmStart(d.prewarmSec, d.duration);
            if (d.uiLane || d.emitLaw) this.laneT = d.uiWarm || d.emitLaw ? uiWarmClock(d.prewarmSec, d.duration) : Math.fround(this.time);
            d.storyPose?.(true);
            const pace = d.storyPose ? simSpeedOf(d) : speed;
            const warm = storyWarmSteps(d.prewarmSec, d.duration, pace);
            this.once = !!d.trail?.joints;
            for (const [i, h] of warm.steps.entries()) {
                this.owes = warm.owed[i];
                if (d.emitLaw) this.lawPiece = h;
                this.update(h / pace, findBone, restBone, displayBox, restAtt);
                if (this.kids) this.driveKids(h / pace, true, findBone, restBone, displayBox, restAtt);
            }
            if (d.emitLaw) this.lawPiece = undefined;
            this.owes = undefined;
            this.once = false;
            d.storyPose?.(false);
            if (d.uiWarm && !d.uiReplay) {
                this.clearLive();
                if (d.emitLaw) this.lawWarm(frame, warm.left, findBone, restBone, displayBox, restAtt);
                else for (const h of uiWarmSteps(warm.left, dt, d.duration)) this.update(h, findBone, restBone, displayBox, restAtt);
                this.cineTime = cine;
                return;
            }
            this.time += dt;
            this.cineTime = cine;
            this.owed = warm.left;
        }
        if (!this.prewarmed && prewarmOf(d)) {
            this.prewarmed = true;
            // Pre-roll EXACTLY one `duration` of SYSTEM time. The step adapts so the
            // PREWARM_MAX_STEPS cap can never truncate the roll (a truncated roll leaves the
            // system short of steady state, which is precisely the error this is here to avoid),
            // and the final step is partial so the total lands on `duration` rather than on the
            // next whole multiple of the step.
            const step = Math.max(PREWARM_STEP, d.duration / PREWARM_MAX_STEPS);
            // The recursive call re-applies `speed`, so hand it real-time steps that scale back
            // to `step` of system time.
            const clock = this.time;
            // Unity's prewarm populates particles WITHOUT advancing playback time - the system
            // still reports t=0 when the cinematic starts. Restore BOTH clocks afterwards, or
            // every curve keyed on absolute cinematic seconds (the `scaleCurve` fed through
            // `driftWithBone`) runs a whole `duration` late.
            const cine = this.cineTime;
            for (let rolled = 0; rolled < d.duration; rolled += step) {
                this.update(Math.min(step, d.duration - rolled) / speed, findBone, restBone, displayBox, restAtt);
            }
            this.time = clock;
            this.cineTime = cine;
        }
        // Scale-in curves run on `cineTime`, the real cinematic clock, not the system clock.
        driftWithBone(this.container, d.boneChain, d.pos, d.simulationSpace, findBone, this.boneAnchor, restBone, this.follow, d.scaleCurve ? d : undefined, this.cineTime, restAtt);
        if (tracks && this.move && !d.storyExact) operatorFeed(this.move, this.container, d, warmed ? warmed[0] : frame);
        // World-space systems leave their particles behind as the emitter travels on.
        const before = d.distancePath || d.birthSpread ? this.worldSpace.prev : null;
        if (d.simulationSpace === "world") holdWorldSpace(this.container, this.worldSpace, this.pool, d.storyRoot);
        else if (d.trail?.joints && d.trail.worldSpace) holdWorldSpace(this.container, this.trailSpace, this.pool.map(jointHeld), d.storyRoot);
        if (d.localSpun && this.depthClock)
            storySpun(
                d,
                this.depthClock,
                this.pool.filter((p) => p.sprite.visible),
            );

        if (d.uiLane && this.seats) {
            const live = this.seats.live;
            for (let i = 0; i < live.length; i++) live[i].paceLead = live[i & ~3].pace;
            this.laneBatch = 0;
        }
        // Retire particles that expire THIS frame, before emitting.
        //
        // Unity's ParticleSystem ages and retires particles ahead of emission, so a slot
        // freed this frame is refillable the same frame. Our step loop runs AFTER emission
        // (it has to - it applies the frame's forces), which meant a system sitting at
        // `maxParticles` saw its cap still occupied by a corpse: `spawn()` refused, the
        // accumulator had already been consumed, and the system waited a WHOLE accumulator
        // period. At `rate = 1/s` that is a one-second late respawn.
        //
        // For a sparse emitter the lag is the entire cadence, not a detail. Skadi the
        // Corrupting Heart's sweeping streak is `maxParticles:1`, rate 1/s, lifetime 4s: its
        // particle dies at t≈5 and the replacement should be born the same instant, but we
        // deferred it to t≈6 - so at t=6 the streak is still off the right edge while the
        // game already has it crossing mid-frame, and every later cycle inherits the drift.
        //
        // Emission that arrives while the cap is genuinely full is still DROPPED, not
        // queued (`spawn()` returns early and the accumulator stays spent) - that is Unity's
        // behaviour and the reason this is an ordering fix rather than a queueing one.
        for (const p of RETIRE_BEFORE_EMIT ? this.pool : []) {
            if (!p.sprite.visible || !seatDies(this.seats ?? this.data.stepAge, p, dt)) continue;
            for (const s of this.subs) if (s.type === "death") s.emitter.emitAt(p.x, p.y);
            p.sprite.visible = false;
            if (p.rope) this.retireRope(p, p.age);
            p.age = p.life;
            this.free.push(p);
            this.seats?.drop(p);
        }

        const roams = tracks && d.emitLaw && !held && !this.subOnly && (d.looping || this.laneT < Math.fround(d.duration)) && lawStep(warmed ? warmed[1] : unit) >= Math.fround(1e-5);
        const playing = d.emitLaw ? d.looping || emitOn(this.laneT, dt, d.duration) : d.looping || (d.birthSpread ? this.time < d.duration : this.time <= d.duration);
        if (!playing && d.emitLaw) this.laneT = Math.fround(d.duration);
        // `rateOverDistance`: trail emission per px of emitter travel (the container
        // moves when the rig rides a bone - Virtuosa's comet sheds dust down the
        // shaft). Measured on the container position, whichever follow path drives it.
        const ep = { x: this.container.position.x, y: this.container.position.y };
        const moved = this.lastEmitterPos ? Math.hypot(ep.x - this.lastEmitterPos.x, ep.y - this.lastEmitterPos.y) : 0;
        if (d.inheritVelocity?.mode === "initial" && d.simulationSpace === "world") {
            const at = emitterAt(this.container, d.pos);
            if (this.lastEmitterAt && dt > 0) this.emitterVel = [(at[0] - this.lastEmitterAt[0]) / dt, -(at[1] - this.lastEmitterAt[1]) / dt];
            this.lastEmitterAt = at;
        }
        this.lastEmitterPos = ep;
        let path: { back: [number, number]; moved: number } | null = null;
        if ((d.distancePath || d.birthSpread) && d.simulationSpace === "world") {
            const at = emitterAt(this.container, d.pos);
            path = { back: pathBack(before, this.worldSpace, d.pos), moved: this.lastPathAt ? Math.hypot(at[0] - this.lastPathAt[0], at[1] - this.lastPathAt[1]) : 0 };
            this.lastPathAt = at;
        }
        if (this.mini) for (const b of this.waiting?.splice(0) ?? []) this.sit(b);
        if (roams && this.move) this.roam(warmed ? warmed[1] : unit, speed, this.move);
        if (playing && !this.subOnly) {
            // Loop-wrap accumulator restart (see loopAccReset). Compared against the PREVIOUS
            // frame's cycle position, so it fires exactly once per wrap, before this frame's
            // contribution is added.
            if (loopAccReset() && d.looping && d.duration > 0 && this.time % d.duration < this.lastCycleT) this.emitAcc = 0;
            const travel = path ? path.moved : moved;
            const rod = d.emitLaw && d.emitterUnit ? 0 : d.birthSpread && d.rateOverDistance ? sampleScalar(d.rateOverDistance, 0.5, cycleAt(d, this.time)) : this.rodRate;
            const far = d.birthSpread && rod > 0 && travel > 0 ? rod * travel * simSpeedOf(d) : 0;
            if (far) this.shed(far, dt, path?.back);
            const acc0 = this.emitAcc;
            const law = d.emitLaw ? emitCount(this.laneT, this.emitAcc, dt, d.duration, lawRate(d, this.rate, this.time)) : null;
            const lane = d.uiLane && !law ? laneCount(this.laneT, this.emitAcc, Math.fround(dt), d.duration, emissionRate(d, this.rate, this.time, true)) : law;
            if (lane) [this.laneT, this.emitAcc] = lane;
            else this.emitAcc += emissionRate(d, this.rate, this.time, true) * dt;
            if (!far && rod > 0 && travel > 0) this.emitAcc += rod * travel;
            const added = lane ? lane[2] : this.emitAcc - acc0;
            const arc = d.shape?.cone3d?.arcMode ?? (d.spawn3?.arcMode === 3 ? "burstSpread" : undefined);
            const batch = arc ? Math.floor(this.emitAcc) : 0;
            const pace = this.arcTurn ? [added < 1e-4 ? 1 : 1 / added, this.emitAcc - Math.floor(this.emitAcc), 0] : null;
            const share = lane ? [lane[3], this.emitAcc - Math.floor(this.emitAcc)] : d.birthSpread ? [added < 1e-4 ? 1 : 1 / added, this.emitAcc - Math.floor(this.emitAcc)] : null;
            for (let k = 0; this.emitAcc >= 1; k++) {
                this.emitAcc -= 1;
                if (arc) {
                    const m = Math.max(batch, k + 1);
                    this.arcBatch = [k, m];
                    const from = Math.max(0, this.time - dt);
                    this.arcClock = cycleClock(d, from + ((this.time - from) * (k + 1)) / m);
                }
                if (path && added > 0) {
                    const f = (k + 1 - acc0) / added;
                    this.pathShift = [(1 - f) * path.back[0], (1 - f) * path.back[1]];
                }
                if (pace && this.arcTurn) this.arcLoop = arcShare(this.arcTurn, pace);
                if (share) {
                    const s = Math.min(1, Math.max(1e-6, share[0] * (share[1] + k)));
                    this.born = lane ? laneShare(share[0], share[1], k, dt) : s * dt;
                    if (path) this.pathShift = [s * path.back[0], s * path.back[1]];
                }
                this.spawn();
            }
            this.pathShift = null;
            this.born = share ? (lane ? laneShare(0, 0, 0, dt) : 1e-6 * dt) : undefined;
            const cycleT = d.duration > 0 ? this.time % d.duration : this.time;
            // A magnitude check false-fires immediately after delayed activation;
            // only a genuine modulo wrap starts a new burst cycle.
            if (d.duration > 0 && cycleT < this.lastCycleT) this.firedBursts.clear();
            this.lastCycleT = cycleT;
            this.stepFired?.clear();
            const fire = law && d.emitRepeat ? d.emitRepeat.map((r) => repeatFires(law[4], law[5], d.duration, r)) : null;
            for (const burst of d.emission?.bursts ?? []) {
                const key = Math.floor(this.time / (d.duration || 1)) * 1000 + burst.t;
                if (fire ? !!burst.src?.some((s) => fire[s] && !this.stepFired?.has(s)) : law ? emitBurst(law[4], law[5], d.duration, burst.t) : cycleT >= burst.t && !this.firedBursts.has(key)) {
                    this.firedBursts.add(key);
                    if (burst.src) this.stepFired ??= new Set();
                    const live = burst.src && this.stepFired ? burstOnce(burst.src, this.stepFired, fire) : null;
                    const drawn = burst.draws ? burstDraw(burst.draws, live) : live ? (burst.parts ?? [burst.count]).map((c, i) => (live[i] ? c : 0)) : null;
                    const n = Math.min(drawn ? drawn.reduce((a, b) => a + b, 0) : burst.count, capOf(d));
                    const parts = drawn ?? burst.parts ?? [n];
                    for (let i = 0, p = 0, from = 0; i < n; i++) {
                        if (arc) {
                            while (p < parts.length - 1 && i >= from + parts[p]) from += parts[p++];
                            this.arcBatch = [i - from, Math.min(parts[p], n - from)];
                            this.arcClock = burst.t;
                        }
                        if (pace && this.arcTurn) this.arcLoop = arcShare(this.arcTurn, pace);
                        this.spawn();
                    }
                }
            }
            this.born = undefined;
        }

        // gravity is exported as gravityModifier×100; true accel = value×9.81 px/s², downward (−Y).
        const grav = d.gravity ? (sampleScalar(d.gravity, 0.5, 0) * 9.81) / (d.gravityWorld ? this.unitScale : 1) : 0;
        const gravK = 9.81 / (d.gravityWorld ? this.unitScale : 1);
        const gravT = d.gravityPerParticle ? cycleAt(d, this.time) : 0;
        const force = worldForceOverLife(d);
        const noise = d.noise;
        const trail = d.trail;
        const trailMinD = trail?.minVertexDistance || (segOf(trail) ? 0 : 1);
        if (this.trailRam) ramTick(this.trailRam, this.time, this.cineTime);
        if (this.trailRam && trail?.clipTint !== undefined) storyTrailTint(this.trailRam, trail);
        const volConst = this.volWorld;
        const volCurve = this.volCurve;
        const volMin = volCurve ? (d.velocityOverLife?.curveMin ?? null) : null;
        const forceCurve = d.forceOverLife?.curve ?? null;
        const forceMin = forceCurve ? (d.forceOverLife?.curveMin ?? null) : null;
        const dc = d.depth ? depthTick(d, d.depth, this.depthClock, this.time, dt, this.pool.length > this.free.length) : null;
        this.depthClock = dc;
        this.cam = d.depth && d.stretchHead ? storyCamera(this.container, d.depth.cam) : null;
        if (trail?.joints) [this.jointCam, J.single] = [storyCamera(this.container, trail.joints.cam), !!d.stepAge];
        const whole = dt;
        const laneAt = d.uiLane?.mods ? this.laneTick(d.uiLane, d.uiLane.mods, whole, this.pool.length > this.free.length) : null;
        const anim = d.storyExact && d.spawn3?.lin ? (d.culling?.anim ?? null) : null;
        const cullK = anim && !cullLawBox(d) ? this.cullTick(anim, whole, this.pool.length > this.free.length) : null;
        const cullInv = anim && d.spawn3 ? inv3(d.spawn3.lin) : UNIT_LIN;
        if (dc && cullK) [dc.at, dc.scroll] = [cullK.off.map((v) => Math.fround(Math.fround(v) * 100)), cullK.scroll];
        const lawAt = d.depth?.law ? stageLawTick(this.lawWorld, d.depth.law, whole, this.pool.length > this.free.length, d, d.depth, stageLawClock(d, this.laneT, this.time)) : null;
        if (lawAt) this.lawWorld = lawAt;
        if (this.kids && !this.mini) this.due = this.owes ?? whole + (this.owed ?? 0);
        for (const p of this.pool) {
            if (!p.sprite.visible || (this.mini && p.born === undefined)) continue;
            const fresh = p.born !== undefined;
            const dt = p.born ?? whole;
            if (p.born !== undefined) p.born = undefined;
            const pct0 = p.pct;
            p.age += dt;
            if (p.inv) p.pct = unityAge(p.pct ?? 0, dt, p.inv);
            if (seatDies(this.seats ?? this.data.stepAge, p, 0)) {
                for (const s of this.subs) if (s.type === "death") s.emitter.emitAt(p.x, p.y);
                p.sprite.visible = false;
                if (p.rope) this.retireRope(p);
                this.free.push(p);
                this.seats?.drop(p);
                continue;
            }
            const lf = lifeOf(d, p);
            const lf0 = d.stepAge ? pctLife(pct0) : Math.max(0, lf - dt / p.life);
            const lfm = d.stepAge || (STEP_START_ON && !d.storyExact) ? lf0 : lf;
            p.vy -= (d.gravityPerParticle ? sampleScalar(d.gravity, p.gravRand ?? 0.5, gravT) * gravK : grav) * dt;
            const push = forceCurve ? storyForce(forceMin, forceCurve, lf0, p.forceR) : force;
            if (push && !dc) {
                p.vx += push.x * dt;
                p.vy += push.y * dt;
            }
            // Limit velocity over lifetime: damp the particle's speed toward the
            // curve-sampled ceiling (Unity ClampVelocityModule). Reins the star
            // glint's hot startSpeed burst into a tight stationary cluster.
            if (d.velocityClamp && !dc) {
                const limit = sampleScalar(d.velocityClamp.magnitude, p.clampRand ?? 0.5, d.storyExact || !STEP_START_ON ? lf : lf0);
                const spd = p.vz === undefined ? Math.hypot(p.vx, p.vy) : Math.hypot(p.vx, p.vy, p.vz);
                if (spd > limit && spd > 0) {
                    const k = limit / spd;
                    p.vx = lerp(p.vx, p.vx * k, d.velocityClamp.dampen);
                    p.vy = lerp(p.vy, p.vy * k, d.velocityClamp.dampen);
                    if (p.vz !== undefined) p.vz = lerp(p.vz, p.vz * k, d.velocityClamp.dampen);
                }
            }
            // The drift push: per-lifetime when the exporter supplied a curve (the vector
            // TURNS over the particle's life - Skadi2 iteration's crown ring closes a
            // circle a single constant flattened into a straight line), else the constant.
            const vol = volCurve ? (volMin ? (p.volR ? axesBetween(volMin, volCurve, lfm, p.volR) : volBetween(volMin, volCurve, lfm, p.volRand ?? 0)) : sampleVolCurve(volCurve, lfm)) : volConst;
            if ((volCurve && d.volStretch) || d.alignVelocity) {
                p.volX = vol?.x;
                p.volY = vol?.y;
            }
            if (d.velocityClamp?.drag && !dc) [p.vx, p.vy] = storyDrag(d.velocityClamp, [p.vx, p.vy, 0], [vol?.x ?? 0, vol?.y ?? 0, 0], p.size * storyGrow(d, lf0, p.solRand), p.clampRand ?? 0.5, lf, dt);
            if (anim && cullK) p.cullAnim = cullAnimOf(d, anim, cullK, cullInv, p, pct0 ?? 0, dt);
            if (lawAt && d.depth?.law && p.nzBody) stageLawStep(d, d.depth, d.depth.law, lawAt, p, pct0 ?? 0, dt, fresh);
            else if (dc && d.depth) depthStep(d, d.depth, dc, p, lf0, dt, p.size * storyGrow(d, lf0, p.solRand));
            else {
                p.x += (p.vx + (vol?.x ?? 0)) * dt;
                p.y += (p.vy + (vol?.y ?? 0)) * dt;
            }
            if (d.uiLane?.mods && p.lane && d.spawn3) {
                const mod = d.depth?.pace ? laneMinMax(d.depth.pace, laneDraw(p.paceLead ?? 0)) : 1;
                if (laneAt) {
                    lanePreStep(d.uiLane.mods, p.lane, laneAt, p.pct ?? 0, dt, mod, p.size);
                    laneMove(p.lane, mod, dt, fresh);
                    laneSized(d.uiLane.mods, p.lane, p.pct ?? 0);
                } else this.container.renderable = false;
                p.zl = p.lane.p[2];
                laneDrawn3(d, d.spawn3, p, p.lane.p);
            } else if (d.uiLane && p.zl !== undefined) p.zl = laneStep(p.zl, p.vzl ?? 0, d.depth?.pace ? laneMinMax(d.depth.pace, laneDraw(p.paceLead ?? 0)) : 1, dt, fresh);
            if (noise && !dc) {
                const f = noise.frequency * 0.002;
                const ph = this.time * noise.scrollSpeed;
                const [sx, sy] = noise.strengthCurve || noise.strengthYCurve ? noiseStrength(noise, p, lf) : [noise.strength, noise.strengthY ?? noise.strength];
                p.x += fbmNoise(p.x * f + ph, p.y * f + p.rand * 17) * sx * dt;
                p.y += fbmNoise(p.y * f + ph + 3.1, p.x * f + p.rand * 17 + 9.3) * sy * dt;
            }
            // Integrate the authored angular-velocity curve; `rotVel` carries the legacy
            // bare-number constant so old exports are bit-for-bit unchanged.
            if (p.kid && this.kids)
                storyBear(
                    this.kids,
                    this.container,
                    p.kid,
                    p.age,
                    [p.x, p.y, dc ? (p.z ?? 0) : null],
                    dc ? [p.vx + (p.volX ?? 0), p.vy + (p.volY ?? 0), (p.vz ?? 0) + (p.volZ ?? 0)] : [p.vx + (vol?.x ?? 0), p.vy + (vol?.y ?? 0), 0],
                    dt,
                    p.life,
                    this.due,
                    p.pct,
                    p.inv,
                    dc ? kidWord(d, p) : undefined,
                    dc ? kidPlaceWord(d, p) : undefined,
                    dc ? kidLocalWord(d, p) : undefined,
                );
            p.rot += (p.rotVel || rotRateAt(d.rotOverLifeDegPerSec, p.rand, lfm)) * (p.back ? -dt : dt);
            turn3(d, p, lfm, p.back ? -dt : dt);

            const lfd = d.uiNode === undefined || !d.stepAge ? lf : jointAge(p.pct ?? 0, p.inv ?? 1);
            const sz1 = p.size * (d.sizeOverLifeMin ? storyGrow(d, lfd, p.solRand) : d.sizeOverLife ? sampleCurve(d.sizeOverLife, lfd) : 1);
            const sz0 = p.nzSize === undefined ? sz1 : sz1 * p.nzSize;
            const sides = d.sizeAxes ? storySides(d, sz0, p.size * p.aspectY, lfd, p.solRand, p.nzSize) : null;
            const sz = sides ? sides[0] : d.maxWorldSize ? Math.min(sz0, d.maxWorldSize / Math.max(1, p.aspectY)) : sz0;
            const over = lifeOver(d, p);
            if (sides) [p.szY, p.lenY] = [over ? 0 : sides[1], sides[2]];
            if (d.sizeAxes?.z) p.szZ = over ? 0 : p.size * (p.aspectZ ?? 1) * sampleScalar(d.sizeAxes.z, p.solRand ?? 0, lfd) * (p.nzSize ?? 1);
            if (d.stretchHead && d.maxWorldSize) p.lenSz = sz0;
            // Unity multiplies startColor × colorOverLifetime (both RGB and alpha).
            // Using colorOverLife alone discards the emitter's authored tint and
            // alpha - for Logos/Pozëmka that turned dim coloured glows (startColor
            // alpha 0.2–0.68) into full-bright white, blowing out the character.
            const lifeCol = d.colorOverLife ? sampleColor(d.colorOverLife, lf, p.mix ?? p.rand) : { r: 1, g: 1, b: 1, a: 1 };
            const own = bakeOwn(d, p, p.startCol) ?? storyOwn(d, p, p.startCol, lf) ?? { r: p.startCol.r * lifeCol.r, g: p.startCol.g * lifeCol.g, b: p.startCol.b * lifeCol.b, a: p.startCol.a * lifeCol.a };
            // …and by the material's doubled `_TintColor` (see IParticleSystemData.tint);
            // absent (the neutral) for all but a handful of systems.
            //
            // An ENTRANCE material-colour curve REPLACES that static tint while it runs: the
            // exporter resolved the curve against the same value, so multiplying both would
            // apply it twice. Sampled on the CINEMATIC clock (absolute seconds since `_Start`),
            // not per-particle life - this is the clip fading the whole emitter, which is why a
            // system the cinematic switches off used to keep drawing at full strength.
            // `abTint` is the alpha-blend half of the same x2, off by default. The alpha term
            // is clamped rather than doubled-then-used, matching `SV_Target0.w`.
            const ab = abTintOn() && !d.tint ? d.abTint : null;
            const mt = this.sysColor ?? d.tint ?? (ab ? ([ab[0] * 2, ab[1] * 2, ab[2] * 2, Math.min(1, ab[3] * 2)] as [number, number, number, number]) : undefined);
            const col = {
                r: own.r * (mt ? mt[0] : 1),
                g: own.g * (mt ? mt[1] : 1),
                b: own.b * (mt ? mt[2] : 1),
                a: own.a * (mt ? mt[3] : 1),
            };
            // NOTE - "over-bright rescue" MEASURED AND REJECTED (2026-08-03). `rgbToHex` feeds
            // PIXI's `Sprite.tint`, an 8-bit RGB word, so any channel the material's ×2
            // `_TintColor` pushes past 1.0 is truncated: Mlynar's campfire emitters are
            // startColor (1.00, 0.25, 0.12) × tint 2.0 = (2.0, 0.5, 0.24) and draw as
            // (1.0, 0.5, 0.24), losing the whole red doubling. Under ADDITIVE blending that
            // excess can be moved into the float alpha with no change to the product
            // (`rgb /= max`, `alpha *= max`, applied only where `a × max` still fits so the
            // trade stays an identity). It works exactly as intended and is still WRONG:
            // recovering that energy costs Mlynar 17.525 -> 17.687. The clamp is not what stops
            // his lights glaring - the game simply does not show the extra energy, which is the
            // same over-saturation these glare items keep showing. Don't re-derive it.
            const vcol = this.storyHdr ? own : col;
            if (this.storyHdr) this.storyHdr.set(mt ?? STORY_HDR_ONE);
            const hex = rgbToHex(vcol);
            const alpha = Math.max(0, Math.min(1, vcol.a));
            this.applyDisp(p.sprite, p, over ? 0 : sz, hex, alpha, lf);

            // Trail: lay down a vertex once the head has moved `minVertexDistance` (Unity's
            // SAMPLING threshold), drop vertices older than the authored vertex lifetime
            // (Unity's LENGTH bound), then resample what survives into the fixed rope budget.
            //
            // Spacing alone cannot express this. With one sample per frame max, a ribbon
            // recorded at a fixed spacing always spans TRAIL_POINTS FRAMES once the particle
            // outruns that spacing - 0.4 s at a 33 ms tick, whatever was authored. Skadi's
            // `xian` threads author 2.0 s × 0.05 = 0.1 s and so drew 4× too long, and the
            // error scaled with frame rate rather than with the data.
            // (Ribbon mode has no per-particle history - see the rebuild below.)
            if (trail?.joints && this.ribbon) p.joint = { size: sz0, own: jointMine(trail.joints, p.own0, jointClock(p, lf), p.startCol, lifeCol) };
            if (trail?.joints && p.rope instanceof RamRope && p.rope.visible && p.hist && p.histZ && p.trailLast) {
                layJoint(p.hist, p.histZ, p.trailLast, p.x, p.y, p.z ?? 0, p.age, trail.joints.min, simSpeedOf(d) / STORY_TRAIL_HZ, p.trailLife ?? 0, trail.joints.inv, this.once);
                jointRope(p.rope, trail, this.jointCam, p.hist, p.histZ, [p.x, p.y, p.z ?? 0], p.age, p.trailLife ?? 0, sz0, p.rand, jointClock(p, lf), jointMine(trail.joints, p.own0, jointClock(p, lf), p.startCol, lifeCol));
                continue;
            }
            if (trail && trail.mode !== "ribbon" && p.rope?.visible && p.hist && p.trailPts) {
                const dx = p.x - p.hist[0];
                const dy = p.y - p.hist[1];
                // `?trailmodel=span` restores the superseded frame-bounded model for a same-batch
                // A/B. Diagnostic only; the age model is the shipped default.
                const spanMode = TRAIL_W_DIAG.spanModel;
                const step = spanMode ? (p.trailSpace ?? trailMinD) : trailMinD;
                if (p.trailLast && !spanMode) layStoryTrail(p.hist, p.trailLast, p.x, p.y, p.age, trail.minVertexDistance || 0);
                else if (dx * dx + dy * dy >= step * step) {
                    p.hist.unshift(p.x, p.y, p.age);
                    if (p.hist.length > (spanMode ? TRAIL_POINTS : histCap(trail)) * 3) p.hist.length = (spanMode ? TRAIL_POINTS : histCap(trail)) * 3;
                }
                // Polyline = the LIVE head, then every committed vertex still inside its
                // lifetime. The head is kept separate from `hist` so the distance test above
                // keeps measuring against the last COMMITTED vertex; folding it in would
                // re-arm the test every frame and defeat `minVertexDistance`. One expired
                // vertex is retained so the tail interpolates to where it is rather than
                // snapping back a whole sample interval.
                if (spanMode) {
                    p.trailPts[0].set(p.x, -p.y);
                    for (let i = 1; i < TRAIL_POINTS; i++) {
                        const hi = i * 3;
                        if (hi + 1 < p.hist.length) p.trailPts[i].set(p.hist[hi], -p.hist[hi + 1]);
                        else p.trailPts[i].copyFrom(p.trailPts[i - 1]);
                    }
                } else {
                    const cutoff = p.age - (p.trailLife ?? 0);
                    const committed = p.hist.length / 3;
                    TRAIL_LINE[0] = p.x;
                    TRAIL_LINE[1] = p.y;
                    if (segOf(trail)) TRAIL_AGE[0] = p.age;
                    let n = 1;
                    for (let i = 0; i < committed; i++) {
                        TRAIL_LINE[n * 2] = p.hist[i * 3];
                        TRAIL_LINE[n * 2 + 1] = p.hist[i * 3 + 1];
                        if (segOf(trail)) TRAIL_AGE[n] = p.hist[i * 3 + 2];
                        n++;
                        if (p.hist[i * 3 + 2] < cutoff) break;
                    }
                    if (p.trailLast) p.hist.length = (n - 1) * 3;
                    resampleTrail(TRAIL_LINE, n, p.trailPts, segOf(trail));
                }
                // Width follows the particle's CURRENT size so a ribbon grows and fades with
                // `sizeOverLife`, and drives the geometry rebuild SimpleRope's autoUpdate did.
                p.rope.setWidth(trailWidth(trail, sz, p.rand, d.storyExact), trail.taper ? (u) => scalarOf(trail.widthOverTrail, p.rand, u) : undefined);
                // `?trailcol=1`: the ribbon takes the particle's START colour, not its faded
                // current colour (default OFF, see TRAIL_START_COLOR).
                //
                // Unity's trail carries its OWN colour (`colorOverLifetime` / `colorOverTrail`);
                // `inheritParticleColor` multiplies in the emitter's particle colour, not the
                // head's `colorOverLifetime` fade. Handing the rope the sprite's current `hex`/
                // `alpha` makes the whole ribbon vanish the moment the head fades out, even while
                // metres of it are still on screen.
                //
                // Skadi the Corrupting Heart's red beam is exactly that: a ~3000px ribbon whose
                // head has faded (its gradient hits alpha 0 at 69% of life and stays there), so
                // we drew the entire streak at alpha 0.000 through t=6..7 while the game shows
                // two bright red beams crossing the full frame. `RibbonTrail` already does
                // `inheritParticleColor ? p.startCol : white`.
                const towned = (trail.inheritParticleColor ?? true) && TRAIL_START_COLOR;
                const tlife = trail.colorOverLifetime ? sampleColor(trail.colorOverLifetime, lf, p.rand) : null;
                const tcol = TRAIL_START_COLOR
                    ? {
                          r: (towned ? p.startCol.r : 1) * (tlife ? tlife.r : 1) * (mt ? mt[0] : 1),
                          g: (towned ? p.startCol.g : 1) * (tlife ? tlife.g : 1) * (mt ? mt[1] : 1),
                          b: (towned ? p.startCol.b : 1) * (tlife ? tlife.b : 1) * (mt ? mt[2] : 1),
                          a: (towned ? p.startCol.a : 1) * (tlife ? tlife.a : 1) * (mt ? mt[3] : 1),
                      }
                    : { r: col.r, g: col.g, b: col.b, a: col.a };
                p.rope.tint = rgbToHex(tcol);
                p.rope.alpha = Math.max(0, Math.min(1, tcol.a));
                if (p.rope instanceof RamRope) p.rope.paint(trail, lf, p.rand, { r: p.startCol.r * lifeCol.r, g: p.startCol.g * lifeCol.g, b: p.startCol.b * lifeCol.b, a: p.startCol.a * lifeCol.a });
            }
        }

        if (this.afterTrails) {
            this.spareTrails ??= [];
            const spare = this.spareTrails;
            this.afterTrails = this.afterTrails.filter((o) => {
                if (ageAfterTrail(o, dt)) return true;
                o.rope.visible = false;
                spare.push({ rope: o.rope, pts: o.pts });
                return false;
            });
        }

        this.seats?.settle();
        // Ribbon mode: one polyline through the system's live particles, OLDEST first
        // (Unity's threading order, and the direction `colorOverTrail`/`widthOverTrail`
        // are sampled along). Rebuilt from scratch each frame - the control points are
        // the particles themselves, so there is no history to keep.
        if (this.ribbon) {
            const live = this.pool.filter((q) => q.sprite.visible);
            live.sort((q1, q2) => q2.age - q1.age);
            if (trail?.joints)
                this.ribbon.joints(
                    (this.seats?.live ?? live).flatMap((q) => (q.joint ? [ribbonPoint(q, q.z ?? 0, q.joint.size, q.joint.own)] : [])),
                    this.jointCam,
                    !!this.seats,
                );
            else this.ribbon.rebuild(live);
        }
        const live = this.tris && this.seats?.live;
        if (this.tris && live) this.tris.halves = uiTriOrder(d, live);
        else if (this.seats && d.sortMode) for (const [i, p] of this.seats.order(d, seatFrameOf(d, this.container)).entries()) p.sprite.zIndex = i;
        else if (d.sortMode === 1 || d.sortMode === 4) for (const p of this.pool) if (p.sprite.visible) p.sprite.zIndex = -(p.z ?? 0);
        if (this.laps && !this.mini) {
            for (const p of this.laps) p.born = whole;
            this.laps = undefined;
            this.mini = true;
            this.update(0, findBone, restBone, displayBox, restAtt);
            this.mini = false;
        }
    }

    private clearLive(): void {
        for (const p of this.pool) {
            if (!p.sprite.visible) continue;
            p.sprite.visible = false;
            if (p.rope) this.retireRope(p);
            this.free.push(p);
            this.seats?.drop(p);
        }
        this.seats?.settle();
    }

    /** A counted prewarm system's first unskipped canvas frame: Simulate(dt + min(duration, 10)) at the system's speed on top of the pre-roll's leftover, in the engine's steps; under 1e-6 waits for the next frame. */
    private lawWarm(dt: number, left: number, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): void {
        const f = Math.fround;
        const d = this.data;
        const speed = simSpeedOf(d);
        const span = f(f(dt) + Math.min(f(d.duration), 10));
        const unit = f(span * f(speed));
        const step = lawStep(unit);
        const set = d.storySet;
        if (d.emitterUnit && set) {
            const k = d.emitterUnit;
            this.move = { at: [0, 1, 2].map((j) => f((set[j] ?? 0) / k)), v: [0, 0, 0] };
            this.warmFrame = [span, unit];
        }
        let owed = f(f(left) + unit);
        while (owed >= LANE_FLOOR) {
            const s = owed < step ? owed : step;
            this.lawPiece = s;
            this.update(s / speed, findBone, restBone, displayBox, restAtt);
            this.warmFrame = undefined;
            owed = f(owed - s);
        }
        this.lawPiece = undefined;
        this.lawLeft = owed;
        this.owed = undefined;
    }

    /** A story trail with `dieWithParticles` false keeps its vertices after the particle dies, coloured as at death. */
    private retireRope(p: IParticle, clock = p.life): void {
        const d = this.data;
        const trail = d.trail;
        if (!p.rope) return;
        if (!(d.storyExact && trail && trail.dieWithParticles === false && p.rope.visible && p.hist && p.trailPts)) {
            p.rope.visible = false;
            return;
        }
        if (!trail.joints) p.hist.unshift(p.x, p.y, p.life);
        const lc = d.colorOverLife ? sampleColor(d.colorOverLife, 1, p.mix ?? p.rand) : { r: 1, g: 1, b: 1, a: 1 };
        const own = { r: p.startCol.r * lc.r, g: p.startCol.g * lc.g, b: p.startCol.b * lc.b, a: p.startCol.a * lc.a };
        if (p.rope instanceof RamRope) p.rope.paint(trail, 1, p.rand, own);
        else {
            const ab = abTintOn() && !d.tint ? d.abTint : null;
            const mt = this.sysColor ?? d.tint ?? (ab ? ([ab[0] * 2, ab[1] * 2, ab[2] * 2, Math.min(1, ab[3] * 2)] as [number, number, number, number]) : undefined);
            const tl = trail.colorOverLifetime ? sampleColor(trail.colorOverLifetime, 1, p.rand) : { r: 1, g: 1, b: 1, a: 1 };
            const inh = trail.inheritParticleColor ?? true;
            const ch = (k: "r" | "g" | "b" | "a", i: number) => (inh ? own[k] : 1) * tl[k] * (mt ? mt[i] : 1);
            p.rope.tint = rgbToHex({ r: ch("r", 0), g: ch("g", 1), b: ch("b", 2), a: ch("a", 3) });
            p.rope.alpha = Math.max(0, Math.min(1, ch("a", 3)));
        }
        const sz = p.size * (d.sizeOverLife ? sampleCurve(d.sizeOverLife, 1) : 1);
        this.afterTrails ??= [];
        this.afterTrails.push({
            rope: p.rope,
            pts: p.trailPts,
            hist: p.hist,
            age: trail.joints ? clock : p.life,
            life: p.trailLife ?? 0,
            width: trailWidth(trail, sz, p.rand, true),
            taper: trail.taper ? (u) => scalarOf(trail.widthOverTrail, p.rand, u) : undefined,
        });
        if (trail.joints && p.histZ)
            this.afterTrails[this.afterTrails.length - 1].joint = {
                trail,
                cam: () => this.jointCam,
                zs: p.histZ,
                head: [p.x, p.y, p.z ?? 0],
                size: p.size * (d.sizeOverLifeMin ? storyGrow(d, 1, p.solRand) : d.sizeOverLife ? sampleCurve(d.sizeOverLife, 1) : 1) * (p.nzSize ?? 1),
                rand: p.rand,
                own: jointMine(trail.joints, p.own0, 1, p.startCol, lc),
            };
        p.rope = undefined;
        p.trailPts = undefined;
        p.hist = undefined;
    }

    /** DIAGNOSTIC (`?dumplayers=1`): why is this system silent? Reports the emitter's own
     *  clock, the emission rate the data evaluates to RIGHT NOW, and the cap/pool state, so a
     *  system that never spawns can be told apart from one that is merely dormant. */
    dbg(): Record<string, number | string | boolean | null> {
        const d = this.data;
        return {
            t: Number(this.time.toFixed(3)),
            cine: Number(this.cineTime.toFixed(3)),
            dur: d.duration,
            loop: !!d.looping,
            rateNow: Number(emissionRate(d, this.rate, this.time).toFixed(3)),
            acc: Number(this.emitAcc.toFixed(3)),
            bone: d.boneChain ? String(d.boneChain[d.boneChain.length - 1]) : null,
            boneName: this.boneAnchor.boneName,
            boneOk: this.boneAnchor.boneName ? !!this.boneAnchor.ref : null,
            resolved: this.boneAnchor.resolved,
            simSpace: String(d.simulationSpace),
        };
    }

    budgetCount(): number {
        return budgetShare(this.data, this.liveCount());
    }

    liveCount(): number {
        const n = this.pool.length - this.free.length;
        // Latch, not a sample. A fixed beat list cannot answer "does this system EVER emit":
        // a 0.3s burst 13s into a 14.5s entrance falls between beats and reads as dead. The
        // module calls `liveCount()` every frame, so latching here makes the answer exact for
        // the cost of one comparison.
        if (n > 0) this.everLive = true;
        return n;
    }

    destroy(): void {
        this.container.destroy({ children: true });
    }
}

// Mesh-render particles bake an edge-falloff into per-vertex ALPHA (RGB stays
// white; only aColor.a varies 0..1 to soften the shard rim). Pixi's stock
// MeshMaterial ignores vertex colour and would render every crystal as a hard
// glassy panel, so we run a tiny vcolor shader: sample the texture, multiply by
// the per-particle tint and the per-vertex mask, and emit premultiplied so ADD
// and NORMAL blend correctly (same convention as the Ram emitter).
const MESH_VERT = `
precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aUV;
attribute vec4 aColor;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
varying vec2 vUV;
varying vec4 vColor;
void main() {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
    vUV = aUV;
    vColor = aColor;
}
`;

/** `MESH_VERT` with the mesh's UVs mapped into one sheet cell (x, y, width, height of the texture). */
const MESH_SHEET_VERT = MESH_VERT.replace("varying vec2 vUV;", "varying vec2 vUV;\nuniform vec4 uCell;").replace("vUV = aUV;", "vUV = uCell.xy + aUV * uCell.zw;");

const MESH_FRAG = `
precision highp float;
varying vec2 vUV;
varying vec4 vColor;
uniform sampler2D uSampler;
uniform vec3 uTint;   // per-particle startColour × lifetime tint
uniform float uAlpha; // per-particle opacity (fade over life)
uniform float uBoost; // additive HDR boost (ADDITIVE_MESH_BOOST for ADD); 1.0 for
                      // NORMAL so painted frames don't over-brighten.
void main() {
    vec4 tex = texture2D(uSampler, vUV);       // premultiplied
    float cov = vColor.a * uAlpha;             // per-vertex edge mask × particle alpha
    gl_FragColor = vec4(tex.rgb * uTint * vColor.rgb * cov * uBoost, tex.a * cov);
}
`;

const STORY_TRAIL_VERT = `
precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aUV;
attribute vec4 aColor;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
uniform vec4 uMainST;
uniform vec4 uDissolveST;
uniform vec4 uVertexTint;
varying vec2 vMainUV;
varying vec2 vDissolveUV;
varying vec4 vColor;
void main() {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
    vMainUV = aUV * uMainST.xy + uMainST.zw;
    vMainUV.y = 1.0 - vMainUV.y;
    vDissolveUV = aUV * uDissolveST.xy + uDissolveST.zw;
    vDissolveUV.y = 1.0 - vDissolveUV.y;
    vColor = aColor * uVertexTint;
}
`;

const STORY_TRAIL_FRAG = `
precision highp float;
varying vec2 vMainUV;
varying vec2 vDissolveUV;
varying vec4 vColor;
uniform sampler2D uSampler;
uniform sampler2D uDissolveTex;
uniform vec4 uHdr;
uniform float uVertexDissolve;
uniform float uBorder;
uniform float uPassOut;
void main() {
    vec4 tex = texture2D(uSampler, vMainUV);
    float m = vColor.a;
    if (uVertexDissolve > 0.5) m = clamp((texture2D(uDissolveTex, vDissolveUV).x - (1.0 - vColor.a) + vColor.a * uBorder) / uBorder, 0.0, 1.0);
    vec4 v2 = vColor + vColor;
    float a = uVertexDissolve > 0.5 ? clamp(tex.a * m * uHdr.a, 0.0, 1.0) : clamp(tex.a * v2.a, 0.0, 1.0);
    vec3 c = uVertexDissolve > 0.5 ? tex.rgb * (vColor.rgb * uHdr.rgb) : tex.rgb * v2.rgb;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0) * (uPassOut > 0.5 ? 1.0 : a), a);
}
`;

const STORY_MESH_VERT = `
precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aUV;
attribute vec4 aColor;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
uniform vec4 uHdr;
uniform vec4 uMainST;
varying vec2 vUV;
varying vec4 vColor;
void main() {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
    vec2 mu = aUV * uMainST.xy + uMainST.zw;
    vUV = vec2(mu.x, 1.0 - mu.y);
    vColor = aColor * (uHdr * 0.5);
}
`;

const STORY_MESH_FRAG = `
precision highp float;
varying vec2 vUV;
varying vec4 vColor;
uniform sampler2D uSampler;
uniform vec3 uTint;
uniform float uAlpha;
uniform float uPassOut;
void main() {
    vec4 tex = texture2D(uSampler, vUV);
    vec3 unp = tex.a > 0.0 ? tex.rgb / tex.a : vec3(0.0);
    vec4 v = vColor * vec4(uTint, uAlpha);
    vec4 v2 = v + v;
    float a = clamp(tex.a * v2.a, 0.0, 1.0);
    gl_FragColor = vec4(clamp(unp * v2.rgb, 0.0, 1.0) * (uPassOut > 0.5 ? 1.0 : a), a);
}
`;

/** `_MainTex_ST` for a story mesh in single precision; its vertex program tiles the mesh's own `v`, kept unflipped for it, and stores `1 - v`. */
function storyMeshST(st: [number, number, number, number] | undefined): number[] {
    return st ? st.map(Math.fround) : [1, 1, 0, 0];
}

const STORY_MESH_STRAIGHT_FRAG = STORY_MESH_FRAG.replace("tex.a > 0.0 ? tex.rgb / tex.a : vec3(0.0)", "tex.rgb");

const STORY_VAD_FRAG = `
precision highp float;
varying vec2 vUV;
varying vec4 vColor;
uniform sampler2D uSampler;
uniform sampler2D uDissolveTex;
uniform vec3 uTint;
uniform float uAlpha;
uniform float uFade;
uniform float uPassOut;
uniform vec4 uHdr;
uniform vec4 uMainST;
uniform vec4 uDissolveST;
uniform float uBorder;
void main() {
    vec2 uv = vec2(vUV.x, 1.0 - vUV.y);
    vec2 mu = uv * uMainST.xy + uMainST.zw;
    vec2 du = uv * uDissolveST.xy + uDissolveST.zw;
    vec4 tex = texture2D(uSampler, vec2(mu.x, 1.0 - mu.y));
    vec4 v = vColor * vec4(uTint, uAlpha);
    float m = clamp((texture2D(uDissolveTex, vec2(du.x, 1.0 - du.y)).x - (1.0 - v.a) + v.a * uBorder) / uBorder, 0.0, 1.0);
    float a = clamp(tex.a * m * uHdr.a, 0.0, 1.0) * uFade;
    gl_FragColor = vec4(clamp(tex.rgb * v.rgb * uHdr.rgb, 0.0, 1.0) * (uPassOut > 0.5 ? 1.0 : a), a);
}
`;

/** {@link MESH_VERT} carrying the dissolve lookup's texcoord beside the main one. */
const STORY_VAD_CELL_VERT = `
precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aUV;
attribute vec2 aDissolveUV;
attribute vec4 aColor;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
varying vec2 vUV;
varying vec2 vDissolveUV;
varying vec4 vColor;
void main() {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
    vUV = aUV;
    vDissolveUV = aDissolveUV;
    vColor = aColor;
}
`;

/** {@link STORY_VAD_FRAG} for a flipbook head: both lookups read the interpolated texcoords the vertex stage carries. */
const STORY_VAD_CELL_FRAG = `
precision highp float;
varying vec2 vUV;
varying vec2 vDissolveUV;
varying vec4 vColor;
uniform sampler2D uSampler;
uniform sampler2D uDissolveTex;
uniform vec3 uTint;
uniform float uAlpha;
uniform float uFade;
uniform float uPassOut;
uniform vec4 uHdr;
uniform float uBorder;
void main() {
    vec4 tex = texture2D(uSampler, vUV);
    vec4 v = vColor * vec4(uTint, uAlpha);
    float m = clamp((texture2D(uDissolveTex, vDissolveUV).x - (1.0 - v.a) + v.a * uBorder) / uBorder, 0.0, 1.0);
    float a = clamp(tex.a * m * uHdr.a, 0.0, 1.0) * uFade;
    gl_FragColor = vec4(clamp(tex.rgb * v.rgb * uHdr.rgb, 0.0, 1.0) * (uPassOut > 0.5 ? 1.0 : a), a);
}
`;

/** A story head drawn through {@link STORY_VAD_FRAG}: straight-alpha textures, the material's dissolve slot. */
interface IVertexDissolve {
    main: PIXI.Texture;
    dissolve: PIXI.Texture;
    st: [number, number, number, number];
    border: number;
    geo?: PIXI.Geometry;
    /** 1 when the system's pass is applied: the program writes straight colour and the client's alpha. */
    out?: 0 | 1;
}

function vadUniforms(vad: IVertexDissolve, hdr: Float32Array, mainST: [number, number, number, number] | undefined): Record<string, unknown> {
    return { uSampler: vad.main, uDissolveTex: vad.dissolve, uTint: new Float32Array([1, 1, 1]), uAlpha: 1, uFade: 1, uHdr: hdr, uMainST: mainST ?? [1, 1, 0, 0], uDissolveST: vad.st, uBorder: vad.border, uPassOut: vad.out ?? 0 };
}

type VadQuadClass = new (geometry: PIXI.Geometry, shader: PIXI.Shader) => PIXI.Mesh<PIXI.Shader>;
let vadQuadClass: VadQuadClass | null = null;
type BufArg = ConstructorParameters<typeof PIXI.Buffer>[0];

function vadMeshClass(): VadQuadClass {
    vadQuadClass ??= class extends PIXI.Mesh<PIXI.Shader> {
        protected override _render(renderer: PIXI.Renderer): void {
            const a = Math.max(0, Math.min(1, this.alpha));
            this.shader.uniforms.uAlpha = Math.round(a * 255) / 255;
            this.shader.uniforms.uFade = a > 0 ? Math.min(1, this.worldAlpha / a) : 0;
            super._render(renderer);
        }
    };
    return vadQuadClass;
}

function vadGeometry(vad: IVertexDissolve, w: number, h: number, ax: number, ay: number): PIXI.Geometry {
    if (!vad.geo) {
        const x0 = -ax * w;
        const y0 = -ay * h;
        vad.geo = new PIXI.Geometry()
            .addAttribute("aVertexPosition", new PIXI.Buffer(new Float32Array([x0, y0, x0 + w, y0, x0 + w, y0 + h, x0, y0 + h]) as unknown as BufArg), 2)
            .addAttribute("aUV", new PIXI.Buffer(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]) as unknown as BufArg), 2)
            .addAttribute("aColor", new PIXI.Buffer(new Float32Array(16).fill(1) as unknown as BufArg), 4)
            .addIndex(new PIXI.Buffer(new Uint16Array([0, 1, 2, 0, 2, 3]) as unknown as BufArg));
    }
    return vad.geo;
}

/** A billboard quad (the sprite's own size and anchor) whose particle alpha is the Color32 vertex alpha and whose parents' alpha fades the result, as a story sprite's: its own texcoord buffers, the program's main and dissolve lookups at the cell's corners ({@link vadCellWords}), the whole texture without a sheet. */
function vadCellQuad(vad: IVertexDissolve, w: number, h: number, ax: number, ay: number, hdr: Float32Array, words: number[][]): PIXI.Mesh<PIXI.Shader> {
    const shared = vadGeometry(vad, w, h, ax, ay);
    const geo = new PIXI.Geometry()
        .addAttribute("aVertexPosition", shared.getBuffer("aVertexPosition"), 2)
        .addAttribute("aUV", new PIXI.Buffer(new Float32Array(words[0]) as unknown as BufArg), 2)
        .addAttribute("aDissolveUV", new PIXI.Buffer(new Float32Array(words[1]) as unknown as BufArg), 2)
        .addAttribute("aColor", shared.getBuffer("aColor"), 4)
        .addIndex(shared.getIndex());
    return new (vadMeshClass())(geo, PIXI.Shader.from(STORY_VAD_CELL_VERT, STORY_VAD_CELL_FRAG, vadUniforms(vad, hdr, undefined)));
}

/** The texcoords the vertex-alpha dissolve program gives a flipbook head's four corners, main then dissolve: the sheet cell's corners, each tiling applied per vertex in single precision, V stored as 1 - v. */
export function vadCellWords(tilesX: number, tilesY: number, cell: number, mainST: readonly number[] | undefined, dissolveST: readonly number[]): number[][] {
    return [storyCellST(tilesX, tilesY, cell, mainST ?? [1, 1, 0, 0], false), storyCellST(tilesX, tilesY, cell, dissolveST, false)];
}

/** {@link vadCellWords} for a mesh head: each vertex's uv0 under both tilings, in single precision, V stored as 1 - v. */
export function vadMeshWords(uv: readonly number[], mainST: readonly number[] | undefined, dissolveST: readonly number[]): number[][] {
    const f = Math.fround;
    const at = (st: readonly number[]) => {
        const [sx, sy, ox, oy] = st.map(f);
        return uv.map((q, k) => (k % 2 ? f(1 - f(f(f(q) * sy) + oy)) : f(f(f(q) * sx) + ox)));
    };
    return [at(mainST ?? [1, 1, 0, 0]), at(dissolveST)];
}

function setVadTint(m: PIXI.Mesh, hex: number): void {
    const t = (m.shader as PIXI.Shader).uniforms.uTint as Float32Array;
    t[0] = ((hex >> 16) & 0xff) / 255;
    t[1] = ((hex >> 8) & 0xff) / 255;
    t[2] = (hex & 0xff) / 255;
}

/** Light factor for ADDITIVE mesh particles. **2.0, the shader convention**, since every ported
 *  family doubles exactly once (`col + col`). It was 2.5, a fitted stand-in whose extra 0.5 was
 *  headroom "so thin glowing shards survive the tonemap" rather than anything read off a
 *  program, and this path ports no Unity program at all.
 *
 *  Measured before switching: 2.0 against 2.5 is cel 16.997 -> 17.014 and mly 17.007 -> 17.003,
 *  every other key BIT-IDENTICAL, net +0.013 across the corpus-8. So the derived value does NOT
 *  beat the fitted one, it ties with it inside the noise, and it is preferred because it is
 *  derived. `?meshboost=2.5` restores the old number exactly. */
const ADDITIVE_MESH_BOOST = 2.0;

/** DIAGNOSTIC. The two MESH-path light factors are our own stand-ins, not ports of a Unity
 *  program, which makes them fitted rather than derived. Both are exposed so the derived value
 *  can be measured against the fitted one.
 *
 *  `?meshboost=<f>` overrides {@link ADDITIVE_MESH_BOOST} (now 2.0, the shader convention for
 *  every ported family; 2.5 was the fitted value).
 *  `?meshnorm=<f>` scales NORMAL-blend mesh particles, which get 1.0, i.e. no doubling, while
 *  `Particles-L2D/AlphaBlend` doubles exactly as `/Additive` does. ⛔ DOUBLING THEM IS REFUTED:
 *  `?meshnorm=2` costs cel 16.997 -> 22.985 with DC overshooting -4.915 -> +3.866 and r
 *  0.916 -> 0.900, every other key bit-identical. It is cel's `air_01` haze plane, and doubling
 *  it moves her DC by +8.781 against a deficit of 4.915, i.e. past the mark. A factor near 1.5
 *  would nearly zero her DC and is exactly the fit not to take: no program licenses it.
 *
 *  Both read a MISSING parameter, never a falsy one, so `?meshboost=0` is an honoured zero. */
function meshBoostOverride(): number {
    if (typeof window === "undefined") return ADDITIVE_MESH_BOOST;
    const v = Number.parseFloat(new URLSearchParams(window.location.search).get("meshboost") ?? "");
    return Number.isFinite(v) && v >= 0 ? v : ADDITIVE_MESH_BOOST;
}

function meshNormGain(): number {
    if (typeof window === "undefined") return 1;
    const v = Number.parseFloat(new URLSearchParams(window.location.search).get("meshnorm") ?? "");
    return Number.isFinite(v) && v >= 0 ? v : 1;
}

/** How the two independent additive attenuations combine.
 *
 *  `additivePileGain` corrects OVER-PILING (many coincident particles counted many times);
 *  `EFFECT_PARTICLE_GAIN` tames a LARGE additive sheet on a self-lit dark backdrop. They
 *  answer different questions, and the shipped behaviour MULTIPLIES them - which on cello
 *  (the only skin where the second fires) leaves her 1313px `star_large` flares at
 *  0.16-0.24 of their authored energy. `?gainmode=` selects the rule so the choice can be
 *  measured instead of assumed:
 *    compound (default, shipped)  pile x effect
 *    min                          the STRONGER single attenuation, never their product
 *    effect                       effect supersedes pile where it applies
 *    pile                         pile only (no large-sheet taming)
 *  Only systems where `temperLargeAdditive` fires differ between modes, so every other skin
 *  is byte-identical in all four. */
function combineAdditiveGains(pile: number, temper: boolean): number {
    const mode = typeof window === "undefined" ? "compound" : (new URLSearchParams(window.location.search).get("gainmode") ?? "compound");
    if (!temper) return pile;
    switch (mode) {
        case "min":
            return Math.min(pile, EFFECT_PARTICLE_GAIN);
        case "effect":
            return EFFECT_PARTICLE_GAIN;
        case "pile":
            return pile;
        default:
            return pile * EFFECT_PARTICLE_GAIN;
    }
}

/** DIAGNOSTIC (`?umgain=<f>`): override the UNTEXTURED-mesh gain (default 2 - the `col += col`
 *  half-neutral convention). Sweeping it tests whether that ×2 still holds on the current
 *  baseline; it was calibrated on one that scored 35.x. */
/** DISTORTION-ONLY MATERIALS (2026-10-25, Shu "nlc#1"). An untextured mesh is drawn as its
 *  material colour at x2 (below), a rule measured on Virtuosa's white diamond rings, whose
 *  material declares a `_MainTex` it leaves unbound. Shu's two `wave_distub_*` water meshes
 *  reach the same branch with a material that declares NO main sampler at all, only a
 *  `_DisturTex` and a `_MaskTex`: a distortion program, which warps the backdrop behind it
 *  and emits no colour of its own. Drawn white they are a blown 586 px square over the
 *  water (face zone 28.05 at t=8 and 39.30 at t=12 against a 0.18 floor with them off).
 *  This renderer has no displacement pass (priced out, register), so the faithful draw is
 *  nothing. The rule reads the exporter's slot census and nothing else: no `_MainTex`
 *  declared, and a declared slot of the disturb family (`_DisturTex` / `_DisturbTex`, the
 *  two spellings the Torappu shaders use). Of the 30 untextured meshes in the local corpus
 *  it selects exactly Shu's two; Virtuosa, Nian, Logos and Cetsyr all declare `_MainTex`.
 *  `?untexdistort=0` reverts to the white draw. */
function untexDistortOn(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("untexdistort") !== "0";
}
function isDistortionOnlyMaterial(slots: IParticleSystemData["matTexSlots"]): boolean {
    if (!slots) return false;
    return !slots.declared.includes("_MainTex") && slots.declared.some((n) => /Distur/.test(n));
}

function untexMeshGain(): number {
    if (typeof window === "undefined") return 2;
    const v = parseFloat(new URLSearchParams(window.location.search).get("umgain") ?? "");
    return Number.isFinite(v) && v >= 0 ? v : 2;
}

/** DIAGNOSTIC (`?psdt=<seconds>`): offset every particle system's own clock, leaving the camera
 *  and the spine on theirs. Virtuosa's diamond rings (sys55) are emitted at a constant 2/s with a
 *  5 s lifetime, so ten rings are alive at once, 0.5 s apart in age, and their radii follow
 *  `sizeOverLife(age/5)`. Their PHASE is therefore `(t - t0) mod 0.5` - and a phase error cannot
 *  be measured by re-rendering at a different time, because at t=10 cello pans at 435 px/s and
 *  the whole frame moves with it. This moves the rings alone. Inert (0) by default. */
function psDt(): number {
    if (typeof window === "undefined") return 0;
    const v = parseFloat(new URLSearchParams(window.location.search).get("psdt") ?? "");
    return Number.isFinite(v) ? v : 0;
}

/** DIAGNOSTIC (`?psonly=<i>` / `?psoff=<i>`, comma lists): isolate or drop individual
 *  particle SYSTEMS by their index in `data.systems`.
 *
 *  MUST be called at EVERY emitter-construction path. There are FOUR (RamEmitter, the two
 *  MeshEmitter branches, and the sprite Emitter), each with its own `addChild` and its own
 *  `continue`s - wiring only the sprite path silently leaves mesh/ram systems unfilterable,
 *  which reads as "the filter does nothing" and invalidates any conclusion drawn from it. */
function applyPsDiag(data: IParticlesData, sys: IParticleSystemData, container: PIXI.Container): void {
    if (typeof window === "undefined") return;
    const q = new URLSearchParams(window.location.search);
    const only = q.get("psonly");
    const off = q.get("psoff");
    if (!only && !off) return;
    const idx = data.systems.indexOf(sys);
    if (only && !parsePsList(only).has(idx)) container.renderable = false;
    if (off && parsePsList(off).has(idx)) container.renderable = false;
}

/** Parse a `?psonly=`/`?psoff=` list: comma-separated indices AND `a-b` ranges.
 *
 *  ⚠️ Ranges used to be a SILENT NO-OP - `Number("0-131")` is NaN, so `?psoff=0-131` matched
 *  nothing and read as "ablating every system changes the frame very little", which is exactly
 *  the wrong conclusion. Any ablation result taken with a range before this fix is void. */
function parsePsList(spec: string): Set<number> {
    const out = new Set<number>();
    for (const part of spec.split(",")) {
        const m = /^\s*(-?\d+)\s*-\s*(-?\d+)\s*$/.exec(part);
        if (m) {
            const a = Number(m[1]);
            const b = Number(m[2]);
            for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i);
        } else {
            const n = Number(part);
            if (Number.isFinite(n)) out.add(n);
        }
    }
    return out;
}

/** Batch plugin name for ADDITIVE particle SPRITES (see {@link ensureAdditiveSpriteBoost}). */
const ADDITIVE_BOOST_PLUGIN = "dynAdditiveBoost";

/* REAL BUG, MEASURED NEGLIGIBLE (2026-08-03) - recorded so it is not re-derived.
 * PIXI's batcher packs tint x alpha into an 8-bit word, so a particle alpha above 1 is silently
 * clamped. Unity clamps the PRODUCT instead: the Additive fragment writes
 * `SV_Target0.w = clamp(tex.a x 2 x startColor.a x _TintColor.a, 0, 1)`, per texel. So a system
 * with `startColor.a x tint[3] > 1` is drawn up to 2x too dim by us - and that is 517 of the 887
 * tinted additive systems, across 54 skins.
 *
 * An exact fix exists and was built: the CONSTANT excess (`startColor.a x tint[3]`) rides the
 * boost plugin, which multiplies AFTER the texture sample and lets the framebuffer clamp, while
 * `sprite.alpha` carries only the per-particle `colorOverLifetime` factor. The split is an
 * identity: `min(tex x tint x excess x lifeAlpha, 1)`.
 *
 * NOT SHIPPED because it is visually inert: the affected systems are small and sparse. On
 * `char_2023_ling_2` (39 affected systems, one of the worst in the corpus) it moves 14-20 PIXELS,
 * and all three benchmarks are bit-identical (17.525 / 19.270 / 10.530). A complete version would
 * need a plugin per quantised excess (the corpus spreads 1.0-2.0, with 208 systems at exactly
 * 2.0) - machinery that buys nothing measurable. */

/** Apply the alpha-blend `_TintColor` doubling. **DEFAULT OFF**, `?abtint=1` enables.
 *
 *  Both `Particles-L2D/Additive` and `Particles-L2D/AlphaBlend` compute
 *  `2 * (in_COLOR0 * _TintColor) * mainTex`, with alpha clamped to [0,1] after the doubling.
 *  The exporter doubles `_TintColor` for the additive half only, so alpha-blend systems draw
 *  at `1.0` where the game draws `2 * _TintColor`. Corpus: 2513 alpha-blend materials carry a
 *  `_TintColor`, 56.1% off the 0.502 neutral, and on those `2 * maxRGB` averages 1.614.
 *
 *  ⚠️ Gated because the exporter-side version of this was MEASURED AND REJECTED once already
 *  (mly 17.439 -> 17.464): doubling ALPHA on a coverage-semantics blend pins opacity. This
 *  applies the x2 to RGB and clamps alpha exactly as `SV_Target0.w` does, which is the part
 *  the earlier attempt did differently. Read as a MISSING parameter, never a falsy one. */
function abTintOn(): boolean {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("abtint") === "1";
}

/** The same ×2 Unity additive factor {@link ADDITIVE_MESH_BOOST} applies on the MESH path,
 *  but for BILLBOARD sprites - which had no equivalent because PIXI's `Sprite.tint` clamps
 *  at 1.0, so an additive billboard could never contribute more than its authored colour.
 *  The asymmetry is visible: Skadi's crown shoal is a `renderMode:"billboard"` additive
 *  emitter whose white texture and warm authored tint render warm-orange, where the game's
 *  same fish read white because a ×2 contribution clips R and lifts G/B toward neutral.
 *
 *  MEASURED AND REJECTED as a default (2026-08-01): enabling it together with the exporter's
 *  `scalingMode` size fix regressed every reference skin (mly 30.816 -> 32.536,
 *  cel 23.367 -> 24.139, ska 13.789 -> 13.994). Kept OFF; `?spriteboost=<f>` turns it on. */
function additiveSpriteBoost(): number {
    if (typeof window === "undefined") return 1;
    const v = parseFloat(new URLSearchParams(window.location.search).get("spriteboost") ?? "");
    return Number.isFinite(v) && v > 0 ? v : 1;
}

/** Unity retires expired particles BEFORE emitting, so a slot freed this frame is refillable
 *  the same frame - see the retirement pre-pass in `Emitter.update` for why that matters.
 *
 *  `?retire=0` restores the previous emit-then-age order, so the two can be A/B'd in one
 *  build. */
function retireBeforeEmit(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("retire") !== "0";
}

/** Resolved once: the query string cannot change without a reload. */
const RETIRE_BEFORE_EMIT = retireBeforeEmit();

/** `?trailcol=1`: a per-particle ribbon takes the particle's START colour rather than its faded
 *  CURRENT colour. Default OFF, see the last paragraph.
 *
 *  Unity stores each trail vertex's colour AS IT WAS LAID, so an old vertex stays bright while
 *  the head fades. A PIXI rope carries ONE tint+alpha for the whole ribbon, so neither extreme is
 *  exact - but "start colour" is far closer than "current colour", which zeroes the entire ribbon
 *  the instant the head's `colorOverLifetime` reaches 0 and made Skadi's ~3000px red beam vanish
 *  outright. True per-vertex colour would need a vertex-coloured rope.
 *
 *  DEFAULT OFF, opt in with `?trailcol=1`. The mechanism is right and the restored ribbon is
 *  real content the game shows - but it currently lands ~70 rows BELOW the game's beam, so
 *  enabling it measures WORSE (mly 30.816->30.826, ska 13.795->13.830) by adding correct content
 *  in the wrong place. It should become the default once the streak's position/tilt is fixed;
 *  until then this stays off rather than trading a visible defect for a measured regression. */
const TRAIL_START_COLOR = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("trailcol") === "1";

let additiveBoostReady = false;
/** Register a batch plugin identical to PIXI's default except that it scales RGB by the
 *  additive factor. MUST run before the `Renderer` is constructed - renderer plugins are
 *  instantiated with the renderer, so a later `extensions.add` never reaches it. */
export function ensureAdditiveSpriteBoost(): void {
    if (additiveBoostReady) return;
    additiveBoostReady = true;
    const boost = additiveSpriteBoost();
    if (boost === 1) return; // inert: leave every sprite on the stock batch plugin
    const frag = PIXI.BatchRenderer.defaultFragmentTemplate.replace("gl_FragColor = color * vColor;", `vec4 c = color * vColor;\n    gl_FragColor = vec4(c.rgb * ${boost.toFixed(4)}, c.a);`);
    class AdditiveBoostRenderer extends PIXI.BatchRenderer {
        constructor(renderer: PIXI.Renderer) {
            super(renderer);
            this.shaderGenerator = new PIXI.BatchShaderGenerator(PIXI.BatchRenderer.defaultVertexSrc, frag);
        }
    }
    PIXI.extensions.add({
        name: ADDITIVE_BOOST_PLUGIN,
        type: PIXI.ExtensionType.RendererPlugin,
        ref: AdditiveBoostRenderer,
    });
}

const STORY_HDR_PLUGIN = "storyHdrBatch";
const STORY_HDR_STRAIGHT_PLUGIN = "storyHdrStraightBatch";
const STORY_HDR_ONE = new Float32Array([1, 1, 1, 1]);
type StoryHdrSpriteClass = new (texture: PIXI.Texture) => PIXI.Sprite & { storyHdr: Float32Array };
let storyHdrSpriteClass: StoryHdrSpriteClass | null = null;

/** The story HDR sprite batch's programs: premultiplied and straight-alpha textures. */
export function storyHdrSources(): { vertex: string; fragment: string; straight: string } {
    const STORY_HDR_VERT = PIXI.BatchRenderer.defaultVertexSrc
        .replace("attribute float aTextureId;", "attribute float aTextureId;\nattribute vec4 aHdr;\nattribute float aFade;")
        .replace("varying float vTextureId;", "varying float vTextureId;\nvarying vec4 vHdr;\nvarying float vFade;")
        .replace("vColor = aColor * tint;", "vColor = aColor * tint;\n    vHdr = aHdr;\n    vFade = aFade;");
    const STORY_HDR_FRAG = PIXI.BatchRenderer.defaultFragmentTemplate
        .replace("varying float vTextureId;", "varying float vTextureId;\nvarying vec4 vHdr;\nvarying float vFade;")
        .replace("gl_FragColor = color * vColor;", "vec3 unp = color.a > 0.0 ? color.rgb / color.a : vec3(0.0);\n    float a = clamp(color.a * (vColor.a * vHdr.a), 0.0, 1.0) * vFade;\n    gl_FragColor = vec4(clamp(unp * (vColor.rgb * vHdr.rgb), 0.0, 1.0) * a, a);");
    const STORY_HDR_STRAIGHT_FRAG = STORY_HDR_FRAG.replace("vec3 unp = color.a > 0.0 ? color.rgb / color.a : vec3(0.0);", "vec3 unp = color.rgb;").replace("clamp(unp * (vColor.rgb * vHdr.rgb), 0.0, 1.0) * a, a)", "clamp(unp * (vColor.rgb * vHdr.rgb), 0.0, 1.0), a)");
    return { vertex: STORY_HDR_VERT, fragment: STORY_HDR_FRAG, straight: STORY_HDR_STRAIGHT_FRAG };
}

export function storyHdrSprite(): StoryHdrSpriteClass {
    if (storyHdrSpriteClass) return storyHdrSpriteClass;
    const { vertex: STORY_HDR_VERT, fragment: STORY_HDR_FRAG, straight: STORY_HDR_STRAIGHT_FRAG } = storyHdrSources();

    class StoryHdrGeometry extends PIXI.BatchGeometry {
        constructor(isStatic = false) {
            super(isStatic);
            this.addAttribute("aHdr", this._buffer, 4, false, PIXI.TYPES.FLOAT).addAttribute("aFade", this._buffer, 1, false, PIXI.TYPES.FLOAT);
        }
    }

    /** Unity's particle colour is an 8-bit vertex colour times a float material colour, clamped only by the 8-bit target:
     *  `aColor` carries the vertex colour straight, `aHdr` the material colour, `aFade` the parents' alpha. */
    class StoryHdrBatch extends PIXI.BatchRenderer {
        constructor(renderer: PIXI.Renderer, fragment = STORY_HDR_FRAG) {
            super(renderer);
            this.geometryClass = StoryHdrGeometry;
            this.vertexSize = 11;
            this.setShaderGenerator({ vertex: STORY_HDR_VERT, fragment });
        }

        override packInterleavedGeometry(element: PIXI.IBatchableElement, attributeBuffer: PIXI.ViewableBuffer, indexBuffer: Uint16Array, aIndex: number, iIndex: number): void {
            const { uint32View, float32View } = attributeBuffer;
            const el = element as PIXI.IBatchableElement & { alpha?: number; storyHdr?: Float32Array };
            const packed = aIndex / this.vertexSize;
            const va = Math.max(0, Math.min(1, el.alpha ?? 1));
            const fade = va > 0 ? Math.min(1, el.worldAlpha / va) : 0;
            const rgba = ((Math.round(va * 255) << 24) | el._tintRGB) >>> 0;
            const h = el.storyHdr ?? STORY_HDR_ONE;
            const tid = el._texture.baseTexture._batchLocation;
            for (let i = 0; i < el.vertexData.length; i += 2) {
                float32View[aIndex++] = el.vertexData[i];
                float32View[aIndex++] = el.vertexData[i + 1];
                float32View[aIndex++] = el.uvs[i];
                float32View[aIndex++] = el.uvs[i + 1];
                uint32View[aIndex++] = rgba;
                float32View[aIndex++] = tid;
                float32View[aIndex++] = h[0];
                float32View[aIndex++] = h[1];
                float32View[aIndex++] = h[2];
                float32View[aIndex++] = h[3];
                float32View[aIndex++] = fade;
            }
            for (let i = 0; i < el.indices.length; i++) indexBuffer[iIndex++] = packed + el.indices[i];
        }
    }

    class StoryHdrSprite extends PIXI.Sprite {
        storyHdr: Float32Array = STORY_HDR_ONE;

        constructor(texture: PIXI.Texture) {
            super(texture);
            this.pluginName = texture.baseTexture.alphaMode === PIXI.ALPHA_MODES.NPM ? STORY_HDR_STRAIGHT_PLUGIN : STORY_HDR_PLUGIN;
        }

        protected override _render(renderer: PIXI.Renderer): void {
            const plugins = renderer.plugins as Record<string, unknown>;
            if (!plugins[this.pluginName]) {
                const batch = new StoryHdrBatch(renderer, this.pluginName === STORY_HDR_PLUGIN ? STORY_HDR_FRAG : STORY_HDR_STRAIGHT_FRAG);
                batch.contextChange();
                plugins[this.pluginName] = batch;
            }
            super._render(renderer);
        }
    }

    storyHdrSpriteClass = StoryHdrSprite;
    return StoryHdrSprite;
}

/** A story system with a material colour other than 1, or a vertex colour Unity would clamp: the material colour stays a float beside the 8-bit vertex colour. */
function storyHdrOf(d: IParticleSystemData): boolean {
    if (!d.storyExact) return false;
    const over = (v: number) => v > 1 + 1.5 / 255;
    if (d.tint?.some((v) => v !== 1)) return true;
    if (d.colorCurve?.some((k) => k.slice(1).some(over))) return true;
    const sc = d.startColor;
    const cs = !sc ? [] : sc.mode === "color" ? [sc] : sc.mode === "twoColors" ? [sc.min, sc.max] : sc.mode === "gradient" ? sc.stops : [];
    return cs.some((c) => over(c.r) || over(c.g) || over(c.b) || over(c.a));
}

/**
 * Unity Trails in **Ribbon** mode: not one ribbon per particle, but ONE polyline
 * threaded through all of the system's live particles ordered by age, `ribbonCount`
 * of them interleaved (particle `i` -> ribbon `i % ribbonCount`). The emitter becomes
 * a way of laying down a moving LINE rather than a spray of sprites - which is why
 * such a system is usually paired with `RenderMode.None`: the particles themselves
 * are invisible control points and the ribbon is the entire visible effect.
 *
 * Rendered as a triangle strip so width and colour can vary along the ribbon, which
 * `PIXI.SimpleRope` (uniform width, single tint) cannot express - and the variation is
 * the whole look: Skadi the Corrupting Heart's `hongxian_01` is banded coral by
 * `colorOverTrail` over a GREY texture and a white material, so a single-tint rope
 * would draw it grey.
 */
/** Story: whether the programs write the client's straight colour for a system's trail, from the trail material's pass when it has one, else the head's. */
function trailPassOut(sys: IParticleSystemData): 0 | 1 {
    return sys.storyExact ? passOut(sys.trail?.pass ?? sys.pass) : 0;
}

/** Story: a trail with its own pass draws with it under the head's, on a program that writes the client's straight colour. */
function applyTrailPass(layer: PIXI.Container, data: IParticleSystemData): void {
    const t = data.trail;
    if (data.storyExact && t?.pass && (t.ram || t.tint)) applyPassState(layer, t.pass, t.blend);
}

class RibbonTrail {
    private readonly meshes: PIXI.Mesh<PIXI.Shader>[] = [];
    private readonly pos: Float32Array[] = [];
    private readonly uv: Float32Array[] = [];
    private readonly col: Float32Array[] = [];
    private readonly posBuf: PIXI.Buffer[] = [];
    private readonly uvBuf: PIXI.Buffer[] = [];
    private readonly colBuf: PIXI.Buffer[] = [];
    private readonly count: number;

    /** `cap` is the emitter's per-system particle ceiling - the most control points a
     *  single ribbon can ever have, so the geometry is allocated once and never grows. */
    constructor(
        private readonly trail: ITrail,
        texture: PIXI.Texture,
        layer: PIXI.Container,
        private readonly cap: number,
        private readonly ram: IRamTrail | null = null,
        /** A ribbon past the per-emitter cap sends and draws its live points only, so its cost follows its length and not its cap. */
        private readonly liveRange = false,
    ) {
        this.count = Math.max(1, Math.min(8, trail.ribbonCount ?? 1));
        type BufArg = ConstructorParameters<typeof PIXI.Buffer>[0];
        for (let r = 0; r < this.count; r++) {
            const nv = this.cap * 2;
            const pos = new Float32Array(nv * 2);
            const uv = new Float32Array(nv * 2);
            const col = new Float32Array(nv * 4);
            const idx = new Uint16Array(Math.max(0, this.cap - 1) * 6);
            for (let s = 0; s + 1 < this.cap; s++) {
                const v = s * 2;
                const o = s * 6;
                idx[o] = v;
                idx[o + 1] = v + 1;
                idx[o + 2] = v + 2;
                idx[o + 3] = v + 1;
                idx[o + 4] = v + 3;
                idx[o + 5] = v + 2;
            }
            const pb = new PIXI.Buffer(pos as unknown as BufArg);
            const ub = new PIXI.Buffer(uv as unknown as BufArg);
            const cb = new PIXI.Buffer(col as unknown as BufArg);
            const geo = new PIXI.Geometry();
            geo.addAttribute("aVertexPosition", pb, 2);
            geo.addAttribute("aUV", ub, 2);
            geo.addAttribute("aColor", cb, 4);
            if (ram) for (const a of ["aCustom", "aCustom2"]) geo.addAttribute(a, new PIXI.Buffer(new Float32Array(nv * 4) as unknown as BufArg), 4);
            geo.addIndex(new PIXI.Buffer(idx as unknown as BufArg));
            const additive = trail.blend === "additive";
            const shader =
                ram?.shader ??
                PIXI.Shader.from(MESH_VERT, MESH_FRAG, {
                    uSampler: texture,
                    uTint: [1, 1, 1],
                    uAlpha: 1,
                    uBoost: additive ? meshBoostOverride() : meshNormGain(),
                });
            const mesh = new PIXI.Mesh(geo, shader as unknown as PIXI.MeshMaterial);
            mesh.blendMode = additive ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
            mesh.visible = false;
            layer.addChild(mesh);
            this.meshes.push(mesh as unknown as PIXI.Mesh<PIXI.Shader>);
            this.pos.push(pos);
            this.uv.push(uv);
            this.col.push(col);
            this.posBuf.push(pb);
            this.uvBuf.push(ub);
            this.colBuf.push(cb);
        }
    }

    private ribbonU(pts: IParticle[]): Float32Array {
        const n = pts.length;
        const xs = new Float32Array(n);
        const ys = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            xs[i] = pts[i].x;
            ys[i] = -pts[i].y;
        }
        const out = new Float32Array(n);
        trailU(this.trail, xs, ys, n, out);
        return out;
    }

    /** Story joints: Unity's ribbons through the particles, the oldest first and equal ages in their own order, every `count`-th particle on one ribbon. */
    joints(from: IRibbonPoint[], cam: number[] | null, seated = false): void {
        const t = this.trail;
        const j = t.joints as IJoints;
        const live = seated
            ? unitySort(
                  Float32Array.from(from, (p) => p.key),
                  from.length,
                  true,
              ).map((i) => from[i])
            : from;
        if (!seated) live.sort((a, b) => b.key - a.key);
        for (let r = 0; r < this.count; r++) {
            const pts = live.filter((_, i) => i % this.count === r).slice(0, this.cap);
            const n = pts.length;
            J.line.length = 0;
            for (const p of pts) J.line.push(p.x, p.y, p.z);
            const tints = pts.map((p) => jointTint(t, p.lf, p.rand, p.own));
            const half = (u: number, k: number) => (t.widthOverTrail ? scalarOf(t.widthOverTrail, pts[k].rand, u) : 1) * jointWidth(t, j, pts[k].size) * 0.5;
            const ok = n >= 2 && jointStrip(n, j, cam, j.full ?? 0, t.textureMode ?? 0, half, (u, k) => tints[k](u));
            this.meshes[r].visible = ok;
            if (!ok) continue;
            for (let i = 0; i < this.cap; i++) {
                const k = Math.min(i, n - 1);
                this.pos[r].set(J.pos.subarray(k * 4, k * 4 + 4), i * 4);
                this.uv[r].set([J.u[k], 0, J.u[k], 1], i * 4);
                for (let side = 0; side < 2; side++) this.col[r].set(J.col.subarray(k * 4, k * 4 + 4), (i * 2 + side) * 4);
            }
            this.posBuf[r].update();
            this.uvBuf[r].update();
            this.colBuf[r].update();
        }
    }

    /** Rewrite every ribbon's geometry from the emitter's live particles.
     *  `live` must be ordered OLDEST first - that is the direction Unity threads the
     *  ribbon, and `colorOverTrail`/`widthOverTrail` are sampled along it. */
    rebuild(live: IParticle[]): void {
        const t = this.trail;
        const sizeAffects = t.sizeAffectsWidth ?? true;
        for (let r = 0; r < this.count; r++) {
            const mesh = this.meshes[r];
            const pts: IParticle[] = [];
            for (let i = r; i < live.length && pts.length < this.cap; i += this.count) pts.push(live[i]);
            // A single point has no segment to draw across.
            if (pts.length < 2) {
                mesh.visible = false;
                continue;
            }
            mesh.visible = true;
            const pos = this.pos[r];
            const uv = this.uv[r];
            const col = this.col[r];
            const n = pts.length;
            const tu = this.ram ? this.ribbonU(pts) : null;
            for (let i = 0; i < n; i++) {
                const p = pts[i];
                const u = i / (n - 1);
                // Tangent from the neighbours (one-sided at the ends), then the
                // across-ribbon normal. Coincident neighbours would give a zero
                // tangent and collapse the quad, so fall back to +X.
                const a = pts[Math.max(0, i - 1)];
                const b = pts[Math.min(n - 1, i + 1)];
                let tx = b.x - a.x;
                let ty = -b.y - -a.y;
                const len = Math.hypot(tx, ty);
                if (len > 1e-6) {
                    tx /= len;
                    ty /= len;
                } else {
                    tx = 1;
                    ty = 0;
                }
                const half = 0.5 * (sizeAffects ? p.size : (t.unitPx ?? 1)) * (t.widthOverTrail ? scalarOf(t.widthOverTrail, p.rand, u) : 1);
                const nx = -ty * half;
                const ny = tx * half;
                const x = p.x;
                const y = -p.y;
                const v = i * 4;
                pos[v] = x + nx;
                pos[v + 1] = y + ny;
                pos[v + 2] = x - nx;
                pos[v + 3] = y - ny;
                uv[v] = tu ? tu[i] : u;
                uv[v + 1] = 0;
                uv[v + 2] = tu ? tu[i] : u;
                uv[v + 3] = 1;
                // Unity multiplies the along-RIBBON band by the along-LIFETIME colour,
                // and by the particle's own colour only when `inheritParticleColor`.
                const band = t.colorOverTrail ? sampleColor(t.colorOverTrail, u, p.rand) : { r: 1, g: 1, b: 1, a: 1 };
                const lifeCol = t.colorOverLifetime ? sampleColor(t.colorOverLifetime, Math.min(1, p.age / p.life), p.rand) : { r: 1, g: 1, b: 1, a: 1 };
                const own = t.inheritParticleColor ? p.startCol : { r: 1, g: 1, b: 1, a: 1 };
                const cr = band.r * lifeCol.r * own.r;
                const cg = band.g * lifeCol.g * own.g;
                const cb2 = band.b * lifeCol.b * own.b;
                const ca = Math.max(0, Math.min(1, band.a * lifeCol.a * own.a));
                const c = i * 8;
                for (let k = 0; k < 2; k++) {
                    col[c + k * 4] = cr;
                    col[c + k * 4 + 1] = cg;
                    col[c + k * 4 + 2] = cb2;
                    col[c + k * 4 + 3] = ca;
                }
            }
            if (this.liveRange) {
                mesh.size = (n - 1) * 6;
                type BufArg = ConstructorParameters<typeof PIXI.Buffer>[0];
                this.posBuf[r].update(pos.subarray(0, n * 4) as unknown as BufArg);
                this.uvBuf[r].update(uv.subarray(0, n * 4) as unknown as BufArg);
                this.colBuf[r].update(col.subarray(0, n * 8) as unknown as BufArg);
                continue;
            }
            // Degenerate the unused tail so stale points from a longer previous frame
            // cannot leave a stray quad hanging across the scene.
            for (let i = n; i < this.cap; i++) {
                const v = i * 4;
                pos[v] = pos[v + 1] = pos[v + 2] = pos[v + 3] = 0;
                const c = i * 8;
                for (let k = 0; k < 8; k++) col[c + k] = 0;
            }
            this.posBuf[r].update();
            this.uvBuf[r].update();
            this.colBuf[r].update();
        }
    }
}

/**
 * Mesh-render-mode emitter: each particle instances a shared MESH (ice-crystal
 * shards, ribbons, blades) transformed by its position/size/rotation, instead of a
 * camera-facing billboard. The exporter emits the mesh's local-space geometry in
 * `data.mesh`. Reuses the full billboard SIMULATION (spawn/shape/movement/lifetime/
 * colour) from {@link Emitter}; only the per-particle display object differs.
 */
class MeshEmitter extends Emitter {
    private readonly geometry: PIXI.Geometry;
    private readonly meshTexture: PIXI.Texture;
    /** Shader-family COLOUR gain applied to a NORMAL-blend mesh - the Torappu
     *  compositors' ×2 half-neutral convention (see `RAM_FRAG`'s `col += col`). Colour
     *  only: the particle's own alpha stays authored, so the ribbon keeps the ~25 %
     *  see-through the capture shows. 1 (the default) leaves every existing mesh
     *  emitter byte-identical. */
    private readonly gain: number;
    /** Extra screen rotation (deg) on top of the particle's own - the emitter transform's
     *  z-angle, which poses a LOCAL-space mesh particle. 0 (the default) for every textured
     *  mesh emitter, whose current orientation measures correct as it stands. */
    private readonly rotOffsetDeg: number;
    /** The emitter's exported screen basis for an out-of-plane LOCAL-aligned emitter, or
     *  null: the z-angle path. Columns are the images of local x and y in Y-up px; the
     *  particle's own spin is applied inside that frame, so a mirrored basis reverses the
     *  screen sense of the spin the way the emitter's frame does. For an in-plane basis
     *  (cos rot, sin rot), (-sin rot, cos rot) this reduces exactly to the z-angle path. */
    private readonly basis: [number, number, number, number] | null;
    private readonly shaded: Float32Array | null;
    /** A `Disturb GrabPass` head: its values, its two maps, and the px of one position unit its program moves vertices by. */
    private readonly grab: { params: GrabParams; textures: GrabTextures; unit: number } | null;

    constructor(data: IParticleSystemData, texture: PIXI.Texture, blend: "additive" | "normal", getBudget: () => number, gain = 1, rotOffsetDeg = 0, vad: IVertexDissolve | null = null, grab: { params: GrabParams; textures: GrabTextures; unit: number } | null = null) {
        super(data, texture, null, blend, getBudget, null, vad);
        this.grab = grab;
        this.meshTexture = texture;
        this.gain = gain;
        this.rotOffsetDeg = rotOffsetDeg;
        this.basis = MESH_BASIS_ON && Array.isArray(data.meshBasis) && data.meshBasis.length === 4 ? data.meshBasis : null;
        // Build the shared geometry ONCE: mesh-local positions with Y negated and
        // UV V-flipped (authored Y-up / Unity-V -> Pixi), exactly like the scene-mesh
        // layers (sceneMesh.buildLayerMesh), plus the per-vertex RGBA edge mask.
        const m = data.mesh ?? { pos: [], uv: [], idx: [] };
        const n = m.pos.length / 2;
        const vertices = new Float32Array(m.pos.length);
        const uvs = new Float32Array(n * 2);
        const colors = new Float32Array(n * 4);
        const hasCol = Array.isArray(m.col) && m.col.length >= n * 4;
        for (let i = 0; i < n; i++) {
            vertices[i * 2] = m.pos[i * 2];
            vertices[i * 2 + 1] = -m.pos[i * 2 + 1];
            uvs[i * 2] = m.uv[i * 2] ?? 0;
            uvs[i * 2 + 1] = data.storyExact && !vad ? (m.uv[i * 2 + 1] ?? 0) : 1 - (m.uv[i * 2 + 1] ?? 0);
            colors[i * 4] = hasCol ? (m.col as number[])[i * 4] : 1;
            colors[i * 4 + 1] = hasCol ? (m.col as number[])[i * 4 + 1] : 1;
            colors[i * 4 + 2] = hasCol ? (m.col as number[])[i * 4 + 2] : 1;
            colors[i * 4 + 3] = hasCol ? (m.col as number[])[i * 4 + 3] : 1;
        }
        type BufArg = ConstructorParameters<typeof PIXI.Buffer>[0];
        this.geometry = new PIXI.Geometry();
        this.geometry.addAttribute("aVertexPosition", new PIXI.Buffer(vertices as unknown as BufArg), 2);
        this.geometry.addAttribute("aUV", new PIXI.Buffer(uvs as unknown as BufArg), 2);
        this.geometry.addAttribute("aColor", new PIXI.Buffer(colors as unknown as BufArg), 4);
        this.geometry.addIndex(new PIXI.Buffer(new Uint16Array(m.idx) as unknown as BufArg));
        this.shaded = data.stepAge && hasCol ? colors.slice() : null;
        if (vad) {
            const words = vadMeshWords(m.uv.slice(0, n * 2), data.mainST, vad.st);
            this.geometry.getBuffer("aUV").update(new Float32Array(words[0]) as unknown as BufArg);
            this.geometry.addAttribute("aDissolveUV", new PIXI.Buffer(new Float32Array(words[1]) as unknown as BufArg), 2);
        }
    }

    protected override createParticleDisp(): PIXI.Mesh {
        if (this.grab) {
            const mesh = new GrabMesh(this.grabGeometry(), grabShader(this.grab.params, this.grab.textures), this.grab.params.kind === "once");
            mesh.blendMode = PIXI.BLEND_MODES.NORMAL;
            if (storyCulls(this.data)) cullSide(mesh, this.data.cull ?? 0);
            return mesh as unknown as PIXI.Mesh;
        }
        // One shader instance per particle so uTint/uAlpha vary independently; the
        // program itself is cached by source, so this only clones the uniform group.
        const shader = this.vad
            ? PIXI.Shader.from(STORY_VAD_CELL_VERT, STORY_VAD_CELL_FRAG, vadUniforms(this.vad, this.storyHdr ?? STORY_HDR_ONE, undefined))
            : this.data.storyExact
              ? PIXI.Shader.from(STORY_MESH_VERT, this.meshTexture.baseTexture.alphaMode === PIXI.ALPHA_MODES.NPM ? STORY_MESH_STRAIGHT_FRAG : STORY_MESH_FRAG, {
                    uSampler: this.meshTexture,
                    uTint: new Float32Array([1, 1, 1]),
                    uAlpha: 1,
                    uHdr: this.storyHdr ?? STORY_HDR_ONE,
                    uMainST: storyMeshST(this.data.mainST),
                    uPassOut: passOut(this.data.pass),
                })
              : PIXI.Shader.from(this.sheeted() ? MESH_SHEET_VERT : MESH_VERT, MESH_FRAG, {
                    uSampler: this.meshTexture,
                    uTint: new Float32Array([1, 1, 1]),
                    uAlpha: 1,
                    uBoost: this.blend === "additive" ? meshBoostOverride() : this.gain * meshNormGain(),
                    ...(this.sheeted() ? { uCell: new Float32Array([0, 0, 1, 1]) } : {}),
                });
        const mesh = new PIXI.Mesh(this.data.alignFrame || this.shaded ? this.framedGeometry() : this.geometry, shader);
        mesh.blendMode = this.blend === "additive" ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
        if (storyCulls(this.data)) cullSide(mesh, this.data.cull ?? 0);
        return mesh as unknown as PIXI.Mesh;
    }

    /** An operator mesh with a texture sheet: Unity maps the mesh's UVs into the particle's live cell (`?meshsheet=0` sends the system back to the sprite path). */
    private sheeted(): boolean {
        return meshSheetOf(this.data) && !this.vad && !this.grab && this.meshTexture !== PIXI.Texture.WHITE && this.frames.length > 1;
    }

    private grabGeometry(): PIXI.Geometry {
        const g = this.framedGeometry();
        const base = g.getBuffer("aVertexPosition");
        type BufArg = ConstructorParameters<typeof PIXI.Buffer>[0];
        g.addAttribute("aMoved", new PIXI.Buffer(new Float32Array(base.data.length) as unknown as BufArg, false), 2);
        return g;
    }

    /** Moves every vertex as the program's vertex stage does, in the system's own space (px of the container's frame, Y up from the mesh's Y down, `unit` px a unit), then back to the mesh's local frame. */
    private moveGrab(m: PIXI.Mesh): void {
        const { params, unit } = this.grab as NonNullable<MeshEmitter["grab"]>;
        const out = m.geometry.getBuffer("aMoved");
        m.transform.updateLocalTransform();
        grabMoved(params, m.geometry.getBuffer("aVertexPosition").data as unknown as Float32Array, m.transform.localTransform, unit, out.data as unknown as Float32Array);
        out.update();
    }

    private framedGeometry(): PIXI.Geometry {
        const g = new PIXI.Geometry();
        const base = this.geometry;
        type BufArg = ConstructorParameters<typeof PIXI.Buffer>[0];
        g.addAttribute("aVertexPosition", this.data.alignFrame ? new PIXI.Buffer(new Float32Array(base.getBuffer("aVertexPosition").data.length) as unknown as BufArg, false) : base.getBuffer("aVertexPosition"), 2);
        g.addAttribute("aUV", base.getBuffer("aUV"), 2);
        g.addAttribute("aColor", this.shaded ? new PIXI.Buffer(this.shaded.slice() as unknown as BufArg, false) : base.getBuffer("aColor"), 4);
        g.addIndex(base.getIndex());
        return g;
    }

    private shade(m: PIXI.Mesh, hex: number, alpha: number): void {
        const src = this.shaded;
        if (!src) return;
        const buf = m.geometry.getBuffer("aColor");
        const out = buf.data as unknown as Float32Array;
        const own = [((hex >> 16) & 0xff) / 255, ((hex >> 8) & 0xff) / 255, (hex & 0xff) / 255, alpha];
        for (let k = 0; k < out.length; k++) out[k] = meshShade(own[k & 3], src[k]);
        buf.update();
        const u = (m.shader as PIXI.Shader).uniforms;
        (u.uTint as Float32Array).fill(1);
        u.uAlpha = this.vad ? 1 : this.container.alpha;
    }

    private placeFramed(m: PIXI.Mesh, p: IParticle, sz: number): void {
        const src = this.data.mesh;
        if (!src || !this.data.alignFrame) return;
        const buf = m.geometry.getBuffer("aVertexPosition");
        const out = buf.data as unknown as Float32Array;
        const sy = p.szY ?? sz * p.aspectY;
        const sd = p.szZ ?? sz * (p.aspectZ ?? 1);
        const block = storyBlock(this.data, p, [sz, sy, sd]);
        const t = block ?? storyFrame(this.data, p);
        const [kx, ky, kz] = block ? [1, 1, 1] : [sz, sy, sd];
        for (let k = 0; k < out.length / 2; k++) {
            const x = src.pos[k * 2] * kx;
            const y = src.pos[k * 2 + 1] * ky;
            const z = (src.z?.[k] ?? 0) * kz;
            const o = block ? meshSpot(block, x, y, z) : null;
            out[k * 2] = o ? o[0] : t[0] * x + t[1] * y + t[2] * z;
            out[k * 2 + 1] = o ? -o[1] : -(t[3] * x + t[4] * y + t[5] * z);
        }
        buf.update();
        m.position.set(p.x, -p.y);
        m.scale.set(1);
        m.rotation = 0;
    }

    protected override applyDisp(disp: PIXI.Sprite | PIXI.Mesh, p: IParticle, sz: number, hex: number, alpha: number, lf: number): void {
        const m = disp as PIXI.Mesh;
        if (this.data.alignFrame) {
            this.placeFramed(m, p, sz);
        } else if (this.basis) {
            // M = B * R(-rot) * sz: the basis columns take the place of the z-angle rotation
            // (they ARE that rotation for an in-plane emitter), and the particle's spin turns
            // inside the emitter frame with the same sign the z-angle path uses.
            const [bxx, bxy0, byx0, byy] = this.basis;
            // `D B D` negates the off-diagonal terms; identical to `B` on a rotation.
            const bxy = MESH_BASIS_ALT ? -bxy0 : bxy0;
            const byx = MESH_BASIS_ALT ? -byx0 : byx0;
            const th = -p.rot * DEG;
            const c = Math.cos(th);
            const s = Math.sin(th);
            const a = (bxx * c + byx * s) * sz;
            const b = (bxy * c + byy * s) * sz;
            const cc = (-bxx * s + byx * c) * sz;
            const d = (-bxy * s + byy * c) * sz;
            m.transform.setFromMatrix(new PIXI.Matrix(a, b, cc, d, p.x, -p.y));
        } else {
            m.position.set(p.x, -p.y);
            // The geometry is raw mesh-local; Unity scales the mesh by the particle
            // size, and startSize is already emitter-scaled to px -> finalPx = local × sz.
            m.scale.set(sz);
            m.rotation = (this.rotOffsetDeg - p.rot) * DEG;
        }
        const u = (m.shader as PIXI.Shader).uniforms;
        (u.uTint as Float32Array)[0] = ((hex >> 16) & 0xff) / 255;
        (u.uTint as Float32Array)[1] = ((hex >> 8) & 0xff) / 255;
        (u.uTint as Float32Array)[2] = (hex & 0xff) / 255;
        // Custom shader ignores worldAlpha, so fold the container-level additive
        // pile-gain (set on this.container.alpha) into the per-particle opacity.
        u.uAlpha = alpha * this.container.alpha;
        if (this.sheeted()) {
            const f = this.frameAt(lf, p.sheetPick, p.pct);
            const [cell, b] = [u.uCell as Float32Array, f.baseTexture];
            const none = f === PIXI.Texture.EMPTY;
            cell.set(none ? [0, 0, 0, 0] : [f.frame.x / b.width, f.frame.y / b.height, f.frame.width / b.width, f.frame.height / b.height]);
            if (none) u.uAlpha = 0;
        }
        if (this.vad) {
            u.uAlpha = Math.round(alpha * 255) / 255;
            u.uFade = this.container.alpha;
        }
        this.shade(m, hex, alpha);
        if (this.grab) {
            this.moveGrab(m);
            setGrabTime(m.shader as PIXI.Shader, this.clock);
        }
    }

    override destroy(): void {
        super.destroy();
        this.geometry.destroy();
    }
}

// Ram-shader emitter: GLSL port of the game's ramp-tint + dissolve + UV-disturb compositor
// (extracted from its GLES3 shader blob). A plain tinted billboard loses the per-pixel ramp
// (`_RamTex`), the soft dissolve edge (`_DissolveTex` + `_Amount`/`_BorderWidth`) and the flow
// disturbance (`_DisturbTex`), so each emitter's live particles draw as one PIXI.Mesh.
//
// Vertex-disturb displacement (vertex texture-fetch wobble) is approximated as the identity.

const RAM_VERT = `
precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aUV;
attribute vec4 aColor;
attribute vec4 aCustom;
attribute vec4 aCustom2;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
uniform vec4 uMainST;
uniform vec4 uDissolveST;
uniform vec4 uDissolveST2;
uniform vec4 uDisturbST;
uniform vec4 uWeightST;
uniform vec4 uRamST;
uniform vec2 uRamFlip;
uniform float uSheeted;
uniform vec2 uMainScroll;
uniform vec2 uDissolveScroll;
uniform vec2 uDisturbScroll;
uniform vec4 uMainRot;
uniform vec4 uDissolveRot;
uniform vec4 uDisturbRot;
uniform vec4 uRamRot;
varying vec2 vMainUV;
varying vec2 vDissolveUV;
varying vec2 vDissolveUV2;
varying vec2 vDisturbUV;
varying vec2 vWeightUV;
varying vec2 vRamUV;
varying vec2 vRawUV;
varying vec4 vColor;
varying vec4 vCustom;
// The vertex program packs each rotation as a 2x2 read via dot(uv, R.xz) / dot(uv, R.yw),
// so R is [[x, z], [y, w]] and rotMat2(0) = [1,0,0,1] is the identity.
vec2 ptclRot2(vec2 uv, vec4 r) {
    vec2 p = uv - vec2(0.5, 0.5);
    return vec2(dot(p, r.xz), dot(p, r.yw)) + vec2(0.5, 0.5);
}
void main() {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
    // Unity samples textures V-bottom-up but the exported PNGs are top-down, so
    // TRANSFORM_TEX offsets land in the mirrored half of the atlas. Flip V after
    // applying each _ST so partial-region samples (e.g. the reticle crosshair
    // arms carved from a shared glint atlas) hit the intended sub-rect.
    // A SHEETED system's aUV has been rewritten by the Texture Sheet block into PNG RASTER
    // space (row-major, top-down: v0 = floor(frame/tilesX)/tilesY). Every _ST below is authored
    // against UNITY's convention, so the two disagree and the composed coordinate is wrong.
    // Feeding the PNG coordinate straight into a Unity _ST is what pushed Civilight Eterna's
    // terrain dissolve entirely OUTSIDE [0,1] (measured y -0.671..-0.082, 0% in range); that
    // texture CLAMPS, so every texel sampled one dark edge row and the whole reveal drew nothing,
    // with no other symptom to go on.
    //
    // The correction is a 180-degree flip of the tile -- BOTH axes -- applied before each _ST.
    //
    // V was established first (the terrain rendered upside down, and a cut-out texture's alpha
    // makes orientation visible where luminance cannot). U was found the same way, by warping the
    // texture through the shader's own per-pixel UV and reading which texels land where: at cet's
    // t=8 the frame's LEFT edge sampled u 0.856 (dense art, texture alpha 0.983) and its RIGHT
    // edge u 0.166 (alpha 0.213), i.e. mirrored - while the capture puts the dense ruins on the
    // RIGHT. Flipping U as well: cet 29.172 -> 24.497, mly -0.012, the other six BIT-IDENTICAL.
    //
    // WARNING: stated as MEASURED, not derived, and NO BACKTICKS in here -- this is a template
    // literal. The obvious mechanism does not survive checking: these planes are authored at
    // rot 180, but that is not general -- of the 218 sheeted ram systems in the corpus, 73 sit at
    // rot 0 and only 54 at 180. And with tilesX == 1 the sheet block leaves u untouched
    // (u0 = 0, cw = 1), so U ought to behave like a non-sheeted system, which needs no flip.
    // The scoped flip is nonetheless strictly better than the global ramflip=u everywhere the two
    // differ (cet 24.497 vs 24.928; cel and mue exactly unchanged rather than nudged), so the
    // gate is doing real work even though the reason is not yet pinned down.
    vec2 uvU = uSheeted > 0.5 ? vec2(1.0 - aUV.x, 1.0 - aUV.y) : aUV;
    // Per-lookup UV ROTATION about the (0.5, 0.5) texel centre, applied BETWEEN the ST and the
    // scroll, exactly as the decompiled Ram/Disturb vertex program does it and exactly as the
    // scene path already does (see sceneMesh's rot2 + ISceneRam.uvRot). Identity when the
    // matrix is [1,0,0,1], which is what rotMat2(0) returns, so an unrotated system is
    // bit-identical. NOTE: no backticks in here, this is inside a template literal.
    // aCustom2.xy / .zw: per-particle MAIN and DISTURB uv offsets (payload 1,2 and 7,8),
    // the same positional CustomData decode as the dissolve offset below.
    vMainUV = ptclRot2(uvU * uMainST.xy + uMainST.zw, uMainRot) + uMainScroll + aCustom2.xy;
    // + aCustom.zw: the PER-PARTICLE dissolve-UV offset the game feeds through
    // in_TEXCOORD1.xy (u_xlat16_2.xy = dissolveUV + in_TEXCOORD1.xy in the Ram vertex
    // program). Zero for every system without a dissolve-UV curve, so this is inert
    // unless the CustomData actually authors it.
    vDissolveUV = ptclRot2(uvU * uDissolveST.xy + uDissolveST.zw, uDissolveRot) + uDissolveScroll + aCustom.zw;
    vDissolveUV2 = ptclRot2(uvU * uDissolveST2.xy + uDissolveST2.zw, uDissolveRot) + uDissolveScroll + aCustom.zw;
    vDisturbUV = ptclRot2(uvU * uDisturbST.xy + uDisturbST.zw, uDisturbRot) + uDisturbScroll + aCustom2.zw;
    vWeightUV = uvU * uWeightST.xy + uWeightST.zw;
    vRamUV = ptclRot2(uvU * uRamST.xy + uRamST.zw, uRamRot);
    vRamUV = mix(vRamUV, vec2(1.0) - vRamUV, uRamFlip);
    vRawUV = aUV;
    vMainUV.y = 1.0 - vMainUV.y;
    vDissolveUV.y = 1.0 - vDissolveUV.y;
    vDissolveUV2.y = 1.0 - vDissolveUV2.y;
    vDisturbUV.y = 1.0 - vDisturbUV.y;
    vWeightUV.y = 1.0 - vWeightUV.y;
    vRamUV.y = 1.0 - vRamUV.y;
    vColor = aColor;
    vCustom = aCustom;
}
`;

const RAM_VERT_STORY = RAM_VERT.replace("uMainST.zw, uMainRot) + uMainScroll + aCustom2.xy;", "uMainST.zw + aCustom2.xy, uMainRot) + uMainScroll;")
    .replace("uDissolveST.zw, uDissolveRot) + uDissolveScroll + aCustom.zw;", "uDissolveST.zw + aCustom.zw, uDissolveRot) + uDissolveScroll;")
    .replace("uDissolveST2.zw, uDissolveRot) + uDissolveScroll + aCustom.zw;", "uDissolveST2.zw + aCustom.zw, uDissolveRot) + uDissolveScroll;")
    .replace("uDisturbST.zw, uDisturbRot) + uDisturbScroll + aCustom2.zw;", "uDisturbST.zw + aCustom2.zw, uDisturbRot) + uDisturbScroll;")
    .replace("uniform vec4 uRamRot;", "uniform vec4 uRamRot;\nuniform vec4 uWeightRot;")
    .replace("vWeightUV = uvU * uWeightST.xy + uWeightST.zw;", "vWeightUV = ptclRot2(uvU * uWeightST.xy + uWeightST.zw, uWeightRot);");

const RAM_FRAG = `
precision highp float;
varying vec2 vMainUV;
varying vec2 vDissolveUV;
varying vec2 vDissolveUV2;
varying vec2 vDisturbUV;
varying vec2 vWeightUV;
varying vec2 vRamUV;
varying vec2 vRawUV;
varying vec4 vColor;
varying vec4 vCustom;
uniform sampler2D uMainTex;
uniform sampler2D uRamTex;
uniform sampler2D uDisturbTex;
uniform sampler2D uWeightTex;
uniform float uHasWeight;
uniform sampler2D uDissolveTex;
uniform sampler2D uDissolveTex2;
uniform vec4 uMainColor;
uniform float uOpacity;
uniform float uBorderWidth;
uniform float uAmount;
uniform float uIntensityU;
uniform float uIntensityV;
uniform float uDisturbInfluenceDissolveUV;
uniform float uDisturbInfluenceMainUV;
uniform float uHasDisturb;
uniform float uHasDissolve;
uniform float uHasDissolve2;
uniform float uAmount2;
uniform float uBorderWidth2;
uniform float uHasRam;
uniform float uDisturbBias;
uniform float uDisturbGain;
uniform float uRamUVDebug;
uniform float uRamTerm;
uniform float uAdditive;
uniform float uMainOff;
uniform float uTonemap;
uniform float uRgb2;
uniform float uAlpha2;
void main() {
    float disturbSample = uHasDisturb > 0.5 ? texture2D(uDisturbTex, vDisturbUV).x : 0.0;
    // DIAGNOSTIC (?ramdist=): uDisturbBias re-centres the warp. 0.0 = the shipped one-sided
    // read (offset 0..intensity); 0.5 = bipolar (-intensity/2..+intensity/2), which is how a
    // Unity flow/disturb map is normally consumed. uDisturbGain scales the whole term.
    // _WeightTex masks the offset PER AXIS, which is why it is a vec2 and not a scalar. Unity:
    // dOff = (custom + intensity) * disturb.x * texture(_WeightTex, wUV).xy. An unbound slot is
    // weight 1, so every material that does not bind one is bit-identical.
    // (No backticks in this block: the shader is a TEMPLATE LITERAL and one would end it.)
    vec2 weight = uHasWeight > 0.5 ? texture2D(uWeightTex, vWeightUV).xy : vec2(1.0);
    vec2 dOff = (vCustom.y + vec2(uIntensityU, uIntensityV)) * (disturbSample - uDisturbBias) * uDisturbGain * weight;
    vec2 mUV = dOff * uDisturbInfluenceMainUV + vMainUV;
    vec2 dsUV = dOff * uDisturbInfluenceDissolveUV + vDissolveUV;
    vec4 col = mix(texture2D(uMainTex, mUV), vec4(1.0), uMainOff) * uMainColor * vColor;
    col += col; // faithful *2 (also makes _MainColor.a=0.5 neutral on alpha)
    // DIAGNOSTIC (?ramrgb2=<f>), default 1 = no-op. ⛔ The x2 on RGB is NOT the error.
    // Isolating Civilight Eterna's background planes out of the capture (difference across their
    // own authored 0.502->0 fade, restricted to pixels a matched no-fade window proves static)
    // reads our planes at 2.1-2.26x the game's, stable over masks from 1% to 10.6% of the frame.
    // But a fade delta is (a0-a1)*(P - B): it measures the plane against WHAT IS BEHIND IT, not
    // the plane. Scaling this factor is measured WORSE at every setting, alone and jointly with
    // the Reinhard: (rgb2, tonemap) = (1, 0.5) 30.035 | (0.7, 0) 30.206 | (0.5, 0) 32.046 |
    // (0.5, 0.15) 32.320 | (0.5, 0.3) 32.589 | (0.5, 0.5) 32.936. The shipped pair is optimal.
    col.rgb *= uRgb2;
    // DIAGNOSTIC (?ramalpha2=<f>), default 1 = no-op. ⛔ The alpha half of the doubling is REAL;
    // the plane IS opaque. The earlier justification for it was circular (it assumed the
    // conclusion), so it was tested properly: at 0.5 the planes sit at ~0.5 alpha and the skin
    // illustration shows through. That is measured WRONG - cet 29.172 -> 29.747, and per column
    // at t=8 it helps 630-720 (detail ratio 0.42 -> 0.64) while HURTING 720-810 (0.28 -> 0.20)
    // and the left edge (0.64 -> 0.40), and pushes the full-frame level further from the capture
    // (77.8 -> 81.1 against 70.9). So the right-edge ruins are composited ABOVE these planes in
    // the game, not seen through them.
    col.a *= uAlpha2;
    float dissolveTex = uHasDissolve > 0.5 ? texture2D(uDissolveTex, dsUV).x : 1.0;
    float threshold = vCustom.x + uAmount;
    // Game shader: sw = 1 - roundEven(threshold + 0.5). roundEven(y) ~= floor(y +
    // 0.5), so this is floor(threshold + 1.0). (Mis-porting this as floor(t+0.5)
    // disables the dissolve for low thresholds - the whole quad shows as a block
    // instead of the dissolve mask's shape, e.g. the targeting-ring reticles.)
    float sw = 1.0 - floor(threshold + 1.0);
    float bw = max(uBorderWidth, 1e-4);
    float edge = bw * sw + (dissolveTex - threshold);
    float dAlpha = clamp(edge / bw, 0.0, 1.0);
    // SECOND MASK - the Dissolve/ family multiplies two, each with its own threshold,
    // border and ST (verified against the decompiled Dissolve Add Double program). The
    // Ram/ and Disturb/ families bind only one, so uHasDissolve2 is 0 and this is exactly 1.
    if (uHasDissolve2 > 0.5) {
        float d2 = texture2D(uDissolveTex2, vDissolveUV2).x;
        float sw2 = 1.0 - floor(uAmount2 + 1.0);
        float bw2 = max(uBorderWidth2, 1e-4);
        dAlpha *= clamp((bw2 * sw2 + (d2 - uAmount2)) / bw2, 0.0, 1.0);
    }
    if (uHasRam > 0.5) {
        // NOTE: no un-premultiply here. PIXI premultiplies on upload where the game's shader
        // multiplies the ramp in with STRAIGHT alpha, so this looked like a real divergence --
        // but it is MEASURED INERT, because every ramp in the corpus that matters is a HARD
        // cut-out. Civilight Eterna's terrain ramp tex4 is 49% fully transparent and only 3.7%
        // PARTIALLY transparent, so alpha is ~1 wherever the plane draws at all and dividing by
        // it changes nothing (coverage 47.0% -> 46.4%, level identical to 0.1).
        col *= texture2D(uRamTex, vRamUV);
    }
    // DIAGNOSTIC (?ramterm=<n>): isolate which factor of the Ram alpha product collapses, by
    // dropping one term or painting one term as opaque greyscale. This is what resolved
    // Civilight Eterna's background planes going to exactly 0.00 five seconds after each one's
    // delay: term 2 restored them at every beat while term 1 did nothing, which put it in
    // col.a; then terms 4/6/7 showed mainTex.a, vColor.a and ramTex.a all pinned at 1.000
    // while col.a read 0.000 - leaving uMainColor, which is driven by the clip's
    // ram.mainColorCurve. Those curves are AUTHORED fades (bg_01 ramps 0.502 -> 0.000 over
    // t=5.33..6.00), so the planes switching off is correct, not a defect.
    //
    // ⚠️ When reading these paints, EXCLUDE the letterbox columns. The bars are pure black and
    // 17.8% of the frame, so a fully-white term averages 0.822 over a naive mask and reads as
    // "not opaque" - that cost a round.
    //   1 = drop the DISSOLVE  (a = col.a * uOpacity)
    //   2 = drop col.a         (a = dAlpha * uOpacity)
    //   3 = dissolve only      (a = dAlpha)
    if (uRamTerm > 0.5 && uRamTerm < 1.5) dAlpha = 1.0;
    if (uRamTerm > 1.5 && uRamTerm < 2.5) col.a = 1.0;
    if (uRamTerm > 2.5 && uRamTerm < 3.5) { col.a = 1.0; }
    // 4 = paint the RAM sampler's ALPHA as opaque greyscale; 5 = paint col.a (post-ram) likewise.
    if (uRamTerm > 3.5 && uRamTerm < 4.5) { gl_FragColor = vec4(vec3(texture2D(uRamTex, vRamUV).a), 1.0); return; }
    if (uRamTerm > 4.5 && uRamTerm < 5.5) { gl_FragColor = vec4(vec3(col.a), 1.0); return; }
    // 6 = the MAIN sampler's alpha; 7 = the per-particle VERTEX colour alpha.
    if (uRamTerm > 5.5 && uRamTerm < 6.5) { gl_FragColor = vec4(vec3(texture2D(uMainTex, mUV).a), 1.0); return; }
    if (uRamTerm > 6.5 && uRamTerm < 7.5) { gl_FragColor = vec4(vec3(vColor.a), 1.0); return; }
    // 10..13 = the RGB FACTORS, the twin of the alpha terms above. col.rgb is the product
    // texture(uMainTex, mUV).rgb * uMainColor.rgb * vColor.rgb, doubled, and when the composite is
    // short by a constant ratio the only way to say WHICH factor is short is to paint each one.
    // NOTE: no backticks in this block. The whole shader is a TEMPLATE LITERAL, so one backtick in
    // a comment terminates it and the rest of the GLSL is parsed as TypeScript.
    // Written opaque so the reader is the painted value itself, not a blend with what is behind.
    //   10 = the MAIN sampler's rgb at the warped UV   11 = uMainColor.rgb
    //   12 = the per-particle vColor.rgb               13 = the doubled product, pre-tonemap
    if (uRamTerm > 9.5 && uRamTerm < 10.5) { gl_FragColor = vec4(texture2D(uMainTex, mUV).rgb, 1.0); return; }
    if (uRamTerm > 10.5 && uRamTerm < 11.5) { gl_FragColor = vec4(uMainColor.rgb, 1.0); return; }
    if (uRamTerm > 11.5 && uRamTerm < 12.5) { gl_FragColor = vec4(vColor.rgb, 1.0); return; }
    if (uRamTerm > 12.5 && uRamTerm < 13.5) { gl_FragColor = vec4(col.rgb, 1.0); return; }
    // 8/9 = BLEND PROBE. 8 writes premultiplied BLACK at alpha 0.8, 9 writes nothing.
    // Under ADD (One,One) both are a no-op and must measure identical; under NORMAL
    // premultiplied (One,1-a) 8 multiplies the destination by 0.2 and 9 does not.
    if (uRamTerm > 7.5 && uRamTerm < 8.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.8); return; }
    if (uRamTerm > 8.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0); return; }
    float a = clamp(dAlpha * col.a * uOpacity, 0.0, 1.0);
    // The game feeds this into an HDR bloom+tonemap pass we don't run; the *2
    // above then just blows out. Compress highlights with a gentle Reinhard so
    // mids are untouched but the over-bright (esp. opaque normal-blend) tames.
    vec3 rgb = col.rgb / (1.0 + uTonemap * max(col.rgb, 0.0));
    // Premultiplied output: ADD (One,One) adds rgb*a; NORMAL over-blends by a.
    // ADDITIVE systems must not contribute to the destination ALPHA.
    //
    // The fragment is premultiplied, so ADD (One,One) adds rgb * a to the colour - correct -
    // but it ALSO adds a to the target's alpha. That is harmless on an opaque canvas, and it
    // is a real bug inside the HDR pass: the scene renders into a half-float RGBA target whose
    // alpha the tonemap composite then honours, so an additive fragment OCCLUDES the environment
    // behind it in proportion to its own alpha. A dark additive quad therefore DARKENS the frame,
    // which additive blending is supposed to make impossible.
    //
    // Measured on Civilight Eterna's guangyun01 (the 5983 px pink halo that lights her left
    // half from t=16.2): writing premultiplied BLACK at alpha 0.8 took the frame 63.40 -> 12.43,
    // a factor of 0.196 = 1 - 0.8, i.e. exactly a NORMAL over-blend. With ?nohdr=1 the same
    // write is a perfect no-op, and forcing blendMode = ADD unconditionally changes nothing -
    // so the blend mode was never the problem, the alpha channel was.
    gl_FragColor = vec4(rgb * a, uAdditive > 0.5 ? 0.0 : a);
    // DIAGNOSTIC (?ramuv=1): paint the RAM sampler's UV instead of the shaded result, so a
    // collapsed or mis-tiled vRamUV is visible directly rather than inferred from luminance.
    if (uRamUVDebug > 0.5) gl_FragColor = vec4(fract(vRamUV.x), fract(vRamUV.y), 0.0, 1.0);
    if (uRamUVDebug > 1.5) gl_FragColor = vec4(fract(vRawUV.x), fract(vRawUV.y), 0.0, 1.0);
    // ?ramuv=3 paints the DISSOLVE sampler's UV, and ?ramuv=4 its RAW (pre-fract) value scaled
    // into 0..1 over [-1,2] so an out-of-range coordinate is visible as such rather than wrapped.
    // A dissolve UV pushed outside [0,1] under CLAMP pins the whole quad to one edge row, which
    // reads as "the system draws nothing" with no other symptom.
    if (uRamUVDebug > 2.5 && uRamUVDebug < 3.5) gl_FragColor = vec4(fract(dsUV.x), fract(dsUV.y), 0.0, 1.0);
    if (uRamUVDebug > 3.5) gl_FragColor = vec4((dsUV.x + 1.0) / 3.0, (dsUV.y + 1.0) / 3.0, 0.0, 1.0);
}
`;

/** The game's `1 - roundEven(threshold + 0.5)`, exact at a threshold of 0, and a V lookup held inside a texture that clamps along V only. */
const RAM_FRAG_EXACT = RAM_FRAG.replace("uniform float uDisturbInfluenceDissolveUV;", "uniform vec2 uDisturbInfluenceDissolveUV;")
    .replace("uniform float uTonemap;\n", "uniform float uTonemap;\nuniform float uClampRgb;\nuniform float uPassOut;\n")
    .replace("gl_FragColor = vec4(rgb * a, uAdditive > 0.5 ? 0.0 : a);", "gl_FragColor = uPassOut > 0.5 ? vec4(rgb, a) : vec4(rgb * a, uAdditive > 0.5 ? 0.0 : a);")
    .replace("vec3 rgb = col.rgb / (1.0 + uTonemap * max(col.rgb, 0.0));", "vec3 rgb = uClampRgb > 0.5 ? clamp(col.rgb, 0.0, 1.0) : col.rgb / (1.0 + uTonemap * max(col.rgb, 0.0));")
    .replace("uniform float uAlpha2;\n", "uniform float uAlpha2;\nuniform vec2 uMainVLim;\nuniform vec2 uDissolveVLim;\nfloat roundEven(float x) {\n    float f = floor(x);\n    float d = x - f;\n    if (d > 0.5) return f + 1.0;\n    if (d < 0.5) return f;\n    return mod(f, 2.0) == 0.0 ? f : f + 1.0;\n}\n")
    .replace("float sw = 1.0 - floor(threshold + 1.0);", "float sw = 1.0 - roundEven(threshold + 0.5);")
    .replace("float sw2 = 1.0 - floor(uAmount2 + 1.0);", "float sw2 = 1.0 - roundEven(uAmount2 + 0.5);")
    .replace("vec2 dsUV = dOff * uDisturbInfluenceDissolveUV + vDissolveUV;", "vec2 dsUV = dOff * uDisturbInfluenceDissolveUV + vDissolveUV;\n    mUV.y = clamp(mUV.y, uMainVLim.x, uMainVLim.y);\n    dsUV.y = clamp(dsUV.y, uDissolveVLim.x, uDissolveVLim.y);");
const RAM_FRAG_OP = DISSOLVE_EVEN_ON
    ? RAM_FRAG.replace("uniform float uAlpha2;\n", `uniform float uAlpha2;\n${ROUND_EVEN_GLSL}`).replace("float sw = 1.0 - floor(threshold + 1.0);", "float sw = 1.0 - roundEven(threshold + 0.5);").replace("float sw2 = 1.0 - floor(uAmount2 + 1.0);", "float sw2 = 1.0 - roundEven(uAmount2 + 0.5);")
    : RAM_FRAG;
const RAM_FRAG_STORY = RAM_FRAG_EXACT.replace("* uDisturbGain * weight;", "* uDisturbGain * weight * vec2(1.0, -1.0);");
const NO_V_LIM = [-1e9, 1e9];

/** Story systems: each family's colour and alpha products in its program's own order (`uColorOrder`, {@link ramColorOrder}); the `Dissolve/` families tint the vertex colour in the vertex program. */
const RAM_VERT_ORDERED = RAM_VERT_STORY.replace("varying vec4 vCustom;", "varying vec4 vCustom;\nvarying vec4 vTinted;\nuniform vec4 uMainColor;\nuniform float uVertexTint;").replace(
    "    vColor = aColor;",
    "    vColor = aColor;\n    vTinted = uVertexTint > 1.5 ? vec4(aColor.rgb * uMainColor.rgb, aColor.a) : aColor * uMainColor;",
);
const ramOrdered = (src: string): string =>
    src
        .replace("varying vec4 vCustom;", "varying vec4 vCustom;\nvarying vec4 vTinted;\nuniform float uColorOrder;\nuniform float uMainColorACtrl;\nuniform float uFractUV;")
        .replace("    mUV.y = clamp(mUV.y, uMainVLim.x, uMainVLim.y);", "    if (uFractUV > 0.5) {\n        mUV = vec2(fract(mUV.x), 1.0 - fract(1.0 - mUV.y));\n        dsUV = vec2(fract(dsUV.x), 1.0 - fract(1.0 - dsUV.y));\n    }\n    mUV.y = clamp(mUV.y, uMainVLim.x, uMainVLim.y);")
        .replace(
            "    vec4 col = mix(texture2D(uMainTex, mUV), vec4(1.0), uMainOff) * uMainColor * vColor;\n    col += col; // faithful *2 (also makes _MainColor.a=0.5 neutral on alpha)",
            [
                "    vec4 tex0 = mix(texture2D(uMainTex, mUV), vec4(1.0), uMainOff);",
                "    vec4 col = tex0 * uMainColor;",
                "    col = col * vColor;",
                "    if (uColorOrder > 0.5 && uColorOrder < 1.5) { vec4 vt = vTinted + vTinted; col = vt * tex0; }",
                "    if (uColorOrder > 1.5 && uColorOrder < 2.5) { vec3 c3 = tex0.rgb * vTinted.rgb; col = vec4(c3 + c3, tex0.a * uMainColor.a * vTinted.a); }",
                "    if (uColorOrder > 2.5 && uColorOrder < 3.5) { col = col + col; col = col * (uMainColorACtrl * (uMainColor.a + -1.0) + 1.0); }",
                "    if (uColorOrder > 3.5) { col = col * uMainColor.a; col = col + col; }",
            ].join("\n"),
        )
        .replace(
            "    float a = clamp(dAlpha * col.a * uOpacity, 0.0, 1.0);",
            ["    float aw = uColorOrder < 0.5 ? dot(col.ww, vec2(uOpacity)) : (uColorOrder > 1.5 && uColorOrder < 2.5 ? dot(vec2(col.a), vec2(uOpacity, uOpacity)) : col.a);", "    float a = uColorOrder > 1.5 && uColorOrder < 2.5 ? clamp(dAlpha * aw + (-aw) + aw, 0.0, 1.0) : clamp(dAlpha * aw, 0.0, 1.0);"].join("\n"),
        )
        .replace("vec3 rgb = uClampRgb > 0.5 ? clamp(col.rgb, 0.0, 1.0) :", "vec3 rgb = uClampRgb > 0.5 ? clamp(uColorOrder < 0.5 ? col.rgb * vec3(2.0, 2.0, 2.0) : col.rgb, 0.0, 1.0) :");
const RAM_FRAG_ORDERED = ramOrdered(RAM_FRAG_EXACT);
const RAM_FRAG_STORY_ORDERED = ramOrdered(RAM_FRAG_STORY);

export const STORY_VAD_CELL = { vert: STORY_VAD_CELL_VERT, frag: STORY_VAD_CELL_FRAG };

export const STORY_SHADERS = { trail: STORY_TRAIL_FRAG, mesh: STORY_MESH_FRAG, meshStraight: STORY_MESH_STRAIGHT_FRAG, meshVert: STORY_MESH_VERT, vad: STORY_VAD_FRAG, trailVert: STORY_TRAIL_VERT, ramVert: RAM_VERT_ORDERED, ram: RAM_FRAG_ORDERED, ramDisturb: RAM_FRAG_STORY_ORDERED };

/** 0 the `Ram/` and `Disturb/` products, 1 the `Dissolve/` families' doubled tinted vertex colour, 2 `Dissolve(CustomData)`, 3 `Disturb Anchor`, 4 `Disturb Origin`. */
export function ramColorOrder(kind: string): number {
    if (kind === "dissolve" || kind === "uvTween") return 1;
    return kind === "dissolveCd" ? 2 : kind === "anchor" ? 3 : kind === "origin" ? 4 : 0;
}

/** The exporter folds `Disturb Anchor`'s `1 + _MainColorACtrl (a - 1)` (`Disturb Origin`: `a`) into `_MainColor` in double precision; this undoes it, back to the material's single-precision colour. */
export function ramUnfoldColor(kind: string, folded: readonly number[], aCtrl = 0): number[] {
    const fa = folded[3] ?? 0;
    let a = fa;
    if (kind === "origin") a = Math.sqrt(Math.max(0, fa));
    else if (kind === "anchor" && aCtrl !== 0) {
        const b = 1 - aCtrl;
        const disc = Math.sqrt(Math.max(0, b * b + 4 * aCtrl * fa));
        const roots = [b >= 0 ? (2 * fa) / (b + disc) : (disc - b) / (2 * aCtrl), b >= 0 ? (-b - disc) / (2 * aCtrl) : (2 * fa) / (b - disc)];
        const kept = roots.filter((r) => r >= 0);
        a = kept.length === 1 ? kept[0] : roots.reduce((best, r) => (Math.abs(r * (1 + aCtrl * (r - 1)) - fa) < Math.abs(best * (1 + aCtrl * (best - 1)) - fa) ? r : best));
    } else if (kind !== "anchor") return [...folded];
    const k = kind === "origin" ? a : 1 + aCtrl * (a - 1);
    return [0, 1, 2].map((c) => Math.fround(k !== 0 ? (folded[c] ?? 0) / k : 0)).concat(Math.fround(a));
}

function ramColorUniform(ram: IRamData, folded: readonly number[], ordered: boolean): number[] {
    return ordered ? ramUnfoldColor(ram.kind, folded, ram.mainColorACtrl ?? 0) : (folded as number[]);
}

type RamTex = { main: PIXI.Texture | null; ram: PIXI.Texture | null; disturb: PIXI.Texture | null; weight?: PIXI.Texture | null; dissolve: PIXI.Texture | null; dissolve2?: PIXI.Texture | null; vHalfTexel?: [number, number] };

export function ramShaderOf(ram: IRamData, tex: RamTex, blend: "additive" | "normal", sheeted: number, exact = false, ordered = false, out: 0 | 1 = 0): PIXI.Shader {
    const rot = exact ? storyRots(ram) : null;
    const lim = (h = 0): number[] => (h > 0 ? [h, 1 - h] : NO_V_LIM);
    const disturbed = rot && DISTURB_CD_KINDS.includes(ram.kind);
    const order = ramColorOrder(ram.kind);
    const frag = ordered ? (disturbed ? RAM_FRAG_STORY_ORDERED : RAM_FRAG_ORDERED) : disturbed ? RAM_FRAG_STORY : exact ? RAM_FRAG_EXACT : RAM_FRAG_OP;
    return PIXI.Shader.from(ordered ? RAM_VERT_ORDERED : exact ? RAM_VERT_STORY : RAM_VERT, frag, {
        ...(exact ? { uMainVLim: lim(tex.vHalfTexel?.[0]), uDissolveVLim: lim(tex.vHalfTexel?.[1]) } : {}),
        ...(ordered ? { uColorOrder: order, uVertexTint: order === 1 || order === 2 ? order : 0, uMainColorACtrl: ram.mainColorACtrl ?? 0, uFractUV: ram.kind === "uvTween" ? 1 : 0 } : {}),
        uMainTex: tex.main ?? WHITE_TEX,
        uRamTex: tex.ram ?? WHITE_TEX,
        uDisturbTex: tex.disturb ?? WHITE_TEX,
        uWeightTex: tex.weight ?? WHITE_TEX,
        uWeightST: ram.weightST ?? [1, 1, 0, 0],
        uHasWeight: tex.weight && ptclWeightOn() ? 1 : 0,
        uDissolveTex: tex.dissolve ?? WHITE_TEX,
        uDissolveTex2: tex.dissolve2 ?? WHITE_TEX,
        uMainColor: ramColorUniform(ram, ram.mainColor, ordered),
        uOpacity: ram.opacity,
        uBorderWidth: ram.borderWidth,
        uAmount: ram.amount,
        uIntensityU: ram.intensityU,
        uIntensityV: ram.intensityV,
        uDisturbInfluenceDissolveUV: exact ? (ram.disturbInfluenceDissolveUVxy ?? [ram.disturbInfluenceDissolveUV, ram.disturbInfluenceDissolveUV]) : ram.disturbInfluenceDissolveUV,
        uDisturbInfluenceMainUV: ram.disturbInfluenceMainUV,
        uHasDisturb: tex.disturb ? 1 : 0,
        uHasDissolve: tex.dissolve ? 1 : 0,
        uHasDissolve2: tex.dissolve2 ? 1 : 0,
        uAmount2: ram.amount2 ?? 0,
        uBorderWidth2: ram.borderWidth2 ?? 0.1,
        uMainRot: rot ? rot[0] : ptclRotMat2((ram.uvRot?.[0] ?? 0) * ptclUvRotScale()),
        uDissolveRot: rot ? rot[1] : ptclRotMat2((ram.uvRot?.[1] ?? 0) * ptclUvRotScale()),
        uRamRot: rot ? rot[2] : ptclRotMat2((ram.uvRot?.[2] ?? 0) * ptclUvRotScale()),
        uDisturbRot: rot ? rot[3] : ptclRotMat2((ram.uvRot?.[3] ?? 0) * ptclUvRotScale()),
        ...(rot ? { uWeightRot: rot[4] } : {}),
        uHasRam: tex.ram && ramTexOn() ? 1 : 0,
        uTonemap: exact ? 0 : ramTonemap(),
        ...(exact ? { uClampRgb: 1, uPassOut: out } : {}),
        uRgb2: ramRgb2(),
        uAlpha2: ramAlpha2(),
        uMainOff: typeof window !== "undefined" && new URLSearchParams(window.location.search).get("rammain") === "0" ? 1 : 0,
        uRamFlip: ramFlip(),
        // 1 when the Texture Sheet block rewrites this system's aUV into PNG raster
        // space, in which case every _ST needs the coordinate converted to Unity space
        // first. Tracks exactly the condition that block runs under, so no other system
        // can be reached. `?ramtile=0` reverts.
        uSheeted: sheeted,
        uRamUVDebug: typeof window === "undefined" ? 0 : Number.parseFloat(new URLSearchParams(window.location.search).get("ramuv") ?? "0") || 0,
        uRamTerm: typeof window === "undefined" ? 0 : Number.parseFloat(new URLSearchParams(window.location.search).get("ramterm") ?? "0") || 0,
        uAdditive: blend === "additive" && ramAdditiveAlphaFix() ? 1 : 0,
        uDisturbBias: ramDisturb().bias,
        uDisturbGain: ramDisturb().gain,
        uMainST: ram.mainST,
        uDissolveST: ram.dissolveST,
        uDissolveST2: ram.dissolveST2 ?? [1, 1, 0, 0],
        uDisturbST: ram.disturbST,
        uRamST: ram.ramST,
        uMainScroll: [0, 0],
        uDissolveScroll: [0, 0],
        uDisturbScroll: [0, 0],
    });
}

interface IRamTrail {
    ram: IRamData | null;
    shader: PIXI.Shader;
}

/** A plain story trail's tint: the clip's while it writes the renderer's colour, the trail material's own after. */
function storyTrailTint(t: IRamTrail, trail: ITrail): void {
    if (t.ram || !trail.tint) return;
    const tint = trail.clipTint ?? trail.tint;
    t.shader.uniforms.uHdr = tint;
    t.shader.uniforms.uVertexTint = trail.vertexDissolve ? [1, 1, 1, 1] : tint.map((c) => c * 0.5);
}

function ramTick(t: IRamTrail, time: number, cine: number): void {
    if (!t.ram) return;
    const u = t.shader.uniforms;
    const frac = (v: number) => v - Math.floor(v);
    if (t.ram.mainColorCurve?.length) u.uMainColor = ramColorUniform(t.ram, sampleColorCurve(t.ram.mainColorCurve, cine), u.uColorOrder !== undefined);
    if (t.ram.amountCurve?.length) u.uAmount = sampleScalarKeys(t.ram.amountCurve, cine);
    u.uMainScroll = [frac(time * t.ram.mainSpeed[0]), frac(time * t.ram.mainSpeed[1])];
    u.uDissolveScroll = [frac(time * t.ram.dissolveSpeed[0]), frac(time * t.ram.dissolveSpeed[1])];
    u.uDisturbScroll = [frac(time * t.ram.disturbSpeed[0]), frac(time * t.ram.disturbSpeed[1])];
}

/** Trail texture u at each point: Stretch by length fraction, Tile by length in trail units, DistributePerSegment by index fraction, RepeatPerSegment by index. */
function trailU(trail: ITrail, xs: ArrayLike<number>, ys: ArrayLike<number>, n: number, out: Float32Array, seg?: Float32Array): void {
    const mode = trail.textureMode ?? 0;
    if (mode === 2 && seg) {
        const span = TRAIL_AGE[0] - TRAIL_AGE[trailSegDen];
        for (let i = 0; i < n; i++) {
            const i0 = Math.floor(seg[i]);
            const age = TRAIL_AGE[i0] + (TRAIL_AGE[Math.min(i0 + 1, trailSegDen)] - TRAIL_AGE[i0]) * (seg[i] - i0);
            out[i] = span > 0 ? (TRAIL_AGE[0] - age) / span : 0;
        }
        return;
    }
    if (mode === 2 || mode === 3) {
        for (let i = 0; i < n; i++) out[i] = seg ? seg[i] : mode === 3 ? i : n > 1 ? i / (n - 1) : 0;
        return;
    }
    let total = 0;
    out[0] = 0;
    for (let i = 1; i < n; i++) {
        total += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
        out[i] = total;
    }
    for (let i = 0; i < n; i++) {
        if (mode === 1) out[i] /= trail.unitPx || 1;
        else out[i] = total > 1e-6 ? out[i] / total : 0;
    }
}

const TRAIL_U = new Float32Array(TRAIL_HIST_MAX + 1);
const TRAIL_X = new Float32Array(TRAIL_HIST_MAX + 1);
const TRAIL_Y = new Float32Array(TRAIL_HIST_MAX + 1);

/** A per-particle trail rope drawn through the Ram program: the sprite rope's geometry plus vertex colour and its own texture u. */
class RamRope extends RopeMesh {
    private trailUv: Float32Array;
    private trailCol: Float32Array;
    private readonly uvBuf: PIXI.Buffer;
    private readonly colBuf: PIXI.Buffer;

    constructor(points: PIXI.Point[], width: number, t: IRamTrail, additive: boolean) {
        super(PIXI.Texture.WHITE, points, width);
        type BufArg = ConstructorParameters<typeof PIXI.Buffer>[0];
        const nv = points.length * 2;
        this.trailUv = new Float32Array(nv * 2);
        this.trailCol = new Float32Array(nv * 4);
        this.uvBuf = new PIXI.Buffer(this.trailUv as unknown as BufArg);
        this.colBuf = new PIXI.Buffer(this.trailCol as unknown as BufArg);
        const g = this.geometry;
        g.addAttribute("aUV", this.uvBuf, 2);
        g.addAttribute("aColor", this.colBuf, 4);
        g.addAttribute("aCustom", new PIXI.Buffer(new Float32Array(nv * 4) as unknown as BufArg), 4);
        g.addAttribute("aCustom2", new PIXI.Buffer(new Float32Array(nv * 4) as unknown as BufArg), 4);
        this.shader = t.shader as unknown as PIXI.MeshMaterial;
        this.blendMode = additive ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
    }

    /** Story joints: the first `n` points of the scratch strip, the rest of the rope folded onto the last; a rope too short grows. */
    strip(n: number): void {
        const g = this.geometry as PIXI.RopeGeometry;
        type BufArg = ConstructorParameters<typeof PIXI.Buffer>[0];
        if (n > g.points.length) {
            while (g.points.length < n * 2) g.points.push(new PIXI.Point());
            (g as unknown as { build(): void }).build();
            const nv = g.points.length * 2;
            this.trailUv = new Float32Array(nv * 2);
            this.trailCol = new Float32Array(nv * 4);
            for (const a of ["aCustom", "aCustom2"]) g.getBuffer(a).update(new Float32Array(nv * 4) as unknown as BufArg);
        }
        const v = g.buffers[0].data as unknown as Float32Array;
        if (!n) v.fill(0);
        for (let i = 0; n && i < g.points.length; i++) {
            const k = Math.min(i, n - 1);
            v.set(J.pos.subarray(k * 4, k * 4 + 4), i * 4);
            for (let side = 0; side < 2; side++) {
                this.trailUv.set([J.u[k], side], (i * 2 + side) * 2);
                this.trailCol.set(J.col.subarray(k * 4, k * 4 + 4), (i * 2 + side) * 4);
            }
        }
        g.buffers[0].update();
        this.uvBuf.update(this.trailUv as unknown as BufArg);
        this.colBuf.update(this.trailCol as unknown as BufArg);
    }

    /** Unity's trail vertex: u per texture mode, v across, colour = colorOverTrail(u) x colorOverLifetime(life) x the particle colour when inherited. */
    paint(trail: ITrail, lf: number, rand: number, own: IRGBA): void {
        const pts = (this.geometry as PIXI.RopeGeometry).points;
        const n = pts.length;
        for (let i = 0; i < n; i++) {
            TRAIL_X[i] = pts[i].x;
            TRAIL_Y[i] = pts[i].y;
        }
        trailU(trail, TRAIL_X, TRAIL_Y, n, TRAIL_U, segOf(trail));
        const life = trail.colorOverLifetime ? sampleColor(trail.colorOverLifetime, lf, rand) : null;
        const inh = trail.inheritParticleColor ?? false;
        const c01 = (v: number) => Math.max(0, Math.min(1, v));
        for (let i = 0; i < n; i++) {
            const band = trail.colorOverTrail ? sampleColor(trail.colorOverTrail, n > 1 ? i / (n - 1) : 0, rand) : null;
            const ch = (k: "r" | "g" | "b" | "a") => c01((band ? band[k] : 1) * (life ? life[k] : 1) * (inh ? own[k] : 1));
            const r = ch("r");
            const gg = ch("g");
            const b = ch("b");
            const a = ch("a");
            for (let side = 0; side < 2; side++) {
                const v = (i * 2 + side) * 2;
                this.trailUv[v] = TRAIL_U[i];
                this.trailUv[v + 1] = side;
                const c = (i * 2 + side) * 4;
                this.trailCol[c] = r;
                this.trailCol[c + 1] = gg;
                this.trailCol[c + 2] = b;
                this.trailCol[c + 3] = a;
            }
        }
        this.uvBuf.update();
        this.colBuf.update();
    }
}

/** A Ram particle: sim state only (no per-particle display object). */
interface IRamParticle {
    x: number;
    y: number;
    pct?: number;
    inv?: number;
    mix?: number;
    vx: number;
    vy: number;
    age: number;
    life: number;
    size: number;
    /** Quad HEIGHT (px) - differs from `size` only for a `startSizeY` system. */
    sizeY: number;
    rot: number;
    rotVel: number;
    back?: boolean;
    rand: number;
    volRand?: number;
    volR?: number[];
    forceR?: number[];
    solRand?: number;
    gravRand?: number;
    clampRand?: number;
    noiseRand?: number;
    /** Tumble-arm foreshortening of the x and y extents; 1 when off. */
    tumX: number;
    tumY: number;
    rx?: number;
    ry?: number;
    sizeZ?: number;
    vz?: number;
    z?: number;
    volX?: number;
    volY?: number;
    volZ?: number;
    dr?: number[];
    nzSize?: number;
    axis?: number[];
    sheetPick?: SheetPick;
    born?: number;
    kid?: IKidClock;
    cdRand?: number[];
    lf0?: number;
    nzBody?: LaneBody;
    col: IRGBA;
    own0?: number[];
    trail?: { hist: number[]; life: number; rope?: RamRope; last?: number[]; zs?: number[] };
    meshIdx?: number;
}

const WHITE_TEX = PIXI.Texture.WHITE;

interface SubEmitter {
    emitter: { emitAt(x: number, y: number): void };
    type: "birth" | "death";
}

function sampleScalarKeys(keys: [number, number][], t: number): number {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
        if (t <= keys[i][0]) {
            const [t0, v0] = keys[i - 1];
            const [t1, v1] = keys[i];
            return t1 > t0 ? v0 + ((v1 - v0) * (t - t0)) / (t1 - t0) : v1;
        }
    }
    return keys[keys.length - 1][1];
}

/** One Ram-shader emitter: simulates particles and draws them as a single mesh
 *  running the ported ramp/dissolve/disturb shader. */
class RamEmitter {
    readonly container = new PIXI.Container();
    /** The system's index in the export, set by the loader; read by the `?rambbvskip=` diagnostic. */
    sysIndex?: number;
    private scrolled?: IUvScrollState;
    scrollFrame(dt: number): void {
        const s = this.data.storyExact ? this.data.uvScroll : null;
        if (!s) return;
        const st = this.ram.disturbST;
        this.scrolled ??= s.at && s.keep ? { z: s.at.z, w: s.at.w, elapsed: 0, frames: 0 } : uvScrollStart(s, st);
        uvScrollFrame(s, this.scrolled, dt);
        if (s.at) [s.at.z, s.at.w] = [this.scrolled.z, this.scrolled.w];
        this.shader.uniforms.uDisturbST = [st[0], st[1], this.scrolled.z, this.scrolled.w];
    }
    private readonly data: IParticleSystemData;
    private readonly ram: IRamData;
    private readonly particles: IRamParticle[] = [];
    /** The emitter's exported screen basis for an out-of-plane LOCAL-aligned mesh emitter,
     *  or null: the mesh vertices then take only the particle's own spin, as they always
     *  did. Same matrix as `MeshEmitter.applyDisp`, `M = B R(-rot)`, same handedness switch. */
    private readonly basis: [number, number, number, number] | null;
    private readonly cap: number;
    private time = 0;
    /** Absolute seconds since the `_Start` began, on the REAL timeline - never scaled by
     *  `simulationSpeed` and never advanced by the prewarm pre-roll. Drives the DIRECTOR's
     *  curves (`scaleCurve`, the Ram `_MainColor` ramp); {@link time} drives the simulation. */
    private cineTime = 0;
    /** One `?geomdump=` line per emitter, not one per frame. */
    private geomDumped = false;
    private emitAcc = 0;
    private laneT = 0;
    private lawWait = 0;
    private lawLeft = 0;
    private lawPiece?: number;
    private lawWorld?: LaneWorld;
    /** Has this system EVER had a live particle? See {@link liveCount}. */
    everLive = false;
    /** How many times `spawn()` was CALLED. Separates "never tried" (delay, zero rate, an
     *  unreached window) from "tried and CULLED" (off-frame spawn, exhausted budget) - the two
     *  read identically as `everLive: false` and need completely different follow-up. */
    spawnTried = 0;
    /** One-shot latch for the {@link prewarmOf} pre-roll. */
    private prewarmed = false;
    once = false;
    owed?: number;
    owes?: number;
    private due = 0;
    /** The pre-roll's leftover, stepped after the first frame as Unity's accumulator carries it. */
    settle(dt: number, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): void {
        if (this.data.emitLaw) {
            this.lawSettle(dt, findBone, restBone, displayBox, restAtt);
            return;
        }
        const speed = simSpeedOf(this.data);
        const step = Math.min(dt * speed, STORY_FIXED_STEP);
        const cine = this.cineTime;
        this.once = !!this.data.trail?.joints;
        for (let left = this.owed ?? 0; left >= 1e-6 && step > 0; left -= step) {
            this.owes = left;
            this.update(Math.min(left, step) / speed, findBone, restBone, displayBox, restAtt);
        }
        this.owed = undefined;
        this.owes = undefined;
        this.once = false;
        this.cineTime = cine;
    }
    private lawSettle(dt: number, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): void {
        const f = Math.fround;
        const speed = simSpeedOf(this.data);
        const unit = f(f(dt) * f(speed));
        const step = lawStep(unit);
        const cine = this.cineTime;
        this.once = !!this.data.trail?.joints;
        let left = f(f((this.owed ?? 0) + unit) - step);
        while (left >= LANE_FLOOR) {
            const s = left < step ? left : step;
            this.owes = left;
            this.lawPiece = s;
            this.update(s / speed, findBone, restBone, displayBox, restAtt);
            left = f(left - s);
        }
        this.lawPiece = undefined;
        this.lawLeft = left;
        this.owed = undefined;
        this.owes = undefined;
        this.once = false;
        this.cineTime = cine;
    }
    private firedBursts = new Set<number>();
    private lastCycleT = -1;
    private readonly rate: number;

    private readonly blend: "additive" | "normal";
    private readonly volWorld: { x: number; y: number } | null;
    private readonly boneAnchor: IBoneAnchor = { resolved: false, boneName: null, ref: null };
    /** Explicit BoneFollower attachment (see {@link followOf} / {@link driftWithBone}). */
    private readonly follow: IFollow | undefined;
    /** `rateOverDistance` (particles per px of emitter travel) and the emitter's
     *  last container position, for distance-based trail emission (Virtuosa's
     *  falling-apple comet dust). */
    private readonly rodRate: number;
    private lastEmitterPos: { x: number; y: number } | null = null;
    private emitterVel: [number, number] = [0, 0];
    private arcBatch: [number, number] = [0, 1];
    private arcClock = 0;
    private arcTurn?: number[];
    private arcLoop?: number[];
    private stepFired?: Set<number>;
    private cam: [number, number, number] | null = null;
    private depthClock: IDepthClock | null = null;
    private pathShift: number[] | null = null;
    private move?: IEmitterMove;
    private lastPathAt: [number, number] | null = null;
    private lastEmitterAt: [number, number] | null = null;
    /** World-space simulation state - see {@link holdWorldSpace}. */
    private readonly worldSpace: IWorldSpaceState = { prev: null };
    /** Live authored display box (mesh-local px, Y-down) for the current frame - see
     *  {@link ILoadedParticles.update}. Null = no cull (e.g. no framing data yet). */
    private displayBox: IAnimationBounds | null = null;
    private readonly mesh: PIXI.Mesh<PIXI.Shader>;
    private readonly shader: PIXI.Shader;
    private readonly posData: Float32Array;
    private readonly uvData: Float32Array;
    private readonly colData: Float32Array;
    private readonly customData: Float32Array;
    private readonly custom2Data: Float32Array;
    /** Verts per particle - 4 for a billboard quad, else the exported mesh's vertex count. */
    private readonly vpp: number;
    private readonly ipp: number;
    private readonly liveRange: boolean;
    /** The system's exported mesh, when it draws one instead of a quad. */
    private readonly meshGeo: IStoryMesh | null;
    private readonly meshCol: Float32Array | null;
    /** The program mirrors a sheeted u about the whole sheet; this picks the column that lands back on the live tile. */
    private readonly colMirror: boolean;
    private readonly meshes: IStoryMesh[] | null = null;
    private readonly meshCols: (Float32Array | null)[] = [];
    private readonly meshCum: number[] | null = null;
    private readonly idxData: Uint16Array | null = null;
    private readonly idxBuf: PIXI.Buffer | null = null;
    private readonly posBuf: PIXI.Buffer;
    private readonly colBuf: PIXI.Buffer;
    private readonly customBuf: PIXI.Buffer;
    private readonly custom2Buf: PIXI.Buffer;
    /** Only rewritten (and re-uploaded) for a texture-sheet system - see `sheetTiles`. */
    private readonly uvBuf: PIXI.Buffer;
    /** `tilesX * tilesY` when the system drives a Texture Sheet flipbook, else 0. */
    private readonly sheetTiles: number;
    private readonly trailRam: IRamTrail | null;
    private trailLayer: PIXI.Container | null = null;
    private afterTrails: IAfterTrail[] | null = null;
    private readonly ropes: RamRope[] = [];
    private readonly ribbon: RibbonTrail | null = null;

    constructor(
        data: IParticleSystemData,
        ram: IRamData,
        tex: RamTex,
        blend: "additive" | "normal",
        private readonly getBudget: () => number,
        sysIndex?: number,
        trailRam: IRamTrail | null = null,
    ) {
        // set first: the billboard corner UVs below consult the per-system skip diagnostic
        this.sysIndex = sysIndex;
        this.blend = blend;
        this.data = data;
        // Start dormant through the cinematic delay (see the billboard system's ctor).
        const [wake, wait] = data.emitLaw && data.emitDelay ? lawDelay(data, data.emitDelay) : [startDelay(data), 0];
        this.time = -wake * psDelayScale() + psDt();
        this.lawWait = wait;
        this.cineTime = psDt();
        this.ram = ram;
        this.follow = followOf(data);
        this.rodRate = data.rateOverDistance ? sampleScalar(data.rateOverDistance, 0.5, 0) : 0;
        this.volWorld = worldVelocityOverLife(data);
        this.rate = data.emission?.rate ? sampleScalar(data.emission.rate, 0.5, 0) : 0;
        this.sheetTiles = data.sheet ? Math.max(0, data.sheet.tilesX * data.sheet.tilesY) : 0;
        this.cap = Math.max(1, Math.min(capOf(data), data.maxParticles > 0 ? data.maxParticles : capOf(data)));

        // GEOMETRY TEMPLATE - a quad, or the system's own exported MESH.
        //
        // A `renderMode:"mesh"` Ram system draws its particles as an arbitrary mesh, not a
        // billboard. Those used to be dropped whole (255 systems across 21 composites), because
        // this path only ever emitted 4-vert quads. The template is now parameterised: `vpp`
        // verts and `ipp` indices per particle, seeded from `data.mesh` when there is one.
        // Everything downstream (positions, colour, CustomData, the degenerate collapse) walks
        // `vpp`, so the quad case is byte-identical.
        const mg = data.renderMode === "mesh" && data.mesh && data.mesh.idx.length >= 3 ? data.mesh : null;
        this.meshGeo = mg;
        const multi = mg && data.storyExact && data.meshes && data.meshes.length > 1 && data.meshes.every((m) => m && m.idx.length >= 3) ? (data.meshes as IStoryMesh[]) : null;
        this.meshCol = !multi && mg && (data.storyExact || MESH_COL_ON) && mg.col && mg.col.length >= Math.floor(mg.pos.length / 2) * 4 ? Float32Array.from(mg.col.slice(0, Math.floor(mg.pos.length / 2) * 4)) : null;
        this.basis = mg && MESH_BASIS_ON && RAM_BASIS_ON && Array.isArray(data.meshBasis) && data.meshBasis.length === 4 ? data.meshBasis : null;
        const vpp = multi ? Math.max(...multi.map((m) => Math.floor(m.pos.length / 2))) : mg ? Math.floor(mg.pos.length / 2) : 4;
        const ipp = multi ? Math.max(...multi.map((m) => m.idx.length)) : mg ? mg.idx.length : 6;
        this.vpp = vpp;
        this.ipp = ipp;
        if (multi) {
            this.meshes = multi;
            this.meshCols = multi.map((m) => {
                const nk = Math.floor(m.pos.length / 2);
                return m.col && m.col.length >= nk * 4 ? Float32Array.from(m.col.slice(0, nk * 4)) : null;
            });
            const w = data.meshWeights;
            if (w && w.length === multi.length) {
                let acc = 0;
                this.meshCum = w.map((x) => (acc += Math.max(0, x)));
            }
        }
        // The index buffer is Uint16, so the LAST vertex index must stay under 65536 - a
        // several-hundred-vert mesh would otherwise wrap and scramble the triangles. Clamp the
        // live cap rather than the buffer, so the geometry and the simulation agree.
        if (vpp > 0) this.cap = Math.max(1, Math.min(this.cap, Math.floor(65535 / vpp)));
        this.liveRange = OP_CAP_ON && !data.storyExact && !multi && this.cap > perSystemCap();
        const nv = this.cap * vpp;
        this.posData = new Float32Array(nv * 2);
        this.uvData = new Float32Array(nv * 2);
        this.colData = new Float32Array(nv * 4);
        this.customData = new Float32Array(nv * 4);
        this.custom2Data = new Float32Array(nv * 4);
        const idx = new Uint16Array(this.cap * ipp);
        for (let q = 0; q < this.cap; q++) {
            const v = q * vpp;
            const o = q * ipp;
            const u = v * 2;
            if (mg) {
                for (let t = 0; t < ipp; t++) idx[o + t] = multi ? v + (mg.idx[t] ?? 0) : v + mg.idx[t];
                for (let t = 0; t < vpp; t++) {
                    this.uvData[u + t * 2] = mg.uv[t * 2] ?? 0;
                    this.uvData[u + t * 2 + 1] = mg.uv[t * 2 + 1] ?? 0;
                }
                continue;
            }
            idx[o] = v;
            idx[o + 1] = v + 1;
            idx[o + 2] = v + 2;
            idx[o + 3] = v;
            idx[o + 4] = v + 2;
            idx[o + 5] = v + 3;
            // Base per-corner UV (0..1), transformed per-slot in the shader. A
            // texture-sheet system overwrites this per particle each frame with the
            // live flipbook TILE's sub-rect (see {@link writeGeometry}) - exactly
            // Unity's order, where the Texture Sheet module rewrites the vertex UV
            // and each sampler's `_ST` then applies on top of the tile.
            const vTop = ramBillboardVOn() && !ramBillboardVSkip().has(this.sysIndex ?? -1) ? 1 : 0;
            this.uvData[u] = 0;
            this.uvData[u + 1] = vTop;
            this.uvData[u + 2] = 1;
            this.uvData[u + 3] = vTop;
            this.uvData[u + 4] = 1;
            this.uvData[u + 5] = 1 - vTop;
            this.uvData[u + 6] = 0;
            this.uvData[u + 7] = 1 - vTop;
        }

        // PIXI.Buffer's constructor param type doesn't structurally match TS 5.7's
        // typed arrays; cast as sceneMesh.ts does for MeshGeometry.
        type BufArg = ConstructorParameters<typeof PIXI.Buffer>[0];
        this.posBuf = new PIXI.Buffer(this.posData as unknown as BufArg);
        this.colBuf = new PIXI.Buffer(this.colData as unknown as BufArg);
        this.customBuf = new PIXI.Buffer(this.customData as unknown as BufArg);
        this.custom2Buf = new PIXI.Buffer(this.custom2Data as unknown as BufArg);
        this.uvBuf = new PIXI.Buffer(this.uvData as unknown as BufArg);
        const geometry = new PIXI.Geometry();
        geometry.addAttribute("aVertexPosition", this.posBuf, 2);
        geometry.addAttribute("aUV", this.uvBuf, 2);
        geometry.addAttribute("aColor", this.colBuf, 4);
        geometry.addAttribute("aCustom", this.customBuf, 4);
        geometry.addAttribute("aCustom2", this.custom2Buf, 4);
        if (multi) {
            this.idxData = idx;
            this.idxBuf = new PIXI.Buffer(idx as unknown as BufArg);
        }
        geometry.addIndex(this.idxBuf ?? new PIXI.Buffer(idx as unknown as BufArg));

        const tileFlip = !!(ramTileFlipOn() && !data.ram?.sheetRam && data.sheet && data.sheet.tilesX * data.sheet.tilesY > 1 && sheetMeshTilingOn());
        this.colMirror = tileFlip && SHEET_COL_ON && !data.storyExact;
        this.shader = ramShaderOf(ram, tex, blend, tileFlip ? 1 : 0, data.storyExact, data.storyExact === true, data.storyExact ? passOut(data.pass) : 0);
        this.mesh = new PIXI.Mesh(geometry, this.shader);
        // Premultiplied output -> ADD (One,One) for additive, NORMAL (over) for
        // alpha-blend materials (the shader's _DstBlend: 1=Add, 10=AlphaBlend).
        this.mesh.blendMode = this.blend === "additive" ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
        if (storyCulls(data)) cullSide(this.mesh, data.cull ?? 0);
        this.container.addChild(this.mesh);
        this.trailRam = trailRam;
        if (trailRam && data.trail) {
            this.trailLayer = new PIXI.Container();
            this.container.addChildAt(this.trailLayer, 0);
            applyTrailPass(this.trailLayer, data);
            if (data.trail.mode === "ribbon") this.ribbon = new RibbonTrail(data.trail, WHITE_TEX, this.trailLayer, this.cap, trailRam, raisedCap(data));
        }
    }

    subs: SubEmitter[] = [];
    subOnly = false;
    unitScale = 1;
    kids?: IStoryKid[];
    driven = false;
    private seats?: Seats<IRamParticle>;
    private waiting?: ISubBirth[];
    private seat?: ISubBirth;
    private mini = false;
    private born?: number;
    private laps?: { born?: number }[];
    private lapping = false;
    /** Unity counts rate over distance ahead of the frame's step with a spacing pair of its own on the shared remainder, so these births take their share of the step and then the whole step with everything else. */
    private shed(far: number, dt: number, back?: [number, number]): void {
        this.emitAcc += far;
        const n = Math.floor(this.emitAcc);
        this.emitAcc -= n;
        this.lapping = true;
        for (let i = 0; i < n; i++) {
            const s = Math.min(1, Math.max(1e-6, (far < 1e-4 ? 1 : 1 / far) * (this.emitAcc + i)));
            this.born = s * dt;
            if (back) this.pathShift = [s * back[0], s * back[1]];
            this.spawn();
        }
        this.lapping = false;
        this.pathShift = null;
    }
    /** {@link distanceCount}'s births: each takes its share of the frame's step, and in World space sits back along the frame's straight path by that share of its travel. */
    private roam(step: number, speed: number, m: IEmitterMove): void {
        const d = this.data;
        const f = Math.fround;
        const unit = d.emitterUnit ?? 1;
        const r = d.rateOverDistance;
        const rod = distanceRate(r, unit, this.laneT, this.lawLeft, step, d.duration, d.looping);
        if (!(rod > 0)) return;
        const [n, a, b] = distanceCount(rod, step, m.v, this.emitAcc);
        this.emitAcc = b;
        const back = f(step / f(speed));
        const px = d.emitterPx ?? unit;
        this.lapping = true;
        for (let i = 0; i < n; i++) {
            const share = Math.min(1, Math.max(LANE_FLOOR, f(a * f(b + i))));
            this.born = f(step * share);
            this.pathShift =
                d.simulationSpace === "world"
                    ? storyShift(
                          this.container,
                          m.v.map((q) => -f(f(back * share) * q) * px),
                      )
                    : null;
            this.spawn();
        }
        this.lapping = false;
        this.pathShift = null;
        this.born = undefined;
    }
    bear(b: ISubBirth): void {
        this.waiting ??= [];
        this.waiting.push(b);
    }
    adopt(): void {
        this.subOnly = true;
        this.driven = true;
        this.time = 0;
    }
    rest(dt: number): void {
        this.cineTime -= dt;
    }
    /** Steps the sub-emitters this system leads straight after its own step, as Unity chains a child's update behind its parent's; `still` leaves their director clock where it was, as a pre-roll does. */
    driveKids(dt: number, still: boolean, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): void {
        for (const k of this.kids ?? []) {
            if (!k.lead) continue;
            k.e.once = still && !!k.d.trail?.joints;
            k.e.update(dt, findBone, restBone, displayBox, restAtt);
            if (still) k.e.rest(dt);
            k.e.driveKids(dt, still, findBone, restBone, displayBox, restAtt);
        }
    }
    private sit(b: ISubBirth): void {
        const d = this.data;
        const [px, py] = d.pos;
        const vel = this.emitterVel;
        [d.pos[0], d.pos[1], this.seat, this.born, this.emitterVel] = [b.x, b.y, b, b.step, [b.v[0], b.v[1]]];
        this.spawn();
        [d.pos[0], d.pos[1], this.seat, this.born, this.emitterVel] = [px, py, undefined, undefined, vel];
    }

    emitAt(x: number, y: number): void {
        const d = this.data;
        const n = subBurst(d);
        const [px, py] = d.pos;
        d.pos[0] = x;
        d.pos[1] = y;
        for (let i = 0; i < Math.min(n, capOf(d)); i++) this.spawn();
        d.pos[0] = px;
        d.pos[1] = py;
    }

    private spawn(): void {
        this.spawnTried++;
        if (this.particles.length >= this.cap || (!this.data.storyExact && this.getBudget() <= 0 && !(OP_CAP_ON && this.particles.length >= perSystemCap()))) return;
        const d = this.data;
        const nt = this.seat ? this.seat.t : d.duration > 0 ? (this.time % d.duration) / d.duration : 0;
        const shape = d.shape;
        const cone = shape?.cone3d ? coneSpawn(shape.cone3d, arcPlace(shape.cone3d, this.arcClock, this.arcBatch)) : null;
        let ox = 0;
        let oy = 0;
        let dirAng = 90 * DEG;
        const a = Math.random() * Math.PI * 2;
        const drew: number[] | undefined = this.seat?.at && kidShaped(d) ? [] : undefined;
        const s3 = d.spawn3 ? storySpawn(this.seat ? { ...d.spawn3, lin: kidFrame(d.spawn3.lin, this.seat.v, d.spawn3.unit) } : d.spawn3, this.arcBatch, this.arcLoop, drew) : null;
        if (shape && !cone && !s3) {
            const [sx, sy] = shapeScale(shape);
            switch (shape.type) {
                case "circle": {
                    const rr = (shape.radius ?? 0) * radialFrac(shape);
                    ox = Math.cos(a) * rr * sx;
                    oy = Math.sin(a) * rr * sy;
                    dirAng = a;
                    break;
                }
                case "box":
                    ox = (Math.random() - 0.5) * (shape.box?.[0] ?? 0);
                    oy = (Math.random() - 0.5) * (shape.box?.[1] ?? 0);
                    break;
                case "edge":
                    ox = (Math.random() - 0.5) * (shape.radius ?? 0) * 2;
                    break;
                default: {
                    // cone: the base disc takes the shape scale (see `coneScaleOn`).
                    const spread = (shape.angleDeg ?? 0) * DEG;
                    dirAng = 90 * DEG + (Math.random() - 0.5) * 2 * spread;
                    const rr = (shape.radius ?? 0) * radialFrac(shape);
                    const [cx, cy] = coneScaleOn() ? [sx, sy] : [1, 1];
                    ox = Math.cos(a) * rr * cx;
                    oy = Math.sin(a) * rr * cy;
                }
            }
        }
        const rotDeg = (d.rot ?? 0) + (shape?.rotDeg ?? 0);
        const cos = Math.cos(rotDeg * DEG);
        const sin = Math.sin(rotDeg * DEG);
        const posOff = shape?.posOffset ?? [0, 0];
        const lx = ox + posOff[0];
        const ly = oy + posOff[1];
        let wx = cone ? d.pos[0] + cone[0] : d.pos[0] + lx * cos - ly * sin;
        let wy = cone ? d.pos[1] + cone[1] : d.pos[1] + lx * sin + ly * cos;
        if (s3) {
            wx = d.pos[0] + s3.x;
            wy = d.pos[1] + s3.y;
        }
        if (this.pathShift) {
            wx += this.pathShift[0];
            wy += this.pathShift[1];
        }
        const su = Math.random();
        const speed0 = sampleScalar(d.startSpeed, su, nt);
        const speed = speed0 * (cone ? cone[3] : s3 ? s3.flat : 1);
        // ONE per-particle roll drives BOTH size axes, as Unity's `size3D` does - and,
        // just as importantly, it keeps the number of `Math.random()` draws per spawn
        // fixed, so a system that gains a `startSizeY` does not re-phase the seeded
        // simulation of every particle after it.
        const sizeRand = Math.random();
        const size = sampleScalar(d.startSize, sizeRand, nt) * psizeMul();
        const aimed = d.storyExact && d.emitDir && !cone ? d.emitDir : null;
        const wDir = s3 ? s3.ang : cone ? cone[2] : aimed ? Math.atan2(aimed[1], aimed[0]) + (shape?.type === "cone" ? (Math.random() - 0.5) * 2 * (shape.angleDeg ?? 0) * DEG : 0) : dirAng + rotDeg * DEG;
        const life = Math.max(d.storyExact ? 1e-4 : MIN_PARTICLE_LIFE, sampleScalar(d.lifetime, Math.random(), nt));
        // Edge-clip cull: the same rule and gates as the `Emitter.spawn()` twin, where the
        // reasoning is written out. Bone-anchored emitters (`wx`/`wy` still in the bone's REST
        // frame) and particles large relative to the box (cello's crown backdrop, a verified
        // regression when culled) are never culled.
        const smallEnoughToClip = this.displayBox ? size < 0.5 * Math.min(this.displayBox.width, this.displayBox.height) : false;
        // DIAGNOSTIC (`?nocull=1`): disable the off-screen spawn cull, so "is this silent system
        // silent because it is genuinely OFF-FRAME, or because we are wrongly clipping it?" can
        // be answered directly. A system that is truly off-frame changes no pixel when un-culled.
        // MEASURED: mly 17.405 -> 17.387, cel 17.167 -> 17.177, ska 10.404 -> 10.451 - two-signed
        // and net WORSE, so the cull stays. The corpus census's 56 demanded-but-silent systems
        // are therefore mostly off-frame by authoring, not mis-clipped.
        if (!cullDisabled() && d.simulationSpace === "local" && this.displayBox && !this.boneAnchor.boneName && smallEnoughToClip) {
            const box = this.displayBox;
            // A moderately-sized sprite isn't hard-culled just for having an edge-adjacent
            // centre - widen the margin by the particle's own half-size too.
            const margin = 0.05 * Math.max(box.width, box.height) + size / 2;
            const sx = wx;
            const sy = -wy;
            // See the Emitter.spawn() twin of this check: test the whole spawn->death segment,
            // so stationary particles retain the previous point-cull behavior while particles
            // that drift toward the box (via startSpeed AND/OR `velocityOverLife`, `this.volWorld`)
            // survive if their trajectory crosses into it. Screen Y is negated from world Y-up,
            // so `sy` moves by the negated Y rate per second.
            const segEndX = sx + (Math.cos(wDir) * speed + (this.volWorld?.x ?? 0)) * life;
            const segEndY = sy - (Math.sin(wDir) * speed + (this.volWorld?.y ?? 0)) * life;
            const segMinX = Math.min(sx, segEndX);
            const segMaxX = Math.max(sx, segEndX);
            const segMinY = Math.min(sy, segEndY);
            const segMaxY = Math.max(sy, segEndY);
            if (segMaxX < box.x - margin || segMinX > box.x + box.width + margin || segMaxY < box.y - margin || segMinY > box.y + box.height + margin) {
                return;
            }
        }
        const inherit = d.inheritVelocity?.mode === "initial" && d.simulationSpace === "world" && !lawInherits(d) ? inheritK(d.inheritVelocity) : 0;
        const add =
            inherit && this.move && d.storyExact
                ? storyShift(
                      this.container,
                      this.move.v.map((q) => Math.fround(q * inherit) * (d.emitterUnit ?? 1)),
                  )
                : null;
        let draw: number | undefined;
        const roll = jointDraw(d.trail?.joints)
            ? (): number => {
                  draw = Math.random();
                  return draw;
              }
            : undefined;
        this.particles.push({
            x: wx,
            y: wy,
            vx: add ? Math.cos(wDir) * speed + add[0] : inherit ? Math.cos(wDir) * speed + inherit * this.emitterVel[0] : Math.cos(wDir) * speed,
            vy: add ? Math.sin(wDir) * speed + add[1] : inherit ? Math.sin(wDir) * speed + inherit * this.emitterVel[1] : Math.sin(wDir) * speed,
            age: 0,
            life,
            size,
            sizeY: d.startSizeY ? sampleScalar(d.startSizeY, sizeDraw(d, sizeRand), nt) : size,
            rot: turnAt(d, d.startRotation, Math.random(), nt),
            rotVel: typeof d.rotOverLifeDegPerSec === "number" ? d.rotOverLifeDegPerSec : 0, // legacy const
            rand: Math.random(),
            tumX: 1,
            tumY: 1,
            col: s3?.tint ? meshTint(sampleColor(d.startColor, nt, roll ? roll() : opPickRoll(d, sizeRand)), s3.tint) : storyBirth(d, nt, roll ? roll() : opPickRoll(d, sizeRand)),
        });
        const np = this.particles[this.particles.length - 1];
        const jo = d.trail?.joints;
        if (jo || d.stepAge || this.kids?.some((k) => k.d.emitLaw)) [np.pct, np.inv] = [0, unityRecip(np.life)];
        if (d.stepAge) np.mix = storyMix(d);
        if (jo?.own) np.own0 = s3?.tint ? JOINT_RGBA.map((k) => jointByte(np.col[k])) : jointStart(jo.own.start, draw ?? 0);
        if (d.arrayOrder) {
            this.seats ??= new Seats();
            this.seats.add(np);
        }
        if (d.velocityOverLife?.curveMin) np.volRand = Math.random();
        if (d.velocityOverLife?.curveMin?.[0]?.k) np.volR = [np.volRand ?? 0, Math.random(), Math.random()];
        if (d.forceOverLife?.curveMin) np.forceR = AXIS_DRAWS.map(() => Math.random());
        if (d.sizeOverLifeMin || (d.sizeAxes && (ranged(d.sizeAxes.y) || (d.sizeAxes.z && ranged(d.sizeAxes.z))))) np.solRand = Math.random();
        if (gravityRanged(d)) np.gravRand = Math.random();
        if (d.clampPerParticle) np.clampRand = Math.random();
        if (d.noise?.strengthCurve || d.noise?.strengthYCurve) np.noiseRand = Math.random();
        if (this.meshes) np.meshIdx = meshPick(this.meshCum, this.meshes.length, Math.random());
        [np.tumX, np.tumY] = tumbleOf(d, np.rand, nt);
        for (const s of this.subs) if (s.type === "birth") s.emitter.emitAt(wx, wy);
        if (this.trailRam && d.trail && d.trail.mode !== "ribbon" && Math.random() < (d.trail.ratio ?? 1)) np.trail = { hist: [wx, wy, 0], life: Math.max(1e-4, life * (d.storyExact ? storyTrailSpan(d.trail, np.size) : scalarOf(d.trail.lifetime, np.rand, 0))) };
        if (np.trail && d.storyExact) np.trail.last = [wx, wy, 0];
        if (np.trail && d.trail?.joints) [np.trail.hist, np.trail.zs, np.trail.last] = [[], [], []];
        if (d.startSizeZ) np.sizeZ = sampleScalar(d.startSizeZ, sizeDraw(d, sizeRand), nt);
        if (d.startRotation3 || d.rotOverLife3) [np.rx, np.ry] = startTurn3(d, nt);
        if (d.flipRotation) storyFlip(np, Math.random() < d.flipRotation);
        if (s3?.tint && np.col.a === 0) np.age = np.life;
        if (!d.storyExact) {
            if (d.emitLaw && BORN_STEP_ON) np.born = this.born;
            np.sheetPick = sheetPicked(d);
            np.mix = storyMix(d);
        }
        if (d.storyExact) {
            if (s3) np.vz = s3.vz * speed0;
            np.axis = s3?.axis;
            np.sheetPick = sheetPicked(d);
            np.cdRand = customPicked(d);
            if (d.depth) depthBorn(d.depth, np, s3);
            if (add && np.vz !== undefined) np.vz += add[2];
            if (this.pathShift && this.pathShift.length > 2 && np.z !== undefined) np.z += this.pathShift[2];
            np.born = this.born;
            if (this.lapping) this.laps = [...(this.laps ?? []), np];
            np.kid = this.kids ? kidClock() : undefined;
            if (this.seat && this.seat.z !== null && np.z !== undefined) np.z += this.seat.z - (d.depth?.z ?? 0);
            if (d.depth?.law) stageLawBorn(d, d.depth, np, this.seat ? (this.seat.ev ?? kidVelocity(this.seat, d.depth.unit)) : this.move?.v, this.seat?.at, drew, laneDraw(su));
        }
    }

    update(dt: number, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): void {
        const d = this.data;
        const frame = dt;
        this.displayBox = displayBox ?? null;
        if (this.waiting?.length && !this.mini) {
            this.mini = true;
            this.update(0, findBone, restBone, displayBox, restAtt);
            this.mini = false;
        }
        // CINEMATIC CLOCK - absolute seconds since the `_Start` began, on the REAL timeline.
        // Advanced before any early-out so it keeps running through the start delay, and NEVER
        // scaled by `simulationSpeed`. See the clock split documented on {@link simSpeedOf}.
        this.cineTime += dt;
        // MAIN-MODULE CLOCK (`simulationSpeed` + `prewarm`).
        //
        // `simulationSpeed` scales the system's OWN clock, so everything keyed on it - the
        // emission accumulator, particle age, the over-lifetime curves, rotation and velocity -
        // slows or speeds together. The cinematic `delay` deliberately stays on the REAL clock:
        // it is sequencing handed to us by the director/`_Start` gating, not part of the
        // system's simulation, so scaling it would re-time the whole cinematic.
        const speed = simSpeedOf(d);
        const unit = Math.fround(Math.fround(dt) * Math.fround(speed));
        if (d.spawn3?.arcSpeed !== undefined) {
            const now = this.arcTurn?.[0] ?? 0;
            this.arcTurn = [now + Math.fround(Math.fround(dt * speed) * Math.fround(d.spawn3.arcSpeed)), now];
        }
        if (speed !== 1) {
            if (this.time < 0) {
                this.time += dt;
                if (this.time < 0) return;
                dt = this.time; // the slice of this frame left after the delay elapsed
                this.time = 0;
            }
            dt *= speed;
        }
        this.time += dt;
        // Dormant until the cinematic start delay elapses (no emission, no particles yet).
        if (this.time < 0) return;
        if (d.birthSpread && speed === 1 && this.time < dt) dt = this.time;
        if (d.emitLaw) {
            dt = this.mini ? 0 : (this.lawPiece ?? lawStep(unit));
            if (this.lawPiece === undefined && (this.lawLeft > 0 || dt < unit)) this.owed ??= this.lawLeft;
            if (this.lawPiece === undefined && dt < unit) this.time -= unit - dt;
        }
        const tracks = !!d.emitterUnit && this.lawPiece === undefined && this.owes === undefined && !this.mini;
        if (tracks) this.move ??= { v: [0, 0, 0] };
        if (tracks && this.move) emitterFeed(this.move, d, frame);
        const held = this.lawWait > 0;
        if (this.lawWait > 0) {
            const left = Math.fround(this.lawWait - dt);
            this.lawWait = left < 0 ? 0 : left;
            if (!(left < 0)) return;
            dt = this.time = -left;
        }
        // A prewarmed LOOPING system opens in steady state. Pre-roll one full `duration`
        // ONCE, the first frame it is live; `duration` is a whole number of loops, so the
        // emission phase and every `time % duration` curve land exactly where they would
        // have, while the particle ages become the steady-state spread instead of empty.
        if (!this.prewarmed && d.prewarmSec !== undefined && prewarmOf(d)) {
            this.prewarmed = true;
            const cine = this.cineTime;
            this.time = storyWarmStart(d.prewarmSec, d.duration);
            if (d.emitLaw) this.laneT = uiWarmClock(d.prewarmSec, d.duration);
            d.storyPose?.(true);
            const pace = d.storyPose ? simSpeedOf(d) : speed;
            const warm = storyWarmSteps(d.prewarmSec, d.duration, pace);
            this.once = !!d.trail?.joints;
            for (const [i, h] of warm.steps.entries()) {
                this.owes = warm.owed[i];
                if (d.emitLaw) this.lawPiece = h;
                this.update(h / pace, findBone, restBone, displayBox, restAtt);
                if (this.kids) this.driveKids(h / pace, true, findBone, restBone, displayBox, restAtt);
            }
            if (d.emitLaw) this.lawPiece = undefined;
            this.owes = undefined;
            this.once = false;
            d.storyPose?.(false);
            this.time += dt;
            this.cineTime = cine;
            this.owed = warm.left;
        }
        if (!this.prewarmed && prewarmOf(d)) {
            this.prewarmed = true;
            // Pre-roll EXACTLY one `duration` of SYSTEM time. The step adapts so the
            // PREWARM_MAX_STEPS cap can never truncate the roll (a truncated roll leaves the
            // system short of steady state, which is precisely the error this is here to avoid),
            // and the final step is partial so the total lands on `duration` rather than on the
            // next whole multiple of the step.
            const step = Math.max(PREWARM_STEP, d.duration / PREWARM_MAX_STEPS);
            // The recursive call re-applies `speed`, so hand it real-time steps that scale back
            // to `step` of system time.
            const clock = this.time;
            // Unity's prewarm populates particles WITHOUT advancing playback time - the system
            // still reports t=0 when the cinematic starts. Restore BOTH clocks afterwards, or
            // every curve keyed on absolute cinematic seconds (the `scaleCurve` fed through
            // `driftWithBone`) runs a whole `duration` late.
            const cine = this.cineTime;
            const trails = this.trailClock;
            for (let rolled = 0; rolled < d.duration; rolled += step) {
                this.update(Math.min(step, d.duration - rolled) / speed, findBone, restBone, displayBox, restAtt);
            }
            this.time = clock;
            this.cineTime = cine;
            if (d.storyExact) this.trailClock = trails;
        }
        // Scale-in curves run on `cineTime`, the real cinematic clock, not the system clock.
        driftWithBone(this.container, d.boneChain, d.pos, d.simulationSpace, findBone, this.boneAnchor, restBone, this.follow, d.scaleCurve ? d : undefined, this.cineTime, restAtt);
        if (tracks && this.move && !d.storyExact) operatorFeed(this.move, this.container, d, frame);
        // World-space systems leave their particles behind as the emitter travels on.
        const before = d.distancePath || d.birthSpread ? this.worldSpace.prev : null;
        if (d.simulationSpace === "world") holdWorldSpace(this.container, this.worldSpace, this.particles, d.storyRoot);
        else if (d.trail?.joints && d.trail.worldSpace)
            holdWorldSpace(
                this.container,
                this.trailSpace,
                this.particles.map((p) => jointHeld({ hist: p.trail?.hist })),
                d.storyRoot,
            );
        if (d.localSpun && this.depthClock) storySpun(d, this.depthClock, this.particles);

        const roams = tracks && d.emitLaw && !held && !this.subOnly && (d.looping || this.laneT < Math.fround(d.duration)) && lawStep(unit) >= Math.fround(1e-5);
        const playing = d.emitLaw ? d.looping || emitOn(this.laneT, dt, d.duration) : d.looping || (d.birthSpread ? this.time < d.duration : this.time <= d.duration);
        if (!playing && d.emitLaw) this.laneT = Math.fround(d.duration);
        // `rateOverDistance`: trail emission per px of emitter travel (the container
        // moves when the rig rides a bone - Virtuosa's comet sheds dust down the
        // shaft). Measured on the container position, whichever follow path drives it.
        const ep = { x: this.container.position.x, y: this.container.position.y };
        const moved = this.lastEmitterPos ? Math.hypot(ep.x - this.lastEmitterPos.x, ep.y - this.lastEmitterPos.y) : 0;
        if (d.inheritVelocity?.mode === "initial" && d.simulationSpace === "world") {
            const at = emitterAt(this.container, d.pos);
            if (this.lastEmitterAt && dt > 0) this.emitterVel = [(at[0] - this.lastEmitterAt[0]) / dt, -(at[1] - this.lastEmitterAt[1]) / dt];
            this.lastEmitterAt = at;
        }
        this.lastEmitterPos = ep;
        let path: { back: [number, number]; moved: number } | null = null;
        if ((d.distancePath || d.birthSpread) && d.simulationSpace === "world") {
            const at = emitterAt(this.container, d.pos);
            path = { back: pathBack(before, this.worldSpace, d.pos), moved: this.lastPathAt ? Math.hypot(at[0] - this.lastPathAt[0], at[1] - this.lastPathAt[1]) : 0 };
            this.lastPathAt = at;
        }
        // Retire this frame's expiring particles before emitting - same Unity ordering fix
        // as `Emitter.update`, where the reasoning is written out in full.
        if (RETIRE_BEFORE_EMIT && this.particles.length > 0) {
            let keep = 0;
            for (let r = 0; r < this.particles.length; r++) {
                const p = this.particles[r];
                if (seatDies(this.seats ?? this.data.stepAge, p, dt)) {
                    for (const s of this.subs) if (s.type === "death") s.emitter.emitAt(p.x, p.y);
                    if (p.trail?.rope && d.storyExact && d.trail?.dieWithParticles === false) this.keepTrail(p, p.age);
                    this.seats?.drop(p);
                    continue;
                }
                this.particles[keep++] = p;
            }
            this.particles.length = keep;
        }
        if (this.mini) for (const b of this.waiting?.splice(0) ?? []) this.sit(b);
        if (roams && this.move) this.roam(unit, speed, this.move);
        if (playing && !this.subOnly) {
            // Loop-wrap accumulator restart (see loopAccReset). Compared against the PREVIOUS
            // frame's cycle position, so it fires exactly once per wrap, before this frame's
            // contribution is added.
            if (loopAccReset() && d.looping && d.duration > 0 && this.time % d.duration < this.lastCycleT) this.emitAcc = 0;
            const travel = path ? path.moved : moved;
            const rod = d.emitLaw && d.emitterUnit ? 0 : d.birthSpread && d.rateOverDistance ? sampleScalar(d.rateOverDistance, 0.5, cycleAt(d, this.time)) : this.rodRate;
            const far = d.birthSpread && rod > 0 && travel > 0 ? rod * travel * simSpeedOf(d) : 0;
            if (far) this.shed(far, dt, path?.back);
            const acc0 = this.emitAcc;
            const law = d.emitLaw ? emitCount(this.laneT, this.emitAcc, dt, d.duration, lawRate(d, this.rate, this.time)) : null;
            if (law) [this.laneT, this.emitAcc] = law;
            else this.emitAcc += emissionRate(d, this.rate, this.time, true) * dt;
            if (!far && rod > 0 && travel > 0) this.emitAcc += rod * travel;
            const added = law ? law[2] : this.emitAcc - acc0;
            const arc = d.shape?.cone3d?.arcMode ?? (d.spawn3?.arcMode === 3 ? "burstSpread" : undefined);
            const batch = arc ? Math.floor(this.emitAcc) : 0;
            const pace = this.arcTurn ? [added < 1e-4 ? 1 : 1 / added, this.emitAcc - Math.floor(this.emitAcc), 0] : null;
            const share = law ? [law[3], this.emitAcc - Math.floor(this.emitAcc)] : d.birthSpread ? [added < 1e-4 ? 1 : 1 / added, this.emitAcc - Math.floor(this.emitAcc)] : null;
            for (let k = 0; this.emitAcc >= 1; k++) {
                this.emitAcc -= 1;
                if (arc) {
                    const m = Math.max(batch, k + 1);
                    this.arcBatch = [k, m];
                    const from = Math.max(0, this.time - dt);
                    this.arcClock = cycleClock(d, from + ((this.time - from) * (k + 1)) / m);
                }
                if (path && added > 0) {
                    const f = (k + 1 - acc0) / added;
                    this.pathShift = [(1 - f) * path.back[0], (1 - f) * path.back[1]];
                }
                if (pace && this.arcTurn) this.arcLoop = arcShare(this.arcTurn, pace);
                if (share) {
                    const s = Math.min(1, Math.max(1e-6, share[0] * (share[1] + k)));
                    this.born = law ? laneShare(share[0], share[1], k, dt) : s * dt;
                    if (path) this.pathShift = [s * path.back[0], s * path.back[1]];
                }
                this.spawn();
            }
            this.pathShift = null;
            this.born = share ? (law ? laneShare(0, 0, 0, dt) : 1e-6 * dt) : undefined;
            const cycleT = d.duration > 0 ? this.time % d.duration : this.time;
            // A magnitude check false-fires immediately after delayed activation;
            // only a genuine modulo wrap starts a new burst cycle.
            if (d.duration > 0 && cycleT < this.lastCycleT) this.firedBursts.clear();
            this.lastCycleT = cycleT;
            this.stepFired?.clear();
            const fire = law && d.emitRepeat ? d.emitRepeat.map((r) => repeatFires(law[4], law[5], d.duration, r)) : null;
            for (const burst of d.emission?.bursts ?? []) {
                const key = Math.floor(this.time / (d.duration || 1)) * 1000 + burst.t;
                if (fire ? !!burst.src?.some((s) => fire[s] && !this.stepFired?.has(s)) : law ? emitBurst(law[4], law[5], d.duration, burst.t) : cycleT >= burst.t && !this.firedBursts.has(key)) {
                    this.firedBursts.add(key);
                    if (burst.src) this.stepFired ??= new Set();
                    const live = burst.src && this.stepFired ? burstOnce(burst.src, this.stepFired, fire) : null;
                    const drawn = burst.draws ? burstDraw(burst.draws, live) : live ? (burst.parts ?? [burst.count]).map((c, i) => (live[i] ? c : 0)) : null;
                    const n = Math.min(drawn ? drawn.reduce((a, b) => a + b, 0) : burst.count, this.cap);
                    const parts = drawn ?? burst.parts ?? [n];
                    for (let i = 0, p = 0, from = 0; i < n; i++) {
                        if (arc) {
                            while (p < parts.length - 1 && i >= from + parts[p]) from += parts[p++];
                            this.arcBatch = [i - from, Math.min(parts[p], n - from)];
                            this.arcClock = burst.t;
                        }
                        if (pace && this.arcTurn) this.arcLoop = arcShare(this.arcTurn, pace);
                        this.spawn();
                    }
                }
            }
            this.born = undefined;
        }

        const grav = d.gravity ? (sampleScalar(d.gravity, 0.5, 0) * 9.81) / (d.gravityWorld ? this.unitScale : 1) : 0;
        const gravK = 9.81 / (d.gravityWorld ? this.unitScale : 1);
        const gravT = d.gravityPerParticle ? cycleAt(d, this.time) : 0;
        const force = worldForceOverLife(d);
        const noise = d.noise;
        const vol = this.volWorld;
        const volCurve = d.storyExact && vol && d.velocityOverLife?.curve?.length ? d.velocityOverLife.curve : null;
        const volMin = volCurve ? (d.velocityOverLife?.curveMin ?? null) : null;
        const forceCurve = d.forceOverLife?.curve ?? null;
        const forceMin = forceCurve ? (d.forceOverLife?.curveMin ?? null) : null;
        const dc = d.depth ? depthTick(d, d.depth, this.depthClock, this.time, dt, this.particles.length > 0) : null;
        this.depthClock = dc;
        this.cam = d.depth && d.stretchHead ? storyCamera(this.container, d.depth.cam) : null;
        const lawAt = d.depth?.law ? stageLawTick(this.lawWorld, d.depth.law, dt, this.particles.length > 0, d, d.depth, stageLawClock(d, this.laneT, this.time)) : null;
        if (lawAt) this.lawWorld = lawAt;

        let w = 0;
        const whole = dt;
        if (this.kids && !this.mini) this.due = this.owes ?? whole + (this.owed ?? 0);
        for (let r = 0; r < this.particles.length; r++) {
            const p = this.particles[r];
            if (this.mini && p.born === undefined) {
                this.particles[w++] = p;
                continue;
            }
            const fresh = p.born !== undefined;
            const dt = p.born ?? whole;
            if (p.born !== undefined) p.born = undefined;
            const pct0 = p.pct;
            p.age += dt;
            if (p.inv) p.pct = unityAge(p.pct ?? 0, dt, p.inv);
            if (seatDies(this.seats ?? this.data.stepAge, p, 0)) {
                for (const s of this.subs) if (s.type === "death") s.emitter.emitAt(p.x, p.y);
                if (p.trail?.rope && d.storyExact && d.trail?.dieWithParticles === false) this.keepTrail(p);
                this.seats?.drop(p);
                continue;
            }
            p.vy -= (d.gravityPerParticle ? sampleScalar(d.gravity, p.gravRand ?? 0.5, gravT) * gravK : grav) * dt;
            const lf0 = d.stepAge ? pctLife(pct0) : Math.max(0, (p.age - dt) / p.life);
            const lfm = d.stepAge || (STEP_START_ON && !d.storyExact) ? lf0 : p.age / p.life;
            if (d.stepAge) p.lf0 = lf0;
            const push = forceCurve ? storyForce(forceMin, forceCurve, lf0, p.forceR) : force;
            if (push && !dc) {
                p.vx += push.x * dt;
                p.vy += push.y * dt;
            }
            // Limit velocity over lifetime (Unity ClampVelocityModule) - see the
            // sprite Emitter loop. Damp speed toward the curve-sampled ceiling.
            if (d.velocityClamp && !dc) {
                const lf = d.storyExact || !STEP_START_ON ? p.age / p.life : lf0;
                const limit = sampleScalar(d.velocityClamp.magnitude, p.clampRand ?? 0.5, lf);
                const spd = p.vz === undefined ? Math.hypot(p.vx, p.vy) : Math.hypot(p.vx, p.vy, p.vz);
                if (spd > limit && spd > 0) {
                    const k = limit / spd;
                    p.vx = lerp(p.vx, p.vx * k, d.velocityClamp.dampen);
                    p.vy = lerp(p.vy, p.vy * k, d.velocityClamp.dampen);
                    if (p.vz !== undefined) p.vz = lerp(p.vz, p.vz * k, d.velocityClamp.dampen);
                }
            }
            const v = volCurve ? (volMin ? (p.volR ? axesBetween(volMin, volCurve, lfm, p.volR) : volBetween(volMin, volCurve, lfm, p.volRand ?? 0)) : sampleVolCurve(volCurve, lfm)) : vol;
            if (d.velocityClamp?.drag && !dc) [p.vx, p.vy] = storyDrag(d.velocityClamp, [p.vx, p.vy, 0], [v?.x ?? 0, v?.y ?? 0, 0], p.size * storyGrow(d, lf0, p.solRand), p.clampRand ?? 0.5, p.age / p.life, dt);
            if (lawAt && d.depth?.law && p.nzBody) stageLawStep(d, d.depth, d.depth.law, lawAt, p, pct0 ?? 0, dt, fresh);
            else if (dc && d.depth) depthStep(d, d.depth, dc, p, lf0, dt, p.size * storyGrow(d, lf0, p.solRand));
            else {
                p.x += (p.vx + (v?.x ?? 0)) * dt;
                p.y += (p.vy + (v?.y ?? 0)) * dt;
            }
            if ((d.stretchHead || d.alignVelocity) && !dc) {
                p.volX = v?.x;
                p.volY = v?.y;
            }
            if (noise && !dc) {
                const f = noise.frequency * 0.002;
                const ph = this.time * noise.scrollSpeed;
                const [sx, sy] = noise.strengthCurve || noise.strengthYCurve ? noiseStrength(noise, p, p.age / p.life) : [noise.strength, noise.strengthY ?? noise.strength];
                p.x += fbmNoise(p.x * f + ph, p.y * f + p.rand * 17) * sx * dt;
                p.y += fbmNoise(p.y * f + ph + 3.1, p.x * f + p.rand * 17 + 9.3) * sy * dt;
            }
            // See the sprite Emitter loop: integrate the authored angular-velocity curve.
            if (p.kid && this.kids)
                storyBear(
                    this.kids,
                    this.container,
                    p.kid,
                    p.age,
                    [p.x, p.y, dc ? (p.z ?? 0) : null],
                    dc ? [p.vx + (p.volX ?? 0), p.vy + (p.volY ?? 0), (p.vz ?? 0) + (p.volZ ?? 0)] : [p.vx + (v?.x ?? 0), p.vy + (v?.y ?? 0), 0],
                    dt,
                    p.life,
                    this.due,
                    p.pct,
                    p.inv,
                    dc ? kidWord(d, p) : undefined,
                    dc ? kidPlaceWord(d, p) : undefined,
                    dc ? kidLocalWord(d, p) : undefined,
                );
            p.rot += (p.rotVel || rotRateAt(d.rotOverLifeDegPerSec, p.rand, lfm)) * (p.back ? -dt : dt);
            turn3(d, p, lfm, p.back ? -dt : dt);
            this.particles[w++] = p;
        }
        this.particles.length = w;
        this.seats?.settle();
        if (this.trailRam) this.drawTrails(this.trailRam);

        // The cinematic's animated `_MainColor`, replayed on `cineTime`. The scene-quad path
        // has always replayed its twin (`colorCurve`); without this a Ram emitter the `_Start`
        // clip brightens held its static serialized colour for the whole shot.
        const curve = this.ram.mainColorCurve;
        if (curve?.length) {
            this.shader.uniforms.uMainColor = ramColorUniform(this.ram, sampleColorCurve(curve, this.cineTime), this.shader.uniforms.uColorOrder !== undefined);
        }
        const amount = this.ram.amountCurve;
        if (amount?.length) this.shader.uniforms.uAmount = sampleScalarKeys(amount, this.cineTime);

        // Scroll offsets for the three animated UV sets (fract(time * speed)).
        const frac = (v: number) => v - Math.floor(v);
        this.shader.uniforms.uMainScroll = [frac(this.time * this.ram.mainSpeed[0]), frac(this.time * this.ram.mainSpeed[1])];
        this.shader.uniforms.uDissolveScroll = [frac(this.time * this.ram.dissolveSpeed[0]), frac(this.time * this.ram.dissolveSpeed[1])];
        this.shader.uniforms.uDisturbScroll = [frac(this.time * this.ram.disturbSpeed[0]), frac(this.time * this.ram.disturbSpeed[1])];

        this.writeGeometry();
        if (this.laps && !this.mini) {
            for (const p of this.laps) p.born = whole;
            this.laps = undefined;
            this.mini = true;
            this.update(0, findBone, restBone, displayBox, restAtt);
            this.mini = false;
        }
    }

    /** The trail of every live particle through the trail material's Ram program, recorded as the sprite path records an exact story trail. */
    private drawTrails(t: IRamTrail): void {
        const d = this.data;
        const trail = d.trail;
        if (!trail) return;
        ramTick(t, this.time, this.cineTime);
        if (trail.clipTint !== undefined) storyTrailTint(t, trail);
        const jt = trail.joints;
        if (jt) [this.jointCam, J.single] = [storyCamera(this.container, jt.cam), !!d.stepAge];
        if (this.ribbon && jt) {
            this.ribbon.joints(
                (this.seats?.live ?? this.particles).map((p) => ribbonPoint(p, p.z ?? 0, p.size * this.trailGrow(p, lifeOf(d, p)), this.trailOwn(p, lifeOf(d, p), jointClock(p, lifeOf(d, p))))),
                this.jointCam,
                !!this.seats,
            );
            return;
        }
        if (this.ribbon) {
            const live = this.particles.map((p) => ({ x: p.x, y: p.y, size: p.size, rand: p.rand, age: p.age, life: p.life, startCol: p.col }) as unknown as IParticle);
            live.sort((q1, q2) => q2.age - q1.age);
            this.ribbon.rebuild(live);
            return;
        }
        const used = new Set<RamRope>();
        for (const p of this.particles) if (p.trail?.rope) used.add(p.trail.rope);
        if (this.afterTrails) {
            const dt = this.time - this.trailClock;
            this.afterTrails = this.afterTrails.filter((o) => ageAfterTrail(o, dt));
            for (const o of this.afterTrails) used.add(o.rope as RamRope);
        }
        this.trailClock = this.time;
        const free = this.ropes.filter((r) => !used.has(r));
        for (const r of free) r.visible = false;
        const minD = trail.minVertexDistance || (segOf(trail) ? 0 : 1);
        for (const p of this.particles) {
            const tr = p.trail;
            if (!tr) continue;
            if (!tr.rope) {
                tr.rope = free.pop() ?? this.newRope(t, trail);
                tr.rope.visible = true;
            }
            if (jt && tr.zs && tr.last) {
                const lf = lifeOf(d, p);
                layJoint(tr.hist, tr.zs, tr.last, p.x, p.y, p.z ?? 0, p.age, jt.min, simSpeedOf(d) / STORY_TRAIL_HZ, tr.life, jt.inv, this.once);
                jointRope(tr.rope, trail, this.jointCam, tr.hist, tr.zs, [p.x, p.y, p.z ?? 0], p.age, tr.life, p.size * this.trailGrow(p, lf), p.rand, jointClock(p, lf), this.trailOwn(p, lf, jointClock(p, lf)));
                continue;
            }
            const dx = p.x - tr.hist[0];
            const dy = p.y - tr.hist[1];
            if (tr.last) layStoryTrail(tr.hist, tr.last, p.x, p.y, p.age, trail.minVertexDistance || 0);
            else if (dx * dx + dy * dy >= minD * minD) {
                tr.hist.unshift(p.x, p.y, p.age);
                if (tr.hist.length > histCap(trail) * 3) tr.hist.length = histCap(trail) * 3;
            }
            const cutoff = p.age - tr.life;
            TRAIL_LINE[0] = p.x;
            TRAIL_LINE[1] = p.y;
            if (segOf(trail)) TRAIL_AGE[0] = p.age;
            let n = 1;
            for (let i = 0; i < tr.hist.length / 3; i++) {
                TRAIL_LINE[n * 2] = tr.hist[i * 3];
                TRAIL_LINE[n * 2 + 1] = tr.hist[i * 3 + 1];
                if (segOf(trail)) TRAIL_AGE[n] = tr.hist[i * 3 + 2];
                n++;
                if (tr.hist[i * 3 + 2] < cutoff) break;
            }
            if (tr.last) tr.hist.length = (n - 1) * 3;
            resampleTrail(TRAIL_LINE, n, (tr.rope.geometry as PIXI.RopeGeometry).points as PIXI.Point[], segOf(trail));
            const lf = p.age / p.life;
            const grow1 = d.sizeOverLifeMin ? storyGrow(d, lf, p.solRand) : d.sizeOverLife ? sampleCurve(d.sizeOverLife, lf) : 1;
            const grow0 = p.nzSize === undefined ? grow1 : grow1 * p.nzSize;
            const grow = d.maxWorldSize ? grow0 * Math.min(1, d.maxWorldSize / (Math.max(Math.abs(p.size), Math.abs(p.sizeY)) * Math.abs(grow0) || 1)) : grow0;
            tr.rope.setWidth(trailWidth(trail, p.size * grow, p.rand, true), trail.taper ? (u) => scalarOf(trail.widthOverTrail, p.rand, u) : undefined);
            const lc = d.colorOverLife ? sampleColor(d.colorOverLife, lf, p.mix ?? p.rand) : { r: 1, g: 1, b: 1, a: 1 };
            tr.rope.paint(trail, lf, p.rand, { r: p.col.r * lc.r, g: p.col.g * lc.g, b: p.col.b * lc.b, a: p.col.a * lc.a });
        }
    }

    private trailClock = 0;
    private jointCam: number[] | null = null;
    private readonly trailSpace: IWorldSpaceState = { prev: null };

    private trailGrow(p: IRamParticle, lf: number): number {
        const d = this.data;
        const grow = d.sizeOverLifeMin ? storyGrow(d, lf, p.solRand) : d.sizeOverLife ? sampleCurve(d.sizeOverLife, lf) : 1;
        return p.nzSize === undefined ? grow : grow * p.nzSize;
    }

    private trailOwn(p: IRamParticle, lf: number, t = lf): IRGBA | readonly number[] {
        return jointMine(this.data.trail?.joints, p.own0, t, p.col, this.data.colorOverLife ? sampleColor(this.data.colorOverLife, lf, p.mix ?? p.rand) : { r: 1, g: 1, b: 1, a: 1 });
    }

    private keepTrail(p: IRamParticle, clock = p.life): void {
        const d = this.data;
        const trail = d.trail;
        const tr = p.trail;
        if (!trail || !tr?.rope) return;
        if (trail.joints && tr.zs) {
            this.afterTrails ??= [];
            const joint = { trail, cam: () => this.jointCam, zs: tr.zs, head: [p.x, p.y, p.z ?? 0], size: p.size * this.trailGrow(p, 1), rand: p.rand, own: this.trailOwn(p, 1) };
            this.afterTrails.push({ rope: tr.rope, pts: [], hist: tr.hist, age: clock, life: tr.life, width: 0, joint });
            tr.rope = undefined;
            return;
        }
        tr.hist.unshift(p.x, p.y, p.life);
        const lc = d.colorOverLife ? sampleColor(d.colorOverLife, 1, p.mix ?? p.rand) : { r: 1, g: 1, b: 1, a: 1 };
        tr.rope.paint(trail, 1, p.rand, { r: p.col.r * lc.r, g: p.col.g * lc.g, b: p.col.b * lc.b, a: p.col.a * lc.a });
        const grow = d.sizeOverLifeMin ? storyGrow(d, 1, p.solRand) : d.sizeOverLife ? sampleCurve(d.sizeOverLife, 1) : 1;
        this.afterTrails ??= [];
        this.afterTrails.push({
            rope: tr.rope,
            pts: (tr.rope.geometry as PIXI.RopeGeometry).points as PIXI.Point[],
            hist: tr.hist,
            age: p.life,
            life: tr.life,
            width: trailWidth(trail, p.size * grow, p.rand, true),
            taper: trail.taper ? (u) => scalarOf(trail.widthOverTrail, p.rand, u) : undefined,
        });
        tr.rope = undefined;
    }

    private newRope(t: IRamTrail, trail: ITrail): RamRope {
        const r = new RamRope(
            Array.from({ length: TRAIL_HIST_MAX + 1 }, () => new PIXI.Point()),
            0,
            t,
            trail.blend === "additive",
        );
        this.trailLayer?.addChild(r);
        this.ropes.push(r);
        return r;
    }

    /** Fill the vertex buffers from live particles; collapse unused quads. */
    private writeGeometry(): void {
        const d = this.data;
        const pos = this.posData;
        const col = this.colData;
        const cst = this.customData;
        const cst2 = this.custom2Data;
        const uv = this.uvData;
        const sheet = d.sheet;
        const n = Math.min(this.particles.length, this.cap);
        const seated = this.seats && d.sortMode ? this.seats.order(d, seatFrameOf(d, this.container)) : null;
        const far = !seated && (d.sortMode === 1 || d.sortMode === 4) ? farFirst(this.particles, n) : null;
        const view = d.viewScale ? viewUndo(this.container) : null;
        for (let q = 0; q < n; q++) {
            const p = seated?.[q] ?? this.particles[far ? far[q] : d.sortMode === 2 ? n - 1 - q : q];
            const lf = lifeOf(d, p);
            const grow1 = d.sizeOverLifeMin ? storyGrow(d, lf, p.solRand) : d.sizeOverLife ? sampleCurve(d.sizeOverLife, lf) : 1;
            const grow0 = p.nzSize === undefined ? grow1 : grow1 * p.nzSize;
            const sides = d.sizeAxes ? storySides(d, p.size * grow0, p.sizeY, lf, p.solRand, p.nzSize) : null;
            const grow = sides ? grow0 * sides[3] : d.maxWorldSize ? grow0 * Math.min(1, d.maxWorldSize / (Math.max(Math.abs(p.size), Math.abs(p.sizeY)) * Math.abs(grow0) || 1)) : grow0;
            const lifeCol = d.colorOverLife ? sampleColor(d.colorOverLife, lf, p.mix ?? p.rand) : { r: 1, g: 1, b: 1, a: 1 };
            const own = storyOwn(d, p, p.col, lf);
            const cr = own ? own.r : p.col.r * lifeCol.r;
            const cg = own ? own.g : p.col.g * lifeCol.g;
            const cb = own ? own.b : p.col.b * lifeCol.b;
            const ca = own ? own.a : Math.max(0, Math.min(1, p.col.a * lifeCol.a));
            const over = lifeOver(d, p);
            const hx = over ? 0 : (p.size * grow * p.tumX) / 2;
            const hy = over ? 0 : sides ? (sides[1] * p.tumY) / 2 : (p.sizeY * grow * p.tumY) / 2;
            const th = -p.rot * DEG;
            const c = Math.cos(th);
            const s = Math.sin(th);
            const cx = p.x;
            const cy = -p.y;
            const vpp = this.vpp;
            const vp = q * vpp * 2;
            // DIAGNOSTIC (`?geomdump=<name>`): the quad's INPUTS as values. Two retracted axis
            // labels and a late-found rotation confound all came from inferring this geometry
            // from rendered extents when the numbers were right here. A non-finite hx/hy/cos/sin
            // degenerates the quad and the rasteriser fills whatever it clips to, which looks
            // exactly like an extent that ignores size.
            if (geomDumpName() && d.name === geomDumpName() && !this.geomDumped) {
                this.geomDumped = true;
                const fin = (v: number) => (Number.isFinite(v) ? v.toFixed(4) : `NON-FINITE(${String(v)})`);
                console.log(
                    `DBGBG[geomdump] "${d.name}" size=${fin(p.size)} sizeY=${fin(p.sizeY)} grow=${fin(grow)}` +
                        ` rot=${fin(p.rot)}deg th=${fin(th)}rad cos=${fin(c)} sin=${fin(s)}` +
                        ` hx=${fin(hx)} hy=${fin(hy)} pos=(${fin(cx)},${fin(cy)}) liveParticles=${n}` +
                        ` startSize=${JSON.stringify(d.startSize)} startSizeY=${JSON.stringify(d.startSizeY ?? null)}` +
                        ` pivot=${JSON.stringify(d.pivot ?? null)}`,
                );
            }
            // 4 corners: TL(-hx,-hy) TR(hx,-hy) BR(hx,hy) BL(-hx,hy), shifted so the Unity
            // PIVOT lands on the particle's position - the corner offsets are what the
            // rotation below is applied to, so shifting them here also makes the quad rotate
            // ABOUT the pivot, matching Unity. `hx`/`hy` are half-extents, so a pivot of 1.0
            // displaces by the full size. Unity's +Y is up, this buffer is Y-down.
            const mg = this.meshes ? this.meshes[p.meshIdx ?? 0] : this.meshGeo;
            const nk = mg && this.meshes ? Math.floor(mg.pos.length / 2) : vpp;
            if (mg) {
                // MESH particle: the geometry is raw mesh-local and Unity scales it by the
                // particle size, so `finalPx = local × size` - the same convention
                // `MeshEmitter.applyDisp` uses (`m.scale.set(sz)`), with the same rotation and
                // Y-flip the quad branch applies. No pivot: that is a billboard-corner concept,
                // and the mesh carries its own origin.
                // PER-AXIS: Unity scales a mesh particle by the particle's size on EACH axis, and
                // `startSizeY` is exactly that second axis (Unity `size3D`, and the channel the
                // exporter folds an anisotropic emitter basis into). Scaling both axes by
                // `p.size` drew every mesh particle SQUARE - Civilight Eterna's 2:1 background
                // planes came out 919x919 instead of 919x459, which stretched a 0.23-wide band of
                // their landscape sheet over the whole frame and smeared away all of its detail.
                // The billboard branch below already used `p.sizeY`; this one did not.
                const szm = over ? 0 : p.size * grow * p.tumX;
                const szy = over ? 0 : sides ? sides[1] * p.tumY : p.sizeY * grow * p.tumY;
                const mp = mg.pos;
                // Unity mesh space is Y-UP and this buffer is Y-DOWN, so a flip LOOKS required
                // here (the billboard branch bakes one into its corner order), but it is REFUTED:
                // see `meshYFlip`, cet 31.186 with the flip vs 30.848 without. `?meshyflip=1`
                // applies it.
                const my = meshYFlip() ? -1 : 1;
                if (d.alignFrame) {
                    const szz = over ? 0 : d.sizeAxes?.z ? (p.sizeZ ?? p.size) * sampleScalar(d.sizeAxes.z, p.solRand ?? 0, lf) * (p.nzSize ?? 1) : (p.sizeZ ?? p.size) * grow;
                    const block = storyBlock(d, p, [szm, szy, szz]);
                    const t = block ?? storyFrame(d, p);
                    const [kx, ky, kz] = block ? [1, 1, 1] : [szm, szy, szz];
                    for (let k = 0; k < nk; k++) {
                        const lxk = mp[k * 2] * kx;
                        const lyk = mp[k * 2 + 1] * ky;
                        const lzk = (mg.z?.[k] ?? 0) * kz;
                        const o = block ? meshSpot(block, lxk, lyk, lzk) : null;
                        pos[vp + k * 2] = o ? cx + o[0] : cx + t[0] * lxk + t[1] * lyk + t[2] * lzk;
                        pos[vp + k * 2 + 1] = o ? cy - o[1] : cy - (t[3] * lxk + t[4] * lyk + t[5] * lzk);
                    }
                } else if (this.basis) {
                    // The emitter's screen basis in place of the plain spin: M = B R(-rot),
                    // the matrix `MeshEmitter.applyDisp` builds, with `?meshbasis=alt`
                    // negating the off-diagonal terms for the other handedness.
                    const [bxx, bxy0, byx0, byy] = this.basis;
                    const bxy = MESH_BASIS_ALT ? -bxy0 : bxy0;
                    const byx = MESH_BASIS_ALT ? -byx0 : byx0;
                    const ma = bxx * c + byx * s;
                    const mb = bxy * c + byy * s;
                    const mc = -bxx * s + byx * c;
                    const md = -bxy * s + byy * c;
                    for (let k = 0; k < nk; k++) {
                        const lxk = mp[k * 2] * szm;
                        const lyk = mp[k * 2 + 1] * szy * my;
                        pos[vp + k * 2] = cx + ma * lxk + mc * lyk;
                        pos[vp + k * 2 + 1] = cy + mb * lxk + md * lyk;
                    }
                } else {
                    for (let k = 0; k < nk; k++) {
                        const lxk = mp[k * 2] * szm;
                        const lyk = mp[k * 2 + 1] * szy * my;
                        pos[vp + k * 2] = cx + lxk * c - lyk * s;
                        pos[vp + k * 2 + 1] = cy + lxk * s + lyk * c;
                    }
                }
                if (this.meshes && this.idxData) {
                    for (let k = nk; k < vpp; k++) {
                        pos[vp + k * 2] = cx;
                        pos[vp + k * 2 + 1] = cy;
                    }
                    for (let k = 0; k < vpp; k++) {
                        uv[vp + k * 2] = k < nk ? (mg.uv[k * 2] ?? 0) : 0;
                        uv[vp + k * 2 + 1] = k < nk ? (mg.uv[k * 2 + 1] ?? 0) : 0;
                    }
                    const ipp = this.idxData.length / this.cap;
                    for (let t = 0; t < ipp; t++) this.idxData[q * ipp + t] = q * vpp + (t < mg.idx.length ? mg.idx[t] : 0);
                }
            } else {
                const pv = d.pivot;
                const ps = d.pivotUnity && d.renderMode !== "stretch" ? -1 : 1;
                const ppx = pv ? ps * pv[0] * 2 * hx : 0;
                const ppy = pv ? ps * pv[1] * 2 * hy : 0;
                const cxs = [-hx - ppx, hx - ppx, hx - ppx, -hx - ppx];
                const cys = [-hy + ppy, -hy + ppy, hy + ppy, hy + ppy];
                const basis = storyBasis(d);
                const quad = basis ? storyQuad(d, p) : null;
                const t = d.alignFrame ? (quad ?? storyFrame(d, p)) : null;
                const spin = d.stepAge && !t ? storySpin(d, p.rot) : null;
                const [bc, bs] = spin ?? [c, s];
                const flat = quad && basis && storyPlain(d) ? framePlain(storyGrid(d, basis), storyLane(d, p), hx) : null;
                const sq = d.stretchHead ? stretchQuad(d, p, sides ? sides[2] : p.sizeY * grow0, p.vx + (p.volX ?? 0), -(p.vy + (p.volY ?? 0)), (p.vz ?? 0) + (p.volZ ?? 0), this.cam) : null;
                for (let k = 0; k < 4; k++) {
                    const lxk = cxs[k];
                    const lyk = cys[k];
                    const o = flat ? flat[k & 1].map((v) => (k < 2 ? v : -v)) : quad ? frameSpot(quad, lxk, -lyk) : view && spin && !t ? viewSpot(view, lxk * (d.viewScale?.[0] ?? 1), lyk * (d.viewScale?.[1] ?? 1), bc, bs) : null;
                    pos[vp + k * 2] = o ? cx + o[0] : t ? cx + t[0] * lxk - t[1] * lyk : cx + lxk * bc - lyk * bs;
                    pos[vp + k * 2 + 1] = o ? cy - o[1] : t ? cy - t[3] * lxk + t[4] * lyk : cy + lxk * bs + lyk * bc;
                    if (d.stretchHead) {
                        const side = sq ? (k < 2 ? hx : -hx) + (pv ? pv[0] * 2 * hx : 0) : 0;
                        const way = sq ? (k === 0 || k === 3 ? sq[5] : sq[5] - sq[4]) : 0;
                        pos[vp + k * 2] = cx + (sq ? sq[0] * side + sq[2] * way : 0);
                        pos[vp + k * 2 + 1] = cy + (sq ? sq[1] * side + sq[3] * way : 0);
                    }
                }
            }
            // Texture Sheet Animation: point the quad at the live flipbook TILE, in the
            // same raster (row-major, top-down) order the sprite path slices frames in.
            // Every `_ST` in the shader then applies ON TOP of the tile, which is Unity's
            // own order - without it a sheet system samples the WHOLE atlas per quad and
            // stamps the grid, which is why such systems used to be barred from this path.
            if (sheet && this.sheetTiles > 1 && sheetMeshTilingOn()) {
                // DIAGNOSTIC (?sheethold=<i>): pin the flipbook to one frame instead of driving it
                // from life fraction. Civilight Eterna's background planes carry `frameOverTime:
                // null`, which we read as "animate by lf" - so our tile flips every ~0.5 s, while
                // the CAPTURE sits on the same tile for the whole 5.5-12.0 s life of those planes
                // (correlated against each raw tile: tile1 +0.41..+0.72 at every sample, tile0
                // +0.06..+0.50, and the solved plane at t=9.667 reads tile1 +0.651 / tile0 +0.149).
                //
                // ⛔ Pinning it GLOBALLY is not the fix - cet 30.035 -> 30.357 (frame 1) and
                // 31.147 (frame 0) - because this overrides all 24 of her sheeted systems, not
                // just the seven background planes. The frame law has to come from the DATA
                // per system (a dropped TSA startFrame or a constant frameOverTime the exporter
                // is flattening to null), not from a global override.
                const hold = sheetHold();
                const prog = sheet.frameOverTime ? sampleCurve(sheet.frameOverTime, lf) : lf;
                const cycles = sheet.cycles && sheet.cycles > 0 ? sheet.cycles : 1;
                const fi0 = hold != null ? Math.min(this.sheetTiles - 1, Math.max(0, hold)) : Math.min(this.sheetTiles - 1, Math.max(0, Math.floor(prog * cycles * this.sheetTiles) % this.sheetTiles));
                const fi = sheet.frameOverTime && d.stepAge ? sheetCell(sheet, sheetValue(d, sheet, p.sheetPick ?? NO_PICK, p.pct)) : p.sheetPick ? (d.storyExact ? storyCell : opCell)(sheet, p.sheetPick, lf) : cycledCurve(d) ? opCell(sheet, NO_PICK, lf) : fi0;
                const cw = 1 / sheet.tilesX;
                const ch = 1 / sheet.tilesY;
                const u0 = (this.colMirror ? sheet.tilesX - 1 - (fi % sheet.tilesX) : fi % sheet.tilesX) * cw;
                const row = Math.floor(fi / sheet.tilesX);
                const v0 = d.ram?.sheetRam ? 1 - (row + 1) * ch : row * ch;
                if (mg) {
                    // MESH particle: Unity's Texture Sheet Animation applies to mesh render mode
                    // too - it maps the mesh's OWN UVs into the live tile. Excluding mesh geometry
                    // here left every mesh+sheet system sampling the WHOLE atlas, which stamps the
                    // grid: Civilight Eterna's seven background planes each carry a 1x2 sheet whose
                    // two frames are different landscape paintings, so both were drawn stacked with
                    // a hard seam across the backdrop instead of one frame filling it. For a
                    // unit-quad billboard `u0 + u*cw` reduces exactly to the corner form below, so
                    // this is one rule for both paths rather than a special case.
                    const mu = mg.uv;
                    for (let k = 0; k < nk; k++) {
                        uv[vp + k * 2] = u0 + (mu[k * 2] ?? 0) * cw;
                        uv[vp + k * 2 + 1] = v0 + (mu[k * 2 + 1] ?? 0) * ch;
                    }
                } else {
                    const us = [u0, u0 + cw, u0 + cw, u0];
                    const vs = ramBillboardVOn() && !ramBillboardVSkip().has(this.sysIndex ?? -1) ? [v0 + ch, v0 + ch, v0, v0] : [v0, v0, v0 + ch, v0 + ch];
                    for (let k = 0; k < 4; k++) {
                        uv[vp + k * 2] = us[k];
                        uv[vp + k * 2 + 1] = vs[k];
                    }
                }
            }
            const vc = q * vpp * 4;
            for (let k = 0; k < vpp; k++) {
                col[vc + k * 4] = cr;
                col[vc + k * 4 + 1] = cg;
                col[vc + k * 4 + 2] = cb;
                col[vc + k * 4 + 3] = ca;
            }
            const shade = d.stepAge ? meshShade : null;
            if (this.meshCol) for (let k = 0; k < vpp * 4; k++) col[vc + k] = shade ? shade(col[vc + k], this.meshCol[k]) : col[vc + k] * this.meshCol[k];
            const mcs = this.meshes ? this.meshCols[p.meshIdx ?? 0] : null;
            if (mcs) for (let k = 0; k < nk * 4; k++) col[vc + k] = shade ? shade(col[vc + k], mcs[k]) : col[vc + k] * mcs[k];
            const vk = q * vpp * 4;
            // CustomData (vs_TEXCOORD2 = per-particle dissolve amount + disturb
            // intensity). Systems with the CustomData module DISABLED (every svash2
            // Ram mask effect) hold a static 0 and the dissolve mask shapes the fill
            // directly; an exported `ramDissolveCurve` (Virtuosa's crumbling apples)
            // replays the per-particle dissolve amount over normalized lifetime.
            const dis = d.ramDissolveCurve ? sampleCurve(d.ramDissolveCurve, lf) : 0;
            // Payload 6. Same unvalidated-sibling category as the main/disturb UV offsets: the
            // three skins that author it have no capture, so it stays behind `?customuv=1`.
            const dInt = (customUVOn() || d.storyExact) && d.ramDisturbIntensityCurve ? sampleCurve(d.ramDisturbIntensityCurve, lf) : 0;
            // Per-particle UV offsets, decoded positionally out of the CustomData payload
            // (1,2 -> main · 3,4 -> dissolve · 7,8 -> disturb). All default to 0, so a system
            // that authors none is unchanged.
            const uvAt = (c: [number, number, number][] | null | undefined): [number, number] => {
                if (!c?.length) return [0, 0];
                let a = c[0];
                let b2 = c[c.length - 1];
                for (let m = 0; m < c.length - 1; m++) {
                    if (lf >= c[m][0] && lf <= c[m + 1][0]) {
                        a = c[m];
                        b2 = c[m + 1];
                        break;
                    }
                }
                const span = b2[0] - a[0];
                const f = span > 1e-6 ? (lf - a[0]) / span : 0;
                return [a[1] + (b2[1] - a[1]) * f, a[2] + (b2[2] - a[2]) * f];
            };
            const [du, dv] = uvAt(d.ramDissolveUVCurve);
            const extraUV = customUVOn() || !!d.storyExact;
            const [mu, mv] = extraUV ? uvAt(d.ramMainUVCurve) : [0, 0];
            const [tu, tv] = extraUV ? uvAt(d.ramDisturbUVCurve) : [0, 0];
            const cd = d.customData;
            if (cd) {
                const at = (slot: number): number => (cd[slot] ? sampleScalar(cd[slot] as MMScalar, p.cdRand?.[slot] ?? 0, p.lf0 ?? lf) : 0);
                for (let k = 0; k < vpp; k++) {
                    cst.set([at(4), at(5), at(2), at(3)], vk + k * 4);
                    cst2.set([at(0), at(1), at(6), at(7)], vk + k * 4);
                }
            }
            for (let k = 0; !cd && k < vpp; k++) {
                cst[vk + k * 4] = dis; // dissolve amount
                cst[vk + k * 4 + 1] = dInt; // disturb intensity
                cst[vk + k * 4 + 2] = du; // dissolve UV offset u
                cst[vk + k * 4 + 3] = dv; // dissolve UV offset v
                cst2[vk + k * 4] = mu; // main UV offset u
                cst2[vk + k * 4 + 1] = mv; // main UV offset v
                cst2[vk + k * 4 + 2] = tu; // disturb UV offset u
                cst2[vk + k * 4 + 3] = tv; // disturb UV offset v
            }
            const u2 = d.storyExact && mg?.uv2 && mg.uv2At !== undefined ? mg.uv2 : null;
            if (u2) {
                const at = mg?.uv2At;
                const dst = at === 0 || at === 6 ? cst2 : cst;
                const o = at === 2 || at === 6 ? 2 : 0;
                for (let k = 0; k < nk; k++) {
                    dst[vk + k * 4 + o] = u2[k * 2] ?? 0;
                    dst[vk + k * 4 + o + 1] = u2[k * 2 + 1] ?? 0;
                }
            }
        }
        if (this.liveRange) {
            // A raised cap holds far more slots than live particles: send and draw the live ones only. One collapsed slot stands in for none, since a draw of zero indices means all of them.
            if (n === 0) pos.fill(0, 0, this.vpp * 2);
            const v = Math.max(1, n) * this.vpp;
            this.posBuf.update(this.posData.subarray(0, v * 2) as unknown as BufArg);
            this.colBuf.update(this.colData.subarray(0, v * 4) as unknown as BufArg);
            this.customBuf.update(this.customData.subarray(0, v * 4) as unknown as BufArg);
            this.custom2Buf.update(this.custom2Data.subarray(0, v * 4) as unknown as BufArg);
            if (this.sheetTiles > 1) this.uvBuf.update(this.uvData.subarray(0, v * 2) as unknown as BufArg);
            this.mesh.size = Math.max(1, n) * this.ipp;
            return;
        }
        // Collapse unused particles to a degenerate point so they draw nothing.
        for (let q = n; q < this.cap; q++) {
            const vp = q * this.vpp * 2;
            for (let k = 0; k < this.vpp * 2; k++) pos[vp + k] = 0;
        }
        this.posBuf.update();
        this.colBuf.update();
        this.customBuf.update();
        this.custom2Buf.update();
        if (this.sheetTiles > 1 || this.meshes) this.uvBuf.update();
        this.idxBuf?.update();
    }

    /** DIAGNOSTIC twin of {@link Emitter.dbg} - the Ram path had none, so a silent Ram system
     *  reported `dbg: null` and could not be told apart from one that was never constructed. */
    dbg(): Record<string, number | string | boolean | null> {
        const d = this.data;
        return {
            t: Number(this.time.toFixed(3)),
            cine: Number(this.cineTime.toFixed(3)),
            dur: d.duration,
            loop: !!d.looping,
            rateNow: Number(emissionRate(d, this.rate, this.time).toFixed(3)),
            acc: Number(this.emitAcc.toFixed(3)),
            cap: this.cap,
            pool: this.particles.length,
            simSpace: String(d.simulationSpace),
        };
    }

    budgetCount(): number {
        return budgetShare(this.data, this.liveCount());
    }

    liveCount(): number {
        if (this.particles.length > 0) this.everLive = true;
        return this.particles.length;
    }

    destroy(): void {
        this.container.destroy({ children: true });
        this.shader.destroy();
    }
}

/** Per-emitter diagnostic snapshot from {@link ILoadedParticles.probe}.
 *
 *  Exists because "this effect is missing" is not answerable from the JSON: a system can be
 *  authored, exported, pass every activation gate, sit inside the particle budget and still put
 *  nothing on screen - because it emitted nothing, or because it emitted off-frame. Those need
 *  opposite fixes and only live state distinguishes them. Colour masks cannot: they measure the
 *  composite, not the emitter. */
export interface IEmitterProbe {
    /** Index into {@link IParticlesData.systems}. Systems the loader skipped are absent. */
    sys: number;
    /** Live (non-recycled) particles this frame. 0 means it is emitting nothing at all. */
    live: number;
    /** Emitter container position in the scene's local space (Pixi Y-down). */
    x: number;
    y: number;
    /** Container ORIGIN in global/screen px. Note `pos` is baked into each particle's spawn
     *  position rather than the container, so this is the emitter's anchor, NOT where its
     *  particles are - use {@link box} for that. Null when the emitter is not on the stage. */
    sx: number | null;
    sy: number | null;
    /** Screen-space bounding box of the emitter's LIVE, VISIBLE particles (`getBounds`, which
     *  asks the renderer rather than re-deriving the transform chain). This is what localises a
     *  missing effect: a box wholly outside 0..w / 0..h means the particles exist but are drawn
     *  off-frame. Null when nothing is currently drawn. */
    box: { x: number; y: number; w: number; h: number } | null;
    /** How many of this emitter's live, drawable children have their ORIGIN inside the viewport.
     *  This is the measure {@link box} cannot give: a union bbox spanning the canvas says nothing
     *  about whether any particle is actually in view - 13 particles at opposite corners produce a
     *  box covering everything between them. "34 live, 0 onScreen" is unambiguous.
     *  Counts child origins, so a particle straddling an edge may read as outside, and a trail's
     *  rope counts once at the emitter origin rather than along its length. */
    onScreen: number;
    /** Total canvas area (px^2) this emitter's live children actually cover, summed as each
     *  child's DRAWN rect intersected with the viewport.
     *
     *  This is the measure that settles "is the effect visible": unlike {@link onScreen} it
     *  accounts for a particle whose origin is off-canvas but whose sprite still paints inside it
     *  (large stretched billboards routinely do), and unlike {@link box} it cannot be inflated by
     *  two distant particles bounding an empty middle. **0 means genuinely nothing is drawn.**
     *  Overlapping particles are counted twice - it is coverage, not distinct pixels. */
    paintedPx: number;
    /** Per-particle trail ribbon state, or null when the system has no per-particle trail.
     *  `span` is the mean bounding extent of a ribbon's control points: a ribbon whose points
     *  have collapsed onto the head has span 0, and `RopeGeometry.updateVertices` then zeroes
     *  the perpendicular (`perpLength < 1e-6`), producing a zero-AREA strip that is invisible
     *  **at every width**. That is the signature to check before blaming ribbon width. */
    rope?: { n: number; vis: number; w: number; span: number; pts: number; alpha: number; tint: string; tex: string; blend: number } | null;
}

export interface ILoadedParticles {
    data: IParticlesData;
    /** Emitters whose sort is behind the character. */
    background: PIXI.Container;
    /** `isBackdropParticle` haze/tint sheets, one container per GAP between the skeleton's
     *  separator parts, so each can be seated at the gap its own sort selects. Length 1 (and
     *  drawn as a plain sibling) when the skin has no separator.
     *  See {@link ISceneData.separatorSlots}. */
    backdropWashes: PIXI.Container[];
    /** Haze sheets the game draws BEHIND the scene's own background layers, on a skeleton with
     *  no separators (see `hazeBehindOn`). The host adds it before the scene background. */
    hazeBehind: PIXI.Container;
    /** Emitters whose sort is in front of the character. */
    foreground: PIXI.Container;
    /** Story effects only: the hierarchy scale that `gravityWorld` systems divide gravity by. */
    setUnitScale(k: number): void;
    /** `findBone` (pixi-spine `skeleton.findBone`) lets bone-parented emitters
     *  drift with the character; omit for no bone-following. */
    update(dt: number, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment): void;
    /** Live per-emitter state for parity diagnosis - see {@link IEmitterProbe}. Read-only and
     *  side-effect free; call it after `update` from a harness, never from the render path.
     *  Pass the viewport size so `onScreen` can be counted. */
    probe(viewW?: number, viewH?: number): IEmitterProbe[];
    /** Every authored system the loader did NOT build, with the rule that dropped it. Read-only
     *  diagnostic for the particle census: a system absent from {@link probe} is here, so a
     *  missing effect can be attributed to its rule instead of inferred from the data. */
    drops(): IParticleDrop[];
    destroy(): void;
}

/** One system the loader skipped - see {@link ILoadedParticles.drops}. */
export interface IParticleDrop {
    /** Index into {@link IParticlesData.systems}. */
    sys: number;
    name: string;
    /** The skip rule, one token per `continue` in the loader. */
    reason: string;
}

interface ILoadedTex {
    base: PIXI.BaseTexture;
    /** A fully-opaque glow/starfield texture (no alpha channel) authored for
     *  additive blending - its `base` has been rebuilt with alpha = luminance so
     *  the dark field drops out. Render these additive. */
    glow: boolean;
    /** The UNPROCESSED texture (no glow/vignette mangling). Ram-shader emitters
     *  need the raw pixels - their shader does its own ramp/dissolve/disturb, so
     *  the opaque-glow heuristic would destroy the flow/ramp/mask inputs. */
    rawBase: PIXI.BaseTexture;
    /** The same source uploaded with STRAIGHT alpha, for the Ram shader's lookup maps
     *  (dissolve, disturb, weight), which it reads by channel. `rawBase` is premultiplied
     *  on upload (the loader's twin), so a map authored with alpha under 1 samples as
     *  `x*a` there; 19 of the corpus's 156 particle lookup maps do. See maskTextureOf. */
    maskBase: PIXI.BaseTexture;
    /** Ram MAIN-slot texture: for opaque glow textures, alpha = luminance (dark
     *  field -> 0) but with NO border vignette / radial falloff, so a bright fill
     *  (SilverAsh's reticle stripes, shaped by a dissolve mask) is preserved while
     *  a dark starfield/bokeh field (Logos, Nian) drops out instead of boxing.
     *  Equals `rawBase` for real-alpha sprites (nothing to drop). */
    darkDropBase: PIXI.BaseTexture;
    /** As `base` (luminance-alpha + the 16% border fade) but WITHOUT the uniform-bright
     *  RADIAL orb. The orb exists to give a shapeless opaque fill some shape so it doesn't
     *  stamp a hard rectangle - a failure mode that only exists when the texture's dark
     *  field is VISIBLE. An ADDITIVE draw's dark field contributes nothing by construction,
     *  so the orb has nothing to fix there and instead throws away most of the authored
     *  light: it multiplies by `smooth(1 - r/rMax)`, which averages ~0.2 over the sheet and
     *  zeroes everything outside the inscribed circle. Civilight Eterna's `guangyun01` is a
     *  full-frame IRIDESCENT CAUSTIC (tex17, meanLum 199, peak/mean 1.28) - uniformly bright
     *  because it is uniformly lit, not because it is shapeless - and the orb was rendering
     *  it ~5x too dim.
     *
     *  The border fade is KEPT for additive: a bright field really can add a hard-edged
     *  rectangle of light, and fading the outer 16% costs nothing.
     *
     *  Identical to `base` whenever the orb was not applied, so this is free for the ~all
     *  textures that are not `uniformBright`. */
    noOrbBase: PIXI.BaseTexture;
    /** A DESATURATED, substantially-FILLED texture (mean saturation < 0.2 over a
     *  covered ≥25% of the sheet): a blue-grey flow/distortion "background" map a
     *  Unity shader samples to warp the scene, not a drawable sprite. Unlike `skip`
     *  (which also requires the field be DARK), this catches the BRIGHT-grey panels
     *  (`meanLum`≈230) - used only to gate normal-blend MESH rendering so those
     *  panels don't stamp grey rectangles, while COLOURED effect meshes (lightning
     *  bolts sat≈0.28, ice-flames sat≈0.4) and THIN white sparks (low coverage)
     *  still render. */
    desatPanel: boolean;
    /** A fully-opaque, DARK/MID-grey, low-contrast field: a flow / distortion /
     *  cloud MAP that a Unity shader samples to warp the scene, never a drawable
     *  sprite. Billboarded raw it stamps a translucent grey rectangle that flickers
     *  as the emitter bursts (Hoshiguma Alter's "top wave artifacts"). The
     *  billboard/mesh DRAW paths skip these; the Ram-shader path (which legitimately
     *  consumes them as flow inputs via rawBase/darkDropBase) runs earlier and is
     *  unaffected. A genuine glow has real transparency (never reaches the opaque
     *  branch) or is uniformly bright (a light fill, kept). */
    skip: boolean;
    /** A BRIGHT, desaturated, SOFT (mostly-translucent) sheet: an atmospheric
     *  haze/fog/glow cloud. When such a texture drives a LARGE normal-blend emitter
     *  authored in front of the character, it fogs her opaque body into a translucent
     *  ghost (Virtuosa "Diversity Oneness"'s `air_01`, tex10: white cloud, startSize
     *  ~1160). The game keeps that ambient haze in the scene DEPTH behind the focal
     *  character; we demote those emitters behind the spine (see the split below). */
    hazePanel: boolean;
}

/** Memoised per-(baseTexture, tiling) analysis of a flipbook atlas: returns the set
 *  of cell indices (row-major, `row*tx + col`) that are opaque, desaturated grey
 *  FILLS - flow/fade frames that stamp a hard grey rectangle rather than a shaped
 *  sprite. Empty set on any failure (all cells kept). Cheap: one canvas readback per
 *  distinct atlas+grid, shared across the systems that reuse it. */
const sheetBadCellCache = new WeakMap<PIXI.BaseTexture, Map<string, Set<number>>>();
function sheetBadCells(base: PIXI.BaseTexture, tx: number, ty: number): Set<number> {
    const key = `${tx}x${ty}`;
    let byGrid = sheetBadCellCache.get(base);
    if (byGrid?.has(key)) return byGrid.get(key) as Set<number>;
    if (!byGrid) {
        byGrid = new Map();
        sheetBadCellCache.set(base, byGrid);
    }
    const bad = new Set<number>();
    try {
        const src = (base.resource as { source?: CanvasImageSource } | undefined)?.source;
        const w = base.width;
        const h = base.height;
        if (src && w && h) {
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (ctx) {
                ctx.drawImage(src, 0, 0, w, h);
                const fw = Math.floor(w / tx);
                const fh = Math.floor(h / ty);
                for (let row = 0; row < ty; row++) {
                    for (let col = 0; col < tx; col++) {
                        const px = ctx.getImageData(col * fw, row * fh, fw, fh).data;
                        let covered = 0;
                        let satSum = 0;
                        let aw = 0;
                        let n = 0;
                        for (let i = 0; i < px.length; i += 16) {
                            n++;
                            const a = px[i + 3] / 255;
                            if (a > 0.5) covered++;
                            if (a <= 0.1) continue;
                            const r = px[i];
                            const g = px[i + 1];
                            const b = px[i + 2];
                            const mx = Math.max(r, g, b);
                            satSum += mx > 0 ? (mx - Math.min(r, g, b)) / mx : 0;
                            aw++;
                        }
                        // A cell that covers ≥40% of its rectangle with desaturated
                        // (grey/white) pixels is a flow/fade FILL frame, not a shaped
                        // sprite - blanking it drops the rectangle it would stamp.
                        const coverage = n > 0 ? covered / n : 0;
                        const sat = aw > 0 ? satSum / aw : 0;
                        if (coverage >= 0.4 && sat < 0.25) bad.add(row * tx + col);
                    }
                }
            }
        }
    } catch {
        bad.clear();
    }
    byGrid.set(key, bad);
    return bad;
}

/**
 * A fully-opaque particle texture has no usable alpha channel: it's a
 * glow / light / starfield authored for ADDITIVE blending, where the (near-)black
 * or dark-grey field is meant to add nothing. Composited straight - or even
 * additive as-is - that field stamps a faint/black square (its non-zero
 * luminance adds a uniform block; e.g. Logos' starfield sits at grey ~23/255).
 * Rebuild the texture with `alpha = max(r,g,b)` so, premultiplied under additive
 * blend, dark texels contribute ~nothing and only the light glows. Textures that
 * already carry real transparency (soft sprites) are returned untouched.
 */
function processGlowTexture(img: DecodedImage): ILoadedTex {
    /** Minimum alpha coverage for a desaturated texture to count as a FLOW/HAZE panel rather
     *  than artwork. DIAGNOSTIC ONLY - `?desatcov=<f>` overrides both gates; the shipped
     *  defaults are the historical ones and are passed in per call site. */
    const filledPanelMinCov = (dflt: number): number => {
        if (typeof window === "undefined") return dflt;
        const v = parseFloat(new URLSearchParams(window.location.search).get("desatcov") ?? "");
        return Number.isFinite(v) && v >= 0 ? v : dflt;
    };
    const plain = (skip = false, desatPanel = false, hazePanel = false): ILoadedTex => {
        const base = baseTextureOf(img);
        return { base, glow: false, rawBase: base, maskBase: maskTextureOf(img), darkDropBase: base, noOrbBase: base, skip, desatPanel, hazePanel };
    };
    try {
        const [w, h] = decodedSize(img);
        if (!w || !h) return plain();
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return plain();
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, w, h);
        const px = imgData.data;
        // Opaque fraction (sample every 16th pixel): a soft sprite has lots of
        // transparency, a glow atlas is near-fully opaque. In the same pass gather
        // coverage/luminance/saturation over the covered pixels so we can spot a
        // DARK DISTORTION ORB - a big dark desaturated filled blob that Unity samples
        // as a refraction/heat-warp lens (never drawn as a solid sprite). Billboarded
        // raw it stamps a black cloud; in-game it's near-invisible. Virtuosa E2's
        // `tex5` (cov≈0.44, meanLum≈42, meanSat≈0.13) is exactly this. The dark
        // SHARDS (tex0/tex3, cov≤0.2) and grey crystals (tex8, meanLum≈151) stay,
        // so real debris is untouched.
        let opaque = 0;
        let n = 0;
        let cov = 0;
        let lumS = 0;
        let satS = 0;
        for (let i = 3; i < px.length; i += 64) {
            if (px[i] > 230) opaque++;
            if (px[i] > 128) {
                cov++;
                const r = px[i - 3];
                const g = px[i - 2];
                const b = px[i - 1];
                const mx = Math.max(r, g, b);
                lumS += mx;
                satS += mx > 0 ? (mx - Math.min(r, g, b)) / mx : 0;
            }
            n++;
        }
        const covFrac = n ? cov / n : 0;
        const darkOrb = cov > 0 && covFrac >= 0.4 && lumS / cov < 90 && satS / cov < 0.2;
        // Filled + desaturated (regardless of brightness) -> a flow/distortion panel
        // (gates normal-blend MESH; see ILoadedTex.desatPanel). Thin coloured effects
        // (lightning/ice-flame) and thin white sparks fall below covFrac and pass.
        // ...but ONLY when the panel actually FILLS its rectangle. A flow/distortion input is a
        // full-bleed field; a texture with an authored alpha SILHOUETTE is artwork, however
        // desaturated it happens to be. Civilight Eterna's `tex 21` is a 1500² ATLAS - a
        // cathedral, banners, swords, chess pieces, foliage sprigs - at covFrac 0.58 and sat
        // 0.15, and the old `>= 0.25` gate called it a flow panel and dropped the two big
        // background planes drawn with it (`foliage_eye_lizi_01`, `foliage_back_lizi_01`,
        // mesh/normal, sizes 5900 and 8600, sorts -19/-22). That is her missing lower-left.
        //
        // The threshold is not fitted: measured over every particle texture in the corpus (1350;
        // 392 flagged), covFrac splits the flagged population with an EMPTY GAP -
        //
        //     0.25-0.50:  83     0.70-0.85:  18     0.95-1.00: 263  <- genuine filled panels
        //     0.50-0.70:  26     0.85-0.95:   2     <- the gap
        //
        // so any cut in [0.85, 0.95] separates them.
        //
        // ⛔ AND YET RAISING THE GATE IS MEASURED WORSE - do not retry it. At 0.9 (which restores
        // those two planes and 129 textures corpus-wide):
        //
        //     cet 18.087 -> 18.137     cel 18.021 -> 18.181     wis 12.643 -> 12.829
        //     ska / exc / mly / mue / eyja  bit-identical
        //
        // and cet's TARGET beat is among the losers (t=11 25.919 -> 26.550) even though t=8 and
        // t=14 improve. So the planes are real artwork we are right to be suspicious of drawing:
        // restoring them costs more than it returns, wherever the fault actually lies. The
        // classification argument was sound and the measurement still says no - a corpus scan
        // counts layers, not consequences. `?desatcov=<f>` sweeps it for any re-test.
        const desatPanel = cov > 0 && covFrac >= filledPanelMinCov(0.25) && satS / cov < 0.2;
        // A BRIGHT, desaturated, present-but-soft sheet = atmospheric haze/fog (see
        // ILoadedTex.hazePanel). Bright fill (meanLum ≥ 150) rules out the dark
        // distortion orb; low saturation rules out coloured light sheets. The split
        // only demotes it when it also drives a LARGE normal-blend emitter, so small
        // white sparks (same texture profile) are never affected.
        // Same correction, same reason: a haze SHEET is a sheet. At covFrac >= 0.15 this also
        // demoted the atlas above (it is bright and desaturated), so fixing only `desatPanel`
        // would have left the planes dropped by this instead - the two gates have to move
        // together or neither restores the draw.
        const hazePanel = cov > 0 && covFrac >= filledPanelMinCov(0.15) && lumS / cov >= 150 && satS / cov < 0.2;
        if (n === 0 || opaque / n < 0.85) return plain(darkOrb, desatPanel, hazePanel);
        // alpha = luminance, with a black point so the near-black/dark-grey field
        // (Logos' starfield sits at ~23/255) drops to fully transparent instead of
        // adding a faint residual block; genuine glow/stars sit well above it.
        const BLACK_POINT = 32;
        let highAlpha = 0;
        let alphaN = 0;
        let lumSum = 0;
        let satSum = 0;
        let maxLum = 0;
        let darkN = 0;
        for (let i = 0; i < px.length; i += 4) {
            const r = px[i];
            const g = px[i + 1];
            const b = px[i + 2];
            const lum = Math.max(r, g, b);
            const a = lum <= BLACK_POINT ? 0 : lum;
            px[i + 3] = a;
            if (a > 128) highAlpha++;
            if (a === 0) darkN++;
            if (lum > maxLum) maxLum = lum;
            lumSum += lum;
            satSum += lum > 0 ? (lum - Math.min(r, g, b)) / lum : 0;
            alphaN++;
        }
        // Snapshot the luminance-alpha result (dark field dropped, NO vignette or
        // radial) for the Ram MAIN slot - see ILoadedTex.darkDropBase.
        //
        // ...but only when there IS a dark field to drop. The transform exists so a
        // glow-on-black main (a starfield, a trail streak) contributes its stars and not its
        // black background; on a FULL-COVERAGE map - a cloud/landscape field with no black in
        // it at all - it is pure loss, silently making an opaque plane 26-70% transparent
        // because "not pure white" is read as "partly absent". Civilight Eterna's background
        // planes are exactly that: main `tex3` has minimum luminance 130/255, so every pixel
        // was being drawn at 51-78% alpha and her whole late-cinematic backdrop washed out.
        //
        // The two populations do not overlap. Over her Ram mains that reach this branch the
        // dark-pixel fraction is either 0.0000-0.0072 (tex 1/3/8/14/17/26/49 - full-coverage
        // maps) or 0.5278-0.5546 (tex 41/58 - trail streak and light rays on black). Nothing
        // lands between, so the threshold sits in a wide empty gap rather than on a tuned edge.
        // Textures with a real alpha channel never reach here (they return `plain` above, where
        // darkDropBase already equals rawBase), so this only ever affects opaque maps.
        //
        // ✅ SHIPPED 2026-08-10 (`?ramdropgate=0` reverts), but only after the sheeted-UV fixes.
        // Measured OFF first: it cost cet +1.632 while the terrain ramp was still drawing upside
        // down, and again +0.015 after round 1. With the UVs correct it is a net win, and it is
        // what recovers the terrain plane's DETAIL - high-frequency energy over the plane goes
        // 4.04 -> 7.61 against a source that carries 13.55 and a game that shows 13.06.
        //
        //     cet 30.168 -> 30.035     mly 17.983 -> 18.082     other six BIT-IDENTICAL
        //
        // ⚠️ The GATE is load-bearing, not the raw sample. Forcing raw unconditionally
        // (`?rammainraw=1`) gives cet the same 30.035 but destroys Wisadel, 33.641 -> 45.282:
        // her Ram mains ARE glow-on-black, so for her the luminance->alpha is doing real work.
        // The dark-field test is exactly what separates the two populations.
        //
        // 11 skins have a Ram main that switches to raw; the 7 unreferenced ones were rendered
        // at 5 beats each before and after - byte-identical, no blow-outs.
        const RAM_MAIN_DARK_FIELD_MIN = 0.1;
        const hasDarkField = !ramDropGate() || darkN / Math.max(1, alphaN) >= RAM_MAIN_DARK_FIELD_MIN;
        const ddCanvas = document.createElement("canvas");
        ddCanvas.width = w;
        ddCanvas.height = h;
        const ddCtx = ddCanvas.getContext("2d");
        let darkDropBase: PIXI.BaseTexture;
        if (!hasDarkField) {
            darkDropBase = baseTextureOf(img);
        } else if (ddCtx) {
            ddCtx.putImageData(imgData, 0, 0);
            darkDropBase = PIXI.BaseTexture.from(ddCanvas);
        } else {
            darkDropBase = baseTextureOf(img);
        }
        // An opaque texture billboarded as-is stamps a hard square (dark
        // distortion/cloud maps, solid fills). Two shape corrections:
        //  • ALWAYS fade the outer border to 0 so the hard texture-edge softens
        //    away - no box outline, regardless of content.
        //  • A uniform-bright fill (still mostly opaque after luminance-alpha -
        //    e.g. SilverAsh the Reignfrost's flat cyan `tex0`) carries no shape,
        //    so ALSO give it a full radial falloff (a soft glow orb).
        // A genuine glow-on-black sprite (starfield, soft flare) has real
        // transparency and never reaches here (returned plain above).
        const uniformBright = highAlpha / Math.max(1, alphaN) > 0.5;
        // A fully-opaque field that is DESATURATED (grey) and dark/mid in luminance is
        // a flow/distortion/cloud MAP, not a drawable sprite - mark it skipped by the
        // draw paths (see ILoadedTex.skip). Hoshiguma Alter's grey-rectangle "wave
        // artifacts" are tex 4/14/15/22 (lumMean 64-138, ~grey) - all caught; brightness
        // alone must not exempt a UNIFORM-bright-but-grey fill like tex15.
        // The saturation gate protects genuine glows: a coloured light fill (SilverAsh's
        // cyan) stays even when dim, and a bright white flare has meanLum ≥ 150; soft
        // transparent sprites returned `plain` above and never reach here.
        const meanLum = lumSum / Math.max(1, alphaN);
        const meanSat = satSum / Math.max(1, alphaN);
        // A BRIGHT-CORE-on-dark texture (a sparkle/glint/star: near-black field with a small
        // intense white core, e.g. Virtuosa's tex13 - meanLum ~27 but a 255 peak) reads as
        // low-mean/low-sat and was wrongly lumped with flow/distortion maps and skipped. A real
        // flow map is UNIFORM mid-grey: no concentrated peak (its max luminance is close to its
        // mean). So exempt textures whose peak far exceeds the mean AND is genuinely bright -
        // that's a drawable sparkle, not a shader warp-input. Property-driven, no per-skin value.
        // ...and a DARK glow sprite is the same idea one stop down. Mlynar's sword glow is a
        // 128px near-black sheet (meanLum 10.1) whose core peaks at **189** - a concentrated
        // flare by any reading, but 11 levels short of the absolute 200 above, so it was
        // classified as a flow map and skipped.
        //
        // NOT the sword-shine fix, despite being written while chasing it: that turned out to be
        // the exporter halving `_TintColor` on sub-namespaced `Particles-L2D` families, and it is
        // fixed there. This rule is metric-NEUTRAL on all three reference skins (bit-identical
        // mly 17.525 / cel 19.270 / ska 10.505) because it governs textures none of them draw.
        // It is kept on its own merits - the population split below is real - not on a measured
        // win, and it is strictly additive, so the downside is bounded.
        //
        // The property that actually separates the two populations is the PEAK-TO-MEAN RATIO:
        // a flow map is uniform, a glow is concentrated. Measured over every opaque grey/dark
        // scene texture in the corpus that this rule can reach (320 textures, 246 currently
        // skipped), the ratio splits them with a wide empty gap:
        //
        //     peak/mean  <2 : 101 skipped      4-8 :   1 skipped
        //                2-4: 138 skipped     >=8 :   6 skipped   <- all genuine glow sprites
        //
        // Nothing sits between 4.4 and 18.6. The six are Mlynar's sword glow (x2, ratio 18.6),
        // Ines' boc#8 (x2), Hoshiguma Alter (39.5) and Ling nian#9 (27.0).
        //
        // Written as an OR so it can only ever UN-skip: the original clause is untouched, so no
        // texture that draws today can start being dropped. The `maxLum >= 64` floor keeps
        // near-black noise (where a huge ratio is meaningless) out.
        const brightCore = (maxLum > 200 && maxLum > meanLum * 4) || (maxLum >= 64 && maxLum > meanLum * 8);
        // …and the same peak-to-mean property raises the LUMINANCE ceiling, because
        // uniformity - not brightness - is what separates a shader warp-input from a drawable
        // sprite. The `< 150` cut leaks a mid-grey flow map that happens to sit just above it:
        // Civilight Eterna's particle `tex 0` measures meanLum 158, meanSat 0.013 and a
        // peak-to-mean of **1.26** (the most uniform field in her set), and it is what her seven
        // full-frame background mesh planes are drawn with - stamping a pale grey wash over the
        // whole frame where the game paints a dark landscape. That single texture is most of her
        // "blown background".
        //
        // Bounded deliberately at 200 rather than removed: a white FLASH panel is uniform and
        // desaturated too (meanLum ~250), and must keep drawing. So the ceiling only lifts from
        // 150 to 200, and only for a field with no concentrated peak at all.
        const uniformField = maxLum < meanLum * 2 && uniformFieldSkipOn();
        const skip = meanLum < (uniformField ? 200 : 150) && meanSat < 0.2 && !brightCore;
        const cx = (w - 1) / 2;
        const cy = (h - 1) / 2;
        const rMax = Math.min(w, h) / 2;
        // DIAGNOSTIC (`?vig=<f>`): scale the border-fade width (and, at 0, drop the radial
        // falloff too). These two shape corrections SOFTEN every opaque particle texture - a
        // 16% border fade on all of them plus a full radial orb on uniform-bright fills - and
        // the measured particle deficit is a STRUCTURE deficit (we carry ~70% of the game's
        // particle luma but as little as a third of its spatial variation), so how much of that
        // softening is ours to keep is exactly the open question.
        const vigScale = (() => {
            if (typeof window === "undefined") return 1;
            const v = parseFloat(new URLSearchParams(window.location.search).get("vig") ?? "");
            return Number.isFinite(v) && v >= 0 ? v : 1;
        })();
        const border = Math.max(2, Math.min(w, h) * 0.16 * vigScale);
        const smooth = (t: number) => t * t * (3 - 2 * t);
        // Border fade only - snapshot BEFORE the radial orb, so an additive draw can use the
        // full authored field (see ILoadedTex.noOrbBase). Only materialised when the orb is
        // actually about to be applied; otherwise `base` already is the border-only result.
        let noOrbBase: PIXI.BaseTexture | null = null;
        const applyOrb = uniformBright && vigScale !== 0;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const edge = Math.min(x, w - 1 - x, y, h - 1 - y);
                const f = vigScale === 0 ? 1 : edge < border ? smooth(edge / border) : 1;
                const idx = (y * w + x) * 4 + 3;
                px[idx] = Math.round(px[idx] * f);
            }
        }
        if (applyOrb) {
            const noOrbCanvas = document.createElement("canvas");
            noOrbCanvas.width = w;
            noOrbCanvas.height = h;
            const noOrbCtx = noOrbCanvas.getContext("2d");
            if (noOrbCtx) {
                noOrbCtx.putImageData(imgData, 0, 0);
                noOrbBase = PIXI.BaseTexture.from(noOrbCanvas);
            }
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const rn = Math.hypot(x - cx, y - cy) / rMax;
                    const idx = (y * w + x) * 4 + 3;
                    px[idx] = Math.round(px[idx] * (rn >= 1 ? 0 : smooth(1 - rn)));
                }
            }
        }
        ctx.putImageData(imgData, 0, 0);
        // Opaque glow textures render additive, so desatPanel (a normal-blend mesh
        // gate) never applies - but keep the field consistent.
        const base = PIXI.BaseTexture.from(canvas);
        return { base, glow: true, rawBase: baseTextureOf(img), maskBase: maskTextureOf(img), darkDropBase, noOrbBase: noOrbBase ?? base, skip, desatPanel: false, hazePanel: false };
    } catch {
        return plain();
    }
}

/** DIAGNOSTIC (`?unskip=<i,j,…>`): force the listed TEXTURE INDICES to draw normally, clearing
 *  `skip` / `desatPanel` / `hazePanel`.
 *
 *  Isolating ONE texture is the only way to tell a mis-classification that MATTERS from one that
 *  does not: moving a corpus threshold re-classifies ~129 textures at once and its per-skin net is
 *  uninterpretable (that is what made the `?desatcov` result unreadable - five of Civilight
 *  Eterna's textures changed together). Indices are the exported `<n>.png` numbers, so this is a
 *  probe for attribution, never a fix. */
function unskipSet(): Set<number> {
    if (typeof window === "undefined") return new Set();
    const q = new URLSearchParams(window.location.search).get("unskip");
    if (!q) return new Set();
    return new Set(
        q
            .split(",")
            .map((x) => Number.parseInt(x, 10))
            .filter((x) => Number.isFinite(x)),
    );
}

function loadTexture(url: string, signal?: AbortSignal): Promise<ILoadedTex> {
    return loadDecoded(url, "particle texture", signal).then(processGlowTexture);
}

/** Max value a MinMaxScalar can take (for "is it ~stationary?" / life-span tests). */
function scalarMax(s: MMScalar | undefined): number {
    if (!s) return 0;
    switch (s.mode) {
        case "const":
            return s.v;
        case "range":
            return Math.max(s.min, s.max);
        case "curve":
            return Math.max(...s.curve.map((p) => p.v), 0);
        case "rangeCurve":
            return Math.max(...s.min.map((p) => p.v), ...s.max.map((p) => p.v), 0);
    }
}

/** DIAGNOSTIC (`?pilegain=<f>`): scale the pile attenuation (1 = none). The heuristic assumes
 *  the concurrent particles stack AT A POINT, which is false for a box/area emitter - Mlynar's
 *  `sys20` spawns over 912x638 px, yet reads `density = rate x lifetime = 500` and is clamped to
 *  `MIN_GAIN`, i.e. drawn at 2% of its authored brightness. */
function pileGainOverride(): number | null {
    if (typeof window === "undefined") return null;
    const v = parseFloat(new URLSearchParams(window.location.search).get("pilegain") ?? "");
    return Number.isFinite(v) && v >= 0 ? v : null;
}

/** Intensity scale for an ADDITIVE billboard emitter, correcting for OVER-PILING.
 *
 *  The HDR pass stops additive stacks from clipping to white and keeps their hue, but
 *  it can't soften a stack that's genuinely bright-white: a STATIONARY emitter
 *  (`startSpeed≈0`) with a CONTINUOUS emission rate piles every particle it ever emits
 *  onto the same point - Wiš'adel "Supernova"'s `rate=60/s`, `life=3s` bloom stacks
 *  ~180 identical 450px sprites into one spot, a hard opaque white blob. Physically
 *  that's ONE glow over-counted ~180×. So when a stationary additive emitter's expected
 *  concurrent count (`rate × life`) exceeds a small target, scale it down to that
 *  target - the glow reads as soft light the backdrop shows through, instead of a solid
 *  shape. MOVING emitters (speed > 0) spread their particles over distinct positions, so
 *  they don't pile and aren't touched; BURST emitters (Hoshiguma's ice-flames: `rate=0`,
 *  `life=0.2s`, one particle per burst) have ~0 concurrent pile and stay full-bright. */
function additivePileGain(sys: IParticleSystemData): number {
    if (sys.storyExact) return 1;
    const ov = pileGainOverride();
    if (ov !== null) return Math.min(1, ov);
    const STATIONARY_SPEED = 1; // authored-px/s; these blooms are exactly 0
    const TARGET_STACK = 0.8; // allowed overlapping-particle "brightness" at the core
    const MIN_GAIN = 0.02;
    // Motion is not only `startSpeed`: a system can sit still at birth and drift entirely on
    // `velocityOverLifetime`. Skadi the Corrupting Heart's crown shoal is exactly that -
    // startSpeed 0, but 60 px/s of vol over a 4.2 s life = ~250 px of travel - so it spreads
    // and never piles, yet the startSpeed-only test dimmed it to 9.5 % and erased the ring of
    // fish the game draws around her crown. Both terms mean the same thing here: the particles
    // move apart, so their brightness does not stack at a point.
    const vol = sys.velocityOverLife;
    const volSpeed = vol ? Math.hypot(vol.x ?? 0, vol.y ?? 0) : 0;
    if (scalarMax(sys.startSpeed) > STATIONARY_SPEED || volSpeed > STATIONARY_SPEED) return 1; // moving -> spreads, no pile
    const rate = sys.emission.rate ? scalarMax(sys.emission.rate) : 0;
    // Expected concurrent particles at the point - but the pile can NEVER exceed the system's
    // `maxParticles`, so cap by it. Virtuosa's warm ambient glows are `rate=1000` but
    // `maxParticles=1` (a single re-spawning glow, ZERO pile); the uncapped `rate×life` read
    // 1000 and clamped them to the 0.02 floor, erasing the reform's gold mist. A genuine
    // over-pile (Wiš'adel "Supernova": ~180 stacked sprites) needs many concurrent particles,
    // so its `maxParticles` is high and the cap leaves it untouched.
    const maxP = sys.maxParticles && sys.maxParticles > 0 ? sys.maxParticles : Number.POSITIVE_INFINITY;
    const density = Math.min(rate * scalarMax(sys.lifetime), maxP); // concurrent particles at the point
    if (density <= TARGET_STACK) return 1; // burst/sparse/single -> no meaningful pile
    return Math.max(MIN_GAIN, TARGET_STACK / density);
}

/** DIAGNOSTIC (`?addskip=1`): apply the flow/distortion-map `tex.skip` to AUTHORED-ADDITIVE
 *  billboards too, i.e. revert to the pre-2026-08-10 behaviour. 51 systems across 10 skins. */
function addSkipAll(): boolean {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("addskip") === "1";
}

/** DIAGNOSTIC (`?ramdropgate=0`): apply the Ram MAIN luminance->alpha drop to EVERY opaque
 *  texture, i.e. revert the dark-field gate. ON by default - see ILoadedTex.darkDropBase. */
function ramDropGate(): boolean {
    if (typeof window === "undefined") return true;
    return new URLSearchParams(window.location.search).get("ramdropgate") !== "0";
}

/** DIAGNOSTIC (`?orb=1`): re-apply the uniform-bright radial orb to AUTHORED-ADDITIVE
 *  billboards, i.e. revert to the pre-2026-08-10 texture choice. See ILoadedTex.noOrbBase. */
function orbOnAdditive(): boolean {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("orb") === "1";
}

/** Mirror of sceneMesh's `EFFECT_SCENE_GAIN` / `EFFECT_TEX_MAX` on the PARTICLE path.
 *  On a scene that owns its own DARK painted backdrop (`hasDarkBackdrop`, cello only), a
 *  LARGE additive billboard feeds the HDR bloom at full gain and blooms into the crown halo,
 *  washing the white diamond lattice (Virtuosa's two 1313px `star_large` flares, tex5). The
 *  scene-layer path already tempers a large additive layer to `EFFECT_SCENE_GAIN` on such
 *  scenes (`sceneMesh.buildLayerMesh`); the particle path had no equivalent. Apply the same
 *  tamed gain to a large additive billboard, ATTENUATING (not deleting - a subtle central
 *  flare survives) and gated on the data-derived flag so every other skin is byte-identical.
 *  "Large" = billboard bigger than the effect-overlay size (mirrors `EFFECT_TEX_MAX`), so
 *  small additive sparks (the amber orb, comet trail, glow motes) are untouched. */
const EFFECT_PARTICLE_GAIN = 0.3; // = sceneMesh EFFECT_SCENE_GAIN
const EFFECT_PARTICLE_MAX = 512; // = sceneMesh EFFECT_TEX_MAX (effect-overlay vs large boundary)

/** DIAGNOSTIC registry of every particles module loaded on this page.
 *
 *  A corpus census wants one question answered per system: does it EVER emit? Sampling the
 *  live probe at fixed beats cannot answer it, and gets it wrong in both directions - a
 *  system whose window falls between beats reads dead (23 of Wisadel's 93 did, all of them
 *  fine), and an ENTRANCE composite is destroyed at the hand-off, so any probe scheduled
 *  after that sees nothing at all while a probe before its late systems fire calls them dead
 *  (Ch'en the Holungday's four systems are delayed to 8.0s of a 9.767s entrance). The
 *  emitters' `everLive` latch is authoritative and survives destruction inside this closure,
 *  so a SINGLE dump at the end of the clip reports every composite exactly.
 *
 *  One entry per composite per page load (at most a handful), so retaining them is free. */
const PARTICLE_CENSUS: { emitters: number; snapshot(): { sys: number; everLive: boolean }[] }[] = [];

// module scope, so the frozen census closes over the values and not the load that made them
const frozenCensus =
    <T>(v: T) =>
    () =>
        v;

/** Finalised never-emitted census for every composite this page built, live or destroyed. */
export function particleCensus(): { emitters: number; systems: { sys: number; everLive: boolean }[] }[] {
    return PARTICLE_CENSUS.map((c) => ({ emitters: c.emitters, systems: c.snapshot() }));
}
/** `?emitlaw=0` drops the exporter's emission-count mark from operator systems at load and `?warmlaw=0` their pre-roll (with the count that was run on it); story systems keep theirs. */
const EMIT_LAW_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("emitlaw") !== "0";
const WARM_LAW_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("warmlaw") !== "0";
/** `?bornstep=0`: a counted operator newborn takes a whole first step again instead of the slice after its birth instant. `?sheetpick=0` drops the per-particle sheet picks, `?burstlaw=0` the per-firing burst draws, `?twograd=0` the lower gradient of a colour over lifetime drawn between two. */
const BORN_STEP_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("bornstep") !== "0";
const SHEET_PICK_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("sheetpick") !== "0";
const BURST_LAW_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("burstlaw") !== "0";
const TWO_GRADIENT_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("twograd") !== "0";
const SHEET_COL_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("sheetcol") !== "0";
const MESH_SHEET_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("meshsheet") !== "0";
const RAM_MESH_SHEET_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("rammeshsheet") !== "0";
const MESH_COL_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("meshcol") !== "0";
const STEP_START_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("stepstart") !== "0";
const FIXED_GRADIENT_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("fixedgrad") !== "0";
const START_PICK_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("startpick") !== "0";
const OP_CAP_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("opcap") !== "0";
const OP_ROAM_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("oproam") !== "0";
/** `?opkids=0`: an operator sub-emitter's child plays on its own again, as it did before its parent's links were read. */
const OP_KIDS_ON = typeof window === "undefined" || new URLSearchParams(window.location.search).get("opkids") !== "0";
/** An operator mesh system whose sheet the mesh path can draw: a real mesh, and frames that are the sheet's own cells. */
const meshSheetOf = (d: IParticleSystemData): boolean => MESH_SHEET_ON && !d.storyExact && !d.exactST && !!d.mesh && d.mesh.idx.length >= 3 && !unitQuad(d.mesh);
export function dropOperatorLaw(systems: IParticleSystemData[]): void {
    for (const s of systems) {
        if (s.storyExact) continue;
        if (!OP_KIDS_ON && s.subId !== undefined) [s.subId, s.subLife, s.spawn3] = [undefined, undefined, undefined]; // a link with no child by its id binds nothing
        const cold = s.prewarmSec !== undefined && !WARM_LAW_ON;
        if (cold) [s.prewarmSec, s.subLinks] = [undefined, undefined]; // a parent off the pre-roll law leads no child through it
        const roams = s.emitterUnit !== undefined;
        if (cold || !EMIT_LAW_ON || (roams && !OP_ROAM_ON)) {
            s.emitterUnit = undefined;
            const rate = s.emission?.rate;
            if (s.emitLaw && rate?.mode === "curve" && rate.curve[0]?.k) rate.curve[0] = { ...rate.curve[0], k: undefined };
            [s.emitLaw, s.emitDelay, s.emitRepeat] = [undefined, undefined, undefined];
            if (s.prewarmSec !== undefined) s.subLinks = undefined; // off its count, a pre-rolled parent leads no child, as before the links
        } else if (s.warmDelay !== undefined) {
            // The exported delay holds the start delay in real seconds; Play counts it on the system's clock.
            s.delay = s.warmDelay + (s.emitDelay ? Math.max(...s.emitDelay) / simSpeedOf(s) : 0);
        }
        const sheet = s.sheet;
        if (sheet && !SHEET_PICK_ON) [sheet.frameMin, sheet.startFrame, sheet.row] = [undefined, undefined, undefined];
        else if (sheet?.noCycles) sheet.cycles = 1;
        if (s.emitLaw && BURST_LAW_ON && s.emission?.lawBursts) [s.emission.fileBursts, s.emission.bursts] = [s.emission.bursts, s.emission.lawBursts];
        if (!TWO_GRADIENT_ON && s.colorOverLife?.mode === "gradient") s.colorOverLife.stopsMin = undefined;
        for (const c of [s.startColor, s.colorOverLife]) if (!FIXED_GRADIENT_ON && c?.mode === "gradient") c.stopsFixed = undefined;
        if (!START_PICK_ON && s.startColor?.mode === "gradient") s.startColor.pick = undefined;
    }
}

/** `signal` aborts the particles JSON and every texture fetch when the caller's run is
 *  superseded; the abort propagates (an aborted run must not read as "no particles"). */
export async function loadParticles(url: string, textureBaseURL: string, bust = "", characterBounds: IAnimationBounds | null = null, hasDarkBackdrop = false, signal?: AbortSignal, counted = true): Promise<ILoadedParticles | null> {
    let data: IParticlesData;
    try {
        const res = await fetch(url, { signal });
        if (!res.ok) return null;
        data = (await res.json()) as IParticlesData;
    } catch (e) {
        if (signal?.aborted) throw e;
        return null;
    }
    if (!data.systems?.length) return null;
    dropOperatorLaw(data.systems);

    const unskip = unskipSet();
    const bases = await Promise.all(
        Array.from({ length: data.textureCount }, (_, i) =>
            loadTexture(`${pooledTextureURL(textureBaseURL, data.textures, i)}${bust}`, signal)
                .then((t) => (unskip.has(i) ? { ...t, skip: false, desatPanel: false, hazePanel: false } : t))
                .catch(() => null),
        ),
    );
    // A texture that failed to load is drawn without; a run that was aborted is not drawn.
    if (signal?.aborted) throw new DOMException("particles load aborted", "AbortError");

    const background = new PIXI.Container();
    const foreground = new PIXI.Container();
    // One wash container PER GAP between the skeleton's separator parts, so each sheet can be
    // seated at the gap its own sort selects (see the scene data's `separatorSlots`). Nearly
    // half the corpus has a separator and several have SIX slots / SEVEN parts, so a single
    // container cannot express it. With no separator this is one container drawn exactly where
    // the sheets used to be, i.e. byte-identical to the previous behaviour.
    const backdropWashes: PIXI.Container[] = Array.from({ length: Math.max(1, (data.separatorPartSorts?.length ?? 0) - 1) }, () => new PIXI.Container());
    const hazeBehind = new PIXI.Container();
    const emitters: Array<Emitter | RamEmitter> = [];
    /** `emitters[i]` came from `data.systems[emitterSys[i]]` - skipped systems leave no entry. */
    const emitterSys: number[] = [];
    let liveEstimate = 0;
    const budgetCap = globalMaxParticles();
    const budget = () => budgetCap - liveEstimate;

    /** Does this world-space system's STATIC spawn disc substantially overlap the
     *  character's own body bounds? A per-system geometric test (not a blanket flag) -
     *  only systems that would render mostly/fully hidden behind the character get
     *  promoted out of `background`; ambient background props positioned away from the
     *  character (embers, ground mist, magic circles) are untouched. `sys.pos` is
     *  authored export px, Y-up; negate Y to match `characterBounds`'s Y-down (Pixi
     *  local-bounds) convention - the same negation `applyDisp`/spawn already use for
     *  every particle's own screen position. No per-skin constant: the 0.5 threshold and
     *  the disc-vs-box geometry are generic. */
    const overlapsCharacter = (sys: IParticleSystemData): boolean => {
        if (!characterBounds) return false;
        const r = sys.shape?.radius ?? 0;
        const cx = sys.pos[0];
        const cy = -sys.pos[1];
        const discW = Math.max(2 * r, 1);
        const discH = Math.max(2 * r, 1);
        const dx0 = cx - discW / 2;
        const dy0 = cy - discH / 2;
        const ix0 = Math.max(dx0, characterBounds.x);
        const iy0 = Math.max(dy0, characterBounds.y);
        const ix1 = Math.min(dx0 + discW, characterBounds.x + characterBounds.width);
        const iy1 = Math.min(dy0 + discH, characterBounds.y + characterBounds.height);
        const iw = Math.max(0, ix1 - ix0);
        const ih = Math.max(0, iy1 - iy0);
        return (iw * ih) / (discW * discH) >= 0.5;
    };

    // Raw (unprocessed) texture for a Ram shader slot, by [particles] index. Ram, disturb and
    // dissolve inputs are DATA textures (ramp / flow / mask) that must stay pixel-exact.
    // `?pmasknpm=0` samples the lookup maps from the premultiplied upload again (the render
    // before 2026-09-07). Explicit string, never a falsy coercion. The ramp is never a lookup:
    // the fragment multiplies it into a premultiplied colour, and a premultiplied ramp is
    // exactly rgb*a, a of the game's straight multiply (same derivation as sceneMesh.ts).
    const pmaskStraight = typeof window === "undefined" || new URLSearchParams(window.location.search).get("pmasknpm") !== "0";
    const rawTex = (i: number | null, lookup = false): PIXI.Texture | null => {
        const b = i != null ? bases[i] : null;
        return b ? new PIXI.Texture(lookup && pmaskStraight ? b.maskBase : b.rawBase) : null;
    };

    const wrapOf = (i: number | null): number | undefined => (i == null ? undefined : data.textureWrap?.[i]);
    /** Main texture for a Ram slot: the dark-field-dropped base (see
     *  ILoadedTex.darkDropBase). An opaque glow main (dark starfield / bokeh,
     *  alpha=1) would otherwise keep its near-black field and, ×2-boosted, stamp a
     *  faint grey box on the black canvas; luminance-alpha drops that field while
     *  preserving a bright fill (SilverAsh's dissolve-shaped reticle rings).
     *
     *  Sampling the RAW texture for a material that carries a `_DissolveTex` (which
     *  already carves the shape, so the fill's own alpha is genuinely 1) is what the
     *  Unity shader does, and it recovers 2.3× the light on Mlynar's city slabs - but
     *  it measured WORSE against the game on all three reference skins, because our
     *  render already sits well ABOVE the capture's luminance through that whole shot.
     *  Kept as-is until that DC excess is understood; see the round-11 notes. */
    const ramMainTex = (i: number | null, exact = false): PIXI.Texture | null => {
        const b = i != null ? bases[i] : null;
        if (!b) return null;
        // DIAGNOSTIC (`?rammainraw=1`): sample the RAW `_MainTex` for the Ram main slot instead of
        // the dark-drop base. `darkDropBase` applies luminance->alpha, a border fade, AND - for a
        // "uniform-bright fill", which a flow map is by construction - a full RADIAL FALLOFF. That
        // is a sprite correction, and the Ram shader does not consume `_MainTex` as a sprite: the
        // decompiled fragment reads it flat and multiplies the ramp into it. On Civilight Eterna's
        // background planes (main = `flow_177_3`, 256², sd 13.7) the falloff fades the plane out
        // toward its own edges, which is exactly where her aperture strips go dark and flat.
        const raw = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("rammainraw") === "1";
        return new PIXI.Texture(raw || exact ? b.rawBase : b.darkDropBase);
    };

    /** A story texture as Unity samples it: straight alpha, no mipmaps (every story texture has one mip), the authored wrap. */
    const straightTex = (i: number | null | undefined): PIXI.Texture | null => {
        const b = i != null ? bases[i] : null;
        if (!b) return null;
        b.maskBase.mipmap = PIXI.MIPMAP_MODES.OFF;
        if (data.textureSampler?.[i ?? -1]?.[0] === 0) b.maskBase.scaleMode = PIXI.SCALE_MODES.NEAREST;
        return applyWrap(new PIXI.Texture(b.maskBase), wrapOf(i ?? null));
    };
    const storyDrawTex = (sys: IParticleSystemData, base: PIXI.BaseTexture): PIXI.Texture => (sys.storyExact && data.textureSampler ? (straightTex(sys.tex) ?? new PIXI.Texture(base)) : new PIXI.Texture(base));
    const vHalf = (i: number | null | undefined): number => {
        const t = i != null ? data.textureSampler?.[i] : undefined;
        return t && t[1] === 0 && t[2] === 1 ? 0.5 / (bases[i as number]?.maskBase.height || 1) : 0;
    };
    const storyRamTex = (r: IRamData): RamTex => ({
        vHalfTexel: [vHalf(r.mainTex), vHalf(r.dissolveTex)],
        main: straightTex(r.mainTex),
        ram: straightTex(r.ramTex),
        disturb: straightTex(r.disturbTex),
        weight: straightTex(r.weightTex),
        dissolve: straightTex(r.dissolveTex),
        dissolve2: straightTex(r.dissolveTex2),
    });
    const storyTrailOf = (t: ITrail, tint: number[], out: 0 | 1): IRamTrail => {
        const vd = t.vertexDissolve;
        const uniforms = {
            uSampler: straightTex(t.tex) ?? WHITE_TEX,
            uDissolveTex: straightTex(vd?.tex) ?? WHITE_TEX,
            uMainST: t.mainST ?? [1, 1, 0, 0],
            uDissolveST: vd?.st ?? [1, 1, 0, 0],
            uHdr: tint,
            uVertexTint: vd ? [1, 1, 1, 1] : tint.map((c) => c * 0.5),
            uVertexDissolve: vd ? 1 : 0,
            uBorder: vd?.border ?? 1,
            uPassOut: out,
        };
        return { ram: null, shader: PIXI.Shader.from(STORY_TRAIL_VERT, STORY_TRAIL_FRAG, uniforms) };
    };
    const vadOf = (sys: IParticleSystemData): IVertexDissolve | null => {
        const vd = sys.vertexDissolve;
        if (!vd || !sys.storyExact || (sys.renderMode !== "billboard" && sys.renderMode !== "mesh")) return null;
        return { main: straightTex(sys.tex) ?? WHITE_TEX, dissolve: straightTex(vd.tex) ?? WHITE_TEX, st: vd.st, border: vd.border, out: passOut(sys.pass) };
    };
    const trailRamOf = (sys: IParticleSystemData): IRamTrail | null => {
        const r = sys.trail?.ram;
        if (!r && sys.trail?.tint) return storyTrailOf(sys.trail, sys.trail.tint, trailPassOut(sys));
        if (!r || !sys.trail) return null;
        const tw = r.kind === "uvTween" ? 0 : undefined;
        const tex: RamTex = sys.storyExact
            ? storyRamTex(r)
            : {
                  main: applyWrap(ramMainTex(r.mainTex, true), tw ?? wrapOf(r.mainTex)),
                  ram: applyWrap(rawTex(r.ramTex), wrapOf(r.ramTex)),
                  disturb: applyWrap(rawTex(r.disturbTex, true), wrapOf(r.disturbTex)),
                  weight: applyWrap(rawTex(r.weightTex ?? null, true), wrapOf(r.weightTex ?? null)),
                  dissolve: applyWrap(rawTex(r.dissolveTex, true), tw ?? wrapOf(r.dissolveTex)),
                  dissolve2: applyWrap(rawTex(r.dissolveTex2 ?? null, true), wrapOf(r.dissolveTex2 ?? null)),
              };
        return { ram: r, shader: ramShaderOf(r, tex, sys.trail.blend, 0, true, sys.storyExact === true, trailPassOut(sys)) };
    };

    // Drop record for the census (see `ILoadedParticles.drops`): one entry per skipped system.
    const dropped: IParticleDrop[] = [];
    const drop = (sysIndex: number, sys: IParticleSystemData, reason: string) => {
        dropped.push({ sys: sysIndex, name: sys.name ?? "", reason });
    };
    const wrapPair = (i: number | null | undefined): [number, number] => {
        const e = i != null ? data.textureSampler?.[i] : undefined;
        return e ? [e[1] ?? 0, e[2] ?? e[1] ?? 0] : [0, 0];
    };
    for (const [sysIndex, sys] of data.systems.entries()) {
        if (sys.grab && sys.storyExact && sys.renderMode === "mesh" && sys.mesh && sys.mesh.idx.length >= 3) {
            const g = sys.grab;
            const textures: GrabTextures = { mask: straightTex(g.maskTex), noise: straightTex(g.disturTex), maskWrap: wrapPair(g.maskTex), noiseWrap: wrapPair(g.disturTex) };
            const emitter = new MeshEmitter(sys, PIXI.Texture.WHITE, sys.blend, budget, 1, 0, null, { params: grabParams(g), textures, unit: g.unit ?? 100 });
            (emitter as { sysIndex?: number }).sysIndex = sysIndex;
            emitters.push(emitter);
            emitterSys.push(sysIndex);
            applyPsDiag(data, sys, emitter.container);
            (behindCharacter(sys, data) ? background : foreground).addChild(emitter.container);
            continue;
        }
        // Ram-shader emitters render via the ported ramp/dissolve/disturb shader
        // (RamEmitter), using RAW textures. Needs a main tex.
        //
        // A Ram system carrying a texture-sheet flipbook (SilverAsh's purple sword
        // flame) prefers the SPRITE path: it slices the atlas into per-frame textures,
        // and that's the shipped, tuned look. But when the sprite path would DROP the
        // system outright - its `_MainTex` measures as a flow/cloud map (`tex.skip`),
        // which a Ram main slot is by construction: the shape comes from `_DissolveTex`,
        // not the main sampler - the system renders nothing at all. Mlynar's 14
        // `fangkuai_*` city slabs are exactly that case (a bubble normal-map main, a
        // 4-tile slab silhouette dissolve): both paths rejected them, so the whole
        // brightening beat of his transformation was missing. Fall back to the Ram
        // path, which now drives the flipbook tile through the vertex UVs.
        const ramSheet = !!(sys.sheet && sys.sheet.tilesX * sys.sheet.tilesY > 1);
        const spriteWouldDrop = sys.ram?.mainTex != null && !!bases[sys.ram.mainTex]?.skip;
        // A Ram-shader system with `renderMode:"mesh"` draws its particles as the exported
        // MESH, not a billboard. These used to be dropped outright - 255 systems across 21
        // composites (Logos 72, Angel2 54, Nian `cfa#1` 49), some authored up to 12983 px;
        // Virtuosa's `bg_rain_01` (1996 px, kind `disturb`) is the largest system in her
        // entrance. `RamEmitter` now carries an arbitrary per-particle vertex template, so they
        // take the SAME shader path as the billboards.
        //
        // Falling through to the plain textured-mesh path instead is REFUTED: without the
        // disturb/dissolve terms the raw texture stamps a huge opaque quad over the scene
        // (cel 15.152 -> 18.359). `?rammesh=0` restores the old drop.
        const ramMeshOn = typeof window === "undefined" || new URLSearchParams(window.location.search).get("rammesh") !== "0";
        // `?plaindisturb=0` sends a `plainDisturb` block back down the plain sprite path.
        const plainBlocked = sys.ram?.kind === "plainDisturb" && !plainDisturbOn();
        // `?ramsheet=1`: every sheeted Ram system takes the Ram path (the flipbook tile through
        // the vertex UVs, the dissolve and disturb terms applied), not only the ones the sprite
        // path would drop. Measurement arm for SilverAsh Alter's sword flame against Ian's clip.
        const ramSheetArm = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("ramsheet") === "1";
        // Unity render mode "None" draws NO head, only the trail ribbon (see the sprite path's
        // `renderable = false`). `RamEmitter` has no trail support and never read the mode, so a
        // "none" system carrying a ram block drew head quads and lost its ribbon: 30 systems on
        // the deployed corpus (Whitewing E2's fifteen `trail`s, Kal'tsit boc#6's three `niao`,
        // SilverAsh Alter's six, Wis'adel's and Mlynar's `caidai`, Skadi E2's `lanxian`, Reed
        // summer#17's `fengxian`), and under `DYNCHAR_UVTWEEN_AB=1` Skadi boc#4's two
        // `sixian_back_02` (475 and 200 px, 50 a second) as a grey fog. Such a system takes the
        // sprite-and-trail path whatever its material. `?ramnone=1` restores the old routing.
        const ramNoneOld = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("ramnone") === "1";
        const headless = sys.renderMode === "none" && !ramNoneOld;
        const ramMeshSheet = RAM_MESH_SHEET_ON && !sys.storyExact && sys.renderMode === "mesh" && ramMeshOn && !!sys.mesh && sys.mesh.idx.length >= 3 && !unitQuad(sys.mesh);
        if (sys.ram && !plainBlocked && !headless && (!ramSheet || spriteWouldDrop || ramSheetArm || ramMeshSheet || sys.ram.sheetRam === true)) {
            // Under the arm a sheeted mesh-mode system whose geometry was not exported takes the
            // Ram billboard quad instead of being dropped (SilverAsh Alter's slash fire).
            if (sys.renderMode === "mesh" && !(ramMeshOn && sys.mesh && sys.mesh.idx.length >= 3) && !(ramSheetArm && ramSheet)) {
                drop(sysIndex, sys, "ram-mesh-no-geometry");
                continue;
            }
            const main = ramMainTex(sys.ram.mainTex, sys.storyExact);
            if (!main) {
                drop(sysIndex, sys, "ram-main-tex-missing");
                continue;
            }
            // Outside a story the `Dissolve Add UVTween` slots wrap with Repeat (Unity WrapMode 0); a story slot keeps its
            // texture's own wrap and takes the program's `fract()` in the fragment.
            const tweenWrap = sys.ram.kind === "uvTween" ? 0 : undefined;
            const emitter = new RamEmitter(
                sys,
                sys.ram,
                sys.storyExact
                    ? storyRamTex(sys.ram)
                    : {
                          main: applyWrap(main, tweenWrap ?? wrapOf(sys.ram.mainTex)),
                          ram: applyWrap(rawTex(sys.ram.ramTex), wrapOf(sys.ram.ramTex)),
                          disturb: applyWrap(rawTex(sys.ram.disturbTex, true), wrapOf(sys.ram.disturbTex)),
                          weight: applyWrap(rawTex(sys.ram.weightTex ?? null, true), wrapOf(sys.ram.weightTex ?? null)),
                          dissolve: applyWrap(rawTex(sys.ram.dissolveTex, true), tweenWrap ?? wrapOf(sys.ram.dissolveTex)),
                          dissolve2: applyWrap(rawTex(sys.ram.dissolveTex2 ?? null, true), wrapOf(sys.ram.dissolveTex2 ?? null)),
                      },
                sys.blend,
                budget,
                sysIndex,
                trailRamOf(sys),
            );
            (emitter as { sysIndex?: number }).sysIndex = sysIndex;
            emitters.push(emitter);
            emitterSys.push(sysIndex);
            applyPsDiag(data, sys, emitter.container);
            (behindCharacter(sys, data) ? background : foreground).addChild(emitter.container);
            continue;
        }
        // UNTEXTURED MESH: a `renderMode:"mesh"` system whose material has no `_MainTex`
        // is not a missing asset - Unity draws the mesh in the material's own COLOUR,
        // which the exporter already ships as `startColor` / `colorOverLife`. Virtuosa
        // "Diversity in Oneness"'s `scene_02/window/quad_p` is exactly that: an untextured
        // square RING (12 verts / 8 tris, ±0.25 outer, ±0.215 inner) spawned twice a second
        // at 716 px, growing across a 5 s life and turning 45°/s - the nested white diamond
        // outlines the game draws behind her head from t≈9.8. Every path below indexes
        // `bases[sys.tex]` first, so a null texture dropped the system whole.
        // Corpus-wide this admits that one system (plus its idle-scene twin) and nothing
        // else: the remaining texture-less systems are billboards, which have no geometry
        // to draw, or Ram-shader meshes the branch above already consumes.
        if (sys.tex == null) {
            if (sys.renderMode === "mesh" && sys.mesh && sys.mesh.idx.length >= 3 && untexDistortOn() && isDistortionOnlyMaterial(sys.matTexSlots)) {
                // A distortion-only program (see `isDistortionOnlyMaterial`): no colour to draw.
                drop(sysIndex, sys, "untextured-mesh-distortion");
                continue;
            }
            if (sys.renderMode === "mesh" && sys.mesh && sys.mesh.idx.length >= 3) {
                // ×2 COLOUR: a material with no `_MainTex` samples Unity's built-in white,
                // so the draw is purely the material colour - and these Torappu compositors
                // carry the ×2 half-neutral convention the Ram GLSL port already implements
                // (`col += col`). Measured on the game capture at t=14/17, where the ribbons
                // cross a mid backdrop: they read 215-236 luma, which the ×2 reaches and the
                // plain ×1 composite (≈87) does not. ×1 measured 35.878 MADC against ×2's
                // 35.321 on Virtuosa's seven beats.
                // EMITTER ROTATION: `quad_p`'s square ring is authored axis-aligned and posed
                // by its emitter transform's 160.63° z-angle, so the rings only land as the
                // game's ~45° diamonds once that angle is applied (independently confirmed by
                // projecting the size curve: the three visible rings sit at life 0.9/0.8/0.7,
                // whose own 45°/s spin puts them at 22.5°/0°/67.5° - 41.9°/-19.4°/25.6° once
                // the emitter angle is folded in, which is what the capture shows). Passed
                // only here: applying it to the TEXTURED mesh emitters as well measured worse
                // (Virtuosa t=2 32.19 -> 34.75, her `window_bg_01` backdrop panel carries a
                // 180° emitter angle the game plainly does not draw it with).
                const emitter = new MeshEmitter(sys, PIXI.Texture.WHITE, sys.blend, budget, untexMeshGain(), sys.rot ?? 0);
                (emitter as { sysIndex?: number }).sysIndex = sysIndex;
                emitters.push(emitter);
                emitterSys.push(sysIndex);
                emitter.container.alpha = sys.blend === "additive" ? additivePileGain(sys) : 1;
                applyPsDiag(data, sys, emitter.container);
                (behindCharacter(sys, data) ? background : foreground).addChild(emitter.container);
            } else {
                drop(sysIndex, sys, sys.renderMode === "mesh" ? "untextured-mesh-no-geometry" : "untextured-billboard");
            }
            continue;
        }
        const tex = bases[sys.tex];
        if (!tex) {
            drop(sysIndex, sys, "tex-not-loaded");
            continue;
        }
        // A flow/distortion/cloud map (opaque dark-grey field) is a shader input, not
        // a drawable sprite; billboarding/mesh-stamping it leaves flickering grey
        // rectangles (Hoshiguma Alter's top "wave artifacts"). Skip it here - the
        // Ram-shader path above already consumed such maps as flow inputs.
        //
        // ...unless the system is AUTHORED ADDITIVE. The grey-rectangle failure this guards
        // against needs the dark field to be visible, and additive blending makes it exactly
        // invisible - a mid-grey flow map added over the scene would brighten it, which is
        // what a light wash IS. The classifier cannot tell the two apart from pixels alone
        // (Civilight Eterna's `guang_01 (1)` is a soft white light GRADIENT, tex25: meanLum
        // 128.7, meanSat 0.000, peak/mean 1.98 - indistinguishable from a flow map by every
        // property the rule reads), but the AUTHOR already made the call by choosing the
        // blend mode. Trust it. Systems the rule was written for (Hoshiguma Alter's wave
        // artifacts, Civilight Eterna's own full-frame background planes) are normal-blend
        // and still skipped.
        // `?addskip=1` restores the old behaviour (skip regardless of blend) for A/B.
        // A plain display program shows its texture; the flow-map rules do not apply (see `displayTexOn`).
        const displayed = sys.displayTex === true && displayTexOn();
        if (tex.skip && !displayed && !sys.storyExact && (sys.blend !== "additive" || addSkipAll())) {
            drop(sysIndex, sys, "flow-map-skip");
            continue;
        }
        // Scene-DEPTH atmospherics exported at a particle sort ABOVE the character -
        // Unity "bg_*" GameObjects (tint/rain/reflection washes: Virtuosa "Diversity
        // Oneness"'s bg_tint_01 / bg_rain_01) and large soft haze clouds (its air_01,
        // see ILoadedTex.hazePanel). Drawn in front, a full-scene normal-blend sheet
        // fogs the focal character's opaque body into a translucent ghost. The game
        // keeps them in the scene depth; demote behind the spine. Applies to BOTH the
        // mesh-render and billboard-sprite paths below (these emitters take either).
        // Additive glows (flames, light motes) and small crisp effects are untouched.
        const effBlend: "additive" | "normal" = tex.glow && !sys.storyExact ? "additive" : sys.blend;
        const bgNamed = (sys.boneChain ?? []).some((n) => /^bg[_ -]/i.test(n));
        // DIAGNOSTIC `?bdp=0`: keep these sheets at their AUTHORED depth instead of demoting
        // them. Every one of them is authored ABOVE `characterSort` (cello: bg_tint_01 sort 10,
        // bg_rain_01 25, bg_ref 3, air_01 12, against characterSort 0), so Unity draws them in
        // FRONT of the spine - the demotion is the deviation, not the fidelity.
        const isBackdropParticle = !sys.storyExact && effBlend === "normal" && (bgNamed || (tex.hazePanel && scalarMax(sys.startSize) > 400)) && backdropDemoteEnabled();
        // A large STATIC PROP faked as a particle: a single burst that persists ~the whole
        // cinematic (not a live emitting effect), large enough to span much of the frame.
        // Virtuosa's draped `chair` pedestal is one such (tex 447px ≈ 0.43× the 1050px camera
        // view, rate 0, one burst, 17s life) - the seat she sits ON, which the game never shows
        // over her (it draws the real backdrop/stage as scene mesh). Property-driven (emission
        // shape + size vs camera view), no per-skin value; applied billboard-only (below), so
        // the mesh path's own layering is untouched.
        const emRate = sys.emission?.rate ? scalarMax(sys.emission.rate) : 0;
        const burstTotal = (sys.emission?.fileBursts ?? sys.emission?.bursts ?? []).reduce((a, b) => a + b.count, 0);
        // WHERE this sheet draws, decided by the GAME's own part depths rather than a blanket
        // demotion. `SkeletonRenderSeparator` gives each submesh a sortingOrder (Virtuosa:
        // [0, 20]); a sheet whose own sort lands BETWEEN two parts is drawn in that gap - over
        // the background submesh, under the character one - and one ABOVE the last part is
        // genuinely in front of everything. Virtuosa's four sheets are bg_ref 3, bg_tint_01 10,
        // air_01 12 (all in the gap) and bg_rain_01 25 (her rain, in front). The blanket
        // demotion put all four behind the whole spine, which is wrong in both directions.
        // Only sheets the heuristic already flagged are re-routed, so nothing else moves.
        const partSorts = data.separatorPartSorts ?? [];
        const hasParts = partSorts.length >= 2;
        // DIAGNOSTIC `?sheetroute=0`: ignore the part depths and demote every flagged sheet to
        // `background`, i.e. the pre-separator behaviour. Isolates the ROUTING change from the
        // SEATING change, which otherwise move together.
        const routeOn = typeof window === "undefined" || new URLSearchParams(window.location.search).get("sheetroute") !== "0";
        // `?sortroute=1`: where the skeleton IS split, the game's part depths are AUTHORITATIVE,
        // so the `isBackdropParticle` name/hazePanel heuristic should not gate placement at all -
        // ANY normal-blend system whose sort lands inside a gap belongs in that gap. Cello's
        // `air_01` (sort 12, inside [0,20]) is the case that motivated it: not `bg_*`-named, so
        // it needs `tex.hazePanel`, and without it the largest haze sheet in the scene (1161 px)
        // goes to the FOREGROUND instead of the wash - which is exactly the upper-background
        // shortfall. ON by default (`?sortroute=0` disables): swept across all 39 separator skins,
        // 0 anomalies, max change 0.59 on any skin other than the two references.
        const sortRoute = typeof window === "undefined" || new URLSearchParams(window.location.search).get("sortroute") !== "0";
        // ADDITIVE systems take the part depths too (`?addroute=0` reverts). The game's part
        // depths do not care about blend: whitw2's `lizi_jinfeng (1)` (sort 6, additive) lands
        // between her parts [0, 5, 10] and is drawn UNDER her third spine part, where this loader
        // used to send every additive system above characterSort to `foreground`, over the whole
        // skeleton. Measured on the live tree, 15 keys: whitw2 33.565 -> 32.392 (r .717 -> .723,
        // six of seven beats improve, t=6 by 5.266), cel 17.014 -> 16.941, the other thirteen
        // bit-identical, because only ska, cel and whitw2 author an additive system inside a gap
        // and ska's three do not reach the frame. No sign disagreement.
        const addRoute = typeof window === "undefined" || new URLSearchParams(window.location.search).get("addroute") !== "0";
        const sheetTarget = (): PIXI.Container => {
            if ((isBackdropParticle || (sortRoute && (effBlend === "normal" || (addRoute && effBlend === "additive")))) && hasParts && routeOn) {
                // The last part drawn at or below this sheet's own depth; the sheet goes in the
                // gap immediately after it.
                let j = -1;
                for (let i = 0; i < partSorts.length; i++) {
                    if (partSorts[i] <= sys.sort) j = i;
                }
                if (j < 0) return background; // below every part
                if (j >= partSorts.length - 1) return foreground; // at/above the last part
                return backdropWashes[j] ?? background;
            }
            // HAZE BEHIND THE SCENE (2026-09-05, Pozemka "Snowy Plains in Words", `?hazeback=0`
            // reverts). Her `yan1 (1)` is a 7438 px white smoke sheet (tex 13: coverage 0.72,
            // luma 252, saturation 0, a haze panel) at sort 2 on a skeleton with no separators,
            // demoted here to the wash between the scene background and the spine, where it
            // lifted her whole night sky and mountain by 35..61 luma. Ian's clip of the game's
            // card, measured on the OPAQUE mountain body (texture alpha 1.00): game 84/107/174
            // against our no-smoke 75/106/214 and our default 124/147/230, so the game draws
            // this haze where the opaque sky covers it: behind the scene's own background. A
            // haze panel that is not `bg_`-named on a skeleton without parts goes behind the
            // scene background; the bg-named sheets (Civilight Eterna's seven) keep the wash.
            if (isBackdropParticle && !bgNamed && tex.hazePanel && !hasParts && hazeBehindOn()) return hazeBehind;
            return isBackdropParticle ? backdropWashes[0] : behindCharacter(sys, data) ? background : foreground;
        };
        // ...but a BACKDROP sheet is not a prop. `bg_ref` (Virtuosa, sort 3, 773 px, one burst,
        // 17 s life) matches the static-prop signature exactly and was being dropped by it - yet
        // it is one of the three sheets that make up her background wash, and losing it is why
        // the wash reached only 38.5% of the region that needs it. The discriminator is the one
        // already in hand: `isBackdropParticle` (a `bg_*` chain, or a haze panel) means the game
        // draws this AS scenery, whereas `chair` is a prop the game replaces with real scene
        // geometry. Exempt the former.
        const isStaticProp = !sys.storyExact && !isBackdropParticle && effBlend === "normal" && !sys.looping && emRate < 1 && burstTotal >= 1 && burstTotal <= 2 && scalarMax(sys.lifetime) >= 10 && scalarMax(sys.startSize) > 0.4 * (data.cameraSizePx || 1050);
        // The SECOND spelling of the same "static geometry faked as a particle system" idea,
        // for a MESH emitter. Where `isStaticProp` above recognises the BURST spelling (rate 0,
        // one or two bursts, a lifetime spanning the cinematic), this recognises the
        // CAP-SATURATED one: `maxParticles: 1` with an emission rate that overruns that cap by
        // orders of magnitude, so the cap - not the rate - governs and exactly one particle is
        // ever alive; a lifetime spanning the whole emitter cycle, so that particle never dies
        // within it; and ZERO dynamics of any kind - no start speed, no gravity, no spawn shape,
        // and no velocity / size / colour / rotation curve, noise or trail. A system authored
        // that way has no time-varying output at all: it draws one mesh, unchanging, forever.
        // That is scenery, not an effect.
        //
        // Virtuosa "Diversity in Oneness"'s ten `wing_p` rigs are the case that forced this.
        // They alpha-blend a hot-pink membrane (tex 250,81,140) over her wing blades, which the
        // game does not draw ANYWHERE in frame - hue-matching the capture at t=12, its pink
        // pixel count and centroid equal our particles-OFF render (8761 @ (433,73) vs 6784 @
        // (433,94)), i.e. all of the game's pink is her own artwork, while ours jumps to 22531
        // @ (492,134). Our render of them is nonetheless FAITHFUL - rasterising the mesh
        // triangles and weighting by screen area, the authored alpha is 0.156 against the 0.169
        // we measure off the frame (1.08×) - so the mismatch is not an amplitude bug to fix but
        // content the game withholds at runtime (see the `_HGExternalCtrl` kill switch in its
        // shader, which is keyword-selected and never serialised). Everything else was excluded
        // with measurements: the fragment program (`Torappu/Particles-L2D/AlphaBlend` computes
        // `tex × (COLOR+COLOR)` with `_TintColor` at the 0.502 half-neutral, alpha included, so
        // the doubling cancels), renderer `m_Enabled`/`m_RenderMode`, the director's `_effects`
        // activation, an `m_IsActive` OFF-window (none exists - every window ends `until=None`),
        // the GameObject layer (entrance-root vs idle-root, not a culling mask), depth demotion
        // (68 % of the harm is OFF her silhouette) and a placement shift (correlation 0.173 at
        // zero, best only 0.226). Worth −0.340 MADC, improving every live beat.
        // BONE-ATTACHED AND IN FRONT OF THE CHARACTER. The zero-dynamics shape above also fits
        // painted SCENERY faked as a mesh particle, which the game genuinely draws and which the
        // `isBackdropPanel` carve-out below exists to protect (skipping such a panel leaves the
        // dark environment backdrop showing through as a flat black rectangle). Two kinds turned
        // up in the corpus scan: unparented sheets (Wiš'adel's 3522 px `sort: -18`, Siege's
        // 1920 px `sort: -50` and 1050 px `sort: -71`), excluded by requiring a followed BONE;
        // and bone-attached scenery (Nian's six `BG_Screen_*` panels at `sort: -133…-73`),
        // excluded by the same `sort < characterSort -> scenery` line the mesh path already
        // draws. What remains is rig decoration pinned to the skeleton and drawn OVER the
        // character - which is what pokes out of a silhouette the game keeps clean.
        const noDynamics = scalarMax(sys.startSpeed) === 0 && scalarMax(sys.gravity) === 0 && (sys.shape?.type ?? "none") === "none" && !sys.velocityOverLife && !sys.sizeOverLife && !sys.colorOverLife && !sys.noise && !sys.rotOverLifeDegPerSec && !sys.trail && !sys.tint;
        const isStaticMeshProp = effBlend === "normal" && sys.renderMode === "mesh" && !!sys.followBone && sys.sort >= data.characterSort && sys.looping && sys.maxParticles === 1 && emRate * scalarMax(sys.lifetime) >= 100 && sys.duration > 0 && scalarMax(sys.lifetime) >= sys.duration && noDynamics;
        // A mesh-mode system with a texture-sheet flipbook (SilverAsh the Reignfrost's
        // purple-sword flame) billboards cleanly as one cropped frame, so it takes the sprite
        // path below instead of the mesh branch.
        const hasSheet = !!(sys.sheet && sys.sheet.tilesX * sys.sheet.tilesY > 1);
        // Mesh-render systems: instance the exported mesh geometry per particle
        // (Hoshiguma's ice-crystal shards). If no geometry was exported (a streamed/
        // compressed mesh the unpacker couldn't decode) and it's not a flipbook,
        // skip as before - billboarding it would stamp the texture as a hard quad.
        const meshSheet = hasSheet && meshSheetOf(sys);
        if (sys.renderMode === "mesh" && (!hasSheet || meshSheet)) {
            const meshBlend: "additive" | "normal" = tex.glow && !sys.storyExact ? "additive" : sys.blend;
            // Render the mesh when it ADDS light (Hoshiguma's additive ice-crystal shards) OR
            // when it's a COLOURED effect mesh: jagged lightning bolts, ice-flame tips, water
            // ribbons (Hoshiguma the Breacher's `lighting_*`/`fire_tip_*`/`water_*`,
            // normal-blend, sat 0.28–0.50). Only a DESATURATED, FILLED panel (`desatPanel`:
            // sat < 0.2 over a covered ≥25% texture, the blue-grey flow/distortion "bg" maps,
            // tex sat≈0.12) is a shader warp-input that stamps a translucent grey rectangle
            // (the "animated top artifacts"); those stay skipped. Skipping ALL normal-blend
            // mesh would throw out the real lightning bolt and leave only its additive halo.
            // …EXCEPT a painted BACKDROP PANEL faked as a mesh particle. Same authored
            // shape `isStaticProp` recognises (rate 0, one or two bursts, a lifetime
            // spanning the whole cinematic - set dressing, not a live effect) but sorted
            // BEHIND the character, so it is scenery the game does show, not a prop that
            // would poke out around her. Virtuosa "Diversity in Oneness"'s
            // `scene_01/little/window_bg_01` (634px, one 17.5s burst, sort −2) paints the
            // soft grey window light behind her halo; the scene mesh is transparent there,
            // so skipping it leaves the dark environment backdrop showing through as a flat
            // BLACK rectangle. Such a panel measures `desatPanel` (soft, low-saturation
            // wash) exactly like the flow maps the skip targets - sort + burst shape is what
            // separates them.
            // **RETIRED 2026-08-05 - inert by default; `?bdpanel=1` restores it.**
            //
            // The exemption above was added so a `desatPanel` of this shape kept drawing, on the
            // grounds that skipping it "leaves the dark environment backdrop showing through as
            // a flat BLACK rectangle". That reasoning predates the gap-fill / static-art vista,
            // and it no longer holds: Virtuosa's `window_bg_01` (the case it was written for) is
            // measurably HARMFUL inside its own footprint -
            //
            //     beat  footprint   MAE with panel   MAE without
            //     t=2     10.2%        44.90            42.10
            //     t=5      4.5%        45.64            27.00
            //
            // - and the black-rectangle fear does not survive checking: without it only 2.0%
            // (t=2) / 4.5% (t=5) of the footprint falls below luma 60, and the GAME averages
            // 42.7 / 45.0 in exactly those pixels. It is dark there too.
            //
            //     cel 15.342 -> 15.190 (-0.152)    mly 17.360 and ska 10.353 bit-identical
            //     20-skin corpus render: ALL bit-identical (the one apparent outlier, Nian at
            //     t=9, was a recorder BLACK-FRAME dropout - re-rendering it gives meanDiff 0.000)
            //
            // ⚠️ Do not "fix" this back by looking at a side-by-side: the ablated frame LOOKS
            // like it has a dark wedge top-left, which is what the original comment describes.
            // Measure the footprint against the game instead.
            const bdPanelExempt = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("bdpanel") === "1";
            const isBackdropPanel = bdPanelExempt && !sys.looping && emRate < 1 && burstTotal >= 1 && burstTotal <= 2 && scalarMax(sys.lifetime) >= 10 && sys.sort < data.characterSort;
            const meshOK = (meshBlend === "additive" || !tex.desatPanel || displayed || isBackdropPanel || !!sys.storyExact) && !isStaticMeshProp;
            if (sys.mesh && sys.mesh.idx.length >= 3 && meshOK) {
                const emitter = new MeshEmitter(sys, storyDrawTex(sys, sys.storyExact ? tex.rawBase : tex.base), meshBlend, budget, 1, 0, vadOf(sys));
                (emitter as { sysIndex?: number }).sysIndex = sysIndex;
                emitters.push(emitter);
                emitterSys.push(sysIndex);
                // A LARGE additive glow mesh (Hoshiguma the Breacher's lightning-bolt
                // halos, startSize≈476) spreads a lot of additive light, and several
                // co-fire on the same burst - through the HDR bloom they stack into one
                // washed-out white BLOB that swallows the crisp normal-blend bolt drawn
                // under it. Dim large additive glow meshes so the bolt reads as a defined
                // shape (the in-game look) instead of a flare. Small additive shards
                // (crystals) spread little light and stay full-bright.
                const bigGlow = !sys.storyExact && meshBlend === "additive" && scalarMax(sys.startSize) > 300;
                // `additivePileGain` corrects ADDITIVE over-piling (many stacked glows reading as
                // one opaque blob) - it must ONLY touch additive meshes, exactly as the billboard
                // path gates it below. NORMAL-blend meshes alpha-composite (they don't accumulate
                // brightness, so there's no pile to correct); dimming them clamps a full-frame
                // effect panel to ~2% and it vanishes (Virtuosa's mirror-world/chevron overlay was
                // invisible through the whole reform because of this). Normal-blend -> full alpha.
                emitter.container.alpha = (meshBlend === "additive" ? additivePileGain(sys) : 1) * (bigGlow ? 0.4 : 1);
                applyPsDiag(data, sys, emitter.container);
                sheetTarget().addChild(emitter.container);
            } else if (!hasSheet) {
                drop(sysIndex, sys, !(sys.mesh && sys.mesh.idx.length >= 3) ? "mesh-no-geometry" : isStaticMeshProp ? "mesh-static-prop" : "mesh-desat-panel");
            }
            if (!hasSheet || meshOK) continue;
        }
        // A large opaque STATIC PROP faked as a 1-particle billboard is a set-dressing
        // element the game layers in the scene, never a foreground effect - Virtuosa's
        // draped `chair` (tex 447px, one 17s burst) is the seat she sits on. Even demoted
        // behind the spine it POKES OUT around her body (it's wider than she is), which the
        // game never shows. Skip it outright, matching the mesh path's desatPanel skip - the
        // real backdrop/stage is drawn by the scene-mesh layer, not this prop billboard.
        if (isStaticProp) {
            drop(sysIndex, sys, "static-prop");
            continue;
        }
        // A fully-opaque glow/starfield texture (luminance baked into alpha above)
        // must render additive so its dark field drops out rather than stamping a
        // square - regardless of the authored blend.
        const blend: "additive" | "normal" = tex.glow && !sys.storyExact ? "additive" : sys.blend;
        // Trail uses its own texture index when the exporter found a distinct
        // trail material; otherwise it reuses the particle texture.
        const trailTex = sys.trail && sys.trail.tex != null ? bases[sys.trail.tex] : null;
        const trailTexture = trailTex ? new PIXI.Texture(sys.storyExact ? trailTex.rawBase : trailTex.base) : null;
        // An AUTHORED-additive billboard takes the no-orb variant: the uniform-bright radial
        // falloff is a shape correction for a VISIBLE dark field, and additive has none.
        // See ILoadedTex.noOrbBase. `?orb=1` restores the old behaviour for A/B.
        const drawBase = sys.storyExact ? tex.rawBase : sys.blend === "additive" && !orbOnAdditive() ? tex.noOrbBase : tex.base;
        const emitter = new Emitter(sys, storyDrawTex(sys, drawBase), trailTexture, blend, budget, trailRamOf(sys), vadOf(sys));
        (emitter as { sysIndex?: number }).sysIndex = sysIndex;
        emitters.push(emitter);
        emitterSys.push(sysIndex);
        // Tame a LARGE additive billboard on a self-lit dark-backdrop scene (mirrors the
        // scene-layer `EFFECT_SCENE_GAIN` temper - see EFFECT_PARTICLE_GAIN above). Composes
        // with `additivePileGain`; still additive, so a subtle central flare remains. No-op
        // for every non-`hasDarkBackdrop` skin, and for small additive sparks.
        const temperLargeAdditive = hasDarkBackdrop && blend === "additive" && scalarMax(sys.startSize) > EFFECT_PARTICLE_MAX;
        if (blend === "additive") emitter.container.alpha = combineAdditiveGains(additivePileGain(sys), temperLargeAdditive);
        // bg_* / haze atmospherics are demoted behind the spine (see isBackdropParticle above).
        // A world-space system that would be bucketed background purely by sort (NOT already
        // demoted as a deliberate backdrop atmospheric) but whose static spawn disc sits mostly
        // ON the character's own body renders 100% hidden in our flat 2D compositor (the real
        // Unity renderer gives it genuine depth parallax around the silhouette; ours can't) -
        // e.g. Mlynar's dominant `rain_left_short_01` disc sits on his torso. Promote only that
        // narrow, geometrically-overlapping case to foreground; everything else keeps the
        // original sort-driven bucketing untouched.
        const wouldBeBackground = behindCharacter(sys, data) || isBackdropParticle;
        const unoccludeOverlap = wouldBeBackground && !isBackdropParticle && sys.simulationSpace === "world" && overlapsCharacter(sys);
        // The un-occlude promotion draws this ambient system (Mlynar's torso rain) IN
        // FRONT of the character. At full strength its streaks read as prominent/"weird" over
        // his coat at the tight entrance zoom; the game shows only a faint sheen. Dim just the
        // promoted over-body copy - the background rain (and every other system) is untouched.
        if (unoccludeOverlap) emitter.container.alpha *= FOREGROUND_SHEEN_ALPHA;
        applyPsDiag(data, sys, emitter.container);
        (unoccludeOverlap ? foreground : isBackdropParticle || (sortRoute && hasParts && (effBlend === "normal" || (addRoute && effBlend === "additive"))) ? sheetTarget() : wouldBeBackground ? background : foreground).addChild(emitter.container);
    }
    if (emitters.length === 0) {
        // DEV diagnostic: a skin whose EVERY system was dropped renders with no particles at all
        // and nothing else says why (the census hook has no composite to read). Name the rules.
        if (import.meta.env.DEV) console.info(`[dyn] particles: 0 of ${data.systems.length} systems built`, dropped.map((d) => `${d.name}:${d.reason}`).join(" "));
        return null;
    }

    if (typeof window !== "undefined") {
        const want = new URLSearchParams(window.location.search).get("psdbg");
        if (want) {
            const wanted = new Set(want.split(",").map(Number));
            emitters.forEach((e, i) => {
                const si = emitterSys[i] ?? -1;
                if (wanted.has(si)) {
                    const anyE = e as unknown as { dbg?: () => Record<string, unknown>; liveCount?: () => number; container?: PIXI.Container; everLive?: boolean; spawnTried?: number };
                    const c = anyE.container;
                    const kid = c?.children?.[0] as PIXI.Sprite | undefined;
                    const wt = kid?.worldTransform;
                    console.log(
                        `DBGBG-PS sys=${si} kind=${e.constructor.name} tried=${anyE.spawnTried ?? "?"} everLive=${anyE.everLive ?? "?"} live=${anyE.liveCount ? anyE.liveCount() : "?"}` +
                            ` kids=${c?.children.length ?? "?"} cAlpha=${c?.alpha?.toFixed(4) ?? "?"} cVis=${c?.visible} cRend=${c?.renderable} cWorldA=${c?.worldAlpha?.toFixed(4) ?? "?"}` +
                            (kid ? ` kid0=(${kid.x.toFixed(0)},${kid.y.toFixed(0)}) wh=${kid.width?.toFixed(0)}x${kid.height?.toFixed(0)} a=${kid.alpha?.toFixed(3)} world=(${wt?.tx.toFixed(0)},${wt?.ty.toFixed(0)})` : " kid0=none") +
                            ` data=${JSON.stringify(anyE.dbg ? anyE.dbg() : {})}`,
                    );
                }
            });
            for (const si of wanted) {
                if (!emitterSys.includes(si)) console.log(`DBGBG-PS sys=${si} NO EMITTER BUILT (skipped at construction)`);
            }
        }
    }
    for (const [i, e] of emitters.entries()) {
        const sys = data.systems[emitterSys[i]];
        if (sys?.storyExact && sys.pass) applyPassState(e.container, sys.pass, sys.blend);
    }
    for (const [i, e] of emitters.entries()) {
        for (const s of data.systems[emitterSys[i]]?.subEmitters ?? []) {
            const k = emitterSys.indexOf(s.sys);
            if (k < 0 || k === i) continue;
            e.subs.push({ emitter: emitters[k], type: s.type });
            emitters[k].subOnly = true;
        }
    }
    for (const [i, e] of emitters.entries()) {
        for (const s of data.systems[emitterSys[i]]?.subLinks ?? []) {
            const k = emitterSys.findIndex((n) => data.systems[n]?.subId === s.childId);
            if (k < 0 || k === i) continue;
            e.kids ??= [];
            e.kids.push({ e: emitters[k], d: data.systems[emitterSys[k]], prob: s.probability, lead: !emitters[k].driven });
            emitters[k].adopt();
        }
    }
    const census = {
        emitters: emitters.length,
        snapshot: () => emitters.map((e, i) => ({ sys: emitterSys[i] ?? -1, everLive: !!(e as unknown as { everLive?: boolean }).everLive, tried: (e as unknown as { spawnTried?: number }).spawnTried ?? 0 })),
    };
    if (counted) PARTICLE_CENSUS.push(census);
    // Registry for `scratchpad/opcheck/psdump.js`, which reports which systems have LIVE
    // particles at a given trackTime AND where they land on screen - the only way to attribute
    // a localised residual to a specific emitter without rendering all 58 of them one at a
    // time. Inert unless the harness sets `__PS_DEBUG` before the bundle loads, so it costs a
    // single boolean check in production. Was removed after its last use and had to be
    // rewritten from psdump's trailing comment; keep it.
    if (typeof window !== "undefined" && (window as unknown as { __PS_DEBUG?: boolean }).__PS_DEBUG) {
        const w = window as unknown as { __psRegs?: unknown[] };
        w.__psRegs = w.__psRegs ?? [];
        w.__psRegs.push({ url, data, emitters, background, foreground });
    }
    return {
        data,
        background,
        backdropWashes,
        hazeBehind,
        foreground,
        setUnitScale(k: number) {
            for (const e of emitters) e.unitScale = k > 0 ? k : 1;
        },
        update(dt: number, findBone?: FindBone, restBone?: RestBone, displayBox?: IAnimationBounds | null, restAtt?: RestAttachment) {
            liveEstimate = 0;
            for (const e of emitters) liveEstimate += e.budgetCount();
            for (const e of emitters) {
                if (e instanceof RamEmitter) e.scrollFrame(dt);
                if (e.driven) continue;
                if (cullHeld(e, dt, findBone, restBone, displayBox, restAtt)) continue;
                e.update(dt, findBone, restBone, displayBox, restAtt);
                if (e.owed !== undefined && dt > 0) e.settle(dt, findBone, restBone, displayBox, restAtt);
                if (e.kids) e.driveKids(dt, false, findBone, restBone, displayBox, restAtt);
                cullSeen(e, dt);
            }
        },
        probe(viewW = 0, viewH = 0): IEmitterProbe[] {
            const gp = new PIXI.Point();
            return emitters.map((e, i) => {
                const pos = e.container.position;
                const g = e.container.parent ? e.container.getGlobalPosition(new PIXI.Point()) : null;
                // getBounds() reflects what the renderer will actually draw (visibility,
                // transforms, culling) - cheaper to trust than rebuilding the chain by hand.
                const b = e.container.getBounds();
                const box = Number.isFinite(b.width) && b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null;
                let onScreen = 0;
                let paintedPx = 0;
                if (viewW > 0 && viewH > 0) {
                    for (const ch of e.container.children) {
                        if (!ch.visible || !ch.renderable) continue;
                        ch.getGlobalPosition(gp);
                        if (gp.x >= 0 && gp.x <= viewW && gp.y >= 0 && gp.y <= viewH) onScreen++;
                        // Drawn rect ∩ viewport. getBounds() is the child's world AABB, so size,
                        // scale and the stretched-billboard rotation are already folded in.
                        const cb = ch.getBounds();
                        if (!Number.isFinite(cb.width) || !Number.isFinite(cb.height)) continue;
                        const iw = Math.min(viewW, cb.x + cb.width) - Math.max(0, cb.x);
                        const ih = Math.min(viewH, cb.y + cb.height) - Math.max(0, cb.y);
                        if (iw > 0 && ih > 0) paintedPx += iw * ih;
                    }
                }
                const dbg = "dbg" in e && typeof (e as { dbg?: unknown }).dbg === "function" ? (e as unknown as { dbg(): unknown }).dbg() : null;
                return { sys: emitterSys[i] ?? -1, dbg, everLive: (e as unknown as { everLive?: boolean }).everLive ?? null, live: e.liveCount(), x: pos.x, y: pos.y, sx: g?.x ?? null, sy: g?.y ?? null, box, onScreen, paintedPx, rope: "pool" in e ? ropeStats(e.pool) : null };
            });
        },
        drops() {
            return dropped;
        },
        destroy() {
            census.snapshot = frozenCensus(census.snapshot());
            for (const e of emitters) e.destroy();
        },
    };
}
