import Fuse from "fuse.js";
import IconButton from "../../../components/IconButton.js";
import Html from "../../../libs/html.js";
import NetworkingUtility from "../../../libs/networkingUtility.js";

export default class RecordingsManager {
  /**
   * @param {Object} context - The shared context
   */
  constructor(context) {
    this.ctx = context;

    const state = this.ctx.state;
    state.isRecordingsOpen = false;
    state.isPlayingRecording = false;
    state.isDeletePromptOpen = false;
    state.pendingDeleteRec = null;
    state.recordingsData = [];
    state.highlightedRecordingIndex = 0;

    this.recOsdTimeout = null;

    /** @type {"grid" | "list"} */
    this.viewMode = "grid";
    this.columns = 1;
    this.itemHeight = 96;
    this.cardHeight = 96;
    this.cardWidth = 0;
    this.gridGap = 16;
    this.gridPadding = 24;

    this.allRecordings = [];
    this.searchQuery = "";
    this.fuse = null;

    this.itemElements = new Map();
    this.indexByRec = new Map();
    this.thumbnailRequests = new Map();
    this.listContent = null;
    this.listMessage = null;
    this.scrollRaf = null;
    this.resizeTimeout = null;

    this.boundHandleScroll = this.handleScroll.bind(this);
    this.boundHandleResize = this.handleResize.bind(this);
  }

