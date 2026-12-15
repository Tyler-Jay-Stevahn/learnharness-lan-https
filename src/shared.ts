/** Pure, browser- and Node-safe LAN HTTPS types and validation helpers. */

export const DEFAULT_HTTPS_PORT = 6543;
export const MIN_PORT = 1;
export const MAX_PORT = 65535;

export interface LanHttpsSettings {
	port: number;
	bindAddress: string;
	extraHosts: string[];
	buildCorePlugins: boolean;
	acknowledgedRisks: boolean;
}

export const DEFAULT_LAN_HTTPS_SETTINGS: LanHttpsSettings = {
	port: DEFAULT_HTTPS_PORT,
	bindAddress: "auto",
	extraHosts: [],
	buildCorePlugins: true,
	acknowledgedRisks: false,
};

export interface LanHttpsCertStatus {
	caExists: boolean;
	leafExists: boolean;
	caPath: string;
	leafPath: string;
	sanList: string[];
	expectedSanList: string[];
	stale: boolean;
	expiresAt?: string;
}

export interface LanHttpsStatus {
	settings: LanHttpsSettings;
	resolvedBindHost: string;
	opensslAvailable: boolean;
	opensslError?: string;
	lanIps: string[];
	localUrls: string[];
	lanUrls: string[];
	cert: LanHttpsCertStatus;
	launchCommand: string;
	appRoot: string;
	launcherPath: string;
}

const HOSTNAME_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^[0-9a-fA-F:]+$/;

export function clampPort(value: unknown): number | undefined {
	if (typeof value === "string" && /^\d+$/.test(value.trim())) {
		value = Number(value.trim());
	}
	if (typeof value !== "number" || !Number.isInteger(value)) return undefined;
	if (value < MIN_PORT || value > MAX_PORT) return undefined;
	return value;
}

export function isValidHostEntry(entry: string): boolean {
	if (!entry || entry.length > 253) return false;
	if (IPV4_RE.test(entry)) {
		return entry.split(".").every((part) => {
			const n = Number(part);
			return n >= 0 && n <= 255;
		});
	}
	if (entry.includes(":") && IPV6_RE.test(entry)) return true;
	return HOSTNAME_RE.test(entry);
}

export function parseExtraHosts(raw: unknown): string[] {
	const items = Array.isArray(raw)
		? raw.filter((x): x is string => typeof x === "string")
		: typeof raw === "string"
			? raw.split(/[,\r\n]+/)
			: [];
	const out: string[] = [];
	const seen = new Set<string>();
	for (const item of items) {
		const cleaned = item.trim().replace(/^\[|\]$/g, "");
		if (!cleaned || !isValidHostEntry(cleaned)) continue;
		const key = cleaned.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(cleaned);
	}
	return out;
}

export function sanitizeBindAddress(value: unknown): string {
	if (typeof value !== "string") return "auto";
	const cleaned = value.trim().replace(/^\[|\]$/g, "");
	if (!cleaned || cleaned.toLowerCase() === "auto") return "auto";
	if (cleaned === "0.0.0.0") return "0.0.0.0";
	return isValidHostEntry(cleaned) ? cleaned : "auto";
}

export function resolveBindHost(bindAddress: string, lanIps: readonly string[]): string {
	const sanitized = sanitizeBindAddress(bindAddress);
	if (sanitized === "auto") return lanIps[0] ?? "0.0.0.0";
	return sanitized;
}

export function formatLaunchCommand(launcherPath: string, appRoot?: string): string {
	const quote = (value: string) => (/[\s"'$`\\]/.test(value) ? `"${value.replace(/(["\\$`])/g, "\\$1")}"` : value);
	if (appRoot) {
		const normRoot = appRoot.replace(/[\\/]+$/, "");
		const insideApp = launcherPath.startsWith(`${normRoot}/`) || launcherPath.startsWith(`${normRoot}\\`);
		if (!insideApp) {
			return `node ${quote(launcherPath)} --app ${quote(appRoot)}`;
		}
	}
	return `node ${quote(launcherPath)}`;
}
