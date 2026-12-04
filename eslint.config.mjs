import { FlatCompat } from "@eslint/eslintrc";
import { dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [
      ".claude/**",
      ".next/**",
      ".next-dev/**",
      ".next-e2e/**",
      "playwright-report/**",
      "test-results/**",
      "node_modules/**",
      ".pnpm-store/**",
      "coverage/**",
      "infra/cdk.out/**",
      "dist/**",
      "output/**",
      "tmp/**",
      "next-env.d.ts",
      "lib/generated/**"
    ]
  }
];

export default eslintConfig;
