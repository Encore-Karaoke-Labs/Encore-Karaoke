import { FuseWorker } from "fuse.js/worker";
import Romanizer from "../../../modules/Romanizer.js";

const FORMAT_COLORS = {
  MTV: "#2F6CD1",
  RealSound: "#B02FD1",
  MIDI: "#D12F9E",
  Multiplex: "#2FD147",
  YouTube: "#D12F2F",
  Chorus: "#FFD700",
  Training: "#FFA53F",
};

export const FORMAT_FILTERS = [
  { label: "MV", name: "Music Video", color: FORMAT_COLORS.MTV },
  { label: "RS", name: "RealSound", color: FORMAT_COLORS.RealSound },
  { label: "MIDI", name: "MIDI", color: FORMAT_COLORS.MIDI },
  { label: "CHR", name: "Chorus", color: FORMAT_COLORS.Chorus },
  { label: "TRN", name: "Training", color: FORMAT_COLORS.Training },
  { label: "MP", name: "Multiplex", color: FORMAT_COLORS.Multiplex },
  { label: "YT", name: "YouTube", color: FORMAT_COLORS.YouTube },
];

const FORMAT_COLORS_BY_LABEL = Object.fromEntries(
  FORMAT_FILTERS.map(({ label, color }) => [label, color]),
);

export default class LibraryManager {
  /**
   * @param {Object} context - The shared context
   */
  constructor(context) {
    this.ctx = context;
    this.fuse = null;
    this.ytSearchAbortController = null;
    this.libraryInfo = null;
    this._searchDebounceTimer = null;

    this.ctx.state.searchResults = [];
    this.ctx.state.highlightedSearchIndex = -1;
    this.ctx.state.isSearching = false;
    this.ctx.state.isSearchOverlayVisible = false;
    this.ctx.state.searchFormatFilter = null;
  }

  /**
   * Initializes the library by loading local song files from the FileSystem service
   * and kicking off the background search indexer.
   */
  async init() {
    const FsSvc = this.ctx.services.FsSvc;

    this.libraryInfo = FsSvc.getLibraryInfo();
    this.ctx.state.songList = FsSvc.getSongList();
    this.ctx.state.newSongsList = FsSvc.getNewSongs
      ? FsSvc.getNewSongs() || []
      : [];
    this.ctx.state.songMap = new Map(
      this.ctx.state.songList.map((s) => [s.code, s]),
    );

    if (window.desktopIntegration) {
      window.desktopIntegration.ipc.send("setRPC", {
        details: `Browsing ${this.ctx.state.songList.length} Songs...`,
        state: `Main Menu`,
      });
    }

    this.buildSearchIndex();
  }

  /**
   * Determines format display details (label and color) based on a song's type/path.
   *
   * @param {Object} song - The song metadata object.
   * @returns {{label: string, color: string}} Style information for the given format.
   */
  getFormatInfo(song) {
    const colors = FORMAT_COLORS;

    if (song.trainingPath) {
      return { label: "TRN", color: colors.Training };
    }

    if (song.chorusPath) {
      return { label: "CHR", color: colors.Chorus };
    }

    if (
      song.type === "youtube" ||
      (song.path && song.path.startsWith("yt://"))
    ) {
      return { label: "YT", color: colors.YouTube };
    }

    if (
      song.type === "multiplexed" ||
      (song.path && song.path.toLowerCase().includes("multiplex"))
    ) {
      return { label: "MP", color: colors.Multiplex };
    }

    if (
      song.type === "mid" ||
      song.type === "kar" ||
      (song.path &&
        (song.path.endsWith(".mid") ||
          song.path.endsWith(".kar") ||
          song.path.endsWith(".rmi")))
    ) {
      return { label: "MIDI", color: colors.MIDI };
    }

    if (song.type === "video" || song.videoPath) {
      return { label: "MV", color: colors.MTV };
    }

    return { label: "RS", color: colors.RealSound };
  }

