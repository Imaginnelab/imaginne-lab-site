import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-store/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Local worktrees of other branches and tool state.
    ".claude/**",
    ".maestri/**",
    // Third-party decoders served as-is to <model-viewer> (copied from three's examples).
    "public/assets/draco/**",
    "public/assets/basis/**",
  ]),
]);

export default eslintConfig;
