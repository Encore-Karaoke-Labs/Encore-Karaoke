import CDGraphics from "cdgraphics";
import Html from "../../../libs/html.js";
import NetworkingUtility from "../../../libs/networkingUtility.js";

const SCORE_BREAKDOWN_HOLD_MS = 30000;

export default class PlaybackManager {
  /**
   * @param {Object} context - The shared context
   */
  constructor(context) {
    this.ctx = context;

    this.ytWarningTimer = null;
    this.ytAutoSkipTimer = null;

    this.ytPlayer = null;
    this.ytApiReady = false;
    this.ytApiLoading = false;
    this.ytApiLoadPromise = null;
    this.ytVideoId = null;
    this.ytPaused = false;
    this.ytUsingApi = false;
    this.ytFinishing = false;

    this.cdgRenderer = null;
    this.cdgRafId = null;
    this.currentCdgBitmap = null;
    this._cdgOffscreen = null;
    this._cdgDirty = false;
    this._cdgLogicalWidth = 0;
    this._cdgLogicalHeight = 0;
    this._cdgDpr = 0;

    this.boundTimeUpdate = null;
    this.currentMediaTime = 0;

    this.boundPlaybackUpdate = this.handlePlaybackUpdate.bind(this);
    this.boundTempoUpdate = null;
    this.boundScoreUpdate = null;
    this.boundDuetEvent = null;

    this.introCardTimer = null;
    this.introCardExitTimer = null;
    this.introArtToken = 0;

    this.scoreScreenSequence = 0;

    this.blockMediaSessionTransportActions();

    document.addEventListener(
      "Encore.Forte.Playback.Update",
      this.boundPlaybackUpdate,
    );
  }

  /**
   * Stops Bluetooth and hardware media keys from pausing or resuming the
   * individual audio elements.
   */
  blockMediaSessionTransportActions() {
    if (!("mediaSession" in navigator)) return;

    const ignore = () => {};
    const actions = [
      "play",
      "pause",
      "stop",
      "seekbackward",
      "seekforward",
      "seekto",
      "nexttrack",
      "previoustrack",
    ];

    for (const action of actions) {
      try {
        navigator.mediaSession.setActionHandler(action, ignore);
      } catch {
        // Action is not supported on this platform.
      }
    }
  }

  parseDuration(durationStr) {
    if (!durationStr) return 0;
    const parts = durationStr.split(":").map(Number);
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return 0;
  }

  truncateTitleIfNeeded(title) {
    if (!title) return title;
    const words = title.trim().split(/\s+/);
    if (words.length > 8) {
      return words.slice(0, 8).join(" ") + "...";
    }
    return title;
  }

  /**
   * Clears the intro card cover so a previous song's artwork never lingers.
   */
  resetIntroArtwork() {
    this.introArtToken++;
    const dom = this.ctx.dom;
    if (dom.introArtImage) dom.introArtImage.attr({ src: null });
    if (dom.introArt) dom.introArt.classOn("hidden");
  }

  /**
   * Loads artwork for the intro card.
   * @param {Object} song - The track being announced.
   */
  async loadIntroArtwork(song) {
    const dom = this.ctx.dom;
    if (!dom.introArt || !dom.introArtImage) return;

    const token = ++this.introArtToken;
    const title = typeof song?.title === "string" ? song.title : "";
    const artist = typeof song?.artist === "string" ? song.artist : "";
    const filePath = typeof song?.path === "string" ? song.path : "";

    if ((!title && !filePath) || !window.karaoke?.getAlbumArt) {
      this.resetIntroArtwork();
      return;
    }

    try {
      const result = await window.karaoke.getAlbumArt({
        title,
        artist,
        filePath,
      });
      if (token !== this.introArtToken) return;
      if (!result?.found || !result.imageUrl) return;

      dom.introArtImage.attr({ src: result.imageUrl });
      dom.introArt.classOff("hidden");
    } catch {
      // Album art is optional.
    }
  }

  scheduleYoutubeSkip(seconds) {
    this.clearYoutubeTimers();

    const totalMs = (seconds + 5) * 1000;
    const warningDuration = 10 * 1000;
    const warnAt = Math.max(0, totalMs - warningDuration);

    console.log(
      `[Encore] Scheduling YT Skip in ${totalMs / 1000}s (Warn at ${warnAt / 1000}s)`,
    );

    this.ytWarningTimer = setTimeout(() => {
      this.ctx.state.isYtSkipWarningActive = true;
      this.ctx.modules.infoBar.showTemp(
        "AUTO SKIP",
        "Song ending in 10s. Press <span class='key-badge'>UP</span> to extend (+30s).",
        10000,
      );
    }, warnAt);

    this.ytAutoSkipTimer = setTimeout(() => {
      this.finishYoutubeTrack("Auto-skipping YouTube track.");
    }, totalMs);
  }

  /**
   * Ends the current YouTube track and advances to the next one.
   */
  finishYoutubeTrack(reason) {
    if (!this.ctx.state.currentSongIsYouTube || this.ytFinishing) return;

    this.ytFinishing = true;
    this.clearYoutubeTimers();
    console.log(`[Encore] ${reason}`);
    this.stopPlayer();
    this.ctx.modules.bgv.start();
    this.transitionAfterSong();
    this.ytFinishing = false;
  }

  /**
   * Handles the iFrame API's ENDED state.
   */
  handleYoutubeEnded() {
    if (!this.ytUsingApi) return;
    this.finishYoutubeTrack("YouTube track ended.");
  }

  extendYoutubeSkip() {
    if (!this.ctx.state.isYtSkipWarningActive) return;

    this.clearYoutubeTimers();
    this.ctx.state.isYtSkipWarningActive = false;
    this.scheduleYoutubeSkip(35);
    this.ctx.modules.infoBar.showTemp(
      "EXTENDED",
      "Time extended by 30 seconds.",
      3000,
    );
  }

  clearYoutubeTimers() {
    if (this.ytAutoSkipTimer) clearTimeout(this.ytAutoSkipTimer);
    if (this.ytWarningTimer) clearTimeout(this.ytWarningTimer);
    this.ytAutoSkipTimer = null;
    this.ytWarningTimer = null;
    this.ctx.state.isYtSkipWarningActive = false;
  }

