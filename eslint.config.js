import parser from "@typescript-eslint/parser";

const productionImports = [
  {
    group: ["**/test/**", "**/*.test.ts"],
    message: "Keep test helpers out of production code.",
  },
  {
    group: ["**/mod/**"],
    message: "Use the panel protocol to communicate with Desktop.",
  },
];
const directive = /^\s*(@ts-|eslint-|prettier-ignore)/;
const noComments = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      comment:
        "Remove this comment. Record a decision in docs/adr/. See ADR 0048.",
    },
  },
  create: (context) => ({
    Program() {
      for (const node of context.sourceCode.getAllComments())
        if (node.type !== "Shebang" && !directive.test(node.value))
          context.report({ loc: node.loc, messageId: "comment" });
    },
  }),
};
export default [
  { ignores: ["mod/check.js"] },
  {
    files: ["**/*.{js,mjs,ts}"],
    plugins: { local: { rules: { "no-comments": noComments } } },
    rules: {
      "local/no-comments": "error",
      "no-debugger": "error",
      "no-duplicate-imports": ["error", { allowSeparateTypeImports: true }],
      "no-fallthrough": "error",
      "no-unreachable": "error",
      "no-constant-binary-expression": "error",
      "no-async-promise-executor": "error",
      "no-unsafe-finally": "error",
    },
  },
  { files: ["**/*.ts"], languageOptions: { parser } },
  {
    files: ["mod/**/*.js"],
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["error", { args: "none" }],
      "no-restricted-imports": [
        "error",
        { patterns: ["node:*", "**/src/**", "**/test/**"] },
      ],
    },
  },
  {
    files: ["src/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: productionImports }],
    },
  },
  {
    files: ["src/{delivery,machine,projects,runtime,storage}/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            ...productionImports,
            {
              group: ["**/panel/**"],
              message: "Keep core operations independent of the panel.",
            },
          ],
        },
      ],
    },
  },
];
