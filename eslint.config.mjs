import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypeScript,
  {
    // New in eslint-config-next 16 (React Compiler rules). Warnings for now:
    // `purity` flags Date.now() in server pages, which render per request,
    // and the six setState-in-effect spots work; refactor them on their own.
    rules: {
      "react-hooks/purity": "warn",
      "react-hooks/set-state-in-effect": "warn"
    }
  },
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
