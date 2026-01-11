import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import type { PluginConfig } from "./types.js";

// Windows: ~/.config/opencode/, Unix: ~/.config/opencode/
const CONFIG_PATH = join(homedir(), ".config", "opencode", "openai-codex-auth-config.json");

/**
 * Default plugin configuration
 * CODEX_MODE is enabled by default for better Codex CLI parity
 */
const DEFAULT_CONFIG: PluginConfig = {
	codexMode: true,
};

/**
 * Load plugin configuration from ~/.opencode/openai-codex-auth-config.json
 * Falls back to defaults if file doesn't exist or is invalid
 *
 * @returns Plugin configuration
 */
export function loadPluginConfig(): PluginConfig {
	try {
		if (!existsSync(CONFIG_PATH)) {
			return DEFAULT_CONFIG;
		}

		const fileContent = readFileSync(CONFIG_PATH, "utf-8");
		const userConfig = JSON.parse(fileContent) as Partial<PluginConfig>;

		// Merge with defaults
		return {
			...DEFAULT_CONFIG,
			...userConfig,
		};
	} catch (error) {
		console.warn(
			`[openai-codex-plugin] Failed to load config from ${CONFIG_PATH}:`,
			(error as Error).message
		);
		return DEFAULT_CONFIG;
	}
}

/**
 * Get the effective CODEX_MODE setting
 * Priority: environment variable > config file > default (true)
 *
 * @param pluginConfig - Plugin configuration from file
 * @returns True if CODEX_MODE should be enabled
 */
export function getCodexMode(pluginConfig: PluginConfig): boolean {
	// Environment variable takes precedence
	if (process.env.CODEX_MODE !== undefined) {
		return process.env.CODEX_MODE === "1";
	}

	// Use config setting (defaults to true)
	return pluginConfig.codexMode ?? true;
}

/**
 * Get the effective base URL
 * Priority: environment variable > config file > undefined
 *
 * @param pluginConfig - Plugin configuration from file
 * @returns Base URL or undefined
 */
export function getBaseUrl(pluginConfig: PluginConfig): string | undefined {
	// Environment variable takes precedence
	if (process.env.CODEX_BASE_URL) {
		return process.env.CODEX_BASE_URL;
	}
	return pluginConfig.baseUrl;
}

/**
 * Get the effective API key
 * Priority: environment variable > config file > undefined
 *
 * @param pluginConfig - Plugin configuration from file
 * @returns API key or undefined
 */
export function getApiKey(pluginConfig: PluginConfig): string | undefined {
	// Environment variable takes precedence
	if (process.env.CODEX_API_KEY) {
		return process.env.CODEX_API_KEY;
	}
	return pluginConfig.apiKey;
}