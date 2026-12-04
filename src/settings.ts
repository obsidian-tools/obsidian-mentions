import { type App, Notice, PluginSettingTab, Setting } from "obsidian";
import type MentionsPlugin from "./main";
import { formatDistance } from "./geo";
import { allTimeZones, DEFAULT_HOME_TIMEZONE } from "./now";
import { DEFAULT_LOCATION_SETTINGS, LocationError, gpsFix, permissionHint } from "./location";

export class MentionsSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private plugin: MentionsPlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		const s = this.plugin.settings;
		containerEl.empty();
		new Setting(containerEl).setName("Time").setHeading();
		new Setting(containerEl)
			.setName("Home timezone")
			.setDesc("@now (and times like @friday 3pm) get a zone suffix, e.g. 3:05pm PST, when your device is in a different UTC offset.")
			.addDropdown((d) => {
				const zones = allTimeZones();
				if (!zones.includes(s.homeTimeZone)) zones.push(s.homeTimeZone);
				for (const z of zones) d.addOption(z, z);
				d.setValue(s.homeTimeZone || DEFAULT_HOME_TIMEZONE).onChange(async (v) => {
					s.homeTimeZone = v;
					await this.plugin.saveSettings();
				});
			});
		new Setting(containerEl).setName("Current location").setHeading();

		const test = new Setting(containerEl)
			.setName("Test location access")
			.setDesc("Asks the device for your position. On macOS, Obsidian needs Location Services (System Settings → Privacy & Security).");
		test.addButton((b) =>
			b.setButtonText("Test").onClick(async () => {
				b.setDisabled(true).setButtonText("Locating…");
				try {
					const fix = await gpsFix(25_000);
					const acc = fix.accuracy ? ` (±${formatDistance(fix.accuracy)})` : "";
					test.setDesc(`✅ ${fix.location[0].toFixed(5)}, ${fix.location[1].toFixed(5)}${acc}`);
				} catch (e) {
					const err = e instanceof LocationError ? e : new LocationError(String(e));
					const msg = `❌ ${err.message}${err.permission ? ` ${permissionHint()}` : ""}`;
					test.setDesc(msg);
					new Notice(msg, 10000);
				} finally {
					b.setDisabled(false).setButtonText("Test");
				}
			}),
		);

		new Setting(containerEl)
			.setName("Match radius")
			.setDesc("Link an existing place note within this many meters (from its `location` frontmatter) instead of creating a new one.")
			.addText((t) => {
				t.inputEl.type = "number";
				t.setPlaceholder(String(DEFAULT_LOCATION_SETTINGS.matchRadius))
					.setValue(String(s.matchRadius))
					.onChange(async (v) => {
						const n = Number(v);
						s.matchRadius = Number.isFinite(n) && n > 0 ? n : DEFAULT_LOCATION_SETTINGS.matchRadius;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName("Network lookups")
			.setDesc(
				"When you pick Current location: look up the address with OpenStreetMap Nominatim, and fall back to an approximate city from your IP address (get.geojs.io) if the device can't locate you. Nothing is sent otherwise.",
			)
			.addToggle((t) =>
				t.setValue(s.networkLookups).onChange(async (v) => {
					s.networkLookups = v;
					await this.plugin.saveSettings();
				}),
			);
	}
}
