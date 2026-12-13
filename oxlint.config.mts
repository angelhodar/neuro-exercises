import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import next from "ultracite/oxlint/next";
import react from "ultracite/oxlint/react";

export default defineConfig({
  env: core.env,
  extends: [core, react, next],
  ignorePatterns: core.ignorePatterns,
  options: { typeAware: true },
  overrides: [
    {
      // CLI entry points attach a rejection handler to their top-level task.
      files: ["scripts/*.ts"],
      rules: { "promise/prefer-await-to-callbacks": "off" },
    },
    {
      // Test doubles replace SDK and database methods or supply malformed inputs.
      files: [
        "tests/integration/auth/accounts.test.ts",
        "tests/integration/sandbox/workspace-recovery.test.ts",
        "tests/support/integration/auth.ts",
        "tests/support/integration/server.ts",
        "tests/support/integration/sandbox.ts",
        "tests/support/generation-lifecycle.ts",
      ],
      rules: { "typescript/no-unsafe-type-assertion": "off" },
    },
  ],
  rules: {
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
        },
      },
    ],
    // Allow declarations and local handlers.
    "func-style": "off",
    "no-use-before-define": ["error", { functions: false }],
    "react/jsx-handler-names": "off",

    // Returning an existing promise or forwarding a setter does not require
    // another wrapper.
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
  },
});
