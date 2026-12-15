/** Settings UI for LAN HTTPS using LearnHarness native controlled ctx.ui widgets. */
import type {
	PluginBadgeProps,
	PluginButtonProps,
	PluginCheckboxProps,
	PluginFocusableWidgetHandle,
	PluginInputProps,
	PluginSelectOption,
	PluginSelectProps,
	PluginToggleProps,
	PluginUi,
	PluginWidgetHandle,
} from "learnharness-plugin-api";
import { clampPort, parseExtraHosts, type LanHttpsSettings, type LanHttpsStatus } from "./shared.ts";

export interface LanHttpsSettingsDeps {
	ui: PluginUi;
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
	const { ui } = deps;
	const doc = container.ownerDocument;
	let status: LanHttpsStatus | null = null;
	let busy = false;
	let errorText: string | null = null;
	let restartNote = false;
	let copyLabel = "Copy";
	let copyTimer: ReturnType<typeof setTimeout> | undefined;
	let portDraft = "";
	let portDirty = false;
	let hostsDraft = "";
	let hostsDirty = false;
	let disposed = false;

	const root = doc.createElement("div");
	root.className = "lh-https-settings";
	container.appendChild(root);

	// ─── Connection banner + native badge ───
	const banner = doc.createElement("div");
	banner.className = "lh-https-banner";
	const badgeSlot = doc.createElement("span");
	const bannerText = doc.createElement("span");
	const isHttps = typeof window !== "undefined" && window.location.protocol === "https:";
	const isSecure = typeof window !== "undefined" && window.isSecureContext;
	let badgeProps: PluginBadgeProps;
	if (isHttps) {
		banner.dataset.state = "secure";
		badgeProps = { text: "HTTPS active", color: "#22c55e" };
		bannerText.textContent = "Browser microphone dictation and secure-context APIs are available.";
	} else if (isSecure) {
		banner.dataset.state = "local";
		badgeProps = { text: "Localhost" };
		bannerText.textContent = "To use microphone dictation from another computer on your LAN, launch LearnHarness over HTTPS using the command below.";
	} else {
		banner.dataset.state = "insecure";
		badgeProps = { text: "Plain HTTP", color: "#f59e0b" };
		bannerText.textContent = "Browsers disable microphone dictation (getUserMedia) on plain HTTP network addresses until you switch to the HTTPS URL below.";
	}
	const badgeHandle: PluginWidgetHandle<PluginBadgeProps> = ui.mountBadge(badgeSlot, badgeProps, { signal });
	banner.append(badgeSlot, bannerText);

	// ─── Plain-English informed consent card ───
	const consentCard = doc.createElement("div");
	consentCard.className = "lh-https-consent";
	const consentTitle = doc.createElement("div");
	consentTitle.className = "lh-https-consent-title";
	consentTitle.textContent = "Before you use LAN HTTPS (plain-English summary)";
	const consentList = doc.createElement("ul");
	consentList.className = "lh-https-consent-list";
	for (const itemText of [
		"Anyone on your Wi-Fi / local network can open LearnHarness: LearnHarness has no login or password, so another person on the same network who knows your IP and port could view your sessions and use your connected AI API keys. Only use this on a trusted private network (like home Wi-Fi) — never on public Wi-Fi (coffee shops, hotels, airports).",
		"What trusting the local certificate (ca-cert.pem) means: Installing ca-cert.pem tells your browser or device to trust HTTPS certificates signed by this host computer. Your private signing key (ca-key.pem) stays on this machine and should never be shared with anyone. You can remove the CA from your browser or OS anytime.",
		"Why HTTPS is needed: Browsers block microphone access (dictation) on plain http:// network addresses, so HTTPS is what lets dictation work from another computer on your home network.",
	]) {
		const li = doc.createElement("li");
		li.textContent = itemText;
		consentList.append(li);
	}
	const consentRow = doc.createElement("div");
	consentRow.className = "lh-https-consent-check";
	const consentBoxSlot = doc.createElement("span");
	const consentCheckText = doc.createElement("span");
	consentCheckText.textContent = "I understand what this does and will only use it on a trusted private network.";
	consentRow.append(consentBoxSlot, consentCheckText);
	consentCard.append(consentTitle, consentList, consentRow);

