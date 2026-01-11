import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadPluginConfig, getCodexMode, getBaseUrl, getApiKey } from '../lib/config.js';
import type { PluginConfig } from '../lib/types.js';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// Mock the fs module
vi.mock('node:fs', async () => {
	const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
	return {
		...actual,
		existsSync: vi.fn(),
		readFileSync: vi.fn(),
	};
});

describe('Plugin Configuration', () => {
	const mockExistsSync = vi.mocked(fs.existsSync);
	const mockReadFileSync = vi.mocked(fs.readFileSync);
	let originalCodexMode: string | undefined;
	let originalBaseUrl: string | undefined;
	let originalApiKey: string | undefined;

	beforeEach(() => {
		originalCodexMode = process.env.CODEX_MODE;
		originalBaseUrl = process.env.CODEX_BASE_URL;
		originalApiKey = process.env.CODEX_API_KEY;
		vi.clearAllMocks();
	});

	afterEach(() => {
		if (originalCodexMode === undefined) {
			delete process.env.CODEX_MODE;
		} else {
			process.env.CODEX_MODE = originalCodexMode;
		}
		if (originalBaseUrl === undefined) {
			delete process.env.CODEX_BASE_URL;
		} else {
			process.env.CODEX_BASE_URL = originalBaseUrl;
		}
		if (originalApiKey === undefined) {
			delete process.env.CODEX_API_KEY;
		} else {
			process.env.CODEX_API_KEY = originalApiKey;
		}
	});

	describe('loadPluginConfig', () => {
		it('should return default config when file does not exist', () => {
			mockExistsSync.mockReturnValue(false);

			const config = loadPluginConfig();

			expect(config).toEqual({ codexMode: true });
			expect(mockExistsSync).toHaveBeenCalledWith(
				path.join(os.homedir(), '.config', 'opencode', 'openai-codex-auth-config.json')
			);
		});

		it('should load config from file when it exists', () => {
			mockExistsSync.mockReturnValue(true);
			mockReadFileSync.mockReturnValue(JSON.stringify({ codexMode: false }));

			const config = loadPluginConfig();

			expect(config).toEqual({ codexMode: false });
		});

		it('should merge user config with defaults', () => {
			mockExistsSync.mockReturnValue(true);
			mockReadFileSync.mockReturnValue(JSON.stringify({}));

			const config = loadPluginConfig();

			expect(config).toEqual({ codexMode: true });
		});

		it('should handle invalid JSON gracefully', () => {
			mockExistsSync.mockReturnValue(true);
			mockReadFileSync.mockReturnValue('invalid json');

			const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
			const config = loadPluginConfig();

			expect(config).toEqual({ codexMode: true });
			expect(consoleSpy).toHaveBeenCalled();
			consoleSpy.mockRestore();
		});

		it('should handle file read errors gracefully', () => {
			mockExistsSync.mockReturnValue(true);
			mockReadFileSync.mockImplementation(() => {
				throw new Error('Permission denied');
			});

			const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
			const config = loadPluginConfig();

			expect(config).toEqual({ codexMode: true });
			expect(consoleSpy).toHaveBeenCalled();
			consoleSpy.mockRestore();
		});

		it('should load baseUrl from config file', () => {
			mockExistsSync.mockReturnValue(true);
			mockReadFileSync.mockReturnValue(JSON.stringify({
				baseUrl: 'https://my-server.com/v1'
			}));

			const config = loadPluginConfig();

			expect(config.baseUrl).toBe('https://my-server.com/v1');
		});

		it('should load apiKey from config file', () => {
			mockExistsSync.mockReturnValue(true);
			mockReadFileSync.mockReturnValue(JSON.stringify({
				apiKey: 'sk-my-custom-key'
			}));

			const config = loadPluginConfig();

			expect(config.apiKey).toBe('sk-my-custom-key');
		});

		it('should load all config fields together', () => {
			mockExistsSync.mockReturnValue(true);
			mockReadFileSync.mockReturnValue(JSON.stringify({
				codexMode: false,
				baseUrl: 'https://custom-api.com',
				apiKey: 'sk-test-123'
			}));

			const config = loadPluginConfig();

			expect(config.codexMode).toBe(false);
			expect(config.baseUrl).toBe('https://custom-api.com');
			expect(config.apiKey).toBe('sk-test-123');
		});
	});

	describe('getCodexMode', () => {
		it('should return true by default', () => {
			delete process.env.CODEX_MODE;
			const config: PluginConfig = {};

			const result = getCodexMode(config);

			expect(result).toBe(true);
		});

		it('should use config value when env var not set', () => {
			delete process.env.CODEX_MODE;
			const config: PluginConfig = { codexMode: false };

			const result = getCodexMode(config);

			expect(result).toBe(false);
		});

		it('should prioritize env var CODEX_MODE=1 over config', () => {
			process.env.CODEX_MODE = '1';
			const config: PluginConfig = { codexMode: false };

			const result = getCodexMode(config);

			expect(result).toBe(true);
		});

		it('should prioritize env var CODEX_MODE=0 over config', () => {
			process.env.CODEX_MODE = '0';
			const config: PluginConfig = { codexMode: true };

			const result = getCodexMode(config);

			expect(result).toBe(false);
		});

		it('should handle env var with any value other than "1" as false', () => {
			process.env.CODEX_MODE = 'false';
			const config: PluginConfig = { codexMode: true };

			const result = getCodexMode(config);

			expect(result).toBe(false);
		});

		it('should use config codexMode=true when explicitly set', () => {
			delete process.env.CODEX_MODE;
			const config: PluginConfig = { codexMode: true };

			const result = getCodexMode(config);

			expect(result).toBe(true);
		});
	});

	describe('Priority order', () => {
		it('should follow priority: env var > config file > default', () => {
			// Test 1: env var overrides config
			process.env.CODEX_MODE = '0';
			expect(getCodexMode({ codexMode: true })).toBe(false);

			// Test 2: config overrides default
			delete process.env.CODEX_MODE;
			expect(getCodexMode({ codexMode: false })).toBe(false);

			// Test 3: default when neither set
			expect(getCodexMode({})).toBe(true);
		});
	});

	describe('getBaseUrl', () => {
		it('should return undefined when not configured', () => {
			delete process.env.CODEX_BASE_URL;
			const config: PluginConfig = {};

			const result = getBaseUrl(config);

			expect(result).toBeUndefined();
		});

		it('should return config value when env var not set', () => {
			delete process.env.CODEX_BASE_URL;
			const config: PluginConfig = { baseUrl: 'https://config-url.com' };

			const result = getBaseUrl(config);

			expect(result).toBe('https://config-url.com');
		});

		it('should prioritize env var over config', () => {
			process.env.CODEX_BASE_URL = 'https://env-url.com';
			const config: PluginConfig = { baseUrl: 'https://config-url.com' };

			const result = getBaseUrl(config);

			expect(result).toBe('https://env-url.com');
		});
	});

	describe('getApiKey', () => {
		it('should return undefined when not configured', () => {
			delete process.env.CODEX_API_KEY;
			const config: PluginConfig = {};

			const result = getApiKey(config);

			expect(result).toBeUndefined();
		});

		it('should return config value when env var not set', () => {
			delete process.env.CODEX_API_KEY;
			const config: PluginConfig = { apiKey: 'sk-config-key' };

			const result = getApiKey(config);

			expect(result).toBe('sk-config-key');
		});

		it('should prioritize env var over config', () => {
			process.env.CODEX_API_KEY = 'sk-env-key';
			const config: PluginConfig = { apiKey: 'sk-config-key' };

			const result = getApiKey(config);

			expect(result).toBe('sk-env-key');
		});
	});
});
