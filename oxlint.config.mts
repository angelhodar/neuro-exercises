import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import next from "ultracite/oxlint/next";
import react from "ultracite/oxlint/react";

export default defineConfig({
  env: core.env,
  extends: [core, react, next],
  ignorePatterns: core.ignorePatterns,
  options: { typeAware: true },
  rules: {
    // Biome exempted React namespace imports, which the UI primitives use.
    "import/no-namespace": ["error", { ignore: ["react"] }],
    // The compiler handles mixed imports; require type modifiers, but allow
    // both inline specifiers and standalone type imports.
    "import/consistent-type-specifier-style": "off",
    "jsx-a11y/label-has-associated-control": [
      "error",
      {
        controlComponents: ["Input", "Select", "Textarea", "Checkbox", "Radio"],
        depth: 3,
        labelComponents: [],
      },
    ],
    // Use the standard Hooks rule; the compiler variant also flags intentional
    // reset dependencies in exercises.
    "react/exhaustive-effect-dependencies": "off",
    // Adding Unicode flags can change which strings existing expressions match.
    "require-unicode-regexp": "off",
    // Reports limitations of the lint compiler, including try/finally support.
    "react/todo": "off",
    "typescript/no-floating-promises": [
      "error",
      {
        // Node's runner owns failures from registered top-level tests.
        allowForKnownSafeCalls: [
          { from: "package", name: "test", package: "node:test" },
        ],
      },
    ],
    // Existing UI callbacks accept asynchronous handlers.
    "typescript/no-misused-promises": [
      "error",
      {
        checksVoidReturn: {
          attributes: false,
          properties: false,
          variables: false,
        },
      },
    ],
    // Keep the complexity check without splitting the chat flow or chart render.
    complexity: ["error", 25],

    // Allow declarations, local handlers, and named Node imports.
    "func-style": "off",
    "no-use-before-define": ["error", { functions: false }],
    "react/jsx-handler-names": "off",
    "unicorn/import-style": "off",

    // Keep callback APIs and explicit promise bridges readable. Returning an
    // existing promise or forwarding a setter does not require another wrapper.
    "promise/avoid-new": "off",
    "promise/prefer-await-to-callbacks": "off",
    "typescript/consistent-return": "off",
    "typescript/no-confusing-void-expression": "off",
    "typescript/promise-function-async": "off",
    "typescript/strict-void-return": "off",
    "unicorn/no-await-expression-member": "off",

    // Empty strings and zero sometimes trigger defaults; parsing an integer
    // from a form value is different from coercing the whole value.
    "typescript/prefer-nullish-coalescing": "off",
    "typescript/strict-boolean-expressions": "off",
    "unicorn/prefer-number-coercion": "off",

    // Context memoization is a performance decision for each provider.
    "react/jsx-no-constructed-context-values": "off",

    // Follow-up refactors: exercise render/reset timing, dependency API
    // migrations, and assertions at dynamic data and module boundaries.
    "react/purity": "off",
    "react/refs": "off",
    "react/set-state-in-effect": "off",
    "typescript/no-deprecated": "off",
    "typescript/no-unsafe-type-assertion": "off",
  },
});
