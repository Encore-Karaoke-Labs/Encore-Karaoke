import FormatBadge from "../../../components/FormatBadge.js";
import Html from "../../../libs/html.js";
import NetworkingUtility from "../../../libs/networkingUtility.js";
import playNavSfx from "../../../libs/sfx.js";
import { findSongByCode } from "../../../libs/songLookup.js";

/**
 * @param {Object} context - The shared context
 */
export default class InputManager {
  constructor(context) {
    this.ctx = context;

    this.drums = [];
    this.currentDrumPresetIndex = -1;

    this.rhythms = [];
    this.currentRhythmIndex = -1;

    this.guideMelodyLevels = [
      { label: "OFF", value: 0 },
      { label: "SOFT", value: 45 },
      { label: "NORMAL", value: 90 },
      { label: "STRONG", value: 127 },
    ];

    const audioConfig = context.config?.audioConfig || {};
    this.persistGuideMelody = Boolean(audioConfig.guideMelodyPersistent);
    const savedGuideIndex = Number(audioConfig.guideMelodyIndex);
    this.currentGuideMelodyIndex =
      this.persistGuideMelody &&
      Number.isInteger(savedGuideIndex) &&
      savedGuideIndex >= 0 &&
      savedGuideIndex < this.guideMelodyLevels.length
        ? savedGuideIndex
        : 2;

    this._numberSoundUrlCache = new Map();
    this._numberSfxToken = 0;
  }

  getGuideMelodyColor() {
    return this.persistGuideMelody ? "#89cff0" : "#ffd700";
  }

  /**
   * Persists the current guide melody level so it carries over to future songs.
   */
  saveGuideMelodyPreference() {
    if (!this.persistGuideMelody) return;

    this.ctx.config.audioConfig ??= {};
    this.ctx.config.audioConfig.guideMelodyIndex = this.currentGuideMelodyIndex;
    window.config?.setItem?.(
      "audioConfig.guideMelodyIndex",
      this.currentGuideMelodyIndex,
    );
  }

  /**
   * Enables or disables carrying the guide melody level across songs.
   *
   * @param {boolean} enabled - Whether the melody setting should persist.
   */
  setGuideMelodyPersistence(enabled) {
    this.persistGuideMelody = Boolean(enabled);

    this.ctx.config.audioConfig ??= {};
    this.ctx.config.audioConfig.guideMelodyPersistent = this.persistGuideMelody;
    window.config?.setItem?.(
      "audioConfig.guideMelodyPersistent",
      this.persistGuideMelody,
    );

    if (this.persistGuideMelody) this.saveGuideMelodyPreference();
  }

  /**
   * Plays a navigation sound effect.
   * @param {string} sfxName - The name of the wav file (without extension)
   */
  playNavSfx(sfxName) {
    return playNavSfx(this.ctx, sfxName);
  }

  /**
   * Returns the currently loaded library metadata, if any.
   * @returns {Object|null}
   */
  getLibraryInfo() {
    return (
      this.ctx.root.library?.libraryInfo ||
      this.ctx.services.FsSvc?.getLibraryInfo?.() ||
      null
    );
  }

  /**
   * Reads the library-provided sound path for a digit.
   *
   * @param {string|number} digit - Digit from 0 to 9.
   * @returns {string|null}
   */
  getNumberSoundRelativePath(digit) {
    const manifest = this.getLibraryInfo()?.manifest;
    const numberSounds = manifest?.additionalContents?.numberSounds;
    if (!numberSounds) return null;

    if (Array.isArray(numberSounds)) {
      const value = numberSounds[Number(digit)];
      return typeof value === "string" && value.trim() ? value : null;
    }

    if (typeof numberSounds === "object") {
      const value = numberSounds[String(digit)];
      return typeof value === "string" && value.trim() ? value : null;
    }

    return null;
  }

  /**
   * Resolves the URL for a keypad number sound.
   *
   * @param {string|number} digit - Digit from 0 to 9.
   * @returns {Promise<string>}
   */
  async resolveNumberSoundUrl(digit) {
    const defaultUrl = `/assets/audio/numbers/${digit}.wav`;
    const mode = this.ctx.config.audioConfig?.numberSoundsMode || "library";

    if (mode !== "library") return defaultUrl;

    const libraryInfo = this.getLibraryInfo();
    const relativePath = this.getNumberSoundRelativePath(digit);
    if (!libraryInfo?.path || !relativePath) return defaultUrl;

    const base = String(libraryInfo.path)
      .replace(/\\/g, "/")
      .replace(/\/+$/, "");
    const rel = String(relativePath).replace(/\\/g, "/").replace(/^\/+/, "");
    const cacheKey = `${base}|${rel}`;

    if (this._numberSoundUrlCache.has(cacheKey)) {
      return this._numberSoundUrlCache.get(cacheKey);
    }

    try {
      const url = await NetworkingUtility.getFileLink(`${base}/${rel}`);
      this._numberSoundUrlCache.set(cacheKey, url.href);
      return url.href;
    } catch (error) {
      console.error("[Encore] Failed to resolve number sound:", error);
      return defaultUrl;
    }
  }

  /**
   * Resolves URLs for all ten keypad sounds so they can be preloaded.
   * @returns {Promise<string[]>}
   */
  async getNumberSoundUrls() {
    return Promise.all(
      Array.from({ length: 10 }, (_, digit) =>
        this.resolveNumberSoundUrl(String(digit)),
      ),
    );
  }

  /**
   * Plays the configured sound for a keypad digit.
   *
   * @param {string|number} digit - Digit from 0 to 9.
   */
  playNumberSfx(digit) {
    const token = ++this._numberSfxToken;
    this.resolveNumberSoundUrl(digit)
      .then((url) => {
        if (token !== this._numberSfxToken) return;
        this.ctx.services.Forte.playSfx(url);
      })
      .catch((error) => {
        console.error("[Encore] Failed to play number sound:", error);
      });
  }