	// ─── Certificate row ───
	const certRow = doc.createElement("div");
	certRow.className = "lh-https-row";
	const certLabelWrap = doc.createElement("div");
	certLabelWrap.className = "lh-https-label";
	const certTitle = doc.createElement("span");
	certTitle.textContent = "Local CA & Server Certificate";
	const certHint = doc.createElement("span");
	certHint.className = "lh-https-hint";
	certLabelWrap.append(certTitle, certHint);

	const certActions = doc.createElement("div");
	certActions.className = "lh-https-btn-group";
	const certGenSlot = doc.createElement("span");
	const caDownloadSlot = doc.createElement("span");
	certActions.append(certGenSlot, caDownloadSlot);
	certRow.append(certLabelWrap, certActions);

	// ─── SAN list ───
	const sanBox = doc.createElement("div");
	sanBox.className = "lh-https-san";

	// ─── LAN URLs ───
	const urlsSection = doc.createElement("div");
	urlsSection.className = "lh-https-section";
	const urlsTitle = doc.createElement("span");
	urlsTitle.className = "lh-https-section-title";
	urlsTitle.textContent = "HTTPS Addresses";
	const urlsList = doc.createElement("div");
	urlsList.className = "lh-https-urls";
	urlsSection.append(urlsTitle, urlsList);

	// ─── Port row ───
	const portRow = doc.createElement("div");
	portRow.className = "lh-https-row";
	const portLabelWrap = doc.createElement("div");
	portLabelWrap.className = "lh-https-label";
	const portTitle = doc.createElement("span");
	portTitle.textContent = "HTTPS port";
	const portHint = doc.createElement("span");
	portHint.className = "lh-https-hint";
	portHint.textContent = "Default port used by the bundled launcher";
	portLabelWrap.append(portTitle, portHint);
	const portControlWrap = doc.createElement("div");
	portControlWrap.className = "lh-https-inline-control";
	const portInputSlot = doc.createElement("span");
	portInputSlot.className = "lh-https-port-slot";
	const portSaveSlot = doc.createElement("span");
	portControlWrap.append(portInputSlot, portSaveSlot);
	portRow.append(portLabelWrap, portControlWrap);

	// ─── Bind address row ───
	const bindRow = doc.createElement("div");
	bindRow.className = "lh-https-row";
	const bindLabelWrap = doc.createElement("div");
	bindLabelWrap.className = "lh-https-label";
	const bindTitle = doc.createElement("span");
	bindTitle.textContent = "Bind address";
	const bindHint = doc.createElement("span");
	bindHint.className = "lh-https-hint";
	bindLabelWrap.append(bindTitle, bindHint);
	const bindSlot = doc.createElement("span");
	bindSlot.className = "lh-https-select-slot";
	bindRow.append(bindLabelWrap, bindSlot);

	// ─── Extra hosts row ───
	const hostsSection = doc.createElement("div");
	hostsSection.className = "lh-https-section";
	const hostsLabel = doc.createElement("span");
	hostsLabel.className = "lh-https-section-title";
	hostsLabel.textContent = "Extra hostnames or IPs (optional)";
	const hostsHint = doc.createElement("span");
	hostsHint.className = "lh-https-hint";
	hostsHint.textContent = "Comma-separated names or IPs added to both certificate SANs and LH_ALLOWED_HOSTS";
	const hostsRow = doc.createElement("div");
	hostsRow.className = "lh-https-input-row";
	const hostsInputSlot = doc.createElement("span");
	hostsInputSlot.className = "lh-https-grow";
	const hostsSaveSlot = doc.createElement("span");
	hostsRow.append(hostsInputSlot, hostsSaveSlot);
	hostsSection.append(hostsLabel, hostsHint, hostsRow);

	// ─── Build core plugins toggle ───
	const buildRow = doc.createElement("div");
	buildRow.className = "lh-https-row";
	const buildLabelWrap = doc.createElement("div");
	buildLabelWrap.className = "lh-https-label";
	const buildTitle = doc.createElement("span");
	buildTitle.textContent = "Build core plugins on launch";
	const buildHint = doc.createElement("span");
	buildHint.className = "lh-https-hint";
	buildHint.textContent = "Runs plugins:build-core and plugins:build-authoring before starting Next.js";
	buildLabelWrap.append(buildTitle, buildHint);
	const buildSlot = doc.createElement("span");
	buildRow.append(buildLabelWrap, buildSlot);

