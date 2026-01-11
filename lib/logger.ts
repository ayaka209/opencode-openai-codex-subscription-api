import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { PLUGIN_NAME } from "./constants.js";

// Logging configuration
export const LOGGING_ENABLED = process.env.ENABLE_PLUGIN_REQUEST_LOGGING === "1";
export const DEBUG_ENABLED = process.env.DEBUG_CODEX_PLUGIN === "1" || LOGGING_ENABLED;
const LOG_DIR = join(homedir(), ".config", "opencode", "logs", "codex-plugin");

let requestCounter = 0;

// Store client reference for logging via opencode API
let opencodeClient: any = null;

/**
 * Set the opencode client for logging
 */
export function setLoggerClient(client: any): void {
	opencodeClient = client;
}

/**
 * Log via opencode API if available
 */
async function logToOpencode(level: "debug" | "info" | "error" | "warn", message: string, extra?: Record<string, unknown>): Promise<void> {
	if (opencodeClient?.log?.post) {
		try {
			await opencodeClient.log.post({
				body: {
					service: PLUGIN_NAME,
					level,
					message,
					extra,
				},
			});
		} catch {
			// Silently fail if logging fails
		}
	}
}

/**
 * Log request data to file (only when LOGGING_ENABLED is true)
 * @param stage - The stage of the request (e.g., "before-transform", "after-transform")
 * @param data - The data to log
 */
export function logRequest(stage: string, data: Record<string, unknown>): void {
	// Only log if explicitly enabled via environment variable
	if (!LOGGING_ENABLED) return;

	// Ensure log directory exists on first log
	if (!existsSync(LOG_DIR)) {
		mkdirSync(LOG_DIR, { recursive: true });
	}

	const timestamp = new Date().toISOString();
	const requestId = ++requestCounter;
	const filename = join(LOG_DIR, `request-${requestId}-${stage}.json`);

	try {
		writeFileSync(
			filename,
			JSON.stringify(
				{
					timestamp,
					requestId,
					stage,
					...data,
				},
				null,
				2,
			),
			"utf8",
		);
		logToOpencode("debug", `Logged ${stage} to ${filename}`);
	} catch (e) {
		const error = e as Error;
		logToOpencode("error", `Failed to write log: ${error.message}`);
	}
}

/**
 * Log debug information (only when DEBUG_ENABLED is true)
 * @param message - Debug message
 * @param data - Optional data to log
 */
export function logDebug(message: string, data?: unknown): void {
	if (!DEBUG_ENABLED) return;
	logToOpencode("debug", message, data ? { data } : undefined);
}

/**
 * Log info message
 * @param message - Info message
 * @param data - Optional data to log
 */
export function logInfo(message: string, data?: unknown): void {
	logToOpencode("info", message, data ? { data } : undefined);
}

/**
 * Log warning (always enabled for important issues)
 * @param message - Warning message
 * @param data - Optional data to log
 */
export function logWarn(message: string, data?: unknown): void {
	if (!DEBUG_ENABLED && !LOGGING_ENABLED) return;
	logToOpencode("warn", message, data ? { data } : undefined);
}

/**
 * Log error
 * @param message - Error message
 * @param data - Optional data to log
 */
export function logError(message: string, data?: unknown): void {
	logToOpencode("error", message, data ? { data } : undefined);
}
