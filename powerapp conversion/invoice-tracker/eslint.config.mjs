import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier, // formatting is Prettier's job, not ESLint's
  // The public site may show only the public content. A public page, or the code it is built from, that
  // imports anything private (invoices, payments, progress reports, sessions, the outside services) is
  // refused here, before it can ever reach a visitor.
  {
    files: ["src/app/public/**", "src/lib/site/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/lib/data",
                "@/lib/data/*",
                "@/lib/finance/*",
                "@/lib/progress/*",
                "@/lib/auth/*",
                "@/lib/adapters",
                "@/lib/adapters/*",
                "@/lib/actions",
                "@/lib/files/*",
                "@/app/(app)/*",
                "**/(app)/**",
              ],
              message:
                "The public site shows only the public content (src/lib/site). It must not import private data or the signed-in area.",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-check/**", // a second build, for checks while the app runs (NEXT_DIST_DIR)
    "design/**", // the FOR3NSIQ site's own files, kept as they came
    "out/**",
    "build/**",
    "next-env.d.ts",
    ".emulator-data/**",
    "test-results/**",
    "playwright-report/**",
  ]),
]);

export default eslintConfig;
