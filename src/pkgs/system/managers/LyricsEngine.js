import NetworkingUtility from "../../../libs/networkingUtility.js";
import Romanizer from "../../../modules/Romanizer.js";

const INTERLUDE_TIPS = [
  "”Maybe there's only a dark road up ahead. But you still have to believe and keep going. Believe that the stars will light your path, even a little bit.” - Kaori Miyazono, Your Lie in April (2014)",
  "”Music speaks louder than words.” - Kousei Arima, Your Lie in April (2014)",
  "”Rock resonates as the music of the perpetual underdog. Is it really rock if it's sung by life's winners?” - Hitori Gotoh, Bocchi The Rock! (2022)",
  "”Wonderhoy!” - Emu Otori of WonderlandsxShowtime, Project SEKAI (2020)",
  "”You don't become an idol simply because of looks. You have to have heart as well. Having the desire to work hard for your fans—that is the most important thing an idol can have.” Shizuku Hinomori of MORE MORE JUMP!, Project SEKAI (2020)",
  "”Tomorrow will always be a better day.” - Haruka Kiritani of MORE MORE JUMP!, Project SEKAI (2020)",
  "”Remember, an idol is someone who gives hope to their fans.” - Airi Momoi of MORE MORE JUMP!, Project SEKAI (2020)",
  "TIP: You can use your phone to queue songs by scanning the QR code!",
  "TIP: You can search for songs by title, artist, or song number by pressing Y. You can search by acronym too!",
  "TIP: Press F2 to enter the Setup in the Main Menu.",
  "TIP: Press F1 to learn more about Encore's keybinds!",
  "TIP: Adjust the instrumental volume using the - and = keys.",
  "TIP: Adjust the mic volume by holding Shift and using the - and = keys.",
  "Take a deep breath and get ready for the next verse.",
  "Grab a drink and rest your vocal cords.",
];

const EXPERIMENTAL_INTERLUDES = [
  "”Get freaky 🤑🤑” - Stariix, Encore Karaoke Labs",
  "”it had to wait 9 months” - Austin, Encore Karaoke Labs\n”Who's the mother? Electron Forge” - Austin, Encore Karaoke Labs\n”It's a girl! Who's the father? SkySorcerer!” - ”Dave”, Encore Karaoke Labs\n”ok 'dave'” - SkySorcerer, Founder @ Encore Karaoke Labs",
];

// How long Session lyrics may extrapolate past the last time sync before they
// freeze (the singer paused or stalled playback).
const SESSION_SYNC_GRACE_MS = 400;

// A sync sample further than this from the predicted position is treated as a
// seek/restart and applied immediately instead of being eased into.
const SESSION_SYNC_RESYNC_SECONDS = 0.5;

// Maximum rate (in seconds per second) at which a small sync error is corrected
// on top of the current playback tempo.
const SESSION_SYNC_CORRECTION_RATE = 0.5;

const FINAL_LINE_MIN_READ_MS = 3000;
const FINAL_LINE_READ_PER_CHAR_MS = 110;
const FINAL_LINE_MAX_READ_MS = 10000;
const FINAL_LINE_MIN_HOLD_MS = 2500;
const FINAL_LINE_FADE_MS = 1500;

