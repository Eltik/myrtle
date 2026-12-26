import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";
import { PURE_BUILDERS } from "./src/api/core/endpoint";

export default defineConfig({
    // without VITE_BACKEND_URL the browser calls same-origin `/api`: in dev that has to reach the backend
    server: {
        port: 3000,
        proxy: {
            "/api":
                process.env.BACKEND_URL ??
                "http://localhost:3060",
        },
    },
    resolve: { tsconfigPaths: true },
    build: {
        rolldownOptions: {
            treeshake: {
                manualPureFunctions: [...PURE_BUILDERS],
            },
        },
    },
    plugins: [tanstackStart(), nitro(), viteReact()],
});
