/**
 * OpenAI Custom API Plugin for opencode
 *
 * This plugin allows using custom API endpoints with opencode.
 * Configure via environment variables or config file:
 * - CODEX_BASE_URL / baseUrl: Custom API base URL
 * - CODEX_API_KEY / apiKey: API key for authentication
 *
 * @license MIT
 * @repository https://github.com/numman-ali/opencode-openai-codex-auth
 */

import type { Plugin, PluginInput } from "@opencode-ai/plugin";
import type { Auth } from "@opencode-ai/sdk";
import { getCodexMode, getBaseUrl, getApiKey, loadPluginConfig } from "./lib/config.js";
import {
	AUTH_LABELS,
	CODEX_BASE_URL,
	DUMMY_API_KEY,
	LOG_STAGES,
	PLUGIN_NAME,
	PROVIDER_ID,
} from "./lib/constants.js";
import { logRequest } from "./lib/logger.js";
import {
	createCodexHeaders,
	extractRequestUrl,
	handleErrorResponse,
	handleSuccessResponse,
	rewriteUrlForCodex,
	transformRequestForCodex,
} from "./lib/request/fetch-helpers.js";
import type { UserConfig } from "./lib/types.js";

/**
 * OpenAI Custom API plugin for opencode
 *
 * This plugin enables opencode to use custom OpenAI-compatible API endpoints.
 *
 * @example
 * ```json
 * {
 *   "plugin": ["@ayaka209/opencode-openai-codex-auth"],
 *   "model": "openai/gpt-4"
 * }
 * ```
 */
export const OpenAIAuthPlugin: Plugin = async ({ client }: PluginInput) => {
	console.log(`[${PLUGIN_NAME}] Plugin initialized`);

	return {
		auth: {
			provider: PROVIDER_ID,
			/**
			 * Loader function that configures API key authentication and request handling
			 *
			 * @param getAuth - Function to retrieve current auth state
			 * @param provider - Provider configuration from opencode.json
			 * @returns SDK configuration object
			 */
			async loader(getAuth: () => Promise<Auth>, provider: unknown) {
				// Load plugin configuration
				const pluginConfig = loadPluginConfig();
				const customApiKey = getApiKey(pluginConfig);
				const customBaseUrl = getBaseUrl(pluginConfig);
				const codexMode = getCodexMode(pluginConfig);

				// Extract user configuration (global + per-model options)
				const providerConfig = provider as
					| { options?: Record<string, unknown>; models?: UserConfig["models"] }
					| undefined;
				const userConfig: UserConfig = {
					global: providerConfig?.options || {},
					models: providerConfig?.models || {},
				};

				// Determine auth mode: config API key > user-entered API key
				let accessToken: string;
				const auth = await getAuth();

				if (customApiKey) {
					// Config/env API key mode
					accessToken = customApiKey;
					console.log(`[${PLUGIN_NAME}] Using config API key mode`);
					console.log(`[${PLUGIN_NAME}] Base URL: ${customBaseUrl || CODEX_BASE_URL}`);
					console.log(`[${PLUGIN_NAME}] Config file: ~/.config/opencode/openai-codex-auth-config.json`);
				} else if (auth.type === "api" && auth.key) {
					// User-entered API key mode (via opencode auth)
					accessToken = auth.key;
					console.log(`[${PLUGIN_NAME}] Using user-entered API key mode`);
					console.log(`[${PLUGIN_NAME}] Base URL: ${customBaseUrl || CODEX_BASE_URL}`);
				} else {
					// No valid auth
					console.log(`[${PLUGIN_NAME}] No valid API key found, skipping plugin`);
					return {};
				}

				// Determine base URL and API key
				const effectiveBaseUrl = customBaseUrl || CODEX_BASE_URL;
				const effectiveApiKey = customApiKey || (auth.type === "api" ? auth.key : DUMMY_API_KEY);

				// Return SDK configuration
				return {
					apiKey: effectiveApiKey,
					baseURL: effectiveBaseUrl,
					/**
					 * Custom fetch implementation for API requests
					 *
					 * Handles:
					 * - URL rewriting
					 * - Request body transformation
					 * - Header injection
					 * - SSE to JSON conversion for non-streaming requests
					 * - Error handling and logging
					 *
					 * @param input - Request URL or Request object
					 * @param init - Request options
					 * @returns Response from API
					 */
					async fetch(
						input: Request | string | URL,
						init?: RequestInit,
					): Promise<Response> {
						// Step 1: Extract URL (only rewrite for Codex backend, not custom URLs)
						const originalUrl = extractRequestUrl(input);
						const url = customBaseUrl ? originalUrl : rewriteUrlForCodex(originalUrl);

						// Step 2: Transform request body
						const originalBody = init?.body ? JSON.parse(init.body as string) : {};
						const isStreaming = originalBody.stream === true;

						const transformation = await transformRequestForCodex(
							init,
							url,
							userConfig,
							codexMode,
						);
						const requestInit = transformation?.updatedInit ?? init;

						// Step 3: Create headers with auth info
						const headers = createCodexHeaders(
							requestInit,
							"api-key-mode",
							accessToken,
							{
								model: transformation?.body.model,
								promptCacheKey: (transformation?.body as any)?.prompt_cache_key,
							},
						);

						// Step 4: Make request
						const originalModel = originalBody.model || 'unknown';
						const transformedModel = transformation?.body?.model || originalModel;
						if (originalModel !== transformedModel) {
							console.log(`[${PLUGIN_NAME}] Model: ${originalModel} -> ${transformedModel}`);
						}
						console.log(`[${PLUGIN_NAME}] Request: ${transformedModel} -> ${url}`);
						const response = await fetch(url, {
							...requestInit,
							headers,
						});

						// Step 5: Log response
						logRequest(LOG_STAGES.RESPONSE, {
							status: response.status,
							ok: response.ok,
							statusText: response.statusText,
							headers: Object.fromEntries(response.headers.entries()),
						});

						// Step 6: Handle error or success response
						if (!response.ok) {
							return await handleErrorResponse(response);
						}

						return await handleSuccessResponse(response, isStreaming);
					},
				};
			},
			methods: [
				{
					label: AUTH_LABELS.API_KEY,
					type: "api" as const,
				},
			],
		},
	};
};

export default OpenAIAuthPlugin;
