module.exports = {
  testEnvironment: "node",
  verbose: true,
  moduleNameMapper: {
    "^dotenv-defaults$": "<rootDir>/__mocks__/dotenv-defaults.js",
  },
  // Coverage is collected on every run so CI fails if it drops.
  collectCoverage: true,
  collectCoverageFrom: ["*.js", "!jest.config.js"],
  coverageReporters: ["text-summary"],
  coverageThreshold: {
    global: { statements: 90, branches: 90, functions: 90, lines: 90 },
  },
};
