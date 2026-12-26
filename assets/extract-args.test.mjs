// node --test extract-args.test.mjs
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { extractArgs, helpListsAlphaMasks, helpListsKeepStubs, keepStubsWanted } from "./extract-args.mjs";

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
	it("is added only when asked for", () => {
		assert.ok(!extractArgs({ ...base, env: {} }).includes("--keep-stubs"));
		assert.ok(extractArgs({ ...base, keepStubs: true, env: {} }).includes("--keep-stubs"));
	});

	it("is wanted by default, and off for WS_KEEP_STUBS=0 or an older binary", () => {
		const on = { binaryHasKeepStubs: true, pendingSync: null };
		assert.equal(keepStubsWanted({ ...on, env: {} }), true);
		assert.equal(keepStubsWanted({ ...on, env: { WS_KEEP_STUBS: "0" } }), false);
		assert.equal(keepStubsWanted({ ...on, binaryHasKeepStubs: false, env: {} }), false);
	});

	it("is withheld while a failed sync is owed, so a re-extract brings lost objects back", () => {
		const owed = { synced: false, needsAllowShrink: false };
		const want = (pendingSync) => keepStubsWanted({ binaryHasKeepStubs: true, pendingSync, env: {} });
		assert.equal(want(owed), false);
		assert.equal(want({ ...owed, synced: true }), true);
		assert.equal(want({ ...owed, needsAllowShrink: true }), true);
	});

	it("is found in clap help and not in an older binary's", () => {
		assert.equal(helpListsKeepStubs("Options:\n      --keep-stubs\n"), true);
		assert.equal(helpListsKeepStubs("Options:\n      --alpha-masks\n"), false);
	});
});
