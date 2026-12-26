import Button from "../../../components/Button.js";
import ProgressBar from "../../../components/ProgressBar.js";
import Html from "../../../libs/html.js";
import NetworkingUtility from "../../../libs/networkingUtility.js";
import attachScrollScrim from "../../../libs/scrollScrim.js";
import { hasPlatformHint } from "../../../libs/platformHints.js";
import { findSongByCode as lookupSongByCode } from "../../../libs/songLookup.js";

/**
 * Joins path parts with a given separator, normalizing leading and trailing slashes.
 *
 * @author anneb (Modified by community)
 * @license CC BY-SA 4.0
 * @see https://stackoverflow.com/a
 *
 * @param {string[]} parts - The path segments to join.
 * @param {string} [sep="/"] - The separator to use.
 * @returns {string} The normalized joined path.
 */
function pathJoin(parts, sep) {
  const separator = sep || "/";
  parts = parts.map((part, index) => {
    if (index) {
      part = part.replace(new RegExp("^" + separator), "");
    }
    if (index !== parts.length - 1) {
      part = part.replace(new RegExp(separator + "$"), "");
    }
    return part;
  });
  return parts.join(separator);
}

/**
 * Controller for the Encore Setup environment embedded inside Encore Home.
 * Handles system configuration, including audio/video settings, library selection, and security.
 */
export default class SetupManager {
  /**
   * Initializes the Setup Manager within the Encore Context.
   *
   * @param {Object} context - The shared context mapping to Encore state and services.
   */
  constructor(context) {
    this.ctx = context;

    this.micDevices = [];
    this.playbackDevices = [];
    this.midiOutputDevices = [];
    this.cameraDevices = [];
    this.updateServers = [];

    this.setupState = {
      view: "auth",
      authInput: "",
      dashboardIndex: 0,
      dashboardScrollTop: 0,
      submenuIndex: 0,
      submenuScrollTop: 0,
      activeMenuId: null,
      pinChangeStep: 0,
      newPinTemp: "",
      isVerifying: false,
      isDataLoaded: false,
      dialog: null,
      previewingVideo: false,
      previewingCamera: false,
      manualCalib: null,
      syncing: false,
      syncProgress: { current: 0, total: 0, filename: "" },
      buildingLibrary: false,
      buildProgress: { current: 0, total: 0, percentage: 0 },
      showingVersionCard: false,
      showingLicenses: false,
      licensesData: null,
      textEdit: null,
      textEditValue: "",
    };

    this.previewVideoEl = null;
    this.offsetDisplay = null;
    this.previewSyncFrame = null;
    this.textEditInput = null;
    this.bgvSuspended = false;

    this.boundBuildProgress = (e) => {
      if (!this.setupState.buildingLibrary) return;
      this.setupState.buildProgress = e.detail;

      if (this.buildProgressText) {
        this.buildProgressText.text(
          `Processing: ${e.detail.current} / ${e.detail.total}`,
        );
      }
      if (this.buildProgressBar) {
        this.buildProgressBar.setValue(e.detail.percentage);
      }
    };
    this.boundZoomChange = (event, newZoom) => {
      this.ctx.config.zoomLevel = newZoom;

      if (
        this.setupState.view === "submenu" &&
        this.setupState.activeMenuId === "video"
      ) {
        this.renderView();
      }
    };
  }

  init() {
    document.addEventListener(
      "Encore.FsSvc.SongList.Progress",
      this.boundBuildProgress,
    );
    window.desktopIntegration.ipc.on(
      "zoom-level-changed",
      this.boundZoomChange,
    );
  }

  /**
   * Transitions between views
   */
  async transitionTo(newView, stateUpdates = {}) {
    this.setupState.transitionId = (this.setupState.transitionId || 0) + 1;
    const currentId = this.setupState.transitionId;

    this.setupState.textEdit = null;
    this.setupState.textEditValue = "";
    this.textEditInput = null;
    this.setupState.isTransitioning = true;
    this.setupState.view = newView;
    Object.assign(this.setupState, stateUpdates);

    const body = this.ctx.dom.setupContainer?.qs(".setup-body");
    if (body) {
      body.classOn("setup-animate-out");
      await new Promise((r) => setTimeout(r, 200));
    }

    if (this.setupState.transitionId !== currentId) return;

    this.renderView(true);

    setTimeout(() => {
      if (this.setupState.transitionId === currentId) {
        this.setupState.isTransitioning = false;
      }
    }, 50);
  }

  /**
   * Returns true while the BGV player is feeding something that must not be
   * interrupted.
   * @returns {boolean}
   */
  _shouldKeepBgvRunning() {
    const recorder = this.ctx.modules.recorder;
    return Boolean(
      this.ctx.modules.stream?.isStreaming ||
      recorder?.isRecording ||
      recorder?.broadcastStream ||
      this.ctx.modules.bgv?.isCurrentMediaCamera,
    );
  }

  /**
   * Triggers the setup mode, taking over the screen and loading initial configurations.
   */
  open() {
    this.bgvSuspended = !this._shouldKeepBgvRunning();
    if (this.bgvSuspended) this.ctx.modules.bgv.stop();
    this.ctx.root.musicBox?.stop();
    this.ctx.services.Forte.stopTrack();

    this.setupState.view = "auth";
    this.setupState.authInput = "";
    this.setupState.dashboardIndex = 0;
    this.setupState.isDataLoaded = false;
    this.setupState.textEdit = null;
    this.setupState.textEditValue = "";
    this.setupState.previewingCamera = false;
    this.textEditInput = null;

    if (this.ctx.dom.setupContainer) {
      this.ctx.dom.setupContainer.classOn("fadeIn");

      setTimeout(() => {
        if (this.ctx.dom.setupContainer) {
          this.ctx.dom.setupContainer.classOff("fadeIn");
        }
      }, 500);
    }

    this.renderView();
    this._loadInitialData();
  }

  /**
   * Loads hardware and library configurations
   */
  async _loadInitialData() {
    try {
      this.micDevices = await this.ctx.services.Forte.getMicDevices();
      this.playbackDevices = await this.ctx.services.Forte.getPlaybackDevices();

      if (this.ctx.services.Forte.getMidiOutputDevices) {
        this.midiOutputDevices =
          await this.ctx.services.Forte.getMidiOutputDevices();
      }

      if (this.ctx.services.CameraSvc?.getVideoDevices) {
        try {
          this.cameraDevices =
            await this.ctx.services.CameraSvc.getVideoDevices();
        } catch (error) {
          console.warn("Could not enumerate cameras:", error);
          this.cameraDevices = [];
        }
      }

      this.updateServers =
        await window.desktopIntegration.ipc.invoke("get-update-servers");
      this.versionInformation = await window.version.getVersionInformation();

      const foundLibs = await this.ctx.services.FsSvc.findEncoreLibraries();
      const activeLib = foundLibs.find(
        (l) => l.path === this.ctx.config.libraryPath,
      );
      this.currentManifest = activeLib
        ? activeLib.manifest
        : { title: "Unknown", description: "No metadata available." };

      await this.buildSettingsMap();
    } catch (error) {
      console.error("Setup background load error:", error);
    } finally {
      this.setupState.isDataLoaded = true;

      if (this.setupState.view === "loading") {
        this.transitionTo("dashboard");
      }
    }
  }

  /**
   * Cleans up the view and reverts system back to menu mode.
   */
  exitSetup() {
    if (this.previewSyncFrame) cancelAnimationFrame(this.previewSyncFrame);
    if (this.setupState.manualCalib?.active) this.exitManualCalibration();

    this.setupState.textEdit = null;
    this.setupState.textEditValue = "";
    this.setupState.previewingCamera = false;
    this.textEditInput = null;

    this.ctx.root.ui.setMode("menu");

    const resumeBgv = this.bgvSuspended;
    this.bgvSuspended = false;

    this.ctx.root.library.init().then(async () => {
      if (resumeBgv) {
        await this.ctx.modules.bgv.updatePlaylistForCategory();
      }
    });
  }

