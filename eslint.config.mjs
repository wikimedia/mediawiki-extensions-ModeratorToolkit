import { defineConfig, globalIgnores } from 'eslint/config';
import { FlatCompat } from '@eslint/eslintrc';
import js from '@eslint/js';

const compat = new FlatCompat( {
	recommendedConfig: js.configs.recommended,
	allConfig: js.configs.all
} );

export default defineConfig( [
	globalIgnores( [ 'coverage/', 'resources/lib/', 'vendor/' ] ),
	{
		extends: compat.extends(
			'wikimedia/client/common',
			'wikimedia/language/es2018',
			'wikimedia/mediawiki/common'
		)
	},
	{
		files: [ '**/*.mjs' ],
		languageOptions: {
			sourceType: 'module'
		}
	},
	{
		// Vitest specs run in Node, not in a browser, so the ES2018 ceiling that
		// the shipped code must respect does not apply. They need ES2020 for
		// dynamic import(), which a spec uses to get a fresh copy of a module.
		files: [ 'tests/vitest/**/*.mjs' ],
		languageOptions: {
			ecmaVersion: 2020
		},
		rules: {
			'es-x/no-dynamic-import': 'off'
		}
	},
	{
		files: [ '**/*.vue' ],
		extends: compat.extends(
			'wikimedia/vue3/common',
			'wikimedia/language/es2018',
			'wikimedia/mediawiki/common'
		),
		rules: {
			'vue/no-undef-components': [ 'error', {
				ignorePatterns: [ '^router-.+$' ]
			} ]
		}
	},
	{
		// Parse TypeScript-style JSDoc types (e.g. import('./x.js').Foo), so
		// shared typedefs can live in one file and be referenced by import.
		// Must come after the wikimedia presets, which default to 'jsdoc' mode.
		settings: { jsdoc: { mode: 'typescript' } }
	}
] );
