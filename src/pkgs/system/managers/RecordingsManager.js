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

    this.renderedItems = new Map();
    this.thumbnailRequests = new Map();
    this.listContent = null;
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

    this.updateViewToggle();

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
    }
  }

  async refreshRecordingsList() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;

    dom.recordingsList.clear();
    this.renderedItems.clear();
    this.listContent = null;
    state.recordingsData = [];

    try {
      const recordings =
        await window.desktopIntegration.ipc.invoke("get-recordings");

      if (!recordings || recordings.length === 0) {
        new Html("div")
          .styleJs({
            opacity: "0.5",
            fontStyle: "italic",
            padding: "2rem",
            textAlign: "center",
            fontSize: "1.2rem",
          })
          .text("No recordings found. Go sing a song and capture the moment!")
          .appendTo(dom.recordingsList);
        return;
      }

      state.recordingsData = recordings;
      this.renderRecordings();
    } catch (e) {
      new Html("div")
        .styleJs({
          opacity: "0.5",
          fontStyle: "italic",
          padding: "2rem",
          textAlign: "center",
          fontSize: "1.2rem",
          color: "#ff5555",
        })
        .text("Failed to load recordings.")
        .appendTo(dom.recordingsList);
    }
  }

  /**
   * Rebuilds the list and virtualization geometry from the current data.
   */
  renderRecordings() {
    const state = this.ctx.state;
    const dom = this.ctx.dom;

    if (!state.recordingsData.length) return;

    dom.recordingsList.clear();
    this.renderedItems.clear();
    this.listContent = null;

    this.computeLayout();

    const totalHeight = this.getContentHeight();
    this.listContent = new Html("div")
      .styleJs({
        height: `${totalHeight}px`,
        position: "relative",
        width: "100%",
        flexShrink: "0",
      })
      .appendTo(dom.recordingsList);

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

    if (!state.recordingsData.length || !this.listContent) return;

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

    for (const [idx, itemHtml] of this.renderedItems.entries()) {
      if (!visibleIndices.has(idx)) {
        itemHtml.elm.remove();
        this.renderedItems.delete(idx);
      }
    }

    for (let i = startIndex; i <= endIndex; i++) {
      if (!this.renderedItems.has(i)) {
        const itemElement = this.createRecordingItemDOM(
          i,
          state.recordingsData[i],
        );
        this.renderedItems.set(i, itemElement);
      }
    }
  }

  createRecordingItemDOM(idx, rec) {
    const state = this.ctx.state;
    const isGrid = this.viewMode === "grid";
    const row = isGrid ? Math.floor(idx / this.columns) : idx;
    const column = isGrid ? idx % this.columns : 0;

    const position = isGrid
      ? {
          top: `${row * this.itemHeight}px`,
          left: `${this.gridPadding + column * (this.cardWidth + this.gridGap)}px`,
          width: `${this.cardWidth}px`,
          height: `${this.cardHeight}px`,
        }
      : {
          top: `${row * this.itemHeight}px`,
          left: "0",
          right: "0",
          height: `${this.itemHeight}px`,
        };

    const item = new Html("div")
      .classOn("rec-item", isGrid ? "rec-item-grid" : "rec-item-list")
      .styleJs({
        position: "absolute",
        ...position,
        cursor: "var(--cursor-pointer)",
        margin: "0",
        boxSizing: "border-box",
      })
      .appendTo(this.listContent);

    if (idx === state.highlightedRecordingIndex) {
      item.classOn("active");
    }

    const displayTitle =
      rec.title.split("-").slice(0, -3).join("-") || rec.title;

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
        state.highlightedRecordingIndex = idx;
        this.updateRecordingsHighlight();
        this.openDeletePrompt(rec);
      },
    }).appendTo(item);

    item.on("click", () => {
      state.highlightedRecordingIndex = idx;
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

    for (const [idx, item] of this.renderedItems.entries()) {
      const isHi = idx === state.highlightedRecordingIndex;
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

    state.isPlayingRecording = true;
    this.ctx.root.musicBox?.stop();
    const videoUrl = await NetworkingUtility.getFileLink(rec.videoPath);

    const displayTitle =
      rec.title.split("-").slice(0, -3).join("-") || rec.title;
    dom.recVideoTitle.text(displayTitle);

    dom.recVideoPlayer.elm.volume = state.volume;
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
    const displayTitle =
      rec.title.split("-").slice(0, -3).join("-") || rec.title;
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
