// The `unpacker extract` command line the watcher runs, kept out of run.mjs so it can be tested.
//
// `--alpha-masks` writes an `[alpha]` silhouette beside every operator and skin art PNG whose
// alpha the game ships inside the colour texture (the Silhouette Quiz reads them). It is on
// by default because the orphan sweep deletes whatever an extract stops writing: a run without
// the flag would treat every synthesized mask as an orphan. WS_ALPHA_MASKS=0 turns it off and
// restores the previous command line exactly.
//
// `--keep-stubs` leaves an evicted file at 0 bytes when the run would only write back what the
// bucket already holds: voice and SFX clips (`audio`) and the PNGs under `textures/`
// (`textures`). WS_KEEP_STUBS=0 turns it off, WS_KEEP_STUBS=audio limits it to the audio and
// restores that command line exactly. See `stubKindsToKeep` for when it is withheld.

/**
 * @param {{inputDir: string, outputDir: string, jobs: number, serverKey?: string, binaryHasAlphaMasks?: boolean, keepStubs?: string[], env?: Record<string, string | undefined>}} opts
 * @returns {string[]}
 */
export function extractArgs({ inputDir, outputDir, jobs, serverKey, binaryHasAlphaMasks = true, keepStubs = [], env = process.env }) {
	const args = ["extract", "-i", inputDir, "-o", outputDir, "-j", String(jobs)];
	if (serverKey) args.push("--server", serverKey);
	if (binaryHasAlphaMasks && env.WS_ALPHA_MASKS !== "0") args.push("--alpha-masks");
	// The bare flag is what a binary that knows only the audio takes, and means that in both.
	if (keepStubs.length > 0) args.push(keepStubs.join() === "audio" ? "--keep-stubs" : `--keep-stubs=${keepStubs.join(",")}`);
	return args;
}

/**
 * The kinds of stub the next extract leaves evicted; empty means no `--keep-stubs`.
 *
 * None while an object storage sync is still owed. A sync fails on a stub whose object left the
 * bucket, and its advice is to re-extract: the rewritten bytes are what the next sync uploads.
 * An extract that kept the stub would leave that file lost on both sides. A sync that only had
 * its deletes refused (`needsAllowShrink`) or that was finished by hand (`synced`) left every
 * object in place, so those do not count.
 *
 * WS_KEEP_STUBS is `0` or a comma list of kinds. A value naming no known kind means all of
 * them, so a typo never puts the whole tree back on disk.
 *
 * @param {{binaryKinds: string[], pendingSync: {synced: boolean, needsAllowShrink: boolean} | null, env?: Record<string, string | undefined>}} opts
 * @returns {string[]}
 */
export function stubKindsToKeep({ binaryKinds, pendingSync, env = process.env }) {
	const raw = env.WS_KEEP_STUBS;
	if (raw === "0") return [];
	if (pendingSync && !pendingSync.synced && !pendingSync.needsAllowShrink) return [];
	const named = (raw ?? "").split(",").map((k) => k.trim()).filter((k) => ["audio", "textures"].includes(k));
	return named.length > 0 ? binaryKinds.filter((k) => named.includes(k)) : binaryKinds;
}

/**
 * The kinds an unpacker's `--keep-stubs` takes, read from its `extract --help`: none for a
 * binary without the flag, `audio` for the first one that had it (no value), both since.
 * @param {string} helpText
 * @returns {string[]}
 */
export function helpKeepStubsKinds(helpText) {
	if (!/(^|\s)--keep-stubs\b/m.test(helpText)) return [];
	return /--keep-stubs\[=<KEEP_STUBS>\]/.test(helpText) ? ["audio", "textures"] : ["audio"];
}

/**
 * Whether an `unpacker extract --help` text offers `--alpha-masks`.
 * @param {string} helpText
 * @returns {boolean}
 */
export function helpListsAlphaMasks(helpText) {
	return /(^|\s)--alpha-masks\b/m.test(helpText);
}
