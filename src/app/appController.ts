import type * as alphaTab from '@coderline/alphatab';
import type {
  DevicePreferences,
  PlaybackBarRange,
  TabRecord,
  TrackSummary,
  WorkoutRecord,
} from '../types/models';
import { BUILT_IN_TABS, encodeAlphaTex, type BuiltInTabDefinition } from '../samples/builtInTabs';
import { generateId } from '../storage/hash';
import {
  getTabById,
  listAllTabMetadata,
  removeFromRecents,
  saveTab,
  touchTab,
  updateTabMetadata,
} from '../storage/tabRepository';
import {
  deleteWorkout,
  getWorkoutById,
  listByTabId,
  listWorkouts,
  markWorkoutPracticed,
  saveWorkout,
} from '../storage/workoutRepository';
import {
  clearCustomSoundFont,
  getCustomSoundFont,
  saveCustomSoundFont,
} from '../storage/soundfontStore';
import { getDefaultPreferences, loadPreferences, savePreferences } from '../storage/preferences';
import {
  hasShownLandscapeHint,
  isLandscapeOrientation,
  isPhoneDevice,
  markLandscapeHintShown,
  tryLockLandscape,
  unlockOrientation,
} from '../utils/device';
import { exportBackup, importBackup } from '../storage/backup';
import { readFileAsArrayBuffer, readFileAsText } from '../utils/fileReader';
import type { AlphaTabController } from '../player/alphaTabController';
import { clampSpeedPercent, stepSpeedPercent } from '../player/speedUtils';
import {
  extractBarPositions,
  extractBeatKeys,
  getTrackFretboardInfo,
} from '../fretboard/barNoteExtractor';
import { WorkoutEngine, type WorkoutPlayerAdapter } from '../workouts/workoutEngine';
import { WakeLockManager } from '../utils/wakeLock';
import { attachKeyboardShortcuts } from '../utils/keyboardShortcuts';
import { HomeView } from '../ui/homeView';
import { PlayerView } from '../ui/playerView';
import { OptionsDrawer, type OptionsDrawerState } from '../ui/optionsDrawer';
import { LoopWorkoutPanel, type WorkoutFormDraft } from '../ui/loopWorkoutPanel';
import { AboutModal } from '../ui/aboutModal';
import { showToast } from '../ui/toast';

function isAlphaTexFile(fileName: string): boolean {
  return fileName.toLowerCase().endsWith('.tex');
}

function summarizeTracks(score: alphaTab.model.Score): TrackSummary[] {
  return score.tracks.map((track, index) => {
    const stave = track.staves[0];
    return {
      index,
      name: track.name || `Trilha ${index + 1}`,
      isPercussion: Boolean(stave?.isPercussion),
      stringCount: stave?.tuning?.length ?? 0,
    };
  });
}

function isLoadCancelledError(err: unknown): boolean {
  return err instanceof Error && err.name === 'LoadCancelledError';
}

export class AppController {
  private readonly rootEl: HTMLElement;
  private readonly homeView: HomeView;
  private readonly playerView: PlayerView;
  private readonly optionsDrawer: OptionsDrawer;
  private readonly loopWorkoutPanel: LoopWorkoutPanel;
  private readonly aboutModal: AboutModal;
  private readonly workoutEngine: WorkoutEngine;
  private readonly wakeLock: WakeLockManager;

  private readonly tabFileInput: HTMLInputElement;
  private readonly sfFileInput: HTMLInputElement;
  private readonly backupFileInput: HTMLInputElement;
  private readonly dropOverlayEl: HTMLDivElement;

  private player: AlphaTabController | null = null;
  private playerPromise: Promise<AlphaTabController> | null = null;
  private pendingCustomSoundFont: ArrayBuffer | null = null;

  private preferences: DevicePreferences;
  private customSoundFontName: string | null = null;
  private activeView: 'home' | 'player' = 'home';
  private activeTab: TabRecord | null = null;
  private currentBar = 1;
  private currentBarIndex = 0;
  private currentStringCount = 0;
  private currentTrackHasFrets = false;
  private selectedRange: PlaybackBarRange | null = null;
  private dragCounter = 0;
  private detachShortcuts: (() => void) | null = null;
  private detachDragDrop: (() => void) | null = null;
  private orientationLocked = false;
  private readonly handleOrientationChange = () => {
    if (isLandscapeOrientation()) {
      this.playerView.setLandscapeHintVisible(false);
    }
  };

