import Html from "../libs/html.js";
import FormatBadge from "./FormatBadge.js";

/**
 * Search result row for both local library songs and YouTube videos.
 * Rows are laid out like a song table: code (or thumbnail), format, title, artist.
 *
 * @example
 * new SearchResultItem({
 *   result,
 *   formats: library.getFormatInfos(result),
 *   top: 0,
 *   height: 64,
 *   onClick: () => submit(),
 * }).appendTo(resultsContainer);
 */
class SearchResultItem extends Html {
  /**
   * @param {Object} options
   * @param {Object} options.result - Search result entry.
   * @param {{label: string, color: string}} [options.format] - Primary format descriptor.
   * @param {{label: string, color: string}[]} [options.formats] - All supported formats.
   * @param {boolean} [options.highlighted] - Initial highlight state.
   * @param {number|null} [options.top] - Absolute top offset in pixels.
   * @param {number|null} [options.height] - Row height in pixels.
   * @param {Function} [options.onClick] - Click handler.
   */
  constructor({
    result,
    format = null,
    formats = null,
    highlighted = false,
    top = null,
    height = null,
    onClick = null,
  } = {}) {
    super("div");
    this.classOn("search-result-item");
    if (top !== null) {
      this.styleJs({
        position: "absolute",
        top: `${top}px`,
        left: "0",
        right: "0",
        ...(height !== null ? { height: `${height}px` } : {}),
      });
    }
    if (onClick) this.on("click", onClick);

    const formatList =
      Array.isArray(formats) && formats.length
        ? formats
        : format
          ? [format]
          : [];

    if (result.type === "youtube") {
      this.buildYouTubeResult(result, formatList);
    } else {
      this.buildLocalResult(result, formatList);
    }

    this.setHighlighted(highlighted);
  }

  /**
   * @param {Object} result
   * @param {{label: string, color: string}[]} formats
   */
  buildLocalResult(result, formats) {
    new Html("div")
      .classOn("search-result-code")
      .text(String(result.code ?? "").padStart(6, "0"))
      .appendTo(this);

    this.buildFormatCell(formats);

    const title = new Html("div").classOn("search-result-title").appendTo(this);
    new Html("span")
      .classOn("search-result-title-text")
      .text(result.title || "")
      .appendTo(title);
    if (result.displayRomaTitle) {
      new Html("span")
        .classOn("search-result-roma")
        .text(`(${result.displayRomaTitle})`)
        .appendTo(title);
    }

    const artist = new Html("div")
      .classOn("search-result-artist")
      .appendTo(this);
    new Html("span")
      .classOn("search-result-artist-text")
      .text(result.artist || "")
      .appendTo(artist);
    if (result.displayRomaArtist) {
      new Html("span")
        .classOn("search-result-roma")
        .text(`(${result.displayRomaArtist})`)
        .appendTo(artist);
    }
  }

  /**
   * @param {Object} result
   * @param {{label: string, color: string}[]} formats
   */
  buildYouTubeResult(result, formats) {
    const thumb = new Html("div").classOn("search-result-thumb").appendTo(this);

    const img = new Html("img")
      .classOn("search-thumbnail")
      .styleJs({ opacity: "0", transition: "opacity 0.3s ease" })
      .appendTo(thumb);
    img.elm.onload = () => img.styleJs({ opacity: "1" });
    img.attr({
      alt: "",
      src:
        result.thumbnail?.thumbnails?.[0]?.url ||
        `https://img.youtube.com/vi/${result.id}/mqdefault.jpg`,
    });

    if (result.length?.simpleText) {
      new Html("span")
        .classOn("search-duration")
        .text(result.length.simpleText)
        .appendTo(thumb);
    }

    this.buildFormatCell(
      formats.length ? formats : [{ label: "YT", color: "#D12F2F" }],
    );

    const title = new Html("div").classOn("search-result-title").appendTo(this);
    new Html("span")
      .classOn("search-result-title-text")
      .text(result.title || "")
      .appendTo(title);

    new Html("div")
      .classOn("search-result-artist")
      .text(result.channelTitle || "")
      .appendTo(this);
  }

  /**
   * @param {{label: string, color: string}[]} formats
   */
  buildFormatCell(formats) {
    const cell = new Html("div").classOn("search-result-format").appendTo(this);
    formats.forEach((format) => {
      new FormatBadge({
        label: format.label,
        color: format.color,
      }).appendTo(cell);
    });
  }

  /**
   * @param {boolean} highlighted
   * @returns {SearchResultItem}
   */
  setHighlighted(highlighted) {
    this[highlighted ? "classOn" : "classOff"]("highlighted");
    return this;
  }
}

export default SearchResultItem;
