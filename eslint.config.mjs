import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", ".next-test/**", "out/**", "build/**", "next-env.d.ts", "src/generated/**", "print-agent/dist/**"]),

  // Tenancy guard rails ---------------------------------------------------
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "src/server/db/**",
      "src/server/auth/**",
      "src/server/platform/**",
      "src/server/notify/**",
      "src/app/admin/**",
      "src/app/api/admin/**",
      "src/app/api/auth/**",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/server/db/client",
              importNames: ["adminDb"],
              message:
                "adminDb bypasses tenant isolation. Use `db`/`tenantTx`, or move this code under src/server/platform with review.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[object.name='db'][property.name='$transaction']",
          message: "db.$transaction does not carry the tenant context. Use tenantTx() from @/server/db/client.",
        },
        {
          selector: "MemberExpression[property.name=/^\$(queryRaw|executeRaw)(Unsafe)?$/][object.name='db']",
          message: "Raw SQL bypasses scoping. Use tenantTx() and set app.cafe_id, or Prisma model APIs.",
        },
      ],
    },
  },
]);

export default eslintConfig;