  constructor(rootEl: HTMLElement) {
    this.rootEl = rootEl;
    this.preferences = loadPreferences();
    this.applyThemeAttribute(this.preferences.theme);
    this.wakeLock = new WakeLockManager();

    // Hidden file pickers
    // Include application/octet-stream for Google Drive / Files without using "*/*"
    // (which makes Android prompt for camera/microphone permissions).
    this.tabFileInput = this.createHiddenFileInput(
      '.gp,.gp3,.gp4,.gp5,.gpx,.gtp,.xml,.musicxml,.mxl,.cap,.tex,application/octet-stream',
      (file) => void this.openExternalFile(file)
    );
    this.sfFileInput = this.createHiddenFileInput('.sf2,.sf3', (file) =>
      void this.handleImportSoundFont(file)
    );
    this.backupFileInput = this.createHiddenFileInput('.json,application/json', (file) =>
      void this.handleImportBackupFile(file)
    );

    this.dropOverlayEl = document.createElement('div');
    this.dropOverlayEl.className = 'drop-overlay hidden';
    this.dropOverlayEl.innerHTML = `
      <div class="drop-overlay-card">
        <h2>Solte a tablatura para abrir</h2>
        <p>Formatos suportados: Guitar Pro, MusicXML e AlphaTex</p>
      </div>
    `;

    // Views
    this.homeView = new HomeView({
      onOpenFileRequest: () => this.tabFileInput.click(),
      onOpenTab: (id) => void this.openTabById(id),
      onRemoveRecent: (id) => void this.handleRemoveRecent(id),
      onOpenBuiltIn: (sample) => void this.openBuiltInTab(sample),
      onStartWorkout: (w) => void this.openAndStartWorkout(w),
      onDeleteWorkout: (id) => void this.handleDeleteWorkout(id),
      onToggleTheme: () => this.setTheme(this.preferences.theme === 'dark' ? 'light' : 'dark'),
      onOpenAbout: () => this.aboutModal.open(),
      onExportBackup: () => void this.handleExportBackup(),
      onImportBackup: () => this.backupFileInput.click(),
    });

    this.playerView = new PlayerView({
      onBackHome: () => this.showHome(),
      onSelectTrack: (idx) => this.handleTrackSelected(idx),
      onZoomChange: (delta) => this.setZoom(this.preferences.zoom + delta),
      onZoomReset: () => this.setZoom(getDefaultPreferences().zoom),
      onToggleFretboard: () => this.setFretboardVisible(!this.preferences.fretboardVisible),
      onOpenOptions: () => this.optionsDrawer.open(this.buildOptionsState()),
      onPlayPause: () => this.handlePlayPause(),
      onRewind: () => this.handleRewind(),
      onStop: () => this.handleStop(),
      onPrevBar: () => this.navigateBar(-1),
      onNextBar: () => this.navigateBar(1),
      onSpeedDelta: (direction) => this.stepSpeed(direction),
      onSpeedSet: (percent) => this.setSpeedPercent(percent),
      onToggleLoop: () => this.toggleLoop(),
      onToggleMetronome: () => this.toggleMetronome(),
      onOpenLoopWorkout: () => void this.openLoopWorkoutModal(),
      onWorkoutRepeatStep: () => this.workoutEngine.repeatStep(),
      onWorkoutPrevStep: () => this.workoutEngine.previousStep(),
      onWorkoutNextStep: () => this.workoutEngine.nextStep(),
      onWorkoutRestart: () => this.workoutEngine.restart(),
      onWorkoutExit: () => this.workoutEngine.exit(),
    });

    // Workout engine
    const adapter: WorkoutPlayerAdapter = {
      setTrack: (trackIndex) => {
        this.handleTrackSelected(trackIndex);
      },
      setBarRange: (startBar, endBar) => {
        this.selectedRange = { startBar, endBar };
        return this.player?.setPlaybackRangeByBars(startBar, endBar) ?? { startTick: 0, endTick: 0 };
      },
      setPlaybackSpeed: (ratio) => {
        this.player?.setPlaybackSpeed(ratio);
        this.playerView.setSpeed(ratio);
      },
      setLooping: (enabled) => {
        this.player?.setLooping(enabled);
        this.playerView.setLooping(enabled);
      },
      setMetronome: (enabled) => {
        this.player?.setMetronome(enabled);
        this.playerView.setMetronome(enabled);
      },
      setCountIn: (enabled) => {
        this.player?.setCountIn(enabled);
      },
      setTrackMute: (trackIndex, muted) => {
        this.player?.getMixer().setTrackMute(trackIndex, muted);
      },
      seekToTick: (tick) => this.player?.seekToTick(tick),
      play: () => this.player?.play(),
      pause: () => this.player?.pause(),
      stop: () => this.player?.stop(),
    };

    this.workoutEngine = new WorkoutEngine(adapter, {
      onStateChange: (state) => {
        this.playerView.setWorkoutState(state, this.player?.getBaseTempo() ?? 120);
      },
      onPracticed: (workoutId) => {
        void markWorkoutPracticed(workoutId).then((updated) => {
          if (!updated) return;
          if (this.loopWorkoutPanel.getIsOpen()) {
            void this.refreshLoopModalWorkouts();
          }
          if (this.activeView === 'home') {
            void this.refreshHomeData();
          }
        });
      },
      onCompleted: (workout) => {
        showToast(
          `Workout "${workout.name}" concluído! Meta de ${workout.targetSpeed}% atingida.`,
          'success',
          5500
        );
      },
    });

    // Options drawer
    this.optionsDrawer = new OptionsDrawer(this.buildOptionsState(), {
      onClose: () => {},
      onNotationProfileChange: (profile) =>
        this.updateOption(() => this.player?.setNotationProfile(profile)),
      onLayoutModeChange: (mode) =>
        this.updateOption(() => this.player?.setLayoutMode(mode)),
      onChordDiagramsChange: (enabled) =>
        this.updateOption(() => this.player?.setChordDiagrams(enabled)),
      onLyricsChange: (enabled) =>
        this.updateOption(() => this.player?.setLyrics(enabled)),
      onTransposeChange: (semitones) =>
        this.updateOption(() => {
          this.player?.setTranspose(semitones);
          this.refreshFretboardBar(this.currentBarIndex);
        }),
      onTrackVolumeChange: (trackIndex, volume) => {
        this.player?.getMixer().setTrackVolume(trackIndex, volume);
      },
      onMasterVolumeChange: (volume) => {
        const applied = this.player?.getMixer().setMasterVolume(volume) ?? volume;
        this.preferences = { ...this.preferences, masterVolume: applied };
        savePreferences(this.preferences);
      },
      onTrackMuteToggle: (trackIndex) =>
        this.updateOption(() => this.player?.getMixer().toggleTrackMute(trackIndex)),
      onTrackSoloToggle: (trackIndex) =>
        this.updateOption(() => this.player?.getMixer().toggleTrackSolo(trackIndex)),
      onMetronomeChange: (enabled) =>
        this.updateOption(() => {
          this.player?.setMetronome(enabled);
          this.playerView.setMetronome(enabled);
        }),
      onCountInChange: (enabled) =>
        this.updateOption(() => this.player?.setCountIn(enabled)),
      onImportSoundFont: () => this.sfFileInput.click(),
      onResetSoundFont: () => void this.handleResetSoundFont(),
      onFretboardVisibleChange: (visible) =>
        this.updateOption(() => this.setFretboardVisible(visible)),
      onFretboardLabelModeChange: (mode) =>
        this.updateOption(() => {
          this.preferences = { ...this.preferences, fretboardLabelMode: mode };
          savePreferences(this.preferences);
          this.syncFretboardOptions();
        }),
      onFretboardLeftHandedChange: (leftHanded) =>
        this.updateOption(() => {
          this.preferences = { ...this.preferences, fretboardLeftHanded: leftHanded };
          savePreferences(this.preferences);
          this.syncFretboardOptions();
        }),
      onThemeChange: (theme) => this.updateOption(() => this.setTheme(theme)),
    });

    // Loop / Workout modal
    this.loopWorkoutPanel = new LoopWorkoutPanel({
      onApplySimpleLoop: (startBar, endBar) => {
        if (!this.player) return;
        this.workoutEngine.exit();
        this.selectedRange = { startBar, endBar };
        const { startTick } = this.player.setPlaybackRangeByBars(startBar, endBar);
        this.player.setLooping(true);
        this.player.seekToTick(startTick);
        this.playerView.setLooping(true);
        showToast(`Loop definido: compassos ${startBar}–${endBar}`, 'accent');
      },
      onClearSimpleLoop: () => {
        this.selectedRange = null;
        this.player?.clearPlaybackRange();
        this.player?.setLooping(false);
        this.playerView.setLooping(false);
        showToast('Loop removido.');
      },
      onSaveWorkout: (draft) => void this.handleSaveWorkout(draft),
      onStartWorkout: (draft) => void this.handleStartWorkoutFromDraft(draft),
      onStartSavedWorkout: (workout) => {
        this.workoutEngine.start(workout);
      },
      onDeleteSavedWorkout: (workoutId) => void this.handleDeleteWorkout(workoutId),
    });

    this.aboutModal = new AboutModal();

    // Mount DOM
    this.rootEl.appendChild(this.homeView.element);
    this.rootEl.appendChild(this.playerView.element);
    this.rootEl.appendChild(this.optionsDrawer.element);
    this.rootEl.appendChild(this.loopWorkoutPanel.element);
    this.rootEl.appendChild(this.aboutModal.element);
    this.rootEl.appendChild(this.tabFileInput);
    this.rootEl.appendChild(this.sfFileInput);
    this.rootEl.appendChild(this.backupFileInput);
    this.rootEl.appendChild(this.dropOverlayEl);

    this.playerView.setZoom(this.preferences.zoom);
    this.playerView.setDefaultZoomTooltip(getDefaultPreferences().zoom);
    this.syncFretboardOptions();
    this.detachDragDrop = this.bindGlobalDragAndDrop();
    window.addEventListener('resize', this.handleOrientationChange);
    window.addEventListener('orientationchange', this.handleOrientationChange);

    this.detachShortcuts = attachKeyboardShortcuts({
      isActive: () =>
        this.activeView === 'player' &&
        !this.optionsDrawer.getIsOpen() &&
        !this.loopWorkoutPanel.getIsOpen(),
      onPlayPause: () => this.handlePlayPause(),
      onRewind: () => this.handleRewind(),
      onPrevBar: () => this.navigateBar(-1),
      onNextBar: () => this.navigateBar(1),
      onSpeedUp: () => this.stepSpeed(1),
      onSpeedDown: () => this.stepSpeed(-1),
      onToggleLoop: () => this.toggleLoop(),
      onToggleMetronome: () => this.toggleMetronome(),
    });
  }

