import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

/**
 * Separate from `vite.config.ts` on purpose: that config loads
 * `tanstackStart()` and `nitro()`, which build a server and have no business
 * running under a unit test. This one carries only what the tests need:
 * `#/` path resolution and a DOM for the component tests.
 */
export default defineConfig({
    plugins: [tsconfigPaths()],
    test: {
        environment: "jsdom",
        globals: false,
        setupFiles: ["./src/test-setup.ts"],
        include: ["src/**/*.test.{ts,tsx}"],
        testTimeout: 30_000,
        // A developer's .env points these at real hosts; tests assert same-origin /api paths, as CI sees them.
        env: { VITE_ASSET_BASE_URL: "", VITE_BACKEND_URL: "" },
    },
});