  /**
   * Global catch mechanism translating keyboard presses into mapped command functions.
   *
   * @param {KeyboardEvent} e - A raw DOM keydown occurrence.
   */
  handleKeyDown(e) {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const ui = this.ctx.root.ui;
    const playback = this.ctx.root.playback;
    const sessions = this.ctx.root.sessions;
    const recordings = this.ctx.root.recordings;
    const modules = this.ctx.modules;

    if (state.isDriveDisconnected) {
      e.preventDefault();
      return;
    }

    if (modules.mixer.isVisible) {
      modules.mixer.handleKeyDown(e);
      return;
    }

    if (this.ctx.root.games && this.ctx.root.games.isVisible) {
      return;
    }

    if (
      dom.sessionChatInput &&
      document.activeElement === dom.sessionChatInput.elm
    ) {
      return;
    }

    if (
      state.isRecordingsOpen &&
      dom.recSearchInput &&
      document.activeElement === dom.recSearchInput.elm
    ) {
      return;
    }

    const isSearchInputFocused =
      dom.searchInput && document.activeElement === dom.searchInput.elm;

    // Session Chat Shortcuts
    if (
      state.isSessionActive &&
      !state.isSearchOverlayVisible &&
      state.mode !== "yt-search" &&
      !isSearchInputFocused &&
      !state.isSessionModalOpen
    ) {
      if (e.key.toLowerCase() === "t") {
        e.preventDefault();
        state.chatInputMode = "chat";
        dom.sessionChatMode.text("CHAT").elm.className =
          "session-chat-mode mode-chat";
        dom.sessionChatInput.elm.focus();
        return;
      }
    }

    if (state.isHelpModalOpen) {
      e.preventDefault();
      if (e.key === "Escape" || e.key === "F1") {
        ui.toggleHelpOverlay(false);
      }
      return;
    }

    if (e.key === "F1") {
      e.preventDefault();
      if (state.mode === "setup" || state.isStreamModalOpen) return;
      ui.toggleHelpOverlay(!state.isHelpModalOpen);
      return;
    }

    if (e.key === "F2") {
      e.preventDefault();
      if (
        state.mode === "player" &&
        (state.lastPlaybackStatus === "playing" ||
          state.lastPlaybackStatus === "paused")
      ) {
        modules.infoBar.showTemp(
          "SETUP",
          "Please stop playback to enter Setup.",
          3000,
        );
        return;
      }
      if (state.mode === "setup") {
        this.ctx.root.setup.exitSetup();
      } else {
        ui.setMode("setup");
      }
      return;
    }

    if (state.mode === "setup") {
      this.ctx.root.setup.handleKeyDown(e);
      return;
    }

    if (state.isDeletePromptOpen) {
      e.preventDefault();
      if (e.key === "Escape") recordings.cancelDeletePrompt();
      else if (e.key === "Enter") recordings.confirmDeleteRecording();
      return;
    }

    if (state.isAccountModalOpen) {
      this.ctx.root.account.handleKeyDown(e);
      return;
    }

    if (state.isSessionModalOpen) {
      sessions.handleKeyDown(e);
      return;
    }

    if (state.isStreamModalOpen) {
      modules.stream.handleKeyDown(e);
      return;
    }

    if (e.key.toLowerCase() === "s") {
      const canOpenFromMenu =
        state.mode === "menu" &&
        !state.isTypingNumber &&
        !state.isSearchOverlayVisible;

      const canOpenDuringPlayback =
        state.mode === "player" &&
        state.isSessionActive &&
        !state.reservationNumber &&
        !state.isSearchOverlayVisible &&
        !state.isLyricCustomizerVisible;

      if (canOpenFromMenu || canOpenDuringPlayback) {
        e.preventDefault();
        sessions.toggleSessionModal();
        return;
      }
    }

    if (
      e.key.toLowerCase() === "a" &&
      state.mode === "menu" &&
      !state.isTypingNumber &&
      !state.isSearchOverlayVisible
    ) {
      e.preventDefault();
      this.ctx.root.account.toggleAccountModal();
      return;
    }

    if (state.isPlayingRecording) {
      e.preventDefault();
      recordings.triggerRecOsd();

      if (e.key === "Escape" || e.key === "Backspace") {
        recordings.closeRecordingPlayer();
      } else if (e.key === " " || e.key === "Enter") {
        const v = dom.recVideoPlayer.elm;
        v.paused ? v.play() : v.pause();
      } else if (e.key === "ArrowLeft") {
        dom.recVideoPlayer.elm.currentTime = Math.max(
          0,
          dom.recVideoPlayer.elm.currentTime - 5,
        );
      } else if (e.key === "ArrowRight") {
        dom.recVideoPlayer.elm.currentTime += 5;
      } else if (e.key === "-" || e.key === "_") {
        this.handleVolume("down");
        dom.recVideoPlayer.elm.volume = state.volume;
      } else if (e.key === "=" || e.key === "+") {
        this.handleVolume("up");
        dom.recVideoPlayer.elm.volume = state.volume;
      }
      return;
    }

    if (state.isRecordingsOpen) {
      e.preventDefault();
      if (e.key === "/") {
        dom.recSearchInput?.elm.focus();
      } else if (e.key === "Escape" || e.key === "Backspace") {
        recordings.toggleRecordingsList(false);
      } else if (
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight"
      ) {
        const total = state.recordingsData.length;
        if (total === 0) return;

        const columns = recordings.getNavigationColumns();
        if (
          columns === 1 &&
          (e.key === "ArrowLeft" || e.key === "ArrowRight")
        ) {
          return;
        }

        if (
          e.key === "ArrowUp" &&
          state.highlightedRecordingIndex < columns &&
          dom.recSearchInput
        ) {
          dom.recSearchInput.elm.focus();
          if (state.mode !== "player") this.playNavSfx("nav");
          return;
        }

        const current = state.highlightedRecordingIndex;
        let newIdx = current;

        if (e.key === "ArrowUp") {
          newIdx = Math.max(0, current - columns);
        } else if (e.key === "ArrowDown") {
          newIdx = Math.min(total - 1, current + columns);
        } else if (columns > 1 && e.key === "ArrowLeft") {
          if (current % columns !== 0) newIdx = current - 1;
        } else if (columns > 1 && e.key === "ArrowRight") {
          if (current % columns !== columns - 1 && current + 1 < total) {
            newIdx = current + 1;
          }
        }

        if (state.mode !== "player") {
          if (newIdx === current) this.playNavSfx("out_of_bounds");
          else this.playNavSfx("nav");
        }

        state.highlightedRecordingIndex = newIdx;
        recordings.updateRecordingsHighlight();
      } else if (e.key === "Enter") {
        const rec = state.recordingsData[state.highlightedRecordingIndex];
        if (rec) recordings.playRecording(rec);
      } else if (e.key.toLowerCase() === "g") {
        recordings.toggleViewMode();
      } else if (e.key === "Delete") {
        const rec = state.recordingsData[state.highlightedRecordingIndex];
        if (rec) recordings.openDeletePrompt(rec);
      }
      return;
    }

    if (state.isQueueOverlayVisible) {
      e.preventDefault();

      const doDelete = () => {
        if (
          !state.isSessionActive &&
          state.highlightedQueueIndex >= 0 &&
          state.highlightedQueueIndex < state.reservationQueue.length
        ) {
          state.reservationQueue.splice(state.highlightedQueueIndex, 1);
          if (state.highlightedQueueIndex >= state.reservationQueue.length) {
            state.highlightedQueueIndex = Math.max(
              0,
              state.reservationQueue.length - 1,
            );
          }
          if (state.reservationQueue.length === 0) {
            state.highlightedQueueIndex = -1;
            state.isQueueDeleteHighlighted = false;
          }

          this.ctx.modules.infoBar.showTemp(
            "QUEUE",
            "Song removed from queue.",
            3000,
          );
          setTimeout(() => this.ctx.modules.infoBar.showDefault(), 3000);
          ui.renderQueue();
        } else if (state.isSessionActive) {
          this.playNavSfx("out_of_bounds");
          this.ctx.modules.infoBar.showTemp(
            "QUEUE",
            "Cannot delete in Sessions mode.",
            3000,
          );
        }
      };

      const doMove = (direction) => {
        if (state.isSessionActive) {
          this.playNavSfx("out_of_bounds");
          this.ctx.modules.infoBar.showTemp(
            "QUEUE",
            "Cannot reorder in Sessions mode.",
            3000,
          );
          return;
        }

        const idx = state.highlightedQueueIndex;
        const queue = state.reservationQueue;
        if (idx < 0 || idx >= queue.length) return;

        const target = idx + direction;
        if (target < 0 || target >= queue.length) {
          this.playNavSfx("out_of_bounds");
          return;
        }

        const result = ui.moveQueueSong(idx, target);
        if (!result?.success) {
          this.ctx.modules.infoBar.showTemp("QUEUE", result.reason, 2000);
          setTimeout(() => this.ctx.modules.infoBar.showDefault(), 2000);
        }
      };

      if (e.key === "Escape" || e.key.toLowerCase() === "q") {
        ui.toggleQueueOverlay(false);
      } else if (
        (e.ctrlKey || e.metaKey || e.shiftKey) &&
        (e.key === "ArrowUp" || e.key === "ArrowDown")
      ) {
        doMove(e.key === "ArrowUp" ? -1 : 1);
      } else if (e.key === "ArrowUp") {
        const queueLen = state.isSessionActive
          ? this.ctx.services.SessionsSvc?.state?.queue?.length || 0
          : state.reservationQueue.length;
        if (queueLen === 0) return;
        state.highlightedQueueIndex = Math.max(
          0,
          state.highlightedQueueIndex - 1,
        );
        state.isQueueDeleteHighlighted = false;
        ui.updateQueueHighlight();
      } else if (e.key === "ArrowDown") {
        const queueLen = state.isSessionActive
          ? this.ctx.services.SessionsSvc?.state?.queue?.length || 0
          : state.reservationQueue.length;
        if (queueLen === 0) return;
        state.highlightedQueueIndex = Math.min(
          queueLen - 1,
          state.highlightedQueueIndex + 1,
        );
        state.isQueueDeleteHighlighted = false;
        ui.updateQueueHighlight();
      } else if (e.key === "ArrowRight") {
        if (
          !state.isSessionActive &&
          state.highlightedQueueIndex >= 0 &&
          !state.isQueueDeleteHighlighted
        ) {
          state.isQueueDeleteHighlighted = true;
          ui.updateQueueHighlight();
        }
      } else if (e.key === "ArrowLeft") {
        if (!state.isSessionActive && state.isQueueDeleteHighlighted) {
          state.isQueueDeleteHighlighted = false;
          ui.updateQueueHighlight();
        }
      } else if (e.key === "Enter" && state.isQueueDeleteHighlighted) {
        doDelete();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        doDelete();
      }
      return;
    }

    if (this.ctx.state.isLyricCustomizerVisible) {
      if (this.ctx.state.lyricCustomizerView === "colors") {
        e.preventDefault();
        this.ctx.root.ui.handleLyricColorNav(e.key);
        return;
      }

      if (this.ctx.state.lyricCustomizerView === "fonts") {
        if (e.key === "Escape") {
          e.preventDefault();
          this.ctx.state.lyricCustomizerView = "main";
          this.ctx.root.ui.renderLyricCustomizer();
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          const fonts = this.ctx.state.systemFonts || ["Radio Canada"];
          const chosenFont =
            fonts[this.ctx.state.lyricCustomizerFontIndex || 0];
          this.ctx.root.ui.selectLyricFont(chosenFont);
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          this.ctx.root.ui.navigateLyricFontPicker(-1);
          return;
        }
        if (e.key === "ArrowDown") {
          e.preventDefault();
          this.ctx.root.ui.navigateLyricFontPicker(1);
          return;
        }
        if (e.key === "PageUp") {
          e.preventDefault();
          this.ctx.root.ui.navigateLyricFontPicker(-6);
          return;
        }
        if (e.key === "PageDown") {
          e.preventDefault();
          this.ctx.root.ui.navigateLyricFontPicker(6);
          return;
        }
        return;
      }

      if (e.key === "Escape" || e.key === "l" || e.key === "L") {
        e.preventDefault();
        this.ctx.root.ui.toggleLyricCustomizer(false);
        return;
      }

      if (e.key === "Enter") {
        const curIdx = Number(this.ctx.state.lyricCustomizerIndex) || 0;
        if (curIdx === 0) {
          e.preventDefault();
          this.ctx.root.ui.openLyricFontPicker();
          return;
        } else if (curIdx === 1) {
          e.preventDefault();
          this.ctx.root.ui.openLyricColorPicker();
          return;
        } else if (curIdx === 5) {
          e.preventDefault();
          this.ctx.root.ui.adjustLyricCustomizer(1);
          return;
        }
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        const curIdx = Number(this.ctx.state.lyricCustomizerIndex) || 0;
        this.ctx.state.lyricCustomizerIndex = Math.max(0, curIdx - 1);
        this.ctx.root.ui.renderLyricCustomizer();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const curIdx = Number(this.ctx.state.lyricCustomizerIndex) || 0;
        this.ctx.state.lyricCustomizerIndex = Math.min(5, curIdx + 1);
        this.ctx.root.ui.renderLyricCustomizer();
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        this.ctx.root.ui.adjustLyricCustomizer(-1);
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        this.ctx.root.ui.adjustLyricCustomizer(1);
        return;
      }
      return;
    }

    if (
      (e.key === "l" || e.key === "L") &&
      this.ctx.state.mode === "player" &&
      !isSearchInputFocused &&
      !state.isSearchOverlayVisible
    ) {
      e.preventDefault();
      if (state.currentSongIsStandaloneVideo) {
        modules.infoBar.showTemp(
          "LYRICS",
          "Not available for this format.",
          3000,
        );
        if (typeof modules.dialog === "function") {
          modules.dialog(
            new Html("div").classOn("temp-dialog-text").text("NOT AVAILABLE"),
            2000,
          );
        }
        return;
      }
      this.ctx.root.ui.toggleLyricCustomizer(true);
      return;
    }

    if (state.isYtSkipWarningActive && e.key === "ArrowUp") {
      e.preventDefault();
      playback.extendYoutubeSkip();
      return;
    }

    if (state.isScoreScreenActive) {
      if (["Enter", " ", "Escape"].includes(e.key)) {
        if (state.scoreSkipResolver && !state.isSessionActive) {
          this.ctx.services.Forte.stopSfx();
          state.scoreSkipped = true;
          state.scoreSkipResolver();
        }
        e.preventDefault();
      }
      return;
    }

    const isSearchOverlayOpen =
      state.isSearchOverlayVisible || state.mode === "yt-search";
    const isSearchActive =
      isSearchOverlayOpen ||
      isSearchInputFocused ||
      state.highlightedSearchIndex !== -1;
    if (isSearchOverlayOpen && e.key === "Tab") {
      e.preventDefault();
      this.ctx.root.ui.cycleSearchFormatFilter(e.shiftKey ? -1 : 1);
      if (state.mode !== "player") this.playNavSfx("nav");
      return;
    }

    if (isSearchActive) {
      if (
        isSearchInputFocused &&
        e.key === "Backspace" &&
        !dom.searchInput.getValue()
      ) {
        e.preventDefault();
        this.handleBackspace();
        return;
      }
      if (!["ArrowUp", "ArrowDown", "Enter", "Escape"].includes(e.key)) {
        if (e.key === "Backspace" && !isSearchInputFocused) e.preventDefault();
        return;
      }
      e.preventDefault();
    } else {
      e.preventDefault();
    }

    if (state.mode === "menu" && !state.showSongList) {
      const isDigit = e.key >= "0" && e.key <= "9";
      const opensList =
        e.key.startsWith("Arrow") ||
        e.key.toLowerCase() === "y" ||
        (isDigit && !state.numberEntryInInfoBar);
      if (opensList) state.showSongList = true;
    }

    if (e.key.toLowerCase() === "m") {
      modules.mixer.toggle();
      return;
    }

    if (e.key.toLowerCase() === "r") {
      if (state.isTypingNumber && state.mode === "menu") {
        const song = findSongByCode(state.songMap, state.songNumber);
        if (song) {
          if (!this.ctx.root.retail?.authorizeAndConsume("HOST")) {
            this.ctx.root.retail?.showInsufficient("play song");
            return;
          }
          state.songNumber = "";
          state.isTypingNumber = false;
          if (state.isSessionActive) {
            playback.requestSong(song);
          } else {
            playback.startPlayer(song).then(() => {
              modules.recorder.start();
            });
          }
        }
        return;
      }
      if (state.mode === "player" && !state.currentSongIsYouTube) {
        modules.recorder.toggle();
      } else if (state.mode === "menu") {
        recordings.toggleRecordingsList();
      }
      return;
    }

    if (
      e.key.toLowerCase() === "b" &&
      !ui.embedded &&
      !isSearchInputFocused &&
      !state.isSearchOverlayVisible
    ) {
      if (!state.isTypingNumber) {
        e.preventDefault();
        modules.stream.toggleStreamModal();
        return;
      }
    }

    if (
      e.key.toLowerCase() === "q" &&
      !isSearchInputFocused &&
      !state.isSearchOverlayVisible
    ) {
      e.preventDefault();
      ui.toggleQueueOverlay(!state.isQueueOverlayVisible);
      return;
    }

    if (e.key >= "0" && e.key <= "9") this.handleDigitInput(e.key);
    else if (e.key === "Backspace") this.handleBackspace();
    else if (e.key === "Enter") this.handleEnter();
    else if (e.key === "Escape") this.handleEscape();
    else if (e.key === "ArrowUp") this.handleNav("up", e);
    else if (e.key === "ArrowDown") this.handleNav("down", e);
    else if (e.key === "ArrowLeft") this.handlePan("left");
    else if (e.key === "ArrowRight") this.handlePan("right");
    else if (e.key === "-" && !e.shiftKey) this.handleVolume("down");
    else if (e.key === "=" && !e.shiftKey) this.handleVolume("up");
    else if (e.key === "_" || (e.key === "-" && e.shiftKey))
      this.handleMicVolume("down");
    else if (e.key === "+" || (e.key === "=" && e.shiftKey))
      this.handleMicVolume("up");
    else if (e.key === "[" || e.key === "]") this.handleBracket(e.key);
    else if (e.key === ";" || e.key === ":" || e.code === "Semicolon")
      this.handleRhythmShortcut(e, "left");
    else if (e.key === "'" || e.key === '"' || e.code === "Quote")
      this.handleRhythmShortcut(e, "right");
    else if (e.key.toLowerCase() === "c") this.handleChorusToggle();
    else if (e.key.toLowerCase() === "v") this.handleTrainingToggle();
    else if (e.key.toLowerCase() === "g") this.cycleGuideMelody();
    else if (e.key.toLowerCase() === "y") this.handleYKey();
    else if (e.key === " ") this.handleSpace();
  }

