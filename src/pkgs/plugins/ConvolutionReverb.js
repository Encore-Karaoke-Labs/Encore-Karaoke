import BasePlugin from "../../libs/BasePlugin.js";
import NetworkingUtility from "../../libs/networkingUtility.js";

const CONTROLS = [
  { key: "mix", label: "MIX", format: (v) => Math.round(v * 100) + " %" },
  { key: "predelay", label: "PRE-DLY", format: (v) => Math.round(v) + " ms" },
];

const IR_CONTROL_INDEX = CONTROLS.length;

/**
 * Cache decoded impulse responses by absolute path for reuse across instances.
 * @type {Map<string, { buffer: AudioBuffer, name: string }>}
 */
const impulseCache = new Map();

/**
 * Extracts the file name from an impulse response path.
 * @param {string} path - Absolute file path
 * @returns {string} File name
 */
function impulseNameFromPath(path) {
  const separator = path.lastIndexOf("/");
  return separator === -1 ? path : path.slice(separator + 1);
}

/**
 * ConvolutionReverbPlugin - Encore's convolution reverb.
 * @class ConvolutionReverbPlugin
 * @extends BasePlugin
 */
export default class ConvolutionReverbPlugin extends BasePlugin {
  /**
   * Creates a new ConvolutionReverbPlugin instance
   * @param {AudioContext} audioContext - Web Audio API context
   */
  constructor(audioContext) {
    super(audioContext);
    this.name = "Convolution Reverb";

    this.dryGain = this.audioContext.createGain();
    this.wetGain = this.audioContext.createGain();
    this.predelayNode = this.audioContext.createDelay(0.5);
    this.convolverNode = this.audioContext.createConvolver();

    this.parameters = {
      mix: {
        type: "slider",
        min: 0,
        max: 1,
        step: 0.01,
        value: 0.35,
      },
      predelay: {
        type: "slider",
        min: 0,
        max: 250,
        step: 1,
        unit: "ms",
        value: 20,
      },
    };

    this.irPath = "";
    this.irName = "";
    this.irLoadToken = 0;

    this.dryGain.gain.value = 1.0 - this.parameters.mix.value;
    this.wetGain.gain.value = this.parameters.mix.value;
    this.predelayNode.delayTime.value = this.parameters.predelay.value / 1000;

    this.input.connect(this.dryGain).connect(this.output);
    this.input
      .connect(this.predelayNode)
      .connect(this.convolverNode)
      .connect(this.wetGain)
      .connect(this.output);

    this.isDragging = false;
    this.currentDragIndex = -1;
  }

  /**
   * Returns the reverb return without the dry signal for wet-only monitoring.
   *
   * @returns {AudioNode}
   */
  getWetOutput() {
    return this.wetGain;
  }

  /**
   * Sets a parameter value.
   * @param {string} key - Parameter key (mix, predelay, irPath)
   * @param {*} value - New parameter value
   */
  setParameter(key, value) {
    if (key === "irPath") {
      this.irPath = value || "";
      this.irName = impulseNameFromPath(this.irPath);

      const cached = impulseCache.get(this.irPath);
      if (cached) {
        this._applyImpulseResponse(cached);
      } else if (this.irPath) {
        void this._loadImpulsePath(this.irPath);
      } else {
        this.convolverNode.buffer = null;
        this._updateImpulseLabels();
      }
      return;
    }

    if (!this.parameters[key]) return;
    this.parameters[key].value = value;

    const now = this.audioContext.currentTime;
    const smoothTime = 0.02;

    switch (key) {
      case "mix":
        this.dryGain.gain.setTargetAtTime(1.0 - value, now, smoothTime);
        this.wetGain.gain.setTargetAtTime(value, now, smoothTime);
        break;

      case "predelay":
        this.predelayNode.delayTime.setTargetAtTime(
          value / 1000,
          now,
          smoothTime,
        );
        break;
    }

    const controlIndex = CONTROLS.findIndex((c) => c.key === key);
    if (controlIndex !== -1 && this.controlElements) {
      this._updateControlVisuals(controlIndex);
    }
  }