	// ─── Step-by-step launch box (placed near top so users cannot miss it) ───
	const cmdSection = doc.createElement("div");
	cmdSection.className = "lh-https-launch-card";
	const cmdTitle = doc.createElement("div");
	cmdTitle.className = "lh-https-consent-title";
	cmdTitle.textContent = "How to run LearnHarness over HTTPS (replaces npm run dev)";
	const cmdSteps = doc.createElement("ol");
	cmdSteps.className = "lh-https-steps-list";
	for (const stepText of [
		"Check the confirmation box above and click Generate below to create your local certificate.",
		"Stop npm run dev (Ctrl+C). Restarting npm run dev will always stay on http://localhost:3000.",
		"Start LearnHarness with this command instead (put it in your startup script, e.g. lh.sh, so every launch uses your saved settings below):",
	]) {
		const li = doc.createElement("li");
		li.textContent = stepText;
		cmdSteps.append(li);
	}
	const cmdRow = doc.createElement("div");
	cmdRow.className = "lh-https-cmd-row";
	const cmdCode = doc.createElement("code");
	cmdCode.className = "lh-https-code";
	const copySlot = doc.createElement("span");
	cmdRow.append(cmdCode, copySlot);
	const cmdFoot = doc.createElement("span");
	cmdFoot.className = "lh-https-hint";
	cmdFoot.textContent = "Whenever you change Port, Bind address, or Extra hosts below and click Save, just stop and restart that same launcher — no need to edit the command again.";
	const restartBanner = doc.createElement("p");
	restartBanner.className = "lh-https-restart-note";
	restartBanner.textContent = "Settings saved — stop and restart your LAN HTTPS launcher to apply the changes.";
	restartBanner.hidden = true;
	cmdSection.append(cmdTitle, cmdSteps, cmdRow, cmdFoot, restartBanner);

	// ─── Error ───
	const errorEl = doc.createElement("p");
	errorEl.className = "lh-https-error";
	errorEl.setAttribute("role", "alert");
	errorEl.hidden = true;

	root.append(banner, consentCard, cmdSection, certRow, sanBox, urlsSection, portRow, bindRow, hostsSection, buildRow, errorEl);

	async function runAction(fn: () => Promise<LanHttpsStatus>, markRestart = false) {
		if (busy || disposed || signal.aborted) return;
		busy = true;
		errorText = null;
		render();
		try {
			status = await fn();
			if (markRestart) restartNote = true;
		} catch (error) {
			errorText = error instanceof Error ? error.message : "Operation failed";
		} finally {
			busy = false;
			render();
		}
	}

	// Mount all native controlled ctx.ui widgets
	const consentHandle: PluginFocusableWidgetHandle<PluginCheckboxProps> = ui.mountCheckbox(
		consentBoxSlot,
		{
			label: "I understand what this does and will only use it on a trusted private network.",
			checked: false,
			disabled: true,
			onChange: (checked) => runAction(() => deps.saveSettings({ acknowledgedRisks: checked })),
		},
		{ signal },
	);

	const certGenHandle: PluginWidgetHandle<PluginButtonProps> = ui.mountButton(
		certGenSlot,
		{
			label: "Generate",
			variant: "outline",
			size: "sm",
			disabled: true,
			onClick: () => {
				if (!status) return;
				const exists = status.cert.caExists && status.cert.leafExists;
				return runAction(() => (exists ? deps.regenerateLeaf() : deps.ensureCerts()));
			},
		},
		{ signal },
	);

	const caDownloadHandle: PluginWidgetHandle<PluginButtonProps> = ui.mountButton(
		caDownloadSlot,
		{
			label: "Download CA cert",
			variant: "outline",
			size: "sm",
			disabled: true,
			onClick: async () => {
				if (busy || disposed || signal.aborted) return;
				errorText = null;
				try {
					const { filename, pem } = await deps.downloadCaCert();
					const blob = new Blob([pem], { type: "application/x-pem-file" });
					const url = URL.createObjectURL(blob);
					const a = doc.createElement("a");
					a.href = url;
					a.download = filename;
					doc.body.appendChild(a);
					a.click();
					a.remove();
					setTimeout(() => URL.revokeObjectURL(url), 1000);
				} catch (error) {
					errorText = error instanceof Error ? error.message : "Could not download CA certificate";
					render();
				}
			},
		},
		{ signal },
	);