  /**
   * Toggles pause when the space bar is pressed.
   */
  handleSpace() {
    if (this.ctx.state.mode === "player") {
      this.ctx.root.playback.togglePause();
    }
  }

  /**
   * Toggles Chorus
   */
  handleChorusToggle() {
    const state = this.ctx.state;
    const Forte = this.ctx.services.Forte;
    const modules = this.ctx.modules;

    if (state.mode !== "player") return;

    const pbState = Forte.getPlaybackState();

    if (!state.currentSongIsMIDI || !pbState.hasChorus) {
      modules.infoBar.showTemp(
        "CHORUS",
        "Not available for this format.",
        3000,
      );
      if (typeof modules.dialog === "function") {
        modules.dialog(
          new Html("div").classOn("temp-dialog-text").text("NOT AVAILABLE"),
          2000,
        );
      }
      return;
    }

    const isEnabled = Forte.toggleChorus();

    modules.infoBar.showChorus(isEnabled);
  }

  /**
   * Toggles Training
   */
  handleTrainingToggle() {
    const state = this.ctx.state;
    const Forte = this.ctx.services.Forte;
    const modules = this.ctx.modules;

    if (state.mode !== "player") return;

    const pbState = Forte.getPlaybackState();

    if (!state.currentSongIsMIDI || !pbState.hasTraining) {
      modules.infoBar.showTemp(
        "TRAINING",
        "Not available for this format.",
        3000,
      );
      if (typeof modules.dialog === "function") {
        modules.dialog(
          new Html("div").classOn("temp-dialog-text").text("NOT AVAILABLE"),
          2000,
        );
      }
      return;
    }

    const mode = Forte.cycleTraining();

    modules.infoBar.showTraining(
      mode.isTrainingEnabled,
      mode.isTrainingAssistEnabled,
    );
  }