  /**
   * Routes a decoded impulse response into the convolver.
   * @private
   * @param {{buffer: AudioBuffer, name: string}} impulse - Cached impulse data
   */
  _applyImpulseResponse(impulse) {
    this.convolverNode.buffer = impulse.buffer;
    this.irName = impulse.name;
    this._setIrStatus("READY", "#89cff0");
    this._updateImpulseLabels();
  }

  /**
   * Opens the native file picker for choosing an impulse response.
   * @private
   */
  async _openFilePicker() {
    try {
      const path = await window.desktopIntegration.ipc.invoke(
        "select-impulse-response",
      );
      if (path) this.setParameter("irPath", path);
    } catch (e) {
      console.error("[FORTE SVC] Failed to open impulse response picker", e);
    }
  }

  /**
   * Reads, decodes and loads an impulse response from an absolute path.
   * @private
   * @param {string} path - Absolute path of the impulse response file
   */
  async _loadImpulsePath(path) {
    const token = ++this.irLoadToken;
    this._setIrStatus("LOADING...", "#ffd700");

    try {
      const url = await NetworkingUtility.getFileLink(path);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const arrayBuffer = await response.arrayBuffer();
      const buffer = await this.audioContext.decodeAudioData(arrayBuffer);

      const name = impulseNameFromPath(path);
      impulseCache.set(path, { buffer, name });

      if (token !== this.irLoadToken || this.irPath !== path) return;
      this._applyImpulseResponse({ buffer, name });
    } catch (e) {
      if (token !== this.irLoadToken) return;
      console.error(`[FORTE SVC] Failed to load impulse response "${path}"`, e);
      this._setIrStatus("MISSING FILE", "#ff5555");
      this._updateImpulseLabels();
    }
  }

  /**
   * Updates the impulse response status text.
   * @private
   * @param {string} text - Status to display
   * @param {string} color - CSS color for the status
   */
  _setIrStatus(text, color) {
    if (!this.irStatusLabel) return;
    this.irStatusLabel.text(text).styleJs({ color });
  }

  /**
   * Refreshes the impulse response name label from the current state.
   * @private
   */
  _updateImpulseLabels() {
    if (!this.irNameLabel) return;

    if (this.irPath) {
      const loaded = Boolean(this.convolverNode.buffer);
      this.irNameLabel
        .text(this.irName || impulseNameFromPath(this.irPath))
        .styleJs({ color: loaded ? "#89cff0" : "#ffb347" });
    } else {
      this.irNameLabel
        .text("No impulse response loaded")
        .styleJs({ color: "rgba(255, 255, 255, 0.35)" });
      this._setIrStatus("", "#89cff0");
    }
  }

