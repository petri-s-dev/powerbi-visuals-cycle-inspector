import powerbiVisualsConfigs from "eslint-plugin-powerbi-visuals";

export default [
  powerbiVisualsConfigs.configs.recommended,
  {
    files: ["test/**/*.ts"],
    languageOptions: {
      parserOptions: {
        project: "./tsconfig.test.json",
      },
    },
  },
  {
    ignores: [
      "node_modules/**",
      "dist/**",
      ".vscode/**",
      ".tmp/**",
      "scripts/**",
      "jest.config.js",
    ],
  },
];
