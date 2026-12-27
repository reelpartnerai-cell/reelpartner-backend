/** Unit tests (no database required). */
module.exports = {
  rootDir: '.',
  moduleFileExtensions: ['js', 'json', 'ts'],
  testRegex: 'src/.*\.spec\.ts$',
  transform: { '^.+\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json', diagnostics: true }] },
  testEnvironment: 'node',
  collectCoverageFrom: ['src/**/*.ts'],
};