  /**
   * Determines every format a song supports (capabilities).
   *
   * @param {Object} song - The song metadata object.
   * @returns {{label: string, color: string}[]} Supported format descriptors.
   */
  getFormatInfos(song) {
    if (!song) return [];

    const isYouTube =
      song.type === "youtube" ||
      (song.path && String(song.path).startsWith("yt://"));
    if (isYouTube) {
      return [{ label: "YT", color: FORMAT_COLORS.YouTube }];
    }

    const path = String(song.path || "").toLowerCase();
    const isMidi =
      song.type === "mid" ||
      song.type === "kar" ||
      song.type === "midi" ||
      /\.(mid|kar|rmi)$/.test(path);
    const isMultiplexed =
      song.type === "multiplexed" || path.includes("multiplex");
    const isVideo = song.type === "video" || Boolean(song.videoPath);
    const isAudioSource =
      !isMidi && !isMultiplexed && (song.type !== "video" || !song.path);

    const labels = [];
    const add = (label) => {
      if (label && !labels.includes(label)) labels.push(label);
    };

    add(this.getFormatInfo(song).label);
    if (isVideo) add("MV");
    if (isMidi) add("MIDI");
    if (isMultiplexed) add("MP");
    if (song.chorusPath) add("CHR");
    if (song.trainingPath) add("TRN");
    if (isAudioSource) add("RS");

    return labels.map((label) => ({
      label,
      color: FORMAT_COLORS_BY_LABEL[label] || FORMAT_COLORS.RealSound,
    }));
  }