  async bootstrap(): Promise<void> {
    try {
      const customSf = await getCustomSoundFont();
      if (customSf) {
        this.customSoundFontName = customSf.fileName;
        this.pendingCustomSoundFont = customSf.data;
      }
    } catch {
      // ignore IndexedDB read error during init
    }

    await this.refreshHomeData(true);
    this.setupFileHandlingLaunchQueue();
  }

  destroy(): void {
    this.detachShortcuts?.();
    this.detachDragDrop?.();
    window.removeEventListener('resize', this.handleOrientationChange);
    window.removeEventListener('orientationchange', this.handleOrientationChange);
    if (this.orientationLocked) {
      unlockOrientation();
      this.orientationLocked = false;
    }
    this.playerView.destroy();
    this.optionsDrawer.destroy();
    this.loopWorkoutPanel.destroy();
    this.aboutModal.destroy();
    this.wakeLock.destroy();
    this.player?.destroy();
    this.player = null;
  }

  private createHiddenFileInput(accept: string, onFile: (file: File) => void): HTMLInputElement {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.className = 'hidden';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = '';
      if (file) onFile(file);
    });
    return input;
  }

  private updateOption(action: () => void): void {
    action();
    this.optionsDrawer.update(this.buildOptionsState());
  }

  private isWorkoutActive(): boolean {
    const status = this.workoutEngine.getState().status;
    return status === 'playing' || status === 'paused';
  }

  private async ensurePlayer(): Promise<AlphaTabController> {
    if (this.player) return this.player;
    if (this.playerPromise) return this.playerPromise;

    this.playerPromise = import('../player/alphaTabController')
      .then(({ AlphaTabController: Controller }) => {
        const controller = new Controller(
          this.playerView.alphaTabHost,
          this.playerView.scrollViewport,
          this.preferences.theme,
          this.preferences.zoom,
          {
            onScoreLoaded: (score) => void this.handleScoreLoaded(score),
            onSoundFontLoaded: () => {
              this.playerView.setSoundFontStatus(true, this.customSoundFontName);
            },
            onPlayerStateChanged: (playing) => {
              this.playerView.setPlaying(playing);
              if (playing) {
                void this.wakeLock.acquire();
              } else {
                void this.wakeLock.release();
              }
            },
            onPlayedBeatChanged: (beat) => this.handlePlayedBeatChanged(beat),
            onPositionChanged: (args) => {
              const barNum = controller.getBarNumberFromTick(args.currentTick);
              if (barNum !== this.currentBar) {
                this.currentBar = barNum;
                this.playerView.setBarPosition(barNum, controller.getBarCount());
              }
              this.workoutEngine.onPositionChanged(args.currentTick);
            },
            onPlayerFinished: () => {
              this.workoutEngine.onPlayerFinished();
            },
            onPlaybackRangeBarsChanged: (range) => {
              this.selectedRange = range;
            },
            onError: (message) => {
              this.playerView.setLoading(false);
              showToast(`Erro no alphaTab: ${message}`, 'error', 5000);
            },
          }
        );

        controller.getMixer().setMasterVolume(this.preferences.masterVolume);
        if (this.pendingCustomSoundFont) {
          controller.setPendingCustomSoundFont(this.pendingCustomSoundFont);
          this.pendingCustomSoundFont = null;
        }
        this.player = controller;
        return controller;
      })
      .finally(() => {
        this.playerPromise = null;
      });

    return this.playerPromise;
  }

  private async refreshHomeData(force = false): Promise<void> {
    if (!force && this.activeView !== 'home') return;
    const [allMeta, workouts] = await Promise.all([
      listAllTabMetadata(),
      listWorkouts(),
    ]);
    const recents = allMeta
      .filter((t) => t.inRecents)
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
    const allTabs = new Map(allMeta.map((t) => [t.id, t]));
    this.homeView.setData({
      recents,
      allTabs,
      workouts,
      samples: BUILT_IN_TABS,
      theme: this.preferences.theme,
    });
  }

  private async refreshLoopModalWorkouts(): Promise<void> {
    if (!this.activeTab) return;
    const saved = await listByTabId(this.activeTab.id);
    this.loopWorkoutPanel.updateSavedWorkouts(saved);
  }

  private showHome(): void {
    this.workoutEngine.exit();
    this.player?.stop();
    void this.wakeLock.release();
    this.playerView.setLandscapeHintVisible(false);
    if (this.orientationLocked) {
      unlockOrientation();
      this.orientationLocked = false;
    }
    this.activeView = 'home';
    this.playerView.hide();
    this.homeView.element.classList.remove('hidden');
    void this.refreshHomeData(true);
  }

  private showPlayer(): void {
    this.activeView = 'player';
    this.homeView.element.classList.add('hidden');
    this.playerView.show();
    void this.ensurePhoneLandscapeExperience();
  }

  private async ensurePhoneLandscapeExperience(): Promise<void> {
    if (!isPhoneDevice()) return;

    const locked = await tryLockLandscape();
    if (locked) {
      this.orientationLocked = true;
      this.playerView.setLandscapeHintVisible(false);
      return;
    }

    if (!isLandscapeOrientation() && !hasShownLandscapeHint()) {
      markLandscapeHintShown();
      this.playerView.setLandscapeHintVisible(true);
    }
  }

  async openExternalFile(file: File): Promise<void> {
    try {
      const data = await readFileAsArrayBuffer(file);
      const format = isAlphaTexFile(file.name) ? 'alphatex' : 'binary';
      const saved = await saveTab({
        fileName: file.name,
        format,
        data,
        title: file.name.replace(/\.[^.]+$/, ''),
        artist: '',
        album: '',
        tracks: [],
        barCount: 0,
      });
      await this.loadTabRecord(saved);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      showToast(`Não foi possível abrir "${file.name}": ${message}`, 'error', 5000);
    }
  }

  private async openBuiltInTab(sample: BuiltInTabDefinition): Promise<void> {
    try {
      const data = encodeAlphaTex(sample.alphaTex);
      const saved = await saveTab({
        fileName: sample.fileName,
        format: 'alphatex',
        data,
        title: sample.title,
        artist: sample.artist,
        album: sample.album,
        tracks: sample.tracks,
        barCount: sample.barCount,
        isBuiltIn: true,
      });
      await this.loadTabRecord(saved);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      showToast(`Não foi possível abrir o exemplo: ${message}`, 'error', 5000);
    }
  }

  private async openTabById(tabId: string): Promise<void> {
    try {
      const record = await getTabById(tabId);
      if (!record) {
        showToast('Tablatura não encontrada no armazenamento local.', 'error');
        await this.refreshHomeData(true);
        return;
      }
      await touchTab(tabId);
      await this.loadTabRecord(record);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      showToast(`Erro ao abrir tablatura: ${message}`, 'error', 5000);
    }
  }

  private async openAndStartWorkout(workout: WorkoutRecord): Promise<void> {
    try {
      const record = await getTabById(workout.tabId);
      if (!record) {
        showToast('A tablatura vinculada a este workout não está disponível.', 'error');
        return;
      }
      const loaded = await this.loadTabRecord(record);
      if (loaded) {
        this.workoutEngine.start(workout);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      showToast(`Erro ao iniciar workout: ${message}`, 'error', 5000);
    }
  }

  private async loadTabRecord(record: TabRecord): Promise<boolean> {
    this.workoutEngine.exit();
    this.activeTab = record;
    this.selectedRange = null;
    this.currentBar = 1;
    this.currentBarIndex = 0;
    this.showPlayer();
    this.playerView.setLoading(true, `Carregando "${record.title}"...`);
    this.playerView.setSpeed(1);
    this.playerView.setLooping(false);

    try {
      const player = await this.ensurePlayer();
      await player.loadTab(record);
      this.playerView.setLoading(false);
      return true;
    } catch (err) {
      if (isLoadCancelledError(err)) {
        return false;
      }
      this.playerView.setLoading(false);
      const message = err instanceof Error ? err.message : String(err);
      showToast(`Erro ao carregar tablatura: ${message}`, 'error', 5000);
      return false;
    }
  }

  private async handleScoreLoaded(score: alphaTab.model.Score): Promise<void> {
    const player = this.player;
    if (!player) return;

    const tracks = summarizeTracks(score);
    const barCount = score.masterBars.length;
    const title = score.title || this.activeTab?.title || 'Sem título';
    const artist = score.artist || this.activeTab?.artist || '';
    const album = score.album || this.activeTab?.album || '';

    if (this.activeTab) {
      this.activeTab = { ...this.activeTab, title, artist, album, tracks, barCount };
      await updateTabMetadata(this.activeTab.id, { title, artist, album, tracks, barCount });
    }

    this.playerView.setScoreInfo(title, artist, tracks, 0);
    this.playerView.setBarPosition(1, barCount);
    this.playerView.setSoundFontStatus(player.isSoundFontReady(), this.customSoundFontName);
    this.playerView.setMetronome(player.getMixer().isMetronomeEnabled());
    this.syncFretboardToTrack();
  }

  private handleTrackSelected(trackIndex: number): void {
    this.player?.selectTrack(trackIndex);
    this.playerView.setSelectedTrackIndex(trackIndex);
    this.syncFretboardToTrack();
  }

  private syncFretboardToTrack(): void {
    const track = this.player?.getSelectedTrack();
    const info = getTrackFretboardInfo(track);
    this.currentTrackHasFrets = info.hasFrets;
    this.currentStringCount = info.stringCount;
    this.playerView.fretboard.setTrackInfo(info);
    this.playerView.setFretboardToggleState(this.preferences.fretboardVisible, info.hasFrets);
    if (info.hasFrets && this.preferences.fretboardVisible) {
      this.refreshFretboardBar(this.currentBarIndex);
    }
  }

  private refreshFretboardBar(barIndex: number): void {
    if (!this.preferences.fretboardVisible || !this.currentTrackHasFrets || !this.player) return;
    const track = this.player.getSelectedTrack();
    if (!track) return;
    const transpose = this.player.getTransposeSemitones();
    const positions = extractBarPositions(track, barIndex, transpose);
    const cacheKey = `${this.activeTab?.id ?? ''}|${this.player.getSelectedTrackIndex()}|${barIndex}|${transpose}`;
    this.playerView.fretboard.setBarPositions(positions, barIndex + 1, cacheKey);
  }

  private handlePlayedBeatChanged(beat: alphaTab.model.Beat): void {
    const barIndex = beat.voice?.bar?.index ?? this.currentBarIndex;
    const barChanged = barIndex !== this.currentBarIndex;
    if (barChanged) {
      this.currentBarIndex = barIndex;
    }
    if (!this.preferences.fretboardVisible || !this.currentTrackHasFrets) return;
    if (barChanged) {
      this.refreshFretboardBar(barIndex);
    }
    const keys = extractBeatKeys(beat, this.currentStringCount);
    this.playerView.fretboard.setActiveKeys(keys);
  }

  private handlePlayPause(): void {
    const ws = this.workoutEngine.getState();
    if (ws.status === 'playing') {
      this.workoutEngine.pause();
      return;
    }
    if (ws.status === 'paused') {
      this.workoutEngine.resume();
      return;
    }
    this.player?.playPause();
  }

  private handleStop(): void {
    if (this.isWorkoutActive()) {
      this.workoutEngine.stop();
      return;
    }
    this.player?.stop();
  }

  private handleRewind(): void {
    if (this.workoutEngine.getState().status !== 'idle') {
      this.workoutEngine.repeatStep();
      return;
    }
    const targetBar = this.selectedRange ? this.selectedRange.startBar : 1;
    const total = Math.max(1, this.player?.getBarCount() ?? 1);
    this.currentBar = targetBar;
    this.currentBarIndex = targetBar - 1;
    this.player?.seekToBar(targetBar);
    if (targetBar === 1) {
      this.playerView.scrollViewport.scrollLeft = 0;
    }
    this.playerView.setBarPosition(targetBar, total);
    this.refreshFretboardBar(this.currentBarIndex);
    this.playerView.fretboard.setActiveKeys(new Set());
  }

  private navigateBar(delta: number): void {
    const total = Math.max(1, this.player?.getBarCount() ?? 1);
    const next = Math.max(1, Math.min(total, this.currentBar + delta));
    this.currentBar = next;
    this.currentBarIndex = next - 1;
    this.player?.seekToBar(next);
    this.playerView.setBarPosition(next, total);
    this.refreshFretboardBar(this.currentBarIndex);
    this.playerView.fretboard.setActiveKeys(new Set());
  }

  private stepSpeed(direction: 1 | -1): void {
    if (this.isWorkoutActive()) {
      showToast('Saia do workout ou use −/+ Degrau para alterar a velocidade.', 'accent');
      return;
    }
    const currentPercent = Math.round((this.player?.getPlaybackSpeed() ?? 1) * 100);
    const nextPercent = stepSpeedPercent(currentPercent, direction);
    this.setSpeedPercent(nextPercent);
  }

  private setSpeedPercent(percent: number): void {
    if (this.isWorkoutActive()) {
      showToast('Saia do workout ou use −/+ Degrau para alterar a velocidade.', 'accent');
      return;
    }
    const clamped = clampSpeedPercent(percent);
    const ratio = clamped / 100;
    this.player?.setPlaybackSpeed(ratio);
    this.playerView.setSpeed(ratio);
  }

  private toggleLoop(): void {
    if (this.isWorkoutActive()) {
      showToast('O loop é controlado pelo workout ativo.', 'accent');
      return;
    }
    if (!this.player) return;
    const next = !this.player.getIsLooping();
    this.player.setLooping(next);
    this.playerView.setLooping(next);
  }

  private toggleMetronome(): void {
    if (!this.player) return;
    const next = !this.player.getMixer().isMetronomeEnabled();
    this.player.setMetronome(next);
    this.playerView.setMetronome(next);
    if (this.optionsDrawer.getIsOpen()) {
      this.optionsDrawer.update(this.buildOptionsState());
    }
  }

  private setZoom(scale: number): void {
    const applied = this.player ? this.player.setZoom(scale) : scale;
    this.preferences = { ...this.preferences, zoom: applied };
    savePreferences(this.preferences);
    this.playerView.setZoom(applied);
  }

  private setFretboardVisible(visible: boolean): void {
    this.preferences = { ...this.preferences, fretboardVisible: visible };
    savePreferences(this.preferences);
    this.syncFretboardOptions();
    this.playerView.setFretboardToggleState(visible, this.currentTrackHasFrets);
    if (visible && this.currentTrackHasFrets) {
      this.refreshFretboardBar(this.currentBarIndex);
    }
  }

  private syncFretboardOptions(): void {
    this.playerView.fretboard.setOptions({
      visible: this.preferences.fretboardVisible,
      labelMode: this.preferences.fretboardLabelMode,
      leftHanded: this.preferences.fretboardLeftHanded,
    });
  }

  private setTheme(theme: 'dark' | 'light'): void {
    this.preferences = { ...this.preferences, theme };
    savePreferences(this.preferences);
    this.applyThemeAttribute(theme);
    this.player?.setTheme(theme);
    void this.refreshHomeData();
  }

  private applyThemeAttribute(theme: 'dark' | 'light'): void {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#0f1117' : '#f4f6fa');
    }
  }

  private buildOptionsState(): OptionsDrawerState {
    return {
      notationProfile: this.player?.getNotationProfile() ?? 'tab',
      layoutMode: this.player?.getLayoutMode() ?? 'horizontal',
      chordDiagrams: this.player?.getChordDiagrams() ?? false,
      lyrics: this.player?.getLyrics() ?? false,
      transposeSemitones: this.player?.getTransposeSemitones() ?? 0,
      metronomeEnabled: this.player?.getMixer().isMetronomeEnabled() ?? false,
      countInEnabled: this.player?.getMixer().isCountInEnabled() ?? false,
      customSoundFontName: this.customSoundFontName,
      tracks: this.player?.getMixer().getStates() ?? [],
      preferences: this.preferences,
    };
  }

  private async openLoopWorkoutModal(): Promise<void> {
    if (!this.activeTab || !this.player) return;
    const savedWorkouts = await listByTabId(this.activeTab.id);
    const track = this.player.getSelectedTrack();
    this.loopWorkoutPanel.open({
      tabId: this.activeTab.id,
      trackIndex: this.player.getSelectedTrackIndex(),
      trackName: track?.name || `Trilha ${this.player.getSelectedTrackIndex() + 1}`,
      barCount: Math.max(1, this.player.getBarCount()),
      currentBar: this.currentBar,
      selectedRange: this.selectedRange,
      savedWorkouts,
    });
  }

  private async buildWorkoutFromDraft(draft: WorkoutFormDraft): Promise<WorkoutRecord> {
    const now = Date.now();
    const existing = draft.editingId ? await getWorkoutById(draft.editingId) : undefined;

    return {
      id: existing?.id ?? generateId(),
      tabId: this.activeTab?.id ?? '',
      name: draft.name,
      trackIndex: this.player?.getSelectedTrackIndex() ?? 0,
      startBar: draft.startBar,
      endBar: draft.endBar,
      startSpeed: draft.startSpeed,
      targetSpeed: draft.targetSpeed,
      stepPercent: draft.stepPercent,
      repeatsPerStep: draft.repeatsPerStep,
      metronomeEnabled: draft.metronomeEnabled,
      muteSelectedTrack: draft.muteSelectedTrack,
      lastPracticedAt: existing?.lastPracticedAt ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
  }

  private async handleSaveWorkout(draft: WorkoutFormDraft): Promise<void> {
    if (!this.activeTab) return;
    const record = await this.buildWorkoutFromDraft(draft);
    await saveWorkout(record);
    showToast(`Workout "${record.name}" salvo!`, 'success');
    await this.refreshLoopModalWorkouts();
    await this.refreshHomeData();
  }

  private async handleStartWorkoutFromDraft(draft: WorkoutFormDraft): Promise<void> {
    if (!this.activeTab) return;
    const record = await this.buildWorkoutFromDraft(draft);
    this.workoutEngine.start(record);
  }

  private async handleRemoveRecent(tabId: string): Promise<void> {
    const result = await removeFromRecents(tabId);
    if (result.deletedBinary) {
      showToast('Tablatura removida.');
    } else {
      showToast(
        'Removida de Recentes (mantida offline para seus workouts vinculados).',
        'accent',
        4500
      );
    }
    await this.refreshHomeData(true);
  }

  private async handleDeleteWorkout(workoutId: string): Promise<void> {
    await deleteWorkout(workoutId);
    showToast('Workout excluído.');
    await this.refreshLoopModalWorkouts();
    await this.refreshHomeData();
  }

  private async handleImportSoundFont(file: File): Promise<void> {
    try {
      const data = await readFileAsArrayBuffer(file);
      await saveCustomSoundFont(file.name, data);
      this.customSoundFontName = file.name;
      if (this.player) {
        this.player.loadCustomSoundFont(data);
        this.pendingCustomSoundFont = null;
      } else {
        this.pendingCustomSoundFont = data;
      }
      this.playerView.setSoundFontStatus(false, file.name);
      this.optionsDrawer.update(this.buildOptionsState());
      showToast(`SoundFont "${file.name}" importado e salvo offline!`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`Erro ao importar SoundFont: ${msg}`, 'error');
    }
  }

  private async handleResetSoundFont(): Promise<void> {
    await clearCustomSoundFont();
    this.customSoundFontName = null;
    this.pendingCustomSoundFont = null;
    this.player?.resetDefaultSoundFont();
    this.playerView.setSoundFontStatus(false, null);
    this.optionsDrawer.update(this.buildOptionsState());
    showToast('SoundFont padrão (sonivox.sf2) restaurado.');
  }

  private async handleExportBackup(): Promise<void> {
    try {
      const payload = await exportBackup();
      const json = JSON.stringify(payload);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `workout-tabs-backup-${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(
        `Backup exportado: ${payload.workouts.length} workout(s) e ${payload.tabs.length} tablatura(s).`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`Erro ao exportar backup: ${msg}`, 'error');
    }
  }

  private async handleImportBackupFile(file: File): Promise<void> {
    try {
      const text = await readFileAsText(file);
      const result = await importBackup(text);
      await this.refreshHomeData(true);
      await this.refreshLoopModalWorkouts();
      showToast(
        `Backup importado: ${result.importedWorkouts} workout(s) e ${result.importedTabs} tablatura(s).`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`Erro ao importar backup: ${msg}`, 'error', 5000);
    }
  }

  private bindGlobalDragAndDrop(): () => void {
    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      this.dragCounter += 1;
      this.dropOverlayEl.classList.remove('hidden');
    };
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
    };
    const onDragLeave = () => {
      this.dragCounter = Math.max(0, this.dragCounter - 1);
      if (this.dragCounter === 0) {
        this.dropOverlayEl.classList.add('hidden');
      }
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      this.dragCounter = 0;
      this.dropOverlayEl.classList.add('hidden');
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        void this.openExternalFile(file);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);

    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }

  private setupFileHandlingLaunchQueue(): void {
    const win = window as unknown as {
      launchQueue?: {
        setConsumer: (
          consumer: (params: { files?: Array<{ getFile: () => Promise<File> }> }) => void
        ) => void;
      };
    };
    if (!win.launchQueue) return;

    win.launchQueue.setConsumer((launchParams) => {
      const firstHandle = launchParams.files?.[0];
      if (!firstHandle) return;
      void firstHandle.getFile().then((file) => this.openExternalFile(file));
    });
  }
}