  /**
   * Renders the custom GUI for the convolution reverb.
   * @param {HTMLElement} wrapper - Container element for the GUI
   * @param {Html} Html - HTML builder utility class
   */
  renderGUI(wrapper, Html) {
    this.activeControlIndex = 0;
    this.controlElements = [];
    this._removeGlobalMouseListeners();

    const container = new Html("div")
      .styleJs({
        display: "flex",
        flexDirection: "column",
        gap: "1.25rem",
        padding: "1.5rem",
        backgroundColor: "rgba(0, 0, 0, 0.4)",
        borderRadius: "12px",
        border: "1px solid rgba(255, 255, 255, 0.1)",
        boxShadow: "inset 0 5px 20px rgba(0,0,0,0.5)",
        height: "100%",
        width: "100%",
        boxSizing: "border-box",
      })
      .appendTo(wrapper);

    const irPanel = new Html("div")
      .styleJs({
        display: "flex",
        alignItems: "center",
        gap: "1rem",
        flexWrap: "wrap",
        padding: "1rem 1.25rem",
        backgroundColor: "rgba(255, 255, 255, 0.03)",
        border: "1px solid rgba(255, 255, 255, 0.1)",
        borderRadius: "8px",
        width: "100%",
        boxSizing: "border-box",
      })
      .appendTo(container);

    this.irButton = new Html("div")
      .styleJs({
        fontFamily: "'Rajdhani', sans-serif",
        fontWeight: "700",
        fontSize: "1rem",
        letterSpacing: "0.05em",
        color: "#89cff0",
        padding: "0.55rem 1.2rem",
        borderRadius: "6px",
        border: "1px solid rgba(137, 207, 240, 0.4)",
        backgroundColor: "rgba(137, 207, 240, 0.1)",
        cursor: "var(--cursor-pointer)",
        whiteSpace: "nowrap",
        transition: "all 0.2s ease",
      })
      .text("SELECT FILE...")
      .appendTo(irPanel);

    this.irButton.on("click", () => {
      this.activeControlIndex = IR_CONTROL_INDEX;
      this._updatePluginHighlight();
      void this._openFilePicker();
    });

    this.irNameLabel = new Html("div")
      .styleJs({
        fontFamily: "'Rajdhani', sans-serif",
        fontWeight: "700",
        fontSize: "1.05rem",
        color: "rgba(255, 255, 255, 0.35)",
        flex: "1",
        minWidth: "120px",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      })
      .text("No impulse response loaded")
      .appendTo(irPanel);

    this.irStatusLabel = new Html("div")
      .styleJs({
        fontFamily: "'Rajdhani', sans-serif",
        fontWeight: "700",
        fontSize: "0.9rem",
        letterSpacing: "0.05em",
        color: "#89cff0",
        whiteSpace: "nowrap",
      })
      .appendTo(irPanel);

    const faderRow = new Html("div")
      .styleJs({
        display: "flex",
        gap: "2rem",
        justifyContent: "space-evenly",
        alignItems: "center",
        flex: "1",
        minHeight: "240px",
      })
      .appendTo(container);

    CONTROLS.forEach((ctrl, idx) => {
      const col = new Html("div")
        .styleJs({
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "1.5rem",
          flex: "1",
        })
        .appendTo(faderRow);

      const valLabel = new Html("div")
        .styleJs({
          fontFamily: "'Rajdhani', sans-serif",
          fontWeight: "700",
          fontSize: "1.4rem",
          color: "#89cff0",
          height: "1.5rem",
          transition: "color 0.2s ease",
        })
        .appendTo(col);

      const trackContainer = new Html("div")
        .styleJs({
          position: "relative",
          width: "14px",
          height: "200px",
          backgroundColor: "rgba(0, 0, 0, 0.6)",
          borderRadius: "7px",
          border: "1px solid rgba(255, 255, 255, 0.15)",
          display: "flex",
          justifyContent: "center",
        })
        .appendTo(col);

      const trackFill = new Html("div")
        .styleJs({
          position: "absolute",
          bottom: "0",
          width: "100%",
          backgroundColor: "rgba(137, 207, 240, 0.2)",
          borderRadius: "7px",
          transition: "height 0.1s linear, background-color 0.2s ease",
        })
        .appendTo(trackContainer);

      const faderThumb = new Html("div")
        .styleJs({
          position: "absolute",
          width: "36px",
          height: "16px",
          backgroundColor: "#89cff0",
          borderRadius: "4px",
          boxShadow: "0 0 10px rgba(137, 207, 240, 0.4)",
          zIndex: 2,
          pointerEvents: "none",
          transition: "background-color 0.2s ease, box-shadow 0.2s ease",
        })
        .appendTo(trackContainer);

      const hitArea = new Html("div")
        .styleJs({
          position: "absolute",
          top: "-15px",
          bottom: "-15px",
          left: "-25px",
          right: "-25px",
          cursor: "var(--cursor-pointer)",
          zIndex: 5,
        })
        .appendTo(trackContainer);

      hitArea.on("mousedown", (e) => {
        this.isDragging = true;
        this.currentDragIndex = idx;
        this.activeControlIndex = idx;
        this._updatePluginHighlight();
        this._handleMouseFader(e, idx);
      });

      const nameLabel = new Html("div")
        .styleJs({
          fontFamily: "'Rajdhani', sans-serif",
          fontWeight: "700",
          fontSize: "1.2rem",
          color: "rgba(255, 255, 255, 0.5)",
          padding: "0.4rem 0.8rem",
          borderRadius: "6px",
          letterSpacing: "0.1em",
          transition: "all 0.2s ease",
        })
        .text(ctrl.label)
        .appendTo(col);

      this.controlElements.push({
        valLabel,
        trackContainer,
        trackFill,
        faderThumb,
        nameLabel,
        ctrl,
      });

      this._updateControlVisuals(idx);
    });

    this._updateImpulseLabels();
    this._updatePluginHighlight();
    this._setupGlobalMouseEvents();
  }

