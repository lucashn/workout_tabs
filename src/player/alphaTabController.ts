import * as alphaTab from '@coderline/alphatab';
import type {
  NotationProfile,
  PlaybackBarRange,
  PlayerLayoutMode,
  TabFormat,
  TabRecord,
  ThemeMode,
} from '../types/models';
import { applyAlphaTabTheme } from './themeColors';
import { MixerController } from './mixerController';
import { clampZoom } from '../storage/preferences';
import { clampBackingTrackOffsetMs } from '../storage/backingTrackStore';
import {
  findBarNumberForTick,
  findBarRangeForTicks,
  findStartTickForBar,
  findTickRangeForBars,
  type TickBarEntry,
} from './barTickMapper';

export class LoadCancelledError extends Error {
  constructor() {
    super('Carregamento substituído por outra tablatura.');
    this.name = 'LoadCancelledError';
  }
}

export function parseTabScore(
  format: TabFormat,
  data: ArrayBuffer,
  settings?: alphaTab.Settings
): alphaTab.model.Score {
  if (data.byteLength === 0) {
    throw new Error('Arquivo vazio.');
  }
  const effectiveSettings = settings ?? new alphaTab.Settings();
  let score: alphaTab.model.Score;
  if (format === 'alphatex') {
    const tex = new TextDecoder().decode(new Uint8Array(data));
    if (!tex.trim()) {
      throw new Error('Arquivo AlphaTex vazio.');
    }
    score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, effectiveSettings);
  } else {
    score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
      new Uint8Array(data),
      effectiveSettings
    );
  }
  if (!score || score.tracks.length === 0 || score.masterBars.length === 0) {
    throw new Error('A tablatura não contém trilhas ou compassos válidos.');
  }
  return score;
}

export interface AlphaTabControllerEvents {
  onScoreLoaded?: (score: alphaTab.model.Score) => void;
  onSoundFontLoaded?: () => void;
  onPlayerStateChanged?: (playing: boolean) => void;
  onPlayedBeatChanged?: (beat: alphaTab.model.Beat) => void;
  onPositionChanged?: (args: {
    currentTick: number;
    endTick: number;
    originalTempo: number;
    modifiedTempo: number;
  }) => void;
  onPlayerFinished?: () => void;
  onPlaybackRangeBarsChanged?: (range: PlaybackBarRange | null) => void;
  onError?: (message: string) => void;
}

export class AlphaTabController {
  private readonly container: HTMLElement;
  private readonly scrollElement: HTMLElement;
  private readonly events: AlphaTabControllerEvents;
  private readonly mixer: MixerController;

  private api: alphaTab.AlphaTabApi | null = null;
  private currentScore: alphaTab.model.Score | null = null;
  private cachedTickCacheRef: alphaTab.midi.MidiTickLookup | null = null;
  private cachedTickBarEntries: TickBarEntry[] = [];
  private selectedTrackIndex = 0;
  private currentTheme: ThemeMode = 'dark';
  private currentZoom = 1.5;
  private notationProfile: NotationProfile = 'tab';
  private layoutMode: PlayerLayoutMode = 'horizontal';
  private chordDiagrams = false;
  private lyrics = false;
  private transposeSemitones = 0;
  private soundFontReady = false;
  private playerReady = false;
  private audioReadyResolvers: Array<() => void> = [];
  private pendingCustomSoundFont: ArrayBuffer | null = null;
  private embeddedBackingTrack: alphaTab.model.BackingTrack | undefined;
  private hasExternalBackingTrack = false;
  private nativeSyncPoints = false;
  private backingTrackOffsetMs = 0;
  private mediaEnabled = true;
  private mediaVolume = 1.0;
  private synthesizerEnabled = true;
  private synthesizerVolume = 1.0;
  private pendingLoad: {
    loadedScore: alphaTab.model.Score | null;
    resolve: (score: alphaTab.model.Score) => void;
    reject: (err: Error) => void;
  } | null = null;
  private resizeTimer: number | null = null;
  private readonly handleResize = (): void => {
    if (this.resizeTimer !== null) {
      window.clearTimeout(this.resizeTimer);
    }
    this.resizeTimer = window.setTimeout(() => {
      this.resizeTimer = null;
      this.syncScrollOffset();
    }, 120);
  };