	const portInputHandle: PluginFocusableWidgetHandle<PluginInputProps> = ui.mountInput(
		portInputSlot,
		{
			label: "HTTPS port",
			type: "number",
			min: 1,
			max: 65535,
			step: 1,
			value: "6543",
			disabled: true,
			onChange: (value) => {
				portDraft = value;
				portDirty = status ? value.trim() !== String(status.settings.port) : true;
				render();
			},
		},
		{ signal },
	);

	const portSaveHandle: PluginWidgetHandle<PluginButtonProps> = ui.mountButton(
		portSaveSlot,
		{
			label: "Save",
			variant: "outline",
			size: "sm",
			disabled: true,
			onClick: () => {
				const parsed = clampPort(portDraft.trim());
				if (parsed === undefined) {
					errorText = "Port must be an integer between 1 and 65535.";
					render();
					return;
				}
				portDirty = false;
				return runAction(() => deps.saveSettings({ port: parsed }), true);
			},
		},
		{ signal },
	);

	const bindSelectHandle: PluginFocusableWidgetHandle<PluginSelectProps> = ui.mountSelect(
		bindSlot,
		{
			label: "HTTPS bind address",
			value: "auto",
			options: [{ value: "auto", label: "Auto — primary LAN IP" }],
			disabled: true,
			onChange: (value) => runAction(() => deps.saveSettings({ bindAddress: value }), true),
		},
		{ signal },
	);

	const hostsInputHandle: PluginFocusableWidgetHandle<PluginInputProps> = ui.mountInput(
		hostsInputSlot,
		{
			label: "Extra hostnames or IP addresses",
			type: "text",
			value: "",
			placeholder: "e.g. mybox.local, 192.168.1.50",
			disabled: true,
			onChange: (value) => {
				hostsDraft = value;
				hostsDirty = status ? value.trim() !== status.settings.extraHosts.join(", ") : true;
				render();
			},
		},
		{ signal },
	);

	const hostsSaveHandle: PluginWidgetHandle<PluginButtonProps> = ui.mountButton(
		hostsSaveSlot,
		{
			label: "Save",
			variant: "outline",
			size: "sm",
			disabled: true,
			onClick: () => {
				const parsed = parseExtraHosts(hostsDraft);
				hostsDirty = false;
				return runAction(() => deps.saveSettings({ extraHosts: parsed }), true);
			},
		},
		{ signal },
	);

	const buildToggleHandle: PluginFocusableWidgetHandle<PluginToggleProps> = ui.mountToggle(
		buildSlot,
		{
			label: "Build core plugins on launch",
			checked: true,
			disabled: true,
			onChange: (checked) => runAction(() => deps.saveSettings({ buildCorePlugins: checked }), true),
		},
		{ signal },
	);

	const copyBtnHandle: PluginWidgetHandle<PluginButtonProps> = ui.mountButton(
		copySlot,
		{
			label: copyLabel,
			variant: "outline",
			size: "sm",
			disabled: true,
			onClick: async () => {
				if (!status) return;
				try {
					if (navigator.clipboard?.writeText) {
						await navigator.clipboard.writeText(status.launchCommand);
					} else {
						const ta = doc.createElement("textarea");
						ta.value = status.launchCommand;
						ta.style.position = "fixed";
						ta.style.opacity = "0";
						doc.body.appendChild(ta);
						ta.select();
						doc.execCommand("copy");
						ta.remove();
					}
					copyLabel = "Copied";
					render();
					clearTimeout(copyTimer);
					copyTimer = setTimeout(() => {
						if (signal.aborted || disposed) return;
						copyLabel = "Copy";
						render();
					}, 1600);
				} catch {
					errorText = "Could not copy to clipboard";
					render();
				}
			},
		},
		{ signal },
	);

