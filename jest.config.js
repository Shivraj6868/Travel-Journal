module.exports = {
  preset: 'jest-expo',
  testMatch: ['**/__tests__/**/*.test.ts?(x)'],
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@react-navigation/.*|react-native-maps|zustand))',
  ],
  collectCoverageFrom: [
    'src/utils/**/*.ts',
    'src/sync/**/*.ts',
    'src/db/**/*.ts',
    'src/domain/**/*.ts',
    'src/api/mockBackend.ts',
    'src/api/errors.ts',
    '!src/db/expoAdapter.ts',
  ],
  coverageThreshold: { global: { lines: 80, statements: 80, functions: 80, branches: 70 } },
};
