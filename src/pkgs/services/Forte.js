import { ForteAudioCore } from "./core/AudioCore.js";
import { logVerbose, logVerboseWarn, state } from "./core/State.js";
import { ForteHarana } from "./modules/Harana.js";
import { ForteMicrophone } from "./modules/Microphone.js";
import { ForteMusicChain } from "./modules/MusicChain.js";
import { FortePianoRoll } from "./modules/PianoRoll.js";
import { FortePlayback } from "./modules/Playback.js";
import { ForteRhythm } from "./modules/Rhythm.js";
import { ForteScoring } from "./modules/Scoring.js";
import { ForteSFX } from "./modules/SFX.js";
import { ForteSynthesizer } from "./modules/Synthesizer.js";

// DI Container instances
let audioCore;
let pianoRoll;
let synthesizer;
let microphone;
let musicChain;
let scoring;
let harana;
let playback;
let rhythm;
let sfx;

/**
 * Dispatches an event notifying the frontend of a change in playback status.
 */
function dispatchPlaybackUpdate() {
  document.dispatchEvent(
    new CustomEvent("Encore.Forte.Playback.Update", {
      detail: pkg.data.getPlaybackState(),
    }),
  );
  if (state.verbose) {
    logVerbose("Dispatching playback update", pkg.data.getPlaybackState());
  }
}