  /**
   * Updates fader position based on mouse movement
   * @private
   * @param {MouseEvent} e - Mouse event with clientY position
   * @param {number} idx - Control index being adjusted
   */
  _handleMouseFader(e, idx) {
    const elData = this.controlElements[idx];
    const rect = elData.trackContainer.elm.getBoundingClientRect();

    let y = e.clientY - rect.top;
    y = Math.max(0, Math.min(rect.height, y));
    const percent = 1 - y / rect.height;

    const key = elData.ctrl.key;
    const min = this.parameters[key].min;
    const max = this.parameters[key].max;

    let val = min + percent * (max - min);
    if (key === "predelay") val = Math.round(val);
    else val = Math.round(val * 100) / 100;

    this.setParameter(key, val);
    this._updateControlVisuals(idx);
  }

  /**
   * Updates visual representation of a control (fader position, value display)
   * @private
   * @param {number} idx - Control index to update
   */
  _updateControlVisuals(idx) {
    const elData = this.controlElements[idx];
    if (!elData) return;
    const key = elData.ctrl.key;
    const val = this.parameters[key].value;

    elData.valLabel.text(elData.ctrl.format(val));

    const min = this.parameters[key].min;
    const max = this.parameters[key].max;
    const percentage = ((val - min) / (max - min)) * 100;

    elData.faderThumb.styleJs({ bottom: `calc(${percentage}% - 8px)` });
    elData.trackFill.styleJs({ height: `${percentage}%` });
  }

  /**
   * Returns the array of control elements used for active-state highlighting.
   * @returns {Array<Object>}
   */
  _getHighlightElements() {
    return this.controlElements;
  }

  /**
   * Returns the index of the currently active control.
   * @returns {number}
   */
  _getActiveIndex() {
    return this.activeControlIndex;
  }

  /**
   * Highlights the active fader or the impulse response button.
   */
  _updatePluginHighlight() {
    super._updatePluginHighlight();
    if (!this.irButton) return;

    const active = this.activeControlIndex === IR_CONTROL_INDEX;
    this.irButton.styleJs({
      borderColor: active ? "#ffd700" : "rgba(137, 207, 240, 0.4)",
      backgroundColor: active
        ? "rgba(255, 215, 0, 0.15)"
        : "rgba(137, 207, 240, 0.1)",
      color: active ? "#ffd700" : "#89cff0",
      boxShadow: active ? "0 0 15px rgba(255, 215, 0, 0.4)" : "none",
    });
  }

  /**
   * Processes keyboard input for control navigation and value adjustment.
   * @param {KeyboardEvent} e - Keyboard event
   * @returns {boolean} True if event was consumed, false otherwise
   */
  handleKeyDown(e) {
    if (e.key === "ArrowLeft") {
      if (this.activeControlIndex > 0) {
        this.activeControlIndex--;
        this._updatePluginHighlight();
        return true;
      }
      return false;
    } else if (e.key === "ArrowRight") {
      if (this.activeControlIndex < IR_CONTROL_INDEX) {
        this.activeControlIndex++;
        this._updatePluginHighlight();
        return true;
      }
      return false;
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      if (this.activeControlIndex === IR_CONTROL_INDEX) return true;

      e.preventDefault();
      const elData = this.controlElements[this.activeControlIndex];
      const key = elData.ctrl.key;
      const step = key === "predelay" ? 5 : 0.05;
      let val = this.parameters[key].value;
      val += e.key === "ArrowUp" ? step : -step;
      val = Math.max(
        this.parameters[key].min,
        Math.min(this.parameters[key].max, val),
      );

      this.setParameter(key, val);
      this._updateControlVisuals(this.activeControlIndex);
      return true;
    } else if (
      e.key === "Enter" &&
      this.activeControlIndex === IR_CONTROL_INDEX
    ) {
      e.preventDefault();
      void this._openFilePicker();
      return true;
    }

    return false;
  }

  /**
   * Disconnects audio nodes and removes event listeners.
   */
  disconnect() {
    super.disconnect();
    this.predelayNode.disconnect();
    this.convolverNode.disconnect();
    this.dryGain.disconnect();
    this.wetGain.disconnect();
  }
}
