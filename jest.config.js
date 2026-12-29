/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  roots: ["<rootDir>/test"],
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        tsconfig: "tsconfig.test.json",
      },
    ],
    "^.+\\.jsx?$": [
      "ts-jest",
      {
        tsconfig: {
          allowJs: true,
          module: "commonjs",
          target: "es2022",
          esModuleInterop: true,
        },
        diagnostics: false,
      },
    ],
  },
  // powerbi-visuals-utils-formattingmodel ships ESM that must be compiled for Jest's CJS runtime.
  transformIgnorePatterns: ["/node_modules/(?!powerbi-visuals-utils-formattingmodel/)"],
};
