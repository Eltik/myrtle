// The story effect exports the watcher runs after every extract: `unpacker avg-effect`
// (spine/avg/effects) and `unpacker avg-ui` (spine/avg/animatedkv, spine/avg/spellsticker).
//
// Both commands read every bundle under `-i` to resolve dependencies, so pointing them at a
// whole region would load tens of gigabytes. Each gets a staging tree of hard links to just the
// directories it needs (the layout it was validated on), removed again afterwards. Fonts
// (spine/avg/fonts) come from the client player data, which the watcher does not have, so they
// are never produced here; the sweep keeps them (orphans.mjs ALWAYS_KEPT).
//
// A stage that fails, is skipped (the region has no such bundles) or is switched off with
// WS_AVG_EXPORT=0 does not fail the extract. It reports the directories it owns in `keep`,
// which the orphan sweep leaves alone, so the last good export stays on disk and in the bucket.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const MAX_TAIL = 64 * 1024;

/**
 * @typedef {{name: string, command: string, dirs: string[], files: string[], bundleDirs: string[], shaders: string[], owns: string[]}} AvgStage
 */

/** @type {AvgStage[]} */
export const AVG_STAGES = [
	{
		name: "effects",
		command: "avg-effect",
		dirs: ["anon", "avg/effects", "avg/fx", "refs/fx"],
		files: [],
		bundleDirs: ["avg/effects", "avg/fx"],
		shaders: ["[uc]shaders.ab"],
		owns: ["spine/avg/effects"],
	},
	{
		name: "ui",
		command: "avg-ui",
		dirs: ["anon", "arts/ui", "avg/animatedkv", "avg/spellsticker"],
		files: ["[uc]shaders.ab", "[uc]uishaders.ab"],
		bundleDirs: ["avg/animatedkv", "avg/spellsticker"],
		shaders: ["[uc]uishaders.ab", "[uc]shaders.ab"],
		owns: ["spine/avg/animatedkv", "spine/avg/spellsticker"],
	},
];

/**
 * @param {string} dir
 * @returns {Generator<string>} every regular file under `dir`, relative to it
 */
function* filesUnder(dir, prefix = "") {
	let entries;
	try {
		entries = readdirSync(dir, { withFileTypes: true });
	} catch {
		return;
	}
	for (const e of entries) {
		if (e.isDirectory()) yield* filesUnder(join(dir, e.name), join(prefix, e.name));
		else if (e.isFile()) yield join(prefix, e.name);
	}
}

/**
 * Whether the region ships any bundle this stage exports.
 * @param {string} inputDir
 * @param {AvgStage} stage
 */
export function hasBundles(inputDir, stage) {
	for (const d of stage.bundleDirs) {
		for (const f of filesUnder(join(inputDir, d))) if (f.endsWith(".ab")) return true;
	}
	return false;
}

/**
 * Hard-link (copy across filesystems) what `stage` reads from `inputDir` into `stageDir`.
 * @param {string} inputDir
 * @param {string} stageDir
 * @param {AvgStage} stage
 * @returns {number} files staged
 */
export function stageInputs(inputDir, stageDir, stage) {
	let n = 0;
	const put = (rel) => {
		const to = join(stageDir, rel);
		mkdirSync(dirname(to), { recursive: true });
		try {
			linkSync(join(inputDir, rel), to);
		} catch {
			copyFileSync(join(inputDir, rel), to);
		}
		n++;
	};
	for (const d of stage.dirs) for (const f of filesUnder(join(inputDir, d))) put(join(d, f));
	for (const f of stage.files) if (existsSync(join(inputDir, f))) put(f);
	return n;
}

/**
 * The unpacker arguments for one stage; `--shaders` names the region's own bundles.
 * @param {AvgStage} stage
 * @param {{stageDir: string, inputDir: string, outputDir: string}} paths
 * @returns {string[]}
 */
export function avgArgs(stage, { stageDir, inputDir, outputDir }) {
	const args = [stage.command, "-i", stageDir, "-o", outputDir];
	for (const s of stage.shaders) if (existsSync(join(inputDir, s))) args.push("--shaders", join(inputDir, s));
	return args;
}

/** The staging tree for a region, beside its input so hard links stay on one filesystem. */
export function stageRoot(inputDir) {
	const abs = resolve(inputDir);
	return join(dirname(abs), `.avg-stage-${basename(abs)}`);
}

function runCommand(bin, args, { cwd, spawnFn, onChild }) {
	return new Promise((done) => {
		let tail = "";
		const child = spawnFn(bin, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
		onChild?.(child);
		const take = (chunk) => {
			tail = (tail + chunk.toString()).slice(-MAX_TAIL);
		};
		child.stdout?.on("data", take);
		child.stderr?.on("data", take);
		child.on("error", (err) => done({ code: null, signal: null, tail: `${tail}\n${err.message}` }));
		child.on("close", (code, signal) => done({ code, signal, tail }));
	});
}

const lastLines = (text, n = 6) =>
	text
		.replace(/\r/g, "\n")
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean)
		.slice(-n)
		.join("\n");

/**
 * Run both stages in order, one process at a time. Never rejects.
 * @param {{inputDir: string, outputDir: string, unpackerBin: string, cwd?: string, env?: Record<string, string | undefined>, spawnFn?: typeof spawn, onChild?: (child: import("node:child_process").ChildProcess) => void, log?: (line: string, level: "info" | "warn") => void}} opts
 * @returns {Promise<{stages: {name: string, status: "ok" | "skipped" | "failed" | "disabled", detail: string}[], keep: string[]}>}
 */
export async function runAvgExports({ inputDir, outputDir, unpackerBin, cwd, env = process.env, spawnFn = spawn, onChild, log = () => {} }) {
	const stages = [];
	const keep = [];
	const root = stageRoot(inputDir);
	for (const stage of AVG_STAGES) {
		const finish = (status, detail) => {
			stages.push({ name: stage.name, status, detail });
			if (status !== "ok") keep.push(...stage.owns);
			log(`avg ${stage.command}: ${status}${detail ? ` (${detail})` : ""}`, status === "failed" ? "warn" : "info");
		};
		if (env.WS_AVG_EXPORT === "0") {
			finish("disabled", "WS_AVG_EXPORT=0; existing output kept");
			continue;
		}
		if (!hasBundles(inputDir, stage)) {
			finish("skipped", "no bundles in this region; existing output kept");
			continue;
		}
		const stageDir = join(root, stage.name);
		try {
			rmSync(stageDir, { recursive: true, force: true });
			stageInputs(inputDir, stageDir, stage);
			const { code, signal, tail } = await runCommand(unpackerBin, avgArgs(stage, { stageDir, inputDir, outputDir }), { cwd, spawnFn, onChild });
			if (code === 0) finish("ok", "");
			else finish("failed", `${code === null ? `killed by signal ${signal}` : `exit ${code}`}; existing ${stage.owns.join(", ")} kept\n${lastLines(tail)}`);
		} catch (err) {
			finish("failed", `${err.message}; existing ${stage.owns.join(", ")} kept`);
		} finally {
			rmSync(stageDir, { recursive: true, force: true });
		}
	}
	rmSync(root, { recursive: true, force: true });
	return { stages, keep };
}
