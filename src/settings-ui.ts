/** Settings UI for LAN HTTPS: certificate status, CA download, port/extra hosts, and launch command. */
import { clampPort, parseExtraHosts, type LanHttpsSettings, type LanHttpsStatus } from "./shared.ts";

export interface LanHttpsSettingsDeps {
	getStatus: () => Promise<LanHttpsStatus>;
	saveSettings: (patch: Partial<LanHttpsSettings>) => Promise<LanHttpsStatus>;
	ensureCerts: () => Promise<LanHttpsStatus>;
	regenerateLeaf: () => Promise<LanHttpsStatus>;
	downloadCaCert: () => Promise<{ filename: string; pem: string }>;
	subscribeStatus: (listener: (status: LanHttpsStatus) => void) => () => void;
}

export function mountLanHttpsSettings(
	container: HTMLElement,
	signal: AbortSignal,
	deps: LanHttpsSettingsDeps,
): () => void {
	let status: LanHttpsStatus | null = null;
	let busy = false;
	let errorText: string | null = null;
	let copyLabel = "Copy";
	let copyTimer: ReturnType<typeof setTimeout> | undefined;

	const root = document.createElement("div");
	root.className = "lh-https-settings";
	container.appendChild(root);

	// ─── Connection banner ───
	const banner = document.createElement("div");
	banner.className = "lh-https-banner";
	const isHttps = typeof window !== "undefined" && window.location.protocol === "https:";
	const isSecure = typeof window !== "undefined" && window.isSecureContext;
	if (isHttps) {
		banner.dataset.state = "secure";
		banner.textContent = "Connected over HTTPS — browser microphone dictation and secure-context APIs are available.";
	} else if (isSecure) {
		banner.dataset.state = "local";
		banner.textContent = "Connected via localhost. To use microphone dictation from another computer on your LAN, launch LearnHarness over HTTPS using the command below.";
	} else {
		banner.dataset.state = "insecure";
		banner.textContent = "Connected over plain HTTP on a network address. Browsers disable microphone dictation (getUserMedia) here until you switch to the HTTPS URL below.";
	}

	// ─── Plain-English informed consent card ───
	const consentCard = document.createElement("div");
	consentCard.className = "lh-https-consent";
	const consentTitle = document.createElement("div");
	consentTitle.className = "lh-https-consent-title";
	consentTitle.textContent = "Before you use LAN HTTPS (plain-English summary)";
	const consentList = document.createElement("ul");
	consentList.className = "lh-https-consent-list";
	for (const itemText of [
		"Anyone on your Wi-Fi / local network can open LearnHarness: LearnHarness has no login or password, so another person on the same network who knows your IP and port could view your sessions and use your connected AI API keys. Only use this on a trusted private network (like home Wi-Fi) — never on public Wi-Fi (coffee shops, hotels, airports).",
		"What trusting the local certificate (ca-cert.pem) means: Installing ca-cert.pem tells your browser or device to trust HTTPS certificates signed by this host computer. Your private signing key (ca-key.pem) stays on this machine and should never be shared with anyone. You can remove the CA from your browser or OS anytime.",
		"Why HTTPS is needed: Browsers block microphone access (dictation) on plain http:// network addresses, so HTTPS is what lets dictation work from another computer on your home network.",
	]) {
		const li = document.createElement("li");
		li.textContent = itemText;
		consentList.append(li);
	}
	const consentLabel = document.createElement("label");
	consentLabel.className = "lh-https-consent-check";
	const consentCheckbox = document.createElement("input");
	consentCheckbox.type = "checkbox";
	consentCheckbox.className = "lh-https-checkbox";
	consentCheckbox.setAttribute("aria-label", "I understand the risks and will only use LAN HTTPS on a trusted private network");
	const consentCheckText = document.createElement("span");
	consentCheckText.textContent = "I understand what this does and will only use it on a trusted private network.";
	consentLabel.append(consentCheckbox, consentCheckText);
	consentCard.append(consentTitle, consentList, consentLabel);

	// ─── Certificate row ───
	const certRow = document.createElement("div");
	certRow.className = "lh-https-row";
	const certLabelWrap = document.createElement("div");
	certLabelWrap.className = "lh-https-label";
	const certTitle = document.createElement("span");
	certTitle.textContent = "Local CA & Server Certificate";
	const certHint = document.createElement("span");
	certHint.className = "lh-https-hint";
	certLabelWrap.append(certTitle, certHint);

	const certActions = document.createElement("div");
	certActions.className = "lh-https-btn-group";
	const certGenBtn = document.createElement("button");
	certGenBtn.type = "button";
	certGenBtn.className = "lh-https-btn";
	const caDownloadBtn = document.createElement("button");
	caDownloadBtn.type = "button";
	caDownloadBtn.className = "lh-https-btn";
	caDownloadBtn.textContent = "Download CA cert";
	certActions.append(certGenBtn, caDownloadBtn);
	certRow.append(certLabelWrap, certActions);

	// ─── SAN list ───
	const sanBox = document.createElement("div");
	sanBox.className = "lh-https-san";

	// ─── LAN URLs ───
	const urlsSection = document.createElement("div");
	urlsSection.className = "lh-https-section";
	const urlsTitle = document.createElement("span");
	urlsTitle.className = "lh-https-section-title";
	urlsTitle.textContent = "HTTPS Addresses";
	const urlsList = document.createElement("div");
	urlsList.className = "lh-https-urls";
	urlsSection.append(urlsTitle, urlsList);

	// ─── Port row ───
	const portRow = document.createElement("div");
	portRow.className = "lh-https-row";
	const portLabelWrap = document.createElement("div");
	portLabelWrap.className = "lh-https-label";
	const portTitle = document.createElement("span");
	portTitle.textContent = "HTTPS port";
	const portHint = document.createElement("span");
	portHint.className = "lh-https-hint";
	portHint.textContent = "Default port used by the bundled launcher";
	portLabelWrap.append(portTitle, portHint);
	const portInput = document.createElement("input");
	portInput.type = "number";
	portInput.className = "lh-https-number";
	portInput.min = "1";
	portInput.max = "65535";
	portInput.step = "1";
	portInput.setAttribute("aria-label", "HTTPS port");
	portRow.append(portLabelWrap, portInput);

	// ─── Bind address row ───
	const bindRow = document.createElement("div");
	bindRow.className = "lh-https-row";
	const bindLabelWrap = document.createElement("div");
	bindLabelWrap.className = "lh-https-label";
	const bindTitle = document.createElement("span");
	bindTitle.textContent = "Bind address";
	const bindHint = document.createElement("span");
	bindHint.className = "lh-https-hint";
	bindLabelWrap.append(bindTitle, bindHint);
	const bindSelect = document.createElement("select");
	bindSelect.className = "lh-https-select";
	bindSelect.setAttribute("aria-label", "HTTPS bind address");
	bindRow.append(bindLabelWrap, bindSelect);

	// ─── Extra hosts row ───
	const hostsSection = document.createElement("div");
	hostsSection.className = "lh-https-section";
	const hostsLabel = document.createElement("span");
	hostsLabel.className = "lh-https-section-title";
	hostsLabel.textContent = "Extra hostnames or IPs (optional)";
	const hostsHint = document.createElement("span");
	hostsHint.className = "lh-https-hint";
	hostsHint.textContent = "Comma-separated names or IPs added to both certificate SANs and LH_ALLOWED_HOSTS";
	const hostsRow = document.createElement("div");
	hostsRow.className = "lh-https-input-row";
	const hostsInput = document.createElement("input");
	hostsInput.type = "text";
	hostsInput.className = "lh-https-text";
	hostsInput.placeholder = "e.g. mybox.local, 192.168.1.50";
	hostsInput.setAttribute("aria-label", "Extra hostnames or IP addresses");
	const hostsSaveBtn = document.createElement("button");
	hostsSaveBtn.type = "button";
	hostsSaveBtn.className = "lh-https-btn";
	hostsSaveBtn.textContent = "Save";
	hostsRow.append(hostsInput, hostsSaveBtn);
	hostsSection.append(hostsLabel, hostsHint, hostsRow);

	// ─── Build core plugins toggle ───
	const buildRow = document.createElement("div");
	buildRow.className = "lh-https-row";
	const buildLabelWrap = document.createElement("div");
	buildLabelWrap.className = "lh-https-label";
	const buildTitle = document.createElement("span");
	buildTitle.textContent = "Build core plugins on launch";
	const buildHint = document.createElement("span");
	buildHint.className = "lh-https-hint";
	buildHint.textContent = "Runs plugins:build-core and plugins:build-authoring before starting Next.js";
	buildLabelWrap.append(buildTitle, buildHint);
	const buildCheckbox = document.createElement("input");
	buildCheckbox.type = "checkbox";
	buildCheckbox.className = "lh-https-checkbox";
	buildCheckbox.setAttribute("aria-label", "Build core plugins on launch");
	buildRow.append(buildLabelWrap, buildCheckbox);

	// ─── Launch command ───
	const cmdSection = document.createElement("div");
	cmdSection.className = "lh-https-section";
	const cmdTitle = document.createElement("span");
	cmdTitle.className = "lh-https-section-title";
	cmdTitle.textContent = "HTTPS Launch Command (keeps LearnHarness vanilla)";
	const cmdRow = document.createElement("div");
	cmdRow.className = "lh-https-cmd-row";
	const cmdCode = document.createElement("code");
	cmdCode.className = "lh-https-code";
	const copyBtn = document.createElement("button");
	copyBtn.type = "button";
	copyBtn.className = "lh-https-btn";
	copyBtn.textContent = copyLabel;
	cmdRow.append(cmdCode, copyBtn);
	cmdSection.append(cmdTitle, cmdRow);

	// ─── Error ───
	const errorEl = document.createElement("p");
	errorEl.className = "lh-https-error";
	errorEl.setAttribute("role", "alert");
	errorEl.hidden = true;

	root.append(banner, consentCard, certRow, sanBox, urlsSection, portRow, bindRow, hostsSection, buildRow, cmdSection, errorEl);

	function render() {
		if (signal.aborted) return;
		if (!status) {
			certHint.textContent = "Checking TLS certificates…";
			certGenBtn.disabled = true;
			certGenBtn.textContent = "Generate";
			caDownloadBtn.disabled = true;
			return;
		}

		const { cert, settings, opensslAvailable, opensslError } = status;
		const consented = settings.acknowledgedRisks;
		consentCheckbox.checked = consented;
		consentCheckbox.disabled = busy;
		consentCard.dataset.acknowledged = consented ? "true" : "false";

		if (!cert.caExists || !cert.leafExists) {
			certHint.textContent = consented ? "Not generated yet" : "Check the confirmation box above to unlock certificate generation";
			certGenBtn.textContent = "Generate";
		} else if (cert.stale) {
			certHint.textContent = "Network IPs or hosts changed — click Regenerate to update certificate";
			certGenBtn.textContent = "Regenerate";
		} else {
			certHint.textContent = cert.expiresAt ? `Ready · expires ${cert.expiresAt}` : "Ready";
			certGenBtn.textContent = "Regenerate";
		}
		certGenBtn.disabled = busy || !opensslAvailable || !consented;
		caDownloadBtn.disabled = busy || !cert.caExists || !consented;

		const sanEntries = cert.sanList.length > 0 ? cert.sanList : cert.expectedSanList;
		sanBox.textContent = sanEntries.length > 0
			? `SANs: ${sanEntries.join(", ")}`
			: "No SAN entries detected.";

		urlsList.innerHTML = "";
		for (const url of [...status.localUrls, ...status.lanUrls]) {
			const link = document.createElement("a");
			link.className = "lh-https-link";
			link.href = url;
			link.target = "_blank";
			link.rel = "noreferrer";
			link.textContent = url;
			urlsList.append(link);
		}

		if (document.activeElement !== portInput) {
			portInput.value = String(settings.port);
		}
		portInput.disabled = busy;

		// Populate bind-address dropdown options
		const primaryIp = status.lanIps[0];
		const bindOptions: Array<{ value: string; label: string }> = [
			{
				value: "auto",
				label: primaryIp ? `Auto — ${primaryIp} (Recommended)` : "Auto — primary LAN IP",
			},
		];
		for (const ip of status.lanIps) {
			bindOptions.push({ value: ip, label: ip });
		}
		bindOptions.push({ value: "0.0.0.0", label: "All interfaces (0.0.0.0)" });
		if (!bindOptions.some((o) => o.value === settings.bindAddress)) {
			bindOptions.push({ value: settings.bindAddress, label: settings.bindAddress });
		}
		bindSelect.innerHTML = "";
		for (const opt of bindOptions) {
			const el = document.createElement("option");
			el.value = opt.value;
			el.textContent = opt.label;
			bindSelect.append(el);
		}
		bindSelect.value = settings.bindAddress;
		bindSelect.disabled = busy;
		bindHint.textContent = status.resolvedBindHost === "0.0.0.0"
			? "Answers on localhost and LAN IPs, but Next.js dev mode may block /_next/hmr on LAN IPs unless allowedDevOrigins is added to next.config.ts."
			: `Binds -H ${status.resolvedBindHost} so Next.js automatically allows this LAN IP with zero edits to next.config.ts. Open https://${status.resolvedBindHost}:${settings.port} on both this PC and LAN devices.`;

		if (document.activeElement !== hostsInput) {
			hostsInput.value = settings.extraHosts.join(", ");
		}
		hostsInput.disabled = busy;
		hostsSaveBtn.disabled = busy;

		buildCheckbox.checked = settings.buildCorePlugins;
		buildCheckbox.disabled = busy;

		cmdSection.classList.toggle("is-locked", !consented);
		cmdCode.textContent = consented
			? status.launchCommand
			: "Read the note above and check the confirmation box to show the HTTPS launch command.";
		copyBtn.disabled = busy || !consented;
		copyBtn.textContent = copyLabel;

		const msg = errorText ?? opensslError;
		if (msg) {
			errorEl.textContent = msg;
			errorEl.hidden = false;
		} else {
			errorEl.hidden = true;
		}
	}

	async function runAction(fn: () => Promise<LanHttpsStatus>) {
		if (busy) return;
		busy = true;
		errorText = null;
		render();
		try {
			status = await fn();
		} catch (error) {
			errorText = error instanceof Error ? error.message : "Operation failed";
		} finally {
			busy = false;
			render();
		}
	}

	consentCheckbox.addEventListener("change", () => {
		void runAction(() => deps.saveSettings({ acknowledgedRisks: consentCheckbox.checked }));
	});

	certGenBtn.addEventListener("click", () => {
		if (!status) return;
		const exists = status.cert.caExists && status.cert.leafExists;
		void runAction(() => (exists ? deps.regenerateLeaf() : deps.ensureCerts()));
	});

	caDownloadBtn.addEventListener("click", async () => {
		if (busy) return;
		errorText = null;
		try {
			const { filename, pem } = await deps.downloadCaCert();
			const blob = new Blob([pem], { type: "application/x-pem-file" });
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = filename;
			document.body.appendChild(a);
			a.click();
			a.remove();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch (error) {
			errorText = error instanceof Error ? error.message : "Could not download CA certificate";
			render();
		}
	});

	const commitPort = () => {
		const parsed = clampPort(portInput.value.trim());
		if (parsed === undefined) {
			if (status) portInput.value = String(status.settings.port);
			return;
		}
		if (status && parsed === status.settings.port) return;
		void runAction(() => deps.saveSettings({ port: parsed }));
	};

	portInput.addEventListener("blur", commitPort);
	portInput.addEventListener("keydown", (event) => {
		if (event.key === "Enter") {
			event.preventDefault();
			commitPort();
			portInput.blur();
		}
	});

	bindSelect.addEventListener("change", () => {
		void runAction(() => deps.saveSettings({ bindAddress: bindSelect.value }));
	});

	const commitHosts = () => {
		const parsed = parseExtraHosts(hostsInput.value);
		void runAction(() => deps.saveSettings({ extraHosts: parsed }));
	};

	hostsSaveBtn.addEventListener("click", commitHosts);
	hostsInput.addEventListener("keydown", (event) => {
		if (event.key === "Enter") {
			event.preventDefault();
			commitHosts();
		}
	});

	buildCheckbox.addEventListener("change", () => {
		void runAction(() => deps.saveSettings({ buildCorePlugins: buildCheckbox.checked }));
	});

	copyBtn.addEventListener("click", async () => {
		if (!status) return;
		try {
			if (navigator.clipboard?.writeText) {
				await navigator.clipboard.writeText(status.launchCommand);
			} else {
				const ta = document.createElement("textarea");
				ta.value = status.launchCommand;
				ta.style.position = "fixed";
				ta.style.opacity = "0";
				document.body.appendChild(ta);
				ta.select();
				document.execCommand("copy");
				ta.remove();
			}
			copyLabel = "Copied";
			render();
			clearTimeout(copyTimer);
			copyTimer = setTimeout(() => {
				if (signal.aborted) return;
				copyLabel = "Copy";
				render();
			}, 1600);
		} catch {
			errorText = "Could not copy to clipboard";
			render();
		}
	});

	const unsub = deps.subscribeStatus((next) => {
		status = next;
		render();
	});

	render();
	void deps.getStatus().then((initial) => {
		if (signal.aborted) return;
		status = initial;
		render();
	}).catch((error) => {
		if (signal.aborted) return;
		errorText = error instanceof Error ? error.message : "Could not load LAN HTTPS status";
		render();
	});

	return () => {
		clearTimeout(copyTimer);
		unsub();
		root.remove();
	};
}
