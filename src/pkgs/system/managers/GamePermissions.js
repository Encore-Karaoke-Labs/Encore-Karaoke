/**
 * Encore Game Permissions
 */

export const GAME_PERMISSIONS = Object.freeze({
  sessionRead: "session.read",
  sessionPluginData: "session.pluginData",
  sessionUi: "session.ui",
  playbackRequest: "playback.request",
  libraryRead: "library.read",
  audioSfx: "audio.sfx",
  identityRead: "identity.read",
  configRead: "config.read",
  configWrite: "config.write",
});

const VALID_PERMISSIONS = new Set(Object.values(GAME_PERMISSIONS));

/**
 * Filters a game's declared permissions down to the supported scopes.
 *
 * @param {string} gameId
 * @param {unknown} declared
 * @returns {Set<string>}
 */
export function normalizeGamePermissions(gameId, declared) {
  const permissions = new Set();

  if (declared === undefined || declared === null) return permissions;

  if (!Array.isArray(declared)) {
    console.warn(
      `[GAMES] Game "${gameId}" declared permissions that are not an array; running with no permissions.`,
    );
    return permissions;
  }

  for (const scope of declared) {
    if (VALID_PERMISSIONS.has(scope)) {
      permissions.add(scope);
    } else {
      console.warn(
        `[GAMES] Game "${gameId}" declared unknown permission "${scope}"; ignoring.`,
      );
    }
  }

  return permissions;
}

/**
 * Builds a context that only exposes the capabilities a game is allowed to use.
 *
 * @param {Object} context - The full Encore context.
 * @param {Object} options
 * @param {string} options.gameId
 * @param {Set<string>} options.permissions
 * @param {string[]} [options.configKeys] - Config keys the game may read/write.
 * @returns {Object} A scoped context for one game.
 */