  constructor(
    container: HTMLElement,
    scrollElement: HTMLElement,
    initialTheme: ThemeMode,
    initialZoom: number,
    events: AlphaTabControllerEvents
  ) {
    this.container = container;
    this.scrollElement = scrollElement;
    this.currentTheme = initialTheme;
    this.currentZoom = clampZoom(initialZoom);
    this.events = events;
    this.mixer = new MixerController(() => this.api);
  }

  getMixer(): MixerController {
    return this.mixer;
  }

  getSelectedTrackIndex(): number {
    return this.selectedTrackIndex;
  }

  getSelectedTrack(): alphaTab.model.Track | null {
    if (!this.currentScore) return null;
    return this.currentScore.tracks[this.selectedTrackIndex] ?? this.currentScore.tracks[0] ?? null;
  }

  getNotationProfile(): NotationProfile {
    return this.notationProfile;
  }

  getLayoutMode(): PlayerLayoutMode {
    return this.layoutMode;
  }

  getChordDiagrams(): boolean {
    return this.chordDiagrams;
  }

  getLyrics(): boolean {
    return this.lyrics;
  }

  getTransposeSemitones(): number {
    return this.transposeSemitones;
  }

  isSoundFontReady(): boolean {
    return this.soundFontReady;
  }

  isAudioReady(): boolean {
    return this.soundFontReady && this.playerReady;
  }

