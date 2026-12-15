import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { checkOpenssl, collectSanEntries, ensureCerts, inspectCertStatus, readPublicCaCertPem } from "../src/certs.ts";
import { createSettingsStore } from "../src/settings-store.ts";
import {
	clampPort,
	DEFAULT_LAN_HTTPS_SETTINGS,
	formatLaunchCommand,
	parseExtraHosts,
	resolveBindHost,
	sanitizeBindAddress,
} from "../src/shared.ts";

test("port validation and extraHosts parsing filter invalid entries", () => {
	assert.equal(clampPort("6543"), 6543);
	assert.equal(clampPort(0), undefined);
	assert.equal(clampPort(70000), undefined);
	assert.deepEqual(
		parseExtraHosts("mybox.local, 192.168.1.50, MYBOX.local, bad host!, 999.1.1.1"),
		["mybox.local", "192.168.1.50"],
	);
});

test("bindAddress sanitization and resolution default to primary LAN IP", () => {
	assert.equal(sanitizeBindAddress("auto"), "auto");
	assert.equal(sanitizeBindAddress("0.0.0.0"), "0.0.0.0");
	assert.equal(sanitizeBindAddress("192.168.1.50"), "192.168.1.50");
	assert.equal(sanitizeBindAddress("bad host!"), "auto");

	assert.equal(resolveBindHost("auto", ["192.168.1.50", "10.0.0.5"]), "192.168.1.50");
	assert.equal(resolveBindHost("auto", []), "0.0.0.0");
	assert.equal(resolveBindHost("0.0.0.0", ["192.168.1.50"]), "0.0.0.0");
	assert.equal(resolveBindHost("10.0.0.5", ["192.168.1.50"]), "10.0.0.5");
});

test("formatLaunchCommand omits --app when inside app root and quotes paths with spaces", () => {
	assert.equal(
		formatLaunchCommand("/home/user/learnharness/data/plugins/lan-https/dist/launch.cjs", "/home/user/learnharness"),
		"node /home/user/learnharness/data/plugins/lan-https/dist/launch.cjs",
	);
	assert.equal(
		formatLaunchCommand("/opt/my dir/launch.cjs", "/home/user/learnharness"),
		'node "/opt/my dir/launch.cjs" --app /home/user/learnharness',
	);
});

test("settings store persists and sanitizes settings atomically", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-https-settings-"));
	try {
		const store = createSettingsStore(dir);
		assert.deepEqual(store.read(), DEFAULT_LAN_HTTPS_SETTINGS);
		assert.equal(store.read().acknowledgedRisks, false);
		const next = store.patch({
			port: 8443,
			extraHosts: ["desk.local", "10.0.0.8"],
			buildCorePlugins: false,
			acknowledgedRisks: true,
		});
		assert.equal(next.port, 8443);
		assert.deepEqual(next.extraHosts, ["desk.local", "10.0.0.8"]);
		assert.equal(next.buildCorePlugins, false);
		assert.equal(next.acknowledgedRisks, true);
		assert.deepEqual(createSettingsStore(dir).read(), next);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("collectSanEntries includes localhost, loopback, and custom hosts", () => {
	const san = collectSanEntries(["study.local", "10.0.0.42"]);
	assert.ok(san.sanList.includes("DNS:localhost"));
	assert.ok(san.sanList.includes("IP:127.0.0.1"));
	assert.ok(san.sanList.includes("DNS:study.local"));
	assert.ok(san.sanList.includes("IP:10.0.0.42"));
	assert.ok(san.allowedDnsHosts.includes("study.local"));
	assert.ok(!san.allowedDnsHosts.includes("10.0.0.42"));
});

test("ensureCerts generates CA and leaf certs, reuses CA on SAN change, and serves public CA PEM", () => {
	assert.equal(checkOpenssl().available, true);
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-https-certs-"));
	try {
		const before = inspectCertStatus(dir);
		assert.equal(before.cert.caExists, false);
		assert.equal(before.cert.stale, true);

		const first = ensureCerts(dir, { extraHosts: ["alpha.local"] });
		assert.equal(first.generatedCa, true);
		assert.equal(first.generatedLeaf, true);

		const caPem1 = readPublicCaCertPem(dir);
		assert.match(caPem1, /BEGIN CERTIFICATE/);

		const after = inspectCertStatus(dir, ["alpha.local"]);
		assert.equal(after.cert.caExists, true);
		assert.equal(after.cert.leafExists, true);
		assert.equal(after.cert.stale, false);
		assert.ok(after.cert.expiresAt);

		// Adding a host regenerates only the leaf cert, keeping the same CA!
		const second = ensureCerts(dir, { extraHosts: ["alpha.local", "beta.local"] });
		assert.equal(second.generatedCa, false);
		assert.equal(second.generatedLeaf, true);
		assert.equal(readPublicCaCertPem(dir), caPem1);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
