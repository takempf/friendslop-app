import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import { defineConfig, globalIgnores } from "eslint/config";

const clockMessage =
  "Use networkTime() for shared timestamps or simulation time for gameplay. Wall clocks can jump.";

const wallTime = {
  selector:
    "MemberExpression[object.name='Date']:matches([property.name='now'], [property.value='now'])",
  message: clockMessage,
};
const currentDate = "NewExpression[callee.name='Date'][arguments.length=0]";

export default defineConfig([
  globalIgnores(["dist"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },
  {
    files: ["src/**/*.{ts,tsx,js,jsx}"],
    ignores: ["src/**/*.{test,spec}.{ts,tsx,js,jsx}", "src/**/__tests__/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        wallTime,
        { selector: currentDate, message: clockMessage },
      ],
    },
  },
  {
    // Only the exported report's recordedAt field is a calendar timestamp.
    files: ["src/app/Diagnostics.tsx", "src/benchmark/report.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        wallTime,
        {
          selector:
            currentDate + ":not(Property[key.name='recordedAt'] NewExpression)",
          message: clockMessage,
        },
      ],
    },
  },
]);
