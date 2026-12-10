import Html from "../../../libs/html.js";
import {
  createScopedGameContext,
  normalizeGamePermissions,
} from "./GamePermissions.js";

export default class GamesManager {
  /**
   * @param {Object} context - The shared context
   */
  constructor(context) {
    this.ctx = context;
    this.loadedGames = new Map();
    this.gamePermissions = new Map();
    this.container = null;
    this.isVisible = false;
    this.activeGameId = null;

    this.boundKeydown = (e) => {
      if (!this.isVisible) return;

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();

        if (this.activeGameId && this.loadedGames.has(this.activeGameId)) {
          const game = this.loadedGames.get(this.activeGameId);
          if (typeof game.handleEscape === "function") {
            game.handleEscape();
            return;
          }
        }
        this.hideOverlay();
      } else {
        if (this.activeGameId && this.loadedGames.has(this.activeGameId)) {
          const game = this.loadedGames.get(this.activeGameId);
          if (typeof game.handleKeyDown === "function") {
            game.handleKeyDown(e);
          }
        }
      }
    };
  }

  async init() {
    this.container = new Html("div")
      .classOn("games-api-container", "hidden")
      .styleJs({
        position: "absolute",
        inset: "0",
        zIndex: "500000",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0, 0, 0, 0.9)",
        backdropFilter: "blur(15px)",
      })
      .appendTo(this.ctx.wrapper.elm);

    window.addEventListener("keydown", this.boundKeydown, true);

    const gamesToLoad = this.ctx.config.enabledGames || [
      "/games/Dares.js",
      "/games/Roulette.js",
    ];
    const manager = this;
    console.log("[GAMES] Loading games");

    for (const gamePath of gamesToLoad) {
      try {
        const GameModule = await import(gamePath);
        const GameDefinition = GameModule.default;
        const gameId =
          GameDefinition.id ||
          String(gamePath).split("/").pop().replace(/\.js$/i, "").toLowerCase();
        const pluginPolicy = {
          hostOnly: new Set(GameDefinition.pluginActions?.hostOnly || []),
          guest: new Set(GameDefinition.pluginActions?.guest || []),
        };
        const gameHost = {
          showOverlay: (id) => manager.showOverlay(id),
          hideOverlay: () => manager.hideOverlay(),
          get container() {
            return manager.container;
          },
          isPluginSenderAllowed: (payload) =>
            manager.isPluginSenderAllowed(payload, pluginPolicy),
        };
        const permissions = normalizeGamePermissions(
          gameId,
          GameDefinition.permissions,
        );
        const gameContext = createScopedGameContext(this.ctx, {
          gameId,
          permissions,
          configKeys: GameDefinition.configKeys,
        });

        const gameInstance = new GameDefinition(gameContext, gameHost);
        await gameInstance.init();
        this.loadedGames.set(gameInstance.id, gameInstance);
        this.gamePermissions.set(gameInstance.id, [...permissions]);
        console.log(
          `[GAMES API] Successfully loaded: ${gameInstance.name} (${permissions.size} permissions)`,
        );
      } catch (e) {
        console.error(`[GAMES API] Failed to load game at ${gamePath}:`, e);
      }
    }
  }

  getAvailableGames() {
    const gamesList = [];
    for (const [id, instance] of this.loadedGames.entries()) {
      gamesList.push({
        id,
        name: instance.name || id,
        version: instance.version || "1.0.0",
        permissions: this.gamePermissions.get(id) || [],
        instance,
      });
    }
    return gamesList;
  }

  /**
   * Validates that a plugin-data payload comes from a trusted sender.
   *
   * Games declare which actions are host-only and which guests may send via
   * the static `pluginActions` property:
   *   static pluginActions = { hostOnly: [...], guest: [...] };
   *
   * @param {Object} payload - Plugin payload from the Sessions service.
   * @param {{hostOnly?: Set<string>, guest?: Set<string>}} policy
   * @returns {boolean}
   */
  isPluginSenderAllowed(payload, policy = {}) {
    const SessionsSvc = this.ctx.services?.SessionsSvc;
    if (!SessionsSvc || !payload) return false;

    const senderId = payload.senderId;
    if (!senderId) return false;

    const hostOnly = policy.hostOnly || new Set();
    const guest = policy.guest || new Set();

    const fromHost = SessionsSvc.isHost
      ? senderId === SessionsSvc.peer?.id
      : senderId === SessionsSvc.roomId;

    if (hostOnly.has(payload.action)) {
      if (!fromHost) {
        console.warn(
          `[GAMES] Ignored "${payload.action}" from non-host participant ${senderId}.`,
        );
        return false;
      }
      return true;
    }

    if (guest.has(payload.action)) {
      const participants = SessionsSvc.state?.participants || [];
      return participants.some((entry) => entry.id === senderId);
    }

    return false;
  }

  showOverlay(gameId) {
    this.activeGameId = gameId;
    this.container.classOff("hidden");
    this.isVisible = true;
  }

  hideOverlay() {
    if (this.container) {
      this.container.classOn("hidden");
      this.container.clear();
    }
    this.isVisible = false;
    this.activeGameId = null;
  }

  broadcastPlaybackState(state, payload) {
    for (const [id, game] of this.loadedGames.entries()) {
      if (typeof game.onPlaybackStateChange === "function") {
        try {
          game.onPlaybackStateChange(state, payload);
        } catch (e) {
          console.error(
            `[GAMES API] Error in game ${id} handling playback state:`,
            e,
          );
        }
      }
    }
  }

  destroy() {
    window.removeEventListener("keydown", this.boundKeydown, true);
    for (const game of this.loadedGames.values()) {
      if (typeof game.destroy === "function") game.destroy();
    }
    this.loadedGames.clear();
    this.gamePermissions.clear();
    if (this.container) this.container.cleanup();
  }
}
