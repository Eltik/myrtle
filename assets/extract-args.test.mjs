// node --test extract-args.test.mjs
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { extractArgs, helpListsAlphaMasks, helpKeepStubsKinds, stubKindsToKeep } from "./extract-args.mjs";

const base = { inputDir: "/in", outputDir: "/out", jobs: 3 };

describe("extractArgs", () => {
	it("asks for alpha masks by default", () => {
		assert.deepEqual(extractArgs({ ...base, serverKey: "en", env: {} }), ["extract", "-i", "/in", "-o", "/out", "-j", "3", "--server", "en", "--alpha-masks"]);
	});

	it("WS_ALPHA_MASKS=0 restores the command line without the flag", () => {
		assert.deepEqual(extractArgs({ ...base, serverKey: "en", env: { WS_ALPHA_MASKS: "0" } }), ["extract", "-i", "/in", "-o", "/out", "-j", "3", "--server", "en"]);
	});

	it("any other value keeps the masks, so a typo never drops them", () => {
		for (const v of ["", "1", "false", "off"]) assert.ok(extractArgs({ ...base, env: { WS_ALPHA_MASKS: v } }).includes("--alpha-masks"), v);
	});

	it("omits --server when no server is given", () => {
		assert.deepEqual(extractArgs({ ...base, env: { WS_ALPHA_MASKS: "0" } }), ["extract", "-i", "/in", "-o", "/out", "-j", "3"]);
	});

	it("leaves the flag off for a binary that does not know it", () => {
		assert.ok(!extractArgs({ ...base, binaryHasAlphaMasks: false, env: {} }).includes("--alpha-masks"));
	});
});

describe("helpListsAlphaMasks", () => {
	it("finds the flag in clap help and not in an older binary's", () => {
		assert.equal(helpListsAlphaMasks("Options:\n      --no-merge\n      --alpha-masks [<ALPHA_MASKS>]\n"), true);
		assert.equal(helpListsAlphaMasks("Options:\n      --no-merge\n  -j, --jobs <JOBS>\n"), false);
		assert.equal(helpListsAlphaMasks(""), false);
	});
});

describe("--keep-stubs", () => {
	const both = ["audio", "textures"];
	const kinds = (opts) => stubKindsToKeep({ binaryKinds: both, pendingSync: null, env: {}, ...opts });

	it("is added only for the kinds asked for, bare for audio alone", () => {
		assert.ok(!extractArgs({ ...base, env: {} }).some((a) => a.startsWith("--keep-stubs")));
		assert.equal(extractArgs({ ...base, keepStubs: ["audio"], env: {} }).at(-1), "--keep-stubs");
		assert.equal(extractArgs({ ...base, keepStubs: both, env: {} }).at(-1), "--keep-stubs=audio,textures");
		assert.equal(extractArgs({ ...base, keepStubs: ["textures"], env: {} }).at(-1), "--keep-stubs=textures");
	});

	it("keeps what the binary can by default, and what WS_KEEP_STUBS names", () => {
		assert.deepEqual(kinds({}), both);
		assert.deepEqual(kinds({ env: { WS_KEEP_STUBS: "0" } }), []);
		assert.deepEqual(kinds({ env: { WS_KEEP_STUBS: "audio" } }), ["audio"]);
		for (const v of ["", "1", "typo"]) assert.deepEqual(kinds({ env: { WS_KEEP_STUBS: v } }), both, v);
		assert.deepEqual(kinds({ binaryKinds: ["audio"] }), ["audio"]);
		assert.deepEqual(kinds({ binaryKinds: ["audio"], env: { WS_KEEP_STUBS: "textures" } }), []);
		assert.deepEqual(kinds({ binaryKinds: [] }), []);
	});

	it("is withheld while a failed sync is owed, so a re-extract brings lost objects back", () => {
		const owed = { synced: false, needsAllowShrink: false };
		assert.deepEqual(kinds({ pendingSync: owed }), []);
		assert.deepEqual(kinds({ pendingSync: { ...owed, synced: true } }), both);
		assert.deepEqual(kinds({ pendingSync: { ...owed, needsAllowShrink: true } }), both);
	});

	it("reads the kinds a binary takes from its help", () => {
		assert.deepEqual(helpKeepStubsKinds("Options:\n      --alpha-masks\n"), []);
		assert.deepEqual(helpKeepStubsKinds("Options:\n      --keep-stubs\n          Leave\n"), ["audio"]);
		assert.deepEqual(helpKeepStubsKinds("Options:\n      --keep-stubs[=<KEEP_STUBS>]\n"), both);
	});
});
