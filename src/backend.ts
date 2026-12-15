/** LearnHarness LAN HTTPS backend entrypoint. */
import path from "node:path";
import type { PluginBackendContext } from "learnharness-plugin-api";
import { checkOpenssl, ensureCerts, inspectCertStatus, readPublicCaCertPem } from "./certs.ts";
import { createSettingsStore } from "./settings-store.ts";
import { formatLaunchCommand, resolveBindHost, type LanHttpsStatus } from "./shared.ts";

export function activate(ctx: PluginBackendContext) {
	const settingsStore = createSettingsStore(ctx.dataDirectory);
	const launcherPath = path.join(ctx.directory, "launch.cjs");
	const appRoot = process.cwd();

	const buildStatus = (): LanHttpsStatus => {
		const settings = settingsStore.read();
		const openssl = checkOpenssl();
		const { cert, san } = inspectCertStatus(ctx.dataDirectory, settings.extraHosts);
		const port = settings.port;
		const resolvedBindHost = resolveBindHost(settings.bindAddress, san.lanIps);
		const localUrls = resolvedBindHost === "0.0.0.0" || resolvedBindHost === "localhost" || resolvedBindHost === "127.0.0.1"
			? [`https://localhost:${port}`]
			: [];
		const lanUrls = resolvedBindHost === "0.0.0.0"
			? san.lanIps.map((ip) => `https://${ip}:${port}`)
			: resolvedBindHost === "localhost" || resolvedBindHost === "127.0.0.1"
				? []
				: [`https://${resolvedBindHost}:${port}`];
		return {
			settings,
			resolvedBindHost,
			opensslAvailable: openssl.available,
			...(openssl.error ? { opensslError: openssl.error } : {}),
			lanIps: san.lanIps,
			localUrls,
			lanUrls,
			cert,
			launchCommand: formatLaunchCommand(launcherPath, appRoot, port),
			appRoot,
			launcherPath,
		};
	};

	const emitStatus = () => {
		const status = buildStatus();
		ctx.events.emit("status", status);
		return status;
	};

	ctx.handle("getStatus", () => buildStatus());

	ctx.handle("saveSettings", (input) => {
		settingsStore.patch(input);
		return emitStatus();
	});

	ctx.handle("ensureCerts", () => {
		const openssl = checkOpenssl();
		if (!openssl.available) throw new Error(openssl.error ?? "openssl is unavailable");
		const settings = settingsStore.read();
		if (!settings.acknowledgedRisks) {
			throw new Error("Please read the safety note and check the confirmation box first.");
		}
		ensureCerts(ctx.dataDirectory, { extraHosts: settings.extraHosts });
		return emitStatus();
	});

	ctx.handle("regenerateLeaf", () => {
		const openssl = checkOpenssl();
		if (!openssl.available) throw new Error(openssl.error ?? "openssl is unavailable");
		const settings = settingsStore.read();
		if (!settings.acknowledgedRisks) {
			throw new Error("Please read the safety note and check the confirmation box first.");
		}
		ensureCerts(ctx.dataDirectory, { extraHosts: settings.extraHosts, forceLeaf: true });
		return emitStatus();
	});

	ctx.handle("downloadCaCert", () => {
		const pem = readPublicCaCertPem(ctx.dataDirectory);
		return { filename: "learnharness-local-ca.pem", pem };
	});
}
