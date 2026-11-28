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
      // Existing fire-and-forget UI calls and Node test registrations.
      files: [
        "app/dashboard/exercises/*/{chat,generation-history,preview-iframe}.tsx",
        "app/dashboard/links/{copy-link-button,create-link-button}.tsx",
        "app/dashboard/media/media-grid.tsx",
        "app/dashboard/templates/create/configure-exercise-button.tsx",
        "components/exercises/exercise-audio-button.tsx",
        "hooks/{use-exercise-execution,use-sandbox}.tsx",
        "tests/{integration,unit}/**/*.test.ts",
      ],
      rules: { "typescript/no-floating-promises": "off" },
    },
    {
      // The Playwright fixture callback named `use` is not a React hook.
      files: ["tests/support/fixtures.ts"],
      rules: { "react/rules-of-hooks": "off" },
    },
    {
      // The question-reset effect intentionally suppresses the Hooks diagnostic.
      files: ["app/exercises/word-matching/word-matching.exercise.tsx"],
      rules: { "react/rule-suppression": "off" },
    },
    {
      // These adapters pass data through existing loosely typed APIs.
      files: [
        "app/exercises/{syllables,word-matching}/*.config.tsx",
        "components/ui/chart.tsx",
      ],
      rules: {
        "typescript/no-unsafe-argument": "off",
        "typescript/no-unsafe-call": "off",
      },
    },
    {
      files: [
        "components/multiselect-tags.tsx",
        "lib/media/serper.ts",
        "tests/e2e/authoring.spec.ts",
      ],
      rules: { "typescript/no-unsafe-return": "off" },
    },
  ],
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
    // Migration baseline: enable these in batches as their existing findings
    // are addressed. The other rules in the Ultracite presets are active.
    "arrow-body-style": "off",
    complexity: "off",
    "func-style": "off",
    "no-inline-comments": "off",
    "no-param-reassign": "off",
    "no-promise-executor-return": "off",
    "no-unmodified-loop-condition": "off",
    "no-use-before-define": ["error", { functions: false, variables: false }],
    "promise/always-return": "off",
    "promise/avoid-new": "off",
    "promise/catch-or-return": "off",
    "promise/no-return-wrap": "off",
    "promise/prefer-await-to-callbacks": "off",
    "react/button-has-type": "off",
    "react/hook-use-state": "off",
    "react/jsx-curly-brace-presence": "off",
    "react/jsx-handler-names": "off",
    "react/jsx-no-constructed-context-values": "off",
    "react/no-clone-element": "off",
    "react/no-object-type-as-default-prop": "off",
    "react/no-react-children": "off",
    "react/no-unescaped-entities": "off",
    "react/no-unstable-nested-components": "off",
    "react/purity": "off",
    "react/refs": "off",
    "react/set-state-in-effect": "off",
    "require-await": "off",
    "typescript/array-type": "off",
    "typescript/consistent-indexed-object-style": "off",
    "typescript/consistent-return": "off",
    "typescript/no-base-to-string": "off",
    "typescript/no-confusing-void-expression": "off",
    "typescript/no-deprecated": "off",
    "typescript/no-dynamic-delete": "off",
    "typescript/no-unnecessary-template-expression": "off",
    "typescript/no-unnecessary-type-assertion": "off",
    "typescript/no-unnecessary-type-conversion": "off",
    "typescript/no-unsafe-assignment": "off",
    "typescript/no-unsafe-member-access": "off",
    "typescript/no-unsafe-type-assertion": "off",
    "typescript/non-nullable-type-assertion-style": "off",
    "typescript/prefer-nullish-coalescing": "off",
    "typescript/promise-function-async": "off",
    "typescript/restrict-template-expressions": "off",
    "typescript/return-await": "off",
    "typescript/strict-boolean-expressions": "off",
    "typescript/strict-void-return": "off",
    "typescript/use-unknown-in-catch-callback-variable": "off",
    "unicorn/catch-error-name": "off",
    "unicorn/consistent-existence-index-check": "off",
    "unicorn/consistent-function-scoping": "off",
    "unicorn/import-style": "off",
    "unicorn/no-array-reduce": "off",
    "unicorn/no-array-reverse": "off",
    "unicorn/no-array-sort": "off",
    "unicorn/no-await-expression-member": "off",
    "unicorn/no-new-array": "off",
    "unicorn/no-object-as-default-parameter": "off",
    "unicorn/no-useless-undefined": "off",
    "unicorn/prefer-add-event-listener": "off",
    "unicorn/prefer-array-find": "off",
    "unicorn/prefer-export-from": "off",
    "unicorn/prefer-native-coercion-functions": "off",
    "unicorn/prefer-number-coercion": "off",
    "unicorn/prefer-set-has": "off",
    "unicorn/prefer-single-call": "off",
    "unicorn/prefer-spread": "off",
    "unicorn/prefer-string-replace-all": "off",
    "unicorn/prefer-structured-clone": "off",
    "unicorn/prefer-type-error": "off",
    "unicorn/switch-case-braces": "off",
    "unicorn/text-encoding-identifier-case": "off",
  },
});