  /**
   * Cycles the guide melody volume between Off, Soft, Normal, and Strong.
   */
  cycleGuideMelody() {
    const state = this.ctx.state;
    const Forte = this.ctx.services.Forte;
    const modules = this.ctx.modules;

    if (state.mode !== "player") return;

    const pbState = Forte.getPlaybackState();

    if (!pbState.hasGuideNotes) {
      modules.infoBar.showTemp(
        "MELODY",
        "Not available for this format.",
        3000,
      );
      if (typeof modules.dialog === "function") {
        modules.dialog(
          new Html("div").classOn("temp-dialog-text").text("NOT AVAILABLE"),
          2000,
        );
      }
      return;
    }

    this.currentGuideMelodyIndex =
      (this.currentGuideMelodyIndex + 1) % this.guideMelodyLevels.length;
    const level = this.guideMelodyLevels[this.currentGuideMelodyIndex];

    this.saveGuideMelodyPreference();
    Forte.setGuideTrackVolume(level.value);

    const color = this.getGuideMelodyColor();
    modules.infoBar.showMelody(level.label, level.value, color);
  }

  handleRhythmShortcut(event, direction) {
    if (event.shiftKey) {
      this.cycleDrumPreset(direction);
      return;
    }

    void this.cycleRhythm(direction);
  }