const LRC_LINE_TIMESTAMP = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_WORD_TIMESTAMP = /<(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?>/g;

/**
 * Converts a timestamp regex match into seconds.
 * @param {RegExpMatchArray} match
 * @returns {number}
 */
const parseLrcTimestamp = (match) => {
  const minutes = Number.parseInt(match[1], 10) || 0;
  const seconds = Number.parseInt(match[2], 10) || 0;
  const fraction = match[3]
    ? Number.parseInt(match[3].padEnd(3, "0").slice(0, 3), 10) || 0
    : 0;
  return minutes * 60 + seconds + fraction / 1000;
};

export const COLOR_PALETTES = {
  white: {
    label: "White",
    main: "#ffffff",
    stroke: "#010141",
    dim: "rgba(255, 255, 255, 0.4)",
    dimStroke: "rgba(1, 1, 65, 0.6)",
    ruby: {
      main: "#f2f2ff",
      stroke: "#01012b",
      dim: "rgba(230, 230, 255, 0.35)",
      dimStroke: "rgba(1, 1, 45, 0.5)",
    },
    romaji: {
      text: "rgba(235, 238, 255, 0.88)",
      stroke: "rgba(5, 5, 45, 0.85)",
    },
  },
  red: {
    label: "Red",
    main: "#ff6666",
    stroke: "#660000",
    dim: "rgba(255, 102, 102, 0.35)",
    dimStroke: "rgba(102, 0, 0, 0.6)",
    ruby: {
      main: "#ffe6e6",
      stroke: "#4d0000",
      dim: "rgba(255, 180, 180, 0.35)",
      dimStroke: "rgba(77, 0, 0, 0.5)",
    },
    romaji: {
      text: "rgba(255, 180, 180, 0.85)",
      stroke: "rgba(60, 0, 0, 0.85)",
    },
  },
  orange: {
    label: "Orange",
    main: "#ffb233",
    stroke: "#804000",
    dim: "rgba(255, 178, 51, 0.35)",
    dimStroke: "rgba(128, 64, 0, 0.6)",
    ruby: {
      main: "#fff2e6",
      stroke: "#663300",
      dim: "rgba(255, 210, 150, 0.35)",
      dimStroke: "rgba(102, 51, 0, 0.5)",
    },
    romaji: {
      text: "rgba(255, 215, 160, 0.85)",
      stroke: "rgba(70, 35, 0, 0.85)",
    },
  },
  yellow: {
    label: "Yellow",
    main: "#ffff33",
    stroke: "#665200",
    dim: "rgba(255, 255, 51, 0.35)",
    dimStroke: "rgba(102, 82, 0, 0.6)",
    ruby: {
      main: "#fffefa",
      stroke: "#594700",
      dim: "rgba(255, 255, 180, 0.35)",
      dimStroke: "rgba(89, 71, 0, 0.5)",
    },
    romaji: {
      text: "rgba(255, 255, 170, 0.85)",
      stroke: "rgba(60, 45, 0, 0.85)",
    },
  },
  green: {
    label: "Green",
    main: "#66ff66",
    stroke: "#004d00",
    dim: "rgba(102, 255, 102, 0.35)",
    dimStroke: "rgba(0, 77, 0, 0.6)",
    ruby: {
      main: "#eafeea",
      stroke: "#003800",
      dim: "rgba(180, 255, 180, 0.35)",
      dimStroke: "rgba(0, 56, 0, 0.5)",
    },
    romaji: {
      text: "rgba(180, 255, 180, 0.85)",
      stroke: "rgba(0, 40, 0, 0.85)",
    },
  },
  blue: {
    label: "Blue",
    main: "#66e6ff",
    stroke: "#004d66",
    dim: "rgba(102, 230, 255, 0.35)",
    dimStroke: "rgba(0, 77, 102, 0.6)",
    ruby: {
      main: "#e6faff",
      stroke: "#00364d",
      dim: "rgba(180, 240, 255, 0.35)",
      dimStroke: "rgba(0, 54, 77, 0.5)",
    },
    romaji: {
      text: "rgba(180, 242, 255, 0.85)",
      stroke: "rgba(0, 45, 60, 0.85)",
    },
  },
  purple: {
    label: "Purple",
    main: "#d966ff",
    stroke: "#4d0066",
    dim: "rgba(217, 102, 255, 0.35)",
    dimStroke: "rgba(77, 0, 102, 0.6)",
    ruby: {
      main: "#f9e6ff",
      stroke: "#33004d",
      dim: "rgba(240, 180, 255, 0.35)",
      dimStroke: "rgba(51, 0, 77, 0.5)",
    },
    romaji: {
      text: "rgba(240, 180, 255, 0.85)",
      stroke: "rgba(60, 0, 80, 0.85)",
    },
  },
  pink: {
    label: "Pink",
    main: "#ff66b3",
    stroke: "#660033",
    dim: "rgba(255, 102, 179, 0.35)",
    dimStroke: "rgba(102, 0, 51, 0.6)",
    ruby: {
      main: "#ffe6f2",
      stroke: "#4d0026",
      dim: "rgba(255, 180, 215, 0.35)",
      dimStroke: "rgba(77, 0, 38, 0.5)",
    },
    romaji: {
      text: "rgba(255, 180, 215, 0.85)",
      stroke: "rgba(60, 0, 40, 0.85)",
    },
  },
};

export default class LyricsEngine {
  /**
   * @param {Object} context - The shared context
   */
  constructor(context) {
    this.ctx = context;

    if (this.ctx.state.isEasterEggInterludeEnabled) {
      console.log("ooo freaky 🤪");
      INTERLUDE_TIPS.push(EXPERIMENTAL_INTERLUDES);
    }

    this.asianRegex =
      /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
    this.tempTips = structuredClone(INTERLUDE_TIPS);
    this._interludeImageToken = 0;
    this._lastInterludeImagePath = null;
    this._interludeImageBag = [];
    this._interludeImageBagKey = null;

    this.lyricsCtx = null;
    this.lyricsRafId = null;
    this.boundTimeUpdate = null;
    this.nextLineUpdateTimeout = null;

    this.romajiCache = {};
    this.pendingRomajiFetches = new Set();

    this.lineCaches = [this._createLineCache(), this._createLineCache()];

    this._requestCanvasCacheUpdate = false;
    this._layoutEpoch = 0;
    Object.defineProperty(this, "requestCanvasCacheUpdate", {
      configurable: true,
      get: () => this._requestCanvasCacheUpdate,
      set: (value) => {
        const next = Boolean(value);
        if (next && !this._requestCanvasCacheUpdate) this._layoutEpoch++;
        this._requestCanvasCacheUpdate = next;
      },
    });

    this.parsedLrc = [];
    this.interludes = [];
    this.countdowns = [];
    this.allMidiSyllables = [];
    this.renderableLines = [];
    this.midiLines = null;
    this.currentSongLineIndex = 0;
    this.midiLinePhaseStart = 0;
    this.midiShowingPreviousLine = false;
    this.lrcShowingPreviousLine = false;

    this.finalLineFadeWindow = null;
    this._finalFadeNotified = false;

    this.currentMediaTime = 0;
    this.lastMediaTimeUpdate = null;

    this.lyricMode = null;
    this.hasEnhancedLrc = false;
    this.drawLoopActive = false;

    this._lastLayoutEpoch = -1;
    this._lastQuantizedTime = -1;
    this._lastFadeActive = false;
    this._lastCustomizerOpen = false;

    this.remoteLyricsActive = false;
    this.remoteLyricsSongKey = null;
    this.remoteLyricConfig = null;
    this.remoteClock = null;
    this.remoteTimeRafId = null;
    this.lastLyricsTimeBroadcast = 0;
    this.lastSessionLyricsPayload = null;
    this.lastOverlayTimeBroadcast = 0;
    this.boundPlaybackUpdate = null;

    this.resizeLyricsCanvas = this.resizeLyricsCanvas.bind(this);
    this._onVisibilityChange = this._onVisibilityChange.bind(this);
    window.addEventListener("resize", this.resizeLyricsCanvas);
    document.addEventListener("visibilitychange", this._onVisibilityChange);
  }

  init() {
    const canvas = this.ctx.dom.lyricsCanvas.elm;
    this.lyricsCtx = canvas.getContext("2d", { alpha: true });
    this.resizeLyricsCanvas();
  }

  reset() {
    this.cleanupEvents();
    this.clearOverlayLyrics();
    this._hasBroadcastInitialLyrics = false;
    this.currentSongLineIndex = 0;
    this.midiLinePhaseStart = 0;
    this.midiShowingPreviousLine = false;
    this.lrcShowingPreviousLine = false;

    this.finalLineFadeWindow = null;
    this._finalFadeNotified = false;

    this.currentMediaTime = 0;
    this.lastMediaTimeUpdate = null;

    if (this.ctx.state.isInterludeActive) {
      this.ctx.state.isInterludeActive = false;
      this.ctx.dom.interludeOverlay.classOff("visible");
      this.hideInterludeImage();
      this.ctx.dom.lyricsCanvas.styleJs({ opacity: "1" });
      this.ctx.dom.lyricsCanvas.classOff("interlude-hidden");
      if (this.ctx.dom.interludeProgress)
        this.ctx.dom.interludeProgress.styleJs({ width: "0%" });
    }
    this.hideInterludeImage();

    if (this.remoteTimeRafId) cancelAnimationFrame(this.remoteTimeRafId);
    this.remoteTimeRafId = null;
    this.remoteClock = null;
    this.remoteLyricsActive = false;
    this.remoteLyricsSongKey = null;
    this.remoteLyricConfig = null;
    this.lyricMode = null;
    this.hasEnhancedLrc = false;
    this.drawLoopActive = false;
    this._lastLayoutEpoch = -1;
    this._lastQuantizedTime = -1;
    this._lastFadeActive = false;
    this._lastCustomizerOpen = false;
    this.lastLyricsTimeBroadcast = 0;
    this.lastSessionLyricsPayload = null;
    this.lastOverlayTimeBroadcast = 0;

    this.romajiCache = {};
    this.pendingRomajiFetches = new Set();

    this.ctx.dom.countdownDisplay.classOff("visible").text("");
    this.lastCountdownTick = null;

    if (this.lyricsRafId) cancelAnimationFrame(this.lyricsRafId);
    if (this.lyricsCtx) {
      this.lyricsCtx.save();
      this.lyricsCtx.setTransform(1, 0, 0, 1, 0, 0);
      this.lyricsCtx.clearRect(
        0,
        0,
        this.ctx.dom.lyricsCanvas.elm.width,
        this.ctx.dom.lyricsCanvas.elm.height,
      );
      this.lyricsCtx.restore();
    }

    this.renderableLines = [];
    this.currentMidiLine1 = [];
    this.currentMidiLine2 = [];
    this.currentLrcLine1 = null;
    this.currentLrcLine2 = null;
    this.midiLines = null;
    this.allMidiSyllables = null;
    this.parsedLrc = [];
    this.interludes = [];
    this.countdowns = [];
  }

  hideInterludeImage() {
    this._interludeImageToken++;
    const img = this.ctx.dom.interludeImage;
    if (img) img.classOff("visible");
  }

  pickInterludeImage(paths) {
    const key = paths.join("\n");
    if (this._interludeImageBagKey !== key) {
      this._interludeImageBagKey = key;
      this._interludeImageBag = [];
      this._lastInterludeImagePath = null;
    }

    if (this._interludeImageBag.length === 0) {
      const bag = [...paths];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      if (bag.length > 1 && bag[0] === this._lastInterludeImagePath) {
        [bag[0], bag[1]] = [bag[1], bag[0]];
      }
      this._interludeImageBag = bag;
    }

    return this._interludeImageBag.shift();
  }

  hasInterludeImages() {
    const paths =
      this.ctx.root.library?.libraryInfo?.manifest?.additionalContents
        ?.interludeImages;
    return Array.isArray(paths) && paths.some((p) => p);
  }

  async showInterludeImage() {
    const img = this.ctx.dom.interludeImage;
    if (!img) return;
    if (this.getInterludeDisplay() !== "image") {
      this.hideInterludeImage();
      return;
    }

    const libraryInfo = this.ctx.root.library?.libraryInfo;
    const rawPaths = libraryInfo?.manifest?.additionalContents?.interludeImages;
    const paths = Array.isArray(rawPaths)
      ? [...new Set(rawPaths.filter((p) => typeof p === "string" && p))]
      : [];
    if (paths.length === 0) {
      this.hideInterludeImage();
      return;
    }

    const chosen = this.pickInterludeImage(paths);
    this._lastInterludeImagePath = chosen;

    const token = ++this._interludeImageToken;
    const base = String(libraryInfo.path || "")
      .replace(/\\/g, "/")
      .replace(/\/+$/, "");
    const rel = String(chosen).replace(/\\/g, "/").replace(/^\/+/, "");
    let imageUrl = null;
    try {
      imageUrl = await NetworkingUtility.getFileLink(`${base}/${rel}`);
    } catch (err) {
      console.warn("[LyricsEngine] Could not resolve interlude image:", err);
    }

    if (token !== this._interludeImageToken) return;
    if (!this.ctx.state.isInterludeActive) return;
    if (this.getInterludeDisplay() !== "image") return;
    if (imageUrl) {
      img.attr({ src: imageUrl.href });
      img.classOn("visible");
    }
  }

  getInterludeDisplay() {
    const display = this.ctx.config.videoConfig?.interludeDisplay;
    if (display === "box" || display === "image" || display === "none") {
      return display;
    }
    if (this.ctx.config.videoConfig?.hideInterludeBox) return "none";
    return this.hasInterludeImages() ? "image" : "box";
  }

  /**
   * Returns the mode to show now.
   */
  getActiveInterludeDisplay() {
    const mode = this.getInterludeDisplay();
    if (mode === "image" && !this.hasInterludeImages()) return "box";
    return mode;
  }

  /**
   * Shows or hides the Interlude box/image to match the current setting
   * and state.
   */
  applyInterludeVisibility() {
    const overlay = this.ctx.dom.interludeOverlay;
    if (!overlay) return;
    const mode = this.getActiveInterludeDisplay();
    const active = this.ctx.state.isInterludeActive;

    if (active && mode === "box") {
      const tipEl = this.ctx.dom.interludeTipBox?.elm;
      if (tipEl && !tipEl.textContent.trim()) {
        const tip =
          this.tempTips[Math.floor(Math.random() * this.tempTips.length)];
        this.ctx.dom.interludeTipBox.text(tip);
        this.tempTips.splice(this.tempTips.indexOf(tip), 1);
        if (this.tempTips.length === 0)
          this.tempTips = structuredClone(INTERLUDE_TIPS);
      }
      overlay.classOn("visible");
    } else {
      overlay.classOff("visible");
    }

    if (active && mode === "image") {
      this.showInterludeImage();
    } else {
      this.hideInterludeImage();
    }
  }

  cleanupEvents() {
    if (this.nextLineUpdateTimeout) clearTimeout(this.nextLineUpdateTimeout);
    this.nextLineUpdateTimeout = null;

    if (this.boundTimeUpdate)
      document.removeEventListener(
        "Encore.Forte.Playback.TimeUpdate",
        this.boundTimeUpdate,
      );

    if (this.boundPlaybackUpdate)
      document.removeEventListener(
        "Encore.Forte.Playback.Update",
        this.boundPlaybackUpdate,
      );

    this.boundTimeUpdate = null;
    this.boundPlaybackUpdate = null;

    document.removeEventListener("visibilitychange", this._onVisibilityChange);
  }

  /**
   * Pauses the lyrics draw loop when the tab is hidden
   */
  _onVisibilityChange() {
    if (document.hidden) {
      this.drawLoopActive = false;
      if (this.lyricsRafId) {
        cancelAnimationFrame(this.lyricsRafId);
        this.lyricsRafId = null;
      }
    } else {
      this._ensureDrawLoop();
    }
  }

  resizeLyricsCanvas() {
    if (!this.ctx.dom.lyricsCanvas) return;
    const canvas = this.ctx.dom.lyricsCanvas.elm;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.min(window.innerWidth * 0.9, 1400);

    const logicalWidth = width;
    const fontScale = this.ctx.state.lyricFontSizeScale ?? 1.0;
    const mainFontSize = Math.floor(logicalWidth * 0.045 * fontScale);
    const fixedHeight = Math.max(250, mainFontSize * 10);

    this.logicalWidth = logicalWidth;
    this.logicalHeight = fixedHeight;

    canvas.width = width * dpr;
    canvas.height = fixedHeight * dpr;
    const margin = Number(this.ctx.state.lyricBottomMargin) || 0;
    this.ctx.dom.lyricsCanvas.styleJs({
      width: `${width}px`,
      height: `${fixedHeight}px`,
      transform: `translateY(${-margin}px)`,
    });
    if (this.lyricsCtx) {
      this.lyricsCtx.setTransform(1, 0, 0, 1, 0, 0);
      this.lyricsCtx.scale(dpr, dpr);
    }

    this.requestCanvasCacheUpdate = true;
    if (this.ctx.state.mode === "player") this.calculateLyricLayout();
  }

  getDuetColors(role) {
    const defaultMappings = {
      default: "white",
      m: "blue",
      f: "yellow",
      m2: "red",
      f2: "green",
      a: "orange",
    };
    const configuredColors = this.ctx.config.videoConfig?.lyricColors || {};
    const colorKey = configuredColors[role] || defaultMappings[role] || "white";
    return COLOR_PALETTES[colorKey] || COLOR_PALETTES.white;
  }

  /**
   * Anchors the top/bottom line cycle at the most recent interlude that has
   * finished before the given line.
   * @param {number} [lineIndex]
   */
  syncMidiLinePhaseToIndex(lineIndex = this.currentSongLineIndex) {
    if (!this.midiLines || this.midiLines.length === 0) {
      this.midiLinePhaseStart = 0;
      return;
    }

    const lineStart = this.midiLines[lineIndex]?.[0]?.absoluteTime;
    let anchor = 0;

    if (Number.isFinite(lineStart) && Array.isArray(this.interludes)) {
      for (const interlude of this.interludes) {
        if (!interlude || interlude.end > lineStart) continue;

        for (let i = anchor; i < this.midiLines.length; i++) {
          const start = this.midiLines[i]?.[0]?.absoluteTime;
          if (Number.isFinite(start) && start >= interlude.end) {
            anchor = i;
            break;
          }
        }
      }
    }

    this.midiLinePhaseStart = anchor;
  }

  /**
   * Returns 0 when a MIDI line should render at the top and 1 when it should
   * render at the bottom.
   * @param {number} [lineIndex]
   * @returns {0|1}
   */
  getMidiLinePhase(lineIndex = this.currentSongLineIndex) {
    this.syncMidiLinePhaseToIndex(lineIndex);
    const phaseStart = this.midiLinePhaseStart ?? 0;
    return (((lineIndex - phaseStart) % 2) + 2) % 2;
  }

  /**
   * Returns true when the given MIDI line is the last line before an
   * interlude.
   * @param {number} [lineIndex]
   * @returns {boolean}
   */
  isLineBeforeInterlude(lineIndex = this.currentSongLineIndex) {
    if (
      !this.midiLines ||
      !Array.isArray(this.interludes) ||
      this.interludes.length === 0
    ) {
      return false;
    }

    const currentLine = this.midiLines[lineIndex];
    const nextLine = this.midiLines[lineIndex + 1];
    if (
      !currentLine ||
      currentLine.length === 0 ||
      !nextLine ||
      nextLine.length === 0
    ) {
      return false;
    }

    let currentEnd = Number.NEGATIVE_INFINITY;
    for (const syllable of currentLine) {
      const end = Number(
        Number.isFinite(syllable.endTime)
          ? syllable.endTime
          : syllable.absoluteTime,
      );
      if (Number.isFinite(end)) currentEnd = Math.max(currentEnd, end);
    }

    const nextStart = Number(nextLine[0]?.absoluteTime);
    if (!Number.isFinite(currentEnd) || !Number.isFinite(nextStart)) {
      return false;
    }

    return this.interludes.some(
      (interlude) =>
        interlude &&
        interlude.start >= currentEnd &&
        interlude.start < nextStart,
    );
  }

  /**
   * Rebuilds the pair of MIDI lines that should be written to the top and
   * bottom lyric rows for the current line index.
   */
  updateCurrentMidiLinePair() {
    if (!this.midiLines || this.midiLines.length === 0) return;

    const idx = this.currentSongLineIndex;
    const isLastLine =
      this.midiLines.length >= 2 && idx === this.midiLines.length - 1;
    const pairWithPrevious = isLastLine || this.isLineBeforeInterlude(idx);
    const previousBeforeInterlude =
      idx > 0 && this.isLineBeforeInterlude(idx - 1);
    const showPrevious =
      !previousBeforeInterlude &&
      (pairWithPrevious || (this.midiShowingPreviousLine && idx > 0));
    const isTopLine = this.getMidiLinePhase(idx) === 0;

    if (showPrevious) {
      if (isTopLine) {
        this.currentMidiLine1 = this.midiLines[idx] || [];
        this.currentMidiLine2 = this.midiLines[idx - 1] || [];
      } else {
        this.currentMidiLine1 = this.midiLines[idx - 1] || [];
        this.currentMidiLine2 = this.midiLines[idx] || [];
      }
    } else if (isTopLine) {
      this.currentMidiLine1 = this.midiLines[idx] || [];
      this.currentMidiLine2 = this.midiLines[idx + 1] || [];
    } else {
      this.currentMidiLine2 = this.midiLines[idx] || [];
      this.currentMidiLine1 = this.midiLines[idx + 1] || [];
    }
  }

  /**
   * Returns the fraction of the line's text that is currently highlighted.
   * @param {Array<Object>} syllables
   * @param {number} currentTime
   * @returns {number}
   */
  _getLineHighlightProgress(syllables, currentTime) {
    if (!syllables || syllables.length === 0) return 1;

    let total = 0;
    let highlighted = 0;

    for (const syllable of syllables) {
      if (syllable.isHidden) continue;
      const width = Number(syllable.origW ?? syllable.blockWidth);
      const weight = width > 0 ? width : 1;
      total += weight;

      const start = Number(syllable.absoluteTime);
      const end = Number(syllable.endTime);
      let progress = 0;

      if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
        progress = Math.min(
          1,
          Math.max(0, (currentTime - start) / (end - start)),
        );
      } else if (Number.isFinite(end) && currentTime >= end) {
        progress = 1;
      }

      highlighted += weight * progress;
    }

    return total > 0 ? highlighted / total : 1;
  }

  /**
   * Rebuilds the pair of LRC lines for the current line index.
   * @param {boolean} [showPrevious=false]
   */
  _updateLrcLinePair(showPrevious = false) {
    if (!this.parsedLrc || this.parsedLrc.length === 0) return;
    const idx = this.currentLrcIndex;
    if (idx < 0 || idx >= this.parsedLrc.length) return;

    const isLastLrcLine =
      this.parsedLrc.length >= 2 && idx === this.parsedLrc.length - 1;
    const pairWithPrevious =
      isLastLrcLine || (showPrevious && this.hasEnhancedLrc && idx > 0);

    if (pairWithPrevious) {
      if (this.isLrcLine2Active) {
        this.currentLrcLine1 = this.parsedLrc[idx - 1];
        this.currentLrcLine2 = this.parsedLrc[idx];
      } else {
        this.currentLrcLine1 = this.parsedLrc[idx];
        this.currentLrcLine2 = this.parsedLrc[idx - 1];
      }
    } else if (this.isLrcLine2Active) {
      this.currentLrcLine2 = this.parsedLrc[idx];
      this.currentLrcLine1 = this.parsedLrc[idx + 1];
    } else {
      this.currentLrcLine1 = this.parsedLrc[idx];
      this.currentLrcLine2 = this.parsedLrc[idx + 1];
    }
  }

  /**
   * Whether the active lyric source is line-by-line, which never wipes.
   */
  isOverlayLineByLine() {
    const isMidi = Boolean(this.midiLines && this.midiLines.length > 0);
    return (
      !isMidi &&
      !this.hasEnhancedLrc &&
      Boolean(this.parsedLrc && this.parsedLrc.length > 0)
    );
  }

  /**
   * Whether playback is currently advancing. Used by the overlay to decide
   * whether it may extrapolate lyric progress between time syncs.
   */
  isPlaybackPlaying() {
    if (this.remoteLyricsActive) {
      if (!this.remoteClock) return false;
      // Mirrors the remote clock freeze: extrapolate only while the singer's
      // clock is still sending syncs.
      return (
        performance.now() - this.remoteClock.syncAt <= SESSION_SYNC_GRACE_MS
      );
    }

    const status = this.ctx.services?.Forte?.getPlaybackState?.()?.status;
    return status ? status === "playing" : true;
  }

  /**
   * Playback rate relative to real time.
   */
  getPlaybackRate() {
    let rate = 1;

    if (this.remoteLyricsActive) {
      rate = Number(this.remoteClock?.rate);
    } else {
      rate = Number(this.ctx.services?.Forte?.getPlaybackState?.()?.tempo);
    }

    if (!Number.isFinite(rate) || rate <= 0) return 1;
    return Math.max(0.25, Math.min(4, rate));
  }

  broadcastOverlayLyrics() {
    if (!this.renderableLines || this.renderableLines.length === 0) return;

    const isMidi = Boolean(this.midiLines && this.midiLines.length > 0);
    const isLrc = this.isOverlayLineByLine();
    const isLine1Active = isMidi
      ? this.getMidiLinePhase() === 0
      : !this.isLrcLine2Active;

    const isDuet = Boolean(this.ctx.state.isDuet);

    const formatLine = (renderableLine, fallbackRomaji = "") => {
      if (!renderableLine || !renderableLine.syllables) return null;

      const segments = [];
      for (const s of renderableLine.syllables) {
        if (s.isHidden) continue;
        const segment = {
          text: s.casedText || s.text || "",
          ruby: s.furigana || null,
          role: isDuet ? s.duetRole || "default" : "default",
        };

        if (isMidi || s.isTimed) {
          const start = Number(s.absoluteTime);
          const end = Number(s.endTime);
          if (Number.isFinite(start) && Number.isFinite(end)) {
            segment.start = start;
            segment.end = end;
          }
        }

        segments.push(segment);
      }

      let romaji = "";
      if (renderableLine.rows) {
        const parts = [];
        for (const r of renderableLine.rows) {
          if (r.romajiChunks) {
            for (const c of r.romajiChunks) {
              if (c.romaji && c.romaji.trim()) parts.push(c.romaji.trim());
            }
          }
        }
        romaji = parts.join(" ");
      }

      if (!romaji && fallbackRomaji) {
        romaji = fallbackRomaji;
      }

      return {
        segments,
        romaji,
        isNext: Boolean(renderableLine.isNextLine),
        isPrevious: Boolean(renderableLine.isPreviousLine),
      };
    };

    const line1 = formatLine(
      this.renderableLines[0],
      this.currentLrcLine1?.romanized,
    );
    const line2 = formatLine(
      this.renderableLines[1],
      this.currentLrcLine2?.romanized,
    );

    const payload = {
      activeLine: isLine1Active ? 1 : 2,
      line1,
      line2,
      isDuet: isDuet,
      isInterlude: Boolean(this.ctx.state.isInterludeActive),
      fadeOut: Boolean(this._finalFadeNotified),
      isLrc,
      time: this.currentMediaTime || 0,
      playing: this.isPlaybackPlaying(),
      rate: this.getPlaybackRate(),
    };

    if (window.lyricsOverlay?.sendUpdate) {
      window.lyricsOverlay.sendUpdate(payload);
    } else if (window.desktopIntegration?.ipc?.send) {
      window.desktopIntegration.ipc.send("overlay-lyrics-update", payload);
    }
  }

  /**
   * Sends a time sync.
   */
  broadcastOverlayTime(force = false) {
    if (!this.renderableLines || this.renderableLines.length === 0) return;
    if (this.isOverlayLineByLine()) return;

    const now = performance.now();
    if (!force && now - this.lastOverlayTimeBroadcast < 250) return;
    this.lastOverlayTimeBroadcast = now;

    const payload = {
      time: this.currentMediaTime || 0,
      playing: this.isPlaybackPlaying(),
      rate: this.getPlaybackRate(),
    };

    if (window.lyricsOverlay?.sendTime) {
      window.lyricsOverlay.sendTime(payload);
    } else if (window.desktopIntegration?.ipc?.send) {
      window.desktopIntegration.ipc.send("overlay-lyrics-time", payload);
    }
  }

  /**
   * Whether this client is the performer in an active Session.
   * @returns {boolean}
   */
  isSessionSinger() {
    const sessions = this.ctx.services?.SessionsSvc;
    if (!sessions || !sessions.peer || !sessions.state) return false;
    return (
      sessions.state.mode === "performance" &&
      sessions.state.singerId === sessions.peer.id
    );
  }

  clearOverlayLyrics() {
    if (window.lyricsOverlay?.sendClear) {
      window.lyricsOverlay.sendClear();
    } else if (window.desktopIntegration?.ipc?.send) {
      window.desktopIntegration.ipc.send("overlay-lyrics-clear");
    }
  }

  async setupLyrics(song, pbState) {
    this.reset();
    const dom = this.ctx.dom;

    const margin = Number(this.ctx.state.lyricBottomMargin) || 0;
    dom.lyricsCanvas.styleJs({
      transform: `translateY(${-margin}px)`,
    });

    let cachedTempoChanges = null;

    const getSecondsForTick = (targetTick, tempoChanges, ppqm) => {
      if (targetTick <= 0) return 0;
      let time = 0,
        currentTick = 0,
        currentBpm = 120;

      if (!cachedTempoChanges) {
        if (tempoChanges && tempoChanges.length > 0) {
          cachedTempoChanges = tempoChanges
            .map((tc, index) => {
              let tick = tc.ticks !== undefined ? tc.ticks : tc.tick;
              let val = tc.tempo || tc.bpm || 120;
              let bpm = val > 1000 ? Math.round(60000000 / val) : val;
              if (bpm <= 0) bpm = 120;
              return { tick, bpm, _originalIndex: index };
            })
            .sort((a, b) =>
              a.tick !== b.tick
                ? a.tick - b.tick
                : b._originalIndex - a._originalIndex,
            );
        } else {
          cachedTempoChanges = [];
        }
      }

      if (cachedTempoChanges.length > 0) {
        for (let tc of cachedTempoChanges) {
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

    const hasMidiLyrics =
      pbState.isMidi ||
      Boolean(pbState.decodedLyrics && pbState.decodedLyrics.length > 0);
    if (hasMidiLyrics) {
      dom.lyricsCanvas.styleJs({ display: "block" });
      const midiInfo = pbState.midiInfo;
      let ppqm = midiInfo.timeDivision || 480;
      let lyricsToParse = [...pbState.decodedLyrics];

      let fullMetadataString = "";
      while (
        lyricsToParse.length > 0 &&
        (lyricsToParse[0].trim().startsWith("{@") ||
          lyricsToParse[0].trim().startsWith("{#"))
      ) {
        fullMetadataString += lyricsToParse.shift();
      }

      if (fullMetadataString) {
        const metadata = {};
        const regex = /{#([^=]+)=([^}]+)}/g;
        let match;
        while ((match = regex.exec(fullMetadataString)) !== null)
          metadata[match[1].toUpperCase()] = match[2];
        if (metadata.TITLE)
          dom.introTitle.text(
            this.ctx.root.playback.truncateTitleIfNeeded(metadata.TITLE),
          );
        if (metadata.ARTIST) dom.introArtist.text(metadata.ARTIST);
      }

      const allSyllables = [];
      const lines = [];
      let currentLineSyllables = [];
      let displayableSyllableIndex = 0;
      let offsetIndex = pbState.decodedLyrics.length - lyricsToParse.length;

      let currentDuetRole = "a";
      let sunplusHashtagGroup = [];
      let hasSunplusCountdowns = false;

      for (let i = 0; i < lyricsToParse.length; i++) {
        const syllableText = lyricsToParse[i];
        const tick = midiInfo.ticks[i + offsetIndex];
        const absoluteTime = getSecondsForTick(
          tick,
          midiInfo.tempoChanges,
          ppqm,
        );

        const startsWithNewLine = /^[\r\n\/\\\\]/.test(syllableText);
        const endsWithNewLine = /[\r\n\/\\\\]$/.test(syllableText);
        let cleanText = syllableText.replace(/[\r\n\/\\]/g, "");
        let displayText = cleanText;

        const sunplusMatch = displayText.match(/^@(m|w)/i);
        if (sunplusMatch) {
          currentDuetRole = sunplusMatch[1].toLowerCase() === "w" ? "f" : "m";
          displayText = displayText.substring(sunplusMatch[0].length);
        }

        let isSunplusCountdown = false;
        if (displayText.trim() === "#") {
          sunplusHashtagGroup.push(absoluteTime);
          hasSunplusCountdowns = true;
          continue;
        }

        if (sunplusHashtagGroup.length > 0) {
          const len = sunplusHashtagGroup.length;
          this.countdowns.push({
            t3:
              len >= 4
                ? sunplusHashtagGroup[len - 4]
                : len === 3
                  ? sunplusHashtagGroup[0]
                  : 0,
            t2:
              len >= 3
                ? sunplusHashtagGroup[len - 3]
                : len === 2
                  ? sunplusHashtagGroup[0]
                  : 0,
            t1:
              len >= 2
                ? sunplusHashtagGroup[len - 2]
                : sunplusHashtagGroup[len - 1],
            t0: absoluteTime,
          });
          sunplusHashtagGroup = [];
        }

        const markerMatch = displayText.match(/\[(m|f|m2|f2|a)\]/g);
        if (markerMatch) {
          currentDuetRole = markerMatch[markerMatch.length - 1].replace(
            /[\[\]]/g,
            "",
          );
          displayText = displayText.replace(/\[(m|f|m2|f2|a)\]/g, "");
        }

        if (startsWithNewLine && currentLineSyllables.length > 0) {
          lines.push(currentLineSyllables);
          currentLineSyllables = [];
        }

        if (cleanText) {
          let mainText = displayText,
            furiganaText = null;
          if (displayText) {
            const furiMatch = displayText.match(/^(.+?)\[(.+?)\]$/);
            if (furiMatch) {
              mainText = furiMatch[1];
              furiganaText = furiMatch[2];
            }
          }
          const syllable = {
            text: mainText,
            furigana: furiganaText,
            rawText: cleanText,
            displayText: displayText,
            globalIndex: displayableSyllableIndex,
            lineIndex: lines.length,
            tick: tick,
            absoluteTime: absoluteTime,
            durationTicks: 0,
            duetRole: currentDuetRole,
            isHidden: displayText.length === 0 || isSunplusCountdown,
          };
          allSyllables.push(syllable);
          if (!isSunplusCountdown) currentLineSyllables.push(syllable);
          displayableSyllableIndex++;
        }
        if (endsWithNewLine && cleanText && currentLineSyllables.length > 0) {
          lines.push(currentLineSyllables);
          currentLineSyllables = [];
        }
      }
      if (currentLineSyllables.length > 0) lines.push(currentLineSyllables);

      let trackedDuetRole = null;
      for (let s of allSyllables) {
        if (s.isHidden) continue;
        if (
          s.duetRole &&
          s.duetRole !== trackedDuetRole &&
          s.duetRole !== "default"
        ) {
          s.isRoleSwitch = true;
          trackedDuetRole = s.duetRole;
        } else {
          s.isRoleSwitch = false;
        }
      }

      if (
        !hasSunplusCountdowns &&
        allSyllables.length > 0 &&
        allSyllables[0].tick >= 8 * ppqm
      ) {
        let nTick = allSyllables[0].tick;
        this.countdowns.push({
          t3: getSecondsForTick(nTick - 3 * ppqm, midiInfo.tempoChanges, ppqm),
          t2: getSecondsForTick(nTick - 2 * ppqm, midiInfo.tempoChanges, ppqm),
          t1: getSecondsForTick(nTick - 1 * ppqm, midiInfo.tempoChanges, ppqm),
          t0: getSecondsForTick(nTick, midiInfo.tempoChanges, ppqm),
        });
      }

      for (let i = 0; i < allSyllables.length - 1; i++) {
        let cur = allSyllables[i],
          next = allSyllables[i + 1];
        cur.durationTicks = Math.max(0, next.tick - cur.tick);
        let gapTicks = next.tick - cur.tick;
        cur.endTime = getSecondsForTick(
          cur.tick + cur.durationTicks,
          midiInfo.tempoChanges,
          ppqm,
        );
        if (cur.rawText.match(/[\r\n\/\\]$/)) {
          const beatDuration =
            getSecondsForTick(cur.tick + ppqm, midiInfo.tempoChanges, ppqm) -
            cur.absoluteTime;
          cur.endTime = Math.min(cur.endTime, cur.absoluteTime + beatDuration);
        }
        cur.endTime = Math.min(cur.endTime, cur.absoluteTime + 1.5);

        if (gapTicks >= 8 * ppqm && cur.lineIndex !== next.lineIndex) {
          let intStart = cur.tick + 2 * ppqm,
            intEnd = next.tick - 4 * ppqm;
          let calculatedStart = getSecondsForTick(
            intStart,
            midiInfo.tempoChanges,
            ppqm,
          );
          let calculatedEnd = getSecondsForTick(
            intEnd,
            midiInfo.tempoChanges,
            ppqm,
          );
          calculatedStart = Math.max(cur.endTime + 0.1, calculatedStart);

          if (
            calculatedStart < calculatedEnd &&
            calculatedEnd - calculatedStart >= 4.0
          ) {
            this.interludes.push({
              start: calculatedStart,
              end: calculatedEnd,
            });

            if (!hasSunplusCountdowns) {
              this.countdowns.push({
                t3: getSecondsForTick(
                  next.tick - 3 * ppqm,
                  midiInfo.tempoChanges,
                  ppqm,
                ),
                t2: getSecondsForTick(
                  next.tick - 2 * ppqm,
                  midiInfo.tempoChanges,
                  ppqm,
                ),
                t1: getSecondsForTick(
                  next.tick - 1 * ppqm,
                  midiInfo.tempoChanges,
                  ppqm,
                ),
                t0: getSecondsForTick(next.tick, midiInfo.tempoChanges, ppqm),
              });
            }
          }
        }
      }
      if (allSyllables.length > 0) {
        let last = allSyllables[allSyllables.length - 1];
        last.durationTicks = ppqm;
        const beatDuration =
          getSecondsForTick(last.tick + ppqm, midiInfo.tempoChanges, ppqm) -
          last.absoluteTime;
        last.endTime = last.absoluteTime + Math.min(beatDuration, 1.5);
      }

      this.currentPpqm = ppqm;
      this.allMidiSyllables = allSyllables;
      this.midiLines = lines;
      this.lyricMode = "midi";
      this.midiLinePhaseStart = 0;
      this.currentMidiLine1 = this.midiLines[0] || [];
      this.currentMidiLine2 = this.midiLines[1] || [];
      this.finalLineFadeWindow = this._computeFinalLineFadeWindow();

      this._resolveRomajiForLine(0);
      this._resolveRomajiForLine(1);
      this._resolveRomajiForLine(2);

      // resizeLyricsCanvas() already recalculates the layout in player mode.
      this.resizeLyricsCanvas();
      if (this.renderableLines.length === 0) this.calculateLyricLayout();
      this.broadcastOverlayLyrics();
      this._hasBroadcastInitialLyrics = true;

      this.lyricsRafId = requestAnimationFrame(() => this.drawLyricsFrame());
    } else if (song.lrcPath) {
      const lrcText = await this.ctx.services.FsSvc.readFile(song.lrcPath);
      this.parsedLrc = await this.parseLrc(lrcText);

      if (this.parsedLrc.length > 0) {
        this.hasEnhancedLrc = this.parsedLrc.some(
          (line) => Array.isArray(line.words) && line.words.length > 0,
        );
        this.lyricMode = "lrc";
        this._buildLrcSyllables();
        this.currentLrcLine1 = this.parsedLrc[0];
        this.currentLrcLine2 = this.parsedLrc[1];
        this.isLrcLine2Active = false;
        this.currentLrcIndex = -1;
        this.lrcChangeTime = 0;
        this.finalLineFadeWindow = this._computeFinalLineFadeWindow();

        this.nextLineFadeStartMs = performance.now();
        this.nextLineFadeDurationMs = 500;

        this.resizeLyricsCanvas();
        if (this.renderableLines.length === 0) this.calculateLyricLayout();
        this.broadcastOverlayLyrics();
        this._hasBroadcastInitialLyrics = true;

        this.lyricsRafId = requestAnimationFrame(() => this.drawLyricsFrame());

        if (this.parsedLrc[0].time > 4.0)
          this.countdowns.push(this.parsedLrc[0].time);
        for (let i = 0; i < this.parsedLrc.length - 1; i++) {
          let cur = this.parsedLrc[i],
            next = this.parsedLrc[i + 1];
          if (next.time - cur.time > 8.0) this.countdowns.push(next.time);
        }
      }
    }

    if (this.isSessionSinger()) {
      const payload = this.buildSessionLyricsPayload();
      if (payload) {
        this.lastSessionLyricsPayload = payload;
        this.ctx.services.SessionsSvc.broadcastLyricsData(payload);
      }
    }
  }

  /**
   * Re-shares the current lyric bundle, e.g. when a participant joins the
   * Session in the middle of a performance.
   */
  resendSessionLyrics() {
    if (!this.isSessionSinger() || !this.lastSessionLyricsPayload) return;
    this.ctx.services.SessionsSvc.broadcastLyricsData(
      this.lastSessionLyricsPayload,
    );
  }

  /**
   * Splits every parsed LRC line into renderable syllables. Shared by the
   * local player and by Session participants that receive the lyric bundle.
   */
  _buildLrcSyllables() {
    for (let i = 0; i < this.parsedLrc.length; i++) {
      let line = this.parsedLrc[i];

      if (Array.isArray(line.words) && line.words.length > 0) {
        line.syllables = this._buildEnhancedLrcSyllables(line, i);
        if (line.syllables.length > 0) {
          line.isEnhanced = true;
          continue;
        }
      }

      line.isEnhanced = false;
      let needsRomaji = this.asianRegex.test(line.text);
      let syllables = [];

      let chunks = [];
      if (!needsRomaji) {
        chunks = line.text.match(/\S+\s*/g) || [line.text];
      } else {
        if (line.text.match(/[ 　]/)) {
          chunks = line.text.match(/[^ 　]+[ 　]*/g) || [line.text];
        } else if (line.text.length > 16) {
          let puncChunks = line.text.match(/[^、。！？]+[、。！？]*/g) || [
            line.text,
          ];
          for (let c of puncChunks) {
            if (c.length > 16) chunks.push(...(c.match(/.{1,12}/g) || [c]));
            else chunks.push(c);
          }
        } else {
          chunks = [line.text];
        }
      }

      for (let chunk of chunks) {
        const trimmed = chunk.trim();
        syllables.push({
          text: chunk,
          rawText: chunk,
          furigana: null,
          blockWidth: 0,
          absoluteTime: line.time,
          endTime: line.time + 1,
          durationTicks: 0,
          duetRole: "default",
          isHidden: trimmed === "",
          isTimed: false,
        });
      }
      line.syllables = syllables;
    }
  }

  /**
   * Builds word-timed syllables for a single Enhanced LRC line.
   * @param {Object} line
   * @param {number} lineIndex
   * @returns {Array<Object>}
   */
  _buildEnhancedLrcSyllables(line, lineIndex) {
    const words = line.words;
    const nextLineTime = this.parsedLrc[lineIndex + 1]?.time;
    const syllables = [];

    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const text = word.text || "";
      if (!text.trim()) continue;

      const start = Math.max(line.time, Number(word.time) || line.time);
      let endTime;

      if (i + 1 < words.length) {
        endTime = Math.max(start, Number(words[i + 1].time) || start);
      } else if (Number.isFinite(nextLineTime) && nextLineTime > start) {
        endTime = nextLineTime;
      } else {
        endTime = start + 1;
      }

      if (i + 1 >= words.length) {
        endTime = Math.min(endTime, start + 1.5);
      }

      syllables.push({
        text,
        rawText: text,
        furigana: null,
        blockWidth: 0,
        absoluteTime: start,
        endTime,
        durationTicks: 0,
        duetRole: "default",
        isHidden: false,
        isTimed: true,
      });
    }

    return syllables;
  }

  /**
   * Serializes the current song's timed lyric data so Session participants can
   * drive their own canvas engine with the exact same timing information.
   * @returns {Object|null}
   */
  buildSessionLyricsPayload() {
    const isMidi = this.lyricMode === "midi";

    const midiLines = isMidi
      ? (this.midiLines || []).map((line) =>
          line.map((s) => ({
            text: s.text ?? "",
            rawText: s.rawText ?? s.text ?? "",
            furigana: s.furigana || null,
            absoluteTime: s.absoluteTime,
            endTime: s.endTime ?? (s.absoluteTime || 0) + 0.5,
            duetRole: s.duetRole || "default",
            isRoleSwitch: Boolean(s.isRoleSwitch),
            isHidden: Boolean(s.isHidden),
          })),
        )
      : null;

    const parsedLrc = isMidi
      ? []
      : (this.parsedLrc || []).map((line) => {
          const entry = {
            time: line.time,
            text: line.text,
            romanized: line.romanized || "",
          };
          if (Array.isArray(line.words) && line.words.length > 0) {
            entry.words = line.words.map((word) => ({
              text: word.text || "",
              time: word.time,
            }));
          }
          return entry;
        });

    if (!midiLines?.length && !parsedLrc.length) return null;

    return {
      songKey: this.ctx.state.currentSong?.path || null,
      lyricMode: isMidi ? "midi" : "lrc",
      midiLines,
      parsedLrc,
      interludes: this.interludes || [],
      countdowns: this.countdowns || [],
      isDuet: Boolean(this.ctx.state.isDuet),
      lyricCase: this.ctx.config.videoConfig?.lyricCase || "original",
      lyricAlignment: this.ctx.state.lyricAlignment || "center",
      finalLineFadeWindow: this.finalLineFadeWindow,
    };
  }

  /**
   * Applies a lyric bundle received from the Session singer. Rendering is done
   * by the local canvas engine; time is fed by updateRemoteTimeSync().
   * @param {Object|null} data
   */
  setupRemoteLyrics(data) {
    const hasMidi = Boolean(data?.midiLines?.length);
    const hasLrc = Boolean(data?.parsedLrc?.length);

    if (!data || (!hasMidi && !hasLrc)) {
      this.stopRemoteLyrics();
      return;
    }

    const songKey = data.songKey || null;
    if (this.remoteLyricsActive && this.remoteLyricsSongKey === songKey) {
      return;
    }

    this.reset();
    this.remoteLyricsActive = true;
    this.remoteLyricsSongKey = songKey;
    this.remoteLyricConfig = {
      lyricCase: data.lyricCase || "original",
      lyricAlignment: data.lyricAlignment || "center",
    };
    this.ctx.state.isDuet = Boolean(data.isDuet);
    this.interludes = Array.isArray(data.interludes) ? data.interludes : [];
    this.countdowns = Array.isArray(data.countdowns) ? data.countdowns : [];
    this.currentSongLineIndex = 0;

    if (hasMidi) {
      this.lyricMode = "midi";
      this.midiLines = data.midiLines;
      this.currentMidiLine1 = this.midiLines[0] || [];
      this.currentMidiLine2 = this.midiLines[1] || [];
    } else {
      this.lyricMode = "lrc";
      this.midiLines = null;
      this.parsedLrc = data.parsedLrc;
      this.hasEnhancedLrc = this.parsedLrc.some(
        (line) => Array.isArray(line.words) && line.words.length > 0,
      );
      this._buildLrcSyllables();
      this.currentLrcLine1 = this.parsedLrc[0];
      this.currentLrcLine2 = this.parsedLrc[1];
      this.isLrcLine2Active = false;
      this.currentLrcIndex = -1;
      this.lrcChangeTime = 0;
      this.nextLineFadeStartMs = performance.now();
      this.nextLineFadeDurationMs = 500;
    }

    const remoteFadeWindow = data.finalLineFadeWindow;
    this.finalLineFadeWindow =
      remoteFadeWindow &&
      Number.isFinite(remoteFadeWindow.start) &&
      Number.isFinite(remoteFadeWindow.end)
        ? remoteFadeWindow
        : this._computeFinalLineFadeWindow();

    this.ctx.dom.lyricsCanvas
      .classOff("hidden")
      .styleJs({ display: "block", opacity: "1" });

    this.resizeLyricsCanvas();
    this.calculateLyricLayout();
    this.requestCanvasCacheUpdate = true;
    this.broadcastOverlayLyrics();
    this.setupTimeUpdate(null, false);
    this._ensureDrawLoop();

    if (this.lyricMode === "midi") {
      this._resolveRomajiForLine(0);
      this._resolveRomajiForLine(1);
      this._resolveRomajiForLine(2);
    }
  }

  /**
   * Tears down remote lyric rendering (leaving a Session performance).
   */
  stopRemoteLyrics() {
    if (!this.remoteLyricsActive) return;
    this.reset();
  }

  /**
   * Receives the singer's playback time and tempo and keeps the local lyric
   * clock in sync
   * @param {number|{time:number, tempo?:number}} input
   */
  updateRemoteTimeSync(input) {
    if (!this.remoteLyricsActive) return;

    let time;
    let rate = 1;

    if (typeof input === "number") {
      time = input;
    } else if (input && typeof input === "object") {
      time = Number(input.time);
      const tempo = Number(input.tempo);
      if (Number.isFinite(tempo) && tempo > 0) rate = tempo;
    }

    if (!Number.isFinite(time)) return;
    rate = Math.max(0.25, Math.min(4, rate));

    const now = performance.now();

    if (!this.remoteClock) {
      this.remoteClock = { time, rate, at: now, syncAt: now, correction: 0 };
    } else {
      const elapsed = Math.max(0, (now - this.remoteClock.at) / 1000);
      const predicted = this.remoteClock.time + elapsed * this.remoteClock.rate;
      const error = time - predicted;

      if (Math.abs(error) > SESSION_SYNC_RESYNC_SECONDS) {
        this.remoteClock = { time, rate, at: now, syncAt: now, correction: 0 };
      } else {
        this.remoteClock = {
          time: predicted,
          rate,
          at: now,
          syncAt: now,
          correction: error,
        };
      }
    }

    this._startRemoteTimeLoop();
    this._ensureDrawLoop();
  }

  _startRemoteTimeLoop() {
    if (this.remoteTimeRafId) return;

    const tick = () => {
      if (!this.remoteLyricsActive || !this.remoteClock) {
        this.remoteTimeRafId = null;
        return;
      }

      const now = performance.now();
      const clock = this.remoteClock;
      const elapsed = Math.max(0, (now - clock.at) / 1000);
      clock.at = now;

      // Freeze if the singer's clock has gone quiet (paused or stalled).
      if (now - clock.syncAt <= SESSION_SYNC_GRACE_MS) {
        clock.time += elapsed * clock.rate;

        if (clock.correction) {
          let step = Math.max(
            -elapsed * SESSION_SYNC_CORRECTION_RATE,
            Math.min(elapsed * SESSION_SYNC_CORRECTION_RATE, clock.correction),
          );
          if (step < 0) step = Math.max(step, -elapsed * clock.rate * 0.9);
          clock.time += step;
          clock.correction -= step;
          if (Math.abs(clock.correction) < 0.001) clock.correction = 0;
        }
      }

      if (this.boundTimeUpdate) {
        this.boundTimeUpdate({
          detail: { currentTime: clock.time },
        });
      }
      this.remoteTimeRafId = requestAnimationFrame(tick);
    };

    this.remoteTimeRafId = requestAnimationFrame(tick);
  }

  _ensureDrawLoop() {
    if (this.ctx.state.mode !== "player" || this.drawLoopActive) return;
    this.drawLoopActive = true;
    if (this.lyricsRafId) cancelAnimationFrame(this.lyricsRafId);
    this.lyricsRafId = requestAnimationFrame(() => this.drawLyricsFrame());
  }

  async parseLrc(text) {
    if (!text) return [];

    const entries = [];
    for (const line of text.split(/\r\n|\r|\n/)) {
      const lineTimestamps = [...line.matchAll(LRC_LINE_TIMESTAMP)];
      if (lineTimestamps.length === 0) continue;

      const content = line.replace(LRC_LINE_TIMESTAMP, "");
      const txt = content.replace(LRC_WORD_TIMESTAMP, "").trim();
      if (!txt) continue;

      const wordMatches = [...content.matchAll(LRC_WORD_TIMESTAMP)];
      const words = [];

      if (wordMatches.length > 0) {
        const firstMatch = wordMatches[0];
        if (firstMatch.index > 0) {
          words.push({
            text: content.slice(0, firstMatch.index),
            time: parseLrcTimestamp(lineTimestamps[0]),
          });
        }

        for (let i = 0; i < wordMatches.length; i++) {
          const match = wordMatches[i];
          const textStart = match.index + match[0].length;
          const textEnd =
            i + 1 < wordMatches.length
              ? wordMatches[i + 1].index
              : content.length;

          words.push({
            text: content.slice(textStart, textEnd),
            time: parseLrcTimestamp(match),
          });
        }
      }

      for (const lineTimestamp of lineTimestamps) {
        entries.push({
          time: parseLrcTimestamp(lineTimestamp),
          text: txt,
          romanized: "",
          ...(words.length > 0
            ? {
                words: words.map((word) => ({
                  text: word.text,
                  time: word.time,
                })),
              }
            : {}),
        });
      }
    }

    const ROMANIZE_CONCURRENCY = 4;
    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < entries.length) {
        const entry = entries[nextIndex++];
        if (!this.asianRegex.test(entry.text)) continue;

        const cached = this.romajiCache[entry.text];
        if (cached !== undefined) {
          entry.romanized = cached;
          continue;
        }

        entry.romanized = (await Romanizer.romanize(entry.text)) || "";
        this.romajiCache[entry.text] = entry.romanized;
      }
    };

    await Promise.all(
      Array.from(
        { length: Math.min(ROMANIZE_CONCURRENCY, entries.length) },
        worker,
      ),
    );

    return entries;
  }

  async _resolveRomajiForLine(lineIndex) {
    if (!this.midiLines || lineIndex < 0 || lineIndex >= this.midiLines.length)
      return;
    const line = this.midiLines[lineIndex];
    if (!line || line.length === 0) return;

    let currentRole = null;
    let currentChunkText = "";
    const chunksToResolve = [];

    for (let s of line) {
      const role = s.duetRole || "default";
      const txt = s.furigana || s.text || "";
      if (role !== currentRole) {
        if (currentChunkText.trim()) {
          chunksToResolve.push(currentChunkText.trim());
        }
        currentRole = role;
        currentChunkText = txt;
      } else {
        currentChunkText += txt;
      }
    }
    if (currentChunkText.trim()) {
      chunksToResolve.push(currentChunkText.trim());
    }

    for (let chunkText of chunksToResolve) {
      if (this.asianRegex.test(chunkText)) {
        if (
          this.romajiCache[chunkText] === undefined &&
          !this.pendingRomajiFetches.has(chunkText)
        ) {
          this.pendingRomajiFetches.add(chunkText);
          Romanizer.romanize(chunkText).then((res) => {
            this.romajiCache[chunkText] = res || "";
            this.pendingRomajiFetches.delete(chunkText);
            const isLastLine =
              this.midiLines &&
              this.midiLines.length >= 2 &&
              this.currentSongLineIndex === this.midiLines.length - 1;
            if (
              lineIndex === this.currentSongLineIndex ||
              lineIndex === this.currentSongLineIndex + 1 ||
              (isLastLine && lineIndex === this.currentSongLineIndex - 1)
            ) {
              this.calculateLyricLayout();
              this.requestCanvasCacheUpdate = true;
              this.broadcastOverlayLyrics();
            }
          });
        }
      }
    }
  }

  /**
   * Builds the window in which the last lyric line fades away.
   * @returns {{start:number,end:number}|null}
   */
  _computeFinalLineFadeWindow() {
    const createWindow = (lineStart, lineEnd, charCount) => {
      if (!Number.isFinite(lineStart) || !Number.isFinite(lineEnd)) return null;

      const readingMs = Math.max(
        FINAL_LINE_MIN_READ_MS,
        Math.min(
          FINAL_LINE_MAX_READ_MS,
          charCount * FINAL_LINE_READ_PER_CHAR_MS,
        ),
      );
      const sungSeconds = Math.max(0, lineEnd - lineStart);
      const holdSeconds = Math.max(
        FINAL_LINE_MIN_HOLD_MS / 1000,
        readingMs / 1000 - sungSeconds,
      );
      const start = lineEnd + holdSeconds;

      return {
        start,
        end: start + FINAL_LINE_FADE_MS / 1000,
      };
    };

    if (this.lyricMode === "midi" && this.midiLines?.length) {
      const lastLine = this.midiLines[this.midiLines.length - 1];
      const visibleSyllables = (lastLine || []).filter((s) => !s.isHidden);
      if (visibleSyllables.length === 0) return null;

      const lineStart = Number(visibleSyllables[0].absoluteTime) || 0;
      let lineEnd = lineStart;
      let charCount = 0;

      for (const syllable of visibleSyllables) {
        const syllableEnd =
          Number(syllable.endTime) ||
          Number(syllable.absoluteTime) ||
          lineStart;
        lineEnd = Math.max(lineEnd, syllableEnd);
        charCount += (syllable.text || "").length;
      }

      return createWindow(lineStart, lineEnd, charCount);
    }

    if (this.lyricMode !== "midi" && this.parsedLrc?.length) {
      const lastLine = this.parsedLrc[this.parsedLrc.length - 1];
      const previousLine = this.parsedLrc[this.parsedLrc.length - 2];
      const estimatedDuration = previousLine
        ? Math.max(0, lastLine.time - previousLine.time)
        : 0;

      return createWindow(
        lastLine.time,
        lastLine.time + estimatedDuration,
        (lastLine.text || "").length,
      );
    }

    return null;
  }

  /**
   * @param {number} currentTime
   * @returns {number} 1 while the final line is fully visible, falling to 0
   * once its fade-out has completed.
   */
  _getFinalLineFadeAlpha(currentTime) {
    const fadeWindow = this.finalLineFadeWindow;
    if (!fadeWindow) return 1;
    if (currentTime <= fadeWindow.start) return 1;
    if (currentTime >= fadeWindow.end) return 0;

    return (
      1 - (currentTime - fadeWindow.start) / (fadeWindow.end - fadeWindow.start)
    );
  }

  triggerLineFade() {
    this.nextLineFadeStartMs = performance.now();
    const nextLineIdx = this.currentSongLineIndex + 1;
    const nextLine = this.midiLines ? this.midiLines[nextLineIdx] : null;

    if (nextLine && nextLine.length > 0) {
      const nextLineStartTime = nextLine[0].absoluteTime;
      const timeUntilNext = nextLineStartTime - (this.currentMediaTime || 0);
      this.nextLineFadeDurationMs = timeUntilNext < 1.2 ? 0 : 500;
    } else {
      this.nextLineFadeDurationMs = 0;
    }
  }

  updateLiveMetrics() {
    if (!this.ctx.dom.lyricsCanvas) return;
    const canvas = this.ctx.dom.lyricsCanvas.elm;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.min(window.innerWidth * 0.9, 1400);

    const fontScale = this.ctx.state.lyricFontSizeScale ?? 1.0;
    const mainFontSize = Math.floor(width * 0.045 * fontScale);
    const fixedHeight = Math.max(250, mainFontSize * 10);

    this.logicalWidth = width;
    this.logicalHeight = fixedHeight;

    canvas.width = width * dpr;
    canvas.height = fixedHeight * dpr;
    this.pendingCanvasHeight = null;

    const margin = Number(this.ctx.state.lyricBottomMargin) || 0;
    this.ctx.dom.lyricsCanvas.styleJs({
      width: `${width}px`,
      height: `${fixedHeight}px`,
      transform: `translateY(${-margin}px)`,
    });

    if (this.lyricsCtx) {
      this.lyricsCtx.setTransform(1, 0, 0, 1, 0, 0);
      this.lyricsCtx.scale(dpr, dpr);
    }

    if (this.midiLines && this.midiLines.length > 0) {
      this.updateCurrentMidiLinePair();
    } else if (
      this.lyricMode !== "midi" &&
      this.parsedLrc &&
      this.parsedLrc.length > 0
    ) {
      if (
        this.currentLrcIndex >= 0 &&
        this.currentLrcIndex < this.parsedLrc.length
      ) {
        this._updateLrcLinePair(this.lrcShowingPreviousLine);
      }
    }

    this.calculateLyricLayout();
    this.updateCanvasCache();
    this.requestCanvasCacheUpdate = false;
  }

  calculateLyricLayout() {
    if (!this.allMidiSyllables && !this.parsedLrc) return;
    const canvas = this.ctx.dom.lyricsCanvas.elm;
    const ctx = this.lyricsCtx;
    const logicalWidth =
      parseFloat(canvas.style.width) || window.innerWidth * 0.9;

    const fontScale = this.ctx.state.lyricFontSizeScale ?? 1.0;
    const gapScale = this.ctx.state.lyricLineGapScale ?? 1.0;
    const mainFontSize = Math.floor(logicalWidth * 0.045 * fontScale);
    const subFontSize = Math.floor(logicalWidth * 0.018 * fontScale);
    const mainFontStr = `900 ${mainFontSize}px "${this.ctx.state.lyricFontFamily}", sans-serif`;
    const rubyFontStr = `700 ${subFontSize}px "${this.ctx.state.lyricFontFamily}", sans-serif`;
    const lineSpacing = mainFontSize * 1.25 * gapScale;
    const paragraphGap = mainFontSize * 1.8 * gapScale;
    let currentY = mainFontSize * 1.5;
    this.renderableLines = [];

    const buildLineLayout = (
      lineData,
      isNextLine,
      isPreviousLine = false,
      lineIndex = 0,
    ) => {
      if (!lineData || lineData.length === 0) return;
      const flatSyllables = [];
      ctx.font = mainFontStr;

      for (let i = 0; i < lineData.length; i++) {
        const s = lineData[i];
        if (!s.furigana && s.text && s.text.match(/[ 　]/)) {
          const parts = s.text.match(/([^ 　]+[ 　]*|[ 　]+)/g);
          if (parts && parts.length > 1) {
            const totalWidth = ctx.measureText(s.text).width;
            let curAbs = s.absoluteTime;
            const totDur = s.endTime - s.absoluteTime || 0;
            for (let j = 0; j < parts.length; j++) {
              const p = parts[j];
              const pW = ctx.measureText(p).width;
              const pDur =
                totalWidth > 0
                  ? totDur * (pW / totalWidth)
                  : totDur / parts.length;
              flatSyllables.push({
                ...s,
                isRoleSwitch: j === 0 ? s.isRoleSwitch : false,
                text: p,
                rawText: p,
                absoluteTime: curAbs,
                endTime: curAbs + pDur,
              });
              curAbs += pDur;
            }
            continue;
          }
        }
        flatSyllables.push({ ...s });
      }

      for (let i = 0; i < flatSyllables.length; i++) {
        const s = flatSyllables[i];

        if (
          this.ctx.state.isDuet &&
          s.isRoleSwitch &&
          s.duetRole !== "default"
        ) {
          s.showRoleIndicator = true;
          const roleLabels = { m: "M1", f: "F1", m2: "M2", f2: "F2", a: "ALL" };
          const rLabel = roleLabels[s.duetRole] || s.duetRole.toUpperCase();
          s.indicatorText = rLabel;

          ctx.font = `800 ${subFontSize * 0.85}px "${this.ctx.state.lyricFontFamily}", sans-serif`;
          const textW = ctx.measureText(rLabel).width;
          const pad = subFontSize * 0.6;
          const pillPadding = subFontSize * 1.2;

          const isFirstSyllable = i === 0;
          s.indicatorLeftMargin = isFirstSyllable ? 0 : subFontSize * 1.5;

          s.indicatorWidth = s.indicatorLeftMargin + textW + pillPadding + pad;
        } else {
          s.showRoleIndicator = false;
          s.indicatorWidth = 0;
          s.indicatorLeftMargin = 0;
        }
      }

      const lyricCase =
        this.remoteLyricConfig?.lyricCase ||
        this.ctx.config.videoConfig?.lyricCase ||
        "original";

      if (lyricCase !== "original") {
        let capitalizeNext = true;
        let fullText = flatSyllables.map((s) => s.text || "").join("");
        let isIChar = new Array(fullText.length).fill(false);

        if (lyricCase === "sentence") {
          const iRegex = /\b(I)(['’](?:m|ll|d|ve))?\b/gi;
          let match;
          while ((match = iRegex.exec(fullText)) !== null) {
            isIChar[match.index] = true;
          }
        }

        let globalIndex = 0;

        for (let i = 0; i < flatSyllables.length; i++) {
          const s = flatSyllables[i];
          if (s.text) {
            if (lyricCase === "uppercase") {
              s.casedText = s.text.toUpperCase();
              globalIndex += s.text.length;
            } else if (lyricCase === "lowercase") {
              s.casedText = s.text.toLowerCase();
              globalIndex += s.text.length;
            } else if (lyricCase === "sentence") {
              let newText = "";
              for (let j = 0; j < s.text.length; j++) {
                let char = s.text[j];

                if (isIChar[globalIndex]) {
                  newText += char.toUpperCase();
                  capitalizeNext = false;
                } else if (/[.!?¿¡]/.test(char)) {
                  newText += char;
                  capitalizeNext = true;
                } else if (/\p{L}/u.test(char)) {
                  if (capitalizeNext) {
                    newText += char.toUpperCase();
                    capitalizeNext = false;
                  } else {
                    newText += char.toLowerCase();
                  }
                } else {
                  newText += char;
                }

                globalIndex++;
              }
              s.casedText = newText;
            }
          } else {
            s.casedText = s.text;
          }
        }
      } else {
        for (let i = 0; i < flatSyllables.length; i++) {
          flatSyllables[i].casedText = flatSyllables[i].text;
        }
      }

      const words = [];
      let currentWord = [];

      for (let i = 0; i < flatSyllables.length; i++) {
        const s = flatSyllables[i];
        const isAsian = this.asianRegex.test(s.rawText || "");
        if (currentWord.length > 0) {
          const prev = currentWord[currentWord.length - 1];
          const prevAsian = this.asianRegex.test(prev.rawText || "");
          if (
            s.rawText.startsWith(" ") ||
            s.rawText.startsWith("　") ||
            isAsian ||
            prevAsian
          ) {
            words.push({ syllables: currentWord });
            currentWord = [];
          }
        }
        ctx.font = rubyFontStr;
        s.furiW = s.furigana ? ctx.measureText(s.furigana).width : 0;
        s.romW = 0;
        ctx.font = mainFontStr;
        s.standaloneW = s.casedText ? ctx.measureText(s.casedText).width : 0;
        currentWord.push(s);
      }
      if (currentWord.length > 0) words.push({ syllables: currentWord });

      for (let i = 0; i < words.length; i++) {
        const word = words[i].syllables;
        let requiresExpansion = false;
        for (let j = 0; j < word.length; j++) {
          if (word[j].furiW > word[j].standaloneW) {
            requiresExpansion = true;
            break;
          }
        }
        let accText = "",
          previousSubWidth = 0,
          wordTotalWidth = 0;
        for (let j = 0; j < word.length; j++) {
          const s = word[j];
          if (requiresExpansion) {
            s.origW = s.standaloneW;
            s.blockWidth =
              Math.max(s.origW, s.furiW, s.romW) + (s.indicatorWidth || 0);
            s.isPartOfContinuousWord = false;
          } else {
            accText += s.casedText || "";
            const currentSubWidth = ctx.measureText(accText).width;
            s.origW = Math.max(0, currentSubWidth - previousSubWidth);
            previousSubWidth = currentSubWidth;
            s.blockWidth = s.origW + (s.indicatorWidth || 0);
            s.isPartOfContinuousWord = true;
          }
          s.isContinuousWordStart = false;
          s.continuousWordText = "";
          wordTotalWidth += s.blockWidth;
        }
        words[i].width = wordTotalWidth;
      }

      const rows = [];
      let currentRow = [],
        currentX = 0;
      const maxWidth = logicalWidth * 0.95;

      for (let i = 0; i < words.length; i++) {
        const wordInfo = words[i],
          word = wordInfo.syllables;
        if (currentX + wordInfo.width > maxWidth && currentRow.length > 0) {
          rows.push(currentRow);
          currentRow = [];
          currentX = 0;
        }
        let activeContinuousStart = null,
          activeContinuousText = "";
        for (let j = 0; j < word.length; j++) {
          const s = word[j];
          if (currentX + s.blockWidth > maxWidth && currentRow.length > 0) {
            if (activeContinuousStart) {
              activeContinuousStart.continuousWordText = activeContinuousText;
              activeContinuousStart = null;
              activeContinuousText = "";
            }
            rows.push(currentRow);
            currentRow = [];
            currentX = 0;
          }
          s.layoutX = currentX;
          currentX += s.blockWidth;
          currentRow.push(s);
          if (s.isPartOfContinuousWord) {
            if (!activeContinuousStart) {
              activeContinuousStart = s;
              s.isContinuousWordStart = true;
            }
            activeContinuousText += s.casedText || "";
          } else {
            if (activeContinuousStart) {
              activeContinuousStart.continuousWordText = activeContinuousText;
              activeContinuousStart = null;
              activeContinuousText = "";
            }
          }
        }
        if (activeContinuousStart)
          activeContinuousStart.continuousWordText = activeContinuousText;
      }
      if (currentRow.length > 0) rows.push(currentRow);

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];

        const romajiChunks = [];
        let currentChunk = null;

        for (let j = 0; j < r.length; j++) {
          const s = r[j];
          const role = s.duetRole || "default";
          if (!currentChunk || currentChunk.role !== role) {
            if (currentChunk) romajiChunks.push(currentChunk);
            currentChunk = {
              role: role,
              syllables: [s],
            };
          } else {
            currentChunk.syllables.push(s);
          }
        }
        if (currentChunk) romajiChunks.push(currentChunk);

        let hasRomaji = false;
        romajiChunks.forEach((chunk) => {
          const chunkText = chunk.syllables
            .map((s) => s.furigana || s.text || "")
            .join("")
            .trim();
          chunk.text = chunkText;

          if (this.asianRegex.test(chunkText)) {
            hasRomaji = true;
            if (this.romajiCache[chunkText] !== undefined) {
              chunk.romaji = this.romajiCache[chunkText];
            } else {
              chunk.romaji = "";
              if (!this.pendingRomajiFetches.has(chunkText)) {
                this.pendingRomajiFetches.add(chunkText);
                Romanizer.romanize(chunkText).then((res) => {
                  this.romajiCache[chunkText] = res || "";
                  this.pendingRomajiFetches.delete(chunkText);
                  this.calculateLyricLayout();
                  this.requestCanvasCacheUpdate = true;
                });
              }
            }
          } else {
            chunk.romaji = "";
          }
        });

        r.romajiChunks = romajiChunks;

        let rowWidth = 0,
          hasFurigana = false;
        for (let j = 0; j < r.length; j++) {
          rowWidth += r[j].blockWidth;
          if (r[j].furiW > 0 || r[j].furigana) hasFurigana = true;
        }

        const sideMargin = (logicalWidth - maxWidth) / 2;
        let startX = (logicalWidth - rowWidth) / 2;

        const alignment =
          this.remoteLyricConfig?.lyricAlignment ||
          this.ctx.state.lyricAlignment ||
          "center";
        if (alignment === "alternating" || alignment === "split") {
          if (lineIndex === 0) {
            startX = sideMargin;
          } else {
            startX = Math.max(sideMargin, logicalWidth - rowWidth - sideMargin);
          }
        } else if (alignment === "compact") {
          const centerX = logicalWidth / 2;
          if (lineIndex === 0) {
            startX = Math.max(sideMargin, centerX - rowWidth);
          } else {
            startX = Math.min(logicalWidth - sideMargin - rowWidth, centerX);
          }
        }

        const extraTop = hasFurigana ? mainFontSize * 0.6 : 0;
        const extraBottom = hasRomaji ? mainFontSize * 0.6 : 0;

        if (hasFurigana) currentY += extraTop;
        r.layoutY = currentY;

        for (let j = 0; j < r.length; j++) {
          r[j].layoutX += startX;
          r[j].layoutY = currentY;
        }
        currentY += lineSpacing + extraBottom;
      }
      currentY -= lineSpacing;
      currentY += paragraphGap;
      this.renderableLines.push({
        isNextLine,
        isPreviousLine,
        syllables: flatSyllables,
        rows: rows,
      });
    };

    if (this.midiLines && this.midiLines.length > 0) {
      const isLastLine =
        this.midiLines &&
        this.midiLines.length >= 2 &&
        this.currentSongLineIndex === this.midiLines.length - 1;

      const isLine1Active = this.getMidiLinePhase() === 0;
      const pairWithPrevious = isLastLine || this.isLineBeforeInterlude();
      const previousBeforeInterlude =
        this.currentSongLineIndex > 0 &&
        this.isLineBeforeInterlude(this.currentSongLineIndex - 1);
      const showPrevious =
        !previousBeforeInterlude &&
        (pairWithPrevious ||
          (this.midiShowingPreviousLine && this.currentSongLineIndex > 0));
      const isLine1Next = !showPrevious && !isLine1Active;
      const isLine2Next = !showPrevious && isLine1Active;
      const isLine1Prev = showPrevious && !isLine1Active;
      const isLine2Prev = showPrevious && isLine1Active;

      buildLineLayout(this.currentMidiLine1, isLine1Next, isLine1Prev, 0);
      buildLineLayout(this.currentMidiLine2, isLine2Next, isLine2Prev, 1);
    } else if (
      this.lyricMode !== "midi" &&
      this.parsedLrc &&
      this.parsedLrc.length > 0
    ) {
      const isLastLrcLine =
        this.parsedLrc.length >= 2 &&
        this.currentLrcIndex === this.parsedLrc.length - 1;

      const isLine1Active = !this.isLrcLine2Active && this.currentLrcIndex >= 0;
      const isLine2Active = this.isLrcLine2Active && this.currentLrcIndex >= 0;

      const showPrevious =
        isLastLrcLine ||
        (this.lrcShowingPreviousLine && this.currentLrcIndex > 0);
      const isLine1Next = !showPrevious && !isLastLrcLine && !isLine1Active;
      const isLine2Next = !showPrevious && !isLastLrcLine && !isLine2Active;
      const isLine1Prev = showPrevious && !isLine1Active;
      const isLine2Prev = showPrevious && isLine2Active;

      buildLineLayout(
        this.currentLrcLine1?.syllables || [],
        isLine1Next,
        isLine1Prev,
        0,
      );
      buildLineLayout(
        this.currentLrcLine2?.syllables || [],
        isLine2Next,
        isLine2Prev,
        1,
      );
    }

    const baseHeight = Math.max(250, mainFontSize * 10);
    const requiredHeight = Math.max(baseHeight, currentY + mainFontSize);
    const dpr = window.devicePixelRatio || 1;
    this.logicalHeight = requiredHeight;

    const currentPhysicalHeight = this.ctx.dom.lyricsCanvas.elm.height;
    const requiredPhysicalHeight = requiredHeight * dpr;

    if (Math.abs(currentPhysicalHeight - requiredPhysicalHeight) > 1) {
      this.pendingCanvasHeight = requiredHeight;
    }

    const bottomMarginOffset = this.ctx.state.lyricBottomMargin ?? 0;
    const bottomHeadroom = mainFontSize * 0.5 + bottomMarginOffset;

    const yOffset =
      this.logicalHeight - currentY - mainFontSize - bottomHeadroom;

    if (this.renderableLines) {
      for (let i = 0; i < this.renderableLines.length; i++) {
        const line = this.renderableLines[i];
        for (let j = 0; j < line.syllables.length; j++) {
          line.syllables[j].layoutY += yOffset;
        }
        for (let j = 0; j < line.rows.length; j++) {
          line.rows[j].layoutY += yOffset;
        }
      }
    }
    this._layoutEpoch++;
    this.requestCanvasCacheUpdate = true;
  }

  _createLineCache() {
    const dim = document.createElement("canvas");
    const main = document.createElement("canvas");
    return {
      dim,
      dimCtx: dim.getContext("2d", { alpha: true }),
      main,
      mainCtx: main.getContext("2d", { alpha: true }),
      _epoch: -1,
      _dpr: 0,
      x: 0,
      y: 0,
      w: 0,
      h: 0,
    };
  }

  /**
   * Returns the logical bounding box of a rendered line.
   */
  _getLineCacheBounds(line, mainFontSize, subFontSize) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const s of line.syllables) {
      if (s.isHidden) continue;
      if (s.layoutX < minX) minX = s.layoutX;
      if (s.layoutX + s.blockWidth > maxX) maxX = s.layoutX + s.blockWidth;
      const top = s.layoutY - mainFontSize * 1.75;
      const bottom = s.layoutY + mainFontSize * 1.1;
      if (top < minY) minY = top;
      if (bottom > maxY) maxY = bottom;
    }

    if (this.lyricsCtx) {
      this.lyricsCtx.font = `700 ${subFontSize}px "${this.ctx.state.lyricFontFamily}"`;
      for (const r of line.rows) {
        if (!r.romajiChunks || r.romajiChunks.length === 0) continue;
        for (const chunk of r.romajiChunks) {
          if (!chunk.romaji) continue;
          const firstS = chunk.syllables[0];
          const lastS = chunk.syllables[chunk.syllables.length - 1];
          const centerX =
            (firstS.layoutX +
              (firstS.indicatorWidth || 0) +
              (lastS.layoutX + lastS.blockWidth)) /
            2;
          const halfWidth = this.lyricsCtx.measureText(chunk.romaji).width / 2;
          if (centerX - halfWidth < minX) minX = centerX - halfWidth;
          if (centerX + halfWidth > maxX) maxX = centerX + halfWidth;
        }
        const bottom = r.layoutY + mainFontSize * 1.1;
        if (bottom > maxY) maxY = bottom;
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;

    const pad = mainFontSize * 0.35;
    return {
      x: Math.floor(minX - pad),
      y: Math.floor(minY - pad),
      w: Math.max(1, Math.ceil(maxX - minX + pad * 2)),
      h: Math.max(1, Math.ceil(maxY - minY + pad * 2)),
    };
  }

  /**
   * Rebuilds the cached lyric layers. When `incremental` is set only a single
   * dirty line is rebuilt per call.
   */
  updateCanvasCache({ incremental = false } = {}) {
    const canvas = this.ctx.dom.lyricsCanvas?.elm;
    if (!canvas || !this.lyricsCtx) return;
    if (!this.renderableLines || this.renderableLines.length === 0) return;

    const dpr = window.devicePixelRatio || 1;
    const logicalWidth =
      parseFloat(canvas.style.width) || window.innerWidth * 0.9;

    while (this.lineCaches.length < this.renderableLines.length) {
      this.lineCaches.push(this._createLineCache());
    }

    const fontScale = this.ctx.state.lyricFontSizeScale ?? 1.0;
    const mainFontSize = Math.floor(logicalWidth * 0.045 * fontScale);
    const subFontSize = Math.floor(logicalWidth * 0.018 * fontScale);

    let built = 0;
    let pending = false;

    for (let lineIdx = 0; lineIdx < this.renderableLines.length; lineIdx++) {
      const cache = this.lineCaches[lineIdx];
      if (cache._epoch === this._layoutEpoch && cache._dpr === dpr) continue;

      if (incremental && built > 0) {
        pending = true;
        continue;
      }

      this._renderLineCache(
        this.renderableLines[lineIdx],
        cache,
        mainFontSize,
        subFontSize,
        dpr,
      );
      cache._epoch = this._layoutEpoch;
      cache._dpr = dpr;
      built++;
    }

    this.requestCanvasCacheUpdate = pending;
  }

  _renderLineCache(line, cache, mainFontSize, subFontSize, dpr) {
    const bounds = this._getLineCacheBounds(line, mainFontSize, subFontSize);
    if (!bounds) {
      cache.w = 0;
      cache.h = 0;
      return;
    }
    cache.x = bounds.x;
    cache.y = bounds.y;
    cache.w = bounds.w;
    cache.h = bounds.h;

    const physWidth = Math.max(1, Math.round(bounds.w * dpr));
    const physHeight = Math.max(1, Math.round(bounds.h * dpr));

    if (cache.dim.width !== physWidth || cache.dim.height !== physHeight) {
      cache.dim.width = physWidth;
      cache.dim.height = physHeight;
      cache.main.width = physWidth;
      cache.main.height = physHeight;
    } else {
      cache.dimCtx.save();
      cache.dimCtx.setTransform(1, 0, 0, 1, 0, 0);
      cache.dimCtx.clearRect(0, 0, physWidth, physHeight);
      cache.dimCtx.restore();
      cache.mainCtx.save();
      cache.mainCtx.setTransform(1, 0, 0, 1, 0, 0);
      cache.mainCtx.clearRect(0, 0, physWidth, physHeight);
      cache.mainCtx.restore();
    }

    cache.dimCtx.setTransform(dpr, 0, 0, dpr, -bounds.x * dpr, -bounds.y * dpr);
    cache.mainCtx.setTransform(
      dpr,
      0,
      0,
      dpr,
      -bounds.x * dpr,
      -bounds.y * dpr,
    );
    cache.dimCtx.textBaseline = "alphabetic";
    cache.mainCtx.textBaseline = "alphabetic";
    cache.dimCtx.lineJoin = "round";
    cache.mainCtx.lineJoin = "round";

    line.syllables.forEach((s) => {
      if (s.isHidden) return;

      const textStartX = s.layoutX + (s.indicatorWidth || 0);
      const textBlockWidth = s.blockWidth - (s.indicatorWidth || 0);
      const centerX = textStartX + textBlockWidth / 2;

      const colors = this.ctx.state.isDuet
        ? this.getDuetColors(s.duetRole)
        : this.getDuetColors("default");

      if (s.showRoleIndicator && s.indicatorText) {
        const indHeight = mainFontSize * 0.65;
        const indY = s.layoutY - mainFontSize * 0.35;
        const indX = s.layoutX + (s.indicatorLeftMargin || 0);
        const pad = subFontSize * 0.6;
        const pillW =
          (s.indicatorWidth || 0) - (s.indicatorLeftMargin || 0) - pad;
        const fontSize = subFontSize * 0.85;

        const drawPill = (c) => {
          c.save();
          c.fillStyle = colors.main;
          c.strokeStyle = colors.stroke;
          c.lineWidth = mainFontSize * 0.04;
          c.beginPath();

          if (c.roundRect) {
            c.roundRect(
              indX,
              indY - indHeight / 2,
              pillW,
              indHeight,
              indHeight / 2,
            );
          } else {
            const r = indHeight / 2;
            c.moveTo(indX + r, indY - r);
            c.lineTo(indX + pillW - r, indY - r);
            c.arc(indX + pillW - r, indY, r, -Math.PI / 2, Math.PI / 2);
            c.lineTo(indX + r, indY + r);
            c.arc(indX + r, indY, r, Math.PI / 2, Math.PI * 1.5);
          }
          c.fill();
          c.stroke();

          c.fillStyle = colors.stroke;
          c.font = `800 ${fontSize}px "${this.ctx.state.lyricFontFamily}", sans-serif`;
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.fillText(s.indicatorText, indX + pillW / 2, indY + fontSize * 0.05);
          c.restore();
        };

        drawPill(cache.dimCtx);
        drawPill(cache.mainCtx);
      }

      const renderTextToCtx = (
        ctx,
        text,
        y,
        font,
        w,
        isMain,
        isRuby = false,
      ) => {
        if (!text) return;
        ctx.font = font;

        const palette = isRuby ? colors.ruby : colors;
        ctx.fillStyle = isMain ? palette.main : palette.dim;
        ctx.strokeStyle = isMain ? palette.stroke : palette.dimStroke;

        const strokeMultiplier = isRuby ? 0.12 : 0.15;
        const fontSize = font.includes(mainFontSize)
          ? mainFontSize
          : subFontSize;
        ctx.lineWidth = fontSize * strokeMultiplier;

        ctx.strokeText(text, centerX - w / 2, y);
        ctx.fillText(text, centerX - w / 2, y);
      };

      renderTextToCtx(
        cache.dimCtx,
        s.furigana,
        s.layoutY - mainFontSize * 1.1,
        `700 ${subFontSize}px "${this.ctx.state.lyricFontFamily}"`,
        s.furiW,
        false,
        true,
      );
      renderTextToCtx(
        cache.mainCtx,
        s.furigana,
        s.layoutY - mainFontSize * 1.1,
        `700 ${subFontSize}px "${this.ctx.state.lyricFontFamily}"`,
        s.furiW,
        true,
        true,
      );

      if (s.isPartOfContinuousWord) {
        if (s.isContinuousWordStart && s.continuousWordText) {
          const wordX = textStartX;
          cache.dimCtx.font = `900 ${mainFontSize}px "${this.ctx.state.lyricFontFamily}", sans-serif`;
          cache.dimCtx.fillStyle = colors.dim;
          cache.dimCtx.strokeStyle = colors.dimStroke;
          cache.dimCtx.lineWidth = mainFontSize * 0.15;
          cache.dimCtx.strokeText(s.continuousWordText, wordX, s.layoutY);
          cache.dimCtx.fillText(s.continuousWordText, wordX, s.layoutY);

          cache.mainCtx.font = `900 ${mainFontSize}px "${this.ctx.state.lyricFontFamily}", sans-serif`;
          cache.mainCtx.fillStyle = colors.main;
          cache.mainCtx.strokeStyle = colors.stroke;
          cache.mainCtx.lineWidth = mainFontSize * 0.15;
          cache.mainCtx.strokeText(s.continuousWordText, wordX, s.layoutY);
          cache.mainCtx.fillText(s.continuousWordText, wordX, s.layoutY);
        }
      } else {
        renderTextToCtx(
          cache.dimCtx,
          s.casedText || s.text || "",
          s.layoutY,
          `900 ${mainFontSize}px "${this.ctx.state.lyricFontFamily}", sans-serif`,
          s.origW,
          false,
        );
        renderTextToCtx(
          cache.mainCtx,
          s.casedText || s.text || "",
          s.layoutY,
          `900 ${mainFontSize}px "${this.ctx.state.lyricFontFamily}", sans-serif`,
          s.origW,
          true,
        );
      }
    });

    cache.dimCtx.textAlign = "center";

    line.rows.forEach((r) => {
      if (r.romajiChunks && r.romajiChunks.length > 0) {
        r.romajiChunks.forEach((chunk) => {
          if (!chunk.romaji) return;

          const colors = this.ctx.state.isDuet
            ? this.getDuetColors(chunk.role)
            : this.getDuetColors("default");

          const firstS = chunk.syllables[0];
          const lastS = chunk.syllables[chunk.syllables.length - 1];

          const firstX = firstS.layoutX + (firstS.indicatorWidth || 0);
          const lastX = lastS.layoutX + lastS.blockWidth;
          const chunkCenterX = (firstX + lastX) / 2;
          const romajiY = r.layoutY + mainFontSize * 0.6;

          cache.dimCtx.font = `700 ${subFontSize}px "${this.ctx.state.lyricFontFamily}"`;
          cache.dimCtx.fillStyle = colors.romaji.text;
          cache.dimCtx.strokeStyle = colors.romaji.stroke;
          cache.dimCtx.lineWidth = subFontSize * 0.12;

          cache.dimCtx.strokeText(chunk.romaji, chunkCenterX, romajiY);
          cache.dimCtx.fillText(chunk.romaji, chunkCenterX, romajiY);
        });
      }
    });

    cache.dimCtx.textAlign = "left";
  }

  drawLyricsFrame() {
    if (this.ctx.state.mode !== "player") {
      this.drawLoopActive = false;
      return;
    }

    const ctx = this.lyricsCtx;
    const canvas = this.ctx.dom.lyricsCanvas.elm;

    if (this.pendingCanvasHeight) {
      const dpr = window.devicePixelRatio || 1;
      canvas.height = this.pendingCanvasHeight * dpr;
      this.ctx.dom.lyricsCanvas.styleJs({
        height: `${this.pendingCanvasHeight}px`,
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.scale(dpr, dpr);
      this.pendingCanvasHeight = null;
      this.requestCanvasCacheUpdate = true;
    }

    if (this.ctx.state.isTransitioning) {
      if (this.requestCanvasCacheUpdate) {
        this.updateCanvasCache({ incremental: true });
      }
      this.lyricsRafId = requestAnimationFrame(() => this.drawLyricsFrame());
      return;
    }

    if (this.ctx.state.isInterludeActive) {
      this.lyricsRafId = requestAnimationFrame(() => this.drawLyricsFrame());
      return;
    }

    const logicalWidth =
      parseFloat(canvas.style.width) || window.innerWidth * 0.9;

    const fontScale = this.ctx.state.lyricFontSizeScale ?? 1.0;
    const mainFontSize = Math.floor(logicalWidth * 0.045 * fontScale);

    const isMidiMode = Boolean(this.midiLines && this.midiLines.length > 0);
    const isLrcMode =
      !isMidiMode && this.parsedLrc && this.parsedLrc.length > 0;
    const isEnhancedLrcMode = isLrcMode && this.hasEnhancedLrc;

    let baseTime = this.currentMediaTime || 0;
    if (this.lastMediaTimeUpdate) {
      const diff = (performance.now() - this.lastMediaTimeUpdate) / 1000;
      if (diff < 0.1) {
        baseTime += diff;
      }
    }

    const LYRICS_SYNC_OFFSET = 0.08;
    const currentTime = baseTime + LYRICS_SYNC_OFFSET;

    if (this.renderableLines) {
      if (isMidiMode && this.midiShowingPreviousLine) {
        const currentLine = this.midiLines?.[this.currentSongLineIndex];
        if (this._getLineHighlightProgress(currentLine, currentTime) >= 0.5) {
          this.midiShowingPreviousLine = false;
          this.updateCurrentMidiLinePair();
          this.triggerLineFade();
          this.calculateLyricLayout();
          this.broadcastOverlayLyrics();
        }
      } else if (isEnhancedLrcMode && this.lrcShowingPreviousLine) {
        const currentLine = this.isLrcLine2Active
          ? this.currentLrcLine2
          : this.currentLrcLine1;
        if (
          this._getLineHighlightProgress(currentLine?.syllables, currentTime) >=
          0.5
        ) {
          this.lrcShowingPreviousLine = false;
          this._updateLrcLinePair(false);
          this.nextLineFadeStartMs = performance.now();
          this.nextLineFadeDurationMs = 500;
          this.calculateLyricLayout();
          this.broadcastOverlayLyrics();
        }
      }
    }

    if (this.requestCanvasCacheUpdate) {
      this.updateCanvasCache();
      this.requestCanvasCacheUpdate = false;
    }

    const quantizedTime = Math.round(currentTime * 100);
    const now = performance.now();
    const fadeActive = Boolean(
      this.nextLineFadeStartMs &&
      this.nextLineFadeDurationMs > 0 &&
      now - this.nextLineFadeStartMs < this.nextLineFadeDurationMs,
    );
    const isCustomizerOpen =
      Boolean(this.ctx.state.isLyricCustomizerVisible) &&
      !this.ctx.state.isInterludeActive;

    const layoutChanged = this._lastLayoutEpoch !== this._layoutEpoch;
    this._lastLayoutEpoch = this._layoutEpoch;

    const timeChanged = quantizedTime !== this._lastQuantizedTime;
    this._lastQuantizedTime = quantizedTime;

    const customizerChanged = isCustomizerOpen !== this._lastCustomizerOpen;
    this._lastCustomizerOpen = isCustomizerOpen;

    if (!layoutChanged && !timeChanged && !fadeActive && !customizerChanged) {
      this.lyricsRafId = requestAnimationFrame(() => this.drawLyricsFrame());
      return;
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    if (isMidiMode || isLrcMode) {
      if (!this.renderableLines) {
        this.lyricsRafId = requestAnimationFrame(() => this.drawLyricsFrame());
        return;
      }
      let fadeProgress = 1.0;
      if (this.nextLineFadeStartMs && this.nextLineFadeDurationMs > 0) {
        fadeProgress = Math.min(
          1.0,
          (performance.now() - this.nextLineFadeStartMs) /
            this.nextLineFadeDurationMs,
        );
      }

      const firstLineGroupStartTime =
        this.renderableLines.length > 0 &&
        this.renderableLines[0].syllables &&
        this.renderableLines[0].syllables.length > 0
          ? this.renderableLines[0].syllables[0].absoluteTime
          : 0;

      const isCustomizerOpen =
        Boolean(this.ctx.state.isLyricCustomizerVisible) &&
        !this.ctx.state.isInterludeActive;

      const finalFadeAlpha = isCustomizerOpen
        ? 1.0
        : this._getFinalLineFadeAlpha(currentTime);

      const isFinalFading = finalFadeAlpha < 1.0;
      if (isFinalFading !== this._finalFadeNotified) {
        this._finalFadeNotified = isFinalFading;
        this.broadcastOverlayLyrics();
      }

      const lineAlphas = this.renderableLines.map((line, lineIdx) => {
        if (isCustomizerOpen) {
          return 1.0;
        }

        let alpha = line.isNextLine ? fadeProgress : 1.0;
        const isFirstLineGroup = isLrcMode
          ? this.currentLrcIndex <= 0
          : this.currentSongLineIndex === 0;

        if (isFirstLineGroup) {
          const lineStart = Number(line.syllables?.[0]?.absoluteTime);

          if (
            isEnhancedLrcMode &&
            Number.isFinite(lineStart) &&
            currentTime >= lineStart
          ) {
            return 1.0;
          }

          const maxLead = Math.min(firstLineGroupStartTime, 4.0);
          const staggerDelay = Math.min(0.5, maxLead / 4);
          const fadeDuration = 0.5;
          let fadeStart = firstLineGroupStartTime - maxLead;

          if (lineIdx === 1) fadeStart += staggerDelay;

          if (currentTime < fadeStart) {
            alpha = 0.0;
          } else if (currentTime < fadeStart + fadeDuration) {
            alpha = (currentTime - fadeStart) / fadeDuration;
          } else {
            alpha = 1.0;
          }
        }
        return alpha;
      });

      this.renderableLines.forEach((line, lineIdx) => {
        const cache = this.lineCaches[lineIdx];
        if (!cache || cache.w <= 0) return;
        ctx.globalAlpha = lineAlphas[lineIdx] * finalFadeAlpha;
        ctx.drawImage(cache.dim, cache.x, cache.y, cache.w, cache.h);
      });

      ctx.globalAlpha = 1.0;

      this.renderableLines.forEach((line, lineIdx) => {
        if (
          line.isNextLine &&
          (isLrcMode ||
            !line.syllables ||
            line.syllables.length === 0 ||
            currentTime < line.syllables[0].absoluteTime)
        ) {
          return;
        }
        const cache = this.lineCaches[lineIdx];
        if (!cache || cache.w <= 0) return;

        ctx.save();
        const isFirstLineGroup = isLrcMode
          ? this.currentLrcIndex <= 0
          : this.currentSongLineIndex === 0;
        let lineAlpha = finalFadeAlpha;

        if (isEnhancedLrcMode && !line.isNextLine) {
          lineAlpha = finalFadeAlpha;
        } else if (isLrcMode && line.isPreviousLine) {
          lineAlpha = finalFadeAlpha;
        } else if (isLrcMode && !isEnhancedLrcMode && this.lrcChangeTime) {
          lineAlpha =
            Math.min(
              1.0,
              Math.max(0, (performance.now() - this.lrcChangeTime) / 300),
            ) * finalFadeAlpha;
        } else if (isFirstLineGroup) {
          lineAlpha = lineAlphas[lineIdx] * finalFadeAlpha;
        } else if (line.isNextLine) {
          lineAlpha = fadeProgress * finalFadeAlpha;
        }
        ctx.globalAlpha = lineAlpha;
        ctx.beginPath();

        line.syllables.forEach((s) => {
          if (s.isHidden) return;
          let progress = 0;

          if (isMidiMode || s.isTimed) {
            if (currentTime >= s.endTime) progress = 1;
            else if (currentTime >= s.absoluteTime) {
              const duration = s.endTime - s.absoluteTime;
              progress =
                duration > 0 ? (currentTime - s.absoluteTime) / duration : 1;
            }
          } else if (isLrcMode) {
            progress = 1;
          }

          if (progress > 0) {
            let clipTop = s.layoutY - mainFontSize * 0.9;
            let clipBottom = s.layoutY + mainFontSize * 0.35;

            if (s.furigana) clipTop -= mainFontSize * 0.6;

            let clipLeft = s.layoutX - 5;
            let clipWidth = 0;

            if (isLrcMode && !s.isTimed) {
              clipWidth = s.blockWidth + 10;
            } else {
              let indW = s.indicatorWidth || 0;
              let textWipe = (s.blockWidth - indW) * progress;
              clipWidth = indW + textWipe + 10;
            }

            ctx.rect(clipLeft, clipTop, clipWidth, clipBottom - clipTop);
          }
        });
        ctx.clip();
        ctx.drawImage(cache.main, cache.x, cache.y, cache.w, cache.h);
        ctx.restore();
      });
    }
    this.lyricsRafId = requestAnimationFrame(() => this.drawLyricsFrame());
  }

  setupTimeUpdate(mvPlayer, registerListener = true) {
    let currentLrcIndex = -1;
    this.lastCountdownTick = null;

    this.boundTimeUpdate = (e) => {
      const { currentTime } = e.detail;
      this.currentMediaTime = currentTime;
      this.lastMediaTimeUpdate = performance.now();

      this.broadcastOverlayTime();

      if (this.isSessionSinger()) {
        const now = performance.now();
        if (now - this.lastLyricsTimeBroadcast >= 250) {
          this.lastLyricsTimeBroadcast = now;
          const tempo =
            this.ctx.services.Forte?.getPlaybackState?.().tempo || 1;
          this.ctx.services.SessionsSvc.broadcastLyricsTime(currentTime, tempo);
        }
      }

      if (
        !this._hasBroadcastInitialLyrics &&
        this.renderableLines &&
        this.renderableLines.length > 0
      ) {
        this._hasBroadcastInitialLyrics = true;
        this.broadcastOverlayLyrics();
      }

      if (this.midiLines && this.midiLines.length > 0) {
        let newLineIndex = Math.max(0, this.currentSongLineIndex);

        if (
          newLineIndex > 0 &&
          currentTime < this.midiLines[newLineIndex - 1][0].absoluteTime
        ) {
          newLineIndex = 0;
        }

        for (let i = newLineIndex; i < this.midiLines.length; i++) {
          let line = this.midiLines[i];
          if (line.length === 0) continue;
          if (currentTime >= line[line.length - 1].endTime + 0.1)
            newLineIndex = i + 1;
          else break;
        }
        newLineIndex = Math.min(newLineIndex, this.midiLines.length - 1);

        if (this.currentSongLineIndex !== newLineIndex) {
          this.currentSongLineIndex = newLineIndex;
          const isLastLine =
            this.midiLines.length >= 2 &&
            newLineIndex === this.midiLines.length - 1;
          this.midiShowingPreviousLine =
            newLineIndex > 0 &&
            !isLastLine &&
            !this.isLineBeforeInterlude(newLineIndex) &&
            !this.isLineBeforeInterlude(newLineIndex - 1);
          this.triggerLineFade();
          this.updateCurrentMidiLinePair();

          this.calculateLyricLayout();
          this.requestCanvasCacheUpdate = true;
          this._resolveRomajiForLine(this.currentSongLineIndex + 2);
          this.broadcastOverlayLyrics();
        }
      }

      if (mvPlayer) {
        const target = currentTime + this.ctx.state.videoSyncOffset / 1000;
        const drift = (target - mvPlayer.currentTime) * 1000;

        if (Math.abs(drift) > 500) {
          mvPlayer.currentTime = target;
          if (mvPlayer.playbackRate !== 1) mvPlayer.playbackRate = 1;
        } else if (Math.abs(drift) > 150) {
          const newRate = drift > 0 ? 1.05 : 0.95;
          if (mvPlayer.playbackRate !== newRate)
            mvPlayer.playbackRate = newRate;
        } else if (Math.abs(drift) < 50) {
          if (mvPlayer.playbackRate !== 1) mvPlayer.playbackRate = 1;
        }
      }

      if (this.interludes && this.interludes.length > 0) {
        let inInterlude = this.interludes.find(
          (ind) => currentTime >= ind.start && currentTime < ind.end,
        );
        if (inInterlude) {
          if (!this.ctx.state.isInterludeActive) {
            this.ctx.state.isInterludeActive = true;
            this.applyInterludeVisibility();
            this.ctx.dom.lyricsCanvas
              .classOn("interlude-hidden")
              .styleJs({ opacity: "0" });
            this.broadcastOverlayLyrics();
          }

          if (this.getActiveInterludeDisplay() === "box") {
            const interludeDuration = inInterlude.end - inInterlude.start;
            const interludeProgress =
              interludeDuration > 0
                ? Math.min(
                    1,
                    Math.max(
                      0,
                      (currentTime - inInterlude.start) / interludeDuration,
                    ),
                  )
                : 0;
            if (this.ctx.dom.interludeProgress)
              this.ctx.dom.interludeProgress.styleJs({
                width: `${(interludeProgress * 100).toFixed(2)}%`,
              });
          }
        } else {
          if (this.ctx.state.isInterludeActive) {
            this.ctx.state.isInterludeActive = false;
            if (this.midiLines && this.midiLines.length > 0) {
              this.updateCurrentMidiLinePair();
              this.calculateLyricLayout();
              this.requestCanvasCacheUpdate = true;
            }
            this.ctx.dom.interludeOverlay.classOff("visible");
            this.hideInterludeImage();
            this.ctx.dom.lyricsCanvas.classOff("interlude-hidden");
            if (this.ctx.dom.interludeProgress)
              this.ctx.dom.interludeProgress.styleJs({ width: "0%" });
            this.ctx.dom.lyricsCanvas.styleJs({ opacity: "1" });
            this.broadcastOverlayLyrics();
          }
        }
      }

      if (this.countdowns && this.countdowns.length > 0) {
        let activeCd = this.countdowns.find((c) =>
          typeof c === "number"
            ? c - currentTime > 0.2 && c - currentTime <= 3.2
            : currentTime >= c.t3 && currentTime < c.t0,
        );
        if (activeCd) {
          let tick = null;
          if (typeof activeCd === "number") {
            let rem = activeCd - currentTime;
            tick = Math.ceil(rem).toString();
            if (parseInt(tick) > 3) tick = null;
          } else {
            if (currentTime >= activeCd.t1) tick = "1";
            else if (currentTime >= activeCd.t2) tick = "2";
            else if (currentTime >= activeCd.t3) tick = "3";
          }
          if (tick && tick !== this.lastCountdownTick) {
            this.lastCountdownTick = tick;
            this.ctx.dom.countdownDisplay.text(tick).classOn("visible");
          }
        } else if (this.lastCountdownTick !== null) {
          this.lastCountdownTick = null;
          this.ctx.dom.countdownDisplay.classOff("visible");
        }
      }

      if (this.parsedLrc && this.parsedLrc.length) {
        let newIdx = currentLrcIndex;
        while (
          newIdx + 1 < this.parsedLrc.length &&
          currentTime >= this.parsedLrc[newIdx + 1].time
        )
          newIdx++;
        if (newIdx > 0 && currentTime < this.parsedLrc[newIdx].time) {
          newIdx = -1;
          while (
            newIdx + 1 < this.parsedLrc.length &&
            currentTime >= this.parsedLrc[newIdx + 1].time
          )
            newIdx++;
        }

        if (newIdx !== currentLrcIndex && newIdx >= 0) {
          if (this.nextLineUpdateTimeout)
            clearTimeout(this.nextLineUpdateTimeout);
          currentLrcIndex = newIdx;
          this.currentLrcIndex = currentLrcIndex;
          this.isLrcLine2Active = currentLrcIndex % 2 !== 0;
          this.lrcChangeTime = performance.now();

          const isLastLrcLine =
            this.parsedLrc.length >= 2 &&
            currentLrcIndex === this.parsedLrc.length - 1;

          this.lrcShowingPreviousLine =
            this.hasEnhancedLrc && currentLrcIndex > 0 && !isLastLrcLine;
          this._updateLrcLinePair(this.lrcShowingPreviousLine);

          if (currentLrcIndex > 0 && !isLastLrcLine) {
            this.nextLineFadeStartMs = performance.now();
            this.nextLineFadeDurationMs = 500;
          }
          this.calculateLyricLayout();
          this.broadcastOverlayLyrics();
        }
      }
    };
    this.boundPlaybackUpdate = () => {
      this.broadcastOverlayTime(true);
    };
    if (registerListener) {
      document.addEventListener(
        "Encore.Forte.Playback.TimeUpdate",
        this.boundTimeUpdate,
      );
      document.addEventListener(
        "Encore.Forte.Playback.Update",
        this.boundPlaybackUpdate,
      );
    }
  }
}
