// node --test avg-export.test.mjs
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { AVG_STAGES, avgArgs, hasBundles, runAvgExports, stageInputs, stageRoot } from "./avg-export.mjs";
import { sweepOrphans } from "./orphans.mjs";

let root;
let input;
let output;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "avg-export-"));
	input = join(root, "ArkAssets", "en");
	output = join(root, "output", "en");
	mkdirSync(input, { recursive: true });
	mkdirSync(output, { recursive: true });
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

function touch(path, content = "x") {
	mkdirSync(join(path, ".."), { recursive: true });
	writeFileSync(path, content);
}

function fullRegion() {
	for (const f of ["anon/a.bin", "avg/effects/background/bg1.ab", "avg/effects/image/im1.ab", "avg/fx/battle.ab", "refs/fx/material.ab", "arts/ui/[uc]common.ab", "avg/animatedkv/kv1.ab", "avg/spellsticker/sp1.ab", "[uc]shaders.ab", "[uc]uishaders.ab", "avg/characters/skip.ab", "arts/items/skip.ab"]) {
		touch(join(input, f));
	}
}

/** A spawn stand-in: records each call, runs `onRun(args)` to write outputs, then closes with `code`. */
function fakeSpawn(plan) {
	const calls = [];
	const spawnFn = (bin, args) => {
		const call = { bin, args, staged: null };
		calls.push(call);
		const child = new EventEmitter();
		child.stdout = new EventEmitter();
		child.stderr = new EventEmitter();
		setImmediate(() => {
			const behaviour = plan[args[0]] ?? { code: 0 };
			call.staged = readdirSync(args[2]).sort();
			behaviour.onRun?.(args);
			if (behaviour.stderr) child.stderr.emit("data", Buffer.from(behaviour.stderr));
			child.emit("close", behaviour.code, behaviour.signal ?? null);
		});
		return child;
	};
	return { calls, spawnFn };
}

const run = (plan, env = {}) => {
	const { calls, spawnFn } = fakeSpawn(plan);
	const logs = [];
	return runAvgExports({ inputDir: input, outputDir: output, unpackerBin: "/bin/unpacker", env, spawnFn, log: (line, level) => logs.push({ line, level }) }).then((r) => ({ ...r, calls, logs }));
};

describe("hasBundles", () => {
	it("is true only when a stage's bundle directories hold an .ab", () => {
		const [effects, ui] = AVG_STAGES;
		assert.equal(hasBundles(input, effects), false);
		touch(join(input, "avg/characters/x.ab"));
		assert.equal(hasBundles(input, effects), false);
		touch(join(input, "avg/fx/battle.ab"));
		assert.equal(hasBundles(input, effects), true);
		assert.equal(hasBundles(input, ui), false);
		touch(join(input, "avg/spellsticker/s.ab"));
		assert.equal(hasBundles(input, ui), true);
	});
});

describe("stageInputs", () => {
	it("stages only the directories a stage reads, as hard links with the same layout", () => {
		fullRegion();
		const dir = join(root, "stage");
		const n = stageInputs(input, dir, AVG_STAGES[0]);
		assert.equal(n, 5);
		assert.deepEqual(readdirSync(dir).sort(), ["anon", "avg", "refs"]);
		assert.deepEqual(readdirSync(join(dir, "avg")).sort(), ["effects", "fx"]);
		assert.equal(statSync(join(dir, "anon/a.bin")).ino, statSync(join(input, "anon/a.bin")).ino);
		const ui = join(root, "stage-ui");
		stageInputs(input, ui, AVG_STAGES[1]);
		assert.deepEqual(readdirSync(ui).sort(), ["[uc]shaders.ab", "[uc]uishaders.ab", "anon", "arts", "avg"]);
		assert.deepEqual(readdirSync(join(ui, "avg")).sort(), ["animatedkv", "spellsticker"]);
	});
});

describe("avgArgs", () => {
	it("passes the region's own shader bundles", () => {
		fullRegion();
		assert.deepEqual(avgArgs(AVG_STAGES[0], { stageDir: "/s", inputDir: input, outputDir: "/o" }), ["avg-effect", "-i", "/s", "-o", "/o", "--shaders", join(input, "[uc]shaders.ab")]);
		assert.deepEqual(avgArgs(AVG_STAGES[1], { stageDir: "/s", inputDir: input, outputDir: "/o" }), ["avg-ui", "-i", "/s", "-o", "/o", "--shaders", join(input, "[uc]uishaders.ab"), "--shaders", join(input, "[uc]shaders.ab")]);
	});
	it("leaves out a shader bundle the region lacks", () => {
		assert.deepEqual(avgArgs(AVG_STAGES[0], { stageDir: "/s", inputDir: input, outputDir: "/o" }), ["avg-effect", "-i", "/s", "-o", "/o"]);
	});
});

