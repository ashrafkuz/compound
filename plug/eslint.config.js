import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/.next/**", "**/dist/**", "**/playwright-report/**", "**/test-results/**", "**/*.d.ts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-empty-object-type": "off",
      "no-empty": "off",
      "no-control-regex": "off",
      "no-useless-escape": "off",
      "no-irregular-whitespace": "off", // regexes and cleanup code match unicode spaces on purpose
      "no-misleading-character-class": "off",
      "@typescript-eslint/ban-ts-comment": ["error", { "ts-ignore": "allow-with-description" }],
      // Hard rule: model IDs only in packages/core/src/config/models.ts
      "no-restricted-syntax": ["error", { selector: "Literal[value=/^claude-(haiku|sonnet|opus|fable)-/]", message: "Model IDs live in packages/core/src/config/models.ts" }],
    },
  },
  { files: ["**/*.mjs", "**/*.js"], languageOptions: { globals: { console: "readonly", process: "readonly", URL: "readonly" } } },
  { files: ["**/test/**", "**/*.test.ts"], rules: { "@typescript-eslint/no-this-alias": "off" } },
  { files: ["packages/core/src/config/models.ts"], rules: { "no-restricted-syntax": "off" } },
);
