// The `unpacker extract` command line the watcher runs, kept out of run.mjs so it can be tested.
//
// `--alpha-masks` writes an `[alpha]` silhouette beside every operator and skin art PNG whose
// alpha the game ships inside the colour texture (the Silhouette Quiz reads them). It is on
// by default because the orphan sweep deletes whatever an extract stops writing: a run without
// the flag would treat every synthesized mask as an orphan. WS_ALPHA_MASKS=0 turns it off and
// restores the previous command line exactly.
//
// `--keep-stubs` leaves an evicted voice or SFX clip at 0 bytes when the run would only write
// back what the bucket already holds, which keeps about 5 GiB per region off the disk for the
// length of an extract. WS_KEEP_STUBS=0 turns it off. See `keepStubsWanted` for when it is
// withheld.

/**
 * @param {{inputDir: string, outputDir: string, jobs: number, serverKey?: string, binaryHasAlphaMasks?: boolean, keepStubs?: boolean, env?: Record<string, string | undefined>}} opts
 * @returns {string[]}
 */
export function extractArgs({ inputDir, outputDir, jobs, serverKey, binaryHasAlphaMasks = true, keepStubs = false, env = process.env }) {
	const args = ["extract", "-i", inputDir, "-o", outputDir, "-j", String(jobs)];
	if (serverKey) args.push("--server", serverKey);
	if (binaryHasAlphaMasks && env.WS_ALPHA_MASKS !== "0") args.push("--alpha-masks");
	if (keepStubs) args.push("--keep-stubs");
	return args;
}

/**
 * Whether the next extract should run with `--keep-stubs`.
 *
 * Not while an object storage sync is still owed. A sync fails on a stub whose object left the
 * bucket, and its advice is to re-extract: the rewritten bytes are what the next sync uploads.
 * An extract that kept the stub would leave that file lost on both sides. A sync that only had
 * its deletes refused (`needsAllowShrink`) or that was finished by hand (`synced`) left every
 * object in place, so those do not count.
 *
 * @param {{binaryHasKeepStubs: boolean, pendingSync: {synced: boolean, needsAllowShrink: boolean} | null, env?: Record<string, string | undefined>}} opts
 * @returns {boolean}
 */
export function keepStubsWanted({ binaryHasKeepStubs, pendingSync, env = process.env }) {
	if (!binaryHasKeepStubs || env.WS_KEEP_STUBS === "0") return false;
	return !pendingSync || pendingSync.synced || pendingSync.needsAllowShrink;
}

/**
 * Whether an `unpacker extract --help` text offers `--keep-stubs`.
 * @param {string} helpText
 * @returns {boolean}
 */
export function helpListsKeepStubs(helpText) {
	return /(^|\s)--keep-stubs\b/m.test(helpText);
}

/**
 * Whether an `unpacker extract --help` text offers `--alpha-masks`.
 * @param {string} helpText
 * @returns {boolean}
 */
export function helpListsAlphaMasks(helpText) {
	return /(^|\s)--alpha-masks\b/m.test(helpText);
}