describe("runAvgExports", () => {
	it("runs avg-effect then avg-ui on staged inputs, keeps nothing on success, and removes the staging", async () => {
		fullRegion();
		const r = await run({});
		assert.deepEqual(r.calls.map((c) => c.args[0]), ["avg-effect", "avg-ui"]);
		assert.deepEqual(r.stages.map((s) => s.status), ["ok", "ok"]);
		assert.deepEqual(r.keep, []);
		assert.deepEqual(r.calls[0].staged, ["anon", "avg", "refs"]);
		assert.ok(r.calls.every((c) => c.args[4] === output && c.bin === "/bin/unpacker"));
		assert.equal(existsSync(stageRoot(input)), false);
	});

	it("skips a region with no avg bundles without running anything", async () => {
		touch(join(input, "anon/a.bin"));
		const r = await run({});
		assert.equal(r.calls.length, 0);
		assert.deepEqual(r.stages.map((s) => s.status), ["skipped", "skipped"]);
		assert.deepEqual(r.keep.sort(), ["spine/avg/animatedkv", "spine/avg/effects", "spine/avg/spellsticker"]);
		assert.ok(r.logs.every((l) => l.level === "info"));
	});

	it("skips only the stage whose bundles are missing", async () => {
		touch(join(input, "avg/animatedkv/kv.ab"));
		const r = await run({});
		assert.deepEqual(r.calls.map((c) => c.args[0]), ["avg-ui"]);
		assert.deepEqual(r.keep, ["spine/avg/effects"]);
	});

	it("a failed avg-effect keeps its output, still runs avg-ui, and warns", async () => {
		fullRegion();
		const r = await run({ "avg-effect": { code: 1, stderr: "error: no avg/effects bundles" } });
		assert.deepEqual(r.stages.map((s) => s.status), ["failed", "ok"]);
		assert.deepEqual(r.keep, ["spine/avg/effects"]);
		const warn = r.logs.find((l) => l.level === "warn");
		assert.match(warn.line, /avg-effect: failed \(exit 1/);
		assert.match(warn.line, /no avg\/effects bundles/);
		assert.equal(existsSync(stageRoot(input)), false);
	});

	it("a failed avg-ui keeps animatedkv and spellsticker", async () => {
		fullRegion();
		const r = await run({ "avg-ui": { code: null, signal: "SIGKILL" } });
		assert.deepEqual(r.stages.map((s) => s.status), ["ok", "failed"]);
		assert.deepEqual(r.keep, ["spine/avg/animatedkv", "spine/avg/spellsticker"]);
		assert.match(r.stages[1].detail, /killed by signal SIGKILL/);
	});

	it("a binary that cannot start counts as a failure, not a rejection", async () => {
		fullRegion();
		const spawnFn = () => {
			const child = new EventEmitter();
			setImmediate(() => child.emit("error", new Error("spawn ENOENT")));
			return child;
		};
		const r = await runAvgExports({ inputDir: input, outputDir: output, unpackerBin: "/nope", env: {}, spawnFn });
		assert.deepEqual(r.stages.map((s) => s.status), ["failed", "failed"]);
		assert.equal(r.keep.length, 3);
	});

	it("WS_AVG_EXPORT=0 runs nothing and keeps everything", async () => {
		fullRegion();
		const r = await run({}, { WS_AVG_EXPORT: "0" });
		assert.equal(r.calls.length, 0);
		assert.deepEqual(r.stages.map((s) => s.status), ["disabled", "disabled"]);
		assert.equal(r.keep.length, 3);
	});
});

describe("sweep protection", () => {
	const startedAt = () => Date.now();
	function aged(path, old, at) {
		touch(path);
		const when = new Date(old ? at - 3_600_000 : at + 1_000);
		utimesSync(path, when, when);
	}

	it("keeps spine/avg/fonts and every listed directory while sweeping real orphans beside them", () => {
		const at = startedAt();
		for (let i = 0; i < 40; i++) aged(join(output, `spine/Enemy/e${i}.png`), false, at);
		const stale = join(output, "spine/Enemy/renamed.png");
		aged(stale, true, at);
		const fonts = join(output, "spine/avg/fonts/en/spell.ttf");
		const effects = join(output, "spine/avg/effects/fx/battle/a.json");
		const kv = join(output, "spine/avg/animatedkv/kv1/kv1[ui].json");
		for (const p of [fonts, effects, kv]) aged(p, true, at);
		const swept = sweepOrphans(output, at, { keep: ["spine/avg/effects", "spine/avg/animatedkv/"] });
		assert.equal(existsSync(stale), false);
		for (const p of [fonts, effects, kv]) assert.equal(existsSync(p), true, p);
		assert.equal(swept.files, 1);
	});

	it("fonts survive even with no keep list, and a successful avg export's stale files are swept", () => {
		const at = startedAt();
		for (let i = 0; i < 40; i++) aged(join(output, `spine/Enemy/e${i}.png`), false, at);
		const fonts = join(output, "spine/avg/fonts/en/spell.ttf");
		const staleEffect = join(output, "spine/avg/effects/image/gone/a.json");
		const freshEffect = join(output, "spine/avg/effects/image/now/a.json");
		aged(fonts, true, at);
		aged(staleEffect, true, at);
		aged(freshEffect, false, at);
		sweepOrphans(output, at);
		assert.equal(existsSync(fonts), true);
		assert.equal(existsSync(staleEffect), false);
		assert.equal(existsSync(freshEffect), true);
	});

	it("kept files do not count toward the shrink guard", () => {
		const at = startedAt();
		for (let i = 0; i < 100; i++) aged(join(output, `spine/Enemy/e${i}.png`), false, at);
		for (let i = 0; i < 30; i++) aged(join(output, `spine/avg/effects/f${i}.json`), true, at);
		const swept = sweepOrphans(output, at, { keep: ["spine/avg/effects"] });
		assert.deepEqual(swept.refused, []);
		assert.equal(swept.files, 0);
	});

	it("end to end: a failed stage's keep list protects its tree from the sweep", async () => {
		fullRegion();
		const at = startedAt();
		for (let i = 0; i < 40; i++) aged(join(output, `spine/Enemy/e${i}.png`), false, at);
		const oldEffect = join(output, "spine/avg/effects/fx/battle/a.json");
		aged(oldEffect, true, at);
		const r = await run({ "avg-effect": { code: 2 } });
		sweepOrphans(output, at, { keep: r.keep });
		assert.equal(existsSync(oldEffect), true);
	});
});