  async verifyPin(input) {
    const pinData = this.ctx.config.security?.pinData;
    if (!pinData) return input === "0000";
    try {
      const res = await fetch(
        `http://127.0.0.1:${this.ctx.state.actualPort}/auth/verify-hash`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            password: input,
            salt: pinData.salt,
            hash: pinData.hash,
          }),
        },
      );
      const data = await res.json();
      return data.valid;
    } catch (e) {
      console.error("PIN Verification Error:", e);
      return false;
    }
  }

  async createPinHash(input) {
    try {
      const res = await fetch(
        `http://127.0.0.1:${this.ctx.state.actualPort}/auth/create-hash`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: input }),
        },
      );
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  getSubmenuItems(menuId) {
    const menu = this.SUBMENUS[menuId];
    if (!menu) return [];
    if (menu.groups) {
      return menu.groups.flatMap((g) => g.items);
    }
    return menu.items || [];
  }

  getMidiPortConfig(port) {
    const devs = this.ctx.config.audioConfig?.midiOutputDevices;
    if (Array.isArray(devs) && devs[port] !== undefined) return devs[port];
    if (port === 0)
      return this.ctx.config.audioConfig?.midiOutputDevice || "internal";
    return "none";
  }

  updateMidiPortConfig(port, value) {
    this.ctx.config.audioConfig ??= {};
    this.ctx.config.audioConfig.midiOutputDevices ??= [
      this.ctx.config.audioConfig.midiOutputDevice || "internal",
      "none",
      "none",
      "none",
    ];
    this.ctx.config.audioConfig.midiOutputDevices[port] = value;
    if (port === 0) {
      this.ctx.config.audioConfig.midiOutputDevice = value;
      window.config.setItem("audioConfig.midiOutputDevice", value);
    }
    window.config.setItem(
      "audioConfig.midiOutputDevices",
      this.ctx.config.audioConfig.midiOutputDevices,
    );
    if (this.ctx.services.Forte.setMidiOutputDevice) {
      this.ctx.services.Forte.setMidiOutputDevice(value, port);
    }
    this.renderView();
  }

  async buildSettingsMap() {
    const isEmbedded = await hasPlatformHint("embedded");
    this.DASHBOARD_TILES = [
      { id: "library", label: "Library & Storage", icon: "folder" },
      ...(isEmbedded
        ? []
        : [{ id: "sync", label: "Network Sync", icon: "cloud-download" }]),
      { id: "audio", label: "Sound Settings", icon: "volume-high" },
      { id: "mic", label: "Mic & Scoring Settings", icon: "mic" },
      { id: "video", label: "Video Settings", icon: "tv" },
      { id: "musicbox", label: "Music Box", icon: "musical-notes" },
      ...(isEmbedded
        ? []
        : [{ id: "discord", label: "Discord Settings", icon: "logo-discord" }]),
      ...(isEmbedded
        ? []
        : [{ id: "retail", label: "Retail Settings", icon: "card" }]),
      { id: "security", label: "User Security", icon: "lock-closed" },
      {
        id: "firmware",
        label: "About & Update",
        icon: "information-circle",
      },
      { id: "exit", label: "Exit Setup", icon: "log-out" },
    ];

    const micOptions = this.micDevices.map((d) => ({
      label: d.label || "Default",
      value: d.deviceId,
    }));
    const playbackOptions = this.playbackDevices.map((d) => ({
      label: d.label || "Default",
      value: d.deviceId,
    }));

    const libraryNumberSounds =
      this.currentManifest?.additionalContents?.numberSounds;
    const libraryNumberSoundCount = Array.isArray(libraryNumberSounds)
      ? libraryNumberSounds.filter((value) => Boolean(value)).length
      : Object.values(libraryNumberSounds || {}).filter((value) =>
          Boolean(value),
        ).length;

    const savedCameraDeviceId =
      this.ctx.config.videoConfig?.cameraDeviceId || "";
    const cameraOptions = [
      { label: "System Default Camera", value: "" },
      ...(this.cameraDevices || []).map((d, index) => ({
        label: d.label?.trim() || `Camera ${index + 1}`,
        value: d.deviceId,
      })),
    ];

    if (
      savedCameraDeviceId &&
      !cameraOptions.some((option) => option.value === savedCameraDeviceId)
    ) {
      cameraOptions.push({
        label: "Saved Camera (unavailable)",
        value: savedCameraDeviceId,
      });
    }

    // Hardware devices only (excludes "internal")
    const hardwareMidiDevices =
      this.midiOutputDevices && this.midiOutputDevices.length > 0
        ? this.midiOutputDevices
            .filter((d) => d.id !== "internal")
            .map((d) => ({
              label: d.name || `MIDI Device (${d.id})`,
              value: d.id,
            }))
        : [];

    const mainMidiOptions = [
      { label: "Internal Synthesizer", value: "internal" },
      ...hardwareMidiDevices,
    ];

    const secondaryPortOptions = [
      { label: "None", value: "none" },
      ...hardwareMidiDevices,
    ];

    const isExternalOutput = this.getMidiPortConfig(0) !== "internal";

    const serverOptions =
      this.updateServers && this.updateServers.length > 0
        ? this.updateServers.map((s) => ({ label: s.host, value: s.id }))
        : [{ label: "No servers found", value: "none" }];

    if (
      !this.setupState.selectedServerId ||
      !serverOptions.find((o) => o.value === this.setupState.selectedServerId)
    ) {
      this.setupState.selectedServerId = serverOptions[0].value;
    }

    this.SUBMENUS = {
      library: {
        title: "Library Configuration",
        groups: [
          {
            title: "Library Information",
            items: [
              {
                id: "title",
                label: "Library Name",
                type: "info",
                get: () => this.currentManifest?.title || "Unknown",
              },
              {
                id: "desc",
                label: "Description",
                type: "info-action",
                get: () => this.currentManifest?.description || "N/A",
                action: () => {
                  this.setupState.dialog = {
                    title: "Library Description",
                    content:
                      this.currentManifest?.description ||
                      "No description provided by this library.",
                  };
                  this.renderView();
                },
              },
              {
                id: "path",
                label: "Path",
                type: "info",
                get: () => this.ctx.config.libraryPath || "Not Set",
              },
            ],
          },
          {
            title: "Storage Management",
            items: [
              {
                id: "scan",
                label: "Rescan & Change Library",
                type: "action",
                action: async () => await this.handleLibraryScan(),
              },
            ],
          },
        ],
      },
      ...(isEmbedded
        ? {}
        : {
            retail: {
              title: "Retail Settings",
              groups: [
                {
                  title: "Retail Mode",
                  items: [
                    {
                      id: "retail_enabled",
                      label: "Enable Retail Mode",
                      type: "select",
                      options: [
                        { value: false, label: "Disabled" },
                        { value: true, label: "Enabled" },
                      ],
                      get: () => this.ctx.root.retail?.enabled ?? false,
                      set: (v) => {
                        this.ctx.root.retail?.setEnabled(v);
                        this.ctx.config.retailConfig ??= {};
                        this.ctx.config.retailConfig.enabled = v;
                        this.renderView();
                      },
                    },
                    {
                      id: "retail_unit",
                      label: "Credit Represents",
                      type: "select",
                      options: [
                        { value: "songs", label: "Song Count" },
                        { value: "time", label: "Session Time" },
                      ],
                      get: () => this.ctx.root.retail?.creditUnit ?? "songs",
                      set: (v) => {
                        this.ctx.root.retail?.setCreditUnit(v);
                        this.ctx.config.retailConfig ??= {};
                        this.ctx.config.retailConfig.creditUnit = v;
                        this.renderView();
                      },
                    },
                    {
                      id: "retail_value",
                      label: "Credit Value (songs or minutes)",
                      type: "range",
                      min: 1,
                      max: 60,
                      step: 1,
                      get: () => this.ctx.root.retail?.creditValue ?? 1,
                      set: (v) => {
                        this.ctx.root.retail?.setCreditValue(v);
                        this.ctx.config.retailConfig ??= {};
                        this.ctx.config.retailConfig.creditValue = v;
                      },
                    },
                    {
                      id: "retail_boot_video_on_credits",
                      label: "Play Boot Video on Credits",
                      type: "select",
                      options: [
                        { value: false, label: "Disabled" },
                        { value: true, label: "Enabled" },
                      ],
                      get: () =>
                        this.ctx.root.retail?.playBootVideoOnCredits ?? false,
                      set: (v) => {
                        this.ctx.root.retail?.setPlayBootVideoOnCredits(v);
                        this.ctx.config.retailConfig ??= {};
                        this.ctx.config.retailConfig.playBootVideoOnCredits = v;
                        this.renderView();
                      },
                    },
                  ],
                },
                {
                  title: "Balance Management",
                  items: [
                    {
                      id: "retail_open_cashier",
                      label: "Open Cashier Portal",
                      type: "action",
                      action: () => {
                        window.desktopIntegration.ipc.send("open-cashier");
                        this.showToast("Opening Cashier...", "info");
                      },
                    },
                  ],
                },
              ],
            },
          }),
      ...(isEmbedded
        ? {}
        : {
            sync: {
              title: "Network Sync",
              groups: [
                {
                  title: "Server Configuration",
                  items: [
                    {
                      id: "server_select",
                      label: "Target Update Server",
                      type: "select",
                      options: serverOptions,
                      get: () => this.setupState.selectedServerId,
                      set: (v) => (this.setupState.selectedServerId = v),
                    },
                    {
                      id: "refresh_servers",
                      label: "Refresh Server List",
                      type: "action",
                      action: async () => {
                        this.showToast("Refreshing...", "info");
                        this.updateServers =
                          await window.desktopIntegration.ipc.invoke(
                            "get-update-servers",
                          );
                        await this.buildSettingsMap();
                        this.renderView();
                      },
                    },
                  ],
                },
                {
                  title: "Sync Actions",
                  items: [
                    {
                      id: "start_sync",
                      label: "Start Network Download",
                      type: "action",
                      action: () => this.startNetworkSync(),
                    },
                  ],
                },
              ],
            },
          }),
      audio: {
        title: "Sound Settings",
        groups: [
          {
            title: "Output & Engine",
            items: [
              {
                id: "out_device",
                label: "Main Audio Output",
                type: "select",
                options: playbackOptions,
                get: () =>
                  this.ctx.config.audioConfig?.mix?.instrumental
                    ?.outputDevice || "default",
                set: (v) => {
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.mix ??= {};
                  this.ctx.config.audioConfig.mix.instrumental ??= {};
                  this.ctx.config.audioConfig.mix.instrumental.outputDevice = v;
                  window.config.setItem(
                    "audioConfig.mix.instrumental.outputDevice",
                    v,
                  );
                  this.ctx.services.Forte.setPlaybackDevice(v);
                },
              },
              {
                id: "midi_out_port_1",
                label: "Main MIDI Output",
                type: "select",
                options: mainMidiOptions,
                get: () => this.getMidiPortConfig(0),
                set: async (v) => {
                  this.updateMidiPortConfig(0, v);
                  await this.buildSettingsMap();
                  if (
                    this.setupState.submenuIndex >=
                    this.getSubmenuItems(this.setupState.activeMenuId).length
                  ) {
                    this.setupState.submenuIndex = 0;
                  }
                  this.renderView();
                },
              },
              ...(isExternalOutput
                ? [
                    {
                      id: "midi_out_port_2",
                      label: "MIDI Port 2 (Ch. 17-32)",
                      type: "select",
                      options: secondaryPortOptions,
                      get: () => this.getMidiPortConfig(1),
                      set: (v) => this.updateMidiPortConfig(1, v),
                    },
                    {
                      id: "midi_out_port_3",
                      label: "MIDI Port 3 (Ch. 33-48)",
                      type: "select",
                      options: secondaryPortOptions,
                      get: () => this.getMidiPortConfig(2),
                      set: (v) => this.updateMidiPortConfig(2, v),
                    },
                    {
                      id: "midi_out_port_4",
                      label: "MIDI Port 4 (Ch. 49-64)",
                      type: "select",
                      options: secondaryPortOptions,
                      get: () => this.getMidiPortConfig(3),
                      set: (v) => this.updateMidiPortConfig(3, v),
                    },
                  ]
                : []),
              {
                id: "rescan_midi_devices",
                label: "Rescan MIDI Ports",
                type: "action",
                action: async () => {
                  this.showToast("Scanning for MIDI devices...", "info");
                  if (this.ctx.services.Forte.getMidiOutputDevices) {
                    this.midiOutputDevices =
                      await this.ctx.services.Forte.getMidiOutputDevices();
                  }
                  await this.buildSettingsMap();
                  this.renderView();
                  this.showToast("Device list updated", "success");
                },
              },
              {
                id: "buffer_size",
                label: "Buffer Size (ms) (restart required)",
                type: "range",
                min: 10,
                max: 1000,
                step: 10,
                get: () =>
                  Math.round(
                    (this.ctx.config.audioConfig?.bufferSize ?? 0.1) * 1000,
                  ),
                set: (v) => {
                  const val = v / 1000;
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.bufferSize = val;
                  window.config.setItem("audioConfig.bufferSize", val);
                },
              },
              {
                id: "vol",
                label: "Master Volume",
                type: "range",
                min: 0,
                max: 100,
                step: 5,
                get: () =>
                  Math.round(
                    (this.ctx.config.audioConfig?.mix?.instrumental?.volume ??
                      1) * 100,
                  ),
                set: (v) => {
                  const val = v / 100;
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.mix ??= {};
                  this.ctx.config.audioConfig.mix.instrumental ??= {};
                  this.ctx.config.audioConfig.mix.instrumental.volume = val;
                  window.config.setItem(
                    "audioConfig.mix.instrumental.volume",
                    val,
                  );
                  this.ctx.services.Forte.setTrackVolume(val);
                },
              },
              {
                id: "persist_guide_melody",
                label: "Remember Guide Melody",
                type: "select",
                options: [
                  { value: false, label: "No" },
                  { value: true, label: "Yes" },
                ],
                get: () =>
                  Boolean(
                    this.ctx.root.input?.persistGuideMelody ??
                    this.ctx.config.audioConfig?.guideMelodyPersistent,
                  ),
                set: (v) => {
                  this.ctx.root.input?.setGuideMelodyPersistence?.(v);
                },
              },
              {
                id: "test",
                label: "Test Audio Output",
                type: "action",
                action: () => {
                  this.ctx.services.Forte.stopSfx();
                  this.ctx.services.Forte.playSfx(
                    "/assets/audio/Uta wa I Love You (I Sing I Love You) [Encore Karaoke Jingle].mid",
                  );
                  this.showToast("Playing test sound...", "info");
                },
              },
            ],
          },
          {
            title: "SoundFont Synthesis",
            items: [
              {
                id: "soundfont_mode",
                label: "SoundFont Source",
                type: "select",
                options: [
                  { value: "default", label: "Internal Default" },
                  { value: "library", label: "Library Provided" },
                  ...(isEmbedded
                    ? []
                    : [{ value: "custom", label: "Custom Path" }]),
                ],
                get: () => {
                  const ac = this.ctx.config.audioConfig;
                  if (ac?.soundfontMode) return ac.soundfontMode;
                  return ac?.useLibraryFont !== false ? "library" : "default";
                },
                set: async (v) => {
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.soundfontMode = v;
                  this.ctx.config.audioConfig.useLibraryFont = v === "library";

                  window.config.setItem("audioConfig.soundfontMode", v);
                  window.config.setItem(
                    "audioConfig.useLibraryFont",
                    v === "library",
                  );

                  let soundFontUrl = "/libs/soundfonts/SAM2634.sf3";
                  let shouldLoad = true;

                  if (
                    v === "library" &&
                    this.currentManifest?.additionalContents?.soundFont
                  ) {
                    const soundFontPath = pathJoin([
                      this.ctx.config.libraryPath,
                      this.currentManifest.additionalContents.soundFont,
                    ]);
                    const url =
                      await NetworkingUtility.getFileLink(soundFontPath);
                    soundFontUrl = url.href;
                  } else if (v === "custom") {
                    if (this.ctx.config.audioConfig.customSoundfontPath) {
                      const url = await NetworkingUtility.getFileLink(
                        this.ctx.config.audioConfig.customSoundfontPath,
                      );
                      soundFontUrl = url.href;
                    } else {
                      this.showToast("Please set a custom path below", "info");
                      shouldLoad = false;
                    }
                  }

                  if (shouldLoad) {
                    this.showToast("Loading soundfont...", "info");
                    try {
                      const result =
                        await this.ctx.services.Forte.loadSoundFont(
                          soundFontUrl,
                        );
                      if (result != false) {
                        this.showToast("Loaded successfully", "success");
                      }
                    } catch (err) {
                      console.error("Soundfont change failed", err);
                      this.showToast("Failed to load soundfont", "error");
                    }
                  }
                  this.renderView();
                },
              },
              ...(isEmbedded
                ? []
                : [
                    {
                      id: "custom_soundfont_path",
                      label: "SoundFont Path (Click to Browse)",
                      type: "info-action",
                      get: () => {
                        const p =
                          this.ctx.config.audioConfig?.customSoundfontPath;
                        if (!p) return "Not Set";
                        return p.length > 35 ? "..." + p.slice(-32) : p;
                      },
                      action: async () => {
                        const filePath =
                          await window.desktopIntegration.ipc.invoke(
                            "select-soundfont-file",
                          );

                        if (filePath) {
                          this.ctx.config.audioConfig ??= {};
                          this.ctx.config.audioConfig.customSoundfontPath =
                            filePath;
                          this.ctx.config.audioConfig.soundfontMode = "custom";
                          this.ctx.config.audioConfig.useLibraryFont = false;

                          window.config.setItem(
                            "audioConfig.customSoundfontPath",
                            filePath,
                          );
                          window.config.setItem(
                            "audioConfig.soundfontMode",
                            "custom",
                          );
                          window.config.setItem(
                            "audioConfig.useLibraryFont",
                            false,
                          );

                          this.showToast("Loading custom soundfont...", "info");

                          const url =
                            await NetworkingUtility.getFileLink(filePath);

                          try {
                            await this.ctx.services.Forte.loadSoundFont(
                              url.href,
                            );
                            this.showToast("Loaded successfully", "success");
                            this.renderView();
                          } catch (err) {
                            console.error(
                              "Failed to load custom soundfont:",
                              err,
                            );
                            this.showToast("Failed to load soundfont", "error");
                          }
                        }
                      },
                    },
                  ]),
            ],
          },
          {
            title: "Sound Effects & Audio Cues",
            items: [
              {
                id: "enable_nav_sfx",
                label: "Enable Navigation Sounds",
                type: "select",
                options: [
                  { value: false, label: "No" },
                  { value: true, label: "Yes" },
                ],
                get: () => this.ctx.config.audioConfig?.enableNavSfx ?? true,
                set: (v) => {
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.enableNavSfx = v;
                  this.ctx.state.isNavSfxEnabled = v;
                  window.config.setItem("audioConfig.enableNavSfx", v);
                },
              },
              {
                id: "enable_number_sfx",
                label: "Enable Number Keypad Sounds",
                type: "select",
                options: [
                  { value: false, label: "No" },
                  { value: true, label: "Yes" },
                ],
                get: () => this.ctx.config.audioConfig?.enableNumberSfx ?? true,
                set: (v) => {
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.enableNumberSfx = v;
                  this.ctx.state.isNumberSfxEnabled = v;
                  window.config.setItem("audioConfig.enableNumberSfx", v);
                },
              },
              {
                id: "number_sounds_source",
                label: "Number Sounds Source",
                type: "select",
                options: [
                  { value: "default", label: "Internal Default" },
                  {
                    value: "library",
                    label:
                      libraryNumberSoundCount > 0
                        ? `Library Provided (${libraryNumberSoundCount}/10)`
                        : "Library Provided (0/10)",
                  },
                ],
                get: () => {
                  const mode = this.ctx.config.audioConfig?.numberSoundsMode;
                  if (mode) return mode;
                  return libraryNumberSoundCount > 0 ? "library" : "default";
                },
                set: (v) => {
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.numberSoundsMode = v;
                  window.config.setItem("audioConfig.numberSoundsMode", v);
                },
              },
              {
                id: "enable_score_fanfare",
                label: "Enable Score Fanfare",
                type: "select",
                options: [
                  { value: false, label: "No" },
                  { value: true, label: "Yes" },
                ],
                get: () =>
                  this.ctx.config.audioConfig?.enableScoreFanfare ?? true,
                set: (v) => {
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.enableScoreFanfare = v;
                  this.ctx.state.isScoreFanfareEnabled = v;
                  window.config.setItem("audioConfig.enableScoreFanfare", v);
                },
              },
              {
                id: "enable_score_narration",
                label: "Enable Score Narration",
                type: "select",
                options: [
                  { value: false, label: "No" },
                  { value: true, label: "Yes" },
                ],
                get: () =>
                  this.ctx.config.audioConfig?.enableScoreNarration ?? true,
                set: (v) => {
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.enableScoreNarration = v;
                  this.ctx.state.isScoreNarrationEnabled = v;
                  window.config.setItem("audioConfig.enableScoreNarration", v);
                },
              },
            ],
          },
        ],
      },
      mic: {
        title: "Mic & Scoring Settings",
        groups: [
          {
            title: "Microphone Input",
            items: [
              {
                id: "device",
                label: "Microphone",
                type: "select",
                options: micOptions,
                get: () =>
                  this.ctx.config.audioConfig?.mix?.scoring?.inputDevice ||
                  "default",
                set: (v) => {
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.mix ??= {};
                  this.ctx.config.audioConfig.mix.scoring ??= {};
                  this.ctx.config.audioConfig.mix.scoring.inputDevice = v;
                  window.config.setItem(
                    "audioConfig.mix.scoring.inputDevice",
                    v,
                  );
                  this.ctx.services.Forte.setMicDevice(v);
                },
              },
              {
                id: "enable_monitor",
                label: "Enable Monitoring",
                type: "select",
                options: [
                  { value: false, label: "Disabled" },
                  { value: true, label: "Enabled" },
                ],
                get: () =>
                  this.ctx.config.audioConfig?.enableMicMonitor ?? false,
                set: (v) => {
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.enableMicMonitor = v;
                  window.config.setItem("audioConfig.enableMicMonitor", v);
                  if (this.ctx.services.Forte.setMicMonitorEnabled)
                    this.ctx.services.Forte.setMicMonitorEnabled(v);
                },
              },
            ],
          },
          {
            title: "Scoring Engine",
            items: [
              {
                id: "enable_scoring",
                label: "Enable Scoring",
                type: "select",
                options: [
                  { value: false, label: "Disabled" },
                  { value: true, label: "Enabled" },
                ],
                get: () =>
                  this.ctx.state.isSessionActive ||
                  (this.ctx.config.audioConfig?.enableScoring ?? true),
                set: (v) => {
                  if (this.ctx.state.isSessionActive) {
                    if (this.ctx.services.Forte.setScoringEnabled) {
                      this.ctx.services.Forte.setScoringEnabled(true);
                    }
                    return;
                  }
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.enableScoring = v;
                  window.config.setItem("audioConfig.enableScoring", v);
                  if (this.ctx.services.Forte.setScoringEnabled) {
                    this.ctx.services.Forte.setScoringEnabled(v);
                  }
                },
              },
              {
                id: "enable_score_hud",
                label: "Display Live Score",
                type: "select",
                options: [
                  { value: false, label: "No" },
                  { value: true, label: "Yes" },
                ],
                get: () => this.ctx.config.audioConfig?.enableScoreHud ?? true,
                set: (v) => {
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.enableScoreHud = v;
                  this.ctx.state.isScoreHudEnabled = v;
                  window.config.setItem("audioConfig.enableScoreHud", v);
                },
              },
              {
                id: "guide_channel",
                label: "Guide Melody Channel",
                type: "select",
                options: [
                  { value: "auto", label: "Smart" },
                  ...Array.from({ length: 16 }, (_, i) => ({
                    value: i,
                    label: `Channel ${i + 1}`,
                  })),
                ],
                get: () => this.ctx.config.audioConfig?.guideChannel ?? "auto",
                set: (v) => {
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.guideChannel = v;
                  window.config.setItem("audioConfig.guideChannel", v);
                },
              },
              {
                id: "display_guide",
                label: "Display Guide Melody",
                type: "select",
                options: [
                  { value: false, label: "No" },
                  { value: true, label: "Yes" },
                ],
                get: () => this.ctx.config.displayGuide ?? true,
                set: (v) => {
                  this.ctx.config.displayGuide = v;
                  this.ctx.state.displayGuideMelody = v;
                  window.config.setItem("displayGuide", v);
                  if (this.ctx.services.Forte.setDisplayGuideMelody) {
                    this.ctx.services.Forte.setDisplayGuideMelody(v);
                  }
                },
              },
            ],
          },
          {
            title: "Calibration & Latency",
            items: [
              {
                id: "latency",
                label: "Mic Latency Override (ms)",
                type: "range",
                min: 0,
                max: 1000,
                step: 10,
                get: () =>
                  Math.round(
                    (this.ctx.config.audioConfig?.micLatency ?? 0) * 1000,
                  ),
                set: (v) => {
                  const val = v / 1000;
                  this.ctx.config.audioConfig ??= {};
                  this.ctx.config.audioConfig.micLatency = val;
                  window.config.setItem("audioConfig.micLatency", val);
                  this.ctx.services.Forte.setLatency(val);
                },
              },
              {
                id: "manual_calib",
                label: "Manual Calibration (Sing & Sync)",
                type: "action",
                action: () => this.startManualCalibration(),
              },
            ],
          },
        ],
      },
      video: {
        title: "Video Settings",
        groups: [
          {
            title: "Camera",
            items: [
              {
                id: "camera_bgv_launch",
                label: "Camera BGV",
                type: "select",
                options: [
                  { value: false, label: "Disabled" },
                  { value: true, label: "Enabled" },
                ],
                get: () =>
                  this.ctx.config.videoConfig?.enableCameraBGV === true,
                set: (v) => {
                  const enabled = v === true;
                  this.ctx.config.videoConfig ??= {};
                  this.ctx.config.videoConfig.enableCameraBGV = enabled;
                  window.config.setItem("videoConfig.enableCameraBGV", enabled);
                },
              },
              {
                id: "camera_device",
                label: "Physical Camera Device",
                type: "select",
                options: cameraOptions,
                get: () => this.ctx.config.videoConfig?.cameraDeviceId || "",
                set: (v) => this.setCameraDevice(v),
              },
              {
                id: "camera_refresh",
                label: "Refresh Camera List",
                type: "action",
                action: () => this.refreshCameraDevices(),
              },
              {
                id: "camera_preview",
                label: "Preview Active Camera",
                type: "action",
                action: () => this.previewCamera(),
              },
            ],
          },
          {
            title: "Display & Window",
            items: [
              ...(isEmbedded
                ? []
                : [
                    {
                      id: "fullscreen",
                      label: "Window Mode on Boot",
                      type: "select",
                      options: [
                        { value: false, label: "Windowed" },
                        { value: true, label: "Fullscreen" },
                      ],
                      get: () => this.ctx.config.fullscreenEnabled ?? false,
                      set: async (v) => {
                        const fullscreenEnabled = v;
                        this.ctx.config.fullscreenEnabled = fullscreenEnabled;
                        window.config.setItem(
                          "fullscreenEnabled",
                          fullscreenEnabled,
                        );
                        await window.fullscreen.set(fullscreenEnabled);
                        this.renderView();
                      },
                    },
                  ]),
              {
                id: "zoom",
                label: "Display Zoom (%)",
                type: "range",
                min: 50,
                max: 180,
                step: 5,
                get: () =>
                  Math.round(
                    (this.ctx.config.zoomLevel ??
                      this.ctx.config.zoomFactor ??
                      0.85) * 100,
                  ),
                set: async (v) => {
                  const zoomPercent = Math.max(50, Math.min(180, v));
                  const zoomValue = zoomPercent / 100;
                  this.ctx.config.zoomLevel = zoomValue;
                  await window.zoom.set(zoomValue);
                  this.renderView();
                },
              },
              {
                id: "number_entry_info_bar",
                label: "Song Number Entry Mode",
                type: "select",
                options: [
                  { value: false, label: "Full Screen" },
                  { value: true, label: "Info Bar" },
                ],
                get: () => this.ctx.config.numberEntryInInfoBar ?? false,
                set: (v) => {
                  this.ctx.config.numberEntryInInfoBar = v;
                  this.ctx.state.numberEntryInInfoBar = v;
                  window.config.setItem("numberEntryInInfoBar", v);
                },
              },
              {
                id: "display_qr",
                label: "Show Remote QR Code",
                type: "select",
                options: [
                  { value: false, label: "Hidden" },
                  { value: true, label: "Visible" },
                ],
                get: () => this.ctx.config.displayQrCode ?? true,
                set: (v) => {
                  this.ctx.config.displayQrCode = v;
                  window.config.setItem("displayQrCode", v);

                  if (this.ctx.root.network) {
                    this.ctx.root.network.refreshQRCode();
                  }
                },
              },
              {
                id: "display_indicators",
                label: "Show System Indicators",
                type: "select",
                options: [
                  { value: false, label: "Hidden" },
                  { value: true, label: "Visible" },
                ],
                get: () => this.ctx.config.displaySystemIndicators ?? true,
                set: (v) => {
                  this.ctx.config.displaySystemIndicators = v;
                  window.config.setItem("displaySystemIndicators", v);

                  if (
                    this.ctx.root.ui &&
                    this.ctx.root.ui.updateSystemIndicatorsVisibility
                  ) {
                    this.ctx.root.ui.updateSystemIndicatorsVisibility();
                  }
                },
              },
              {
                id: "display_format_indicator",
                label: "Show Format Indicator",
                type: "select",
                options: [
                  { value: false, label: "Hidden" },
                  { value: true, label: "Visible" },
                ],
                get: () => this.ctx.config.displayFormatIndicator !== false,
                set: (v) => {
                  this.ctx.config.displayFormatIndicator = v;
                  window.config.setItem("displayFormatIndicator", v);
                  if (!v && this.ctx.dom.formatIndicator) {
                    this.ctx.dom.formatIndicator.styleJs({ opacity: "0" });
                  }
                },
              },
              {
                id: "idle_greeting",
                label: "Idle Greeting Message",
                type: "text",
                maxLength: 120,
                title: "IDLE GREETING",
                description:
                  "Text greeting shown while idle. Press Enter for a new line. Leave it blank to hide it.",
                placeholder: "Minahal ang Di Mahal Videoke\n0917 123 4567",
                footerHint: [
                  { key: "CTRL+ENTER", label: "Save" },
                  { key: "ESC", label: "Cancel" },
                ],
                saveToast: "Greeting saved",
                clearToast: "Greeting hidden",
                get: () => this.ctx.config.idleGreeting || "",
                set: (v) => {
                  const value = String(v ?? "")
                    .replace(/\r\n?/g, "\n")
                    .trim()
                    .slice(0, 120);
                  this.ctx.config.idleGreeting = value;
                  window.config.setItem("idleGreeting", value);
                  this.ctx.root.ui?.startBumperCycle?.();
                },
              },
            ],
          },
          {
            title: "Lyrics",
            items: [
              {
                id: "lyric_case",
                label: "Lyric Text Case",
                type: "select",
                options: [
                  { value: "original", label: "Original" },
                  { value: "uppercase", label: "UPPERCASE" },
                  { value: "lowercase", label: "lowercase" },
                  { value: "sentence", label: "Sentence case" },
                ],
                get: () => this.ctx.config.videoConfig?.lyricCase || "original",
                set: (v) => {
                  this.ctx.config.videoConfig ??= {};
                  this.ctx.config.videoConfig.lyricCase = v;
                  window.config.setItem("videoConfig.lyricCase", v);

                  if (this.ctx.modules.lyrics) {
                    this.ctx.modules.lyrics.requestCanvasCacheUpdate = true;
                    if (this.ctx.state.mode === "player") {
                      this.ctx.modules.lyrics.calculateLyricLayout();
                    }
                  }
                },
              },
              {
                id: "preview_lyrics",
                label: "Customize Display (Play Song)",
                type: "action",
                action: () => {
                  this.setupState.lyricPickerInput = "";
                  this.setupState.view = "lyric_picker";
                  this.renderView();
                },
              },
            ],
          },
          {
            title: "Video Synchronization & Playback",
            items: [
              {
                id: "bgv_fill_mode",
                label: "BGV Aspect Ratio / Fill Mode",
                type: "select",
                options: [
                  { value: "fill", label: "Stretch" },
                  { value: "cover", label: "Crop & Zoom" },
                  { value: "contain", label: "Fit Screen" },
                ],
                get: () => this.ctx.config.videoConfig?.bgvFillMode || "cover",
                set: (v) => {
                  this.ctx.config.videoConfig ??= {};
                  this.ctx.config.videoConfig.bgvFillMode = v;
                  window.config.setItem("videoConfig.bgvFillMode", v);
                  if (this.ctx.modules.bgv?.setFillMode) {
                    this.ctx.modules.bgv.setFillMode(v);
                  }
                },
              },
              {
                id: "sync",
                label: "Video Sync Offset (ms)",
                type: "range",
                min: -1000,
                max: 1000,
                step: 10,
                get: () => this.ctx.config.videoConfig?.syncOffset ?? 0,
                set: (v) => {
                  this.ctx.config.videoConfig ??= {};
                  this.ctx.config.videoConfig.syncOffset = v;
                  window.config.setItem("videoConfig.syncOffset", v);
                },
              },
              {
                id: "preview",
                label: "Preview & Calibrate Sync",
                type: "action",
                action: () => this.startVideoPreview(),
              },
              {
                id: "interlude_display",
                label: "Interlude Display",
                type: "select",
                options: [
                  { value: "box", label: "Interlude Box" },
                  { value: "image", label: "Interlude Images" },
                  { value: "none", label: "None" },
                ],
                get: () => {
                  const display = this.ctx.config.videoConfig?.interludeDisplay;
                  if (
                    display === "box" ||
                    display === "image" ||
                    display === "none"
                  ) {
                    return display;
                  }
                  if (this.ctx.config.videoConfig?.hideInterludeBox) {
                    return "none";
                  }
                  const paths =
                    this.ctx.root.library?.libraryInfo?.manifest
                      ?.additionalContents?.interludeImages;
                  const hasImages =
                    Array.isArray(paths) && paths.some((p) => p);
                  return hasImages ? "image" : "box";
                },
                set: (v) => {
                  this.ctx.config.videoConfig ??= {};
                  this.ctx.config.videoConfig.interludeDisplay = v;
                  window.config.setItem("videoConfig.interludeDisplay", v);
                  this.ctx.modules.lyrics?.applyInterludeVisibility?.();
                },
              },
              {
                id: "enable_extra_interludes",
                label: "Potentially NSFW Interludes (Requires Restart)",
                type: "select",
                options: [
                  { value: false, label: "No" },
                  { value: true, label: "Yes" },
                ],
                get: () => this.ctx.config.enableEasterEggInterludes ?? false,
                set: (v) => {
                  this.ctx.config.enableEasterEggInterludes = v;
                  this.ctx.state.isEasterEggInterludeEnabled = v;
                  window.config.setItem("enableEasterEggInterludes", v);
                },
              },
            ],
          },
        ],
      },
      musicbox: {
        title: "Music Box",
        groups: [
          {
            title: "Automatic Playback",
            items: [
              {
                id: "musicbox_enabled",
                label: "Enable Music Box",
                type: "select",
                options: [
                  { value: false, label: "Disabled" },
                  { value: true, label: "Enabled" },
                ],
                get: () => this.ctx.config.musicBoxConfig?.enabled === true,
                set: (v) => {
                  this.ctx.config.musicBoxConfig ??= {};
                  this.ctx.config.musicBoxConfig.enabled = v;
                  window.config.setItem("musicBoxConfig.enabled", v);
                  if (v) this.ctx.root.musicBox?.scheduleStart();
                  else this.ctx.root.musicBox?.stop();
                  this.renderView();
                },
              },
              {
                id: "musicbox_wait_time",
                label: "Wait Time (seconds)",
                type: "range",
                min: 5,
                max: 600,
                step: 5,
                get: () => this.ctx.root.musicBox?.getWaitSeconds() ?? 60,
                set: (v) => {
                  this.ctx.config.musicBoxConfig ??= {};
                  this.ctx.config.musicBoxConfig.waitSeconds = v;
                  window.config.setItem("musicBoxConfig.waitSeconds", v);
                  this.ctx.root.musicBox?.scheduleStart();
                },
              },
              {
                id: "musicbox_volume",
                label: "Volume",
                type: "range",
                min: 0,
                max: 100,
                step: 5,
                get: () =>
                  Math.round(
                    (this.ctx.root.musicBox?.getVolume() ?? 0.5) * 100,
                  ),
                set: (v) => {
                  const val = v / 100;
                  this.ctx.config.musicBoxConfig ??= {};
                  this.ctx.config.musicBoxConfig.volume = val;
                  window.config.setItem("musicBoxConfig.volume", val);
                  this.ctx.root.musicBox?.applyVolume?.();
                },
              },
            ],
          },
        ],
      },
      ...(isEmbedded
        ? {}
        : {
            discord: {
              title: "Discord Settings",
              groups: [
                {
                  title: "Rich Presence",
                  items: [
                    {
                      id: "discord_rpc_enabled",
                      label: "Discord Rich Presence",
                      type: "select",
                      options: [
                        { value: false, label: "Disabled" },
                        { value: true, label: "Enabled" },
                      ],
                      get: () => this.ctx.config.discordRpcEnabled !== false,
                      set: (v) => {
                        this.ctx.config.discordRpcEnabled = v;
                        window.desktopIntegration.ipc.send(
                          "discord-rpc-set-enabled",
                          v,
                        );
                        this.renderView();
                      },
                    },
                    {
                      id: "discord_rpc_show_playback_info",
                      label: "Show Playback Information",
                      type: "select",
                      options: [
                        { value: false, label: "Hidden" },
                        { value: true, label: "Visible" },
                      ],
                      get: () =>
                        this.ctx.config.discordRpcShowPlaybackInfo !== false,
                      set: (v) => {
                        this.ctx.config.discordRpcShowPlaybackInfo = v;
                        window.desktopIntegration.ipc.send(
                          "discord-rpc-set-show-playback-info",
                          v,
                        );
                        this.renderView();
                      },
                    },
                  ],
                },
              ],
            },
          }),
      firmware: {
        title: "About & Update",
        groups: [
          {
            title: "System Information",
            items: [
              {
                id: "about_encore",
                label: "About Encore",
                type: "info-action",
                get: () => "Click or press Enter to view",
                action: () => {
                  this.setupState.showingVersionCard = true;
                  this.renderView();
                },
              },
              {
                id: "oss_licenses",
                label: "Open Source Licenses",
                type: "info-action",
                get: () => "Click or press Enter to view",
                action: async () => {
                  if (!this.setupState.licensesData) {
                    try {
                      const res = await fetch("/assets/licenses.json");
                      const data = await res.json();
                      this.setupState.licensesData = Object.keys(data).map(
                        (key) => ({
                          name: key,
                          ...data[key],
                        }),
                      );
                    } catch (e) {
                      this.showToast("Failed to load licenses", "error");
                      return;
                    }
                  }
                  this.setupState.showingLicenses = true;
                  this.renderView();
                },
              },
            ],
          },
          ...(isEmbedded
            ? []
            : [
                {
                  title: "Software Updates",
                  items: [
                    {
                      id: "check_on_startup",
                      label: "Notify Updates on Startup",
                      type: "select",
                      options: [
                        { value: false, label: "No" },
                        { value: true, label: "Yes" },
                      ],
                      get: () => this.ctx.config.checkUpdatesOnStartup ?? true,
                      set: (v) => {
                        this.ctx.config.checkUpdatesOnStartup = v;
                        window.config.setItem("checkUpdatesOnStartup", v);
                      },
                    },
                    {
                      id: "release_channel",
                      label: "Release Channel",
                      type: "select",
                      options: [
                        { value: "RELEASE", label: "Stable" },
                        { value: "BETA", label: "Beta" },
                      ],
                      get: () =>
                        this.ctx.config.releaseChannel ??
                        this.versionInformation.channel,
                      set: (v) => {
                        this.ctx.config.releaseChannel = v;
                        window.config.setItem("releaseChannel", v);
                      },
                    },
                    {
                      id: "about_release_channels",
                      label: "About Release Channels",
                      type: "info-action",
                      get: () => "Press Enter to learn more",
                      action: () => {
                        this.setupState.dialog = {
                          title: "About Release Channels",
                          content:
                            "Encore has two release channels: The Beta (Pre-Release) channel, and the Stable channel. You get the latest features in Beta, while the Stable version gives you the most stability.",
                        };
                        this.renderView();
                      },
                    },
                    {
                      id: "check_for_updates",
                      label: "Check for Updates",
                      type: "info-action",
                      get: () => "Press Enter to check",
                      action: async () => {
                        let infoBarTimeout = setTimeout(() => {
                          this.showToast("Checking for updates...");
                        }, 1000);
                        await this.ctx.services.Updates.refreshUpdateInformation();
                        let updateInfo =
                          await this.ctx.services.Updates.getUpdateInformation();

                        clearTimeout(infoBarTimeout);

                        this.setupState.dialog = {
                          title: "Check for Updates",
                          content: "You are up to date.",
                        };

                        if (
                          updateInfo.number != this.versionInformation.number
                        ) {
                          if (
                            this.ctx.config.releaseChannel == "BETA" ||
                            updateInfo.channel == "RELEASE"
                          ) {
                            this.setupState.dialog.content = `You have a new update: v${updateInfo.number} ${updateInfo.channel} (${updateInfo.codename})`;
                          }
                        }
                        this.renderView();
                      },
                    },
                  ],
                },
              ]),
        ],
      },
    };
  }

  handleKeyDown(e) {
    if (this.setupState.isTransitioning) return;

    if (this.setupState.textEdit) {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        this.saveTextEditor();
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.closeTextEditor();
      }
      return;
    }

    if (this.setupState.view === "loading") {
      if (e.key === "Escape") this.exitSetup();
      return;
    }

    if (this.setupState.view === "lyric_picker") {
      e.preventDefault();
      if (e.key >= "0" && e.key <= "9") {
        if ((this.setupState.lyricPickerInput || "").length < 6) {
          this.setupState.lyricPickerInput =
            (this.setupState.lyricPickerInput || "") + e.key;
          this.renderView();
        }
      } else if (e.key === "Backspace") {
        this.setupState.lyricPickerInput = (
          this.setupState.lyricPickerInput || ""
        ).slice(0, -1);
        this.renderView();
      } else if (e.key === "Enter") {
        const song = this.findSongByCode(this.setupState.lyricPickerInput);
        if (song) {
          this.launchLyricPreview(song);
        } else {
          this.showToast("Song not found", "error");
        }
      } else if (e.key === "Escape") {
        this.setupState.lyricPickerInput = "";
        this.setupState.view = "submenu";
        this.renderView();
      }
      return;
    }

    if (this.setupState.manualCalib && this.setupState.manualCalib.active) {
      e.preventDefault();
      if (this.setupState.manualCalib.phase === "input") {
        if (e.key >= "0" && e.key <= "9") {
          if (this.setupState.manualCalib.songInput.length < 6) {
            this.setupState.manualCalib.songInput += e.key;
            this.renderView();
          }
        } else if (e.key === "Backspace") {
          this.setupState.manualCalib.songInput =
            this.setupState.manualCalib.songInput.slice(0, -1);
          this.renderView();
        } else if (e.key === "Enter") {
          const song = this.findSongByCode(
            this.setupState.manualCalib.songInput,
          );
          if (song) this.startCalibrationRecording(song);
        } else if (e.key === "Escape") this.exitManualCalibration();
      } else if (this.setupState.manualCalib.phase === "recording") {
        if (e.key === "Enter") this.stopCalibrationRecording();
        else if (e.key === "Escape") this.exitManualCalibration();
      } else if (this.setupState.manualCalib.phase === "playing") {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          const dir = e.key === "ArrowRight" ? 1 : -1;
          this.setupState.manualCalib.offset = Math.max(
            0,
            Math.min(1000, this.setupState.manualCalib.offset + 10 * dir),
          );
          if (this.calibOffsetDisplay)
            this.calibOffsetDisplay.text(
              `${this.setupState.manualCalib.offset} ms`,
            );
          this.updateCalibrationDelay();
        } else if (e.key === "Enter") this.saveManualCalibration();
        else if (e.key === "Escape") this.exitManualCalibration();
      }
      return;
    }

    if (this.setupState.showingLicenses) {
      if (e.key === "Escape" || e.key === "Enter") {
        this.setupState.showingLicenses = false;
        this.licensesListEl = null;
        this.renderView();
      } else if (e.key === "ArrowDown" && this.licensesListEl) {
        this.licensesListEl.scrollTop += 75;
      } else if (e.key === "ArrowUp" && this.licensesListEl) {
        this.licensesListEl.scrollTop -= 75;
      } else if (e.key === "PageDown" && this.licensesListEl) {
        this.licensesListEl.scrollTop += 400;
      } else if (e.key === "PageUp" && this.licensesListEl) {
        this.licensesListEl.scrollTop -= 400;
      }
      return;
    }

    if (this.setupState.showingVersionCard) {
      if (e.key === "Enter" || e.key === "Escape") {
        const card = document.querySelector(".setup-version-card-overlay");
        if (card && !card.classList.contains("fadeOut")) {
          card.classList.remove("fadeIn");
          card.classList.add("fadeOut");
          setTimeout(() => {
            this.setupState.showingVersionCard = false;
            this.renderView();
          }, 450);
        }
      }
      return;
    }

    if (this.setupState.previewingCamera) {
      if (e.key === "Enter" || e.key === "Escape") {
        this.closeCameraPreview();
      }
      return;
    }

    if (this.setupState.previewingVideo) {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const dir = e.key === "ArrowRight" ? 1 : -1;
        const currentOffset = this.ctx.config.videoConfig?.syncOffset || 0;
        const newOffset = Math.max(
          -1000,
          Math.min(1000, currentOffset + 10 * dir),
        );
        this.ctx.config.videoConfig ??= {};
        this.ctx.config.videoConfig.syncOffset = newOffset;
        window.config.setItem("videoConfig.syncOffset", newOffset);
        if (this.offsetDisplay)
          this.offsetDisplay.text(`${newOffset > 0 ? "+" : ""}${newOffset} ms`);
      } else if (e.key === "Enter" || e.key === "Escape") {
        this.stopVideoPreview();
      }
      return;
    }

    if (this.setupState.dialog) {
      if (e.key === "Enter" || e.key === "Escape") {
        this.setupState.dialog = null;
        this.renderView();
      }
      return;
    }

    if (e.key === "Escape") {
      if (
        this.setupState.view === "submenu" ||
        this.setupState.view === "pin_change"
      ) {
        this.ctx.services.Forte.stopSfx();
        this.transitionTo("dashboard");
      } else if (
        this.setupState.view === "dashboard" ||
        this.setupState.view === "auth" ||
        this.setupState.view === "loading"
      ) {
        this.exitSetup();
      }
      return;
    }

    if (
      this.setupState.view === "auth" ||
      this.setupState.view === "pin_change"
    ) {
      if (this.setupState.isVerifying) return;
      if (e.key >= "0" && e.key <= "9") {
        if (this.setupState.authInput.length >= 4) return;
        this.setupState.authInput += e.key;
        this.renderView();
        if (this.setupState.authInput.length === 4) {
          this.setupState.isVerifying = true;
          setTimeout(() => this.processAuth(), 200);
        }
      } else if (e.key === "Backspace") {
        this.setupState.authInput = this.setupState.authInput.slice(0, -1);
        this.renderView();
      }
      return;
    }

    if (this.setupState.view === "dashboard") {
      const cols = 2;
      const total = this.DASHBOARD_TILES.length;
      let idx = this.setupState.dashboardIndex;

      if (e.key === "ArrowRight") {
        if (idx % cols < cols - 1 && idx + 1 < total) idx++;
      } else if (e.key === "ArrowLeft") {
        if (idx % cols > 0) idx--;
      } else if (e.key === "ArrowDown") {
        if (idx + cols < total) idx += cols;
        else if (idx < total - 1) idx = total - 1;
      } else if (e.key === "ArrowUp") {
        if (idx - cols >= 0) idx -= cols;
      } else if (e.key === "Enter") {
        const selected = this.DASHBOARD_TILES[this.setupState.dashboardIndex];
        this.executeAction(selected.id);
        return;
      }

      if (idx !== this.setupState.dashboardIndex) {
        const tiles = document.querySelectorAll(".setup-tile");
        if (tiles[this.setupState.dashboardIndex]) {
          tiles[this.setupState.dashboardIndex].classList.remove("active");
        }
        if (tiles[idx]) {
          tiles[idx].classList.add("active");
          const scrollWrapper = document.querySelector(
            ".dashboard-scroll-wrapper",
          );
          const row = Math.floor(idx / cols);
          const totalRows = Math.ceil(total / cols);
          if (scrollWrapper) {
            if (row === 0) scrollWrapper.scrollTop = 0;
            else if (row === totalRows - 1)
              scrollWrapper.scrollTop = scrollWrapper.scrollHeight;
            else
              tiles[idx].scrollIntoView({
                block: "nearest",
                behavior: "auto",
              });
          }
        }
        this.setupState.dashboardIndex = idx;
      }
      return;
    }

    if (this.setupState.view === "submenu") {
      const items = this.getSubmenuItems(this.setupState.activeMenuId);
      const currentItem = items[this.setupState.submenuIndex];

      const listEl = document.querySelector(".submenu-list");
      if (listEl) this.setupState.submenuScrollTop = listEl.scrollTop;

      let newIndex = this.setupState.submenuIndex;

      if (e.key === "ArrowDown") {
        newIndex = Math.min(items.length - 1, this.setupState.submenuIndex + 1);
      } else if (e.key === "ArrowUp") {
        newIndex = Math.max(0, this.setupState.submenuIndex - 1);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const rows = document.querySelectorAll(".submenu-item");
        const activeRow = rows[this.setupState.submenuIndex];
        const dir = e.key === "ArrowRight" ? 1 : -1;

        if (currentItem.type === "range" && activeRow?._updateRange) {
          activeRow._updateRange(currentItem.get() + currentItem.step * dir);
          return;
        } else if (currentItem.type === "select" && activeRow?._updateSelect) {
          activeRow._updateSelect(dir);
          return;
        }

        this.renderView();
        return;
      } else if (e.key === "Enter") {
        if (currentItem.type === "text") {
          this.openTextEditor(currentItem);
          return;
        }
        if (
          currentItem.type === "action" ||
          currentItem.type === "info-action"
        ) {
          currentItem.action();
          return;
        }
      }

      if (newIndex !== this.setupState.submenuIndex) {
        const rows = document.querySelectorAll(".submenu-item");
        if (rows[this.setupState.submenuIndex]) {
          rows[this.setupState.submenuIndex].classList.remove("active");
        }
        if (rows[newIndex]) {
          rows[newIndex].classList.add("active");
          if (listEl) {
            if (newIndex === 0) listEl.scrollTop = 0;
            else if (newIndex === items.length - 1)
              listEl.scrollTop = listEl.scrollHeight;
            else
              rows[newIndex].scrollIntoView({
                block: "nearest",
                behavior: "smooth",
              });
          }
        }
        this.setupState.submenuIndex = newIndex;
      }
      return;
    }
  }

  parseLrc(text) {
    const regex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/;
    const wordRegex = /<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/g;
    if (!text) return [];
    return text
      .split("\n")
      .map((line) => {
        const match = line.match(regex);
        if (!match) return null;
        const fraction = match[3]
          ? parseInt(match[3].padEnd(3, "0").slice(0, 3)) / 1000
          : 0;
        const time = parseInt(match[1]) * 60 + parseInt(match[2]) + fraction;
        const txt = line.replace(regex, "").replace(wordRegex, "").trim();
        return txt ? { time, text: txt } : null;
      })
      .filter(Boolean);
  }

  async triggerLibraryBuild(showOverlay = true) {
    if (showOverlay) {
      this.setupState.buildingLibrary = true;
      this.setupState.buildProgress = { current: 0, total: 0, percentage: 0 };
      this.renderView();
    }
    const success = await this.ctx.services.FsSvc.buildSongList(
      this.ctx.config.libraryPath,
    );
    if (success) {
      this.ctx.state.songList = this.ctx.services.FsSvc.getSongList();
    }
    if (showOverlay) {
      this.setupState.buildingLibrary = false;
      this.renderView();
      if (!success) this.showToast("Failed to build song list", "error");
    }
  }

  renderBuildOverlay(container) {
    const overlay = new Html("div")
      .classOn("setup-manual-calib-overlay")
      .appendTo(container);
    new Html("h2").text("BUILDING SONG LIST").appendTo(overlay);
    new Html("p")
      .text("Scanning library files and extracting metadata...")
      .appendTo(overlay);
    const progressContainer = new Html("div")
      .styleJs({ width: "80%", maxWidth: "600px", marginTop: "2rem" })
      .appendTo(overlay);
    this.buildProgressBar = new ProgressBar({
      value: this.setupState.buildProgress.percentage,
      height: "20px",
    }).appendTo(progressContainer);
    this.buildProgressText = new Html("p")
      .styleJs({
        marginTop: "1rem",
        color: "#89cff0",
        fontSize: "1.2rem",
        fontWeight: "bold",
      })
      .text(
        `Processing: ${this.setupState.buildProgress.current} / ${this.setupState.buildProgress.total}`,
      )
      .appendTo(progressContainer);
  }

  async startNetworkSync() {
    if (
      this.setupState.selectedServerId === "none" ||
      !this.updateServers ||
      this.updateServers.length === 0
    ) {
      this.showToast("No valid servers found", "error");
      return;
    }
    if (!this.ctx.config.libraryPath) {
      this.showToast("Please set library path first", "error");
      return;
    }

    const server = this.updateServers.find(
      (s) => s.id === this.setupState.selectedServerId,
    );
    if (!server) return;

    this.setupState.syncing = true;
    this.setupState.syncProgress = {
      current: 0,
      total: 0,
      filename: "Connecting to Server...",
    };

    const formatBytes = (bytes) => {
      if (!bytes || bytes === 0) return "0.00 MB";
      return (bytes / (1024 * 1024)).toFixed(2) + " MB";
    };

    this.boundSyncProgress = (...args) => {
      const data = args.length === 2 ? args[1] : args[0];
      this.setupState.syncProgress = data;

      const pctOverall = data.total > 0 ? (data.current / data.total) * 100 : 0;
      let pctFile = 0;

      if (data.fileTotalBytes > 0)
        pctFile = (data.fileLoadedBytes / data.fileTotalBytes) * 100;
      else if (data.status === "validating") pctFile = 100;

      if (this.syncOverallText)
        this.syncOverallText.text(`File ${data.current} of ${data.total}`);
      if (this.syncProgressBarOverall)
        this.syncProgressBarOverall.setValue(pctOverall);
      if (this.syncProgressText) {
        this.syncProgressText.text(data.filename);
        if (data.status === "validating") {
          this.syncProgressText.styleJs({ color: "#ffd700" });
          this.syncFileBytesText.text("");
          this.syncProgressBarFile.setValue(100, {
            color: "#ffd700",
            opacity: 0.4,
          });
        } else {
          this.syncProgressText.styleJs({ color: "#89cff0" });
          this.syncProgressBarFile.setValue(pctFile, {
            color: "#89cff0",
            opacity: 1,
          });
          if (data.fileTotalBytes > 0)
            this.syncFileBytesText.text(
              `${formatBytes(data.fileLoadedBytes)} / ${formatBytes(data.fileTotalBytes)}`,
            );
          else
            this.syncFileBytesText.text(`${formatBytes(data.fileLoadedBytes)}`);
        }
      }
    };

    const ipc = window.desktopIntegration.ipc;
    if (ipc.on) ipc.on("sync-progress", this.boundSyncProgress);

    this.renderView();

    try {
      const res = await ipc.invoke("sync-library", {
        serverIp: server.ip,
        serverPort: server.port,
        libraryPath: this.ctx.config.libraryPath,
      });
      this.setupState.syncing = false;
      if (res.success) {
        this.showToast("Network sync complete", "success");
        await this.triggerLibraryBuild(true);
      } else {
        this.showToast("Sync failed: " + res.error, "error");
        this.renderView();
      }
    } catch (error) {
      this.setupState.syncing = false;
      this.showToast("Sync crashed: " + error.message, "error");
    } finally {
      if (ipc.off) ipc.off("sync-progress", this.boundSyncProgress);
      else if (ipc.removeListener)
        ipc.removeListener("sync-progress", this.boundSyncProgress);
      this.renderView();
    }
  }

  renderSyncOverlay(container) {
    const overlay = new Html("div")
      .classOn("setup-manual-calib-overlay")
      .appendTo(container);
    new Html("h2").text("NETWORK LIBRARY SYNC").appendTo(overlay);
    new Html("p")
      .text("Checking for differences and downloading missing files...")
      .appendTo(overlay);
    const progressContainer = new Html("div")
      .styleJs({
        width: "90%",
        maxWidth: "700px",
        marginTop: "2rem",
        display: "flex",
        flexDirection: "column",
        gap: "1.5rem",
      })
      .appendTo(overlay);

    const overallWrap = new Html("div").appendTo(progressContainer);
    const overallLabel = new Html("div")
      .styleJs({
        display: "flex",
        justifyContent: "space-between",
        color: "#ffd700",
        fontWeight: "bold",
        fontSize: "1.2rem",
        marginBottom: "0.5rem",
      })
      .appendTo(overallWrap);
    new Html("span").text("OVERALL PROGRESS").appendTo(overallLabel);
    this.syncOverallText = new Html("span")
      .text("0 / 0")
      .appendTo(overallLabel);
    this.syncProgressBarOverall = new ProgressBar({
      value: 0,
      height: "15px",
      background: "rgba(0,0,0,0.6)",
      fillColor: "#ffd700",
    }).appendTo(overallWrap);

    const fileWrap = new Html("div").appendTo(progressContainer);
    const fileLabel = new Html("div")
      .styleJs({
        display: "flex",
        justifyContent: "space-between",
        color: "#89cff0",
        fontWeight: "bold",
        fontSize: "1.1rem",
        marginBottom: "0.5rem",
      })
      .appendTo(fileWrap);
    this.syncProgressText = new Html("span")
      .styleJs({
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        maxWidth: "70%",
      })
      .text("Connecting...")
      .appendTo(fileLabel);
    this.syncFileBytesText = new Html("span")
      .text("0.00 MB / 0.00 MB")
      .appendTo(fileLabel);
    this.syncProgressBarFile = new ProgressBar({
      value: 0,
      height: "15px",
      background: "rgba(0,0,0,0.6)",
      fillColor: "#89cff0",
    }).appendTo(fileWrap);
  }

  findSongByCode(rawCode) {
    return lookupSongByCode(
      this.ctx.state.songMap,
      rawCode,
      this.ctx.state.songList,
    );
  }

  async launchLyricPreview(song) {
    if (this.previewSyncFrame) {
      cancelAnimationFrame(this.previewSyncFrame);
      this.previewSyncFrame = null;
    }
    if (this.setupState.manualCalib?.active) {
      this.exitManualCalibration();
    }
    if (this.setupState.previewingVideo) {
      this.stopVideoPreview();
    }
    this.ctx.services.Forte.stopSfx();

    this.setupState.dialog = null;
    this.setupState.showingLicenses = false;
    this.setupState.showingVersionCard = false;
    this.setupState.isTransitioning = false;
    this.setupState.lyricPickerInput = "";
    this.setupState.authInput = "";
    this.setupState.view = "dashboard";

    if (this.ctx.dom.setupContainer) {
      this.ctx.dom.setupContainer.clear();
    }
    if (this.ctx.dom.setupScreen) {
      this.ctx.dom.setupScreen.classOn("hidden");
    }

    if (this.bgvSuspended) {
      this.bgvSuspended = false;
      await this.ctx.modules.bgv.updatePlaylistForCategory();
    }

    this.ctx.state.pendingLyricCustomizerOpen = true;

    await this.ctx.root.playback.startPlayer(song);
  }

  startManualCalibration() {
    this.setupState.manualCalib = {
      active: true,
      phase: "input",
      songInput: "",
      offset: Math.round((this.ctx.config.audioConfig?.micLatency ?? 0) * 1000),
      audioContext: new (window.AudioContext || window.webkitAudioContext)(),
      micRecorder: null,
      musicRecorder: null,
      micChunks: [],
      musicChunks: [],
      micBuffer: null,
      trackBuffer: null,
      micSource: null,
      trackSource: null,
      trackDelayNode: null,
      calibrationLyrics: [],
    };
    this.renderView();
  }

  async startCalibrationRecording(song) {
    this.setupState.manualCalib.phase = "recording";
    this.renderView();
    this.ctx.services.Forte.setLatency(0);

    const fileUrl = await NetworkingUtility.getFileLink(song.path);
    await this.ctx.services.Forte.loadTrack(fileUrl.href);
    this.ctx.services.Forte.togglePianoRollVisibility(false);

    const pbState = this.ctx.services.Forte.getPlaybackState();
    this.setupState.manualCalib.isMidi = pbState.isMidi;
    this.setupState.manualCalib.calibrationLyrics = [];

    if (pbState.isMidi) {
      const midiInfo = pbState.midiInfo;
      let ppqm = midiInfo.timeDivision || 480;

      const getSecondsForTick = (targetTick, tempoChanges, ppqm) => {
        if (targetTick <= 0) return 0;
        let time = 0,
          currentTick = 0,
          currentBpm = 120;
        if (tempoChanges && tempoChanges.length > 0) {
          let chronologicalChanges = tempoChanges
            .map((tc, index) => {
              let tick = tc.ticks !== undefined ? tc.ticks : tc.tick;
              let val = tc.tempo || tc.bpm || 120;
              let bpm = val > 1000 ? Math.round(60000000 / val) : val;
              if (bpm <= 0) bpm = 120;
              return { tick, bpm, _originalIndex: index };
            })
            .sort((a, b) => {
              if (a.tick !== b.tick) return a.tick - b.tick;
              return b._originalIndex - a._originalIndex;
            });
          for (let tc of chronologicalChanges) {
            if (tc.tick >= targetTick) break;
            if (tc.tick > currentTick) {
              time += ((tc.tick - currentTick) / ppqm) * (60 / currentBpm);
              currentTick = tc.tick;
            }
            currentBpm = tc.bpm;
          }
        }
        let remainingTicks = targetTick - currentTick;
        if (remainingTicks > 0)
          time += (remainingTicks / ppqm) * (60 / currentBpm);
        return time;
      };

      let lyricsToParse = [...pbState.decodedLyrics];
      while (
        lyricsToParse.length > 0 &&
        (lyricsToParse[0].trim().startsWith("{@") ||
          lyricsToParse[0].trim().startsWith("{#"))
      ) {
        lyricsToParse.shift();
      }

      let offsetIndex = pbState.decodedLyrics.length - lyricsToParse.length;
      let currentLineText = "",
        lineStartTime = null;

      for (let i = 0; i < lyricsToParse.length; i++) {
        const syllable = lyricsToParse[i];
        const clean = syllable.replace(/[\r\n\/\\]/g, "");
        const startsWithNewLine = /^[\r\n\/\\\\]/.test(syllable);
        const endsWithNewLine = /[\r\n\/\\\\]$/.test(syllable);
        const tick = midiInfo.ticks[i + offsetIndex];
        const time = getSecondsForTick(tick, midiInfo.tempoChanges, ppqm);

        if (startsWithNewLine && currentLineText.trim() !== "") {
          this.setupState.manualCalib.calibrationLyrics.push({
            time: lineStartTime,
            text: currentLineText.trim(),
          });
          currentLineText = "";
          lineStartTime = null;
        }

        if (clean) {
          if (lineStartTime === null) lineStartTime = time;
          currentLineText += clean.replace(/\[.*?\]/g, "");
        }

        if (endsWithNewLine && currentLineText.trim() !== "") {
          this.setupState.manualCalib.calibrationLyrics.push({
            time: lineStartTime,
            text: currentLineText.trim(),
          });
          currentLineText = "";
          lineStartTime = null;
        }
      }
      if (currentLineText.trim() !== "")
        this.setupState.manualCalib.calibrationLyrics.push({
          time: lineStartTime,
          text: currentLineText.trim(),
        });
    } else if (song.lrcPath) {
      const lrcText = await this.ctx.services.FsSvc.readFile(song.lrcPath);
      this.setupState.manualCalib.calibrationLyrics = this.parseLrc(lrcText);
    }

    let currentLineIdx = -1;
    this.boundCalibTimeUpdate = (e) => {
      const currentTime = e.detail.currentTime;
      if (this.setupState.manualCalib.calibrationLyrics.length > 0) {
        let activeIdx = -1;
        for (
          let i = this.setupState.manualCalib.calibrationLyrics.length - 1;
          i >= 0;
          i--
        ) {
          if (
            currentTime >= this.setupState.manualCalib.calibrationLyrics[i].time
          ) {
            activeIdx = i;
            break;
          }
        }
        if (activeIdx !== currentLineIdx) {
          currentLineIdx = activeIdx;
          const activeLine =
            activeIdx >= 0
              ? this.setupState.manualCalib.calibrationLyrics[activeIdx].text
              : "Start singing!";
          const nextLine =
            activeIdx >= 0 &&
            activeIdx + 1 < this.setupState.manualCalib.calibrationLyrics.length
              ? this.setupState.manualCalib.calibrationLyrics[activeIdx + 1]
                  .text
              : "";
          if (this.calibLyricLine1) this.calibLyricLine1.text(activeLine);
          if (this.calibLyricLine2) this.calibLyricLine2.text(nextLine);
        }
      }
    };

    document.addEventListener(
      "Encore.Forte.Playback.TimeUpdate",
      this.boundCalibTimeUpdate,
    );

    if (this.calibLyricLine1) this.calibLyricLine1.text("Start singing!");
    if (this.calibLyricLine2) {
      if (this.setupState.manualCalib.calibrationLyrics.length > 0)
        this.calibLyricLine2.text(
          this.setupState.manualCalib.calibrationLyrics[0].text,
        );
    }

    const micStream = this.ctx.services.Forte.getMicAudioStream();
    const musicStream = this.ctx.services.Forte.getMusicAudioStream();
    this.setupState.manualCalib.micChunks = [];
    this.setupState.manualCalib.musicChunks = [];
    this.setupState.manualCalib.micRecorder = new MediaRecorder(micStream);
    this.setupState.manualCalib.musicRecorder = new MediaRecorder(musicStream);
    this.setupState.manualCalib.micRecorder.ondataavailable = (e) => {
      if (e.data.size) this.setupState.manualCalib.micChunks.push(e.data);
    };
    this.setupState.manualCalib.musicRecorder.ondataavailable = (e) => {
      if (e.data.size) this.setupState.manualCalib.musicChunks.push(e.data);
    };

    this.setupState.manualCalib.musicRecorder.start();
    this.setupState.manualCalib.micRecorder.start();
    this.ctx.services.Forte.playTrack();
  }

  stopCalibrationRecording() {
    this.setupState.manualCalib.phase = "processing";
    this.renderView();
    this.ctx.services.Forte.stopTrack();
    if (this.boundCalibTimeUpdate)
      document.removeEventListener(
        "Encore.Forte.Playback.TimeUpdate",
        this.boundCalibTimeUpdate,
      );

    const p1 = new Promise((resolve) => {
      this.setupState.manualCalib.micRecorder.onstop = async () =>
        resolve(
          await new Blob(this.setupState.manualCalib.micChunks, {
            type: "audio/webm",
          }).arrayBuffer(),
        );
      this.setupState.manualCalib.micRecorder.stop();
    });

    const p2 = new Promise((resolve) => {
      this.setupState.manualCalib.musicRecorder.onstop = async () =>
        resolve(
          await new Blob(this.setupState.manualCalib.musicChunks, {
            type: "audio/webm",
          }).arrayBuffer(),
        );
      this.setupState.manualCalib.musicRecorder.stop();
    });

    Promise.all([p1, p2])
      .then(async ([micArray, musicArray]) => {
        const ctx = this.setupState.manualCalib.audioContext;
        this.setupState.manualCalib.micBuffer =
          await ctx.decodeAudioData(micArray);
        this.setupState.manualCalib.trackBuffer =
          await ctx.decodeAudioData(musicArray);
        this.startCalibrationPlayback();
      })
      .catch((e) => {
        this.showToast("Failed to process recording", "error");
        this.exitManualCalibration();
      });
  }

  startCalibrationPlayback() {
    this.setupState.manualCalib.phase = "playing";
    this.renderView();

    const ctx = this.setupState.manualCalib.audioContext;
    if (ctx.state === "suspended") ctx.resume();
    this.stopCalibrationNodes();

    this.setupState.manualCalib.trackSource = ctx.createBufferSource();
    this.setupState.manualCalib.trackSource.buffer =
      this.setupState.manualCalib.trackBuffer;
    this.setupState.manualCalib.trackSource.loop = true;

    this.setupState.manualCalib.micSource = ctx.createBufferSource();
    this.setupState.manualCalib.micSource.buffer =
      this.setupState.manualCalib.micBuffer;
    this.setupState.manualCalib.micSource.loop = true;

    this.setupState.manualCalib.trackDelayNode = ctx.createDelay(2.0);
    this.updateCalibrationDelay();

    this.setupState.manualCalib.trackSource
      .connect(this.setupState.manualCalib.trackDelayNode)
      .connect(ctx.destination);
    this.setupState.manualCalib.micSource.connect(ctx.destination);

    this.setupState.manualCalib.trackSource.start(0);
    this.setupState.manualCalib.micSource.start(0);

    this.renderWaveforms();
  }

  updateCalibrationDelay() {
    if (!this.setupState.manualCalib.trackDelayNode) return;
    const offsetSeconds = Math.max(
      0,
      this.setupState.manualCalib.offset / 1000,
    );
    this.setupState.manualCalib.trackDelayNode.delayTime.value = offsetSeconds;
    this.renderWaveforms();
  }

  stopCalibrationNodes() {
    if (this.setupState.manualCalib.trackSource) {
      try {
        this.setupState.manualCalib.trackSource.stop();
        this.setupState.manualCalib.trackSource.disconnect();
      } catch (e) {}
    }
    if (this.setupState.manualCalib.micSource) {
      try {
        this.setupState.manualCalib.micSource.stop();
        this.setupState.manualCalib.micSource.disconnect();
      } catch (e) {}
    }
    if (this.setupState.manualCalib.trackDelayNode) {
      try {
        this.setupState.manualCalib.trackDelayNode.disconnect();
      } catch (e) {}
    }
  }

  renderWaveforms() {
    if (!this.calibCanvas) return;
    const canvas = this.calibCanvas.elm;
    const ctx = canvas.getContext("2d");
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const trackBuffer = this.setupState.manualCalib.trackBuffer;
    const micBuffer = this.setupState.manualCalib.micBuffer;
    if (!trackBuffer || !micBuffer) return;

    ctx.beginPath();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
    ctx.moveTo(width / 2, 0);
    ctx.lineTo(width / 2, height);
    ctx.stroke();

    const totalVisibleSeconds = Math.min(trackBuffer.duration, 6);

    const drawBuffer = (
      buffer,
      color,
      yOffset,
      heightScale,
      timeOffsetMs = 0,
    ) => {
      const data = buffer.getChannelData(0);
      const sampleRate = buffer.sampleRate;
      const offsetSeconds = timeOffsetMs / 1000;

      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;

      for (let x = 0; x < width; x++) {
        const timeAtPixel = (x / width) * totalVisibleSeconds;
        const bufferTime = timeAtPixel - offsetSeconds;
        const sampleIndex = Math.floor(bufferTime * sampleRate);

        let min = 1.0,
          max = -1.0;
        if (sampleIndex >= 0 && sampleIndex < data.length) {
          const samplesPerPixel = Math.floor(
            (totalVisibleSeconds / width) * sampleRate,
          );
          for (let j = 0; j < samplesPerPixel; j++) {
            const val = data[sampleIndex + j];
            if (val < min) min = val;
            if (val > max) max = val;
          }
        } else {
          min = 0;
          max = 0;
        }

        const yMin = yOffset + (1 - min * 1.5) * heightScale;
        const yMax = yOffset + (1 - max * 1.5) * heightScale;
        if (x === 0) ctx.moveTo(x, yMin);
        else {
          ctx.lineTo(x, yMin);
          ctx.lineTo(x, yMax);
        }
      }
      ctx.stroke();
    };

    drawBuffer(
      trackBuffer,
      "#89cff0",
      0,
      height / 4,
      this.setupState.manualCalib.offset,
    );
    drawBuffer(micBuffer, "#ffd700", height / 2, height / 4, 0);
  }

  exitManualCalibration() {
    if (this.setupState.manualCalib) {
      this.stopCalibrationNodes();
      if (this.setupState.manualCalib.audioContext)
        this.setupState.manualCalib.audioContext.close();
      if (this.boundCalibTimeUpdate)
        document.removeEventListener(
          "Encore.Forte.Playback.TimeUpdate",
          this.boundCalibTimeUpdate,
        );
      this.ctx.services.Forte.stopTrack();
      const currentConfigLatency = this.ctx.config.audioConfig?.micLatency ?? 0;
      this.ctx.services.Forte.setLatency(currentConfigLatency);
      this.setupState.manualCalib.active = false;
    }
    this.renderView();
  }

  saveManualCalibration() {
    const val = this.setupState.manualCalib.offset / 1000;
    this.ctx.config.audioConfig ??= {};
    this.ctx.config.audioConfig.micLatency = val;
    window.config.setItem("audioConfig.micLatency", val);
    this.ctx.services.Forte.setLatency(val);
    this.showToast("Calibration saved", "success");
    this.setupState.manualCalib.active = false;
    this.exitManualCalibration();
  }

  async processAuth() {
    if (this.setupState.view === "auth") {
      const isValid = await this.verifyPin(this.setupState.authInput);
      if (isValid) {
        this.transitionTo(
          this.setupState.isDataLoaded ? "dashboard" : "loading",
        );
        if (!this.ctx.config.security?.pinData) {
          this.showToast("Please change your default PIN in User Security.");
        }
      } else {
        this.showToast("Incorrect PIN", "error");
        this.setupState.authInput = "";
        this.renderView();
      }
    } else if (this.setupState.view === "pin_change") {
      if (this.setupState.pinChangeStep === 0) {
        const isValid = await this.verifyPin(this.setupState.authInput);
        if (isValid) this.setupState.pinChangeStep = 1;
        else {
          this.setupState.pinChangeStep = 0;
          this.showToast("Authorization failed", "error");
          this.transitionTo("dashboard");
          this.setupState.authInput = "";
          this.setupState.isVerifying = false;
          return;
        }
        this.setupState.authInput = "";
        this.renderView();
      } else if (this.setupState.pinChangeStep === 1) {
        this.setupState.newPinTemp = this.setupState.authInput;
        this.setupState.pinChangeStep = 2;
        this.setupState.authInput = "";
        this.renderView();
      } else if (this.setupState.pinChangeStep === 2) {
        if (this.setupState.authInput === this.setupState.newPinTemp) {
          const newPinData = await this.createPinHash(
            this.setupState.authInput,
          );
          if (newPinData) {
            this.ctx.config.security ??= {};
            this.ctx.config.security.pinData = newPinData;
            window.config.setItem("security.pinData", newPinData);
            this.showToast("PIN updated", "success");
          } else this.showToast("Hashing failed", "error");
        } else this.showToast("PIN mismatch", "error");

        this.transitionTo("dashboard", { authInput: "" });
      }
    }
    this.setupState.isVerifying = false;
  }

  async executeAction(id) {
    if (id === "exit") {
      this.exitSetup();
    } else if (id === "security") {
      this.transitionTo("pin_change", { pinChangeStep: 0, authInput: "" });
    } else if (this.SUBMENUS[id]) {
      if (id === "sync") {
        this.updateServers =
          await window.desktopIntegration.ipc.invoke("get-update-servers");
        await this.buildSettingsMap();
      }
      this.transitionTo("submenu", {
        activeMenuId: id,
        submenuIndex: 0,
        submenuScrollTop: 0,
      });
    }
  }

  async handleLibraryScan() {
    this.showToast("Scanning drives...", "info");
    const foundLibs = await this.ctx.services.FsSvc.findEncoreLibraries();
    if (foundLibs.length === 0) {
      this.showToast("No libraries found", "error");
      return;
    }
    const newLib = foundLibs[0];
    this.ctx.config.libraryPath = newLib.path;
    this.currentManifest = newLib.manifest;
    window.config.setItem("libraryPath", newLib.path);
    this.showToast(`Library set to: ${newLib.manifest.title}`, "success");
    await this.buildSettingsMap();
    await this.triggerLibraryBuild(true);
  }

  async startVideoPreview() {
    if (!this.ctx.state.songList || this.ctx.state.songList.length === 0) {
      this.showToast("Library is still loading... please wait", "error");
      return;
    }
    const mtvSong = this.ctx.state.songList.find((s) => s.videoPath);
    if (!mtvSong) {
      this.showToast("No music videos found in library", "error");
      return;
    }

    this.setupState.previewingVideo = true;
    this.renderView();

    const audioUrl = await NetworkingUtility.getFileLink(mtvSong.path);
    this.showToast("Loading track...", "info");
    await this.ctx.services.Forte.loadTrack(audioUrl.href);

    const videoUrl = await NetworkingUtility.getFileLink(mtvSong.videoPath);

    this.previewVideoEl.attr({ src: videoUrl.href });
    this.previewVideoEl.elm.muted = true;
    this.previewVideoEl.elm.play().catch((e) => console.error(e));

    this.ctx.services.Forte.playTrack();
    this.previewSyncFrame = requestAnimationFrame(() => this.syncVideoLoop());
  }

  syncVideoLoop() {
    if (!this.setupState.previewingVideo) return;
    const pbState = this.ctx.services.Forte.getPlaybackState();
    if (
      pbState.status === "playing" &&
      this.previewVideoEl &&
      this.previewVideoEl.elm.readyState >= 2
    ) {
      const vid = this.previewVideoEl.elm;
      const offsetSec = (this.ctx.config.videoConfig?.syncOffset || 0) / 1000;
      const target = pbState.currentTime + offsetSec;
      const drift = (target - vid.currentTime) * 1000;

      if (Math.abs(drift) > 500) {
        vid.currentTime = target;
        vid.playbackRate = 1;
      } else if (Math.abs(drift) > 50) {
        vid.playbackRate = drift > 0 ? 1.05 : 0.95;
      } else {
        vid.playbackRate = 1;
      }
    }
    this.previewSyncFrame = requestAnimationFrame(() => this.syncVideoLoop());
  }

  stopVideoPreview() {
    this.setupState.previewingVideo = false;
    if (this.previewSyncFrame) cancelAnimationFrame(this.previewSyncFrame);
    this.ctx.services.Forte.stopTrack();
    if (this.previewVideoEl) {
      this.previewVideoEl.elm.pause();
      this.previewVideoEl.attr({ src: "" });
    }
    this.renderView();
  }

  async setCameraDevice(deviceId) {
    this.ctx.config.videoConfig ??= {};
    this.ctx.config.videoConfig.cameraDeviceId = deviceId;
    window.config.setItem("videoConfig.cameraDeviceId", deviceId);

    const camera = this.ctx.services.CameraSvc;

    try {
      this.showToast("Starting physical camera...", "info");
      await camera?.startLocal?.(deviceId || undefined);
      this.cameraDevices = (await camera?.getVideoDevices?.()) || [];
      this.showToast(
        camera?.isLocalActive?.()
          ? "Physical camera started"
          : "No physical camera feed available",
        camera?.isLocalActive?.() ? "success" : "error",
      );
    } catch (error) {
      console.error("Failed to start the selected camera:", error);
      this.showToast("Could not start the selected camera", "error");
    }

    await this.buildSettingsMap();
    this.renderView();
  }

  async refreshCameraDevices() {
    const camera = this.ctx.services.CameraSvc;
    if (!camera?.getVideoDevices) {
      this.showToast("Camera enumeration is unavailable", "error");
      return;
    }

    this.showToast("Scanning for cameras...", "info");
    this.cameraDevices = await camera.getVideoDevices(true);
    await this.buildSettingsMap();
    this.renderView();
    this.showToast(
      this.cameraDevices.length > 0
        ? "Camera list updated"
        : "No cameras found",
      this.cameraDevices.length > 0 ? "success" : "error",
    );
  }

  async previewCamera() {
    const camera = this.ctx.services.CameraSvc;
    let stream = camera?.getActiveStream?.();

    if (!stream) {
      try {
        await camera?.startLocal?.(
          this.ctx.config.videoConfig?.cameraDeviceId || undefined,
        );
        stream = camera?.getActiveStream?.();
      } catch (error) {
        console.error("Failed to start camera for preview:", error);
      }
    }

    if (!stream) {
      this.showToast(
        "No camera feed is active. Select a physical camera or connect a phone.",
        "info",
      );
      return;
    }

    this.setupState.previewingCamera = true;
    this.renderView();
  }

  closeCameraPreview() {
    this.setupState.previewingCamera = false;
    this.renderView();
  }

  showToast(msg, type) {
    this.ctx.modules.infoBar.showTemp("SETUP", msg, 3000);
  }

  renderView(isTransition = false) {
    if (!this.ctx.dom.setupContainer) return;

    const existingList = this.ctx.dom.setupContainer.elm?.querySelector(
      ".submenu-panel .submenu-list",
    );
    if (existingList) {
      this.setupState.submenuScrollTop = existingList.scrollTop;
      const maxScroll = existingList.scrollHeight - existingList.clientHeight;
      this.setupState.wasAtBottom =
        maxScroll > 0 && maxScroll - existingList.scrollTop <= 6;
    }

    this.ctx.dom.setupContainer.clear();

    const existingCard = document.querySelector(".setup-version-card-overlay");
    if (existingCard) existingCard.remove();

    if (this.setupState.showingVersionCard) {
      this.ctx.dom.setupContainer.styleJs({ display: "none" });
      this.renderVersionCardOverlay(this.ctx.wrapper);
      return;
    }

    this.ctx.dom.setupContainer.styleJs({ display: "" });

    if (this.setupState.view === "lyric_picker") {
      this.renderLyricSongPickerOverlay(this.ctx.dom.setupContainer);
      return;
    }
    if (this.setupState.manualCalib?.active) {
      this.renderManualCalibrationOverlay(this.ctx.dom.setupContainer);
      return;
    }
    if (this.setupState.previewingCamera) {
      this.renderCameraPreviewOverlay(this.ctx.dom.setupContainer);
      return;
    }
    if (this.setupState.showingVersionCard) {
      this.renderVersionCardOverlay(this.ctx.dom.setupContainer);
      return;
    }
    if (this.setupState.previewingVideo) {
      this.renderVideoPreviewOverlay(this.ctx.dom.setupContainer);
      return;
    }
    if (this.setupState.syncing) {
      this.renderSyncOverlay(this.ctx.dom.setupContainer);
      return;
    }
    if (this.setupState.buildingLibrary) {
      this.renderBuildOverlay(this.ctx.dom.setupContainer);
      return;
    }

    const header = new Html("div")
      .classOn("setup-header")
      .appendTo(this.ctx.dom.setupContainer);
    new Html("h1").text("ENCORE SYSTEM CONFIGURATION").appendTo(header);

    if (
      this.setupState.view === "submenu" ||
      this.setupState.view === "pin_change"
    ) {
      new Button({
        label: "Back (ESC)",
        icon: "◀",
        className: "setup-header-btn",
        iconClassName: "setup-header-btn-icon",
        labelClassName: "setup-header-btn-text",
        onClick: () => {
          this.ctx.services.Forte.stopSfx();
          this.transitionTo("dashboard");
        },
      }).appendTo(header);
    } else if (
      this.setupState.view === "dashboard" ||
      this.setupState.view === "auth" ||
      this.setupState.view === "loading"
    ) {
      new Button({
        label: "Exit (ESC)",
        icon: "✕",
        className: "setup-header-btn",
        iconClassName: "setup-header-btn-icon",
        labelClassName: "setup-header-btn-text",
        onClick: () => this.exitSetup(),
      }).appendTo(header);
    }

    const body = new Html("div")
      .classOn("setup-body")
      .appendTo(this.ctx.dom.setupContainer);

    if (isTransition) {
      body.classOn("setup-animate-in");
    }

    if (
      this.setupState.view === "auth" ||
      this.setupState.view === "pin_change"
    )
      this.renderAuthScreen(body);
    else if (this.setupState.view === "loading") this.renderLoadingScreen(body);
    else if (this.setupState.view === "dashboard") this.renderDashboard(body);
    else if (this.setupState.view === "submenu") {
      body.classOn("is-submenu");
      this.renderSubmenu(body);
    }

    const footer = new Html("div")
      .classOn("setup-footer", "res-footer")
      .appendTo(this.ctx.dom.setupContainer);
    new Html("div").classOn("res-footer-spacer").appendTo(footer);
    let footerHints = [
      { key: "▲ ▼ ◀ ▶", label: "Navigate" },
      { key: "ENTER", label: "Select" },
    ];
    if (
      this.setupState.view === "submenu" ||
      this.setupState.view === "pin_change"
    )
      footerHints.push({ key: "ESC", label: "Back" });
    if (this.setupState.view === "auth")
      footerHints = [
        { key: "0-9", label: "Enter 4-digit PIN" },
        { key: "ESC", label: "Exit Setup" },
      ];
    if (this.setupState.view === "loading")
      footerHints = [{ key: "ESC", label: "Exit Setup" }];
    if (this.setupState.textEdit)
      footerHints = this.setupState.textEdit.footerHint || [
        { key: "CTRL+ENTER", label: "Save" },
        { key: "ESC", label: "Cancel" },
      ];
    this.buildHints(footer, footerHints);

    if (this.setupState.dialog) this.renderDialog(this.ctx.dom.setupContainer);
    if (this.setupState.showingLicenses)
      this.renderLicensesOverlay(this.ctx.dom.setupContainer);
    if (this.setupState.textEdit)
      this.renderTextEditOverlay(this.ctx.dom.setupContainer);
  }

  renderLoadingScreen(container) {
    const loadingBox = new Html("div").classOn("auth-box").appendTo(container);
    new Html("h2").text("LOADING CONFIGURATION").appendTo(loadingBox);
    new Html("p").text("PLEASE WAIT...").appendTo(loadingBox);
  }

  renderManualCalibrationOverlay(container) {
    const overlay = new Html("div")
      .classOn("setup-manual-calib-overlay")
      .appendTo(container);
    new Html("h2").text("MANUAL SYNC CALIBRATION").appendTo(overlay);

    if (this.setupState.manualCalib.phase === "input") {
      new Html("p")
        .text(
          "Enter a 6-digit song number from your library to use for testing.",
        )
        .appendTo(overlay);
      new Html("br").appendTo(overlay);

      const displayCode = this.setupState.manualCalib.songInput.padStart(
        6,
        "0",
      );
      new Html("div")
        .classOn("calib-value-display")
        .text(displayCode)
        .appendTo(overlay);

      const song = this.findSongByCode(this.setupState.manualCalib.songInput);
      if (song)
        new Html("p")
          .styleJs({ color: "#89cff0", fontWeight: "bold", fontSize: "1.5rem" })
          .text(`${song.title} - ${song.artist}`)
          .appendTo(overlay);
      else if (this.setupState.manualCalib.songInput.length > 0)
        new Html("p")
          .styleJs({ color: "#ff5555", fontWeight: "bold", fontSize: "1.5rem" })
          .text("Song not found in library.")
          .appendTo(overlay);

      new Button({
        label: "Cancel (ESC)",
        className: "setup-header-btn",
        style: { marginTop: "1.5rem" },
        onClick: () => this.exitManualCalibration(),
      }).appendTo(overlay);

      new Html("p")
        .styleJs({ marginTop: "2rem", opacity: "0.6" })
        .text("Use Number Keys to type | ENTER to Start | ESC to Cancel")
        .appendTo(overlay);
    } else if (this.setupState.manualCalib.phase === "recording") {
      new Html("div")
        .classOn("calib-status-badge")
        .text("RECORDING... SING ALONG!")
        .appendTo(overlay);
      const lrcCont = new Html("div")
        .classOn("calib-lyrics-container")
        .appendTo(overlay);
      this.calibLyricLine1 = new Html("div")
        .classOn("calib-lyric-line", "active")
        .text("Loading track...")
        .appendTo(lrcCont);
      this.calibLyricLine2 = new Html("div")
        .classOn("calib-lyric-line", "next")
        .text("")
        .appendTo(lrcCont);
      new Html("button")
        .classOn("box", "positive")
        .styleJs({ marginTop: "1.5rem" })
        .text("Done Singing (ENTER)")
        .on("click", () => this.stopCalibrationRecording())
        .appendTo(overlay);
      new Html("p")
        .styleJs({ marginTop: "1rem" })
        .text("Press ENTER when you are finished singing to begin adjusting.")
        .appendTo(overlay);
    } else if (this.setupState.manualCalib.phase === "processing") {
      new Html("h2").text("PROCESSING AUDIO...").appendTo(overlay);
    } else if (this.setupState.manualCalib.phase === "playing") {
      new Html("p")
        .text(
          "Use the Left or Right arrows until your voice lines up with the music.",
        )
        .appendTo(overlay);
      new Html("br").appendTo(overlay);

      const controls = new Html("div")
        .classOn("calib-controls")
        .appendTo(overlay);
      const layout = new Html("div")
        .classOn("calib-waveform-layout")
        .appendTo(controls);
      const labels = new Html("div")
        .classOn("calib-waveform-labels-side")
        .appendTo(layout);
      new Html("span")
        .classOn("calib-label-music")
        .text("MUSIC")
        .appendTo(labels);
      new Html("span").classOn("calib-label-mic").text("MIC").appendTo(labels);

      this.calibCanvas = new Html("canvas")
        .classOn("calib-waveform-canvas")
        .attr({ width: 800, height: 200 })
        .appendTo(layout);
      const sliderBox = new Html("div")
        .classOn("calib-slider-container")
        .appendTo(controls);
      const offset = this.setupState.manualCalib.offset;
      this.calibOffsetDisplay = new Html("div")
        .classOn("calib-value-display")
        .text(`${offset > 0 ? "+" : ""}${offset} ms`)
        .appendTo(sliderBox);
      const btns = new Html("div").classOn("calib-buttons").appendTo(controls);
      new Html("button")
        .classOn("box", "positive")
        .text("Save & Exit (ENTER)")
        .on("click", () => this.saveManualCalibration())
        .appendTo(btns);
      new Html("button")
        .classOn("box", "negative")
        .text("Discard (ESC)")
        .on("click", () => this.exitManualCalibration())
        .appendTo(btns);
    }
  }

  renderLyricSongPickerOverlay(container) {
    const overlay = new Html("div")
      .classOn("setup-manual-calib-overlay")
      .appendTo(container);

    new Html("h2").text("LYRIC PREVIEW & CUSTOMIZATION").appendTo(overlay);
    new Html("p")
      .text("Enter a 6-digit song number to play and adjust lyric layout live.")
      .appendTo(overlay);
    new Html("br").appendTo(overlay);

    const rawInput = this.setupState.lyricPickerInput || "";
    const displayCode = rawInput.padStart(6, "0");

    new Html("div")
      .classOn("calib-value-display")
      .text(displayCode)
      .appendTo(overlay);

    const song = this.findSongByCode(rawInput);
    if (song) {
      new Html("p")
        .styleJs({ color: "#89cff0", fontWeight: "bold", fontSize: "1.6rem" })
        .text(`${song.title} - ${song.artist}`)
        .appendTo(overlay);
    } else if (rawInput.length > 0) {
      new Html("p")
        .styleJs({ color: "#ff5555", fontWeight: "bold", fontSize: "1.5rem" })
        .text("Song not found in library.")
        .appendTo(overlay);
    }

    new Button({
      label: "Back (ESC)",
      className: "setup-header-btn",
      style: { marginTop: "1.5rem" },
      onClick: () => {
        this.setupState.lyricPickerInput = "";
        this.setupState.view = "submenu";
        this.renderView();
      },
    }).appendTo(overlay);

    new Html("p")
      .styleJs({ marginTop: "2rem", opacity: "0.6" })
      .text("Use Number Keys to type | ENTER: Play & Adjust | ESC: Back")
      .appendTo(overlay);
  }

  renderVideoPreviewOverlay(container) {
    const overlay = new Html("div")
      .classOn("setup-video-preview-overlay")
      .appendTo(container);
    this.previewVideoEl = new Html("video")
      .attr({ muted: true })
      .classOn("setup-preview-video")
      .appendTo(overlay);
    const hud = new Html("div").classOn("setup-preview-hud").appendTo(overlay);
    new Html("h2").text("VIDEO SYNC CALIBRATION").appendTo(hud);

    const currentOffset = this.ctx.config.videoConfig?.syncOffset || 0;

    const offsetControls = new Html("div")
      .styleJs({
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "1.5rem",
        margin: "1rem 0",
      })
      .appendTo(hud);

    const adjustOffset = (delta) => {
      const cur = this.ctx.config.videoConfig?.syncOffset || 0;
      const next = Math.max(-1000, Math.min(1000, cur + delta));
      this.ctx.config.videoConfig ??= {};
      this.ctx.config.videoConfig.syncOffset = next;
      window.config.setItem("videoConfig.syncOffset", next);
      if (this.offsetDisplay) {
        this.offsetDisplay.text(`${next > 0 ? "+" : ""}${next} ms`);
      }
    };

    new Button({
      label: "◀ -10ms",
      className: "setup-header-btn",
      onClick: () => adjustOffset(-10),
    }).appendTo(offsetControls);

    this.offsetDisplay = new Html("div")
      .classOn("setup-preview-offset")
      .styleJs({ margin: "0" })
      .text(`${currentOffset > 0 ? "+" : ""}${currentOffset} ms`)
      .appendTo(offsetControls);

    new Button({
      label: "+10ms ▶",
      className: "setup-header-btn",
      onClick: () => adjustOffset(10),
    }).appendTo(offsetControls);

    new Html("button")
      .classOn("box", "positive")
      .styleJs({ margin: "1rem auto 0 auto" })
      .text("Save & Exit (ENTER)")
      .on("click", () => this.stopVideoPreview())
      .appendTo(hud);
  }

  renderCameraPreviewOverlay(container) {
    const overlay = new Html("div")
      .classOn("setup-video-preview-overlay")
      .appendTo(container);

    const stream = this.ctx.services.CameraSvc?.getActiveStream?.();

    if (stream) {
      const video = new Html("video")
        .classOn("setup-preview-video")
        .attr({ autoplay: true, muted: true, playsInline: true })
        .appendTo(overlay);

      video.elm.muted = true;
      video.elm.srcObject = stream;
      video.elm
        .play()
        .catch((error) =>
          console.warn("[SETUP] Camera preview could not start:", error),
        );
    }

    const hud = new Html("div").classOn("setup-preview-hud").appendTo(overlay);
    new Html("h2").text("CAMERA PREVIEW").appendTo(hud);

    if (!stream) {
      new Html("p").text("No camera feed is active.").appendTo(hud);
    }

    this.buildHints(hud, [{ key: "ENTER / ESC", label: "Close" }]);
    new Html("button")
      .classOn("box", "positive")
      .styleJs({ margin: "1rem auto 0 auto" })
      .text("Close (ESC)")
      .on("click", () => this.closeCameraPreview())
      .appendTo(hud);
  }

  renderVersionCardOverlay(container) {
    const overlay = new Html("div")
      .classOn("setup-version-card-overlay", "fadeIn")
      .styleJs({
        position: "fixed",
        top: "0",
        left: "0",
        width: "100vw",
        height: "100vh",
        backgroundColor: "#000",
        zIndex: "5000",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
      })
      .on("click", () => {
        const card = overlay.elm;
        if (card && !card.classList.contains("fadeOut")) {
          card.classList.remove("fadeIn");
          card.classList.add("fadeOut");
          setTimeout(() => {
            this.setupState.showingVersionCard = false;
            this.renderView();
          }, 450);
        }
      })
      .appendTo(container);

    new Html("img")
      .attr({ src: "/assets/img/about/version_card.svg" })
      .styleJs({
        width: "100%",
        height: "100%",
        objectFit: "contain",
        display: "block",
      })
      .appendTo(overlay);
  }

  openTextEditor(item) {
    this.setupState.textEdit = item;
    this.setupState.textEditValue = String(item.get() || "");
    this.renderView();

    requestAnimationFrame(() => {
      if (!this.textEditInput?.elm?.isConnected) return;
      this.textEditInput.elm.focus();
      const end = this.textEditInput.elm.value.length;
      this.textEditInput.elm.setSelectionRange(end, end);
    });
  }

  closeTextEditor() {
    this.setupState.textEdit = null;
    this.setupState.textEditValue = "";
    this.textEditInput = null;
    this.renderView();
  }

  saveTextEditor() {
    const item = this.setupState.textEdit;
    if (!item) return;

    const maxLength = item.maxLength || 120;
    const value = String(this.setupState.textEditValue || "")
      .replace(/\r\n?/g, "\n")
      .trim()
      .slice(0, maxLength);

    item.set(value);
    this.setupState.textEdit = null;
    this.setupState.textEditValue = "";
    this.textEditInput = null;
    this.showToast(
      value ? item.saveToast || "Saved" : item.clearToast || "Cleared",
      "success",
    );
    this.renderView();
  }

  renderTextEditOverlay(container) {
    const item = this.setupState.textEdit;
    if (!item) return;

    const maxLength = item.maxLength || 120;

    const overlay = new Html("div")
      .classOn("setup-dialog-overlay")
      .on("click", (e) => {
        if (e.target === overlay.elm) this.closeTextEditor();
      })
      .appendTo(container);

    const box = new Html("div")
      .classOn("setup-dialog-box", "setup-text-edit-box")
      .appendTo(overlay);

    new Html("h2").text(item.title || "EDIT TEXT").appendTo(box);

    const content = new Html("div")
      .classOn("setup-dialog-content", "setup-text-edit-content")
      .appendTo(box);

    new Html("p")
      .classOn("setup-text-edit-desc")
      .text(item.description || "")
      .appendTo(content);

    new Html("div")
      .classOn("setup-text-edit-label")
      .text("PREVIEW")
      .appendTo(content);

    const preview = new Html("div")
      .classOn("setup-greeting-preview")
      .appendTo(content);

    const previewText = new Html("div")
      .classOn("setup-greeting-preview-text")
      .appendTo(preview);

    const fieldHead = new Html("div")
      .classOn("setup-text-edit-field-head")
      .appendTo(content);

    new Html("label")
      .classOn("setup-text-edit-label")
      .attr({ for: "setup-idle-greeting-input" })
      .text("MESSAGE")
      .appendTo(fieldHead);

    const counter = new Html("div")
      .classOn("setup-text-edit-counter")
      .appendTo(fieldHead);

    this.textEditInput = new Html("textarea")
      .id("setup-idle-greeting-input")
      .classOn("setup-text-edit-input")
      .attr({
        maxlength: String(maxLength),
        rows: "4",
        placeholder: item.placeholder || "Enter a message...",
        autocomplete: "off",
        spellcheck: "false",
      })
      .val(this.setupState.textEditValue)
      .appendTo(content);

    const footer = new Html("div")
      .classOn("setup-text-edit-footer")
      .appendTo(box);

    const hintWrap = new Html("div")
      .classOn("setup-dialog-hint")
      .appendTo(footer);
    this.buildHints(
      hintWrap,
      item.footerHint || [
        { key: "CTRL+ENTER", label: "Save" },
        { key: "ESC", label: "Cancel" },
      ],
    );

    const actions = new Html("div")
      .classOn("setup-text-edit-actions")
      .appendTo(footer);

    new Button({
      label: "Cancel",
      className: "setup-header-btn",
      onClick: () => this.closeTextEditor(),
    }).appendTo(actions);

    new Button({
      label: "Save",
      className: "setup-header-btn",
      variant: "is-primary",
      onClick: () => this.saveTextEditor(),
    }).appendTo(actions);

    const updatePreview = () => {
      const rawValue = String(this.setupState.textEditValue || "");
      const value = rawValue.trim();
      previewText.text(value || "Your shop name\nContact number");
      previewText[value ? "classOff" : "classOn"]("is-empty");
      counter.text(`${rawValue.length} / ${maxLength}`);
    };

    updatePreview();

    this.textEditInput.on("input", () => {
      this.setupState.textEditValue = this.textEditInput.getValue();
      updatePreview();
    });

    this.textEditInput.on("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        this.saveTextEditor();
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.closeTextEditor();
      }
    });
  }

  /**
   * Builds a key + label hint row using the shared res-hint styles.
   *
   * @param {Html} container
   * @param {{key: string, label: string}[]} hints
   */
  buildHints(container, hints) {
    const wrap = new Html("div")
      .classOn("res-footer-hints")
      .appendTo(container);
    for (const { key, label } of hints) {
      const hint = new Html("span").classOn("res-hint").appendTo(wrap);
      new Html("kbd").text(key).appendTo(hint);
      new Html("span").classOn("res-hint-label").text(label).appendTo(hint);
    }
    return wrap;
  }

  renderDialog(container) {
    const overlay = new Html("div")
      .classOn("setup-dialog-overlay")
      .on("click", (e) => {
        if (e.target === overlay.elm) {
          this.setupState.dialog = null;
          this.renderView();
        }
      })
      .appendTo(container);
    const box = new Html("div").classOn("setup-dialog-box").appendTo(overlay);
    new Html("h2").text(this.setupState.dialog.title).appendTo(box);
    new Html("div")
      .classOn("setup-dialog-content")
      .text(this.setupState.dialog.content)
      .appendTo(box);
    const hintWrap = new Html("div")
      .classOn("setup-dialog-hint")
      .on("click", () => {
        this.setupState.dialog = null;
        this.renderView();
      })
      .appendTo(box);
    this.buildHints(hintWrap, [{ key: "ENTER / ESC", label: "Close" }]);
  }

  renderLicensesOverlay(container) {
    const overlay = new Html("div")
      .classOn("setup-dialog-overlay")
      .on("click", (e) => {
        if (e.target === overlay.elm) {
          this.setupState.showingLicenses = false;
          this.licensesListEl = null;
          this.renderView();
        }
      })
      .appendTo(container);

    const box = new Html("div")
      .classOn("setup-dialog-box")
      .styleJs({ maxWidth: "1000px", height: "85vh", maxHeight: "850px" })
      .appendTo(overlay);

    new Html("h2").text("OPEN SOURCE LICENSES").appendTo(box);

    const listContainer = new Html("div")
      .styleJs({
        flexGrow: "1",
        overflowY: "auto",
        position: "relative",
        border: "1px solid rgba(255, 255, 255, 0.1)",
        borderRadius: "8px",
        background: "rgba(0, 0, 0, 0.3)",
      })
      .appendTo(box);

    this.licensesListEl = listContainer.elm;
    attachScrollScrim(listContainer);

    const data = this.setupState.licensesData || [];
    const ITEM_HEIGHT = 75;
    const totalHeight = data.length * ITEM_HEIGHT;

    new Html("div")
      .styleJs({
        height: `${totalHeight}px`,
        width: "100%",
        position: "absolute",
        top: "0",
        left: "0",
        zIndex: "-1",
      })
      .appendTo(listContainer);

    const renderWindow = new Html("div")
      .styleJs({
        position: "absolute",
        top: "0",
        left: "0",
        width: "100%",
      })
      .appendTo(listContainer);

    const renderItems = () => {
      const scrollTop = listContainer.elm.scrollTop;
      const clientHeight = listContainer.elm.clientHeight || 600;

      const startIndex = Math.max(0, Math.floor(scrollTop / ITEM_HEIGHT) - 2);
      const endIndex = Math.min(
        data.length,
        Math.ceil((scrollTop + clientHeight) / ITEM_HEIGHT) + 2,
      );

      renderWindow.clear();

      renderWindow.styleJs({
        transform: `translateY(${startIndex * ITEM_HEIGHT}px)`,
      });

      for (let i = startIndex; i < endIndex; i++) {
        const itemData = data[i];
        const itemRow = new Html("div")
          .styleJs({
            height: `${ITEM_HEIGHT}px`,
            padding: "10px 20px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.05)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            boxSizing: "border-box",
          })
          .appendTo(renderWindow);

        new Html("div")
          .styleJs({
            color: "#89cff0",
            fontWeight: "bold",
            fontSize: "1.4rem",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          })
          .text(itemData.name)
          .appendTo(itemRow);

        new Html("div")
          .styleJs({
            color: "rgba(255, 255, 255, 0.6)",
            fontSize: "1.1rem",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          })
          .text(
            `License: ${itemData.licenses || "Unknown"} | ${itemData.repository || "No repository"}`,
          )
          .appendTo(itemRow);
      }
    };

    listContainer.on("scroll", renderItems);

    requestAnimationFrame(() => renderItems());

    const hintWrap = new Html("div")
      .classOn("setup-dialog-hint")
      .styleJs({ marginTop: "1.5rem" })
      .on("click", () => {
        this.setupState.showingLicenses = false;
        this.licensesListEl = null;
        this.renderView();
      })
      .appendTo(box);
    this.buildHints(hintWrap, [
      { key: "▲ ▼", label: "Scroll" },
      { key: "PGUP / PGDN", label: "Scroll page" },
      { key: "ENTER / ESC", label: "Close" },
    ]);
  }

  renderAuthScreen(container) {
    const authBox = new Html("div").classOn("auth-box").appendTo(container);
    let title = "SYSTEM AUTHENTICATION",
      sub = "ENTER CURRENT PIN CODE";

    const hasCustomPin = !!this.ctx.config.security?.pinData;

    if (this.setupState.view === "pin_change") {
      if (this.setupState.pinChangeStep === 1) {
        title = "CHANGE PIN";
        sub = "ENTER NEW 4-DIGIT PIN";
      }
      if (this.setupState.pinChangeStep === 2) {
        title = "CHANGE PIN";
        sub = "CONFIRM NEW PIN";
      }
    }

    new Html("h2").text(title).appendTo(authBox);
    new Html("p").text(sub).appendTo(authBox);

    const dotsWrapper = new Html("div").classOn("auth-dots").appendTo(authBox);
    for (let i = 0; i < 4; i++) {
      const dot = new Html("div").classOn("auth-dot").appendTo(dotsWrapper);
      if (i < this.setupState.authInput.length) dot.classOn("filled");
    }

    if (!hasCustomPin && this.setupState.view === "auth") {
      new Html("p")
        .styleJs({
          marginTop: "2rem",
          color: "#ffd700",
          fontWeight: "600",
          fontSize: "1.1rem",
          opacity: "0.9",
        })
        .text("Default PIN: 0000")
        .appendTo(authBox);
    }
  }

  renderDashboard(container) {
    const scrollWrapper = new Html("div")
      .classOn("dashboard-scroll-wrapper", "submenu-list")
      .styleJs({
        width: "100%",
        maxHeight: "100%",
        overflowY: "auto",
        paddingTop: "0.5rem",
      })
      .appendTo(container);
    attachScrollScrim(scrollWrapper);
    const grid = new Html("div")
      .classOn("setup-grid")
      .styleJs({
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: "1rem",
        width: "90%",
        maxWidth: "1000px",
        margin: "0 auto",
        padding: "2rem 0",
      })
      .appendTo(scrollWrapper);

    this.DASHBOARD_TILES.forEach((tile, idx) => {
      const tileEl = new Html("div")
        .classOn("setup-tile")
        .styleJs({
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-start",
          padding: "1.5rem 2rem",
          textAlign: "left",
        })
        .on("mouseenter", () => {
          const tiles = document.querySelectorAll(".setup-tile");
          if (tiles[this.setupState.dashboardIndex]) {
            tiles[this.setupState.dashboardIndex].classList.remove("active");
          }
          tileEl.classOn("active");
          this.setupState.dashboardIndex = idx;
        })
        .on("click", () => {
          this.setupState.dashboardIndex = idx;
          this.executeAction(tile.id);
        })
        .appendTo(grid);
      if (idx === this.setupState.dashboardIndex) tileEl.classOn("active");

      new Html("div")
        .classOn("setup-tile-icon")
        .styleJs({
          fontSize: "2rem",
          marginRight: "1.5rem",
          width: "40px",
          textAlign: "center",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        })
        .html(`<ion-icon name="${tile.icon}"></ion-icon>`)
        .appendTo(tileEl);

      new Html("div")
        .classOn("setup-tile-label")
        .styleJs({ fontSize: "1.5rem", fontWeight: "600", flex: "1" })
        .text(tile.label)
        .appendTo(tileEl);
    });

    requestAnimationFrame(() => {
      if (scrollWrapper.elm) {
        const activeTile = document.querySelector(".setup-tile.active");
        if (activeTile) {
          const cols = 2;
          const row = Math.floor(this.setupState.dashboardIndex / cols);
          const totalRows = Math.ceil(this.DASHBOARD_TILES.length / cols);
          if (row === 0) scrollWrapper.elm.scrollTop = 0;
          else if (row === totalRows - 1)
            scrollWrapper.elm.scrollTop = scrollWrapper.elm.scrollHeight;
          else
            activeTile.scrollIntoView({ block: "nearest", behavior: "auto" });
        }
      }
    });
  }

  renderSubmenu(container) {
    const menuData = this.SUBMENUS[this.setupState.activeMenuId];
    const panel = new Html("div").classOn("submenu-panel").appendTo(container);
    new Html("h2")
      .classOn("submenu-title")
      .text(menuData.title)
      .appendTo(panel);
    const list = new Html("div").classOn("submenu-list").appendTo(panel);
    attachScrollScrim(list);
    list.on("scroll", () => {
      this.setupState.submenuScrollTop = list.elm.scrollTop;
      const maxScroll = list.elm.scrollHeight - list.elm.clientHeight;
      this.setupState.wasAtBottom =
        maxScroll > 0 && maxScroll - list.elm.scrollTop <= 6;
    });

    const groups = menuData.groups || [
      { title: null, items: menuData.items || [] },
    ];

    let globalItemIndex = 0;

    groups.forEach((group) => {
      if (group.title) {
        new Html("div")
          .classOn("submenu-group-header")
          .text(group.title)
          .appendTo(list);
      }

      group.items.forEach((item) => {
        const itemIdx = globalItemIndex++;
        const row = new Html("div")
          .classOn("submenu-item")
          .on("mouseenter", () => {
            const rows = document.querySelectorAll(".submenu-item");
            if (rows[this.setupState.submenuIndex]) {
              rows[this.setupState.submenuIndex].classList.remove("active");
            }
            row.classOn("active");
            this.setupState.submenuIndex = itemIdx;
          })
          .appendTo(list);

        if (itemIdx === this.setupState.submenuIndex) row.classOn("active");

        if (item.type === "action" || item.type === "info-action") {
          row.on("click", () => {
            this.setupState.submenuIndex = itemIdx;
            item.action();
          });
        } else if (item.type === "text") {
          row.on("click", () => {
            this.setupState.submenuIndex = itemIdx;
            this.openTextEditor(item);
          });
        }

        new Html("div").classOn("submenu-label").text(item.label).appendTo(row);
        const valWrap = new Html("div").classOn("submenu-value").appendTo(row);

        if (item.type === "info") {
          valWrap.html(`<span class="info-text">${item.get()}</span>`);
        } else if (item.type === "info-action") {
          valWrap.html(
            `<span class="info-text">${item.get()}</span> <span style="opacity: 0.5; font-size: 0.8em; margin-left: 10px;">↵</span>`,
          );
        } else if (item.type === "action") {
          valWrap.text("Click or press Enter to execute");
        } else if (item.type === "text") {
          const value = String(item.get() || "")
            .trim()
            .replace(/\s*\n+\s*/g, " • ");
          const valueSpan = new Html("span")
            .classOn("info-text", "text-value")
            .text(value || "Not set")
            .appendTo(valWrap);
          if (!value) valueSpan.classOn("is-empty");
          new Html("ion-icon")
            .classOn("submenu-edit-icon")
            .attr({ name: "create-outline" })
            .appendTo(valWrap);
        } else if (item.type === "range") {
          const val = item.get();
          const p = ((val - item.min) / (item.max - item.min)) * 100;
          const bar = new ProgressBar({ value: p }).appendTo(valWrap);
          const numSpan = new Html("span").text(val).appendTo(valWrap);

          const updateRangeVisual = (newVal) => {
            const clamped = Math.max(item.min, Math.min(item.max, newVal));
            item.set(clamped);
            const newPct = ((clamped - item.min) / (item.max - item.min)) * 100;
            bar.setValue(newPct);
            numSpan.text(clamped);
          };

          row.elm._updateRange = updateRangeVisual;

          bar.on("click", (e) => {
            e.stopPropagation();
            const rect = bar.elm.getBoundingClientRect();
            const ratio = Math.max(
              0,
              Math.min(1, (e.clientX - rect.left) / rect.width),
            );
            const raw = item.min + ratio * (item.max - item.min);
            const stepped =
              Math.round((raw - item.min) / item.step) * item.step + item.min;
            this.setupState.submenuIndex = itemIdx;
            updateRangeVisual(stepped);
          });
        } else if (item.type === "select") {
          const val = item.get();
          const opt = item.options.find((o) => o.value === val);

          const leftBtn = new Html("span")
            .classOn("setup-select-arrow")
            .text("◀")
            .appendTo(valWrap);

          const selectTxt = new Html("span")
            .classOn("select-text")
            .styleJs({ cursor: "pointer" })
            .text(opt ? opt.label : val)
            .appendTo(valWrap);

          const rightBtn = new Html("span")
            .classOn("setup-select-arrow")
            .text("▶")
            .appendTo(valWrap);

          const updateSelectVisual = (newVal) => {
            item.set(newVal);
            const effectiveVal = item.get();
            const found = item.options.find((o) => o.value === effectiveVal);
            selectTxt.text(found ? found.label : effectiveVal);
          };

          const cycleSelect = (dir) => {
            this.setupState.submenuIndex = itemIdx;
            const currentVal = item.get();
            const currentIndex = item.options.findIndex(
              (o) => o.value === currentVal,
            );
            const nextIndex =
              (currentIndex + dir + item.options.length) % item.options.length;
            updateSelectVisual(item.options[nextIndex].value);
          };

          row.elm._updateSelect = (dir) => cycleSelect(dir);

          leftBtn.on("click", (e) => {
            e.stopPropagation();
            cycleSelect(-1);
          });

          selectTxt.on("click", (e) => {
            e.stopPropagation();
            cycleSelect(1);
          });

          rightBtn.on("click", (e) => {
            e.stopPropagation();
            cycleSelect(1);
          });
        }
      });
    });

    const restoreScroll = () => {
      if (!list.elm) return;
      if (this.setupState.wasAtBottom) {
        list.elm.scrollTop = list.elm.scrollHeight - list.elm.clientHeight;
      } else if (this.setupState.submenuScrollTop) {
        list.elm.scrollTop = this.setupState.submenuScrollTop;
      }
    };

    restoreScroll();
    requestAnimationFrame(restoreScroll);
  }

  destroy() {
    document.removeEventListener(
      "Encore.FsSvc.SongList.Progress",
      this.boundBuildProgress,
    );
    if (window.desktopIntegration.ipc.off) {
      window.desktopIntegration.ipc.off(
        "zoom-level-changed",
        this.boundZoomChange,
      );
    }
    if (this.previewSyncFrame) cancelAnimationFrame(this.previewSyncFrame);
    if (this.setupState.manualCalib?.active) this.exitManualCalibration();
  }
}