const pkg = {
  name: "Forte Sound Engine Service",
  svcName: "ForteSvc",
  type: "svc",
  privs: 0,

  /**
   * Instantiates global audio contexts and pipeline nodes.
   *
   * @param {Object} Root - Global Application object.
   */
  start: async function (Root) {
    logVerbose("Starting Forte Sound Engine Service for Encore.");

    const config = await window.config.getAll();
    state.ui.displayGuideMelody = config.displayGuide ?? true;

    audioCore = new ForteAudioCore(state, config);
    await audioCore.initialize();

    harana = new ForteHarana(state);

    pianoRoll = new FortePianoRoll(state, harana);
    pianoRoll.initialize();

    microphone = new ForteMicrophone(state, audioCore);
    musicChain = new ForteMusicChain(state, audioCore);
    scoring = new ForteScoring(state, audioCore, pianoRoll);

    synthesizer = new ForteSynthesizer(
      state,
      audioCore,
      dispatchPlaybackUpdate,
    );

    rhythm = new ForteRhythm(
      state,
      audioCore,
      synthesizer,
      dispatchPlaybackUpdate,
    );

    synthesizer.onDrumKitChanged = (channelNumber, preset) =>
      rhythm.handleKitChange(channelNumber, preset);
    synthesizer.onMidiOutputChanged = () => rhythm.handleMidiOutputChanged();

    playback = new FortePlayback(
      state,
      audioCore,
      synthesizer,
      scoring,
      pianoRoll,
      dispatchPlaybackUpdate,
      harana,
      rhythm,
    );

    sfx = new ForteSFX(state, audioCore, synthesizer);

    await synthesizer.initialize();
    try {
      synthesizer.getMidiOutputDevices();
    } catch (e) {
      logVerboseWarn("Could not query MIDI output devices:", e);
    }

    try {
      await rhythm.initialize();
    } catch (e) {
      logVerboseWarn("Could not initialize the rhythm engine:", e);
    }

    await pkg.data.initializeScoringEngine();
  },

  data: {
    getRecordingAudioStream: () => state.recording.audioStream,
    getSessionPerformanceAudioStream: () => state.recording.sessionAudioStream,
    getMicAudioStream: () => state.recording.micAudioStream,
    getSessionMicAudioStream: () => state.recording.sessionMicAudioStream,
    setSessionMicMuted: (muted) => {
      const node = state.recording.sessionMicGainNode;
      if (!node) return;

      const now = node.context.currentTime;
      node.gain.cancelScheduledValues(now);
      node.gain.setTargetAtTime(muted ? 0 : 1, now, 0.015);
    },
    getMusicAudioStream: () => state.recording.musicAudioStream,

    loadSfx: (url) => sfx.loadSfx(url),
    playSfx: (url, volume) => sfx.playSfx(url, volume),
    stopSfx: () => sfx.stopSfx(),

    loadBgm: (url) => sfx.loadBgm(url),
    playBgm: (url, volume, fadeIn) => sfx.playBgm(url, volume, fadeIn),
    stopBgm: (fadeOut) => sfx.stopBgm(fadeOut),

    playRemoteStream: (peerId, stream, options) =>
      sfx.playRemoteStream(peerId, stream, options),
    stopRemoteStream: (peerId) => sfx.stopRemoteStream(peerId),
    clearRemoteStreams: () => sfx.clearRemoteStreams(),

    getPlaybackDevices: () => audioCore.getPlaybackDevices(),
    setPlaybackDevice: (deviceId) =>
      audioCore.setPlaybackDevice(deviceId, dispatchPlaybackUpdate),
    registerPlaybackMediaElement: (element) =>
      audioCore.registerMediaElement(element),
    applyPlaybackDeviceToMediaElement: (element) =>
      audioCore.applyOutputToMediaElement(element),

    getMidiOutputDevices: () => synthesizer.getMidiOutputDevices(),
    setMidiOutputDevice: (deviceId, port = 0) =>
      synthesizer.setMidiOutputDevice(deviceId, port),

    setPianoRollContainer: (containerSelector) =>
      pianoRoll.setContainer(containerSelector),
    togglePianoRollVisibility: (bool) => pianoRoll.toggleVisibility(bool),

    getSessionPianoRollBundle: (songKey, updateStatusCache) =>
      pianoRoll.getSessionPianoRollBundle(songKey, updateStatusCache),
    getSessionPianoRollState: (currentTime) =>
      pianoRoll.getSessionPianoRollState(currentTime),
    getSessionPianoRollNoteCount: () =>
      pianoRoll.getSessionPianoRollNoteCount(),
    getSessionPianoRollNotes: (startIndex) =>
      pianoRoll.getSessionPianoRollNotes(startIndex),
    setupRemotePianoRoll: (data) => pianoRoll.setupRemotePianoRoll(data),
    appendRemotePianoRollNotes: (data) =>
      pianoRoll.appendRemotePianoRollNotes(data),
    updateRemotePianoRoll: (data) => pianoRoll.updateRemotePianoRoll(data),
    stopRemotePianoRoll: () => pianoRoll.stopRemotePianoRoll(),

    loadSoundFont: (url) => synthesizer.loadSoundFont(url, playback),
    loadTrack: (url, chorusUrl = null, midiGuideUrl = null, options) =>
      playback.loadTrack(url, chorusUrl, midiGuideUrl, options),
    toggleChorus: () => playback.toggleChorus(),
    toggleTraining: () => playback.toggleTraining(),
    setTrainingEnabled: (enabled) => playback.setTrainingEnabled(enabled),
    cycleTraining: () => playback.cycleTraining(),
    playTrack: () => playback.playTrack(),
    pauseTrack: () => playback.pauseTrack(),
    stopTrack: () => playback.stopTrack(),

    setTrackVolume: (level) => {
      audioCore.setTrackVolume(level);
      synthesizer.sendExternalMasterVolume(audioCore.getEffectiveVolume());
    },
    setBackgroundVolume: (level) => {
      audioCore.setBackgroundVolume(level);
      synthesizer.sendExternalMasterVolume(audioCore.getEffectiveVolume());
    },
    setSfxVolume: (level) => audioCore.setSfxVolume(level),
    setSessionVolume: (level) => audioCore.setSessionVolume(level),
    setSessionDeafened: (deafened) => {
      audioCore.setSessionDeafened(deafened);
      document.dispatchEvent(
        new CustomEvent("Encore.Sessions.DeafenStateUpdate", {
          detail: { deafened: Boolean(deafened) },
        }),
      );
    },
    getSessionMonitorState: () => audioCore.getSessionMonitorState(),
    getSessionLevel: () => audioCore.getSessionLevel(),

    setVerbose: (enabled) => {
      state.verbose = Boolean(enabled);
      if (state.verbose) logVerbose("Verbose logging enabled");
    },

    setMultiplexPan: (panValue) => playback.setMultiplexPan(panValue),
    setSkipToFirstNoteOn: (enable) => playback.setSkipToFirstNoteOn(enable),
    setTranspose: (semitones) => playback.setTranspose(semitones),
    setTempo: (rate) => playback.setTempo(rate),
    setGuideTrackVolume: (volume) => playback.setGuideTrackVolume(volume),

    setChannelVolume: (channelNumber, volume) =>
      synthesizer.setChannelVolume(channelNumber, volume),
    setChannelExpression: (channelNumber, expression) =>
      synthesizer.setChannelExpression(channelNumber, expression),
    switchDrumPreset: (channelNumber, drumPreset) =>
      synthesizer.switchDrumPreset(channelNumber, drumPreset),
    getAvailableDrumPresets: () => synthesizer.getAvailableDrumPresets(),
    getCurrentDrumPreset: (channelNumber) =>
      synthesizer.getCurrentDrumPreset(channelNumber),
    playNote: (channelNumber, midiNote, velocity) => {
      synthesizer.playNote(channelNumber, midiNote, velocity);
    },
    stopNote: (channelNumber, midiNote) => {
      synthesizer.stopNote(channelNumber, midiNote);
    },

    getRhythmState: () => rhythm.getState(),
    getRhythmList: () => rhythm.getRhythmList(),
    cycleRhythm: (direction = "right") => rhythm.cycleRhythm(direction),
    setRhythm: (index) => rhythm.setRhythm(index),
    getActiveDrumChannel: () => rhythm.getActiveDrumChannel(),
    getActiveDrumPreset: () => rhythm.getActiveDrumPreset(),
    switchActiveDrumPreset: (drumPreset) => {
      if (rhythm.getState().rhythmActive) {
        return rhythm.setActiveDrumPreset(drumPreset);
      }

      return synthesizer.switchDrumPreset(9, drumPreset);
    },

    getScoringState: () => scoring.getScoringState(),
    getPlaybackState: () => playback.getPlaybackState(),
    setScoringEnabled: (enabled) => {
      state.scoring.userDisabled = state.scoring.forced
        ? false
        : !Boolean(enabled);
    },
    setScoringForced: (enabled) => {
      state.scoring.forced = Boolean(enabled);
      if (state.scoring.forced) {
        state.scoring.userDisabled = false;
      }
    },
    setDisplayGuideMelody: (enabled) => {
      state.ui.displayGuideMelody = Boolean(enabled);
      if (!enabled && pianoRoll) {
        pianoRoll.toggleVisibility(false);
      }
    },

    initializeScoringEngine: async () => {
      if (!audioCore.context) return;
      await microphone.getMicDevices();
      await microphone.startMicInput(state.scoring.currentMicDeviceId, scoring);
    },

    runLatencyTest: () => scoring.runLatencyTest(),
    setLatency: (latencySeconds) => scoring.setLatency(latencySeconds),

    getMicDevices: () => microphone.getMicDevices(),
    setMicDevice: (deviceId) => microphone.setMicDevice(deviceId, scoring),
    setMicInputEnabled: (enabled) =>
      microphone.setMicInputEnabled(enabled, scoring),
    stopMicInput: () => microphone.stopMicInput(),
    startMicInput: (deviceId) => microphone.startMicInput(deviceId, scoring),

    loadVocalChain: (chainConfig) => microphone.loadVocalChain(chainConfig),
    rebuildVocalChain: () => microphone.rebuildVocalChain(),
    setPluginParameter: (pluginIndex, paramName, value) =>
      microphone.setPluginParameter(pluginIndex, paramName, value),
    setMicMonitorEnabled: (enabled) => microphone.setMicMonitorEnabled(enabled),
    setMicMonitorWetOnly: (enabled) =>
      microphone.setMicMonitorWetOnly(enabled),
    setMicMonitorVolume: (level) => microphone.setMicMonitorVolume(level),
    setMicRecordingVolume: (level) => microphone.setMicRecordingVolume(level),
    setMusicRecordingVolume: (level) =>
      microphone.setMusicRecordingVolume(level),
    getVocalChainState: () => microphone.getVocalChainState(),

    loadMusicChain: (chainConfig) => musicChain.loadMusicChain(chainConfig),
    rebuildMusicChain: () => musicChain.rebuildMusicChain(),
    setMusicPluginParameter: (pluginIndex, paramName, value) =>
      musicChain.setPluginParameter(pluginIndex, paramName, value),
    getMusicChainState: () => musicChain.getMusicChainState(),
  },

  end: async function () {
    logVerbose("Shutting down.");
    if (pianoRoll) pianoRoll.cleanup();
    if (microphone) microphone.cleanup();
    if (musicChain) musicChain.cleanup();
    if (audioCore) audioCore.cleanup();
    if (sfx) sfx.cleanup();
    if (rhythm) rhythm.cleanup();
    if (playback) playback.cleanup();
    if (synthesizer) synthesizer.cleanup();
  },
};

export default pkg;
