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
import type { Auth, ProviderConfig } from "@opencode-ai/sdk";
import { getCodexMode, getBaseUrl, getApiKey, loadPluginConfig } from "./lib/config.js";
import {
	AUTH_LABELS,
	CODEX_BASE_URL,
	DUMMY_API_KEY,
	LOG_STAGES,
	PROVIDER_ID,
} from "./lib/constants.js";
import { logRequest, logInfo, logDebug, logError, setLoggerClient } from "./lib/logger.js";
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
 * OpenAI /v1/models 响应类型
 */
interface OpenAIModel {
	id: string;
	object: string;
	created?: number;
	owned_by?: string;
}

interface OpenAIModelsResponse {
	object: string;
	data: OpenAIModel[];
}

/**
 * 从 OpenAI 兼容 API 拉取模型列表
 */
async function fetchModelsFromAPI(baseUrl: string, apiKey: string): Promise<OpenAIModel[]> {
	try {
		const url = `${baseUrl.replace(/\/$/, '')}/v1/models`;
		logDebug(`Fetching models from: ${url}`);
		
		const response = await fetch(url, {
			method: 'GET',
			headers: {
				'Authorization': `Bearer ${apiKey}`,
				'Content-Type': 'application/json',
			},
		});
		
		if (!response.ok) {
			logError(`Failed to fetch models: ${response.status} ${response.statusText}`);
			return [];
		}
		
		const data = await response.json() as OpenAIModelsResponse;
		logInfo(`Fetched ${data.data?.length || 0} models from API`);
		return data.data || [];
	} catch (error) {
		logError(`Error fetching models: ${error instanceof Error ? error.message : String(error)}`);
		return [];
	}
}

/**
 * 将 OpenAI 模型转换为 opencode 配置格式
 */
function convertModelsToConfig(models: OpenAIModel[]): NonNullable<ProviderConfig['models']> {
	const result: NonNullable<ProviderConfig['models']> = {};
	
	for (const model of models) {
		result[model.id] = {
			name: model.id,
			limit: {
				context: 128000, // 默认 context limit
				output: 16384,   // 默认 output limit
			},
			modalities: {
				input: ['text'],
				output: ['text'],
			},
		};
	}
	
	return result;
}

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
	// 设置 logger client 以使用 opencode 的日志系统
	setLoggerClient(client);
	logInfo("Plugin initialized");
	
	// 加载配置
	const pluginConfig = loadPluginConfig();
	const customApiKey = getApiKey(pluginConfig);
	const customBaseUrl = getBaseUrl(pluginConfig);
	
	// 如果有配置 API key 和 baseUrl，尝试拉取模型列表
	if (customApiKey && customBaseUrl) {
		logInfo("Fetching models from custom API...");
		const models = await fetchModelsFromAPI(customBaseUrl, customApiKey);
		
		if (models.length > 0) {
			const modelsConfig = convertModelsToConfig(models);
			
			try {
				// 获取当前配置
				const currentConfig = await client.config.get();
				const currentProvider = currentConfig.data?.provider?.[PROVIDER_ID] || {};
				const currentModels = currentProvider.models || {};
				
				// 合并模型配置（保留用户已有配置）
				const mergedModels = { ...modelsConfig, ...currentModels };
				
				// 更新配置
				await client.config.update({
					body: {
						provider: {
							[PROVIDER_ID]: {
								...currentProvider,
								models: mergedModels,
							},
						},
					},
				});
				
				logInfo(`Registered ${Object.keys(modelsConfig).length} models from API`);
			} catch (error) {
				logError(`Failed to update config: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
	}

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
					logInfo("Using config API key mode");
					logInfo(`Base URL: ${customBaseUrl || CODEX_BASE_URL}`);
					logDebug("Config file: ~/.config/opencode/openai-codex-auth-config.json");
				} else if (auth.type === "api" && auth.key) {
					// User-entered API key mode (via opencode auth)
					accessToken = auth.key;
					logInfo("Using user-entered API key mode");
					logInfo(`Base URL: ${customBaseUrl || CODEX_BASE_URL}`);
				} else {
					// No valid auth
					logInfo("No valid API key found, skipping plugin");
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
							logDebug(`Model: ${originalModel} -> ${transformedModel}`);
						}
						logDebug(`Request: ${transformedModel} -> ${url}`);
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