export function createScopedGameContext(
  context,
  { gameId, permissions, configKeys = [] },
) {
  const allowed = permissions instanceof Set ? permissions : new Set();
  const allowedConfigKeys = new Set(
    Array.isArray(configKeys) ? configKeys : [],
  );
  const warned = new Set();

  const can = (scope) => allowed.has(scope);

  const warnOnce = (scope, member) => {
    const key = `${scope}:${member}`;
    if (warned.has(key)) return;
    warned.add(key);
    console.warn(
      `[GAMES] Game "${gameId}" tried to use "${member}" without the "${scope}" permission.`,
    );
  };

  const denied = (scope, member) => {
    let notified = false;
    return () => {
      if (!notified) {
        notified = true;
        warnOnce(scope, member);
      }
      return undefined;
    };
  };

  const guardMethod = (target, key, scope, fn) => {
    Object.defineProperty(target, key, {
      enumerable: true,
      value: (...args) => {
        if (!can(scope)) return denied(scope, key)();
        return fn(...args);
      },
    });
  };

  const guardRead = (target, key, scope, read) => {
    Object.defineProperty(target, key, {
      enumerable: true,
      get: () => {
        if (!can(scope)) {
          warnOnce(scope, key);
          return undefined;
        }
        return read();
      },
    });
  };

  const sources = context.services || {};
  const sessionSource = sources.SessionsSvc;
  const sessionState = sessionSource?.state || {};

  const scopedState = {};
  guardRead(scopedState, "isSessionActive", GAME_PERMISSIONS.sessionRead, () =>
    Boolean(context.state?.isSessionActive),
  );
  guardRead(scopedState, "songList", GAME_PERMISSIONS.libraryRead, () =>
    Array.isArray(context.state?.songList) ? context.state.songList : [],
  );
  guardRead(
    scopedState,
    "songMap",
    GAME_PERMISSIONS.libraryRead,
    () => context.state?.songMap,
  );

  const scopedSessionState = {};
  const copyList = (value) =>
    Array.isArray(value) ? value.map((entry) => ({ ...entry })) : [];
  guardRead(
    scopedSessionState,
    "participants",
    GAME_PERMISSIONS.sessionRead,
    () => copyList(sessionState.participants),
  );
  guardRead(
    scopedSessionState,
    "leaderboard",
    GAME_PERMISSIONS.sessionRead,
    () => copyList(sessionState.leaderboard),
  );
  guardRead(scopedSessionState, "queue", GAME_PERMISSIONS.sessionRead, () =>
    copyList(sessionState.queue),
  );
  guardRead(
    scopedSessionState,
    "mode",
    GAME_PERMISSIONS.sessionRead,
    () => sessionState.mode,
  );
  guardRead(
    scopedSessionState,
    "singerId",
    GAME_PERMISSIONS.sessionRead,
    () => sessionState.singerId,
  );
  guardRead(
    scopedSessionState,
    "nowPlaying",
    GAME_PERMISSIONS.sessionRead,
    () => (sessionState.nowPlaying ? { ...sessionState.nowPlaying } : null),
  );

  const scopedSessions = {};
  guardRead(scopedSessions, "isHost", GAME_PERMISSIONS.sessionRead, () =>
    Boolean(sessionSource?.isHost),
  );
  guardRead(
    scopedSessions,
    "roomId",
    GAME_PERMISSIONS.sessionRead,
    () => sessionSource?.roomId || null,
  );
  guardRead(scopedSessions, "peer", GAME_PERMISSIONS.sessionRead, () => ({
    id: sessionSource?.peer?.id || null,
  }));
  guardRead(
    scopedSessions,
    "state",
    GAME_PERMISSIONS.sessionRead,
    () => scopedSessionState,
  );
  guardMethod(
    scopedSessions,
    "broadcastPluginData",
    GAME_PERMISSIONS.sessionPluginData,
    (pluginId, payload) =>
      sessionSource?.broadcastPluginData?.(pluginId, payload),
  );

  const scopedServices = {};
  if (
    can(GAME_PERMISSIONS.sessionRead) ||
    can(GAME_PERMISSIONS.sessionPluginData)
  ) {
    scopedServices.SessionsSvc = scopedSessions;
  }

  if (can(GAME_PERMISSIONS.audioSfx)) {
    const forte = sources.Forte;
    const scopedForte = {};
    guardMethod(scopedForte, "playSfx", GAME_PERMISSIONS.audioSfx, (...args) =>
      forte?.playSfx?.(...args),
    );
    scopedServices.Forte = scopedForte;
  }

  if (can(GAME_PERMISSIONS.identityRead)) {
    const identity = sources.Identity;
    const scopedIdentity = {};
    guardMethod(
      scopedIdentity,
      "getProfile",
      GAME_PERMISSIONS.identityRead,
      () => {
        const profile = identity?.getProfile?.() || {};
        return {
          nickname: profile.nickname || null,
          avatar: profile.avatar || null,
        };
      },
    );
    scopedServices.Identity = scopedIdentity;
  }

  const scopedRoot = {};
  if (can(GAME_PERMISSIONS.sessionUi)) {
    scopedRoot.sessions = {};
    guardMethod(
      scopedRoot.sessions,
      "toggleSessionModal",
      GAME_PERMISSIONS.sessionUi,
      (visible) => context.root?.sessions?.toggleSessionModal?.(visible),
    );
  }
  if (can(GAME_PERMISSIONS.playbackRequest)) {
    scopedRoot.playback = {};
    guardMethod(
      scopedRoot.playback,
      "requestSong",
      GAME_PERMISSIONS.playbackRequest,
      (song) => context.root?.playback?.requestSong?.(song),
    );
  }

  const scopedConfig = {};
  const checkConfigKey = (key) => {
    if (!allowedConfigKeys.has(key)) {
      const warningKey = `config-key:${key}`;
      if (!warned.has(warningKey)) {
        warned.add(warningKey);
        console.warn(
          `[GAMES] Game "${gameId}" is not allowed to access config key "${key}".`,
        );
      }
      return false;
    }
    return true;
  };
  guardMethod(scopedConfig, "getItem", GAME_PERMISSIONS.configRead, (key) => {
    if (!checkConfigKey(key)) return undefined;
    return window.config?.getItem?.(key);
  });
  guardMethod(
    scopedConfig,
    "setItem",
    GAME_PERMISSIONS.configWrite,
    (key, value) => {
      if (!checkConfigKey(key)) return undefined;
      return window.config?.setItem?.(key, value);
    },
  );

  return {
    game: {
      id: gameId,
      permissions: [...allowed],
      can,
    },
    state: scopedState,
    services: scopedServices,
    root: scopedRoot,
    config: scopedConfig,
  };
}
