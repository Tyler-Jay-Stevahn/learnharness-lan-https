/**
 * Local CA + auto-SAN leaf TLS certificate manager (powered by openssl).
 * Private keys stay inside <plugin>/data/tls/ with 0600 permissions and are never served.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { isIP } from "node:net";
import os from "node:os";
import path from "node:path";
import type { LanHttpsCertStatus } from "./shared.ts";

export interface SanSnapshot {
	dns: string[];
	ips: string[];
	lanIps: string[];
	sanList: string[];
	allowedDnsHosts: string[];
}

export interface CertPaths {
	tlsDir: string;
	caKey: string;
	caCert: string;
	serverKey: string;
	serverCert: string;
	metaFile: string;
}

export function certPathsFor(dataDirectory: string): CertPaths {
	const tlsDir = path.join(dataDirectory, "tls");
	return {
		tlsDir,
		caKey: path.join(tlsDir, "ca-key.pem"),
		caCert: path.join(tlsDir, "ca-cert.pem"),
		serverKey: path.join(tlsDir, "server-key.pem"),
		serverCert: path.join(tlsDir, "server-cert.pem"),
		metaFile: path.join(tlsDir, "san.json"),
	};
}

export function collectSanEntries(extraHosts: readonly string[] = []): SanSnapshot {
	const dns = new Set<string>(["localhost"]);
	const ips = new Set<string>(["127.0.0.1", "::1"]);
	const allowedDnsHosts = new Set<string>();

	const host = os.hostname().trim();
	if (host && /^[a-zA-Z0-9.-]+$/.test(host)) {
		dns.add(host);
		allowedDnsHosts.add(host);
		if (!host.includes(".")) {
			dns.add(`${host}.local`);
			allowedDnsHosts.add(`${host}.local`);
		}
	}

	for (const entries of Object.values(os.networkInterfaces())) {
		for (const entry of entries ?? []) {
			if (entry.internal) continue;
			if (entry.family === "IPv4") ips.add(entry.address);
		}
	}

	const envExtra = (process.env.LH_HTTPS_HOSTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
	for (const item of [...extraHosts, ...envExtra]) {
		const cleaned = item.trim().replace(/^\[|\]$/g, "");
		if (!cleaned) continue;
		if (isIP(cleaned) !== 0) {
			ips.add(cleaned);
		} else if (/^[a-zA-Z0-9.-]+$/.test(cleaned)) {
			dns.add(cleaned);
			if (cleaned.toLowerCase() !== "localhost" && !cleaned.toLowerCase().endsWith(".localhost")) {
				allowedDnsHosts.add(cleaned);
			}
		}
	}

	const sortedDns = [...dns].sort();
	const sortedIps = [...ips].sort();
	const lanIps = sortedIps.filter((ip) => ip !== "127.0.0.1" && ip !== "::1");
	const sanList = [
		...sortedDns.map((d) => `DNS:${d}`),
		...sortedIps.map((ip) => `IP:${ip}`),
	];

	return {
		dns: sortedDns,
		ips: sortedIps,
		lanIps,
		sanList,
		allowedDnsHosts: [...allowedDnsHosts].sort(),
	};
}

export function checkOpenssl(): { available: boolean; error?: string } {
	try {
		execFileSync("openssl", ["version"], { stdio: "pipe" });
		return { available: true };
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		return { available: false, error: `openssl is required to generate local TLS certificates (${detail}).` };
	}
}

function runOpenssl(args: string[]): string {
	try {
		return execFileSync("openssl", args, { stdio: "pipe", encoding: "utf8" });
	} catch (error) {
		const stderr = error && typeof error === "object" && "stderr" in error ? String(error.stderr) : "";
		throw new Error(`openssl failed (${args[0]}): ${stderr.trim() || (error instanceof Error ? error.message : String(error))}`);
	}
}

function readCertExpiry(certPath: string): string | undefined {
	if (!fs.existsSync(certPath)) return undefined;
	try {
		const out = runOpenssl(["x509", "-in", certPath, "-noout", "-enddate"]).trim();
		const match = /^notAfter=(.+)$/i.exec(out);
		return match ? match[1]!.trim() : undefined;
	} catch {
		return undefined;
	}
}

function readStoredSan(metaFile: string): string[] {
	try {
		const parsed = JSON.parse(fs.readFileSync(metaFile, "utf8")) as unknown;
		return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
	} catch {
		return [];
	}
}

export function inspectCertStatus(dataDirectory: string, extraHosts: readonly string[] = []): {
	cert: LanHttpsCertStatus;
	san: SanSnapshot;
} {
	const paths = certPathsFor(dataDirectory);
	const san = collectSanEntries(extraHosts);
	const caExists = fs.existsSync(paths.caCert) && fs.existsSync(paths.caKey);
	const leafExists = fs.existsSync(paths.serverCert) && fs.existsSync(paths.serverKey);
	const storedSan = leafExists ? readStoredSan(paths.metaFile) : [];
	const stale = !caExists || !leafExists || JSON.stringify(storedSan) !== JSON.stringify(san.sanList);
	const expiresAt = leafExists ? readCertExpiry(paths.serverCert) : undefined;

	return {
		san,
		cert: {
			caExists,
			leafExists,
			caPath: paths.caCert,
			leafPath: paths.serverCert,
			sanList: storedSan,
			expectedSanList: san.sanList,
			stale,
			...(expiresAt ? { expiresAt } : {}),
		},
	};
}

export function ensureCerts(
	dataDirectory: string,
	options: { extraHosts?: readonly string[]; forceLeaf?: boolean } = {},
): { paths: CertPaths; san: SanSnapshot; generatedCa: boolean; generatedLeaf: boolean } {
	const paths = certPathsFor(dataDirectory);
	fs.mkdirSync(paths.tlsDir, { recursive: true, mode: 0o700 });
	const san = collectSanEntries(options.extraHosts ?? []);

	let generatedCa = false;
	if (!fs.existsSync(paths.caKey) || !fs.existsSync(paths.caCert)) {
		runOpenssl([
			"req", "-x509", "-newkey", "rsa:2048", "-nodes",
			"-keyout", paths.caKey,
			"-out", paths.caCert,
			"-days", "3650",
			"-subj", "/CN=LearnHarness Local CA",
			"-addext", "basicConstraints=critical,CA:TRUE",
			"-addext", "keyUsage=critical,keyCertSign,cRLSign",
		]);
		try { fs.chmodSync(paths.caKey, 0o600); } catch { /* ignore on win32 */ }
		generatedCa = true;
	}

	const prevSan = readStoredSan(paths.metaFile);
	const needsLeaf = Boolean(options.forceLeaf)
		|| generatedCa
		|| !fs.existsSync(paths.serverKey)
		|| !fs.existsSync(paths.serverCert)
		|| JSON.stringify(prevSan) !== JSON.stringify(san.sanList);

	let generatedLeaf = false;
	if (needsLeaf) {
		const csrPath = path.join(paths.tlsDir, "server.csr");
		const extPath = path.join(paths.tlsDir, "server.ext");
		try {
			fs.writeFileSync(
				extPath,
				[
					"authorityKeyIdentifier=keyid,issuer",
					"basicConstraints=CA:FALSE",
					"keyUsage=digitalSignature,keyEncipherment",
					"extendedKeyUsage=serverAuth",
					`subjectAltName=${san.sanList.join(",")}`,
				].join("\n") + "\n",
				{ mode: 0o600 },
			);
			runOpenssl([
				"req", "-newkey", "rsa:2048", "-nodes",
				"-keyout", paths.serverKey,
				"-out", csrPath,
				"-subj", "/CN=localhost",
			]);
			try { fs.chmodSync(paths.serverKey, 0o600); } catch { /* ignore on win32 */ }
			runOpenssl([
				"x509", "-req",
				"-in", csrPath,
				"-CA", paths.caCert,
				"-CAkey", paths.caKey,
				"-CAcreateserial",
				"-out", paths.serverCert,
				"-days", "825",
				"-sha256",
				"-extfile", extPath,
			]);
			fs.writeFileSync(paths.metaFile, `${JSON.stringify(san.sanList, null, 2)}\n`);
			generatedLeaf = true;
		} finally {
			fs.rmSync(csrPath, { force: true });
			fs.rmSync(extPath, { force: true });
		}
	}

	return { paths, san, generatedCa, generatedLeaf };
}

export function readPublicCaCertPem(dataDirectory: string): string {
	const paths = certPathsFor(dataDirectory);
	if (!fs.existsSync(paths.caCert)) {
		throw new Error("Local CA certificate has not been generated yet. Click Generate certificates first.");
	}
	return fs.readFileSync(paths.caCert, "utf8");
}