  waitUntilAudioReady(timeoutMs = 6000): Promise<void> {
    if (this.isAudioReady()) return Promise.resolve();
    return new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        resolve();
      };
      const timer = window.setTimeout(finish, timeoutMs);
      this.audioReadyResolvers.push(finish);
    });
  }

  private flushAudioReady(): void {
    if (!this.isAudioReady()) return;
    this.resolveAllAudioReady();
  }

  private resolveAllAudioReady(): void {
    if (this.audioReadyResolvers.length === 0) return;
    const resolvers = this.audioReadyResolvers.splice(0);
    for (const resolve of resolvers) resolve();
  }

  getIsLooping(): boolean {
    return this.api?.isLooping ?? false;
  }

  getPlaybackSpeed(): number {
    return this.api?.playbackSpeed ?? 1;
  }

  getBaseTempo(): number {
    return this.currentScore?.tempo ?? 120;
  }

  getBarCount(): number {
    return this.currentScore?.masterBars.length ?? 0;
  }

  hasLoadedBackingTrack(): boolean {
    return this.hasExternalBackingTrack || Boolean(this.embeddedBackingTrack?.rawAudioFile?.length);
  }

  isEmbeddedBackingTrackActive(): boolean {
    return !this.hasExternalBackingTrack && Boolean(this.embeddedBackingTrack?.rawAudioFile?.length);
  }

  hasNativeSyncPoints(): boolean {
    return this.nativeSyncPoints;
  }

  isMediaEnabled(): boolean {
    return this.mediaEnabled;
  }

  getMediaVolume(): number {
    return this.mediaVolume;
  }

  isSynthesizerEnabled(): boolean {
    return this.synthesizerEnabled;
  }

  getSynthesizerVolume(): number {
    return this.synthesizerVolume;
  }

  getBackingTrackOffsetMs(): number {
    return this.backingTrackOffsetMs;
  }

  isBackingTrackDrivingPlayback(): boolean {
    return this.hasLoadedBackingTrack() && this.mediaEnabled;
  }

  getBarTimingInfo(barNumber: number): { bpm: number; beatsPerBar: number } {
    const score = this.currentScore;
    if (!score || score.masterBars.length === 0) {
      return { bpm: 120, beatsPerBar: 4 };
    }
    const idx = Math.max(0, Math.min(score.masterBars.length - 1, barNumber - 1));
    let bpm = score.tempo || 120;
    for (let i = 0; i <= idx; i++) {
      const automations = score.masterBars[i].tempoAutomations;
      if (automations && automations.length > 0) {
        bpm = automations[automations.length - 1].value || bpm;
      }
    }
    const bar = score.masterBars[idx];
    const beatsPerBar = bar.timeSignatureNumerator > 0 ? bar.timeSignatureNumerator : 4;
    return { bpm, beatsPerBar };
  }

  setPendingCustomSoundFont(data: ArrayBuffer | null): void {
    this.pendingCustomSoundFont = data;
  }

  init(): void {
    if (this.api) return;

    const settings = new alphaTab.Settings();
    settings.core.fontDirectory = `${import.meta.env.BASE_URL}font/`;
    settings.core.useWorkers = true;
    settings.core.enableLazyLoading = false;
    settings.display.staveProfile = this.mapStaveProfile(this.notationProfile);
    settings.display.layoutMode = this.mapLayoutMode(this.layoutMode);
    settings.display.scale = this.currentZoom;
    settings.player.playerMode = alphaTab.PlayerMode.EnabledBackingTrackWithSynthesizer;
    settings.player.enableCursor = true;
    settings.player.enableUserInteraction = true;
    settings.player.scrollElement = this.scrollElement;
    settings.player.scrollMode = alphaTab.ScrollMode.Continuous;
    settings.player.scrollOffsetX = this.computeHorizontalScrollOffsetX();
    settings.player.soundFont = this.pendingCustomSoundFont
      ? ''
      : `${import.meta.env.BASE_URL}soundfont/sonivox.sf2`;

    settings.notation.elements.set(alphaTab.NotationElement.ChordDiagrams, this.chordDiagrams);
    settings.notation.elements.set(alphaTab.NotationElement.EffectLyrics, this.lyrics);
    applyAlphaTabTheme(settings, this.currentTheme);

    const api = new alphaTab.AlphaTabApi(this.container, settings);
    this.api = api;

    api.scoreLoaded.on((score) => {
      this.currentScore = score;
      this.cachedTickCacheRef = null;
      this.cachedTickBarEntries = [];
      this.selectedTrackIndex = 0;
      this.hasExternalBackingTrack = false;
      this.embeddedBackingTrack = score.backingTrack?.rawAudioFile?.length
        ? score.backingTrack
        : undefined;
      this.nativeSyncPoints = score.masterBars.some(
        (mb) => Boolean(mb.syncPoints && mb.syncPoints.length > 0)
      );
      this.backingTrackOffsetMs = 0;
      this.mediaEnabled = true;
      this.synthesizerEnabled = true;
      this.mediaVolume = 1;
      this.synthesizerVolume = 1;
      if (!this.embeddedBackingTrack) {
        this.unloadBackingTrackAudioElement();
      }
      this.syncMediaEnabledToApi();
      api.isSynthesizerEnabled = true;
      api.mediaVolume = this.mediaVolume;
      api.synthesizerVolume = this.synthesizerVolume;

      this.mixer.resetForScore(score.tracks);
      this.events.onScoreLoaded?.(score);
      if (this.pendingLoad) {
        this.pendingLoad.loadedScore = score;
      }
    });

    api.postRenderFinished.on(() => {
      if (this.pendingLoad?.loadedScore) {
        this.settlePendingLoad({ score: this.pendingLoad.loadedScore });
      }
    });

    api.soundFontLoaded.on(() => {
      this.soundFontReady = true;
      this.flushAudioReady();
      this.events.onSoundFontLoaded?.();
    });

    api.playerReady.on(() => {
      this.playerReady = true;
      this.mixer.reapplyToApi();
      api.mediaVolume = this.mediaVolume;
      api.synthesizerVolume = this.synthesizerVolume;
      this.syncMediaEnabledToApi();
      api.isSynthesizerEnabled = this.synthesizerEnabled;
      this.flushAudioReady();
    });

    api.playerStateChanged.on((args) => {
      const playing = args.state === alphaTab.synth.PlayerState.Playing;
      this.events.onPlayerStateChanged?.(playing);
    });

    api.playedBeatChanged.on((beat) => {
      this.events.onPlayedBeatChanged?.(beat);
    });

    api.playerPositionChanged.on((args) => {
      this.events.onPositionChanged?.({
        currentTick: args.currentTick,
        endTick: args.endTick,
        originalTempo: args.originalTempo,
        modifiedTempo: args.modifiedTempo,
      });
    });

    api.playerFinished.on(() => {
      this.events.onPlayerFinished?.();
    });

    api.playbackRangeChanged.on((args) => {
      if (!args.playbackRange || !this.currentScore) {
        this.events.onPlaybackRangeBarsChanged?.(null);
        return;
      }
      const range = this.ticksToBarRange(args.playbackRange.startTick, args.playbackRange.endTick);
      this.events.onPlaybackRangeBarsChanged?.(range);
    });

    api.error.on((err) => {
      const message = err instanceof Error ? err.message : String(err);
      if (this.pendingLoad) {
        this.settlePendingLoad({ error: new Error(message) });
        return;
      }
      this.events.onError?.(message);
    });

    if (this.pendingCustomSoundFont) {
      const data = this.pendingCustomSoundFont;
      this.pendingCustomSoundFont = null;
      api.loadSoundFont(new Uint8Array(data), false);
    }

    window.addEventListener('resize', this.handleResize);
  }

  private settlePendingLoad(
    outcome: { score: alphaTab.model.Score } | { error: Error }
  ): void {
    const pending = this.pendingLoad;
    if (!pending) return;
    this.pendingLoad = null;
    if ('score' in outcome) pending.resolve(outcome.score);
    else pending.reject(outcome.error);
  }

  private updateAndRender(apply: (api: alphaTab.AlphaTabApi) => void): void {
    if (!this.api) return;
    apply(this.api);
    this.api.updateSettings();
    this.api.render();
  }

  parseTabScore(format: TabFormat, data: ArrayBuffer): alphaTab.model.Score {
    return parseTabScore(format, data, this.api?.settings);
  }

  async loadTab(
    tab: TabRecord,
    preParsedScore?: alphaTab.model.Score
  ): Promise<alphaTab.model.Score> {
    this.init();
    const api = this.api;
    if (!api) throw new Error('AlphaTab não inicializado.');

    this.settlePendingLoad({ error: new LoadCancelledError() });

    api.stop();
    api.playbackRange = null;
    api.isLooping = false;
    api.playbackSpeed = 1;
    this.hasExternalBackingTrack = false;
    this.embeddedBackingTrack = undefined;
    this.syncMediaEnabledToApi();
    this.unloadBackingTrackAudioElement();
    this.scrollElement.scrollLeft = 0;
    this.scrollElement.scrollTop = 0;
    this.transposeSemitones = 0;

    const promise = new Promise<alphaTab.model.Score>((resolve, reject) => {
      this.pendingLoad = { loadedScore: null, resolve, reject };
    });

    if (preParsedScore) {
      const accepted = api.load(preParsedScore, [0]);
      if (!accepted) {
        this.settlePendingLoad({ error: new Error('Não foi possível iniciar o carregamento da tablatura.') });
      }
    } else if (tab.format === 'alphatex') {
      const tex = new TextDecoder().decode(new Uint8Array(tab.data));
      api.tex(tex, [0]);
    } else {
      const accepted = api.load(new Uint8Array(tab.data), [0]);
      if (!accepted) {
        this.settlePendingLoad({ error: new Error('Formato de arquivo não reconhecido pelo alphaTab.') });
      }
    }

    return promise;
  }

  loadCustomSoundFont(data: ArrayBuffer): void {
    this.soundFontReady = false;
    if (this.api) {
      this.pendingCustomSoundFont = null;
      this.api.loadSoundFont(new Uint8Array(data), false);
    } else {
      this.pendingCustomSoundFont = data;
    }
  }

  resetDefaultSoundFont(): void {
    this.pendingCustomSoundFont = null;
    this.soundFontReady = false;
    if (this.api) {
      this.api.loadSoundFont(`${import.meta.env.BASE_URL}soundfont/sonivox.sf2`, false);
    }
  }

  selectTrack(trackIndex: number): void {
    if (!this.api || !this.currentScore) return;
    const clamped = Math.max(0, Math.min(this.currentScore.tracks.length - 1, trackIndex));
    if (clamped === this.selectedTrackIndex && this.currentScore.tracks.length > 0) {
      return;
    }
    this.selectedTrackIndex = clamped;
    const track = this.currentScore.tracks[clamped];
    if (track) {
      this.api.renderTracks([track]);
    }
  }

  setZoom(scale: number): number {
    this.currentZoom = clampZoom(scale);
    this.updateAndRender((api) => {
      api.settings.display.scale = this.currentZoom;
      api.settings.player.scrollOffsetX = this.computeHorizontalScrollOffsetX();
    });
    return this.currentZoom;
  }

  setTheme(theme: ThemeMode): void {
    this.currentTheme = theme;
    this.updateAndRender((api) => applyAlphaTabTheme(api.settings, theme));
  }

  setNotationProfile(profile: NotationProfile): void {
    this.notationProfile = profile;
    this.updateAndRender((api) => {
      api.settings.display.staveProfile = this.mapStaveProfile(profile);
    });
  }

  setLayoutMode(mode: PlayerLayoutMode): void {
    this.layoutMode = mode;
    this.updateAndRender((api) => {
      api.settings.display.layoutMode = this.mapLayoutMode(mode);
      api.settings.player.scrollOffsetX = this.computeHorizontalScrollOffsetX();
    });
  }

  setChordDiagrams(enabled: boolean): void {
    this.chordDiagrams = enabled;
    this.updateAndRender((api) => {
      api.settings.notation.elements.set(alphaTab.NotationElement.ChordDiagrams, enabled);
    });
  }

  setLyrics(enabled: boolean): void {
    this.lyrics = enabled;
    this.updateAndRender((api) => {
      api.settings.notation.elements.set(alphaTab.NotationElement.EffectLyrics, enabled);
    });
  }

  setTranspose(semitones: number): void {
    this.transposeSemitones = Math.max(-12, Math.min(12, Math.round(semitones)));
    this.applyTransposeToApi();
  }

  private applyTransposeToApi(): void {
    if (!this.api || !this.currentScore) return;
    // Transposition only applies to synthesizer; force 0 while backing track is active so they stay in tune
    const effective = this.isBackingTrackDrivingPlayback() ? 0 : this.transposeSemitones;
    const melodicTracks = this.currentScore.tracks.filter(
      (track) =>
        track.playbackInfo.primaryChannel !== 9 &&
        !track.staves.every((stave) => stave.isPercussion)
    );
    if (melodicTracks.length > 0) {
      this.api.changeTrackTranspositionPitch(melodicTracks, effective);
    }
  }

  private syncMediaEnabledToApi(): void {
    if (!this.api) return;
    // alphaTab's play() starts its <audio> backing track output whenever isMediaEnabled is true,
    // even if the newly loaded score has no backing track. Keep media disabled when none is loaded.
    this.api.isMediaEnabled = this.hasLoadedBackingTrack() && this.mediaEnabled;
  }

  private unloadBackingTrackAudioElement(): void {
    const output = this.api?.player?.output as { audioElement?: HTMLAudioElement } | undefined;
    const audioEl = output?.audioElement;
    if (!audioEl) return;
    audioEl.pause();
    const prevSrc = audioEl.getAttribute('src');
    if (prevSrc) {
      if (prevSrc.startsWith('blob:')) {
        URL.revokeObjectURL(prevSrc);
      }
      audioEl.removeAttribute('src');
      audioEl.load();
    }
  }

  setExternalBackingTrack(data: Uint8Array, offsetMs = 0): void {
    if (!this.api || !this.currentScore) return;
    const bt = new alphaTab.model.BackingTrack();
    bt.rawAudioFile = data;
    this.currentScore.backingTrack = bt;
    this.hasExternalBackingTrack = true;
    this.mediaEnabled = true;
    this.synthesizerEnabled = true;
    this.api.isSynthesizerEnabled = true;
    this.api.mediaVolume = this.mediaVolume;
    this.api.synthesizerVolume = this.synthesizerVolume;
    this.api.player?.loadBackingTrack(this.currentScore);
    this.syncMediaEnabledToApi();
    this.setBackingTrackOffsetMs(offsetMs);
    this.applyTransposeToApi();
  }

  clearExternalBackingTrack(): void {
    if (!this.api || !this.currentScore) return;
    this.hasExternalBackingTrack = false;
    this.currentScore.backingTrack = this.embeddedBackingTrack;
    if (!this.embeddedBackingTrack) {
      this.syncMediaEnabledToApi();
      this.unloadBackingTrackAudioElement();
      this.api.player?.loadBackingTrack(this.currentScore);
    } else {
      this.api.player?.loadBackingTrack(this.currentScore);
      this.syncMediaEnabledToApi();
    }
    if (!this.nativeSyncPoints) {
      this.setBackingTrackOffsetMs(0);
    }
    this.applyTransposeToApi();
  }

  setMediaEnabled(enabled: boolean): void {
    this.mediaEnabled = enabled;
    this.syncMediaEnabledToApi();
    this.applyTransposeToApi();
  }

  private clampStepVolume(volume: number): number {
    return Math.round(Math.max(0, Math.min(1, volume)) * 20) / 20;
  }

  setMediaVolume(volume: number): number {
    const clamped = this.clampStepVolume(volume);
    this.mediaVolume = clamped;
    if (this.api) {
      this.api.mediaVolume = clamped;
    }
    return clamped;
  }

  setSynthesizerEnabled(enabled: boolean): void {
    this.synthesizerEnabled = enabled;
    if (this.api) {
      this.api.isSynthesizerEnabled = enabled;
    }
  }

  setSynthesizerVolume(volume: number): number {
    const clamped = this.clampStepVolume(volume);
    this.synthesizerVolume = clamped;
    if (this.api) {
      this.api.synthesizerVolume = clamped;
    }
    return clamped;
  }

  setBackingTrackOffsetMs(offsetMs: number): number {
    const clamped = clampBackingTrackOffsetMs(offsetMs);
    this.backingTrackOffsetMs = clamped;

    if (!this.api || !this.currentScore || this.nativeSyncPoints) {
      return clamped;
    }

    const firstBar = this.currentScore.masterBars[0];
    if (!firstBar) return clamped;

    if (clamped === 0) {
      firstBar.syncPoints = undefined;
    } else {
      const syncAuto = new alphaTab.model.Automation();
      syncAuto.type = alphaTab.model.AutomationType.SyncPoint;
      syncAuto.ratioPosition = 0;
      const syncData = new alphaTab.model.SyncPointData();
      syncData.barOccurence = 0;
      syncData.millisecondOffset = clamped;
      syncAuto.syncPointValue = syncData;
      firstBar.syncPoints = [syncAuto];
    }

    this.api.updateSyncPoints();
    return clamped;
  }

  private getTickBarEntries(): readonly TickBarEntry[] {
    const tickCache = this.api?.tickCache ?? null;
    if (tickCache && tickCache.masterBars.length > 0) {
      if (this.cachedTickCacheRef !== tickCache) {
        this.cachedTickCacheRef = tickCache;
        this.cachedTickBarEntries = tickCache.masterBars.map((entry) => ({
          barIndex: entry.masterBar.index,
          start: entry.start,
          end: entry.end,
        }));
      }
      return this.cachedTickBarEntries;
    }

    this.cachedTickCacheRef = null;
    const scoreBars = this.currentScore?.masterBars;
    if (!scoreBars || scoreBars.length === 0) return [];
    return scoreBars.map((bar) => ({
      barIndex: bar.index,
      start: bar.start,
      end: bar.start + bar.calculateDuration(),
    }));
  }

  setPlaybackRangeByBars(startBar: number, endBar: number): { startTick: number; endTick: number } {
    if (!this.api || !this.currentScore || this.currentScore.masterBars.length === 0) {
      return { startTick: 0, endTick: 0 };
    }
    const maxBar = this.currentScore.masterBars.length;
    const s = Math.max(1, Math.min(maxBar, startBar));
    const e = Math.max(s, Math.min(maxBar, endBar));

    const entries = this.getTickBarEntries();
    const resolved = findTickRangeForBars(entries, s, e);
    const startMasterBar = this.currentScore.masterBars[s - 1];
    const endMasterBar = this.currentScore.masterBars[e - 1];
    const startTick = resolved?.startTick ?? startMasterBar.start;
    const endTick = resolved?.endTick ?? endMasterBar.start + endMasterBar.calculateDuration();

    const range = new alphaTab.synth.PlaybackRange();
    range.startTick = startTick;
    range.endTick = endTick;
    this.api.playbackRange = range;
    return { startTick, endTick };
  }

  clearPlaybackRange(): void {
    if (this.api) {
      this.api.playbackRange = null;
    }
  }

  getBarNumberFromTick(tick: number): number {
    const entries = this.getTickBarEntries();
    if (entries.length === 0) return 1;
    return findBarNumberForTick(entries, tick);
  }

  seekToBar(barNumber: number): void {
    if (!this.api || !this.currentScore || this.currentScore.masterBars.length === 0) return;
    const maxBar = this.currentScore.masterBars.length;
    const clamped = Math.max(1, Math.min(maxBar, barNumber));
    const entries = this.getTickBarEntries();
    const startTick =
      findStartTickForBar(entries, clamped) ?? this.currentScore.masterBars[clamped - 1].start;
    this.api.tickPosition = startTick;
  }

  seekToTick(tick: number): void {
    if (this.api) {
      this.api.tickPosition = Math.max(0, tick);
    }
  }

  play(): void {
    this.api?.play();
  }

  pause(): void {
    this.api?.pause();
  }

  playPause(): void {
    this.api?.playPause();
  }

  stop(): void {
    this.api?.stop();
  }

  setPlaybackSpeed(ratio: number): void {
    if (this.api) {
      this.api.playbackSpeed = Math.max(0.1, Math.min(2.5, ratio));
    }
  }

  setLooping(enabled: boolean): void {
    if (this.api) {
      this.api.isLooping = enabled;
    }
  }

  setMetronome(enabled: boolean): void {
    this.mixer.setMetronome(enabled);
  }

  setCountIn(enabled: boolean): void {
    this.mixer.setCountIn(enabled);
  }

  destroy(): void {
    window.removeEventListener('resize', this.handleResize);
    if (this.resizeTimer !== null) {
      window.clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    }
    this.playerReady = false;
    this.cachedTickCacheRef = null;
    this.cachedTickBarEntries = [];
    this.resolveAllAudioReady();
    this.settlePendingLoad({ error: new LoadCancelledError() });
    this.api?.destroy();
    this.api = null;
  }

  private computeHorizontalScrollOffsetX(): number {
    if (this.layoutMode !== 'horizontal') return 0;
    const viewportWidth = this.scrollElement.clientWidth || window.innerWidth || 1024;
    const desiredBarPadding = Math.round(280 * this.currentZoom);
    const maxViewportShare = Math.round(viewportWidth * 0.3);
    const offset = Math.max(80, Math.min(desiredBarPadding, maxViewportShare));
    return -offset;
  }

  private syncScrollOffset(): void {
    if (!this.api) return;
    const nextOffset = this.computeHorizontalScrollOffsetX();
    if (this.api.settings.player.scrollOffsetX !== nextOffset) {
      this.api.settings.player.scrollOffsetX = nextOffset;
      this.api.updateSettings();
    }
  }

  private ticksToBarRange(startTick: number, endTick: number): PlaybackBarRange | null {
    const entries = this.getTickBarEntries();
    return findBarRangeForTicks(entries, startTick, endTick);
  }

  private mapStaveProfile(profile: NotationProfile): alphaTab.StaveProfile {
    switch (profile) {
      case 'score':
        return alphaTab.StaveProfile.Score;
      case 'scoretab':
        return alphaTab.StaveProfile.ScoreTab;
      case 'tab':
      default:
        return alphaTab.StaveProfile.Tab;
    }
  }

  private mapLayoutMode(mode: PlayerLayoutMode): alphaTab.LayoutMode {
    return mode === 'page' ? alphaTab.LayoutMode.Page : alphaTab.LayoutMode.Horizontal;
  }
}