  init() {
    this.ctx.dom.recordingsList.styleJs({
      overflowY: "auto",
      position: "relative",
    });

    this.ctx.dom.recordingsList.elm.addEventListener(
      "scroll",
      this.boundHandleScroll,
    );
    window.addEventListener("resize", this.boundHandleResize);

    const searchInput = this.ctx.dom.recSearchInput;
    if (searchInput) {
      searchInput.on("input", () => this.applySearch(searchInput.getValue()));
      searchInput.on("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (this.searchQuery) this.clearSearch();
          else searchInput.elm.blur();
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          e.stopPropagation();
          this.focusFirstRecording();
        } else if (e.key === "Enter") {
          e.preventDefault();
        }
      });
    }

    this.updateViewToggle();

    this.ctx.services.Forte?.registerPlaybackMediaElement?.(
      this.ctx.dom.recVideoPlayer?.elm,
    );

    void window.config
      .getItem("uiConfig.recordingsView")
      .then((saved) => {
        if (saved !== "grid" && saved !== "list") return;
        if (saved === this.viewMode) return;

        this.viewMode = saved;
        this.updateViewToggle();

        if (this.ctx.state.isRecordingsOpen) {
          this.renderRecordings();
        }
      })
      .catch(() => {});
  }

  /**
   * Shows the On-Screen Display (OSD) for the recording player and sets a timeout to auto-hide it.
   */
  triggerRecOsd() {
    const dom = this.ctx.dom;
    dom.recVideoOsd.classOff("hidden");
    if (this.recOsdTimeout) clearTimeout(this.recOsdTimeout);

    this.recOsdTimeout = setTimeout(() => {
      if (dom.recVideoPlayer && !dom.recVideoPlayer.elm.paused) {
        dom.recVideoOsd.classOn("hidden");
      }
    }, 3500);
  }

  /**
   * Opens or closes the Recordings Browser list.
   * @param {boolean|null} forceShow - Explicit state to set. If null, it toggles.
   */
  async toggleRecordingsList(forceShow = null) {
    const state = this.ctx.state;
    const dom = this.ctx.dom;

    if (state.isTransitioning) return;

    const isOpening =
      forceShow !== null
        ? forceShow
        : dom.recordingsScreen.elm.classList.contains("hidden");

    if (isOpening) {
      state.isRecordingsOpen = true;
      dom.recordingsScreen.classOff("hidden");
      state.highlightedRecordingIndex = 0;
      await this.refreshRecordingsList();
    } else {
      state.isRecordingsOpen = false;
      dom.recordingsScreen.classOn("hidden");
      this.closeRecordingPlayer();
      this.cancelDeletePrompt();
      this.resetSearch();
    }
  }

  async refreshRecordingsList() {
    this.destroyRecordingItems();
    this.clearListMessage();
    this.listContent = null;
    this.ctx.dom.recordingsList.clear();
    this.ctx.state.recordingsData = [];

    try {
      this.allRecordings =
        (await window.desktopIntegration.ipc.invoke("get-recordings")) || [];
      this.buildSearchIndex();
      this.applyFilter();
    } catch (e) {
      this.allRecordings = [];
      this.showListMessage("Failed to load recordings.", "#ff5555");
    }
  }

  /**
   * Returns a recording's title without the generated metadata suffix.
   */
  getDisplayTitle(rec) {
    return rec.title.split("-").slice(0, -3).join("-") || rec.title;
  }

  /**
   * Builds a fuzzy index over the recording titles, mirroring the library search.
   */
  buildSearchIndex() {
    const getAcronym = (text) => {
      if (!text) return "";
      return text
        .replace(/['’]/g, "")
        .split(/[-_.,;:'"()\[\]{}&/|\s]+/)
        .filter(Boolean)
        .map((word) => word[0].toLowerCase())
        .join("");
    };

    for (const rec of this.allRecordings) {
      rec._searchTitle = this.getDisplayTitle(rec);
      rec._searchAcronym = getAcronym(rec._searchTitle);
    }

    this.fuse = new Fuse(this.allRecordings, {
      threshold: 0.4,
      ignoreLocation: true,
      useExtendedSearch: true,
      keys: [
        { name: "_searchTitle", weight: 3.0 },
        { name: "_searchAcronym", weight: 1.5 },
      ],
    });
  }

  applySearch(value) {
    this.searchQuery = value.trim();

    const clearBtn = this.ctx.dom.recSearchClear;
    if (clearBtn) {
      clearBtn[this.searchQuery ? "classOff" : "classOn"]("hidden");
    }

    this.applyFilter(true);
  }

  /**
   * Leaves the search field and moves keyboard navigation back to the grid.
   */
  focusFirstRecording() {
    const state = this.ctx.state;
    if (!state.recordingsData.length) return;

    this.ctx.dom.recSearchInput.elm.blur();
    state.highlightedRecordingIndex = 0;
    this.updateRecordingsHighlight();

    if (state.mode !== "player") this.ctx.root.input?.playNavSfx("nav");
  }

  clearSearch() {
    this.ctx.dom.recSearchInput.val("");
    this.searchQuery = "";
    this.ctx.dom.recSearchClear?.classOn("hidden");
    this.applyFilter(true);
    this.ctx.dom.recSearchInput.elm.focus();
  }

  resetSearch() {
    this.searchQuery = "";
    if (this.ctx.dom.recSearchInput) this.ctx.dom.recSearchInput.val("");
    this.ctx.dom.recSearchClear?.classOn("hidden");
  }

  /**
   * Filters the loaded recordings by the active search query and re-renders.
   * @param {boolean} resetHighlight - Whether to move the highlight back to the first result.
   */
  applyFilter(resetHighlight = false) {
    this.ctx.state.recordingsData = this.searchQuery
      ? this.searchRecordings(this.searchQuery)
      : this.allRecordings.slice();

    if (resetHighlight) {
      this.ctx.state.highlightedRecordingIndex = 0;
      this.ctx.dom.recordingsList.elm.scrollTop = 0;
    }

    this.renderRecordings();
  }

  /**
   * Runs a tokenized fuzzy search over the recording titles.
   * @param {string} rawQuery - The active search query.
   */
  searchRecordings(rawQuery) {
    if (!this.fuse) return [];

    const cleanQuery = rawQuery
      .toLowerCase()
      .replace(/[-_.,;:'"()\[\]{}&/|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleanQuery) return this.allRecordings.slice();

    const tokens = cleanQuery.split(" ").filter(Boolean);
    const fieldQuery = (token) => ({
      $or: [{ _searchTitle: token }, { _searchAcronym: token }],
    });

    const fuseQuery =
      tokens.length > 1
        ? { $and: tokens.map(fieldQuery) }
        : fieldQuery(cleanQuery);

    return this.fuse.search(fuseQuery).map((result) => result.item);
  }

  clearListMessage() {
    if (!this.listMessage) return;
    this.listMessage.elm.remove();
    this.listMessage = null;
  }

  showListMessage(text, color = null) {
    this.clearListMessage();

    const style = {
      opacity: "0.5",
      fontStyle: "italic",
      padding: "2rem",
      textAlign: "center",
      fontSize: "1.2rem",
    };
    if (color) style.color = color;

    this.listMessage = new Html("div")
      .styleJs(style)
      .text(text)
      .appendTo(this.ctx.dom.recordingsList);
  }

  /**
   * Removes every rendered recording card from the DOM.
   */
  destroyRecordingItems() {
    for (const item of this.itemElements.values()) item.elm.remove();
    this.itemElements.clear();
    this.indexByRec.clear();
  }

  /**
   * Applies the current data to the existing DOM.
   */
  renderRecordings() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;

    this.clearListMessage();
    this.computeLayout();

    this.indexByRec.clear();
    state.recordingsData.forEach((rec, idx) => {
      this.indexByRec.set(rec, idx);
    });

    if (!this.listContent) {
      this.listContent = new Html("div")
        .styleJs({
          position: "relative",
          width: "100%",
          flexShrink: "0",
        })
        .appendTo(dom.recordingsList);
    }

    this.listContent.styleJs({
      height: `${state.recordingsData.length ? this.getContentHeight() : 0}px`,
    });

    for (const [rec, item] of this.itemElements) {
      item[this.indexByRec.has(rec) ? "classOff" : "classOn"]("hidden");
    }

    if (!state.recordingsData.length) {
      this.showListMessage(
        this.searchQuery
          ? `No recordings match "${this.searchQuery}".`
          : "No recordings found. Go sing a song and capture the moment!",
      );
      return;
    }

    this.renderVisibleItems();
    this.updateRecordingsHighlight();
  }

  /**
   * Works out the column count and card dimensions for the current mode.
   */
  computeLayout() {
    const width = this.ctx.dom.recordingsList.elm.clientWidth || 800;

    if (this.viewMode === "list") {
      this.columns = 1;
      this.cardWidth = width;
      this.cardHeight = 96;
      this.itemHeight = 96;
      return;
    }

    const gap = 16;
    const padding = 24;
    const minCardWidth = 250;
    const available = Math.max(minCardWidth, width - padding * 2);

    this.columns = Math.max(
      1,
      Math.floor((available + gap) / (minCardWidth + gap)),
    );
    this.gridGap = gap;
    this.gridPadding = padding;
    this.cardWidth = Math.floor(
      (available - gap * (this.columns - 1)) / this.columns,
    );
    this.cardHeight = Math.round((this.cardWidth * 9) / 16) + 78;
    this.itemHeight = this.cardHeight + gap;
  }

  getContentHeight() {
    const count = this.ctx.state.recordingsData.length;
    const bottomSpace = 32;

    if (this.viewMode === "list") {
      return count * this.itemHeight + bottomSpace;
    }

    return Math.ceil(count / this.columns) * this.itemHeight + bottomSpace;
  }

  getNavigationColumns() {
    return this.viewMode === "grid" ? this.columns : 1;
  }

  /**
   * Switches between the grid and list views and remembers the choice.
   */
  toggleViewMode() {
    if (!this.ctx.state.isRecordingsOpen) return;

    this.viewMode = this.viewMode === "grid" ? "list" : "grid";
    window.config.setItem("uiConfig.recordingsView", this.viewMode);
    this.updateViewToggle();

    if (this.ctx.state.recordingsData.length) {
      this.renderRecordings();
    }
  }

  updateViewToggle() {
    const toggle = this.ctx.dom.recViewToggle;
    if (!toggle) return;

    const isGrid = this.viewMode === "grid";
    const label = isGrid ? "Switch to list view" : "Switch to grid view";

    toggle.attr({
      "aria-checked": isGrid ? "true" : "false",
      "aria-label": label,
      title: label,
    });
  }

  handleResize() {
    if (!this.ctx.state.isRecordingsOpen) return;

    if (this.resizeTimeout) clearTimeout(this.resizeTimeout);
    this.resizeTimeout = setTimeout(() => {
      this.resizeTimeout = null;
      if (this.ctx.state.recordingsData.length) this.renderRecordings();
    }, 150);
  }

  handleScroll() {
    if (this.scrollRaf) cancelAnimationFrame(this.scrollRaf);
    this.scrollRaf = requestAnimationFrame(() => {
      this.renderVisibleItems();
    });
  }

  renderVisibleItems() {
    const state = this.ctx.state;
    const container = this.ctx.dom.recordingsList.elm;

    if (!this.listContent) return;

    if (!state.recordingsData.length) {
      for (const item of this.itemElements.values()) item.classOn("hidden");
      return;
    }

    const scrollTop = container.scrollTop;
    const clientHeight = container.clientHeight || window.innerHeight;

    const buffer = 3;
    const firstRow = Math.max(
      0,
      Math.floor(scrollTop / this.itemHeight) - buffer,
    );
    const lastRow =
      Math.floor((scrollTop + clientHeight) / this.itemHeight) + buffer;

    const startIndex = firstRow * this.columns;
    const endIndex = Math.min(
      state.recordingsData.length - 1,
      (lastRow + 1) * this.columns - 1,
    );

    const visibleIndices = new Set();
    for (let i = startIndex; i <= endIndex; i++) {
      visibleIndices.add(i);
    }

    for (const [rec, item] of this.itemElements) {
      const idx = this.indexByRec.get(rec);
      if (idx === undefined) continue;

      if (!visibleIndices.has(idx)) {
        item.elm.remove();
        this.itemElements.delete(rec);
      }
    }

    for (let i = startIndex; i <= endIndex; i++) {
      const rec = state.recordingsData[i];
      let item = this.itemElements.get(rec);

      if (!item) {
        item = this.createRecordingItemDOM(rec);
        this.itemElements.set(rec, item);
      }

      item.classOff("hidden");
      this.positionItem(item, i);
      item[i === state.highlightedRecordingIndex ? "classOn" : "classOff"](
        "active",
      );
    }
  }

  /**
   * Places a card at the position its current index maps to.
   */
  positionItem(item, idx) {
    const isGrid = this.viewMode === "grid";
    const row = isGrid ? Math.floor(idx / this.columns) : idx;
    const column = isGrid ? idx % this.columns : 0;

    const position = isGrid
      ? {
          top: `${row * this.itemHeight}px`,
          left: `${this.gridPadding + column * (this.cardWidth + this.gridGap)}px`,
          width: `${this.cardWidth}px`,
          height: `${this.cardHeight}px`,
          right: "auto",
        }
      : {
          top: `${row * this.itemHeight}px`,
          left: "0",
          right: "0",
          width: "auto",
          height: `${this.itemHeight}px`,
        };

    if (isGrid) item.classOff("rec-item-list").classOn("rec-item-grid");
    else item.classOff("rec-item-grid").classOn("rec-item-list");

    item.styleJs({
      ...position,
      cursor: "var(--cursor-pointer)",
      margin: "0",
      boxSizing: "border-box",
    });
  }

  createRecordingItemDOM(rec) {
    const state = this.ctx.state;
    const isGrid = this.viewMode === "grid";

    const item = new Html("div")
      .classOn("rec-item", isGrid ? "rec-item-grid" : "rec-item-list")
      .styleJs({
        position: "absolute",
        cursor: "var(--cursor-pointer)",
        margin: "0",
        boxSizing: "border-box",
      })
      .appendTo(this.listContent);

    const displayTitle = this.getDisplayTitle(rec);

    const thumb = new Html("div").classOn("rec-thumb").appendTo(item);

    new Html("div").classOn("rec-thumb-placeholder").text("▶").appendTo(thumb);

    void this.loadThumbnail(thumb, rec, item);

    const infoCol = new Html("div").classOn("rec-info").appendTo(item);

    new Html("div").classOn("rec-title").text(displayTitle).appendTo(infoCol);

    new Html("div")
      .classOn("rec-date")
      .text(
        new Date(rec.date).toLocaleString(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
        }),
      )
      .appendTo(infoCol);

    new IconButton({
      as: "div",
      icon: "trash",
      className: ["queue-del-btn", "rec-del-btn"],
      title: "Delete recording",
      ariaLabel: "Delete recording",
      stopPropagation: true,
      onClick: () => {
        state.highlightedRecordingIndex = this.indexByRec.get(rec) ?? 0;
        this.updateRecordingsHighlight();
        this.openDeletePrompt(rec);
      },
    }).appendTo(item);

    item.on("click", () => {
      state.highlightedRecordingIndex = this.indexByRec.get(rec) ?? 0;
      this.updateRecordingsHighlight();
      this.playRecording(rec);
    });

    return item;
  }

  /**
   * Loads a row's thumbnail.
   */
  async loadThumbnail(thumb, rec, item) {
    if (rec.thumbnailUnavailable) return;

    try {
      let thumbPath = rec.thumbnailPath;

      if (!thumbPath) {
        thumbPath = await this.requestThumbnail(rec);
        if (!thumbPath) {
          rec.thumbnailUnavailable = true;
          return;
        }

        rec.thumbnailPath = thumbPath;
      }

      if (!item.elm.isConnected) return;

      const link = await NetworkingUtility.getFileLink(thumbPath);
      if (!item.elm.isConnected) return;

      const img = new Html("img")
        .attr({ alt: "", decoding: "async" })
        .appendTo(thumb);

      const reveal = () => {
        if (item.elm.isConnected) thumb.classOn("loaded");
      };

      img.on("load", () => {
        if (img.elm.decode) {
          img.elm.decode().then(reveal).catch(reveal);
        } else {
          reveal();
        }
      });

      img.attr({ src: link.href });
    } catch {
      // Keep the placeholder if the thumbnail cannot be loaded.
    }
  }

  requestThumbnail(rec) {
    let pending = this.thumbnailRequests.get(rec.id);

    if (!pending) {
      pending = window.desktopIntegration.ipc
        .invoke("recording-thumbnail", rec.id)
        .finally(() => this.thumbnailRequests.delete(rec.id));
      this.thumbnailRequests.set(rec.id, pending);
    }

    return pending;
  }

  updateRecordingsHighlight() {
    const state = this.ctx.state;
    const container = this.ctx.dom.recordingsList.elm;

    for (const [rec, item] of this.itemElements.entries()) {
      const isHi = this.indexByRec.get(rec) === state.highlightedRecordingIndex;
      item[isHi ? "classOn" : "classOff"]("active");
    }

    const targetIndex = state.highlightedRecordingIndex;
    const isGrid = this.viewMode === "grid";
    const row = isGrid ? Math.floor(targetIndex / this.columns) : targetIndex;
    const totalRows = isGrid
      ? Math.ceil(state.recordingsData.length / this.columns)
      : state.recordingsData.length;

    const style = getComputedStyle(container);
    const paddingTop = parseFloat(style.paddingTop) || 0;
    const paddingBottom = parseFloat(style.paddingBottom) || 0;

    const targetTop = paddingTop + row * this.itemHeight;
    const targetBottom =
      targetTop + (isGrid ? this.cardHeight : this.itemHeight);

    if (row === 0) {
      container.scrollTop = 0;
    } else if (row === totalRows - 1) {
      container.scrollTop = container.scrollHeight;
    } else if (targetTop < container.scrollTop + paddingTop) {
      container.scrollTop = targetTop - paddingTop;
    } else if (
      targetBottom >
      container.scrollTop + container.clientHeight - paddingBottom
    ) {
      container.scrollTop =
        targetBottom - container.clientHeight + paddingBottom;
    }
  }

  /**
   * Triggers playback of a specific recorded file using the local streaming endpoint.
   * @param {Object} rec - The recording metadata object
   */
  async playRecording(rec) {
    const state = this.ctx.state;
    const dom = this.ctx.dom;

    dom.recSearchInput?.elm.blur();
    state.isPlayingRecording = true;
    this.ctx.root.musicBox?.stop();
    const videoUrl = await NetworkingUtility.getFileLink(rec.videoPath);

    dom.recVideoTitle.text(this.getDisplayTitle(rec));

    dom.recVideoPlayer.elm.volume = state.volume;
    await this.ctx.services.Forte?.applyPlaybackDeviceToMediaElement?.(
      dom.recVideoPlayer.elm,
    );
    dom.recVideoPlayer.attr({ src: videoUrl.href });

    dom.recPlayerOverlay.classOff("hidden");
    dom.recVideoPlayer.elm.play();

    this.triggerRecOsd();
  }

  closeRecordingPlayer() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;

    state.isPlayingRecording = false;
    dom.recVideoPlayer.elm.pause();
    dom.recVideoPlayer.attr({ src: "" });
    dom.recPlayerOverlay.classOn("hidden");

    if (this.recOsdTimeout) clearTimeout(this.recOsdTimeout);
  }

  /**
   * Opens the confirmation prompt before deleting a video.
   * @param {Object} rec - The recording object to queue for deletion.
   */
  openDeletePrompt(rec) {
    const displayTitle = this.getDisplayTitle(rec);
    this.ctx.state.pendingDeleteRec = rec;
    this.ctx.state.isDeletePromptOpen = true;
    this.ctx.dom.recDeleteText.text(
      `Are you sure you want to permanently delete "${displayTitle}"?`,
    );
    this.ctx.dom.recDeleteOverlay.classOff("hidden");
  }

  cancelDeletePrompt() {
    this.ctx.state.isDeletePromptOpen = false;
    this.ctx.state.pendingDeleteRec = null;
    this.ctx.dom.recDeleteOverlay.classOn("hidden");
  }

  async confirmDeleteRecording() {
    const state = this.ctx.state;

    if (!state.pendingDeleteRec) return;

    const success = await window.desktopIntegration.ipc.invoke(
      "delete-recording",
      state.pendingDeleteRec.id,
    );

    if (success) {
      this.ctx.modules.infoBar.showTemp(
        "DELETED",
        "Recording session removed.",
        3000,
      );
      state.highlightedRecordingIndex = Math.max(
        0,
        state.highlightedRecordingIndex - 1,
      );
      await this.refreshRecordingsList();
    } else {
      this.ctx.modules.infoBar.showTemp(
        "ERROR",
        "Failed to delete recording.",
        3000,
      );
    }

    this.cancelDeletePrompt();
  }
}
