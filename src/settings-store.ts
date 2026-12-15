/** Persistent plugin settings stored in <plugin>/data/settings.json. */
import fs from "node:fs";
import path from "node:path";
import {
	clampPort,
	DEFAULT_LAN_HTTPS_SETTINGS,
	parseExtraHosts,
	sanitizeBindAddress,
	type LanHttpsSettings,
} from "./shared.ts";

export function sanitizeSettings(raw: unknown): LanHttpsSettings {
	const rec = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
	return {
		port: clampPort(rec.port) ?? DEFAULT_LAN_HTTPS_SETTINGS.port,
		bindAddress: sanitizeBindAddress(rec.bindAddress),
		extraHosts: parseExtraHosts(rec.extraHosts),
		buildCorePlugins: typeof rec.buildCorePlugins === "boolean"
			? rec.buildCorePlugins
			: DEFAULT_LAN_HTTPS_SETTINGS.buildCorePlugins,
		acknowledgedRisks: typeof rec.acknowledgedRisks === "boolean"
			? rec.acknowledgedRisks
			: DEFAULT_LAN_HTTPS_SETTINGS.acknowledgedRisks,
	};
}

export function createSettingsStore(dataDirectory: string) {
	const filePath = path.join(dataDirectory, "settings.json");

	function read(): LanHttpsSettings {
		try {
			const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
			return sanitizeSettings(raw);
		} catch {
			return { ...DEFAULT_LAN_HTTPS_SETTINGS, extraHosts: [] };
		}
	}

	function patch(input: unknown): LanHttpsSettings {
		const current = read();
		const incoming = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
		const next = sanitizeSettings({ ...current, ...incoming });
		fs.mkdirSync(dataDirectory, { recursive: true });
		const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
		fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
		fs.renameSync(tmp, filePath);
		return next;
	}

	return { read, patch, filePath };
}
