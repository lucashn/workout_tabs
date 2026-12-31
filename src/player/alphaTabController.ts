import * as alphaTab from '@coderline/alphatab';
import type {
  NotationProfile,
  PlaybackBarRange,
  PlayerLayoutMode,
  TabRecord,
  ThemeMode,
} from '../types/models';
import { applyAlphaTabTheme } from './themeColors';
import { MixerController } from './mixerController';
import { clampZoom } from '../storage/preferences';

export class LoadCancelledError extends Error {
  constructor() {
    super('Carregamento substituído por outra tablatura.');
    this.name = 'LoadCancelledError';
  }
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
    settings.player.enablePlayer = true;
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
      this.selectedTrackIndex = 0;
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
      api.masterVolume = this.mixer.getMasterVolume();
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

  async loadTab(tab: TabRecord): Promise<alphaTab.model.Score> {
    this.init();
    const api = this.api;
    if (!api) throw new Error('AlphaTab não inicializado.');

    this.settlePendingLoad({ error: new LoadCancelledError() });

    api.stop();
    api.playbackRange = null;
    api.isLooping = false;
    api.playbackSpeed = 1;
    this.scrollElement.scrollLeft = 0;
    this.scrollElement.scrollTop = 0;
    this.transposeSemitones = 0;

    const promise = new Promise<alphaTab.model.Score>((resolve, reject) => {
      this.pendingLoad = { loadedScore: null, resolve, reject };
    });

    if (tab.format === 'alphatex') {
      const tex = new TextDecoder().decode(new Uint8Array(tab.data));
      api.tex(tex, [0]);
    } else {
      api.load(new Uint8Array(tab.data), [0]);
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
    // Apply live audio-only pitch transposition to non-percussion tracks without altering the tab notation
    const melodicTracks = this.currentScore.tracks.filter(
      (track) =>
        track.playbackInfo.primaryChannel !== 9 &&
        !track.staves.every((stave) => stave.isPercussion)
    );
    if (melodicTracks.length > 0) {
      this.api.changeTrackTranspositionPitch(melodicTracks, this.transposeSemitones);
    }
  }

  setPlaybackRangeByBars(startBar: number, endBar: number): { startTick: number; endTick: number } {
    if (!this.api || !this.currentScore || this.currentScore.masterBars.length === 0) {
      return { startTick: 0, endTick: 0 };
    }
    const maxBar = this.currentScore.masterBars.length;
    const s = Math.max(1, Math.min(maxBar, startBar));
    const e = Math.max(s, Math.min(maxBar, endBar));
    const startMasterBar = this.currentScore.masterBars[s - 1];
    const endMasterBar = this.currentScore.masterBars[e - 1];
    const startTick = startMasterBar.start;
    const endTick = endMasterBar.start + endMasterBar.calculateDuration();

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
    if (!this.currentScore || this.currentScore.masterBars.length === 0) return 1;
    const bars = this.currentScore.masterBars;
    let lo = 0;
    let hi = bars.length - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (bars[mid].start <= tick) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans + 1;
  }

  seekToBar(barNumber: number): void {
    if (!this.api || !this.currentScore || this.currentScore.masterBars.length === 0) return;
    const maxBar = this.currentScore.masterBars.length;
    const clamped = Math.max(1, Math.min(maxBar, barNumber));
    this.api.tickPosition = this.currentScore.masterBars[clamped - 1].start;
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
    if (!this.currentScore || this.currentScore.masterBars.length === 0) return null;
    const startBar = this.getBarNumberFromTick(startTick);
    const adjustedEnd = Math.max(startTick, endTick - 1);
    const endBar = Math.max(startBar, this.getBarNumberFromTick(adjustedEnd));
    return { startBar, endBar };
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
