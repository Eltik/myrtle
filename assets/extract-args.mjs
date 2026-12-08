// The `unpacker extract` command line the watcher runs, kept out of run.mjs so it can be tested.
//
// `--alpha-masks` writes an `[alpha]` silhouette beside every operator and skin art PNG whose
// alpha the game ships inside the colour texture (the Silhouette Quiz reads them). It is on
// by default because the orphan sweep deletes whatever an extract stops writing: a run without
// the flag would treat every synthesized mask as an orphan. WS_ALPHA_MASKS=0 turns it off and
// restores the previous command line exactly.

/**
 * @param {{inputDir: string, outputDir: string, jobs: number, serverKey?: string, binaryHasAlphaMasks?: boolean, env?: Record<string, string | undefined>}} opts
 * @returns {string[]}
 */
export function extractArgs({ inputDir, outputDir, jobs, serverKey, binaryHasAlphaMasks = true, env = process.env }) {
	const args = ["extract", "-i", inputDir, "-o", outputDir, "-j", String(jobs)];
	if (serverKey) args.push("--server", serverKey);
	if (binaryHasAlphaMasks && env.WS_ALPHA_MASKS !== "0") args.push("--alpha-masks");
	return args;
}

/**
 * Whether an `unpacker extract --help` text offers `--alpha-masks`.
 * @param {string} helpText
 * @returns {boolean}
 */
export function helpListsAlphaMasks(helpText) {
	return /(^|\s)--alpha-masks\b/m.test(helpText);
}
