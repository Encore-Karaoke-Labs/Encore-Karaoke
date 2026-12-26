import {
  ActionButton,
  Button,
  FormatBadge,
  IconButton,
  KeybindRow,
  ProgressBar,
  QueueListItem,
  SearchResultItem,
  SongListItem,
} from "../../../components/index.js";
import Html from "../../../libs/html.js";
import NetworkingUtility from "../../../libs/networkingUtility.js";
import attachScrollScrim from "../../../libs/scrollScrim.js";
import { isEmbedded } from "../../../libs/platformHints.js";
import { findSongByCode } from "../../../libs/songLookup.js";
import { FORMAT_FILTERS } from "./LibraryManager.js";
import { COLOR_PALETTES } from "./LyricsEngine.js";

const LYRIC_ROLES = [
  { id: "default", label: "Solo / Main", defaultColor: "white" },
  { id: "m", label: "Male 1 (M1)", defaultColor: "blue" },
  { id: "f", label: "Female 1 (F1)", defaultColor: "yellow" },
  { id: "m2", label: "Male 2 (M2)", defaultColor: "red" },
  { id: "f2", label: "Female 2 (F2)", defaultColor: "green" },
  { id: "a", label: "Duet / All", defaultColor: "orange" },
];

const COLOR_SWATCHES = Object.keys(COLOR_PALETTES).map((key) => ({
  id: key,
  label: COLOR_PALETTES[key].label,
  hex: COLOR_PALETTES[key].main,
  stroke: COLOR_PALETTES[key].stroke,
}));

export default class UIManager {
  /**
   * @param {Object} context - The shared context
   */
  constructor(context) {
    this.ctx = context;

    this.ITEM_HEIGHT = 44;
    this.SEARCH_ROW_HEIGHT = 64;
    this.visibleItemsMap = new Map();
    this.searchVisibleItems = new Map();
    this._searchViewList = [];
    this._searchLastKey = null;
    this._searchScrollRafId = null;
    this.searchFormatChips = [];
    this.bumperImages = [];
    this.currentBumperIndex = 0;
    this.bumperInterval = null;
    this.idlePlaylist = [];
    this.currentIdleIndex = 0;
    this.idleState = "text";
    this.loungeRafId = null;
    this._scrollRafId = null;
    this._menuUpdateRafId = null;
    this._menuExitTimer = null;
    this._idleTransitionTimeout = null;
    this._idleCycleToken = 0;
    this._fullscreenListenerAttached = false;
    this._isFullscreenDetected = false;
    this.embedded = false;
  }

  /**
   * Executes all DOM generation routines.
   */
  async buildAll() {
    this.embedded = await isEmbedded();
    this.buildUI();
    this.buildPostSongScreen();
    this.buildRecordingsUI();
    this.buildSessionsUI();
    this.buildAccountUI();
    this.buildStreamUI();
    this.buildSessionChatUI();
    this.buildQR();
    this.buildSetupUI();
    this.buildLyricCustomizerUI();
    this.buildHelpUI();
    this.monitorFullscreenState();
  }

  monitorFullscreenState() {
    if (this._fullscreenListenerAttached) return;
    this._fullscreenListenerAttached = true;

    const handleFullscreenState = async (isFullscreen) => {
      try {
        const isKiosk = await window.kiosk.isEnabled();
        if (isFullscreen && !this._isFullscreenDetected && !isKiosk) {
          this._isFullscreenDetected = true;
          this.ctx.modules.infoBar?.showTemp(
            "FULLSCREEN",
            "Press F11 to exit fullscreen.",
            3000,
          );
        } else if (!isFullscreen) {
          this._isFullscreenDetected = false;
        }
      } catch {
        this._isFullscreenDetected = false;
      }
    };

    window.desktopIntegration?.ipc?.on?.(
      "fullscreen-state-changed",
      (_event, isFullscreen) => {
        void handleFullscreenState(Boolean(isFullscreen));
      },
    );

    window.fullscreen.get().then((isFullscreen) => {
      void handleFullscreenState(Boolean(isFullscreen));
    });
  }

  buildSetupUI() {
    const dom = this.ctx.dom;
    dom.setupScreen = new Html("div")
      .classOn("setup-screen-wrapper", "hidden")
      .styleJs({
        background: "linear-gradient(135deg, #05050A 0%, #1A1A2E 100%)",
        color: "white",
        fontFamily: "'Rajdhani', sans-serif",
        position: "absolute",
        inset: "0",
        zIndex: "1000",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      })
      .appendTo(this.ctx.wrapper);

    dom.setupContainer = new Html("div")
      .classOn("setup-container")
      .appendTo(dom.setupScreen);
  }

  buildHelpUI() {
    const dom = this.ctx.dom;

    dom.helpOverlay = new Html("div")
      .classOn("help-screen-overlay", "hidden")
      .appendTo(this.ctx.wrapper);

    const headerBar = new Html("div")
      .classOn("help-header-bar")
      .appendTo(dom.helpOverlay);

    const titleGroup = new Html("div")
      .classOn("help-header-titles")
      .appendTo(headerBar);

    new Html("h2").text("ENCORE SYSTEM GUIDE").appendTo(titleGroup);

    const bentoGrid = new Html("div")
      .classOn("help-bento-grid")
      .appendTo(dom.helpOverlay);

    const leftCard = new Html("div")
      .classOn("help-card-keybinds")
      .appendTo(bentoGrid);

    const sections = [
      {
        title: "Song Selection & Reservation",
        items: [
          { key: "0 – 9", desc: "Type 6-digit song number" },
          { key: "ENTER", desc: "Play or reserve highlighted song" },
          { key: "BACKSPACE", desc: "Delete entered digit / clear input" },
          { key: "Y", desc: "Open song & YouTube search" },
          { key: "TAB", desc: "Cycle search format filter" },
          { key: "Q", desc: "Open Reservations menu" },
          { key: "CTRL + ▲ / ▼", desc: "Move song in Reservations menu" },
        ],
      },
      {
        title: "Live Playback & Mic Balance",
        items: [
          { key: "SPACE", desc: "Pause / Resume" },
          { key: "ESC", desc: "Stop song / return to Main Menu" },
          { key: "▲ / ▼", desc: "Change key / scroll song list" },
          { key: "◀ / ▶", desc: "Multiplex pan (Instrumental / Vocal)" },
          { key: "- / =", desc: "Music volume" },
          {
            key: "SHIFT + - / =",
            desc: "Microphone volume",
          },
          { key: "[ / ]", desc: "Cycle BGVs / MV drift sync offset" },
        ],
      },
      {
        title: "Forte Engine & Audio Effects",
        items: [
          { key: "C", desc: "Toggle Chorus backing vocals" },
          {
            key: "V",
            desc: "Cycle Training vocal mode",
          },
          { key: "G", desc: "Adjust guide melody" },
          { key: "; / '", desc: "Cycle rhythm patterns" },
          {
            key: "SHIFT + ; / '",
            desc: "Cycle live MIDI drum kits",
          },
          { key: "L", desc: "Customize lyrics" },
        ],
      },
      {
        title: "Miscellaneous & Extras",
        items: [
          { key: "L", desc: "Customize lyrics" },
          {
            key: "R",
            desc: "Instant song recording / see saved session takes",
          },
          { key: "S", desc: "Open Sessions menu" },
          { key: "A", desc: "Open Account & singer profile" },
          ...(this.embedded
            ? []
            : [{ key: "B", desc: "Broadcast karaoke stream" }]),
          { key: "T", desc: "Open multiplayer session chat" },
          { key: "F2", desc: "Open Setup" },
          { key: "F11", desc: "Toggle borderless fullscreen" },
          { key: "F1", desc: "Toggle this guide" },
        ],
      },
    ];

    sections.forEach((sec) => {
      const secEl = new Html("div")
        .classOn("keybind-section")
        .appendTo(leftCard);

      new Html("h4")
        .classOn("keybind-section-title")
        .text(sec.title)
        .appendTo(secEl);

      const list = new Html("div").classOn("keybind-list").appendTo(secEl);

      sec.items.forEach((item) => {
        new KeybindRow({
          keys: item.key,
          description: item.desc,
        }).appendTo(list);
      });
    });

    const rightCard = new Html("div")
      .classOn("help-card-support")
      .appendTo(bentoGrid);

    const bannerImg = new Html("img")
      .attr({
        src: "/assets/img/support/support_card.jpg",
        alt: "Encore Support Card",
      })
      .appendTo(rightCard);

    bannerImg.elm.onerror = () => {
      bannerImg.styleJs({ display: "none" });
      rightCard.styleJs({
        background:
          "radial-gradient(circle at top right, #1a2542 0%, #080d1a 100%)",
      });
    };

    bannerImg.elm.onload = () => {
      bannerImg.classOn("loaded");
    };

    const supportContent = new Html("div")
      .classOn("support-content")
      .appendTo(rightCard);

    const iconWrap = new Html("div")
      .classOn("support-icon-wrap")
      .appendTo(supportContent);

    new Html("ion-icon")
      .attr({ name: "logo-facebook" })
      .styleJs({ color: "#1877f2", fontSize: "2rem" })
      .appendTo(iconWrap);

    new Html("h3")
      .classOn("support-title")
      .text("Contact Encore Support")
      .appendTo(supportContent);

    new Html("p")
      .classOn("support-desc")
      .text(
        "Need technical assistance or have feedback? Message our team directly through the official Encore Karaoke Facebook page.",
      )
      .appendTo(supportContent);

    const visitBtn = new Html("div")
      .classOn("support-btn")
      .html(
        '<span>MESSAGE ON FACEBOOK</span> <ion-icon name="open-outline" style="font-size: 1.2rem; margin-left: 0.4rem;"></ion-icon>',
      )
      .appendTo(supportContent);

    const openSupportLink = () => {
      const url = "https://www.facebook.com/encorevideoke/";
      if (window.desktopIntegration?.openExternal) {
        window.desktopIntegration.openExternal(url);
      } else if (window.desktopIntegration?.ipc?.send) {
        window.desktopIntegration.ipc.send("open-external", url);
      } else {
        window.open(url, "_blank");
      }
    };

    rightCard.on("click", openSupportLink);
    visitBtn.on("click", (e) => {
      e.stopPropagation();
      openSupportLink();
    });

    const helpFooter = new Html("div")
      .classOn("help-footer")
      .appendTo(dom.helpOverlay);

    const hintBadge = new Html("div")
      .classOn("help-hint-badge")
      .appendTo(helpFooter);

    hintBadge.html("<kbd>ESC</kbd> CLOSE");
  }

  toggleHelpOverlay(visible) {
    const state = this.ctx.state;
    const dom = this.ctx.dom;

    const shouldShow = visible !== undefined ? visible : !state.isHelpModalOpen;
    state.isHelpModalOpen = shouldShow;

    if (state.currentSongIsMultiplexed) {
      this.ctx.services.Forte.togglePianoRollVisibility(!shouldShow);
    }

    if (this._helpAnimTimeout) clearTimeout(this._helpAnimTimeout);

    if (shouldShow) {
      dom.helpOverlay.classOff("hidden", "closing");
      // Force browser synchronous reflow so transform starts at -100%
      void dom.helpOverlay.elm.offsetHeight;
      dom.helpOverlay.classOn("open");
    } else {
      dom.helpOverlay.classOff("open");
      dom.helpOverlay.classOn("closing");
      this._helpAnimTimeout = setTimeout(() => {
        dom.helpOverlay.classOn("hidden");
        dom.helpOverlay.classOff("closing");
      }, 350);
    }
  }

