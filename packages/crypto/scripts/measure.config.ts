// The config for the measurements in this folder, which `pnpm test` does not run (scripts/*.measure.ts).
import { defineConfig } from "vitest/config";

export default defineConfig({ test: { include: ["scripts/*.measure.ts"], root: new URL("..", import.meta.url).pathname } });
