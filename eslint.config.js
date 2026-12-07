import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
	{ ignores: ["dist", "node_modules", ".claude", "fixtures/site"] },
	js.configs.recommended,
	...tseslint.configs.strictTypeChecked,
	...tseslint.configs.stylisticTypeChecked,
	{
		languageOptions: {
			globals: { ...globals.node },
			parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
		},
		rules: {
			"@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
			"@typescript-eslint/consistent-type-imports": "error",
		},
	},
	{
		// `KVAccess.get<T>` and `SettingsAccess.get<T>` let the caller name the stored type:
		// an in-memory fake can only return it by assertion.
		files: ["test/fakes.ts"],
		rules: { "@typescript-eslint/consistent-type-assertions": "off" },
	},
	{
		files: ["*.js"],
		...tseslint.configs.disableTypeChecked,
	},
);