  buildUI() {
    const dom = this.ctx.dom;
    const wrapper = this.ctx.wrapper;

    dom.bgvContainer = new Html("div")
      .classOn("bgv-container")
      .appendTo(wrapper);
    dom.ytContainer = new Html("div")
      .classOn("youtube-player-container", "hidden")
      .appendTo(wrapper);
    dom.ytIframe = new Html("iframe").appendTo(dom.ytContainer);
    dom.overlay = new Html("div").classOn("overlay-ui").appendTo(wrapper);

    // Standby Screen
    dom.standbyScreen = new Html("div")
      .classOn("standby-screen")
      .appendTo(dom.overlay);
    dom.standbyBumper = new Html("img")
      .classOn("standby-bumper-image")
      .appendTo(dom.standbyScreen);
    dom.standbyText = new Html("div")
      .classOn("standby-text")
      .text("SELECT SONG")
      .appendTo(dom.standbyScreen);
    // New Song Screen
    dom.newSongScreen = new Html("div")
      .classOn("new-song-screen", "hidden")
      .appendTo(dom.overlay);
    dom.newSongHeader = new Html("div")
      .classOn("new-song-header")
      .html(`<span class="ns-head-text">NEWLY ADDED SONGS</span>`)
      .appendTo(dom.newSongScreen);
    dom.newSongList = new Html("div")
      .classOn("new-song-list")
      .appendTo(dom.newSongScreen);

    // Idle Greeting Screen
    dom.idleGreetingScreen = new Html("div")
      .classOn("idle-greeting-screen", "hidden")
      .appendTo(dom.overlay);
    dom.idleGreetingText = new Html("div")
      .classOn("idle-greeting-text")
      .appendTo(dom.idleGreetingScreen);

    dom.idleHint = new Html("div")
      .classOn("idle-hint")
      .html("PRESS <kbd>▼</kbd> TO CONTINUE, <kbd>F1</kbd> FOR HELP")
      .appendTo(dom.overlay);

    dom.searchUi = new Html("div").classOn("search-ui").appendTo(wrapper);
    dom.playerUi = new Html("div")
      .classOn("player-ui", "hidden")
      .appendTo(wrapper);

    dom.queueUi = new Html("div").classOn("queue-ui").appendTo(wrapper);
    dom.queueWindow = new Html("div")
      .classOn("queue-window")
      .appendTo(dom.queueUi);
    const queueHeader = new Html("div")
      .classOn("queue-header", "res-header")
      .appendTo(dom.queueWindow);
    new Html("ion-icon")
      .classOn("res-header-icon")
      .attr({ name: "list" })
      .appendTo(queueHeader);
    new Html("div")
      .classOn("queue-header-title", "res-header-title")
      .text("Res List")
      .appendTo(queueHeader);
    new Html("div").classOn("res-header-spacer").appendTo(queueHeader);
    new IconButton({
      icon: "close",
      className: "queue-close-btn",
      ariaLabel: "Close reservation queue",
      onClick: () => this.toggleQueueOverlay(false),
    }).appendTo(queueHeader);

    dom.queueList = new Html("div")
      .classOn("queue-list-container")
      .appendTo(dom.queueWindow);
    attachScrollScrim(dom.queueList);

    const queueFooter = new Html("div")
      .classOn("queue-footer", "res-footer")
      .appendTo(dom.queueWindow);
    dom.queuePageCounter = new Html("div")
      .classOn("queue-page-counter")
      .text("000/000")
      .appendTo(queueFooter);
    new Html("div").classOn("res-footer-spacer").appendTo(queueFooter);
    const queueHints = new Html("div")
      .classOn("res-footer-hints")
      .appendTo(queueFooter);
    this.buildResHints(queueHints, [
      { key: "CTRL + ▲ ▼", label: "Move" },
      { key: "DEL", label: "Remove" },
      { key: "ESC", label: "Close" },
    ]);

    // Shared Top Container & Indicators
    dom.topBarContainer = new Html("div")
      .classOn("top-bar-container")
      .appendTo(wrapper);
    this.buildSystemIndicators();

    dom.formatIndicator = new Html("div")
      .classOn("format-indicator")
      .styleJs({
        position: "absolute",
        top: "calc(2rem + 50px + 1rem)",
        left: "3rem",
        width: "6.5rem",
        height: "6.5rem",
        backgroundSize: "contain",
        backgroundRepeat: "no-repeat",
        backgroundPosition: "center",
        zIndex: "20",
        opacity: "0",
        transition: "opacity 0.3s ease",
        pointerEvents: "none",
      })
      .appendTo(wrapper);

    dom.calibrationScreen = new Html("div")
      .classOn("calibration-screen")
      .appendTo(wrapper);
    dom.calibTitle = new Html("h1").appendTo(dom.calibrationScreen);
    dom.calibText = new Html("p").appendTo(dom.calibrationScreen);

    // Main Menu / Song List
    dom.mainContent = new Html("div")
      .classOn("main-content")
      .appendTo(dom.overlay);
    new Html("h1").text("Enter Song Number").appendTo(dom.mainContent);
    new Html("br").appendTo(dom.mainContent);
    dom.numberDisplay = new Html("div")
      .classOn("number-display")
      .appendTo(dom.mainContent);

    const songInfo = new Html("div")
      .classOn("song-info")
      .appendTo(dom.mainContent);
    dom.songTitle = new Html("h2").classOn("song-title").appendTo(songInfo);
    dom.songArtist = new Html("p").classOn("song-artist").appendTo(songInfo);

    dom.songListContainer = new Html("div")
      .classOn("song-list-container")
      .appendTo(dom.overlay);
    const listHeader = new Html("div")
      .classOn("song-list-header")
      .appendTo(dom.songListContainer);

    ["CODE", "TITLE", "ARTIST"].forEach((t, i) =>
      new Html("div")
        .classOn(
          i === 0
            ? "song-header-code"
            : i === 1
              ? "song-header-title"
              : "song-header-artist",
        )
        .text(t)
        .appendTo(listHeader),
    );

    dom.listInner = new Html("div")
      .styleJs({ position: "relative", width: "100%" })
      .appendTo(dom.songListContainer);

    dom.songListContainer.on("scroll", () => {
      if (this._scrollRafId) return;
      this._scrollRafId = requestAnimationFrame(() => {
        this._scrollRafId = null;
        this.renderVirtualList();
      });
    });
    attachScrollScrim(dom.songListContainer, {
      getTopOffset: (container) => {
        const header = container.querySelector(".song-list-header");
        if (!header) return 0;
        return (
          header.getBoundingClientRect().bottom -
          container.getBoundingClientRect().top
        );
      },
    });

    // Bottom Actions
    dom.bottomActions = new Html("div")
      .classOn("bottom-actions")
      .appendTo(dom.overlay);

    new ActionButton({
      icon: "search",
      label: "Search (Y)",
      onClick: () => this.setMode("yt-search"),
    }).appendTo(dom.bottomActions);

    new ActionButton({
      icon: "radio-button-on",
      label: "Recordings (R)",
      onClick: () => this.ctx.root.recordings.toggleRecordingsList(),
    }).appendTo(dom.bottomActions);

    new ActionButton({
      icon: "options",
      label: "Mixer (M)",
      onClick: () => this.ctx.modules.mixer.toggle(),
    }).appendTo(dom.bottomActions);

    if (!this.embedded) {
      new ActionButton({
        icon: "people",
        label: "Sessions (S)",
        onClick: () => this.ctx.root.sessions.toggleSessionModal(),
      }).appendTo(dom.bottomActions);

      new ActionButton({
        icon: "person-circle",
        label: "Account (A)",
        onClick: () => this.ctx.root.account.toggleAccountModal(),
      }).appendTo(dom.bottomActions);

      new ActionButton({
        icon: "radio-outline",
        label: "Broadcast (B)",
        onClick: () => this.ctx.modules.stream.toggleStreamModal(),
      }).appendTo(dom.bottomActions);
    }

    new ActionButton({
      icon: "settings",
      label: "Setup (F2)",
      onClick: () => this.setMode("setup"),
    }).appendTo(dom.bottomActions);

    const vi = this.ctx.root.versionInformation || {
      channel: "Unknown",
      number: "0.0.0",
      codename: "Unknown",
    };
    new Html("div")
      .classOn("version-badge")
      .text(`${vi.channel} v${vi.number} (${vi.codename})`.trim())
      .appendTo(wrapper);

    // Search Window
    dom.searchWindow = new Html("div")
      .classOn("search-window")
      .appendTo(dom.searchUi);

    dom.searchHeader = new Html("div")
      .classOn("search-header", "res-header")
      .appendTo(dom.searchWindow);
    new Html("ion-icon")
      .classOn("res-header-icon")
      .attr({ name: "search" })
      .appendTo(dom.searchHeader);
    new Html("div")
      .classOn("search-header-title", "res-header-title")
      .text("Search")
      .appendTo(dom.searchHeader);

    dom.searchInput = new Html("input")
      .classOn("search-input")
      .attr({
        type: "text",
        placeholder: "Type a title, artist or song code...",
        "aria-label": "Search songs",
        autocomplete: "off",
        spellcheck: "false",
      })
      .appendTo(dom.searchHeader);

    dom.searchFormatFilters = new Html("div")
      .classOn("search-format-filters")
      .appendTo(dom.searchHeader);
    this.buildSearchFormatChips();

    dom.searchCloseBtn = new IconButton({
      icon: "close",
      className: "search-close-btn",
      ariaLabel: "Close search",
      onClick: () => {
        this.ctx.root.input.handleEscape();
      },
    }).appendTo(dom.searchHeader);

    dom.searchResultsContainer = new Html("div")
      .classOn("search-results-container")
      .appendTo(dom.searchWindow);
    dom.searchResultsInner = new Html("div")
      .classOn("search-results-inner")
      .appendTo(dom.searchResultsContainer);

    dom.searchResultsContainer.on("scroll", () => {
      if (this._searchScrollRafId) return;
      this._searchScrollRafId = requestAnimationFrame(() => {
        this._searchScrollRafId = null;
        this.renderSearchWindow();
      });
    });
    attachScrollScrim(dom.searchResultsContainer);

    const searchFooter = new Html("div")
      .classOn("search-footer", "res-footer")
      .appendTo(dom.searchWindow);
    new Html("div").classOn("res-footer-spacer").appendTo(searchFooter);
    const searchHints = new Html("div")
      .classOn("res-footer-hints")
      .appendTo(searchFooter);
    this.buildResHints(searchHints, [
      { key: "▲ ▼", label: "Move" },
      { key: "TAB", label: "Format" },
      { key: "ENTER", label: "Start / Reserve" },
      { key: "ESC", label: "Delete text / Close" },
    ]);

    dom.searchInput.on("input", () => {
      const value = dom.searchInput.getValue();
      if (!value.trim()) {
        this.ctx.root.library.performSearch("");
      } else {
        this.ctx.root.library.scheduleSearch(value);
      }
    });

    dom.searchInput.on("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.ctx.root.library.performSearch(dom.searchInput.getValue());
      }
    });

    dom.introCard = new Html("div").classOn("intro-card").appendTo(wrapper);
    const introContent = new Html("div")
      .classOn("intro-card-content")
      .appendTo(dom.introCard);

    dom.introArt = new Html("div")
      .classOn("intro-card-art", "hidden")
      .appendTo(introContent);

    dom.introArtImage = new Html("img")
      .classOn("intro-card-art-image")
      .attr({ alt: "Album art" })
      .appendTo(dom.introArt);

    const introLeft = new Html("div")
      .classOn("intro-card-left")
      .appendTo(introContent);

    dom.introTitle = new Html("div")
      .classOn("intro-card-title")
      .appendTo(introLeft);

    dom.introArtist = new Html("div")
      .classOn("intro-card-artist-meta")
      .appendTo(introLeft);

    dom.introMeta = new Html("div")
      .classOn("intro-card-meta-list")
      .appendTo(introLeft);

    dom.introBadges = new Html("div")
      .classOn("intro-card-badges")
      .appendTo(introContent);

    dom.introBpmBadge = new Html("div")
      .classOn("intro-badge", "intro-badge-bpm")
      .appendTo(dom.introBadges);

    dom.introKeyBadge = new Html("div")
      .classOn("intro-badge", "intro-badge-key")
      .appendTo(dom.introBadges);

    new Html("div").classOn("intro-card-divider").appendTo(introContent);

    const introRight = new Html("div")
      .classOn("intro-card-right")
      .appendTo(introContent);

    dom.introSlogan = new Html("div")
      .classOn("intro-card-slogan")
      .html(
        'Be the <span class="slogan-gold">star</span><br>that shines <span class="slogan-gold">bright.</span>',
      )
      .appendTo(introRight);

    // Interlude
    dom.interludeImage = new Html("img")
      .classOn("interlude-image")
      .attr({ alt: "" })
      .appendTo(wrapper);
    dom.interludeOverlay = new Html("div")
      .classOn("interlude-overlay")
      .appendTo(wrapper);
    new Html("div")
      .classOn("interlude-text")
      .text("INTERLUDE")
      .appendTo(dom.interludeOverlay);
    dom.interludeTipBox = new Html("div")
      .classOn("interlude-tip-box")
      .appendTo(dom.interludeOverlay);
    const interludeProgressTrack = new Html("div")
      .classOn("interlude-progress")
      .appendTo(dom.interludeOverlay);
    dom.interludeProgress = new Html("div")
      .classOn("interlude-progress-fill")
      .appendTo(interludeProgressTrack);

    // Player Bottom Section
    dom.playerBottomSection = new Html("div")
      .classOn("player-bottom-section")
      .appendTo(dom.playerUi);
    dom.countdownDisplay = new Html("div")
      .classOn("countdown-display")
      .appendTo(dom.playerBottomSection);
    dom.lyricsCanvas = new Html("canvas")
      .classOn("lyrics-render-surface")
      .appendTo(dom.playerBottomSection);
    dom.danmakuCanvas = new Html("canvas")
      .classOn("danmaku-surface")
      .appendTo(wrapper);

    // Session Remote Video
    dom.sessionRemoteContainer = new Html("div")
      .classOn("session-remote-container", "hidden")
      .styleJs({ position: "absolute", inset: "0", zIndex: "1" })
      .appendTo(wrapper);
    dom.sessionRemoteVideo = new Html("video")
      .attr({ autoplay: true, playsInline: true })
      .styleJs({
        width: "100%",
        height: "100%",
        objectFit: "contain",
        background: "transparent",
      })
      .appendTo(dom.sessionRemoteContainer);
  }

  buildSystemIndicators() {
    const dom = this.ctx.dom;
    dom.systemIndicators = new Html("div")
      .classOn("system-indicators")
      .appendTo(dom.topBarContainer);

    dom.networkIcon = new Html("ion-icon")
      .attr({ name: "wifi" })
      .appendTo(dom.systemIndicators);

    dom.creditsDisplay = new Html("div")
      .classOn("credits-display", "hidden")
      .appendTo(dom.systemIndicators);
    dom.creditsIcon = new Html("ion-icon")
      .attr({ name: "ticket" })
      .appendTo(dom.creditsDisplay);
    dom.creditsText = new Html("span")
      .classOn("credits-text")
      .appendTo(dom.creditsDisplay);

    dom.batteryDisplay = new Html("div")
      .classOn("battery-display")
      .appendTo(dom.systemIndicators);
    dom.batteryIcon = new Html("ion-icon")
      .attr({ name: "battery-full" })
      .appendTo(dom.batteryDisplay);
    dom.batteryText = new Html("span")
      .classOn("battery-text")
      .appendTo(dom.batteryDisplay);

    const updateNetwork = () => {
      if (navigator.onLine) {
        dom.networkIcon.attr({ name: "wifi" });
        dom.networkIcon.styleJs({ color: "#89cff0" });
        this.ctx.wrapper.classOff("is-offline");
      } else {
        dom.networkIcon.attr({ name: "cloud-offline" });
        dom.networkIcon.styleJs({ color: "#ff5555" });
        this.ctx.wrapper.classOn("is-offline");
      }
    };

    window.addEventListener("online", updateNetwork);
    window.addEventListener("offline", updateNetwork);
    updateNetwork();

    if ("getBattery" in navigator) {
      navigator.getBattery().then((battery) => {
        this.ctx.state.battery = battery;

        const updateBattery = () => {
          const level = Math.round(battery.level * 100);
          const charging = battery.charging;

          dom.batteryText.text(`${level}%`);

          if (charging) {
            dom.batteryIcon.attr({ name: "battery-charging" });
            dom.batteryIcon.styleJs({ color: "#55ff55" });
          } else {
            if (level > 80) dom.batteryIcon.attr({ name: "battery-full" });
            else if (level > 40) dom.batteryIcon.attr({ name: "battery-half" });
            else dom.batteryIcon.attr({ name: "battery-dead" });

            if (level <= 20) dom.batteryIcon.styleJs({ color: "#ff5555" });
            else dom.batteryIcon.styleJs({ color: "white" });
          }

          if (charging && battery.level >= 1) {
            dom.batteryDisplay.classOn("hidden");
          } else {
            dom.batteryDisplay.classOff("hidden");
          }
        };

        battery.addEventListener("chargingchange", updateBattery);
        battery.addEventListener("levelchange", updateBattery);
        updateBattery();
      });
    } else {
      dom.batteryDisplay.classOn("hidden");
    }

    this.updateSystemIndicatorsVisibility();
  }

  updateSystemIndicatorsVisibility() {
    const dom = this.ctx.dom;
    if (!dom.systemIndicators) return;

    if (this.ctx.config.displaySystemIndicators === false) {
      dom.systemIndicators.classOn("hidden");
    } else {
      dom.systemIndicators.classOff("hidden");
    }
  }

  buildPostSongScreen() {
    const dom = this.ctx.dom;
    dom.postSongScreen = new Html("div")
      .classOn("post-song-screen-overlay", "hidden")
      .appendTo(this.ctx.wrapper);

    dom.scoreStage = new Html("div")
      .classOn("score-stage")
      .appendTo(dom.postSongScreen);

    new Html("img")
      .classOn("score-bg-ambient")
      .attr({
        src: "/assets/img/scoring/background-blur.png",
        alt: "",
        draggable: "false",
      })
      .appendTo(dom.postSongScreen);

    new Html("img")
      .classOn("score-bg-image")
      .attr({
        src: "/assets/img/scoring/background.png",
        alt: "",
        draggable: "false",
      })
      .appendTo(dom.scoreStage);

    new Html("div").classOn("score-bg-tint").appendTo(dom.scoreStage);

    dom.scoreHeadlineText = new Html("div")
      .classOn("score-headline")
      .appendTo(dom.scoreStage);

    const scoreCard = new Html("div")
      .classOn("score-card")
      .appendTo(dom.scoreStage);

    dom.scoreTitleText = new Html("div")
      .classOn("score-title-text")
      .text("YOUR SCORE")
      .appendTo(scoreCard);

    const mainGroup = new Html("div")
      .classOn("score-main-group")
      .appendTo(scoreCard);
    dom.finalScoreDisplay = new Html("div")
      .classOn("score-display-number")
      .text("0.00")
      .appendTo(mainGroup);
    dom.rankDisplay = new Html("div")
      .classOn("rank-display-text")
      .text("")
      .appendTo(mainGroup);

    dom.scoreBreakdown = new Html("div")
      .classOn("score-breakdown", "hidden")
      .appendTo(scoreCard);

    new Html("img")
      .classOn("score-logo")
      .attr({
        src: "/assets/img/logo.svg",
        alt: "Encore Karaoke",
        draggable: "false",
      })
      .appendTo(dom.scoreStage);

    dom.scoreSessionLeaderboard = new Html("div")
      .classOn("score-session-leaderboard", "hidden")
      .appendTo(dom.scoreStage);

    dom.scoreRightGraphic = new Html("img")
      .classOn("score-right-graphic")
      .attr({
        src: "/assets/img/scoring/right-graphic.png",
        alt: "",
        draggable: "false",
      })
      .appendTo(dom.scoreStage);
  }

  setScoreHeadline(phrase) {
    const headline = this.ctx.dom.scoreHeadlineText;
    if (!headline) return;

    headline.clear();
    new Html("span")
      .classOn("score-headline-bracket")
      .text("「")
      .appendTo(headline);
    new Html("span")
      .classOn("score-headline-text")
      .text(phrase)
      .appendTo(headline);
    new Html("span")
      .classOn("score-headline-bracket")
      .text("」")
      .appendTo(headline);
  }

  setScoreBreakdown(details) {
    const dom = this.ctx.dom;
    const panel = dom.scoreBreakdown;
    if (!panel) return;

    panel.clear();
    dom.scoreBreakdownCredit = null;

    const hasBreakdown =
      details &&
      Number.isFinite(details.tonality) &&
      Number.isFinite(details.vibrato) &&
      Number.isFinite(details.transitions);

    if (!hasBreakdown) {
      panel.classOn("hidden");
      return;
    }

    panel
      .classOff("hidden")
      .attr({ role: "region", "aria-labelledby": "score-breakdown-title" });

    const head = new Html("div")
      .classOn("score-breakdown-head")
      .appendTo(panel);
    new Html("h2")
      .id("score-breakdown-title")
      .classOn("score-breakdown-title")
      .text("BREAKDOWN")
      .appendTo(head);

    if (details.feverLevel > 0) {
      new Html("div")
        .classOn("score-breakdown-fever")
        .text(details.feverLevel >= 2 ? "SUPER FEVER" : "FEVER")
        .appendTo(head);
    }

    const weights = details.weights || {};
    const metrics = [
      {
        label: "TONALITY",
        value: details.tonality,
        weight: weights.tonality,
      },
      {
        label: "VIBRATO",
        value: details.vibrato,
        weight: weights.vibrato,
      },
      {
        label: "TRANSITIONS",
        value: details.transitions,
        weight: weights.transitions,
      },
    ];

    const statList = new Html("div").classOn("score-stat-list").appendTo(panel);

    metrics.forEach((metric, index) => {
      const weight = Number.isFinite(metric.weight) ? metric.weight : 0;
      const value = Number.isFinite(metric.value) ? metric.value : 0;
      const row = new Html("div")
        .classOn("score-stat-row")
        .style({ "--stat-index": String(index) })
        .appendTo(statList);
      const top = new Html("div").classOn("score-stat-top").appendTo(row);

      new Html("span")
        .classOn("score-stat-name")
        .text(metric.label)
        .appendTo(top);

      const valueEl = new Html("span")
        .classOn("score-stat-value")
        .appendTo(top);

      if (weight > 0) {
        new Html("span")
          .classOn("score-stat-number")
          .text(String(Math.round(value)))
          .appendTo(valueEl);
        new Html("span").classOn("score-stat-unit").text("%").appendTo(valueEl);
      } else {
        valueEl.text("—").classOn("is-empty");
      }

      const bar = new Html("div").classOn("score-stat-bar").appendTo(row);
      const fill = new Html("div").classOn("score-stat-fill").appendTo(bar);
      const ratio = weight > 0 ? Math.max(0, Math.min(1, value / 100)) : 0;
      fill.style({ "--stat-fill": String(ratio) });
    });

    const tiers = details.tiers || {};
    const tierValues = [
      { key: "accurate", label: "PERFECT", tone: "is-accurate" },
      { key: "interpreted", label: "GREAT", tone: "is-interpreted" },
      { key: "problematic", label: "BAD", tone: "is-problematic" },
      { key: "missed", label: "MISS", tone: "is-missed" },
    ];

    const tierGrid = new Html("div")
      .classOn("score-tier-grid")
      .attr({ role: "list", "aria-label": "Note interpretation" })
      .appendTo(panel);

    tierValues.forEach((tier, index) => {
      const tile = new Html("div")
        .classOn("score-tier", tier.tone)
        .attr({ role: "listitem" })
        .style({ "--tier-index": String(index) })
        .appendTo(tierGrid);
      new Html("span")
        .classOn("score-tier-count")
        .text(String(Number.isFinite(tiers[tier.key]) ? tiers[tier.key] : 0))
        .appendTo(tile);
      new Html("span")
        .classOn("score-tier-label")
        .text(tier.label)
        .appendTo(tile);
    });

    dom.scoreBreakdownCredit = new Html("div")
      .classOn("score-breakdown-credit", "hidden")
      .appendTo(panel);
  }

  setScoreBreakdownMusic(track) {
    const credit = this.ctx.dom.scoreBreakdownCredit;
    if (!credit) return;

    credit.clear();

    if (!track) {
      credit.classOn("hidden");
      return;
    }

    new Html("span")
      .classOn("score-breakdown-credit-label")
      .text("BGM ·")
      .appendTo(credit);
    const artists = track.artists ? ` by ${track.artists}` : "";
    new Html("span")
      .classOn("score-breakdown-credit-track")
      .text(`${track.name}${artists}`)
      .appendTo(credit);
    credit.classOff("hidden");
  }

  playScoreEntrance() {
    const screen = this.ctx.dom.postSongScreen;
    if (!screen) return;

    screen.classOff("score-enter");
    void screen.elm.offsetWidth;
    screen.classOn("score-enter");
  }

  buildRecordingsUI() {
    const dom = this.ctx.dom;
    dom.recordingsScreen = new Html("div")
      .classOn("recordings-modal", "hidden")
      .appendTo(this.ctx.wrapper);
    dom.recordingsScreen.on("click", (e) => {
      if (e.target === dom.recordingsScreen.elm)
        this.ctx.root.recordings.toggleRecordingsList(false);
    });

    const recContent = new Html("div")
      .classOn("recordings-content")
      .appendTo(dom.recordingsScreen);
    const recHeader = new Html("div")
      .styleJs({
        padding: "1rem 1.5rem",
        borderBottom: "1px solid rgba(255, 255, 255, 0.2)",
        flexShrink: "0",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "1rem",
      })
      .appendTo(recContent);
    const recHeaderText = new Html("div").appendTo(recHeader);
    new Html("h1")
      .text("RECORDING SESSIONS")
      .styleJs({
        margin: "0",
        fontSize: "1.8rem",
        letterSpacing: "0.1em",
        color: "#89cff0",
      })
      .appendTo(recHeaderText);
    const recToolbar = new Html("div")
      .classOn("rec-toolbar")
      .appendTo(recContent);

    const searchWrap = new Html("div")
      .classOn("rec-search")
      .appendTo(recToolbar);
    new Html("ion-icon")
      .classOn("rec-search-icon")
      .attr({ name: "search" })
      .appendTo(searchWrap);
    dom.recSearchInput = new Html("input")
      .classOn("rec-search-input")
      .attr({
        type: "search",
        placeholder: "Search recordings...",
        "aria-label": "Search recordings",
      })
      .appendTo(searchWrap);
    dom.recSearchClear = new IconButton({
      as: "div",
      icon: "close",
      className: ["rec-search-clear", "hidden"],
      title: "Clear search",
      ariaLabel: "Clear search",
      stopPropagation: true,
      onClick: () => this.ctx.root.recordings.clearSearch(),
    }).appendTo(searchWrap);

    dom.recViewToggle = new Html("div")
      .classOn("rec-view-toggle")
      .attr({
        role: "switch",
        "aria-checked": "true",
        "aria-label": "Switch recording view",
        title: "Switch to list view",
      })
      .on("click", (e) => {
        e.stopPropagation();
        this.ctx.root.recordings.toggleViewMode();
      })
      .appendTo(recToolbar);
    new Html("span")
      .classOn("rec-view-toggle-knob")
      .appendTo(dom.recViewToggle);
    new Html("ion-icon")
      .classOn("rec-view-icon", "rec-view-icon-grid")
      .attr({ name: "grid" })
      .appendTo(dom.recViewToggle);
    new Html("ion-icon")
      .classOn("rec-view-icon", "rec-view-icon-list")
      .attr({ name: "list" })
      .appendTo(dom.recViewToggle);

    dom.recordingsList = new Html("div")
      .classOn("recordings-list")
      .appendTo(recContent);
    attachScrollScrim(dom.recordingsList);

    const recFooter = new Html("div")
      .classOn("recordings-footer", "res-footer")
      .appendTo(recContent);
    new Html("div").classOn("res-footer-spacer").appendTo(recFooter);
    const recHints = new Html("div")
      .classOn("res-footer-hints")
      .appendTo(recFooter);
    this.buildResHints(recHints, [
      { key: "▲ ▼", label: "Move" },
      { key: "ENTER", label: "Play" },
      { key: "/", label: "Search" },
      { key: "DEL", label: "Delete" },
      { key: "G", label: "View" },
      { key: "ESC", label: "Close" },
    ]);

    // Delete Prompt
    dom.recDeleteOverlay = new Html("div")
      .classOn("rec-delete-overlay", "hidden")
      .appendTo(dom.recordingsScreen);
    dom.recDeleteOverlay.on("click", (e) => {
      if (e.target === dom.recDeleteOverlay.elm)
        this.ctx.root.recordings.cancelDeletePrompt();
    });

    const deleteBox = new Html("div")
      .classOn("rec-delete-box")
      .appendTo(dom.recDeleteOverlay);
    new Html("h2").text("DELETE RECORDING?").appendTo(deleteBox);
    dom.recDeleteText = new Html("p").appendTo(deleteBox);

    const btnRow = new Html("div")
      .styleJs({
        display: "flex",
        justifyContent: "center",
        gap: "1rem",
        marginTop: "1rem",
      })
      .appendTo(deleteBox);
    new Html("button")
      .text("CANCEL")
      .on("click", () => this.ctx.root.recordings.cancelDeletePrompt())
      .appendTo(btnRow);
    new Html("button")
      .classOn("negative")
      .text("DELETE")
      .on("click", () => this.ctx.root.recordings.confirmDeleteRecording())
      .appendTo(btnRow);
    new Html("p")
      .text("Confirm: Enter | Cancel: ESC")
      .styleJs({
        margin: "1.5rem 0 0 0",
        color: "#ff5555",
        fontWeight: "600",
        fontSize: "1rem",
        opacity: "0.6",
      })
      .appendTo(deleteBox);

    // Player Overlay
    dom.recPlayerOverlay = new Html("div")
      .classOn("rec-player-overlay", "hidden")
      .appendTo(this.ctx.wrapper);
    dom.recPlayerOverlay.on("click", (e) => {
      if (e.target === dom.recPlayerOverlay.elm)
        this.ctx.root.recordings.closeRecordingPlayer();
    });

    dom.recVideoPlayer = new Html("video")
      .classOn("rec-video-element")
      .appendTo(dom.recPlayerOverlay);
    dom.recVideoPlayer.on("click", () => {
      const v = dom.recVideoPlayer.elm;
      v.paused ? v.play() : v.pause();
    });

    dom.recVideoOsd = new Html("div")
      .classOn("rec-video-osd")
      .appendTo(dom.recPlayerOverlay);
    dom.recVideoTitle = new Html("div")
      .classOn("rec-video-title")
      .appendTo(dom.recVideoOsd);
    const progressWrapper = new Html("div")
      .classOn("rec-progress-wrapper")
      .appendTo(dom.recVideoOsd);
    dom.recProgressTooltip = new Html("div")
      .classOn("rec-progress-tooltip", "hidden")
      .appendTo(progressWrapper);
    const progressBar = new Html("div")
      .classOn("rec-progress-bar")
      .appendTo(progressWrapper);
    dom.recVideoProgressFill = new Html("div")
      .classOn("rec-progress-fill")
      .appendTo(progressBar);

    let isDragging = false;
    let wasPlaying = false;

    const formatTime = (secs) => {
      if (isNaN(secs)) return "00:00";
      const m = Math.floor(secs / 60)
        .toString()
        .padStart(2, "0");
      const s = Math.floor(secs % 60)
        .toString()
        .padStart(2, "0");
      return `${m}:${s}`;
    };

    const updateTooltip = (e) => {
      const rect = progressWrapper.elm.getBoundingClientRect();
      let pos = (e.clientX - rect.left) / rect.width;
      pos = Math.max(0, Math.min(1, pos));

      const vid = dom.recVideoPlayer.elm;
      const hoverTime = pos * (vid.duration || 1);

      dom.recProgressTooltip.text(formatTime(hoverTime));
      dom.recProgressTooltip.styleJs({ left: `${pos * 100}%` });
    };

    progressWrapper.on("mouseenter", (e) => {
      if (!isDragging) {
        dom.recProgressTooltip.classOff("hidden");
        updateTooltip(e);
      }
    });

    progressWrapper.on("mousemove", (e) => {
      if (!isDragging) updateTooltip(e);
    });

    progressWrapper.on("mouseleave", () => {
      if (!isDragging) dom.recProgressTooltip.classOn("hidden");
    });

    const updateSeek = (e) => {
      const rect = progressWrapper.elm.getBoundingClientRect();
      let pos = (e.clientX - rect.left) / rect.width;
      pos = Math.max(0, Math.min(1, pos));

      const vid = dom.recVideoPlayer.elm;
      const tot = vid.duration || 1;
      const curr = pos * tot;

      dom.recVideoProgressFill.styleJs({
        width: `${pos * 100}%`,
        transition: "none",
      });
      if (dom.recVideoTime)
        dom.recVideoTime.text(`${formatTime(curr)} / ${formatTime(tot)}`);

      vid.currentTime = curr;
    };

    progressWrapper.on("mousedown", (e) => {
      e.stopPropagation();
      isDragging = true;
      progressWrapper.classOn("is-dragging");

      const vid = dom.recVideoPlayer.elm;
      wasPlaying = !vid.paused;
      if (wasPlaying) vid.pause();

      dom.recProgressTooltip.classOff("hidden");
      updateTooltip(e);
      updateSeek(e);

      const onMouseMove = (moveEvent) => {
        if (isDragging) {
          updateTooltip(moveEvent);
          updateSeek(moveEvent);
          this.ctx.root.recordings.triggerRecOsd();
        }
      };

      const onMouseUp = (upEvent) => {
        isDragging = false;
        progressWrapper.classOff("is-dragging");

        const rect = progressWrapper.elm.getBoundingClientRect();
        if (
          upEvent.clientY < rect.top ||
          upEvent.clientY > rect.bottom ||
          upEvent.clientX < rect.left ||
          upEvent.clientX > rect.right
        ) {
          dom.recProgressTooltip.classOn("hidden");
        }

        dom.recVideoProgressFill.styleJs({ transition: "" });

        if (wasPlaying) vid.play();
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
      };

      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    });

    const osdBottom = new Html("div")
      .classOn("rec-osd-bottom")
      .appendTo(dom.recVideoOsd);

    const controlsLeft = new Html("div")
      .styleJs({ display: "flex", alignItems: "center", gap: "1rem" })
      .appendTo(osdBottom);

    dom.recPlayBtn = new Html("button")
      .classOn("rec-control-btn")
      .html('<ion-icon name="pause"></ion-icon>')
      .appendTo(controlsLeft)
      .on("click", (e) => {
        e.stopPropagation();
        const v = dom.recVideoPlayer.elm;
        v.paused ? v.play() : v.pause();
      });

    dom.recVideoTime = new Html("div")
      .classOn("rec-video-time")
      .text("00:00 / 00:00")
      .appendTo(controlsLeft);

    const controlsRight = new Html("div")
      .styleJs({ display: "flex", alignItems: "center", gap: "0.5rem" })
      .appendTo(osdBottom);

    new Html("button")
      .classOn("rec-control-btn")
      .html('<ion-icon name="volume-low"></ion-icon>')
      .appendTo(controlsRight)
      .on("click", (e) => {
        e.stopPropagation();
        this.ctx.root.input.handleVolume("down");
        dom.recVideoPlayer.elm.volume = this.ctx.state.volume;
      });

    new Html("button")
      .classOn("rec-control-btn")
      .html('<ion-icon name="volume-high"></ion-icon>')
      .appendTo(controlsRight)
      .on("click", (e) => {
        e.stopPropagation();
        this.ctx.root.input.handleVolume("up");
        dom.recVideoPlayer.elm.volume = this.ctx.state.volume;
      });

    new Html("button")
      .classOn("rec-control-btn")
      .styleJs({ marginLeft: "1rem", color: "#ff5555" })
      .html('<ion-icon name="close"></ion-icon>')
      .appendTo(controlsRight)
      .on("click", (e) => {
        e.stopPropagation();
        this.ctx.root.recordings.closeRecordingPlayer();
      });

    dom.recPlayerOverlay.on("mousemove", () => {
      if (this.ctx.state.isPlayingRecording) {
        this.ctx.root.recordings.triggerRecOsd();
      }
    });

    dom.recVideoPlayer.on("play", () =>
      dom.recPlayBtn.html('<ion-icon name="pause"></ion-icon>'),
    );
    dom.recVideoPlayer.on("pause", () =>
      dom.recPlayBtn.html('<ion-icon name="play"></ion-icon>'),
    );

    dom.recVideoPlayer.on("timeupdate", () => {
      if (isDragging) return;

      const curr = dom.recVideoPlayer.elm.currentTime;
      const tot = dom.recVideoPlayer.elm.duration || 1;

      dom.recVideoProgressFill.styleJs({ width: `${(curr / tot) * 100}%` });
      dom.recVideoTime.text(`${formatTime(curr)} / ${formatTime(tot)}`);
    });

    dom.recVideoPlayer.on("ended", () =>
      this.ctx.root.recordings.closeRecordingPlayer(),
    );
  }

  buildSessionsUI() {
    const dom = this.ctx.dom;
    dom.sessionModal = new Html("div")
      .classOn("session-modal", "hidden")
      .appendTo(this.ctx.wrapper);
    dom.sessionModal.on("click", (e) => {
      if (e.target === dom.sessionModal.elm)
        this.ctx.root.sessions.toggleSessionModal(false);
    });

    dom.sessionBox = new Html("div")
      .classOn("session-box")
      .appendTo(dom.sessionModal);
    dom.sessionHeader = new Html("div")
      .classOn("session-header")
      .appendTo(dom.sessionBox);
    dom.sessionContentArea = new Html("div")
      .classOn("session-content-area")
      .appendTo(dom.sessionBox);
  }

  buildAccountUI() {
    const dom = this.ctx.dom;
    dom.accountModal = new Html("div")
      .classOn("session-modal", "account-modal", "hidden")
      .appendTo(this.ctx.wrapper);
    dom.accountModal.on("click", (e) => {
      if (e.target === dom.accountModal.elm)
        this.ctx.root.account.toggleAccountModal(false);
    });

    dom.accountBox = new Html("div")
      .classOn("session-box", "account-box")
      .appendTo(dom.accountModal);
    dom.accountHeader = new Html("div")
      .classOn("session-header")
      .appendTo(dom.accountBox);
    dom.accountContentArea = new Html("div")
      .classOn("session-content-area", "account-content-area")
      .appendTo(dom.accountBox);
  }

  buildStreamUI() {
    const dom = this.ctx.dom;
    dom.streamModal = new Html("div")
      .classOn("stream-modal", "hidden")
      .appendTo(this.ctx.wrapper);

    dom.streamModal.on("click", (e) => {
      if (e.target === dom.streamModal.elm)
        this.ctx.modules.stream.toggleStreamModal(false);
    });

    dom.streamBox = new Html("div")
      .classOn("stream-box")
      .appendTo(dom.streamModal);

    dom.streamHeader = new Html("div")
      .classOn("stream-header")
      .appendTo(dom.streamBox);

    dom.streamContentArea = new Html("div")
      .classOn("stream-content-area")
      .appendTo(dom.streamBox);

    dom.streamFooter = new Html("div")
      .classOn("stream-footer", "hidden")
      .appendTo(dom.streamBox);
  }

  buildSessionChatUI() {
    const dom = this.ctx.dom;
    dom.sessionChatContainer = new Html("div")
      .classOn("session-chat-container", "hidden")
      .appendTo(this.ctx.wrapper);
    dom.sessionChatMessages = new Html("div")
      .classOn("session-chat-messages")
      .appendTo(dom.sessionChatContainer);
    dom.sessionChatInputContainer = new Html("div")
      .classOn("session-chat-input-container")
      .appendTo(dom.sessionChatContainer);

    dom.sessionChatMode = new Html("div")
      .classOn("session-chat-mode", "mode-chat")
      .text("CHAT")
      .appendTo(dom.sessionChatInputContainer)
      .on("click", (e) => {
        e.stopPropagation();
        this.ctx.state.chatInputMode =
          this.ctx.state.chatInputMode === "chat" ? "cheer" : "chat";
        dom.sessionChatMode.text(
          this.ctx.state.chatInputMode === "chat" ? "CHAT" : "CHEER",
        );
        dom.sessionChatMode.elm.className = `session-chat-mode mode-${this.ctx.state.chatInputMode}`;
        dom.sessionChatInput.elm.focus();
      });

    dom.sessionChatInput = new Html("input")
      .classOn("session-chat-input")
      .attr({ type: "text", placeholder: "Press 'Tab' to cheer/chat" })
      .appendTo(dom.sessionChatInputContainer);
    this.ctx.state.chatInputMode = "chat";

    dom.sessionChatInput.on("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        this.ctx.root.sessions.submitSessionChat();
      } else if (e.key === "Escape") {
        e.preventDefault();
        dom.sessionChatInput.elm.blur();
      } else if (e.key === "Tab") {
        e.preventDefault();
        this.ctx.state.chatInputMode =
          this.ctx.state.chatInputMode === "chat" ? "cheer" : "chat";
        dom.sessionChatMode.text(
          this.ctx.state.chatInputMode === "chat" ? "CHAT" : "CHEER",
        );
        dom.sessionChatMode.elm.className = `session-chat-mode mode-${this.ctx.state.chatInputMode}`;
      }
    });

    dom.sessionChatInput.on("focus", () =>
      dom.sessionChatContainer.classOn("focused"),
    );
    dom.sessionChatInput.on("blur", () => {
      dom.sessionChatContainer.classOff("focused");
      dom.sessionChatInput.elm.value = "";
    });
  }

  buildQR() {
    const dom = this.ctx.dom;
    dom.qrContainer = new Html("div")
      .classOn("qr-code-container")
      .appendTo(this.ctx.wrapper);

    const counterBadge = new Html("div")
      .classOn("qr-counter-badge")
      .appendTo(dom.qrContainer);
    counterBadge.html(
      `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg>`,
    );
    dom.qrConnectedCount = new Html("span").text("0").appendTo(counterBadge);

    const imgWrapper = new Html("div")
      .classOn("qr-image-wrapper")
      .appendTo(dom.qrContainer);
    new Html("img").appendTo(imgWrapper);

    if (this.ctx.config.displayQrCode === false) {
      dom.qrContainer.classOn("hidden");
    } else {
      this.ctx.root.network.refreshQRCode();
    }

    this.ctx.root.network.updateRemoteCount();
  }

  setMode(newMode) {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const wrapper = this.ctx.wrapper;

    const prevMode = state.mode;
    state.mode = newMode;
    this.ctx.root.musicBox?.onModeChanged?.(newMode);
    wrapper.classOff(
      "mode-menu",
      "mode-player",
      "mode-yt-search",
      "mode-player-youtube",
      "mode-setup",
    );
    wrapper.classOn(`mode-${newMode}`);

    if (prevMode === "menu" && newMode === "player") {
      const source = this.menuTransitionSource || "none";
      this.menuTransitionSource = null;

      if (source === "number") {
        dom.songListContainer.classOn("hidden");
        dom.bottomActions.classOn("hidden");
        dom.overlay.classOn("zoom-out-active", "zoom-out-number");
      } else if (source === "list") {
        dom.mainContent.classOn("hidden");
        dom.bottomActions.classOn("hidden");
        dom.overlay.classOn("zoom-out-active", "zoom-out-list");
      } else {
        dom.overlay.classOn("hidden");
      }

      if (this._menuExitTimer) clearTimeout(this._menuExitTimer);
      this._menuExitTimer = setTimeout(() => {
        this._menuExitTimer = null;
        dom.overlay.classOn("hidden");
        dom.overlay.classOff(
          "zoom-out-active",
          "zoom-out-number",
          "zoom-out-list",
        );
        dom.mainContent.classOff("hidden");
        dom.songListContainer.classOff("hidden");
        dom.bottomActions.classOff("hidden");
      }, 600);
    } else {
      if (this._menuExitTimer) {
        clearTimeout(this._menuExitTimer);
        this._menuExitTimer = null;
      }
      dom.overlay.classOff(
        "zoom-out-active",
        "zoom-out-number",
        "zoom-out-list",
      );
      dom.mainContent.classOff("hidden");
      dom.songListContainer.classOff("hidden");
      dom.bottomActions.classOff("hidden");
      dom.overlay.classOn("hidden");
    }

    dom.playerUi.classOn("hidden");
    if (dom.setupScreen) dom.setupScreen.classOn("hidden");

    if (state.isSearchOverlayVisible) this.toggleSearchOverlay(false);
    if (state.isQueueOverlayVisible) this.toggleQueueOverlay(false);

    if (newMode !== "yt-search") {
      this.ctx.root.library.cancelPendingSearch?.();
    }

    if (
      newMode !== "yt-search" &&
      this.ctx.root.library.ytSearchAbortController
    ) {
      this.ctx.root.library.ytSearchAbortController.abort();
      this.ctx.root.library.ytSearchAbortController = null;
    }

    if (newMode === "setup") {
      dom.setupScreen.classOff("hidden");
      this.ctx.modules.infoBar.hideBar();
      this.ctx.root.setup.open();
    } else if (newMode === "menu") {
      state.songsPlayedInSession = 0;
      window.obs?.triggerState?.("idle");
      if (this._menuExitTimer) {
        clearTimeout(this._menuExitTimer);
        this._menuExitTimer = null;
      }
      dom.overlay.classOff(
        "hidden",
        "zoom-out-active",
        "zoom-out-number",
        "zoom-out-list",
      );
      dom.mainContent.classOff("hidden");
      dom.songListContainer.classOff("hidden");
      dom.bottomActions.classOff("hidden");
      state.showSongList = false;
      dom.searchInput.elm.blur();
      this.ctx.modules.infoBar.hideBar();
      this.updateMenuUI();
      if (state.isTypingNumber && state.numberEntryInInfoBar) {
        this.ctx.root.input?._updateMenuNumberUI?.(false);
      }
      setTimeout(() => {
        if (state.scoreSkipped) state.scoreSkipped = false;
      }, 5000);
    } else if (newMode === "player") {
      dom.playerUi.classOff("hidden");
      this.ctx.modules.infoBar.showDefault();
    } else if (newMode === "yt-search") {
      if (state.currentSongIsMultiplexed)
        this.ctx.services.Forte.togglePianoRollVisibility(false);
      if (state.numberEntryInInfoBar) this.ctx.modules.infoBar.hideBar();
      this.renderSearchResults(true);
      dom.searchInput.elm.focus();
      dom.searchInput.elm.select();
    }
  }

  updateMenuUI(preventScroll = false) {
    this._pendingPreventScroll = preventScroll;
    if (this._menuUpdateRafId) return;

    this._menuUpdateRafId = requestAnimationFrame(() => {
      this._menuUpdateRafId = null;
      const state = this.ctx.state;
      const dom = this.ctx.dom;

      if (state.mode !== "menu") return;

      const currentPreventScroll = this._pendingPreventScroll;
      const isInfoBarNumberEntry =
        state.isTypingNumber && state.numberEntryInInfoBar;
      const isIdling =
        !state.showSongList && !state.isTypingNumber && state.mode === "menu";
      const isStandbyVisible =
        isIdling || (isInfoBarNumberEntry && !state.showSongList);

      if (isStandbyVisible) {
        dom.idleHint[isIdling ? "classOff" : "classOn"]("hidden");
        if (this.idleState === "newsong") {
          dom.standbyScreen.classOn("hidden");
          dom.idleGreetingScreen.classOn("hidden");
          dom.newSongScreen.classOff("hidden");
          dom.newSongScreen.styleJs({ opacity: 1 });
        } else if (this.idleState === "bumper") {
          dom.newSongScreen.classOn("hidden");
          dom.idleGreetingScreen.classOn("hidden");
          dom.standbyScreen.classOff("hidden");
          dom.standbyBumper.classOff("hidden");
          dom.standbyScreen.classOn("has-bumper-image");
          dom.standbyText.classOn("hidden");
          dom.standbyBumper.styleJs({ opacity: 1 });
        } else if (this.idleState === "greeting") {
          dom.standbyScreen.classOn("hidden");
          dom.newSongScreen.classOn("hidden");
          dom.idleGreetingScreen.classOff("hidden");
          dom.idleGreetingScreen.styleJs({ opacity: 1 });
        } else {
          dom.newSongScreen.classOn("hidden");
          dom.idleGreetingScreen.classOn("hidden");
          dom.standbyScreen.classOff("hidden", "has-bumper-image");
          dom.standbyBumper.classOn("hidden");
          dom.standbyText.classOff("hidden");
        }

        this.ctx.wrapper.classOff("is-typing");
        dom.mainContent.classOn("hidden");
        dom.songListContainer.classOn("hidden");
        dom.bottomActions.classOn("hidden");
        dom.numberDisplay.text("");
        dom.songTitle.text("");
        dom.songArtist.text("");
        return;
      }

      dom.idleHint.classOn("hidden");
      dom.standbyScreen.classOn("hidden");
      dom.newSongScreen.classOn("hidden");
      dom.idleGreetingScreen.classOn("hidden");
      dom.standbyBumper.styleJs({ opacity: 0 });
      dom.newSongScreen.styleJs({ opacity: 0 });
      dom.idleGreetingScreen.styleJs({ opacity: 0 });

      dom.mainContent.classOff("hidden");
      dom.songListContainer.classOff("hidden");
      dom.bottomActions.classOff("hidden");
      this.ctx.wrapper[
        state.isTypingNumber && !state.numberEntryInInfoBar
          ? "classOn"
          : "classOff"
      ]("is-typing");

      const code = state.songNumber;

      let activeSong =
        state.songNumber.length > 0
          ? findSongByCode(state.songMap, code)
          : state.highlightedIndex >= 0
            ? state.songList[state.highlightedIndex]
            : null;

      dom.numberDisplay.text(
        state.songNumber.length > 0
          ? code.padStart(6, "0")
          : activeSong
            ? String(activeSong.code).padStart(6, "0")
            : "",
      );
      dom.numberDisplay[activeSong ? "classOn" : "classOff"]("active");
      dom.songTitle.clear();

      if (activeSong) {
        const fmt = this.ctx.root.library.getFormatInfo(activeSong);
        new FormatBadge({
          label: fmt.label,
          color: fmt.color,
          style: {
            fontSize: "0.5em",
            fontFamily: "Rajdhani",
            verticalAlign: "middle",
            marginRight: "1rem",
            transform: "translateY(-0.1rem)",
            display: "inline-block",
            paddingLeft: "0.5em",
            paddingRight: "0.5em",
          },
        }).appendTo(dom.songTitle);
        new Html("span")
          .text(activeSong.title)
          .styleJs({ verticalAlign: "middle" })
          .appendTo(dom.songTitle);
      } else if (state.songNumber.length === 6) {
        dom.songTitle.text("Song Not Found");
      }
      dom.songArtist.text(activeSong ? activeSong.artist : "");

      if (state.showSongList) {
        if (
          !currentPreventScroll &&
          !state.isTypingNumber &&
          state.highlightedIndex >= 0
        ) {
          const itemTop = state.highlightedIndex * this.ITEM_HEIGHT;
          const itemBottom = itemTop + this.ITEM_HEIGHT;
          const container = dom.songListContainer.elm;
          const innerOffset = dom.listInner.elm.offsetTop;
          const actualItemTop = itemTop + innerOffset;
          const actualItemBottom = itemBottom + innerOffset;
          const viewTop = container.scrollTop;
          const viewBottom = viewTop + container.clientHeight;
          const headerSafeZone = 40;
          const bottomPadding = 24;

          if (state.highlightedIndex === 0) {
            container.scrollTop = 0;
          } else if (state.highlightedIndex === state.songList.length - 1) {
            container.scrollTop = container.scrollHeight;
          } else if (actualItemTop < viewTop + headerSafeZone) {
            container.scrollTop = actualItemTop - headerSafeZone;
          } else if (actualItemBottom > viewBottom - bottomPadding) {
            container.scrollTop =
              actualItemBottom - container.clientHeight + bottomPadding;
          }
        }

        dom.listInner.styleJs({
          height: `${state.songList.length * this.ITEM_HEIGHT}px`,
        });
        this.renderVirtualList();

        for (const [idx, item] of this.visibleItemsMap.entries()) {
          item[idx === state.highlightedIndex ? "classOn" : "classOff"](
            "highlighted",
          );
        }
      }
    });
  }

  renderVirtualList() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    if (state.mode !== "menu" || !state.showSongList) return;

    const scrollTop = dom.songListContainer.elm.scrollTop;
    const viewportHeight = dom.songListContainer.elm.clientHeight;

    const startIndex = Math.max(
      0,
      Math.floor(scrollTop / this.ITEM_HEIGHT) - 5,
    );
    const endIndex = Math.min(
      state.songList.length - 1,
      Math.ceil((scrollTop + viewportHeight) / this.ITEM_HEIGHT) + 5,
    );

    for (const [index, itemEl] of this.visibleItemsMap.entries()) {
      if (index < startIndex || index > endIndex) {
        itemEl.cleanup();
        this.visibleItemsMap.delete(index);
      }
    }

    for (let i = startIndex; i <= endIndex; i++) {
      if (!this.visibleItemsMap.has(i)) {
        const song = state.songList[i];
        const fmt = this.ctx.root.library.getFormatInfo(song);
        const item = new SongListItem({
          song,
          format: fmt,
          top: i * this.ITEM_HEIGHT,
          height: this.ITEM_HEIGHT,
          highlighted: i === state.highlightedIndex,
        });

        item.on("click", () => {
          this.menuTransitionSource = "list";
          state.songNumber = "";
          state.isTypingNumber = false;

          if (
            !state.isSessionActive &&
            !this.ctx.root.retail?.authorizeAndConsume("HOST")
          ) {
            this.ctx.root.retail?.showInsufficient("play song");
            return;
          }

          this.ctx.root.playback.requestSong(song);

          if (state.isSessionActive && state.numberEntryInInfoBar) {
            this.ctx.modules.infoBar.showDefault();
          }
        });

        item.appendTo(dom.listInner);
        this.visibleItemsMap.set(i, item);
      }
    }
  }

  /**
   * Builds a footer hint row (key + label) shared by the Search and
   * Reservation Queue panels.
   *
   * @param {Html} container
   * @param {{key: string, label: string}[]} hints
   */
  buildResHints(container, hints) {
    for (const { key, label } of hints) {
      const hint = new Html("span").classOn("res-hint").appendTo(container);
      new Html("kbd").text(key).appendTo(hint);
      new Html("span").classOn("res-hint-label").text(label).appendTo(hint);
    }
  }

  buildSearchFormatChips() {
    const dom = this.ctx.dom;
    this.searchFormatChips = [];

    const addChip = ({ label, name, color = null, value }) => {
      const chip = new Button({
        label,
        className: "search-filter-chip",
        title: name,
        ariaLabel: `Filter by ${name}`,
        onClick: () => this.setSearchFormatFilter(value),
      });
      if (color) {
        new Html("span")
          .classOn("search-filter-dot")
          .styleJs({ backgroundColor: color })
          .prependTo(chip);
      }
      chip.appendTo(dom.searchFormatFilters);
      this.searchFormatChips.push({ chip, value, label, color });
    };

    addChip({ label: "ALL", name: "All formats", value: null });
    FORMAT_FILTERS.forEach(({ label, name, color }) => {
      addChip({ label, name, color, value: label });
    });

    this.updateSearchFormatChips();
  }

  /**
   * Applies and renders a search format filter.
   *
   * @param {string|null} value - Format label, or null for all formats.
   */
  setSearchFormatFilter(value) {
    const state = this.ctx.state;
    state.searchFormatFilter = value;
    state.highlightedSearchIndex = -1;
    this.updateSearchFormatChips();
    this.renderSearchResults(true);
    this.ctx.dom.searchInput?.elm?.focus();
  }

  /**
   * Moves the Search format filter forward or backward, wrapping around.
   * Used by the Tab / Shift+Tab keyboard shortcut.
   *
   * @param {number} [direction=1] - 1 for next, -1 for previous.
   */
  cycleSearchFormatFilter(direction = 1) {
    const values = [null, ...FORMAT_FILTERS.map(({ label }) => label)];
    const current = this.ctx.state.searchFormatFilter ?? null;
    const index = values.indexOf(current);
    const nextIndex =
      (index + (direction < 0 ? -1 : 1) + values.length) % values.length;
    this.setSearchFormatFilter(values[nextIndex]);
  }

  updateSearchFormatChips() {
    const active = this.ctx.state.searchFormatFilter ?? null;
    (this.searchFormatChips || []).forEach(({ chip, value }) => {
      const isActive = value === active;
      chip[isActive ? "classOn" : "classOff"]("active");
      chip.attr({ "aria-pressed": isActive ? "true" : "false" });
    });
  }

  toggleQueueOverlay(visible) {
    const state = this.ctx.state;
    const wrapper = this.ctx.wrapper;

    if (state.currentSongIsMultiplexed)
      this.ctx.services.Forte.togglePianoRollVisibility(!visible);

    state.isQueueOverlayVisible = visible;

    if (visible) {
      wrapper.classOn("queue-overlay-active");
      state.highlightedQueueIndex = -1;
      state.isQueueDeleteHighlighted = false;
      this.ctx.dom.queueList.elm.scrollTop = 0;
      this.renderQueue();
    } else {
      wrapper.classOff("queue-overlay-active");
      state.highlightedQueueIndex = -1;
      state.isQueueDeleteHighlighted = false;
    }
  }

  renderQueue() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    dom.queueList.clear();

    const queue = state.isSessionActive
      ? this.ctx.services.SessionsSvc?.state?.queue || []
      : state.reservationQueue;

    if (queue.length === 0) {
      new Html("div")
        .classOn("res-empty")
        .text("No songs in the reservation queue.")
        .appendTo(dom.queueList);
      state.highlightedQueueIndex = -1;
      this.updateQueueFooter();
      return;
    }

    queue.forEach((song, idx) => {
      const formats = this.ctx.root.library.getFormatInfos(song);

      new QueueListItem({
        song,
        formats,
        index: idx,
        total: queue.length,
        showActions: !state.isSessionActive,
        highlighted: idx === state.highlightedQueueIndex,
        onClick: () => {
          state.highlightedQueueIndex = idx;
          this.updateQueueHighlight();
        },
        onMoveUp: () => {
          if (idx > 0) this.moveQueueSong(idx, idx - 1);
        },
        onMoveDown: () => {
          if (idx < queue.length - 1) this.moveQueueSong(idx, idx + 1);
        },
        onDelete: () => {
          state.reservationQueue.splice(idx, 1);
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

          this.ctx.modules.infoBar.showTemp("QUEUE", "Song removed.", 2000);
          setTimeout(() => this.ctx.modules.infoBar.showDefault(), 2000);
          this.renderQueue();
        },
      }).appendTo(dom.queueList);
    });

    if (state.highlightedQueueIndex >= queue.length) {
      state.highlightedQueueIndex = queue.length - 1;
    }
    this.updateQueueHighlight();
  }

  moveQueueSong(fromIndex, toIndex) {
    const state = this.ctx.state;
    const result = this.ctx.root.moveQueueSong?.(fromIndex, toIndex);

    if (!result?.success || !result.moved) return result;

    state.highlightedQueueIndex = result.to;
    state.isQueueDeleteHighlighted = false;
    this.renderQueue();
    return result;
  }

  updateQueueFooter() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    if (!dom.queuePageCounter) return;

    const sessionState = this.ctx.services.SessionsSvc?.state;
    const isSession = Boolean(state.isSessionActive && sessionState);
    const queue = isSession
      ? sessionState.queue || []
      : state.reservationQueue || [];
    const played = isSession
      ? Number(sessionState.songsPlayed) || 0
      : Number(state.songsPlayedInSession) || 0;
    const total = played + queue.length;

    dom.queuePageCounter.text(
      `${String(played).padStart(3, "0")}/${String(total).padStart(3, "0")}`,
    );
  }

  updateQueueHighlight() {
    this.updateQueueFooter();
    const container = this.ctx.dom.queueList.elm;
    const items = this.ctx.dom.queueList.qsa(".queue-result-item");
    items.forEach((item, idx) => {
      const isHighlighted = idx === this.ctx.state.highlightedQueueIndex;
      item[isHighlighted ? "classOn" : "classOff"]("highlighted");

      const delBtn = item.elm.querySelector(".queue-del-btn");
      if (delBtn) {
        if (isHighlighted && this.ctx.state.isQueueDeleteHighlighted) {
          delBtn.classList.add("focused");
        } else {
          delBtn.classList.remove("focused");
        }
      }

      if (isHighlighted) {
        if (idx === 0) container.scrollTop = 0;
        else if (idx === items.length - 1)
          container.scrollTop = container.scrollHeight;
        else item.elm.scrollIntoView({ block: "nearest" });
      }
    });
  }

  toggleSearchOverlay(visible) {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const wrapper = this.ctx.wrapper;

    if (state.currentSongIsMultiplexed)
      this.ctx.services.Forte.togglePianoRollVisibility(!visible);
    state.isSearchOverlayVisible = visible;

    if (visible) {
      wrapper.classOn("search-overlay-active");
      if (state.mode === "player") wrapper.classOn("in-game-search-active");

      state.highlightedSearchIndex = -1;
      this.renderSearchResults(true);
      dom.searchInput.elm.focus();
      dom.searchInput.elm.select();
    } else {
      this.ctx.root.library.cancelPendingSearch?.();
      state.highlightedSearchIndex = -1;
      wrapper.classOff("search-overlay-active", "in-game-search-active");
      dom.searchWindow.classOff("has-results");
      dom.searchInput.elm.blur();
      if (state.mode === "player") this.ctx.modules.infoBar.showDefault();
    }
  }

  /**
   * Returns the number of rows currently shown in the Search list.
   * @returns {number}
   */
  getSearchResultCount() {
    return this._searchViewList ? this._searchViewList.length : 0;
  }

  /**
   * Returns the row object at the given index of the current Search list.
   * @param {number} index
   * @returns {Object|null}
   */
  getSearchResultAt(index) {
    return this._searchViewList?.[index] ?? null;
  }

  renderSearchResults(resetScroll = false) {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    if (!dom.searchResultsContainer || !dom.searchResultsInner) return;

    const query = (dom.searchInput?.getValue() || "").trim();
    const base = query ? state.searchResults || [] : state.songList || [];
    const formatFilter = state.searchFormatFilter || null;
    const list = formatFilter
      ? base.filter((song) =>
          this.ctx.root.library
            .getFormatInfos(song)
            .some((format) => format.label === formatFilter),
        )
      : base;

    const renderKey = `${query}\u0000${formatFilter ?? ""}`;
    const keyChanged = renderKey !== this._searchLastKey;
    this._searchLastKey = renderKey;

    this._searchViewList = list;
    this.searchVisibleItems = new Map();

    dom.searchResultsContainer.clear();
    dom.searchResultsInner = new Html("div")
      .classOn("search-results-inner")
      .styleJs({
        position: "relative",
        width: "100%",
        height: `${list.length * this.SEARCH_ROW_HEIGHT}px`,
      })
      .appendTo(dom.searchResultsContainer);

    if (resetScroll || keyChanged) {
      dom.searchResultsContainer.elm.scrollTop = 0;
    }

    if (!list.length) {
      const message = state.isSearching
        ? "Searching..."
        : query
          ? "No results found."
          : formatFilter
            ? "No songs in this format."
            : "No songs found.";
      new Html("div")
        .classOn("res-empty")
        .text(message)
        .appendTo(dom.searchResultsContainer);
      dom.searchWindow.classOff("has-results");
      state.highlightedSearchIndex = -1;
      return;
    }

    dom.searchWindow.classOn("has-results");

    if (state.highlightedSearchIndex >= list.length) {
      state.highlightedSearchIndex = -1;
    }

    this.renderSearchWindow();
    this.updateSearchHighlight();
  }

  /**
   * Renders only the visible rows of the Search list.
   */
  renderSearchWindow() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const container = dom.searchResultsContainer?.elm;
    const inner = dom.searchResultsInner?.elm;
    if (!container || !inner || !this._searchViewList) return;

    const list = this._searchViewList;
    const rowHeight = this.SEARCH_ROW_HEIGHT;
    const scrollTop = container.scrollTop;
    const viewportHeight = container.clientHeight || rowHeight * 10;
    const startIndex = Math.max(0, Math.floor(scrollTop / rowHeight) - 4);
    const endIndex = Math.min(
      list.length - 1,
      Math.ceil((scrollTop + viewportHeight) / rowHeight) + 4,
    );

    for (const [index, item] of this.searchVisibleItems.entries()) {
      if (index < startIndex || index > endIndex) {
        item.cleanup();
        this.searchVisibleItems.delete(index);
      }
    }

    for (let i = startIndex; i <= endIndex; i++) {
      if (this.searchVisibleItems.has(i)) continue;
      const res = list[i];
      const formats = this.ctx.root.library.getFormatInfos(res);
      const item = new SearchResultItem({
        result: res,
        formats,
        top: i * rowHeight,
        height: rowHeight,
        highlighted: i === state.highlightedSearchIndex,
        onClick: () => {
          state.highlightedSearchIndex = i;
          this.ctx.root.input.handleEnter();
        },
      });
      item.appendTo(inner);
      this.searchVisibleItems.set(i, item);
    }
  }

  updateSearchHighlight() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const index = state.highlightedSearchIndex;
    const list = this._searchViewList || [];

    if (index >= 0 && index < list.length && dom.searchResultsContainer?.elm) {
      const container = dom.searchResultsContainer.elm;
      const rowHeight = this.SEARCH_ROW_HEIGHT;
      const rowTop = index * rowHeight;
      const rowBottom = rowTop + rowHeight;
      const viewTop = container.scrollTop;
      const viewBottom = viewTop + container.clientHeight;
      if (index === 0) container.scrollTop = 0;
      else if (index === list.length - 1)
        container.scrollTop = container.scrollHeight;
      else if (rowTop < viewTop) container.scrollTop = rowTop;
      else if (rowBottom > viewBottom)
        container.scrollTop = rowBottom - container.clientHeight;
      this.renderSearchWindow();
    }

    if (!this.searchVisibleItems) return;
    for (const [i, item] of this.searchVisibleItems.entries()) {
      item.setHighlighted(i === index);
    }
  }

  buildLyricCustomizerUI() {
    const dom = this.ctx.dom;
    dom.lyricCustomizer = new Html("div")
      .classOn("lyric-customizer-overlay")
      .appendTo(this.ctx.wrapper);

    dom.lyricCustomizerWindow = new Html("div")
      .classOn("lyric-customizer-window")
      .appendTo(dom.lyricCustomizer);

    const header = new Html("div")
      .classOn("lyric-customizer-header", "res-header")
      .appendTo(dom.lyricCustomizerWindow);

    new Html("ion-icon")
      .classOn("res-header-icon")
      .attr({ name: "options" })
      .appendTo(header);

    dom.lyricCustomizerTitle = new Html("div")
      .classOn("lyric-customizer-title", "res-header-title")
      .text("Lyric Display Settings")
      .appendTo(header);

    new Html("div").classOn("res-header-spacer").appendTo(header);

    new IconButton({
      icon: "close",
      className: ["lyric-customizer-close", "queue-close-btn"],
      ariaLabel: "Close lyric display settings",
      onClick: () => {
        if (
          this.ctx.state.lyricCustomizerView === "fonts" ||
          this.ctx.state.lyricCustomizerView === "colors"
        ) {
          this.ctx.state.lyricCustomizerView = "main";
          this.renderLyricCustomizer();
        } else {
          this.toggleLyricCustomizer(false);
        }
      },
    }).appendTo(header);

    dom.lyricCustomizerBody = new Html("div")
      .classOn("lyric-customizer-body")
      .appendTo(dom.lyricCustomizerWindow);
    attachScrollScrim(dom.lyricCustomizerBody);

    const footer = new Html("div")
      .classOn("lyric-customizer-footer", "res-footer")
      .appendTo(dom.lyricCustomizerWindow);

    new Html("div").classOn("res-footer-spacer").appendTo(footer);

    dom.lyricCustomizerFooterText = new Html("div")
      .classOn("res-footer-hints")
      .appendTo(footer);

    this.setLyricCustomizerHints([
      { key: "▲ ▼", label: "Select" },
      { key: "◀ ▶", label: "Adjust" },
      { key: "ENTER", label: "Open" },
      { key: "L / ESC", label: "Close" },
    ]);
  }

  setLyricCustomizerHints(hints) {
    const container = this.ctx.dom.lyricCustomizerFooterText;
    if (!container) return;
    container.clear();
    this.buildResHints(container, hints);
  }

  toggleLyricCustomizer(visible) {
    const state = this.ctx.state;
    const dom = this.ctx.dom;
    const wrapper = this.ctx.wrapper;

    const shouldShow =
      visible !== undefined ? visible : !state.isLyricCustomizerVisible;

    if (
      shouldShow &&
      (!state.mode.startsWith("player") ||
        state.isTransitioning ||
        state.currentSongIsStandaloneVideo)
    ) {
      return;
    }

    state.isLyricCustomizerVisible = shouldShow;

    if (shouldShow) {
      wrapper.classOn("lyric-customizer-active");
      state.lyricCustomizerView = "main";

      if (!state.isInterludeActive && dom.lyricsCanvas) {
        dom.lyricsCanvas.styleJs({ opacity: "1" });
      }

      this.renderLyricCustomizer();
    } else {
      state.lyricCustomizerView = "main";
      wrapper.classOff("lyric-customizer-active");
    }
  }

  renderLyricCustomizer() {
    const dom = this.ctx.dom;
    const state = this.ctx.state;
    if (!dom.lyricCustomizerBody) return;

    if (state.lyricCustomizerView === "fonts") {
      this.renderLyricFontPicker();
      return;
    }

    if (state.lyricCustomizerView === "colors") {
      this.renderLyricColorPicker();
      return;
    }

    if (dom.lyricCustomizerTitle)
      dom.lyricCustomizerTitle.text("Lyric Display Settings");
    this.setLyricCustomizerHints([
      { key: "▲ ▼", label: "Select" },
      { key: "◀ ▶", label: "Adjust" },
      { key: "ENTER", label: "Open" },
      { key: "L / ESC", label: "Close" },
    ]);

    const previousScroll = dom.lyricCustomizerBody.elm.scrollTop;
    dom.lyricCustomizerBody.clear();

    const currentFont = state.lyricFontFamily || "Radio Canada";
    const currentMargin = Number(state.lyricBottomMargin) || 0;
    const currentAlignment = state.lyricAlignment || "center";
    const activeIdx = Number(state.lyricCustomizerIndex) || 0;
    const savedColors = this.ctx.config.videoConfig?.lyricColors || {};

    const options = [
      {
        id: "fontFamily",
        type: "action",
        label: "Font Family",
        value: currentFont,
        display: currentFont,
      },
      {
        id: "colors",
        type: "action",
        label: "Lyric Colors",
        value: "colors",
        display: "Palette",
      },
      {
        id: "fontSize",
        type: "range",
        label: "Lyric Font Size",
        min: 0.7,
        max: 1.5,
        value: Number(state.lyricFontSizeScale) || 1.0,
        display: `${Math.round((Number(state.lyricFontSizeScale) || 1.0) * 100)}%`,
      },
      {
        id: "lineGap",
        type: "range",
        label: "Line Spacing",
        min: 0.5,
        max: 2.0,
        value: Number(state.lyricLineGapScale) || 1.0,
        display: `${Math.round((Number(state.lyricLineGapScale) || 1.0) * 100)}%`,
      },
      {
        id: "bottomMargin",
        type: "range",
        label: "Bottom Margin",
        min: -150,
        max: 150,
        value: currentMargin,
        display: `${currentMargin > 0 ? "+" : ""}${currentMargin}px`,
      },
      {
        id: "alignment",
        type: "select",
        label: "Line Alignment",
        value: currentAlignment,
        display:
          currentAlignment === "alternating"
            ? "Left / Right"
            : currentAlignment === "compact"
              ? "Compact L/R"
              : "Center",
      },
    ];

    options.forEach((opt, idx) => {
      const isFocused = idx === activeIdx;
      const row = new Html("div")
        .classOn("lyric-customizer-item")
        .appendTo(dom.lyricCustomizerBody);

      if (isFocused) row.classOn("active");

      new Html("div")
        .classOn("lyric-customizer-label")
        .text(opt.label)
        .appendTo(row);

      const valArea = new Html("div")
        .classOn("lyric-customizer-value-area")
        .appendTo(row);

      if (opt.id === "fontFamily") {
        row.on("click", () => {
          state.lyricCustomizerIndex = idx;
          this.openLyricFontPicker();
        });

        valArea.html(`
          <span class="customizer-val-text select-text" style="flex: 1; text-align: right; font-family: '${opt.value}', 'Rajdhani', sans-serif;">${opt.display}</span>
          <span style="opacity: 0.5; font-size: 0.85em; margin-left: 6px; color: #89cff0;">↵</span>
        `);
      } else if (opt.id === "colors") {
        row.on("click", () => {
          state.lyricCustomizerIndex = idx;
          this.openLyricColorPicker();
        });

        const previewDots = ["default", "m", "f"]
          .map((roleId) => {
            const cKey =
              savedColors[roleId] ||
              (roleId === "m" ? "blue" : roleId === "f" ? "yellow" : "white");
            const hex = COLOR_PALETTES[cKey]?.main || "#ffffff";
            return `<span style="width: 12px; height: 12px; border-radius: 50%; background: ${hex}; display: inline-block; box-shadow: 0 0 5px ${hex}88;"></span>`;
          })
          .join("");

        valArea.html(`
          <div style="display: flex; align-items: center; gap: 6px; margin-right: 8px;">${previewDots}</div>
          <span class="customizer-val-text" style="color: #89cff0;">Palette</span>
          <span style="opacity: 0.5; font-size: 0.85em; margin-left: 6px; color: #89cff0;">↵</span>
        `);
      } else if (opt.id === "alignment") {
        row.on("click", () => {
          state.lyricCustomizerIndex = idx;
          this.adjustLyricCustomizer(1);
        });

        valArea.html(`
    <span class="customizer-arrow">◀</span>
    <span class="customizer-val-text" style="min-width: 130px; text-align: center; color: #89cff0; font-weight: 700;">${opt.display}</span>
    <span class="customizer-arrow">▶</span>
  `);

        valArea.elm.querySelectorAll(".customizer-arrow").forEach((arrowEl) => {
          arrowEl.addEventListener("click", (ev) => {
            ev.stopPropagation();
            state.lyricCustomizerIndex = idx;
            this.adjustLyricCustomizer(
              arrowEl.textContent.includes("◀") ? -1 : 1,
            );
          });
        });
      } else {
        row.on("click", () => {
          state.lyricCustomizerIndex = idx;
          this.renderLyricCustomizer();
        });

        const pct = Math.max(
          0,
          Math.min(100, ((opt.value - opt.min) / (opt.max - opt.min)) * 100),
        );

        const slider = new ProgressBar({ value: pct });

        valArea.html(`
          <span class="customizer-arrow">◀</span>
          ${slider.elm.outerHTML}
          <span class="customizer-val-text">${opt.display}</span>
          <span class="customizer-arrow">▶</span>
        `);
      }
    });

    const bodyEl = dom.lyricCustomizerBody.elm;
    bodyEl.scrollTop = previousScroll;
    if (activeIdx === 0) bodyEl.scrollTop = 0;
    else if (activeIdx === options.length - 1)
      bodyEl.scrollTop = bodyEl.scrollHeight;
    else
      bodyEl
        .querySelector(".lyric-customizer-item.active")
        ?.scrollIntoView({ block: "nearest" });
  }

  adjustLyricCustomizer(dir) {
    const state = this.ctx.state;
    const activeIdx = Number(state.lyricCustomizerIndex) || 0;
    this.ctx.config.videoConfig ??= {};

    if (activeIdx === 0) {
      this.openLyricFontPicker();
      return;
    } else if (activeIdx === 1) {
      this.openLyricColorPicker();
      return;
    } else if (activeIdx === 2) {
      let currentScale = Number(state.lyricFontSizeScale) || 1.0;
      let nextScale = Math.round((currentScale + dir * 0.05) * 100) / 100;
      nextScale = Math.max(0.7, Math.min(1.5, nextScale));
      state.lyricFontSizeScale = nextScale;
      this.ctx.config.videoConfig.lyricFontSizeScale = nextScale;
      window.config?.setItem?.("videoConfig.lyricFontSizeScale", nextScale);
    } else if (activeIdx === 3) {
      let currentGap = Number(state.lyricLineGapScale) || 1.0;
      let nextGap = Math.round((currentGap + dir * 0.1) * 100) / 100;
      nextGap = Math.max(0.5, Math.min(2.0, nextGap));
      state.lyricLineGapScale = nextGap;
      this.ctx.config.videoConfig.lyricLineGapScale = nextGap;
      window.config?.setItem?.("videoConfig.lyricLineGapScale", nextGap);
    } else if (activeIdx === 4) {
      let currentMargin = Number(state.lyricBottomMargin);
      if (isNaN(currentMargin)) currentMargin = 0;
      let nextMargin = currentMargin + dir * 10;
      nextMargin = Math.max(-150, Math.min(150, nextMargin));
      state.lyricBottomMargin = nextMargin;
      this.ctx.config.videoConfig.lyricBottomMargin = nextMargin;
      window.config?.setItem?.("videoConfig.lyricBottomMargin", nextMargin);
    } else if (activeIdx === 5) {
      const order = ["center", "alternating", "compact"];
      const current = state.lyricAlignment || "center";
      let currentIdx = order.indexOf(current);
      if (currentIdx === -1) currentIdx = 0;
      const step = dir < 0 ? -1 : 1;
      const next = order[(currentIdx + step + order.length) % order.length];
      state.lyricAlignment = next;
      this.ctx.config.videoConfig.lyricAlignment = next;
      window.config?.setItem?.("videoConfig.lyricAlignment", next);
    }

    const lyricsEngine = this.ctx.root.lyrics || this.ctx.modules.lyrics;
    if (lyricsEngine) {
      lyricsEngine.updateLiveMetrics();
    }

    this.renderLyricCustomizer();
  }

  openLyricFontPicker() {
    const state = this.ctx.state;
    const fonts = state.systemFonts || ["Radio Canada"];
    const current = state.lyricFontFamily || "Radio Canada";
    let idx = fonts.indexOf(current);
    if (idx === -1) idx = 0;

    state.lyricCustomizerFontIndex = idx;
    state.lyricCustomizerView = "fonts";
    this.renderLyricCustomizer();
  }

  selectLyricFont(fontName) {
    const state = this.ctx.state;
    state.lyricFontFamily = fontName;
    this.ctx.config.videoConfig ??= {};
    this.ctx.config.videoConfig.lyricFontFamily = fontName;
    window.config?.setItem?.("videoConfig.lyricFontFamily", fontName);

    const lyricsEngine = this.ctx.root.lyrics || this.ctx.modules.lyrics;
    if (lyricsEngine) {
      lyricsEngine.updateLiveMetrics();
    }

    state.lyricCustomizerView = "main";
    this.renderLyricCustomizer();
  }

  navigateLyricFontPicker(dir) {
    const state = this.ctx.state;
    const fonts = state.systemFonts || ["Radio Canada"];
    const total = fonts.length;
    const nextIdx = Math.max(
      0,
      Math.min(total - 1, (state.lyricCustomizerFontIndex || 0) + dir),
    );

    if (nextIdx !== state.lyricCustomizerFontIndex) {
      state.lyricCustomizerFontIndex = nextIdx;
      if (this._lyricFontListEl) {
        const ITEM_HEIGHT = 48;
        const scrollY = this._lyricFontListEl.scrollTop;
        const viewportH = this._lyricFontListEl.clientHeight;
        const itemTop = nextIdx * ITEM_HEIGHT;
        const itemBottom = itemTop + ITEM_HEIGHT;

        if (itemTop < scrollY) {
          this._lyricFontListEl.scrollTop = itemTop;
        } else if (itemBottom > scrollY + viewportH) {
          this._lyricFontListEl.scrollTop = itemBottom - viewportH;
        } else {
          this._renderLyricFontItems?.();
        }
      }
    }
  }

  openLyricColorPicker() {
    const state = this.ctx.state;
    state.colorRoleIdx = state.colorRoleIdx || 0;
    state.colorSection = "roles";

    const activeRole = LYRIC_ROLES[state.colorRoleIdx];
    const currentColorKey =
      this.ctx.config.videoConfig?.lyricColors?.[activeRole.id] ||
      activeRole.defaultColor;

    state.colorSwatchIdx = Math.max(
      0,
      COLOR_SWATCHES.findIndex((s) => s.id === currentColorKey),
    );

    state.lyricCustomizerView = "colors";
    this.renderLyricCustomizer();
  }

  applyLyricColor(roleId, swatchId) {
    this.ctx.config.videoConfig ??= {};
    this.ctx.config.videoConfig.lyricColors ??= {};
    this.ctx.config.videoConfig.lyricColors[roleId] = swatchId;
    window.config?.setItem?.(`videoConfig.lyricColors.${roleId}`, swatchId);

    const lyricsEngine = this.ctx.root.lyrics || this.ctx.modules.lyrics;
    if (lyricsEngine) {
      lyricsEngine.requestCanvasCacheUpdate = true;
      lyricsEngine.updateLiveMetrics();
    }

    this.renderLyricCustomizer();
  }

  resetLyricColors() {
    this.ctx.config.videoConfig ??= {};
    this.ctx.config.videoConfig.lyricColors = {
      default: "white",
      m: "blue",
      f: "yellow",
      m2: "red",
      f2: "green",
      a: "orange",
    };
    window.config?.setItem?.(
      "videoConfig.lyricColors",
      this.ctx.config.videoConfig.lyricColors,
    );

    const lyricsEngine = this.ctx.root.lyrics || this.ctx.modules.lyrics;
    if (lyricsEngine) {
      lyricsEngine.requestCanvasCacheUpdate = true;
      lyricsEngine.updateLiveMetrics();
    }

    this.renderLyricCustomizer();
  }

  handleLyricColorNav(key) {
    const state = this.ctx.state;
    const section = state.colorSection || "roles";
    const activeRole = LYRIC_ROLES[state.colorRoleIdx || 0];

    if (key === "Escape") {
      if (section === "swatches" || section === "reset") {
        state.colorSection = "roles";
      } else {
        state.lyricCustomizerView = "main";
      }
      this.renderLyricCustomizer();
      return;
    }

    if (section === "roles") {
      if (key === "ArrowUp") {
        state.colorRoleIdx = Math.max(0, (state.colorRoleIdx || 0) - 1);
      } else if (key === "ArrowDown") {
        if ((state.colorRoleIdx || 0) < LYRIC_ROLES.length - 1) {
          state.colorRoleIdx++;
        } else {
          state.colorSection = "reset";
        }
      } else if (key === "ArrowRight" || key === "Enter") {
        state.colorSection = "swatches";
        const newRole = LYRIC_ROLES[state.colorRoleIdx];
        const newRoleColor =
          this.ctx.config.videoConfig?.lyricColors?.[newRole.id] ||
          newRole.defaultColor;
        state.colorSwatchIdx = Math.max(
          0,
          COLOR_SWATCHES.findIndex((s) => s.id === newRoleColor),
        );
      }
    } else if (section === "swatches") {
      const total = COLOR_SWATCHES.length;
      if (key === "ArrowLeft") {
        state.colorSection = "roles";
      } else if (key === "ArrowUp") {
        if (state.colorSwatchIdx > 0) {
          state.colorSwatchIdx--;
        } else {
          state.colorSection = "roles";
        }
      } else if (key === "ArrowDown") {
        if (state.colorSwatchIdx < total - 1) {
          state.colorSwatchIdx++;
        }
      } else if (key === "Enter") {
        const chosen = COLOR_SWATCHES[state.colorSwatchIdx];
        if (chosen) this.applyLyricColor(activeRole.id, chosen.id);
        return;
      }
    } else if (section === "reset") {
      if (key === "ArrowUp" || key === "ArrowLeft") {
        state.colorSection = "roles";
        state.colorRoleIdx = LYRIC_ROLES.length - 1;
      } else if (key === "ArrowRight") {
        state.colorSection = "swatches";
        state.colorSwatchIdx = COLOR_SWATCHES.length - 1;
      } else if (key === "Enter") {
        this.resetLyricColors();
        return;
      }
    }

    this.renderLyricCustomizer();
  }

  renderLyricColorPicker() {
    const dom = this.ctx.dom;
    const state = this.ctx.state;
    const activeRoleIdx = state.colorRoleIdx || 0;
    const activeRole = LYRIC_ROLES[activeRoleIdx];
    const section = state.colorSection || "roles";

    const savedColors = this.ctx.config.videoConfig?.lyricColors || {};
    const selectedColorKey =
      savedColors[activeRole.id] || activeRole.defaultColor;

    if (dom.lyricCustomizerTitle) {
      dom.lyricCustomizerTitle.text("Lyric Color Palette");
    }
    if (section === "roles") {
      this.setLyricCustomizerHints([
        { key: "▲ ▼", label: "Role" },
        { key: "▶ / ENTER", label: "Swatches" },
        { key: "ESC", label: "Back" },
      ]);
    } else if (section === "swatches") {
      this.setLyricCustomizerHints([
        { key: "▲ ▼", label: "Select" },
        { key: "◀", label: "Roles" },
        { key: "ENTER", label: "Apply" },
        { key: "ESC", label: "Back" },
      ]);
    } else {
      this.setLyricCustomizerHints([
        { key: "ENTER", label: "Restore Defaults" },
        { key: "▲", label: "Roles" },
        { key: "ESC", label: "Back" },
      ]);
    }

    dom.lyricCustomizerBody.clear();

    const layout = new Html("div")
      .styleJs({
        display: "flex",
        gap: "1rem",
        height: "min(425px, calc(42vh - 7.5rem))",
        minHeight: "240px",
        padding: "0.25rem 1.25rem 0.75rem 1.25rem",
        boxSizing: "border-box",
      })
      .appendTo(dom.lyricCustomizerBody);

    const rolesCol = new Html("div")
      .styleJs({
        flex: "0 0 260px",
        display: "flex",
        flexDirection: "column",
        border: "1px solid rgba(137, 207, 240, 0.25)",
        borderRadius: "0.5rem",
        background: "rgba(0, 0, 0, 0.35)",
        boxSizing: "border-box",
        overflowY: "auto",
        minHeight: "0",
      })
      .appendTo(layout);

    new Html("div")
      .styleJs({
        color: "#89cff0",
        fontWeight: "bold",
        fontSize: "1.05rem",
        letterSpacing: "1px",
        padding: "0.5rem 0.9rem",
        flexShrink: "0",
      })
      .text("SELECT ROLE")
      .appendTo(rolesCol);

    LYRIC_ROLES.forEach((role, idx) => {
      const isFocused = section === "roles" && idx === activeRoleIdx;
      const isCurrentSelectedRole = idx === activeRoleIdx;
      const assignedColorKey = savedColors[role.id] || role.defaultColor;
      const palette = COLOR_PALETTES[assignedColorKey] || COLOR_PALETTES.white;

      const row = new Html("div")
        .classOn("lyric-color-role")
        .styleJs({
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          padding: "0.65rem 0.9rem",
          boxSizing: "border-box",
          cursor: "pointer",
          borderBottom: "1px solid rgba(255, 255, 255, 0.07)",
          background: isFocused
            ? "rgba(137, 207, 240, 0.2)"
            : isCurrentSelectedRole
              ? "rgba(255, 255, 255, 0.06)"
              : "transparent",
          boxShadow: isFocused ? "inset 3px 0 0 #89cff0" : "none",
        })
        .on("click", () => {
          state.colorRoleIdx = idx;
          state.colorSection = "swatches";
          const newColor = savedColors[role.id] || role.defaultColor;
          state.colorSwatchIdx = Math.max(
            0,
            COLOR_SWATCHES.findIndex((s) => s.id === newColor),
          );
          this.renderLyricCustomizer();
        })
        .appendTo(rolesCol);

      if (isFocused) row.classOn("active");

      new Html("span")
        .styleJs({
          fontWeight: isCurrentSelectedRole ? "700" : "600",
          fontSize: "1.15rem",
          color: isFocused ? "#89cff0" : "#ffffff",
        })
        .text(role.label)
        .appendTo(row);

      new Html("div")
        .styleJs({
          width: "18px",
          height: "18px",
          minWidth: "18px",
          borderRadius: "50%",
          backgroundColor: palette.main,
          border: `2px solid ${palette.stroke}`,
          boxShadow: `0 0 6px ${palette.main}88`,
        })
        .appendTo(row);
    });

    const isResetFocused = section === "reset";
    const resetBtn = new Html("div")
      .classOn("lyric-color-reset")
      .styleJs({
        marginTop: "auto",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "0.4rem",
        padding: "0.65rem 0.9rem",
        fontWeight: "bold",
        fontSize: "1rem",
        cursor: "pointer",
        flexShrink: "0",
        boxSizing: "border-box",
        borderTop: "1px solid rgba(255, 255, 255, 0.1)",
        color: isResetFocused ? "#ffffff" : "#ff7777",
        background: isResetFocused ? "rgba(255, 68, 68, 0.35)" : "transparent",
        boxShadow: isResetFocused ? "inset 3px 0 0 #ff5555" : "none",
      })
      .on("click", () => this.resetLyricColors())
      .appendTo(rolesCol);

    if (isResetFocused) resetBtn.classOn("active");

    new Html("span")
      .styleJs({ fontSize: "1.1rem", display: "flex", alignItems: "center" })
      .html('<ion-icon name="refresh-outline"></ion-icon>')
      .appendTo(resetBtn);
    new Html("span").text("Restore Defaults").appendTo(resetBtn);

    const rightCol = new Html("div")
      .styleJs({
        flex: "1 1 auto",
        minWidth: "0",
        display: "flex",
        flexDirection: "column",
        border: "1px solid rgba(137, 207, 240, 0.25)",
        borderRadius: "0.5rem",
        background: "rgba(0, 0, 0, 0.35)",
        boxSizing: "border-box",
        overflowY: "auto",
        minHeight: "0",
      })
      .appendTo(layout);

    new Html("div")
      .styleJs({
        color: "#89cff0",
        fontWeight: "bold",
        fontSize: "1.05rem",
        letterSpacing: "1px",
        padding: "0.5rem 0.9rem",
        flexShrink: "0",
      })
      .text(`PALETTE: ${activeRole.label.toUpperCase()}`)
      .appendTo(rightCol);

    const swatchList = new Html("div")
      .styleJs({
        display: "flex",
        flexDirection: "column",
      })
      .appendTo(rightCol);

    const activeSwatchIdx = state.colorSwatchIdx || 0;

    COLOR_SWATCHES.forEach((swatch, idx) => {
      const isFocused = section === "swatches" && idx === activeSwatchIdx;
      const isSelected = swatch.id === selectedColorKey;

      const card = new Html("div")
        .classOn("lyric-color-swatch")
        .styleJs({
          display: "flex",
          alignItems: "center",
          gap: "0.85rem",
          padding: "0.65rem 0.9rem",
          boxSizing: "border-box",
          cursor: "pointer",
          borderBottom: "1px solid rgba(255, 255, 255, 0.07)",
          background: isFocused
            ? "rgba(137, 207, 240, 0.2)"
            : isSelected
              ? "rgba(255, 255, 255, 0.06)"
              : "transparent",
          boxShadow: isFocused ? "inset 3px 0 0 #89cff0" : "none",
        })
        .on("click", () => this.applyLyricColor(activeRole.id, swatch.id))
        .appendTo(swatchList);

      if (isFocused) card.classOn("active");

      new Html("div")
        .styleJs({
          width: "28px",
          height: "28px",
          minWidth: "28px",
          borderRadius: "4px",
          backgroundColor: swatch.hex,
          border: `2px solid ${swatch.stroke}`,
          boxShadow:
            isFocused || isSelected ? `0 0 8px ${swatch.hex}88` : "none",
        })
        .appendTo(card);

      new Html("div")
        .styleJs({
          flex: "1",
          fontSize: "1.15rem",
          fontWeight: isSelected ? "700" : "600",
          color: isSelected ? swatch.hex : "#fff",
        })
        .text(swatch.label)
        .appendTo(card);

      if (isSelected) {
        new Html("div")
          .styleJs({
            fontSize: "1.3rem",
            color: swatch.hex,
            display: "flex",
            alignItems: "center",
          })
          .html('<ion-icon name="checkmark-circle"></ion-icon>')
          .appendTo(card);
      }
    });

    dom.lyricCustomizerBody.elm
      .querySelector(
        ".lyric-color-role.active, .lyric-color-swatch.active, .lyric-color-reset.active",
      )
      ?.scrollIntoView({ block: "nearest" });
  }

  renderLyricFontPicker() {
    const dom = this.ctx.dom;
    const state = this.ctx.state;
    const fonts = state.systemFonts || ["Radio Canada"];
    const ITEM_HEIGHT = 48;

    if (dom.lyricCustomizerTitle) {
      dom.lyricCustomizerTitle.text("Select Lyric Font");
    }
    this.setLyricCustomizerHints([
      { key: "▲ ▼", label: "Navigate" },
      { key: "ENTER", label: "Select" },
      { key: "ESC", label: "Back" },
    ]);

    dom.lyricCustomizerBody.clear();

    const listContainer = new Html("div")
      .styleJs({
        height: "min(320px, calc(42vh - 8rem))",
        minHeight: "160px",
        margin: "0 1.25rem",
        overflowY: "auto",
        position: "relative",
        borderRadius: "6px",
        background: "rgba(0, 0, 0, 0.4)",
        border: "1px solid rgba(255, 255, 255, 0.1)",
      })
      .appendTo(dom.lyricCustomizerBody);

    this._lyricFontListEl = listContainer.elm;

    const totalHeight = fonts.length * ITEM_HEIGHT;
    new Html("div")
      .styleJs({
        height: `${totalHeight}px`,
        width: "100%",
        position: "absolute",
        top: "0",
        left: "0",
        zIndex: "-1",
        pointerEvents: "none",
      })
      .appendTo(listContainer);

    const renderWindow = new Html("div")
      .styleJs({ position: "absolute", top: "0", left: "0", width: "100%" })
      .appendTo(listContainer);

    this._renderLyricFontItems = () => {
      if (!listContainer.elm) return;
      const scrollTop = listContainer.elm.scrollTop;
      const clientH = listContainer.elm.clientHeight || 320;

      const startIdx = Math.max(0, Math.floor(scrollTop / ITEM_HEIGHT) - 2);
      const endIdx = Math.min(
        fonts.length,
        Math.ceil((scrollTop + clientH) / ITEM_HEIGHT) + 2,
      );

      renderWindow.clear();
      renderWindow.styleJs({
        transform: `translateY(${startIdx * ITEM_HEIGHT}px)`,
      });

      for (let i = startIdx; i < endIdx; i++) {
        const fontName = fonts[i];
        const isActive = i === state.lyricCustomizerFontIndex;
        const isCurrentActiveFont = fontName === state.lyricFontFamily;

        const row = new Html("div")
          .styleJs({
            height: `${ITEM_HEIGHT}px`,
            padding: "0 1.25rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottom: "1px solid rgba(255, 255, 255, 0.05)",
            boxSizing: "border-box",
            cursor: "pointer",
            background: isActive ? "rgba(137, 207, 240, 0.18)" : "transparent",
            borderLeft: isActive
              ? "4px solid #89cff0"
              : "4px solid transparent",
          })
          .on("click", () => this.selectLyricFont(fontName))
          .appendTo(renderWindow);

        new Html("span")
          .styleJs({
            fontFamily: `"${fontName}", "Rajdhani", sans-serif`,
            fontSize: "1.3rem",
            fontWeight: isActive || isCurrentActiveFont ? "700" : "500",
            color: isActive
              ? "#89cff0"
              : isCurrentActiveFont
                ? "#ffd700"
                : "rgba(255, 255, 255, 0.85)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            maxWidth: "460px",
          })
          .text(fontName)
          .appendTo(row);

        if (isCurrentActiveFont) {
          new Html("span")
            .styleJs({
              fontSize: "1.1rem",
              color: "#ffd700",
              fontWeight: "bold",
            })
            .text("ACTIVE")
            .appendTo(row);
        }
      }
    };

    listContainer.on("scroll", this._renderLyricFontItems);

    requestAnimationFrame(() => {
      if (this._lyricFontListEl) {
        const targetScroll =
          (state.lyricCustomizerFontIndex || 0) * ITEM_HEIGHT -
          this._lyricFontListEl.clientHeight / 2 +
          ITEM_HEIGHT / 2;
        this._lyricFontListEl.scrollTop = Math.max(0, targetScroll);
        this._renderLyricFontItems();
      }
    });
  }

  startBumperCycle() {
    if (this.bumperInterval) clearInterval(this.bumperInterval);
    if (this._idleTransitionTimeout) {
      clearTimeout(this._idleTransitionTimeout);
      this._idleTransitionTimeout = null;
    }
    // Invalidate any transition still awaiting work from a previous run.
    this._idleCycleToken++;

    const dom = this.ctx.dom;
    this.idlePlaylist = [];
    this.idleState = "text";
    dom.idleGreetingScreen.classOn("hidden");
    dom.idleGreetingScreen.styleJs({ opacity: 0 });

    const libraryInfo = this.ctx.root.library.libraryInfo;

    const bumperPaths = libraryInfo?.manifest?.additionalContents?.bumperImages;
    if (bumperPaths && bumperPaths.length > 0) {
      const joinPath = (p1, p2) =>
        p1.replace(/\/$/, "") + "/" + p2.replace(/^\//, "");
      this.bumperImages = bumperPaths.map((p) => joinPath(libraryInfo.path, p));
    }

    const greeting = String(this.ctx.config.idleGreeting || "").trim();
    if (greeting) {
      this.idlePlaylist.push({ type: "greeting", data: greeting });
    } else {
      dom.idleGreetingText.text("");
    }

    if (this.bumperImages.length > 0) {
      this.bumperImages.forEach((imgPath) =>
        this.idlePlaylist.push({ type: "bumper", data: imgPath }),
      );
    }

    if (this.ctx.state.newSongsList.length > 0) {
      for (let i = 0; i < this.ctx.state.newSongsList.length; i += 8) {
        this.idlePlaylist.push({
          type: "newsong",
          data: this.ctx.state.newSongsList.slice(i, i + 8),
        });
      }
    }

    if (this.idlePlaylist.length === 0) {
      dom.standbyBumper.classOn("hidden");
      dom.standbyText.classOff("hidden");
      dom.standbyScreen.classOff("has-bumper-image", "hidden");
      dom.newSongScreen.classOn("hidden");
      return;
    }

    dom.standbyText.classOn("hidden");
    this.currentIdleIndex = -1;

    const cycle = () => {
      this._idleCycleToken++;
      const token = this._idleCycleToken;
      this.currentIdleIndex =
        (this.currentIdleIndex + 1) % this.idlePlaylist.length;
      const currentItem = this.idlePlaylist[this.currentIdleIndex];

      dom.standbyBumper.styleJs({ opacity: 0 });
      dom.newSongScreen.styleJs({ opacity: 0 });
      dom.idleGreetingScreen.styleJs({ opacity: 0 });

      this._idleTransitionTimeout = setTimeout(async () => {
        this._idleTransitionTimeout = null;
        // A newer transition (restart or next tick) already superseded this one.
        if (token !== this._idleCycleToken) return;
        this.idleState = currentItem.type;
        const state = this.ctx.state;
        const isIdling = () =>
          !state.showSongList && !state.isTypingNumber && state.mode === "menu";

        if (currentItem.type === "newsong") {
          dom.idleGreetingScreen.classOn("hidden");
          dom.newSongList.clear();
          currentItem.data.forEach((song, idx) => {
            const row = new Html("div")
              .classOn("ns-row")
              .appendTo(dom.newSongList);
            row.styleJs({ animationDelay: `${idx * 0.08}s` });
            const fmt = this.ctx.root.library.getFormatInfo(song);

            new Html("div")
              .classOn("ns-code")
              .text(String(song.code).padStart(5, "0"))
              .appendTo(row);
            const titleCol = new Html("div")
              .classOn("ns-title-col")
              .appendTo(row);
            new FormatBadge({
              label: fmt.label,
              color: fmt.color,
            }).appendTo(titleCol);
            new Html("span")
              .classOn("ns-title")
              .text(song.title)
              .appendTo(titleCol);
            new Html("div")
              .classOn("ns-artist")
              .text(song.artist)
              .appendTo(row);
          });

          if (isIdling()) {
            dom.standbyScreen.classOn("hidden");
            dom.newSongScreen.classOff("hidden");
            dom.newSongScreen.styleJs({ opacity: 1 });
          }
        } else if (currentItem.type === "bumper") {
          dom.idleGreetingScreen.classOn("hidden");
          let imageUrl = null;
          try {
            imageUrl = await NetworkingUtility.getFileLink(currentItem.data);
          } catch (err) {
            console.warn("[UIManager] Could not resolve bumper image:", err);
          }
          if (token !== this._idleCycleToken) return;
          if (imageUrl) dom.standbyBumper.attr({ src: imageUrl.href });

          dom.standbyBumper.classOff("hidden");
          dom.standbyScreen.classOn("has-bumper-image");
          dom.standbyText.classOn("hidden");
          dom.standbyBumper.styleJs({ opacity: 1 });

          if (isIdling()) {
            dom.newSongScreen.classOn("hidden");
            dom.standbyScreen.classOff("hidden");
          }
        } else if (currentItem.type === "greeting") {
          dom.idleGreetingText.text(currentItem.data);

          if (isIdling()) {
            dom.standbyScreen.classOn("hidden");
            dom.newSongScreen.classOn("hidden");
            dom.idleGreetingScreen.classOff("hidden");
            dom.idleGreetingScreen.styleJs({ opacity: 1 });
          }
        }
      }, 500);
    };
    cycle();
    this.bumperInterval = setInterval(cycle, 12000);
  }

  startLoungeBackground() {
    if (this.ctx.root.sessions?.isCameraBackgroundActive?.()) return;
    if (this.loungeRafId) return;
    this.ctx.modules.bgv.setCanvasOnlyMode(true);

    const ctx = this.ctx.modules.bgv.getCustomContext();
    const canvas = this.ctx.modules.bgv.getCustomCanvas();
    this.ctx.dom.bgvContainer.classOff("hidden");

    let time = 0;
    const particles = Array.from({ length: 50 }, () => ({
      x: Math.random(),
      y: Math.random(),
      size: Math.random() * 4 + 1,
      speedY: Math.random() * 0.5 + 0.1,
      speedX: (Math.random() - 0.5) * 0.2,
    }));

    const draw = () => {
      if (
        !this.ctx.state.isSessionActive ||
        this.ctx.state.sessionMode !== "lounge"
      ) {
        this.stopLoungeBackground();
        return;
      }

      if (this.ctx.modules.bgv.selectedCategory === "Off") {
        this.ctx.modules.bgv.clearCustomGraphics();
        this.loungeRafId = requestAnimationFrame(draw);
        return;
      }

      time += 0.02;
      const w = canvas.width,
        h = canvas.height;
      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, "#0a0a14");
      bgGrad.addColorStop(1, "#1a1a3a");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.strokeStyle = `rgba(137, 207, 240, ${0.1 + i * 0.1})`;
        for (let x = 0; x < w; x += 10) {
          const y =
            h / 2 +
            Math.sin(x * 0.005 + time + i) * 100 * Math.sin(time * 0.5 + i);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      ctx.fillStyle = "rgba(255, 215, 0, 0.6)";
      particles.forEach((p) => {
        p.y -= p.speedY * 0.005;
        p.x += p.speedX * 0.005;
        if (p.y < 0) p.y = 1;
        if (p.x < 0) p.x = 1;
        if (p.x > 1) p.x = 0;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, p.size, 0, Math.PI * 2);
        ctx.fill();
      });

      this.loungeRafId = requestAnimationFrame(draw);
    };
    this.loungeRafId = requestAnimationFrame(draw);
  }

  stopLoungeBackground() {
    if (this.ctx.root.sessions?.isCameraBackgroundActive?.()) return;
    if (this.loungeRafId) {
      cancelAnimationFrame(this.loungeRafId);
      this.loungeRafId = null;
    }
    this.ctx.modules.bgv.clearCustomGraphics();
    if (this.ctx.modules.bgv.canvasOnlyMode)
      this.ctx.modules.bgv.setCanvasOnlyMode(false);
    if (!this.ctx.state.isSessionActive)
      this.ctx.dom.standbyText.text("SELECT SONG");
    this.ctx.dom.standbyScreen.classOn("hidden").styleJs({ opacity: "" });
    this.ctx.dom.standbyBumper.classOn("hidden").styleJs({ opacity: "" });
  }
}
