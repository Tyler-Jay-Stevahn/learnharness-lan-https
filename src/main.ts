/** LearnHarness LAN HTTPS frontend entrypoint. */
import type { PluginFrontendContext } from "learnharness-plugin-api";
import { mountLanHttpsSettings } from "./settings-ui.ts";
import type { LanHttpsSettings, LanHttpsStatus } from "./shared.ts";

const ICON_SHIELD_ALERT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`;

export function activate(ctx: PluginFrontendContext) {
	const statusListeners = new Set<(status: LanHttpsStatus) => void>();

	const publish = (status: LanHttpsStatus) => {
		for (const listener of statusListeners) listener(status);
	};

	ctx.onNotification((event) => {
		if (event.topic === "status" && event.data && typeof event.data === "object" && "cert" in event.data) {
			publish(event.data as LanHttpsStatus);
		}
	});

	ctx.onResync(() => {
		void ctx.call<LanHttpsStatus>("getStatus").then(publish).catch(() => {});
	});

	// 1. Plugin Settings page
	ctx.registerSettings((container, signal) => mountLanHttpsSettings(container, signal, {
		getStatus: async () => {
			const s = await ctx.call<LanHttpsStatus>("getStatus");
			publish(s);
			return s;
		},
		saveSettings: async (patch: Partial<LanHttpsSettings>) => {
			const s = await ctx.call<LanHttpsStatus>("saveSettings", patch);
			publish(s);
			return s;
		},
		ensureCerts: async () => {
			const s = await ctx.call<LanHttpsStatus>("ensureCerts");
			publish(s);
			return s;
		},
		regenerateLeaf: async () => {
			const s = await ctx.call<LanHttpsStatus>("regenerateLeaf");
			publish(s);
			return s;
		},
		downloadCaCert: () => ctx.call<{ filename: string; pem: string }>("downloadCaCert"),
		subscribeStatus(listener) {
			statusListeners.add(listener);
			return () => { statusListeners.delete(listener); };
		},
	}));

	// 2. Only register the subtle Top Bar hint when opened over plain HTTP on a non-localhost LAN address.
	if (typeof window !== "undefined" && window.isSecureContext === false) {
		ctx.registerTopBarItem({
			id: "lan-https-hint",
			label: "LAN HTTPS",
			width: 120,
			sessions: ["teaching", "practice"],
			mount(container, context) {
				const btn = document.createElement("button");
				btn.type = "button";
				btn.className = "lh-https-topbar-warn";
				btn.innerHTML = `<span class="lh-https-topbar-icon">${ICON_SHIELD_ALERT}</span><span>Use HTTPS</span>`;
				btn.title = "Microphone dictation requires HTTPS on a network IP — click to open LAN HTTPS settings";
				btn.addEventListener("click", () => {
					ctx.app.openSettings();
				});
				container.appendChild(btn);
				const cleanup = () => { btn.remove(); };
				context.signal.addEventListener("abort", cleanup, { once: true });
				return cleanup;
			},
		});
	}

	ctx.cleanup(() => {
		statusListeners.clear();
	});
}