  /**
   * Cycles the live rhythm pattern while preserving the song's original drums.
   *
   * @param {"left"|"right"} direction
   */
  async cycleRhythm(direction) {
    const state = this.ctx.state;
    const Forte = this.ctx.services.Forte;
    const modules = this.ctx.modules;

    if (state.mode !== "player" || !state.currentSongIsMIDI) {
      modules.infoBar.showTemp(
        "RHYTHM",
        "Not available for this format.",
        3000,
      );
      if (typeof modules.dialog === "function") {
        modules.dialog(
          new Html("div").classOn("temp-dialog-text").text("NOT AVAILABLE"),
          2000,
        );
      }
      return {
        success: false,
        reason: "Rhythm is only available for MIDI songs.",
      };
    }

    const result = await Forte.cycleRhythm(direction);

    if (!result?.success) {
      modules.infoBar.showTemp(
        "RHYTHM",
        result?.reason || "FAILED TO SWITCH",
        3000,
      );
      return result || { success: false, reason: "Could not switch rhythm." };
    }

    this.rhythms = Forte.getRhythmList();
    this.currentRhythmIndex = result.rhythmIndex + 1;

    modules.infoBar.showRhythm(this.rhythms, this.currentRhythmIndex);

    setTimeout(() => {
      const carousel = document.querySelector(".rhythm-carousel");
      const activeRhythm = carousel?.querySelector(".rhythm-item.selected");
      if (carousel && activeRhythm) {
        activeRhythm.scrollIntoView({
          behavior: "auto",
          block: "nearest",
          inline: "center",
        });
        carousel.style.opacity = "1";
      }
    }, 50);

    return result;
  }

  /**
   * Cycles the active drum preset on the standard MIDI percussion channel.
   * Remembers the user's selection throughout the song.
   *
   * @param {string} direction - "left" to cycle to the previous preset, "right" to cycle to the next preset
   */
  cycleDrumPreset(direction) {
    const state = this.ctx.state;
    const Forte = this.ctx.services.Forte;
    const modules = this.ctx.modules;

    let numDir = direction === "left" ? -1 : 1;

    if (state.mode !== "player" || !state.currentSongIsMIDI) {
      modules.infoBar.showTemp("KIT", "Not available for this format.", 3000);
      modules.dialog(
        new Html("div").classOn("temp-dialog-text").text("NOT AVAILABLE"),
        2000,
      );
      return;
    }

    this.drums = Forte.getAvailableDrumPresets();
    if (!this.drums || this.drums.length === 0) {
      modules.infoBar.showTemp("KIT", "No drum kits available", 3000);
      return;
    }

    if (this.currentDrumPresetIndex === -1) {
      const current = Forte.getActiveDrumPreset();
      if (current) {
        const matchedIndex = this.drums.findIndex(
          (p) =>
            p.program === current.program &&
            p.bankMSB === current.bankMSB &&
            p.bankLSB === current.bankLSB,
        );
        this.currentDrumPresetIndex = matchedIndex !== -1 ? matchedIndex : 0;
      } else {
        this.currentDrumPresetIndex = 0;
      }
    }

    const nextIndex =
      (this.currentDrumPresetIndex + numDir + this.drums.length) %
      this.drums.length;
    const nextPreset = this.drums[nextIndex];

    if (Forte.switchActiveDrumPreset(nextPreset)) {
      this.currentDrumPresetIndex = nextIndex;

      modules.infoBar.showKit(this.drums, this.currentDrumPresetIndex);

      setTimeout(() => {
        const carousel = document.querySelector(".rhythm-carousel");
        const activeRhythm = carousel?.querySelector(".rhythm-item.selected");
        if (carousel && activeRhythm) {
          activeRhythm.scrollIntoView({
            behavior: "auto",
            block: "nearest",
            inline: "center",
          });
          carousel.style.opacity = "1";
        }
      }, 50);
    } else {
      modules.infoBar.showTemp("KIT", "FAILED TO SWITCH", 3000);
    }
  }