	function render() {
		if (signal.aborted || disposed) return;
		if (!status) {
			certHint.textContent = "Checking TLS certificates…";
			certGenHandle.update({ label: "Generate", disabled: true });
			caDownloadHandle.update({ disabled: true });
			consentHandle.update({ disabled: true });
			portInputHandle.update({ disabled: true });
			portSaveHandle.update({ disabled: true });
			bindSelectHandle.update({ disabled: true });
			hostsInputHandle.update({ disabled: true });
			hostsSaveHandle.update({ disabled: true });
			buildToggleHandle.update({ disabled: true });
			copyBtnHandle.update({ disabled: true, label: copyLabel });
			return;
		}

		const { cert, settings, opensslAvailable, opensslError } = status;
		const consented = settings.acknowledgedRisks;

		consentHandle.update({ checked: consented, disabled: busy });
		consentCard.dataset.acknowledged = consented ? "true" : "false";

		let genLabel = "Generate";
		if (!cert.caExists || !cert.leafExists) {
			certHint.textContent = consented ? "Not generated yet" : "Check the confirmation box above to unlock certificate generation";
			genLabel = "Generate";
		} else if (cert.stale) {
			certHint.textContent = "Network IPs or hosts changed — click Regenerate to update certificate";
			genLabel = "Regenerate";
		} else {
			certHint.textContent = cert.expiresAt ? `Ready · expires ${cert.expiresAt}` : "Ready";
			genLabel = "Regenerate";
		}
		certGenHandle.update({ label: genLabel, disabled: busy || !opensslAvailable || !consented });
		caDownloadHandle.update({ disabled: busy || !cert.caExists || !consented });

		const sanEntries = cert.sanList.length > 0 ? cert.sanList : cert.expectedSanList;
		sanBox.textContent = sanEntries.length > 0
			? `SANs: ${sanEntries.join(", ")}`
			: "No SAN entries detected.";

		urlsList.innerHTML = "";
		for (const url of [...status.localUrls, ...status.lanUrls]) {
			const link = doc.createElement("a");
			link.className = "lh-https-link";
			link.href = url;
			link.target = "_blank";
			link.rel = "noreferrer";
			link.textContent = url;
			urlsList.append(link);
		}

		if (!portDirty) portDraft = String(settings.port);
		portInputHandle.update({ value: portDraft, disabled: busy });
		portSaveHandle.update({ disabled: busy || !portDirty });

		const primaryIp = status.lanIps[0];
		const bindOptions: PluginSelectOption[] = [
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
		bindSelectHandle.update({ value: settings.bindAddress, options: bindOptions, disabled: busy });
		bindHint.textContent = status.resolvedBindHost === "0.0.0.0"
			? "Answers on localhost and LAN IPs, but Next.js dev mode may block /_next/hmr on LAN IPs unless allowedDevOrigins is added to next.config.ts."
			: `Binds -H ${status.resolvedBindHost} so Next.js automatically allows this LAN IP with zero edits to next.config.ts. Open https://${status.resolvedBindHost}:${settings.port} on both this PC and LAN devices.`;

		if (!hostsDirty) hostsDraft = settings.extraHosts.join(", ");
		hostsInputHandle.update({ value: hostsDraft, disabled: busy });
		hostsSaveHandle.update({ disabled: busy || !hostsDirty });

		buildToggleHandle.update({ checked: settings.buildCorePlugins, disabled: busy });

		cmdSection.classList.toggle("is-locked", !consented);
		cmdCode.textContent = consented
			? status.launchCommand
			: "Read the note above and check the confirmation box to show the HTTPS launch command.";
		copyBtnHandle.update({ label: copyLabel, disabled: busy || !consented });
		restartBanner.hidden = !restartNote;

		const msg = errorText ?? opensslError;
		if (msg) {
			errorEl.textContent = msg;
			errorEl.hidden = false;
		} else {
			errorEl.hidden = true;
		}
	}

	const unsub = deps.subscribeStatus((next) => {
		status = next;
		render();
	});

	render();
	void deps.getStatus().then((initial) => {
		if (signal.aborted || disposed) return;
		status = initial;
		render();
	}).catch((error) => {
		if (signal.aborted || disposed) return;
		errorText = error instanceof Error ? error.message : "Could not load LAN HTTPS status";
		render();
	});

	const dispose = () => {
		if (disposed) return;
		disposed = true;
		clearTimeout(copyTimer);
		unsub();
		badgeHandle.dispose();
		consentHandle.dispose();
		certGenHandle.dispose();
		caDownloadHandle.dispose();
		portInputHandle.dispose();
		portSaveHandle.dispose();
		bindSelectHandle.dispose();
		hostsInputHandle.dispose();
		hostsSaveHandle.dispose();
		buildToggleHandle.dispose();
		copyBtnHandle.dispose();
		root.remove();
	};
	signal.addEventListener("abort", dispose, { once: true });
	return dispose;
}
