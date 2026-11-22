// Phase C0: ESLint is the lint step. It parses every file, so a syntax error fails
// lint, and it enforces no console.* in server code: all logging goes through
// src/utils/logger.js, which redacts secrets and masks phones.
export default [
    {
        ignores: ['node_modules/**', 'coverage/**'],
    },
    {
        files: ['**/*.js'],
        languageOptions: {
            ecmaVersion: 2024,
            sourceType: 'module',
        },
        rules: {
            'no-console': 'error',
        },
    },
    {
        // Browser files (offline.js, sw.js) have no server logger. They may use
        // console.warn, but only behind their DEBUG flag (off by default); anything
        // the user must know about is shown in the page instead.
        files: ['public/**/*.js'],
        languageOptions: { sourceType: 'script' },
        rules: {
            'no-console': 'off',
        },
    },
];
