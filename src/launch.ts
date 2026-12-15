/**
 * Standalone native HTTPS launcher bundled inside the LAN HTTPS plugin (dist/launch.cjs).
 * Starts vanilla LearnHarness with Next.js --experimental-https using the plugin's
 * managed local CA and auto-SAN leaf certificates in ../data/tls/.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ensureCerts } from "./certs.ts";
import { createSettingsStore } from "./settings-store.ts";
import { clampPort, resolveBindHost, sanitizeBindAddress } from "./shared.ts";

interface CliOptions {
	appRoot: string;
	dataDir: string;
	portOverride?: number;
	hostOverride?: string;
	checkOnly: boolean;
	skipBuild: boolean;
	extraNextArgs: string[];
}

function inferAppRoot(pluginDistDir: string): string {
	// Typical installed layout: <app>/data/plugins/lan-https/dist
	let cur = path.resolve(pluginDistDir);
	for (let i = 0; i < 6; i++) {
		const pkgPath = path.join(cur, "package.json");
		if (fs.existsSync(pkgPath)) {
			try {
				const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { name?: string };
				if (pkg.name === "learnharness") return cur;
			} catch { /* ignore */ }
		}
		const parent = path.dirname(cur);
		if (parent === cur) break;
		cur = parent;
	}
	return process.cwd();
}

function parseCliArgs(argv: string[], pluginDistDir: string): CliOptions {
	let appRoot = process.env.LH_APP_ROOT ? path.resolve(process.env.LH_APP_ROOT) : inferAppRoot(pluginDistDir);
	let dataDir = path.resolve(pluginDistDir, "..", "data");
	let portOverride: number | undefined;
	let hostOverride: string | undefined;
	let checkOnly = false;
	let skipBuild = false;
	const extraNextArgs: string[] = [];

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]!;
		if (arg === "--check-certs") {
			checkOnly = true;
		} else if (arg === "--skip-build") {
			skipBuild = true;
		} else if (arg === "--app" && i + 1 < argv.length) {
			appRoot = path.resolve(argv[++i]!);
		} else if (arg.startsWith("--app=")) {
			appRoot = path.resolve(arg.slice("--app=".length));
		} else if (arg === "--data" && i + 1 < argv.length) {
			dataDir = path.resolve(argv[++i]!);
		} else if (arg.startsWith("--data=")) {
			dataDir = path.resolve(arg.slice("--data=".length));
		} else if ((arg === "-p" || arg === "--port") && i + 1 < argv.length) {
			portOverride = clampPort(argv[++i]);
		} else if (arg.startsWith("--port=")) {
			portOverride = clampPort(arg.slice("--port=".length));
		} else if ((arg === "-H" || arg === "--host" || arg === "--hostname") && i + 1 < argv.length) {
			hostOverride = sanitizeBindAddress(argv[++i]);
		} else if (arg.startsWith("--host=")) {
			hostOverride = sanitizeBindAddress(arg.slice("--host=".length));
		} else {
			extraNextArgs.push(arg);
		}
	}

	return { appRoot, dataDir, portOverride, hostOverride, checkOnly, skipBuild, extraNextArgs };
}

function main() {
	const distDir = __dirname;
	const opts = parseCliArgs(process.argv.slice(2), distDir);
	const settings = createSettingsStore(opts.dataDir).read();
	const port = opts.portOverride ?? clampPort(process.env.PORT) ?? settings.port;

	const { paths, san, generatedCa, generatedLeaf } = ensureCerts(opts.dataDir, {
		extraHosts: settings.extraHosts,
	});
	const bindHost = resolveBindHost(opts.hostOverride ?? settings.bindAddress, san.lanIps);

	if (generatedCa) {
		console.log(`[lan-https] Generated local LearnHarness CA in ${paths.tlsDir}`);
	}
	if (generatedLeaf) {
		console.log(`[lan-https] Generated server TLS certificate (${san.sanList.join(", ")})`);
	}

	console.log("");
	console.log(`[lan-https] Ready over HTTPS (bound to ${bindHost}):`);
	if (bindHost === "0.0.0.0") {
		console.log(`  Local:   https://localhost:${port}`);
		for (const ip of san.lanIps) {
			console.log(`  Network: https://${ip}:${port}`);
		}
	} else {
		console.log(`  Address: https://${bindHost}:${port}`);
	}
	console.log(`  CA cert: ${paths.caCert}`);
	console.log("  Note: LearnHarness has no login or password — anyone on this network can open it");
	console.log("  and use your connected AI API keys. Only run on a trusted private network (never");
	console.log("  public Wi-Fi), and never share ca-key.pem.");
	console.log("");

	if (opts.checkOnly) return;

	const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
	if (!opts.skipBuild && settings.buildCorePlugins) {
		for (const script of ["plugins:build-core", "plugins:build-authoring"]) {
			const res = spawnSync(npmCmd, ["run", script], { cwd: opts.appRoot, stdio: "inherit" });
			if (res.status !== 0) {
				process.exit(res.status ?? 1);
			}
		}
	}

	const nextBin = path.join(opts.appRoot, "node_modules", ".bin", process.platform === "win32" ? "next.cmd" : "next");
	if (!fs.existsSync(nextBin)) {
		console.error(`[lan-https] Could not find Next.js binary at ${nextBin}. Pass --app <learnharness-directory>.`);
		process.exit(1);
	}

	// Pass any configured custom DNS hostnames via LH_ALLOWED_HOSTS so LearnHarness's Host check accepts them.
	const existingAllowed = (process.env.LH_ALLOWED_HOSTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
	const mergedAllowed = [...new Set([...existingAllowed, ...san.allowedDnsHosts])];
	const childEnv: NodeJS.ProcessEnv = { ...process.env };
	if (mergedAllowed.length > 0) {
		childEnv.LH_ALLOWED_HOSTS = mergedAllowed.join(",");
	}

	const child = spawn(
		nextBin,
		[
			"dev",
			"-H", bindHost,
			"-p", String(port),
			"--experimental-https",
			"--experimental-https-key", paths.serverKey,
			"--experimental-https-cert", paths.serverCert,
			"--experimental-https-ca", paths.caCert,
			...opts.extraNextArgs,
		],
		{ cwd: opts.appRoot, env: childEnv, stdio: "inherit" },
	);

	for (const sig of ["SIGINT", "SIGTERM"] as const) {
		process.on(sig, () => { child.kill(sig); });
	}
	child.on("exit", (code, signal) => {
		if (signal) process.kill(process.pid, signal);
		process.exit(code ?? 0);
	});
}

main();