  /**
   * Builds a search index in the background to prevent lagging the UI during searches.",
   * Also asynchronously romanizes Asian characters for better searchability.
   */
  async buildSearchIndex() {
    console.log("[Encore] Building search index...");

    // Helper to generate acronyms ("Ang Huling El Bimbo" -> "aheb")
    const getAcronym = (text) => {
      if (!text) return "";
      return text
        .replace(/['’]/g, "")
        .split(/[-_.,;:'"()\[\]{}&/|\s]+/)
        .filter(Boolean)
        .map((word) => word[0].toLowerCase())
        .join("");
    };

    const fuseOptions = {
      includeScore: true,
      includeMatches: true,
      threshold: 0.4,
      ignoreLocation: true,
      useExtendedSearch: true,
      keys: [
        { name: "code", weight: 5.0 },
        { name: "title", weight: 3.0 },
        { name: "_titleAcronym", weight: 2.8 },
        { name: "artist", weight: 2.0 },
        { name: "_artistAcronym", weight: 1.8 },
        { name: "_romaTitle", weight: 1.5 },
        { name: "_romaTitleAcronym", weight: 1.4 },
        { name: "_romaArtist", weight: 1.0 },
      ],
    };

    const asianRegex =
      /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;

    for (let song of this.ctx.state.songList) {
      song._titleAcronym = getAcronym(song.title);
      song._artistAcronym = getAcronym(song.artist);
    }

    const workerOptions = {
      numWorkers: 4,
      workerUrl: "./libs/fuse.worker.mjs",
    };

    if (this.fuse) {
      this.fuse.terminate();
    }

    this.fuse = new FuseWorker(
      this.ctx.state.songList,
      fuseOptions,
      workerOptions,
    );

    for (let song of this.ctx.state.songList) {
      let needsRoma = false;
      if (asianRegex.test(song.title) && !song._romaTitle) {
        song._romaTitle = await Romanizer.romanize(song.title);
        needsRoma = true;
      }
      if (asianRegex.test(song.artist) && !song._romaArtist) {
        song._romaArtist = await Romanizer.romanize(song.artist);
        needsRoma = true;
      }

      if (needsRoma) {
        song._romaTitleAcronym = getAcronym(song._romaTitle);
        song._romaArtistAcronym = getAcronym(song._romaArtist);
      }
    }
    if (this.fuse) {
      this.fuse.terminate();
    }
    this.fuse = new FuseWorker(
      this.ctx.state.songList,
      fuseOptions,
      workerOptions,
    );
    console.log("[Encore] Search index complete.");
  }

  /**
   * Internal search logic to retrieve results from the indexer synchronously.
   *
   * @param {string} rawQuery - Text input to search.
   * @returns {Array} - Formatted and sorted local results.
   */
  async getLocalSearchResults(rawQuery) {
    if (!rawQuery || !this.fuse) return [];

    const cleanQuery = rawQuery
      .replace(/[-_.,;:'"()\[\]{}&/|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const tokens = cleanQuery.split(" ").filter(Boolean);
    let fuseQuery;

    if (tokens.length > 1) {
      fuseQuery = {
        $and: tokens.map((token) => ({
          $or: [
            { code: token },
            { title: token },
            { artist: token },
            { _romaTitle: token },
            { _romaArtist: token },
            { _titleAcronym: token },
            { _artistAcronym: token },
            { _romaTitleAcronym: token },
            { _romaArtistAcronym: token },
          ],
        })),
      };
    } else {
      fuseQuery = {
        $or: [
          { code: cleanQuery },
          { title: cleanQuery },
          { artist: cleanQuery },
          { _romaTitle: cleanQuery },
          { _romaArtist: cleanQuery },
          { _titleAcronym: cleanQuery },
          { _artistAcronym: cleanQuery },
          { _romaTitleAcronym: cleanQuery },
          { _romaArtistAcronym: cleanQuery },
        ],
      };
    }

    const fuseResults = await this.fuse.search(fuseQuery);

    let localResults = fuseResults.slice(0, 75).map((result) => {
      const s = result.item;
      let displayRomaTitle = null;
      let displayRomaArtist = null;

      if (result.matches) {
        for (const match of result.matches) {
          if (match.key.includes("_romaTitle")) displayRomaTitle = s._romaTitle;
          if (match.key.includes("_romaArtist"))
            displayRomaArtist = s._romaArtist;
        }
      }
      return { ...s, type: "local", displayRomaTitle, displayRomaArtist };
    });

    const isNumericQuery = /^\d+$/.test(rawQuery);
    const queryNumber = isNumericQuery ? parseInt(rawQuery, 10) : null;
    const normQuery = rawQuery.replace(/[\W_]+/g, "");

    localResults.sort((a, b) => {
      let aExactCode =
        isNumericQuery && parseInt(a.code, 10) === queryNumber ? 1 : 0;
      let bExactCode =
        isNumericQuery && parseInt(b.code, 10) === queryNumber ? 1 : 0;
      if (aExactCode !== bExactCode) return bExactCode - aExactCode;

      let aExactTitle =
        a.title && a.title.toLowerCase().replace(/[\W_]+/g, "") === normQuery
          ? 1
          : 0;
      let bExactTitle =
        b.title && b.title.toLowerCase().replace(/[\W_]+/g, "") === normQuery
          ? 1
          : 0;
      if (aExactTitle !== bExactTitle) return bExactTitle - aExactTitle;

      return 0;
    });

    return localResults;
  }

  /**
   * Schedules a search after a short delay (essentially debouncing).
   *
   * @param {string} query - The raw text input from the user.
   * @param {number} [delay] - Debounce delay in milliseconds.
   */
  scheduleSearch(query, delay = 250) {
    this.cancelPendingSearch();
    this._searchDebounceTimer = setTimeout(() => {
      this._searchDebounceTimer = null;
      this.performSearch(query);
    }, delay);
  }

  /**
   * Cancels a scheduled debounced search, if one is pending.
   */
  cancelPendingSearch() {
    if (this._searchDebounceTimer) {
      clearTimeout(this._searchDebounceTimer);
      this._searchDebounceTimer = null;
    }
  }

  /**
   * Queries both local indexing and YouTube APIs to render a blended set of results.
   *
   * @param {string} query - The raw text input from the user.
   */
  async performSearch(query) {
    const rawQuery = query.trim().toLowerCase();
    const state = this.ctx.state;
    const ui = this.ctx.root.ui;

    this.cancelPendingSearch();

    if (!rawQuery) {
      if (this.ytSearchAbortController) {
        this.ytSearchAbortController.abort();
        this.ytSearchAbortController = null;
      }
      this._searchId = (this._searchId || 0) + 1;
      state.isSearching = false;
      state.searchResults = [];
      ui.renderSearchResults(true);
      return;
    }

    this._searchId = (this._searchId || 0) + 1;
    const currentSearchId = this._searchId;

    state.isSearching = true;

    const localResults = await this.getLocalSearchResults(rawQuery);

    if (this._searchId !== currentSearchId) return;

    state.searchResults = [...localResults];
    ui.renderSearchResults();

    if (state.isSessionActive) {
      state.isSearching = false;
      return;
    }

    if (this.ytSearchAbortController) {
      this.ytSearchAbortController.abort();
    }
    this.ytSearchAbortController = new AbortController();

    try {
      const res = await fetch(
        `http://127.0.0.1:${state.actualPort}/yt-search?q=${encodeURIComponent(rawQuery)}`,
        { signal: this.ytSearchAbortController.signal },
      );
      const data = await res.json();
      const ytItems = (data.items || [])
        .filter((i) => i.type === "video")
        .map((i) => ({ ...i, type: "youtube" }));

      state.searchResults = [...localResults, ...ytItems];
      ui.renderSearchResults();
    } catch (e) {
      if (e.name === "AbortError") {
        console.log("[Encore] YT Search aborted");
      } else {
        console.error("[Encore] YT Search failed", e);
      }
    } finally {
      state.isSearching = false;
    }
  }
  /**
   * Cleans up running worker threads and active controllers.
   */
  destroy() {
    this.cancelPendingSearch();
    if (this.ytSearchAbortController) {
      this.ytSearchAbortController.abort();
      this.ytSearchAbortController = null;
    }
    if (this.fuse) {
      this.fuse.terminate();
      this.fuse = null;
    }
  }
}
