// node --test extract-args.test.mjs
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { extractArgs, helpListsAlphaMasks } from "./extract-args.mjs";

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