  /**
   * Processes numerical keypresses against the active code input buffer strings.
   *
   * @param {string} digit - An individual character ranging "0"-"9".
   */
  handleDigitInput(digit) {
    const state = this.ctx.state;
    const ui = this.ctx.root.ui;

    const target = state.mode === "player" ? "reservationNumber" : "songNumber";
    if (state[target].length >= 6) {
      state[target] = state[target].slice(1) + digit;
    } else {
      state[target] = state[target] + digit;
    }

    if (state.mode !== "player") {
      if (state.isNumberSfxEnabled !== false) {
        this.ctx.services.Forte.stopSfx();
        this.playNumberSfx(digit);
      }
      state.isTypingNumber = true;
      ui.updateMenuUI();
      if (state.mode === "menu" && state.numberEntryInInfoBar) {
        this._updateMenuNumberUI(false);
      }
    } else {
      this._updateReservationUI(false);
    }
  }

  /**
   * Responds to the delete backspace key deleting elements on various modes inputs buffers.
   */
  handleBackspace() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const ui = this.ctx.root.ui;
    const infoBar = this.ctx.modules.infoBar;

    if (state.isSearchOverlayVisible && !dom.searchInput.getValue()) {
      ui.toggleSearchOverlay(false);
    } else if (state.mode === "player" && state.reservationNumber) {
      state.reservationNumber = state.reservationNumber.slice(0, -1);
      if (state.reservationNumber.length === 0) {
        this._restoreInfoBar();
        this._updateReservationUI(true);
      } else {
        this._updateReservationUI(false);
      }
    } else if (state.mode === "menu" && state.songNumber) {
      state.songNumber = state.songNumber.slice(0, -1);
      if (!state.songNumber) state.isTypingNumber = false;
      ui.updateMenuUI();
      if (state.numberEntryInInfoBar) {
        if (state.songNumber) this._updateMenuNumberUI(false);
        else infoBar.showDefault();
      }
    } else if (state.mode === "yt-search" && !dom.searchInput.getValue()) {
      ui.setMode("menu");
    }
  }

  /**
   * Restores the InfoBar persistent state
   */
  _restoreInfoBar() {
    if (this.ctx.state.lastPlaybackStatus === "paused") {
      this.ctx.modules.infoBar.show(
        "PAUSED",
        "<span class='info-bar-title'>Playback is paused</span>",
      );
      this.ctx.modules.infoBar.showBar();
    } else {
      this.ctx.modules.infoBar.showDefault();
    }
  }

  /**
   * Renders the InfoBar for a numeric code currently being entered.
   *
   * @param {string} number - The song code being entered.
   * @param {boolean} isTemp - Flag indicating fading temporariness of visibility.
   * @param {string} label - The InfoBar label to display.
   */
  _updateNumberEntryUI(number, isTemp, label) {
    const state = this.ctx.state;
    const infoBar = this.ctx.modules.infoBar;

    const displayCode = number.padStart(6, "0");
    const song = findSongByCode(state.songMap, number);

    let fmtBadge = "";
    if (song) {
      const fmt = this.ctx.root.library.getFormatInfo(song);
      fmtBadge = FormatBadge.fromInfo(fmt)?.toHtml() || "";
    }

    let songInfo = song
      ? `${fmtBadge} <span class="info-bar-title">${song.title}</span><span class="info-bar-artist">- ${song.artist}</span>`
      : number.length === 6
        ? `<span style="opacity: 0.5;">No song found.</span>`
        : "";
    const content = `<span class="info-bar-code">${displayCode}</span> ${songInfo}`;

    if (isTemp) {
      infoBar.showTemp(label, content, 3000);
    } else {
      if (infoBar.isTempVisible) {
        infoBar.isTempVisible = false;
        if (infoBar.timeout) {
          clearTimeout(infoBar.timeout);
          infoBar.timeout = null;
        }
        infoBar.bar.classOff("temp-visible");
      }
      infoBar.show(label, content);
      infoBar.showBar();
    }
  }

  /**
   * Renders the Infobar state regarding live queued reservations while typing.
   *
   * @param {boolean} isTemp - Flag indicating fading temporariness of visibility.
   */
  _updateReservationUI(isTemp) {
    this._updateNumberEntryUI(
      this.ctx.state.reservationNumber,
      isTemp,
      "RESERVING",
    );
  }

  /**
   * Renders the Infobar state for song number entry in the main menu.
   *
   * @param {boolean} isTemp - Flag indicating fading temporariness of visibility.
   */
  _updateMenuNumberUI(isTemp) {
    this._updateNumberEntryUI(this.ctx.state.songNumber, isTemp, "RESERVING");
  }

  /**
   * Action executing commits to text blocks or selections, transitioning to play.
   */
  /**
   * Converts a row from the Search list into a playable song object.
   *
   * @param {Object|null} res - Local library song or YouTube search result.
   * @returns {Object|null}
   */
  _resolveSearchResultSong(res) {
    if (!res) return null;
    if (res.type === "youtube") {
      return {
        title: res.title,
        artist: res.channelTitle,
        path: `yt://${res.id}`,
        durationText: res.length?.simpleText,
        isLive: res.isLive,
      };
    }
    return { ...res };
  }

  handleEnter() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const root = this.ctx.root;

    const isInputFocused = document.activeElement === dom.searchInput.elm;
    const isSearchActive =
      state.isSearchOverlayVisible ||
      state.mode === "yt-search" ||
      isInputFocused;

    if (state.mode === "menu") {
      if (isSearchActive) {
        if (state.highlightedSearchIndex !== -1) {
          const res = root.ui.getSearchResultAt(state.highlightedSearchIndex);
          const song = this._resolveSearchResultSong(res);
          if (!song) return;

          state.songNumber = "";
          state.highlightedIndex = -1;
          state.isTypingNumber = false;
          state.highlightedSearchIndex = -1;
          dom.searchInput.elm.value = "";
          state.searchResults = [];

          root.library.cancelPendingSearch?.();
          root.ui.renderSearchResults(true);
          if (state.isSearchOverlayVisible) root.ui.toggleSearchOverlay(false);
          if (state.mode === "yt-search") root.ui.setMode("menu");

          if (
            state.isSessionActive ||
            root.retail?.authorizeAndConsume("HOST")
          ) {
            root.playback.requestSong(song);
          } else {
            root.retail?.showInsufficient("play song");
          }
        }
        return;
      }

      let song = state.songNumber
        ? findSongByCode(state.songMap, state.songNumber)
        : state.highlightedIndex >= 0
          ? state.songList[state.highlightedIndex]
          : null;

      if (song) {
        if (
          !state.isSessionActive &&
          !root.retail?.authorizeAndConsume("HOST")
        ) {
          root.retail?.showInsufficient("play song");
          return;
        }

        if (state.songNumber && state.songNumber.length > 0) {
          if (state.numberEntryInInfoBar) {
            root.ui.menuTransitionSource = state.showSongList ? "list" : "none";
          } else {
            root.ui.menuTransitionSource = "number";
          }
        } else if (state.showSongList) {
          root.ui.menuTransitionSource = "list";
        } else {
          root.ui.menuTransitionSource = "none";
        }

        state.songNumber = "";
        state.highlightedIndex = -1;
        state.isTypingNumber = false;

        root.playback.requestSong(song);

        if (state.isSessionActive) {
          root.ui.updateMenuUI();
          if (state.numberEntryInInfoBar) {
            this.ctx.modules.infoBar.showDefault();
          }
        }
      }
    } else if (state.mode === "player") {
      if (isSearchActive) {
        if (state.highlightedSearchIndex !== -1) {
          const res = root.ui.getSearchResultAt(state.highlightedSearchIndex);
          const song = this._resolveSearchResultSong(res);
          if (!song) return;

          if (
            state.isSessionActive ||
            root.retail?.authorizeAndConsume("HOST")
          ) {
            root.playback.requestSong(song);
          } else {
            root.retail?.showInsufficient("reserve song");
            return;
          }

          state.highlightedSearchIndex = -1;
          dom.searchInput.elm.value = "";
          state.searchResults = [];
          root.library.cancelPendingSearch?.();
          root.ui.renderSearchResults(true);
          root.ui.toggleSearchOverlay(false);
        }
        return;
      } else if (state.reservationNumber) {
        const song = findSongByCode(state.songMap, state.reservationNumber);
        if (song) {
          if (state.isSessionActive) {
            root.playback.requestSong(song);
          } else if (root.retail?.authorizeAndConsume("HOST")) {
            root.playback.requestSong(song);
            this._restoreInfoBar();
          } else {
            root.retail?.showInsufficient("reserve song");
            this._restoreInfoBar();
          }
        }
        state.reservationNumber = "";
      }
    } else if (
      state.mode === "yt-search" &&
      state.highlightedSearchIndex !== -1
    ) {
      const res = root.ui.getSearchResultAt(state.highlightedSearchIndex);
      const song = this._resolveSearchResultSong(res);
      if (!song) return;

      state.highlightedSearchIndex = -1;
      dom.searchInput.elm.value = "";
      state.searchResults = [];
      root.library.cancelPendingSearch?.();
      root.ui.renderSearchResults(true);

      if (state.isSessionActive || root.retail?.authorizeAndConsume("HOST")) {
        root.playback.requestSong(song);
      } else {
        root.retail?.showInsufficient("play song");
      }
    }
  }

  /**
   * Action reversing states or dropping contexts.
   */
  handleEscape() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const ui = this.ctx.root.ui;

    if (state.isTransitioning) return;

    if (state.isSearchOverlayVisible) {
      ui.toggleSearchOverlay(false);
      return;
    }

    const isInputFocused = document.activeElement === dom.searchInput.elm;

    if (isInputFocused || state.mode === "yt-search") {
      this.ctx.root.library.cancelPendingSearch?.();
      dom.searchInput.elm.blur();
      state.highlightedSearchIndex = -1;
      state.searchResults = [];
      dom.searchInput.elm.value = "";
      ui.renderSearchResults(true);
      if (state.mode === "yt-search") {
        ui.setMode("menu");
      }
      return;
    }

    if (state.mode === "menu") {
      if (state.isTypingNumber) {
        state.songNumber = "";
        state.isTypingNumber = false;
        ui.updateMenuUI();
        if (state.numberEntryInInfoBar) {
          this.ctx.modules.infoBar.showDefault();
        }
      } else if (state.showSongList) {
        state.showSongList = false;
        state.highlightedIndex = -1;
        ui.updateMenuUI();
      }
      return;
    }

    if (state.mode.startsWith("player")) {
      if (state.reservationNumber) {
        state.reservationNumber = "";
        this._restoreInfoBar();
      } else if (state.currentSongIsYouTube) {
        this.ctx.root.playback.stopPlayer();
        this.ctx.modules.bgv.start();
        this.ctx.root.playback.transitionAfterSong();
      } else {
        this.ctx.services.Forte.stopTrack();
      }
    }
  }

  /**
   * Action traversing lists vertically.
   *
   * @param {string} dir - Literal string "up" or "down".
   * @param {KeyboardEvent} e - Original keyboard event (for shift detection).
   */
  handleNav(dir, e) {
    const state = this.ctx.state;
    const dom = this.ctx.dom;

    const isInputFocused = document.activeElement === dom.searchInput.elm;
    const isSearchActive =
      state.mode === "yt-search" ||
      state.isSearchOverlayVisible ||
      isInputFocused;

    if (isSearchActive) {
      const change = dir === "down" ? 1 : -1;
      const resultCount = this.ctx.root.ui.getSearchResultCount?.() ?? 0;
      let sfxToPlay = "nav";
      if (isInputFocused) {
        if (change > 0 && resultCount > 0) {
          dom.searchInput.elm.blur();
          state.highlightedSearchIndex = 0;
        } else {
          sfxToPlay = "out_of_bounds";
        }
      } else {
        if (change < 0 && state.highlightedSearchIndex <= 0) {
          state.highlightedSearchIndex = -1;
          dom.searchInput.elm.focus();
        } else {
          const prevIdx = state.highlightedSearchIndex;
          state.highlightedSearchIndex = Math.max(
            0,
            Math.min(resultCount - 1, state.highlightedSearchIndex + change),
          );
          if (prevIdx === state.highlightedSearchIndex) {
            sfxToPlay = "out_of_bounds";
          }
        }
      }
      if (state.mode !== "player") {
        this.playNavSfx(sfxToPlay);
      }
      this.ctx.root.ui.updateSearchHighlight();
    } else if (state.mode === "menu") {
      const change = dir === "down" ? 1 : -1;
      state.songNumber = "";
      state.isTypingNumber = false;
      let idx = state.highlightedIndex + change;
      const newIdx = Math.max(0, Math.min(state.songList.length - 1, idx));
      if (newIdx === state.highlightedIndex) {
        this.playNavSfx("out_of_bounds");
      } else {
        this.playNavSfx("nav");
      }
      state.highlightedIndex = newIdx;
      this.ctx.root.ui.updateMenuUI();
      if (state.numberEntryInInfoBar) {
        this.ctx.modules.infoBar.showDefault();
      }
    } else if (state.mode === "player") {
      const isTempoChange = Boolean(e && e.shiftKey);

      if (state.currentSongIsYouTube || state.currentSongIsStandaloneVideo) {
        this.ctx.modules.infoBar.showTemp(
          isTempoChange ? "TEMPO" : "TRANSPOSE",
          "Not available for this format.",
          3000,
        );
        if (typeof this.ctx.modules.dialog === "function") {
          this.ctx.modules.dialog(
            new Html("div").classOn("temp-dialog-text").text("NOT AVAILABLE"),
            2000,
          );
        }
        return;
      }

      if (isTempoChange) {
        const change = dir === "up" ? 0.1 : -0.1;
        const cur = this.ctx.services.Forte.getPlaybackState().tempo || 1;
        const next = Math.max(
          0.5,
          Math.min(2, Number((cur + change).toFixed(1))),
        );
        this.ctx.services.Forte.setTempo(next);

        this.ctx.modules.infoBar.showTempo(next);
      } else {
        const change = dir === "up" ? 1 : -1;
        const cur = this.ctx.services.Forte.getPlaybackState().transpose || 0;
        const next = Math.max(-24, Math.min(24, cur + change));
        this.ctx.services.Forte.setTranspose(next);

        this.ctx.modules.infoBar.showTranspose(next);
      }
    }
  }

  /**
   * Action balancing channel splits in capable Multiplex tracks.
   *
   * @param {string} dir - Literal string "left" or "right".
   */
  handlePan(dir) {
    if (this.ctx.state.mode !== "player") return;
    const pb = this.ctx.services.Forte.getPlaybackState();
    if (!pb.isMultiplexed) return;

    const change = dir === "right" ? 0.2 : -0.2;
    const pan = Math.max(
      -1,
      Math.min(1, parseFloat((pb.multiplexPan + change).toFixed(1))),
    );
    this.ctx.services.Forte.setMultiplexPan(pan);

    this.ctx.modules.infoBar.showBalance(pan);
  }

  /**
   * Translates volume commands into absolute level shifts.
   *
   * @param {string} dir - Literal string "up" or "down".
   */
  handleVolume(dir) {
    const state = this.ctx.state;
    // Always start from Forte's live volume so changes in the Mixer aren't overridden
    const currentVol =
      this.ctx.services.Forte.getPlaybackState?.()?.volume ?? state.volume;

    state.volume = Math.max(
      0,
      Math.min(1, currentVol + (dir === "up" ? 0.05 : -0.05)),
    );
    this.ctx.services.Forte.setTrackVolume(state.volume);
    this.ctx.services.Forte.setMusicRecordingVolume(state.volume);

    if (this.ctx.dom.sessionRemoteVideo)
      this.ctx.dom.sessionRemoteVideo.elm.volume = state.volume;

    if (state.currentSongIsYouTube) {
      if (this.ctx.root.playback?.ytUsingApi) {
        this.ctx.root.playback.setYouTubeVolume(state.volume);
      } else {
        try {
          window.volume.setVolume(state.volume * state.windowsVolume);
        } catch (e) {}
      }
    }

    const p = Math.round(state.volume * 100);
    this.ctx.modules.infoBar.showVolume(p);
    window.config.setItem("audioConfig.mix.instrumental.volume", state.volume);
  }

  /**
   * Translates mic volume commands into live monitor level shifts.
   *
   * @param {string} dir - Literal string "up" or "down".
   */
  handleMicVolume(dir) {
    let currentVol =
      this.ctx.services.Forte.getVocalChainState().micMonitorVolume ?? 1.0;
    let newVol = Math.max(
      0,
      Math.min(2.0, currentVol + (dir === "up" ? 0.05 : -0.05)),
    );

    this.ctx.services.Forte.setMicRecordingVolume(newVol);
    this.ctx.services.Forte.setMicMonitorVolume(newVol);

    if (this._micSaveTimeout) clearTimeout(this._micSaveTimeout);
    this._micSaveTimeout = setTimeout(() => {
      window.config?.setItem("audioConfig.micMonitorVolume", newVol);
      window.config?.setItem("audioConfig.micRecordingVolume", newVol);
    }, 300);

    const p = Math.round(newVol * 100);
    this.ctx.modules.infoBar.showMicVolume(p);
  }

  /**
   * Action triggering BGV sequence cyclings or MV sync drifting.
   *
   * @param {string} key - A "[" or "]" literal character indicating direction.
   */
  handleBracket(key) {
    const state = this.ctx.state;
    const bgv = this.ctx.modules.bgv;

    if (state.currentSongIsMV) {
      state.videoSyncOffset += key === "]" ? 10 : -10;
      this.ctx.modules.infoBar.showTemp(
        "VIDEO SYNC",
        (state.videoSyncOffset > 0 ? "+" : "") + state.videoSyncOffset + " ms",
        3000,
      );
      window.config.setItem("videoConfig.syncOffset", state.videoSyncOffset);
    } else {
      bgv.cycleCategory(key === "[" ? -1 : 1);
      const cats = [
        "Off",
        "Auto",
        ...bgv.categories.map((c) => c.BGV_CATEGORY),
      ];
      const html = `<div class="bgv-carousel" style="opacity: 0; transition: opacity 0.2s ease-out;">${cats.map((c) => `<div class="bgv-item ${c === bgv.selectedCategory ? "selected" : ""}"><span>${c}</span></div>`).join("")}</div>`;

      this.ctx.modules.infoBar.showTemp("BGV", html, 3000);
      try {
        window.config.setItem(
          "videoConfig.defaultBgvCategory",
          bgv.selectedCategory,
        );
      } catch (e) {}

      setTimeout(() => {
        const carousel = document.querySelector(".bgv-carousel");
        const activeCat = carousel?.querySelector(".bgv-item.selected");
        if (carousel && activeCat) {
          activeCat.scrollIntoView({
            behavior: "auto",
            block: "nearest",
            inline: "center",
          });
          carousel.style.opacity = "1";
        }
      }, 50);
    }
  }

  /**
   * Handler bridging the user shortcut jumping into a search flow layout.
   */
  handleYKey() {
    if (this.ctx.state.isTransitioning) return;
    if (this.ctx.state.mode === "menu") this.ctx.root.ui.setMode("yt-search");
    else if (this.ctx.state.mode === "player")
      this.ctx.root.ui.toggleSearchOverlay(
        !this.ctx.state.isSearchOverlayVisible,
      );
  }
}