  /**
   * Dynamically loads the official YouTube iFrame API script.
   */
  loadYouTubeApi() {
    if (this.ytApiLoadPromise) return this.ytApiLoadPromise;
    if (window.YT && window.YT.Player) {
      this.ytApiReady = true;
      return Promise.resolve();
    }

    this.ytApiLoadPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("YouTube iframe API timeout"));
      }, 10000);

      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timeout);
        this.ytApiReady = true;
        this.ytApiLoading = false;
        resolve();
      };

      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      tag.async = true;
      tag.onerror = () => {
        clearTimeout(timeout);
        this.ytApiLoading = false;
        reject(new Error("Failed to load YouTube iframe API"));
      };
      document.head.appendChild(tag);
      this.ytApiLoading = true;
    });

    return this.ytApiLoadPromise;
  }

  /**
   * Rebuilds the YouTube iframe inside its container.
   */
  resetYouTubeIframe() {
    const dom = this.ctx.dom;
    if (!dom.ytContainer) return null;

    this.destroyYouTubePlayer();
    dom.ytContainer.elm.querySelectorAll("iframe").forEach((el) => el.remove());
    dom.ytIframe = new Html("iframe").appendTo(dom.ytContainer);
    return dom.ytIframe;
  }

  /**
   * Attempts to play a YouTube video using the official iFrame API.
   */
  async startYouTubeApiPlayer(videoId, autoplay) {
    const dom = this.ctx.dom;

    try {
      await this.loadYouTubeApi();
    } catch (e) {
      console.error("[YouTube] API load failed:", e);
      return false;
    }

    if (!window.YT || !window.YT.Player) return false;

    this.resetYouTubeIframe();
    dom.ytIframe.attr({
      src: `https://www.youtube.com/embed/${videoId}?enablejsapi=1&autoplay=${
        autoplay ? 1 : 0
      }&cc_load_policy=0&rel=0`,
      allow:
        "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
    });

    return new Promise((resolve) => {
      let watchdog = null;
      let poller = null;
      let readyTimeout = null;
      let settled = false;

      const clearTimers = () => {
        if (watchdog) clearTimeout(watchdog);
        if (poller) clearInterval(poller);
        if (readyTimeout) clearTimeout(readyTimeout);
        watchdog = null;
        poller = null;
        readyTimeout = null;
      };

      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimers();
        if (!ok) {
          try {
            player.destroy();
          } catch (e) {}
          this.ytPlayer = null;
        }
        resolve(ok);
      };

      const player = new window.YT.Player(dom.ytIframe.elm, {
        events: {
          onReady: () => {
            if (settled) return;
            this.ytPlayer = player;
            this.ytPaused = !autoplay;
            this.setYouTubeVolume(this.ctx.state.volume);
            this.disableYouTubeCaptions(player);

            if (!autoplay) {
              finish(true);
              return;
            }

            watchdog = setTimeout(() => {
              try {
                const state = player.getPlayerState?.();
                const loaded = player.getVideoLoadedFraction?.() ?? 0;
                if ((state === -1 || state === 0) && loaded === 0) {
                  console.warn("[YouTube] Video unavailable, falling back.");
                  finish(false);
                } else {
                  finish(true);
                }
              } catch (e) {
                finish(false);
              }
            }, 6000);

            poller = setInterval(() => {
              try {
                const state = player.getPlayerState?.();
                if (state === 1 || state === 2 || state === 3) {
                  finish(true);
                }
              } catch (e) {
                finish(false);
              }
            }, 500);
          },
          onStateChange: (e) => {
            if (
              this.ytPlayer !== player ||
              !this.ctx.state.currentSongIsYouTube
            ) {
              return;
            }

            const playerState = window.YT?.PlayerState;
            const ended = playerState
              ? e.data === playerState.ENDED
              : e.data === 0;

            if (ended) this.handleYoutubeEnded();
          },
          onError: (e) => {
            console.error("[YouTube] Player error:", e.data);
            finish(false);
          },
        },
      });

      readyTimeout = setTimeout(() => {
        finish(false);
      }, 8000);
    });
  }

  /**
   * Turns off captions on the official API player.
   */
  disableYouTubeCaptions(player = this.ytPlayer) {
    if (!player) return;
    try {
      player.setOption?.("captions", "track", {});
    } catch (e) {}
    try {
      player.unloadModule?.("captions");
    } catch (e) {}
  }

  /**
   * Sets volume on the active YouTube API player (0-1).
   */
  setYouTubeVolume(vol) {
    if (!this.ytPlayer) return;
    try {
      this.ytPlayer.setVolume(Math.round(Math.max(0, Math.min(1, vol)) * 100));
    } catch (e) {}
  }

  /**
   * Toggles play/pause on the active YouTube API player.
   */
  toggleYouTubePause() {
    if (!this.ytPlayer) return;
    try {
      if (this.ytPaused) {
        this.ytPlayer.playVideo();
        this.ytPaused = false;
      } else {
        this.ytPlayer.pauseVideo();
        this.ytPaused = true;
      }
    } catch (e) {}
  }

  /**
   * Destroys the YouTube API player and clears related state.
   */
  destroyYouTubePlayer() {
    if (this.ytPlayer) {
      try {
        this.ytPlayer.destroy();
      } catch (e) {}
      this.ytPlayer = null;
    }
    this.ytUsingApi = false;
    this.ytPaused = false;
  }

  /**
   * Falls back to the legacy cross-origin embed for videos that
   * cannot be controlled via the official iFrame API.
   */
  ytFallback(videoId) {
    const dom = this.ctx.dom;
    this.resetYouTubeIframe();
    dom.ytIframe.attr({
      src: `https://cdpn.io/pen/debug/oNPzxKo?v=${videoId}&autoplay=1&cc_load_policy=3`,
      allow:
        "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
    });
    this.ytPlayer = null;
    this.ytUsingApi = false;
    this.ytPaused = false;
  }

  /**
   * Samples four corners of the CD+G frame buffer to identify and remove the background color.
   *
   * @param {ImageData} imageData - Raw pixel buffer from cdgraphics.
   * @returns {ImageData} - The modified ImageData with alpha transparency applied.
   */
  processCdgTransparency(imageData) {
    if (!imageData || !imageData.data) return imageData;

    const data = imageData.data;
    const width = imageData.width;
    const height = imageData.height;

    if (data.length < 16) return imageData;

    const corners = [
      0, // Top-Left (0, 0)
      (width - 1) * 4, // Top-Right (width-1, 0)
      (height - 1) * width * 4, // Bottom-Left (0, height-1)
      ((height - 1) * width + (width - 1)) * 4, // Bottom-Right (width-1, height-1)
    ];

    const bgR = data[corners[0]];
    const bgG = data[corners[0] + 1];
    const bgB = data[corners[0] + 2];

    let matchCount = 0;
    for (const idx of corners) {
      if (data[idx] === bgR && data[idx + 1] === bgG && data[idx + 2] === bgB) {
        matchCount++;
      }
    }

    if (matchCount < 2) return imageData;

    // Set alpha = 0 for all exact matching background pixels
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === bgR && data[i + 1] === bgG && data[i + 2] === bgB) {
        data[i + 3] = 0; // Transparent
      }
    }

    return imageData;
  }

  /**
   * Play or reserve song.
   *
   * @param {Object} song - The song metadata to play or reserve.
   * @param {Object} [options]
   * @param {boolean} [options.notify=true] - Show the RESERVED toast when the
   *   song is queued instead of started.
   * @returns {"playing"|"queued"|"reserved"|null} How the request was handled.
   */
  requestSong(song, { notify = true } = {}) {
    if (!song) return null;

    const state = this.ctx.state;
    const root = this.ctx.root;

    root.musicBox?.stop();

    if (state.isSessionActive) {
      root.sessions.reserveSongInSession(song);
      return "reserved";
    }

    if (state.mode === "menu" || state.mode === "yt-search") {
      this.startPlayer(song);
      return "playing";
    }

    state.reservationQueue.push(song);
    if (notify) root.sessions.showReservationNotification(song);
    return "queued";
  }

  /**
   * Begins loading and processing of a track object, transitioning into playback mode.
   *
   * @param {Object} song - The target metadata object describing the media track.
   */
  async startPlayer(song) {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const modules = this.ctx.modules;
    const root = this.ctx.root;
    const Forte = this.ctx.services.Forte;

    if (state.isDriveDisconnected) return;

    if (!song || !song.path || typeof song.path !== "string") {
      console.error(
        "[PlaybackManager] Cannot start playback: Invalid song path",
        song,
      );
      state.isTransitioning = false;
      this.ctx.modules.infoBar?.showTemp(
        "ERROR",
        "Invalid song selected.",
        3000,
      );
      return;
    }

    if (!state.isSessionActive) {
      const startedFromMenu =
        state.mode === "menu" || state.mode === "yt-search";
      state.songsPlayedInSession = startedFromMenu
        ? 1
        : (Number(state.songsPlayedInSession) || 0) + 1;
      root.ui?.updateQueueFooter?.();
    }

    state.currentSong = song;
    state.isTransitioning = true;
    modules.recorder.setSongInfo(song);
    if (root.games) root.games.broadcastPlaybackState("playing", song);
    this.cleanupPlayerEvents();

    window.obs?.triggerState?.("singing");
    root.syncSetlistOverlay?.();

    if (!song.path.startsWith("yt://")) {
      try {
        const testUrl = await NetworkingUtility.getFileLink(song.path);
        const checkRes = await fetch(testUrl.href, { method: "HEAD" });
        if (!checkRes.ok && checkRes.status !== 405) {
          throw new Error(`Storage file unreadable: HTTP ${checkRes.status}`);
        }
      } catch (err) {
        console.error(
          "[PlaybackManager] Drive disconnected during track load:",
          err,
        );
        state.currentSong = null;
        root.syncSetlistOverlay?.();
        state.isTransitioning = false;
        modules.driveRecovery?.handleDriveDisconnected();
        return;
      }
    }

    if (root.lyrics) root.lyrics.reset();
    if (root.input) root.input.currentDrumPresetIndex = -1;
    if (root.input) root.input.currentRhythmIndex = -1;
    if (root.input && !root.input.persistGuideMelody) {
      root.input.currentGuideMelodyIndex = 2;
    }

    if (this.introCardTimer) clearTimeout(this.introCardTimer);
    if (this.introCardExitTimer) clearTimeout(this.introCardExitTimer);
    this.introCardTimer = null;
    this.introCardExitTimer = null;

    dom.countdownDisplay.classOff("visible").text("");
    modules.scoreHud.hide();
    dom.introCard.classOff("visible");
    dom.introMeta.clear();
    this.resetIntroArtwork();
    dom.interludeOverlay.classOff("visible");
    if (dom.interludeImage) dom.interludeImage.classOff("visible");
    state.isInterludeActive = false;
    dom.formatIndicator.styleJs({ opacity: "0" });

    state.currentSongIsMultiplexed = false;
    state.isDuet = false;

    this.boundDuetEvent = () => {
      state.isDuet = true;
      if (root.lyrics) root.lyrics.requestCanvasCacheUpdate = true;
    };
    document.addEventListener(
      "Encore.Forte.Playback.DuetDetected",
      this.boundDuetEvent,
    );

    state.currentSong = song;
    state.currentSongIsYouTube = song.path.startsWith("yt://");
    state.currentSongIsMV = !!song.videoPath;
    state.currentSongIsStandaloneVideo =
      state.currentSongIsMV && song.path === song.videoPath;
    state.reservationNumber = "";

    this.ctx.root.syncSetlistOverlay?.();

    root.ui.setMode("player");
    if (state.currentSongIsYouTube) {
      this.ctx.wrapper.classOn("mode-player-youtube");
    }

    if (song.cdgPath) {
      this.ctx.wrapper.classOn("mode-player-cdg");
    }

    const isMidi =
      song.type === "mid" ||
      song.type === "kar" ||
      song.path.toLowerCase().endsWith(".mid") ||
      song.path.toLowerCase().endsWith(".kar") ||
      song.path.toLowerCase().endsWith(".rmi");
    const hasLyrics = Boolean(song.lrcPath || isMidi || song.midiGuidePath);

    if (!hasLyrics && !state.currentSongIsYouTube && !song.cdgPath) {
      this.ctx.wrapper.classOn("mode-player-no-lyrics");
      dom.lyricsCanvas.classOn("hidden");
    } else {
      this.ctx.wrapper.classOff("mode-player-no-lyrics");
      if (!state.currentSongIsYouTube) {
        dom.lyricsCanvas.classOff("hidden");
      }
    }

    if (!state.isSessionActive) {
      window.desktopIntegration.ipc.send("setRPC", {
        details: song.title,
        state: song.artist,
      });
    } else if (
      root.sessions &&
      typeof root.sessions.updateDiscordSessionRPC === "function"
    ) {
      root.sessions.updateDiscordSessionRPC();
    }

    if (root.network) {
      root.network.broadcastRemoteData({
        type: "now_playing",
        song: {
          ...song,
          isYouTube: state.currentSongIsYouTube,
          isMV: state.currentSongIsMV,
        },
      });
    }

    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist,
      });
    }

    if (state.currentSongIsYouTube) {
      Forte.stopTrack();
      Forte.togglePianoRollVisibility(false);

      modules.bgv.stop();
      dom.bgvContainer.classOn("hidden");
      dom.ytContainer.classOff("hidden");

      const videoId = song.path.substring(5);
      this.ytVideoId = videoId;

      let apiOk = false;
      try {
        apiOk = await this.startYouTubeApiPlayer(videoId, true);
      } catch (e) {
        console.error("[YouTube] API player setup threw:", e);
      }

      if (apiOk) {
        this.ytUsingApi = true;
        this.setYouTubeVolume(state.volume);
      } else {
        this.ytUsingApi = false;
        this.ytFallback(videoId);
        try {
          state.windowsVolume = await window.volume.getVolume();
        } catch (e) {}
        try {
          window.volume.setVolume(state.volume * state.windowsVolume);
        } catch (e) {}
      }

      if (!song.isLive && !apiOk) {
        const fallbackSeconds = this.parseDuration(song.durationText);
        if (fallbackSeconds > 0) this.scheduleYoutubeSkip(fallbackSeconds);
      }

      dom.lyricsCanvas.classOn("hidden");
      if (this.ctx.config.displayFormatIndicator !== false) {
        dom.formatIndicator.styleJs({
          backgroundImage: 'url("/assets/img/icons/yt.png")',
          opacity: "1",
        });
      }
      state.isTransitioning = false;
    } else {
      this.mvPlayer = null;
      dom.lyricsCanvas.styleJs({ opacity: "0" }).classOff("hidden");

      const isStandaloneMV =
        state.currentSongIsMV && song.path === song.videoPath;

      if (state.currentSongIsMV) {
        const videoUrl = await NetworkingUtility.getFileLink(song.videoPath);
        this.mvPlayer = await modules.bgv.playSingleVideo(
          videoUrl.href,
          !isStandaloneMV,
        );

        await Forte.registerPlaybackMediaElement?.(this.mvPlayer);

        this.mvPlayer.onerror = (e) => {
          if (
            !state.currentSongIsYouTube &&
            !this.ctx.state.isDriveDisconnected
          ) {
            console.error("[PlaybackManager] Video stream failed mid-song:", e);
            modules.driveRecovery?.handleDriveDisconnected();
          }
        };
      }

      dom.bgvContainer.classOff("hidden");
      dom.ytContainer.classOn("hidden");
      dom.ytIframe.attr({ src: "" });

      let chorusUrl = null;
      if (song.chorusPath) {
        chorusUrl = (await NetworkingUtility.getFileLink(song.chorusPath)).href;
      }

      let trainingUrl = null;
      if (song.trainingPath) {
        trainingUrl = (await NetworkingUtility.getFileLink(song.trainingPath))
          .href;
      }

      let midiGuideUrl = null;
      if (song.midiGuidePath) {
        midiGuideUrl = (await NetworkingUtility.getFileLink(song.midiGuidePath))
          .href;
      }

      if (isStandaloneMV && this.mvPlayer) {
        await Forte.loadTrack(this.mvPlayer, chorusUrl, midiGuideUrl, {
          trainingUrl,
        });
      } else {
        const trackUrl = await NetworkingUtility.getFileLink(song.path);
        await Forte.loadTrack(trackUrl.href, chorusUrl, midiGuideUrl, {
          trainingUrl,
        });
      }

      const pbState = Forte.getPlaybackState();
      state.currentSongIsMultiplexed = pbState.isMultiplexed;
      state.currentSongIsMIDI = pbState.isMidi;

      if (
        pbState.hasGuideNotes &&
        root.input &&
        root.input.persistGuideMelody
      ) {
        const guideLevel =
          root.input.guideMelodyLevels?.[root.input.currentGuideMelodyIndex];
        if (guideLevel) Forte.setGuideTrackVolume(guideLevel.value);
      }

      Forte.togglePianoRollVisibility(false);

      let icon = pbState.hasTraining
        ? "trn.png"
        : pbState.hasChorus
          ? "chr.png"
          : state.currentSongIsMultiplexed
            ? "mp.png"
            : pbState.isMidi
              ? "midi.png"
              : state.currentSongIsMV
                ? "mtv.png"
                : "rs.png";

      if (this.ctx.config.displayFormatIndicator !== false) {
        dom.formatIndicator.styleJs({
          backgroundImage: `url("/assets/img/icons/${icon}")`,
          opacity: "1",
        });
      }

      if (!state.currentSongIsYouTube) {
        const isScoringActive =
          this.ctx.config.audioConfig?.enableScoring !== false ||
          state.isSessionActive;
        const isHudVisible = state.isScoreHudEnabled ?? true;

        if (isScoringActive && isHudVisible) {
          modules.scoreHud.show(0);
        }
      }

      dom.introTitle.text(this.truncateTitleIfNeeded(song.title));

      if (dom.introArtist) {
        dom.introArtist.clear();

        const singer = song.artist || song.singer || "Unknown Artist";
        const composer = song.composer || song.music;
        const lyricist = song.lyricist || song.lyrics;

        const artistRow = new Html("div")
          .classOn("intro-meta-row")
          .appendTo(dom.introArtist);

        new Html("span")
          .classOn("intro-meta-label")
          .text("ARTIST:")
          .appendTo(artistRow);

        new Html("span")
          .classOn("intro-meta-value")
          .text(singer)
          .appendTo(artistRow);

        if (composer && composer !== singer) {
          const compRow = new Html("div")
            .classOn("intro-meta-row")
            .appendTo(dom.introArtist);
          new Html("span")
            .classOn("intro-meta-label")
            .text("MUSIC:")
            .appendTo(compRow);
          new Html("span")
            .classOn("intro-meta-value")
            .text(composer)
            .appendTo(compRow);
        }

        if (lyricist && lyricist !== singer) {
          const lyrRow = new Html("div")
            .classOn("intro-meta-row")
            .appendTo(dom.introArtist);
          new Html("span")
            .classOn("intro-meta-label")
            .text("LYRICS:")
            .appendTo(lyrRow);
          new Html("span")
            .classOn("intro-meta-value")
            .text(lyricist)
            .appendTo(lyrRow);
        }
      }

      const introArtPromise = this.loadIntroArtwork(song);

      state.currentBpm = pbState.midiInfo
        ? pbState.midiInfo.initialBpm || 120
        : 120;
      const initialBpm = Math.round(state.currentBpm);
      const songKey = song.key || pbState.midiInfo?.key || "C";
      state.currentSongKey = songKey;

      if (dom.introBpmBadge)
        dom.introBpmBadge.text(`${initialBpm} BPM`).classOff("hidden");
      if (dom.introKeyBadge) dom.introKeyBadge.text(songKey).classOff("hidden");

      document.dispatchEvent(
        new CustomEvent("Encore.Playback.TrackInfo", {
          detail: { bpm: initialBpm, key: songKey },
        }),
      );

      dom.lyricsCanvas.styleJs({ opacity: "0" });

      this.boundTempoUpdate = (e) => {
        state.currentBpm = e.detail.bpm;
      };
      document.addEventListener(
        "Encore.Forte.Playback.TempoEvent",
        this.boundTempoUpdate,
      );

      this.boundTimeUpdate = (e) => {
        this.currentMediaTime = e.detail.currentTime;
      };
      document.addEventListener(
        "Encore.Forte.Playback.TimeUpdate",
        this.boundTimeUpdate,
      );

      try {
        if (root.lyrics) {
          await root.lyrics.setupLyrics(song, pbState);
          root.lyrics.setupTimeUpdate(this.mvPlayer);
        }
      } catch (err) {
        console.error("[PlaybackManager] Failed to prepare lyrics:", err);
      } finally {
        await Promise.race([
          introArtPromise,
          new Promise((resolve) => setTimeout(resolve, 250)),
        ]);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        dom.introCard.classOff("exiting").classOn("visible");
      }

      if (song.cdgPath) {
        try {
          const cdgUrl = await NetworkingUtility.getFileLink(song.cdgPath);
          const cdgRes = await fetch(cdgUrl.href);
          const cdgBuffer = await cdgRes.arrayBuffer();

          this.cdgRenderer = new CDGraphics(cdgBuffer);

          const renderCdg = () => {
            if (!this.cdgRenderer) return;
            this.cdgRafId = requestAnimationFrame(renderCdg);

            const time = this.currentMediaTime || 0;
            const frame = this.cdgRenderer.render(time);

            if (frame.isChanged) {
              this.processCdgTransparency(frame.imageData);

              // Reuse a single offscreen 300x216 canvas for the whole track
              if (!this._cdgOffscreen) {
                this._cdgOffscreen = document.createElement("canvas");
                this._cdgOffscreen.width = 300;
                this._cdgOffscreen.height = 216;
              }
              const offCtx = this._cdgOffscreen.getContext("2d");
              offCtx.putImageData(frame.imageData, 0, 0);

              this.currentCdgBitmap = this._cdgOffscreen;
              this._cdgDirty = true;
            }

            const canvas = modules.bgv.getCustomCanvas();
            const ctx = modules.bgv.getCustomContext();
            if (!canvas || !ctx) return;
            if (!this.currentCdgBitmap) return;

            const dpr = window.devicePixelRatio || 1;
            const logicalWidth = canvas.width / dpr;
            const logicalHeight = canvas.height / dpr;
            const sizeChanged =
              this._cdgLogicalWidth !== logicalWidth ||
              this._cdgLogicalHeight !== logicalHeight ||
              this._cdgDpr !== dpr;

            if (!this._cdgDirty && !sizeChanged) return;

            this._cdgLogicalWidth = logicalWidth;
            this._cdgLogicalHeight = logicalHeight;
            this._cdgDpr = dpr;
            this._cdgDirty = false;

            ctx.clearRect(0, 0, logicalWidth, logicalHeight);
            ctx.imageSmoothingEnabled = false;

            ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
            ctx.fillRect(0, 0, logicalWidth, logicalHeight);

            const scale = Math.min(
              logicalWidth / this.currentCdgBitmap.width,
              logicalHeight / this.currentCdgBitmap.height,
            );

            const w = this.currentCdgBitmap.width * scale;
            const h = this.currentCdgBitmap.height * scale;

            const x = (logicalWidth - w) / 2;
            const y = (logicalHeight - h) / 2;

            ctx.drawImage(this.currentCdgBitmap, x, y, w, h);
          };
          this.cdgRafId = requestAnimationFrame(renderCdg);
        } catch (e) {
          console.error("[Encore] Failed to initialize CDG track:", e);
        }
      }

      if (
        !state.currentSongIsYouTube &&
        (this.ctx.config.audioConfig?.enableScoring !== false ||
          state.isSessionActive)
      ) {
        this.boundScoreUpdate = (e) => {
          if (state.isScoreHudEnabled ?? true) {
            modules.scoreHud.show(e.detail.finalScore);
          }
        };
        document.addEventListener(
          "Encore.Forte.Scoring.Update",
          this.boundScoreUpdate,
        );
      }

      this.introCardTimer = setTimeout(() => {
        if (state.mode !== "player") {
          state.isTransitioning = false;
          state.pendingLyricCustomizerOpen = false;
          return;
        }

        dom.introCard.classOff("visible").classOn("exiting");

        this.introCardExitTimer = setTimeout(() => {
          this.introCardExitTimer = null;

          if (state.mode !== "player") {
            state.isTransitioning = false;
            state.pendingLyricCustomizerOpen = false;
            return;
          }

          dom.introCard.classOff("exiting");
          dom.lyricsCanvas.styleJs({ opacity: "1" });

          if (this.mvPlayer && !isStandaloneMV) {
            this.mvPlayer.play().catch(console.error);
          }
          Forte.playTrack();
          state.isTransitioning = false;

          if (state.pendingLyricCustomizerOpen) {
            state.pendingLyricCustomizerOpen = false;
            root.ui.toggleLyricCustomizer(true);
          }

          setTimeout(() => {
            if (state.scoreSkipped) state.scoreSkipped = false;
          }, 5000);
        }, 700);
      }, 2200);
    }
  }

  togglePause() {
    const state = this.ctx.state;
    const Forte = this.ctx.services.Forte;
    const modules = this.ctx.modules;

    if (state.mode !== "player" || state.isTransitioning) return;

    if (state.currentSongIsYouTube) {
      if (this.ytUsingApi && this.ytPlayer) {
        this.toggleYouTubePause();
        return;
      }
      modules.infoBar.showTemp(
        "PAUSE",
        "Cannot pause on this YouTube track.",
        3000,
      );
      return;
    }

    const pbState = Forte.getPlaybackState();

    if (pbState.status === "playing") {
      Forte.pauseTrack();

      if (state.currentSongIsMV && this.mvPlayer) {
        this.mvPlayer.pause();
      }

      modules.infoBar.show(
        "PAUSED",
        "<span class='info-bar-title'>Playback is paused</span>",
      );
      modules.infoBar.showBar();
    } else if (pbState.status === "paused") {
      if (state.currentSongIsMV && this.mvPlayer) {
        this.mvPlayer.play();
      }

      Forte.playTrack();

      const input = this.ctx.root.input;
      if (input && input.persistGuideMelody && pbState.hasGuideNotes) {
        const level = input.guideMelodyLevels?.[input.currentGuideMelodyIndex];
        if (level) {
          Forte.setGuideTrackVolume(level.value);
        }
      }

      modules.infoBar.showDefault();
    }
  }

  stopPlayer() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const modules = this.ctx.modules;

    modules.infoBar?.stopCycle?.();
    state.currentSong = null;
    this.ctx.root.syncSetlistOverlay?.();

    this.ctx.wrapper.classOff("mode-player-cdg");
    this.ctx.wrapper.classOff("mode-player-youtube");
    this.ctx.wrapper.classOff("mode-player-no-lyrics");

    if (this.ctx.root.games)
      this.ctx.root.games.broadcastPlaybackState("stopped", null);
    if (this.ctx.state.isLyricCustomizerVisible) {
      this.ctx.root.ui.toggleLyricCustomizer(false);
    }
    if (this.introCardTimer) clearTimeout(this.introCardTimer);
    if (this.introCardExitTimer) clearTimeout(this.introCardExitTimer);
    this.introCardTimer = null;
    this.introCardExitTimer = null;
    dom.introCard.classOff("visible").classOff("exiting");
    dom.ytContainer.classOn("hidden");
    dom.ytIframe.attr({ src: "" });
    this.destroyYouTubePlayer();
    this.clearYoutubeTimers();
    if (this.cdgRafId) {
      cancelAnimationFrame(this.cdgRafId);
      this.cdgRafId = null;
    }
    this.cdgRenderer = null;
    this.currentCdgBitmap = null;
    this._cdgOffscreen = null;
    this._cdgDirty = false;
    this._cdgLogicalWidth = 0;
    this._cdgLogicalHeight = 0;
    this._cdgDpr = 0;
    this.ctx.modules.bgv.clearCustomGraphics();
    dom.bgvContainer.classOff("hidden");
    this.ctx.services.Forte.stopTrack();
    this.cleanupPlayerEvents();
    dom.countdownDisplay.classOff("visible").text("");
    dom.formatIndicator.styleJs({ opacity: "0" });

    state.isInterludeActive = false;
    if (dom.interludeOverlay) dom.interludeOverlay.classOff("visible");
    if (dom.interludeImage) dom.interludeImage.classOff("visible");
    if (dom.lyricsCanvas)
      dom.lyricsCanvas.styleJs({ opacity: "1", pointerEvents: "all" });
    if (this.ctx.root.lyrics) this.ctx.root.lyrics.reset();

    if (state.currentSongIsYouTube && !this.ytUsingApi) {
      try {
        window.volume.setVolume(state.windowsVolume);
      } catch (e) {}
    }

    state.currentSongIsMV = false;
    state.currentSongIsYouTube = false;
    state.currentSongIsMultiplexed = false;
    state.currentSongIsStandaloneVideo = false;
    this.ytUsingApi = false;
    this.ytPaused = false;
    this.ytVideoId = null;
    state.currentSong = null;
    this.ctx.root.syncSetlistOverlay?.();

    state.pendingLyricCustomizerOpen = false;
    if (this.ctx.state.isLyricCustomizerVisible) {
      this.ctx.root.ui.toggleLyricCustomizer(false);
    }

    if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
  }

  /**
   * Stops the local track.
   */
  endSessionPerformance() {
    const state = this.ctx.state;

    state.suppressScoreScreen = true;
    this.stopPlayer();
    state.suppressScoreScreen = false;

    this.dismissScoreScreen();
  }

  /**
   * Closes the post-song score screen if it is currently waiting to finish.
   */
  dismissScoreScreen() {
    const state = this.ctx.state;
    if (!state.isScoreScreenActive || !state.scoreSkipResolver) return;

    this.ctx.services.Forte.stopSfx();
    this.ctx.modules.bgm?.stop();
    state.scoreSkipped = true;
    state.scoreSkipResolver();
  }

  cleanupPlayerEvents() {
    if (this.ctx.root.lyrics) this.ctx.root.lyrics.cleanupEvents();

    if (this.boundScoreUpdate)
      document.removeEventListener(
        "Encore.Forte.Scoring.Update",
        this.boundScoreUpdate,
      );
    if (this.boundTempoUpdate)
      document.removeEventListener(
        "Encore.Forte.Playback.TempoEvent",
        this.boundTempoUpdate,
      );
    if (this.boundDuetEvent)
      document.removeEventListener(
        "Encore.Forte.Playback.DuetDetected",
        this.boundDuetEvent,
      );

    if (this.boundTimeUpdate)
      document.removeEventListener(
        "Encore.Forte.Playback.TimeUpdate",
        this.boundTimeUpdate,
      );

    this.boundScoreUpdate = null;
    this.boundTempoUpdate = null;
    this.boundDuetEvent = null;
    this.boundTimeUpdate = null;
    this.currentMediaTime = 0;
  }

  async handlePlaybackUpdate(e) {
    const { status } = e.detail || {};
    const state = this.ctx.state;

    if (
      state.mode.startsWith("player") &&
      (state.lastPlaybackStatus === "playing" ||
        state.lastPlaybackStatus === "paused") &&
      status === "stopped"
    ) {
      if (state.isTransitioning) return;
      state.isTransitioning = true;
      this.ctx.services.Forte.togglePianoRollVisibility(false);

      const suppressScore = Boolean(state.suppressScoreScreen);
      state.suppressScoreScreen = false;

      const wasLocalAudio = !state.currentSongIsYouTube;
      const wasMV = state.currentSongIsMV;
      this.ctx.modules.scoreHud.hide();

      if (wasMV) await this.ctx.modules.bgv.resumePlaylist();
      this.stopPlayer();

      if (wasLocalAudio) {
        const isScoringEnabled =
          this.ctx.config.audioConfig?.enableScoring !== false ||
          state.isSessionActive;

        if (isScoringEnabled && !suppressScore) {
          const finalScore = this.ctx.services.Forte.getPlaybackState().score;

          if (
            state.isSessionActive &&
            this.ctx.services.SessionsSvc.state.mode === "performance" &&
            this.ctx.services.SessionsSvc.state.singerId ===
              this.ctx.services.SessionsSvc.peer.id
          ) {
            const songTitle =
              this.ctx.services.SessionsSvc.state.nowPlaying?.title ||
              "Unknown Song";
            state.currentScoreEntryId =
              this.ctx.services.SessionsSvc.submitScore(
                finalScore.finalScore,
                songTitle,
                finalScore.details,
              );
          }

          await this.showPostSongScreen(finalScore);
        }
        state.currentScoreEntryId = null;
      }

      const recorder = this.ctx.modules.recorder;
      if (recorder.isRecording && !recorder.isSessionRecording) {
        recorder.stop();
        recorder.clearSongInfo();
      }

      if (suppressScore) {
        state.isTransitioning = false;
      } else {
        this.transitionAfterSong();
      }
    }
    state.lastPlaybackStatus = status;
  }

  transitionAfterSong() {
    const state = this.ctx.state;
    const root = this.ctx.root;

    if (state.isSessionActive) {
      if (
        this.ctx.services.SessionsSvc.state.mode === "performance" &&
        this.ctx.services.SessionsSvc.state.singerId ===
          this.ctx.services.SessionsSvc.peer.id
      ) {
        this.ctx.modules.recorder.stopSessionAudioStream();
        if (this.ctx.services.SessionsSvc.isHost) {
          this.ctx.services.SessionsSvc.advanceQueue();
        } else {
          const hostConn = this.ctx.services.SessionsSvc.connections.get(
            this.ctx.services.SessionsSvc.roomId,
          );
          if (hostConn && hostConn.open) hostConn.send({ type: "song_ended" });
        }
      }
      setTimeout(() => {
        state.isTransitioning = false;
      }, 1500);
      return;
    }

    if (state.reservationQueue.length > 0) {
      const next = state.reservationQueue.shift();
      this.ctx.root.syncSetlistOverlay?.();
      this.ctx.modules.infoBar.showDefault();
      setTimeout(() => this.startPlayer(next), 250);
    } else {
      root.ui.setMode("menu");
      window.desktopIntegration.ipc.send("setRPC", {
        details: `Browsing ${state.songList.length} Songs...`,
        state: `Main Menu`,
      });
      setTimeout(() => {
        if (!state.reservationQueue.length) state.isTransitioning = false;
      }, 1500);
    }
  }

  /**
   * Finds the custom score range that covers the given score.
   */
  getScoreRangeEntry(libraryInfo, score) {
    const contents = libraryInfo?.manifest?.additionalContents;
    const ranges = Array.isArray(contents?.scoreRanges)
      ? contents.scoreRanges
      : [];
    const legacyNarrations = Array.isArray(contents?.scoreNarrations)
      ? contents.scoreNarrations.map((entry) => ({
          min: entry?.min,
          max: entry?.max,
          narration: entry?.file,
        }))
      : [];
    const candidates = ranges.length > 0 ? ranges : legacyNarrations;
    const s = Math.max(0, Math.min(100, Math.floor(Number(score) || 0)));

    return (
      candidates.find((entry) => {
        if (!entry || typeof entry !== "object") return false;
        const min = Number(entry.min);
        const max = Number(entry.max);
        if (!Number.isFinite(min) || !Number.isFinite(max)) return false;
        return s >= min && s <= max;
      }) || null
    );
  }

  async showPostSongScreen(scoreData) {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const Forte = this.ctx.services.Forte;
    const root = this.ctx.root;

    const sequence = ++this.scoreScreenSequence;
    const isSuperseded = () => sequence !== this.scoreScreenSequence;
    let sequenceCancelled = false;
    const isCancelled = () =>
      sequenceCancelled || isSuperseded() || state.scoreSkipped;

    if (state.isScoreScreenActive) this.dismissScoreScreen();
    state.scoreSkipped = false;

    state.isScoreScreenActive = true;
    root.syncSetlistOverlay?.();
    window.obs?.triggerState?.("score");
    if (root.games)
      root.games.broadcastPlaybackState("score_screen", scoreData);
    dom.postSongScreen
      .classOff("hidden", "show-leaderboard", "show-breakdown")
      .styleJs({ opacity: "0", pointerEvents: "none" });

    const hasHaranaBreakdown =
      scoreData.details?.engine === "harana" &&
      Number.isFinite(scoreData.details.tonality) &&
      Number.isFinite(scoreData.details.vibrato) &&
      Number.isFinite(scoreData.details.transitions);

    root.ui.setScoreBreakdown?.(hasHaranaBreakdown ? scoreData.details : null);
    root.ui.setScoreBreakdownMusic?.(null);

    const isRemoteAudience =
      state.isSessionActive &&
      this.ctx.services.SessionsSvc &&
      this.ctx.services.SessionsSvc.state.mode === "performance" &&
      this.ctx.services.SessionsSvc.state.singerId !==
        this.ctx.services.SessionsSvc.peer?.id;

    const revealBreakdown = () => {
      if (!hasHaranaBreakdown || isCancelled()) return;
      dom.postSongScreen.classOn("show-breakdown");

      if (isRemoteAudience) return;

      this.ctx.modules.bgm
        ?.play()
        .then((track) => {
          if (!track || isCancelled()) return;
          root.ui.setScoreBreakdownMusic?.(track);
        })
        .catch(() => {});
    };

    if (state.isSessionActive) {
      const singerName = state.remoteScoreEntry
        ? state.remoteScoreEntry.singerName
        : this.ctx.services.Identity.getProfile().nickname;
      dom.scoreTitleText.text(`${singerName.toUpperCase()}'S SCORE`);
      dom.scoreSessionLeaderboard.clear();
      dom.scoreSessionLeaderboard.classOn("hidden");

      new Html("h3")
        .text("TOP PERFORMANCES")
        .appendTo(dom.scoreSessionLeaderboard);
      const lbGrid = new Html("div")
        .classOn("score-lb-grid")
        .appendTo(dom.scoreSessionLeaderboard);
      const topScores = this.ctx.services.SessionsSvc.state.leaderboard || [];

      topScores.slice(0, 5).forEach((entry, index) => {
        const row = new Html("div").classOn("score-lb-row").appendTo(lbGrid);
        if (entry.id === state.currentScoreEntryId)
          row.classOn("is-current-singer");

        new Html("span")
          .classOn("score-lb-rank")
          .text(`#${index + 1}`)
          .appendTo(row);
        const avatar = new Html("img")
          .classOn("score-lb-avatar")
          .attr({ alt: "" })
          .appendTo(row);
        if (entry.avatar) avatar.attr({ src: entry.avatar });

        const details = new Html("div")
          .classOn("score-lb-details")
          .appendTo(row);
        new Html("span")
          .classOn("score-lb-name")
          .text(entry.singerName)
          .appendTo(details);
        new Html("span")
          .classOn("score-lb-song")
          .text(entry.songTitle)
          .appendTo(details);
        new Html("span")
          .classOn("score-lb-score")
          .text(Math.floor(entry.score))
          .appendTo(row);
      });
    } else {
      dom.scoreTitleText.text("YOUR SCORE");
      dom.scoreSessionLeaderboard.classOn("hidden");
    }

    const rawScore = Number.isFinite(scoreData.finalScore)
      ? Math.max(0, Math.min(100, scoreData.finalScore))
      : 0;
    const s = Math.floor(rawScore);
    const finalScoreText = rawScore.toFixed(2);
    dom.postSongScreen.classOff("is-triple-digit", "is-perfect");
    if (finalScoreText.length > 5)
      dom.postSongScreen.classOn("is-triple-digit");
    if (s === 100) dom.postSongScreen.classOn("is-perfect");
    const rankTiers = [
      {
        min: 100,
        rank: "HOW DID YOU PULL THAT OFF",
        phrase: "すごいだよ！",
      },
      { min: 98, rank: "WHAT", phrase: "すごいだよ！" },
      { min: 90, rank: "EXCELLENT", phrase: "すごいだよ！" },
      { min: 80, rank: "GREAT", phrase: "いいね！" },
      { min: 60, rank: "GOOD", phrase: "よくできた！" },
      { min: 50, rank: "DECENT", phrase: "まあまあ！" },
      { min: 20, rank: "NICE TRY", phrase: "がんばったね" },
      { min: 0, rank: "YIKES", phrase: "ドンマイ！" },
    ];
    const rankTier = rankTiers.find((tier) => s >= tier.min);
    const rank = rankTier.rank;

    dom.rankDisplay.text("").styleJs({ transform: "scale(0.8)", opacity: "0" });
    dom.finalScoreDisplay.text("0.00");
    root.ui.setScoreHeadline?.(rankTier.phrase);
    root.ui.playScoreEntrance?.();
    dom.postSongScreen.styleJs({ pointerEvents: "all" });
    // The overlay starts at display:none, so let it render one frame at
    // opacity 0 before fading in.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!isCancelled()) dom.postSongScreen.styleJs({ opacity: "1" });
      });
    });

    const playAudioSequence = async () => {
      await new Promise((r) => setTimeout(r, 1000));
      if (isCancelled()) return;

      const libraryInfo = root.library?.libraryInfo;
      const customRange = this.getScoreRangeEntry(libraryInfo, s);
      const resolveLibraryFileUrl = async (relativePath) => {
        if (!libraryInfo?.path || !relativePath) return null;
        const base = String(libraryInfo.path)
          .replace(/\\/g, "/")
          .replace(/\/+$/, "");
        const rel = String(relativePath)
          .replace(/\\/g, "/")
          .replace(/^\/+/, "");
        try {
          const url = await NetworkingUtility.getFileLink(`${base}/${rel}`);
          return url?.href || null;
        } catch (error) {
          console.warn("[Playback] Failed to resolve score sound:", error);
          return null;
        }
      };

      let defaultFanfareUrl = "/assets/audio/fanfare-2.mid";
      if (s == 100) defaultFanfareUrl = "/assets/audio/fanfare-4.mid";
      else if (s >= 70) defaultFanfareUrl = "/assets/audio/fanfare-3.mid";
      else if (s >= 20) defaultFanfareUrl = "/assets/audio/fanfare.mid";

      if (state.isScoreFanfareEnabled && !isRemoteAudience) {
        let fanfareUrl = null;
        if (customRange?.fanfare) {
          fanfareUrl = await resolveLibraryFileUrl(customRange.fanfare);
          if (isCancelled()) return;
        }
        if (!fanfareUrl) fanfareUrl = defaultFanfareUrl;

        let fanfareFinished = await Forte.playSfx(fanfareUrl, 0.5);
        if (
          !fanfareFinished &&
          !isCancelled() &&
          fanfareUrl !== defaultFanfareUrl
        ) {
          fanfareFinished = await Forte.playSfx(defaultFanfareUrl, 0.5);
        }
        if (!fanfareFinished || isCancelled()) return;
      } else {
        await new Promise((r) => setTimeout(r, 4000));
      }
      if (isCancelled()) return;

      if (state.isScoreNarrationEnabled && !isRemoteAudience) {
        let playedNarration = false;
        const customNarration = customRange?.narration;
        if (customNarration) {
          const narrationUrl = await resolveLibraryFileUrl(customNarration);
          if (isCancelled()) return;
          if (narrationUrl) {
            playedNarration = await Forte.playSfx(narrationUrl);
            if (isCancelled()) return;
          }
        }
        if (!playedNarration) {
          let defaultNarrationUrl = "/assets/audio/scores/0.wav";
          if (s >= 100) defaultNarrationUrl = "/assets/audio/scores/100.wav";
          else if (s >= 70) defaultNarrationUrl = "/assets/audio/scores/70.wav";
          else if (s >= 50) defaultNarrationUrl = "/assets/audio/scores/50.wav";
          else if (s >= 20) defaultNarrationUrl = "/assets/audio/scores/20.wav";
          if (isCancelled()) return;
          await Forte.playSfx(defaultNarrationUrl);
        }
      } else {
        await new Promise((r) => setTimeout(r, 5000));
      }
    };

    const animate = async () => {
      const dur = 3800;
      const start = performance.now();
      await new Promise((r) => {
        if (isCancelled()) return r();
        const tick = () => {
          if (isCancelled()) return r();
          const now = performance.now();
          const p = Math.min((now - start) / dur, 1);
          const ease = 1 - Math.pow(1 - p, 3);
          dom.finalScoreDisplay.text((rawScore * ease).toFixed(2));
          if (p < 1) requestAnimationFrame(tick);
          else r();
        };
        requestAnimationFrame(tick);
      });

      if (isCancelled()) return;
      dom.rankDisplay.text(rank).styleJs({
        transform: "scale(1)",
        opacity: "1",
        transition: "all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
      });

      if (state.isSessionActive) {
        setTimeout(() => {
          if (isCancelled()) return;
          dom.postSongScreen.classOn("show-leaderboard");
          dom.scoreSessionLeaderboard.classOff("hidden");
        }, 1500);
      }
    };

    const scoreSequence = async () => {
      await Promise.all([animate(), playAudioSequence()]);
      if (isCancelled() || !hasHaranaBreakdown) return;

      await new Promise((r) => setTimeout(r, 400));
      if (isCancelled()) return;

      revealBreakdown();

      await new Promise((r) => setTimeout(r, SCORE_BREAKDOWN_HOLD_MS));
    };

    await Promise.race([
      scoreSequence(),
      new Promise((resolve) => {
        state.scoreSkipResolver = resolve;
      }),
    ]);

    if (isSuperseded()) return;

    // Stop the sequence for good before clearing the transient skip flag.
    sequenceCancelled = true;
    dom.postSongScreen.styleJs({ opacity: "0", pointerEvents: "none" });
    dom.postSongScreen.classOff("show-breakdown");
    this.ctx.modules.bgm?.stop();
    root.ui.setScoreBreakdownMusic?.(null);
    state.isScoreScreenActive = false;
    state.scoreSkipResolver = null;
    state.scoreSkipped = false;
    if (root.games) root.games.broadcastPlaybackState("score_screen_end", null);

    // Release the score overlay's compositor layers once the fade is done so
    // the expanded card and breakdown do not linger over the next screen.
    setTimeout(() => {
      if (!state.isScoreScreenActive) dom.postSongScreen.classOn("hidden");
    }, 800);

    await new Promise((r) => setTimeout(r, 400));
  }
}
