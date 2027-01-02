import type * as alphaTab from '@coderline/alphatab';
import type {
  BackingTrackHandleRecord,
  BackingTrackLinkMeta,
  BackingTrackState,
  DevicePreferences,
  PlaybackBarRange,
  TabMixSettings,
  TabRecord,
  TrackSummary,
  WorkoutRecord,
} from '../types/models';
import { BUILT_IN_TABS, encodeAlphaTex, type BuiltInTabDefinition } from '../samples/builtInTabs';
import { generateId, sha256Hex } from '../storage/hash';
import {
  getTabById,
  getTabMetadataById,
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
import {
  AUDIO_EXTENSIONS,
  TAB_EXTENSIONS,
  deleteBackingTrackRef,
  deleteLibraryFolder,
  findAudioInLibraryFolders,
  getBackingTrackRef,
  getFileBaseName,
  invalidateLibraryFolderCache,
  isAudioFileName,
  isBackupFileName,
  isSoundFontFileName,
  listLibraryFolders,
  pairTabsWithMp3,
  pickAudioWithFsPicker,
  pickLibraryFolderWithPicker,
  pickTabsWithFsPicker,
  queryHandlePermission,
  requestHandlePermission,
  saveBackingTrackRef,
  supportsDirectoryPicker,
  supportsFileSystemAccess,
  type PickedFileEntry,
} from '../storage/backingTrackStore';
import {
  clampZoom,
  getDefaultPreferences,
  loadPreferences,
  savePreferences,
} from '../storage/preferences';
import {
  hasShownLandscapeHint,
  isLandscapeOrientation,
  isPhoneDevice,
  markLandscapeHintShown,
  tryLockLandscape,
  unlockOrientation,
} from '../utils/device';
import { exportBackup, importBackup } from '../storage/backup';
import { bindGlobalDragAndDrop, setupFileHandlingLaunchQueue } from '../utils/fileIntake';
import { readFileAsArrayBuffer, readFileAsText } from '../utils/fileReader';
import type { AlphaTabController } from '../player/alphaTabController';
import { WebAudioCountInPlayer } from '../player/countInPlayer';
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

const EMPTY_BACKING_TRACK_STATE: BackingTrackState = {
  status: 'none',
  fileName: null,
  isEmbedded: false,
  mediaEnabled: true,
  mediaVolume: 1,
  synthesizerEnabled: true,
  synthesizerVolume: 1,
  offsetMs: 0,
  hasNativeSyncPoints: false,
};

export class AppController {
  private readonly rootEl: HTMLElement;
  private readonly homeView: HomeView;
  private readonly playerView: PlayerView;
  private readonly optionsDrawer: OptionsDrawer;
  private readonly loopWorkoutPanel: LoopWorkoutPanel;
  private readonly aboutModal: AboutModal;
  private readonly workoutEngine: WorkoutEngine;
  private readonly wakeLock: WakeLockManager;
  private readonly countInPlayer: WebAudioCountInPlayer;

  private readonly tabFileInput: HTMLInputElement;
  private readonly audioFileInput: HTMLInputElement;
  private readonly sfFileInput: HTMLInputElement;
  private readonly backupFileInput: HTMLInputElement;
  private readonly dropOverlayEl: HTMLDivElement;

  private player: AlphaTabController | null = null;
  private playerPromise: Promise<AlphaTabController> | null = null;
  private pendingCustomSoundFont: ArrayBuffer | null = null;
  private readonly sessionAudioFiles = new Map<string, File>();
  private activeBackingTrackRef: BackingTrackHandleRecord | null = null;
  private backingTrackState: BackingTrackState = { ...EMPTY_BACKING_TRACK_STATE };

  private preferences: DevicePreferences;
  private customSoundFontName: string | null = null;
  private activeView: 'home' | 'player' = 'home';
  private activeTab: TabRecord | null = null;
  private currentBar = 1;
  private currentBarIndex = 0;
  private currentStringCount = 0;
  private currentTrackHasFrets = false;
  private selectedRange: PlaybackBarRange | null = null;
  private tabLoadSeq = 0;
  private restoringWorkoutRange = false;
  private detachShortcuts: (() => void) | null = null;
  private detachDragDrop: (() => void) | null = null;
  private pendingMixSave: { tabId: string; mix: TabMixSettings } | null = null;
  private mixSaveTimer: number | null = null;
  private readonly onExternalLaunch?: () => Promise<boolean> | boolean;
  private isSuspended = false;
  private orientationLocked = false;
  private readonly handlePageHide = () => {
    this.flushPendingMixSave();
  };
  private readonly handleOrientationChange = () => {
    if (isLandscapeOrientation()) {
      this.playerView.setLandscapeHintVisible(false);
    }
  };

  constructor(
    rootEl: HTMLElement,
    options?: { onExternalLaunch?: () => Promise<boolean> | boolean }
  ) {
    this.rootEl = rootEl;
    this.onExternalLaunch = options?.onExternalLaunch;
    this.preferences = loadPreferences();
    this.applyThemeAttribute(this.preferences.theme);
    this.wakeLock = new WakeLockManager();
    this.countInPlayer = new WebAudioCountInPlayer();

    // Hidden file pickers
    // Android DocumentsUI / Google Drive often ignores wildcards like "application/*" and
    // checks explicit MIME strings (e.g. ".gp" is a ZIP archive -> "application/zip",
    // ".gp5" -> "application/octet-stream", ".gp" in mime.types -> "application/x-gnuplot").
    // Keep "*/*", "image/*", "video/*", and "audio/*" out so Android never prompts for camera/mic.
    const tabAccept = [
      '.gp,.gp3,.gp4,.gp5,.gpx,.gtp,.xml,.musicxml,.mxl,.cap,.tex,.mp3',
      'application/octet-stream',
      'binary/octet-stream',
      'application/zip',
      'application/x-zip-compressed',
      'application/x-zip',
      'application/x-guitar-pro',
      'application/vnd.guitarpro',
      'application/vnd.guitar-pro',
      'application/gp',
      'application/x-gp',
      'application/gpx+xml',
      'application/x-gnuplot',
      'application/xml',
      'text/xml',
      'application/vnd.recordare.musicxml',
      'application/vnd.recordare.musicxml+xml',
      'text/plain',
      'text/x-tex',
      'application/x-tex',
      'audio/mpeg',
      'application/*',
      'text/*',
    ].join(',');
    this.tabFileInput = this.createHiddenFileInput(
      tabAccept,
      (files) => void this.openPickedEntries(files.map((file) => ({ file }))),
      true
    );
    this.audioFileInput = this.createHiddenFileInput(
      '.mp3,.wav,.ogg,.m4a,.flac,audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/flac',
      (files) => {
        if (files[0]) void this.attachAudioToActiveTab({ file: files[0] });
      }
    );
    this.sfFileInput = this.createHiddenFileInput('.sf2,.sf3,application/octet-stream', (files) => {
      if (files[0]) void this.handleImportSoundFont(files[0]);
    });
    this.backupFileInput = this.createHiddenFileInput('.json,application/json', (files) => {
      if (files[0]) void this.handleImportBackupFile(files[0]);
    });

    this.dropOverlayEl = document.createElement('div');
    this.dropOverlayEl.className = 'drop-overlay hidden';
    this.dropOverlayEl.innerHTML = `
      <div class="drop-overlay-card">
        <h2>Solte a tablatura para abrir</h2>
        <p>Guitar Pro, MusicXML, AlphaTex — inclua o .mp3 com mesmo nome ou solte uma pasta</p>
      </div>
    `;

    // Views
    this.homeView = new HomeView({
      onOpenFileRequest: () => void this.handleOpenTabFileRequest(),
      onOpenTab: (id) => void this.openTabById(id),
      onRemoveRecent: (id) => void this.handleRemoveRecent(id),
      onOpenBuiltIn: (sample) => void this.openBuiltInTab(sample),
      onStartWorkout: (w) => void this.openAndStartWorkout(w),
      onDeleteWorkout: (id) => void this.handleDeleteWorkout(id),
      onToggleTheme: () => this.setTheme(this.preferences.theme === 'dark' ? 'light' : 'dark'),
      onOpenAbout: () => this.aboutModal.open(),
      onExportBackup: () => void this.handleExportBackup(),
      onImportBackup: () => this.backupFileInput.click(),
      onAddLibraryFolder: () => void this.handleAddLibraryFolder(),
      onRemoveLibraryFolder: (id) => void this.handleRemoveLibraryFolder(id),
    });

    this.playerView = new PlayerView({
      onBackHome: () => this.showHome(),
      onSelectTrack: (idx) => this.handleTrackSelected(idx),
      onZoomChange: (delta) => this.setZoom(this.preferences.zoom + delta),
      onZoomReset: () => this.setZoom(getDefaultPreferences().zoom),
      onToggleFretboard: () => this.setFretboardVisible(!this.preferences.fretboardVisible),
      onBackingTrackQuickAction: () => void this.handleBackingTrackQuickAction(),
      onReconnectBackingTrack: () => void this.handleReconnectBackingTrack(),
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
      clearBarRange: () => {
        this.selectedRange = null;
        this.player?.clearPlaybackRange();
      },
      setPlaybackSpeed: (ratio) => {
        this.player?.setPlaybackSpeed(ratio);
        this.playerView.setSpeed(ratio);
      },
      getPlaybackSpeed: () => this.player?.getPlaybackSpeed() ?? 1,
      setLooping: (enabled) => {
        this.player?.setLooping(enabled);
        this.playerView.setLooping(enabled);
      },
      setMetronome: (enabled) => {
        this.player?.setMetronome(enabled);
        this.playerView.setMetronome(enabled);
      },
      getMetronome: () => this.player?.getMixer().isMetronomeEnabled() ?? false,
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
      isBackingTrackActive: () => this.player?.isBackingTrackDrivingPlayback() ?? false,
      startExternalCountIn: (speedRatio, onComplete) => {
        const startBar = this.workoutEngine.getState().workout?.startBar ?? 1;
        const { bpm, beatsPerBar } = this.player?.getBarTimingInfo(startBar) ?? {
          bpm: 120,
          beatsPerBar: 4,
        };
        return this.countInPlayer.start(bpm * speedRatio, beatsPerBar, onComplete);
      },
    };

    this.workoutEngine = new WorkoutEngine(adapter, {
      onStateChange: (state) => {
        this.playerView.setWorkoutState(state, this.player?.getBaseTempo() ?? 120);
        if (state.status === 'playing' && state.isCountingIn) {
          this.playerView.setPlaying(true);
          void this.wakeLock.acquire();
        } else if (state.status === 'paused' || state.status === 'completed' || state.status === 'idle') {
          this.playerView.setPlaying(false);
          void this.wakeLock.release();
        }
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
        const applied = this.player?.getMixer().setTrackVolume(trackIndex, volume) ?? volume;
        this.saveActiveTabMixPatch({
          trackVolumes: {
            ...(this.activeTab?.mix?.trackVolumes ?? {}),
            [trackIndex]: applied,
          },
        });
      },
      onMasterVolumeChange: (volume) => {
        const applied = this.player?.getMixer().setMasterVolume(volume) ?? volume;
        this.patchPreferences({ masterVolume: applied });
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
      onSelectBackingTrack: () => void this.handleSelectBackingTrack(),
      onReconnectBackingTrack: () => void this.handleReconnectBackingTrack(),
      onRemoveBackingTrack: () => void this.handleRemoveBackingTrack(),
      onMediaEnabledChange: (enabled) => this.handleMediaEnabledChange(enabled),
      onMediaVolumeChange: (volume) => this.handleMediaVolumeChange(volume),
      onSynthesizerEnabledChange: (enabled) => this.handleSynthesizerEnabledChange(enabled),
      onSynthesizerVolumeChange: (volume) => this.handleSynthesizerVolumeChange(volume),
      onBackingTrackOffsetChange: (offsetMs) => void this.handleBackingTrackOffsetChange(offsetMs),
      onFretboardVisibleChange: (visible) =>
        this.updateOption(() => this.setFretboardVisible(visible)),
      onFretboardLabelModeChange: (mode) =>
        this.updateOption(() => {
          this.patchPreferences({ fretboardLabelMode: mode });
          this.syncFretboardOptions();
        }),
      onFretboardLeftHandedChange: (leftHanded) =>
        this.updateOption(() => {
          this.patchPreferences({ fretboardLeftHanded: leftHanded });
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
    this.rootEl.appendChild(this.audioFileInput);
    this.rootEl.appendChild(this.sfFileInput);
    this.rootEl.appendChild(this.backupFileInput);
    this.rootEl.appendChild(this.dropOverlayEl);

    this.playerView.setZoom(this.preferences.zoom);
    this.playerView.setDefaultZoomTooltip(getDefaultPreferences().zoom);
    this.syncFretboardOptions();
    this.detachDragDrop = bindGlobalDragAndDrop(
      this.dropOverlayEl,
      (entries) => void this.openPickedEntries(entries),
      () => !this.isSuspended
    );
    window.addEventListener('resize', this.handleOrientationChange);
    window.addEventListener('orientationchange', this.handleOrientationChange);
    window.addEventListener('pagehide', this.handlePageHide);

    this.detachShortcuts = attachKeyboardShortcuts({
      isActive: () =>
        !this.isSuspended &&
        this.activeView === 'player' &&
        !this.optionsDrawer.getIsOpen() &&
        !this.loopWorkoutPanel.getIsOpen() &&
        !this.playerView.isSpeedPopoverVisible(),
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
    setupFileHandlingLaunchQueue((entries) => {
      void (async () => {
        if (this.isSuspended) {
          const resumed = this.onExternalLaunch ? await this.onExternalLaunch() : false;
          if (!resumed || this.isSuspended) return;
        }
        await this.openPickedEntries(entries);
      })();
    });
  }

  private closePlayerOverlays(): void {
    this.playerView.closeSpeedPopover();
    this.optionsDrawer.close();
    this.loopWorkoutPanel.close();
  }

  suspendToBackground(): void {
    this.isSuspended = true;
    this.flushPendingMixSave();
    this.workoutEngine.exit();
    this.player?.stop();
    void this.wakeLock.release();
    this.closePlayerOverlays();
    this.aboutModal.close();
  }

  resumeFromBackground(): void {
    this.isSuspended = false;
    this.preferences = loadPreferences();
    this.applyThemeAttribute(this.preferences.theme);
    this.player?.setTheme(this.preferences.theme);
    this.player?.setZoom(this.preferences.zoom);
    this.player?.getMixer().setMasterVolume(this.preferences.masterVolume);
    this.playerView.setZoom(this.preferences.zoom);
    this.syncFretboardOptions();
    void this.refreshHomeData(true);
  }

  destroy(): void {
    this.flushPendingMixSave();
    this.detachShortcuts?.();
    this.detachDragDrop?.();
    window.removeEventListener('resize', this.handleOrientationChange);
    window.removeEventListener('orientationchange', this.handleOrientationChange);
    window.removeEventListener('pagehide', this.handlePageHide);
    if (this.orientationLocked) {
      unlockOrientation();
      this.orientationLocked = false;
    }
    this.countInPlayer.destroy();
    this.homeView.destroy();
    this.playerView.destroy();
    this.optionsDrawer.destroy();
    this.loopWorkoutPanel.destroy();
    this.aboutModal.destroy();
    this.wakeLock.destroy();
    this.player?.destroy();
    this.player = null;
  }

  private patchPreferences(patch: Partial<DevicePreferences>): void {
    this.preferences = { ...this.preferences, ...patch };
    savePreferences(this.preferences);
  }

  private async runSafe(errorPrefix: string, task: () => Promise<void>, durationMs = 5000): Promise<void> {
    try {
      await task();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      showToast(`${errorPrefix}: ${message}`, 'error', durationMs);
    }
  }

  private createHiddenFileInput(
    accept: string,
    onFiles: (files: File[]) => void,
    multiple = false
  ): HTMLInputElement {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.className = 'hidden';
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? []);
      input.value = '';
      if (files.length > 0) onFiles(files);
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
              if (!playing) {
                const ws = this.workoutEngine.getState();
                if (ws.status === 'playing' && ws.isCountingIn) {
                  return;
                }
              }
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
              if (this.restoringWorkoutRange) return;
              if (this.isWorkoutActive()) {
                const w = this.workoutEngine.getState().workout;
                if (w && (!range || range.startBar !== w.startBar || range.endBar !== w.endBar)) {
                  this.restoringWorkoutRange = true;
                  try {
                    controller.setPlaybackRangeByBars(w.startBar, w.endBar);
                    this.selectedRange = { startBar: w.startBar, endBar: w.endBar };
                  } finally {
                    this.restoringWorkoutRange = false;
                  }
                }
                return;
              }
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
    const supportsFolders = supportsDirectoryPicker();
    const [allMeta, workouts, libraryFolders] = await Promise.all([
      listAllTabMetadata(),
      listWorkouts(),
      supportsFolders ? listLibraryFolders() : Promise.resolve([]),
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
      libraryFolders,
      supportsFolders,
      theme: this.preferences.theme,
    });
  }

  private async refreshLoopModalWorkouts(): Promise<void> {
    if (!this.activeTab) return;
    const saved = await listByTabId(this.activeTab.id);
    this.loopWorkoutPanel.updateSavedWorkouts(saved);
  }

  private showHome(): void {
    this.flushPendingMixSave();
    this.closePlayerOverlays();
    this.tabLoadSeq += 1;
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

  private async handleOpenTabFileRequest(): Promise<void> {
    if (supportsFileSystemAccess()) {
      const picked = await pickTabsWithFsPicker();
      if (picked !== null) {
        if (picked.length > 0) await this.openPickedEntries(picked);
        return;
      }
    }
    this.tabFileInput.click();
  }

  private async persistBackingTrackLink(
    tabId: string,
    ref: BackingTrackHandleRecord
  ): Promise<BackingTrackLinkMeta> {
    const meta: BackingTrackLinkMeta = {
      fileName: ref.fileName,
      offsetMs: ref.offsetMs,
    };
    await saveBackingTrackRef(ref);
    await updateTabMetadata(tabId, { backingTrack: meta });
    if (this.activeTab?.id === tabId) {
      this.activeTab = { ...this.activeTab, backingTrack: meta };
    }
    return meta;
  }

  private async persistTabWithOptionalAudio(
    tab: PickedFileEntry,
    audio: PickedFileEntry | undefined,
    format: 'alphatex' | 'binary',
    data: ArrayBuffer,
    score: alphaTab.model.Score
  ): Promise<{ saved: TabRecord; pairedAudio: boolean }> {
    const tracks = summarizeTracks(score);
    const barCount = score.masterBars.length;
    let saved = await saveTab({
      fileName: tab.file.name,
      format,
      data,
      title: score.title || tab.file.name.replace(/\.[^.]+$/, ''),
      artist: score.artist || '',
      album: score.album || '',
      tracks,
      barCount,
    });

    let pairedAudio = false;
    if (audio) {
      this.sessionAudioFiles.set(saved.id, audio.file);
      const existingRef = await getBackingTrackRef(saved.id);
      const offsetMs =
        existingRef && existingRef.fileName === audio.file.name ? existingRef.offsetMs : 0;
      const meta = await this.persistBackingTrackLink(saved.id, {
        tabId: saved.id,
        fileName: audio.file.name,
        handle: audio.handle,
        offsetMs,
        updatedAt: Date.now(),
      });
      saved = { ...saved, backingTrack: meta };
      pairedAudio = true;
    } else if (!saved.backingTrack) {
      const autoFound = await findAudioInLibraryFolders(
        [`${getFileBaseName(tab.file.name)}.mp3`],
        false
      );
      if (autoFound) {
        const meta = await this.persistBackingTrackLink(saved.id, {
          tabId: saved.id,
          fileName: autoFound.fileName,
          handle: autoFound.handle,
          offsetMs: 0,
          updatedAt: Date.now(),
        });
        saved = { ...saved, backingTrack: meta };
        pairedAudio = true;
      }
    }

    return { saved, pairedAudio };
  }

  private async openPickedEntries(entries: PickedFileEntry[]): Promise<void> {
    if (entries.length === 0) return;

    const paired = pairTabsWithMp3(entries);
    if (paired.length === 0) {
      const audioOnly = entries.find((e) => isAudioFileName(e.file.name));
      if (audioOnly && this.activeView === 'player' && this.activeTab) {
        await this.attachAudioToActiveTab(audioOnly);
        return;
      }
      if (audioOnly) {
        showToast('Abra uma tablatura primeiro (ou selecione a tablatura + .mp3 juntos).', 'accent', 4500);
        return;
      }
      const extList = TAB_EXTENSIONS.join(', ');
      const message =
        entries.length === 1
          ? `Extensão não suportada: "${entries[0].file.name}". Formatos aceitos: ${extList}.`
          : `Nenhum arquivo com extensão suportada encontrado. Formatos aceitos: ${extList}.`;
      showToast(message, 'error', 5500);
      return;
    }

    let player: AlphaTabController;
    try {
      if (!this.player) {
        showToast('Preparando reprodutor…', 'default', 2000);
      }
      player = await this.ensurePlayer();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      showToast(`Não foi possível inicializar o reprodutor: ${message}`, 'error', 5000);
      return;
    }

    interface ValidatedTabItem {
      tab: PickedFileEntry;
      audio?: PickedFileEntry;
      format: 'alphatex' | 'binary';
      data: ArrayBuffer;
      score: alphaTab.model.Score;
      candidate: TabRecord;
    }

    let primaryItem: ValidatedTabItem | null = null;
    let savedExtraCount = 0;
    let pairedAudioCount = 0;

    for (const { tab, audio } of paired) {
      await this.runSafe(`Não foi possível abrir "${tab.file.name}"`, async () => {
        const data = await readFileAsArrayBuffer(tab.file);
        const format = isAlphaTexFile(tab.file.name) ? 'alphatex' : 'binary';
        // Validate by parsing with alphaTab BEFORE saving anything to IndexedDB
        const score = player.parseTabScore(format, data);

        if (!primaryItem) {
          const id = await sha256Hex(data);
          const existingMeta = await getTabMetadataById(id);
          const now = Date.now();
          const candidate: TabRecord = {
            id,
            fileName: tab.file.name,
            format,
            data,
            title: score.title || tab.file.name.replace(/\.[^.]+$/, ''),
            artist: score.artist || '',
            album: score.album || '',
            tracks: summarizeTracks(score),
            barCount: score.masterBars.length,
            inRecents: true,
            lastOpenedAt: now,
            createdAt: existingMeta?.createdAt ?? now,
            backingTrack: existingMeta?.backingTrack,
            mix: existingMeta?.mix,
          };
          primaryItem = { tab, audio, format, data, score, candidate };
        } else {
          const { pairedAudio } = await this.persistTabWithOptionalAudio(
            tab,
            audio,
            format,
            data,
            score
          );
          savedExtraCount += 1;
          if (pairedAudio) pairedAudioCount += 1;
        }
      });
    }

    if (primaryItem) {
      const item: ValidatedTabItem = primaryItem;
      const loaded = await this.loadTabRecord(item.candidate, {
        preParsedScore: item.score,
        wasPersisted: false,
        onBeforeResolveBackingTrack: async () => {
          const { saved, pairedAudio } = await this.persistTabWithOptionalAudio(
            item.tab,
            item.audio,
            item.format,
            item.data,
            item.score
          );
          if (pairedAudio) pairedAudioCount += 1;
          return saved;
        },
      });

      const totalSaved = (loaded ? 1 : 0) + savedExtraCount;
      if (pairedAudioCount > 0 && totalSaved > 1) {
        showToast(
          `${totalSaved} tablatura(s) adicionadas com ${pairedAudioCount} backing track(s) detectado(s).`,
          'success'
        );
      }
    }
  }

  async openExternalFile(file: File): Promise<void> {
    await this.openPickedEntries([{ file }]);
  }

  private async openBuiltInTab(sample: BuiltInTabDefinition): Promise<void> {
    await this.runSafe('Não foi possível abrir o exemplo', async () => {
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
      await this.loadTabRecord(saved, { wasPersisted: true });
    });
  }

  private async openTabById(tabId: string): Promise<void> {
    await this.runSafe('Erro ao abrir tablatura', async () => {
      const record = await getTabById(tabId);
      if (!record) {
        showToast('Tablatura não encontrada no armazenamento local.', 'error');
        await this.refreshHomeData(true);
        return;
      }
      const loaded = await this.loadTabRecord(record, { wasPersisted: true });
      if (loaded) {
        await touchTab(tabId);
      }
    });
  }

  private async openAndStartWorkout(workout: WorkoutRecord): Promise<void> {
    await this.runSafe('Erro ao iniciar workout', async () => {
      const record = await getTabById(workout.tabId);
      if (!record) {
        showToast('A tablatura vinculada a este workout não está disponível.', 'error');
        return;
      }
      const loaded = await this.loadTabRecord(record, { wasPersisted: true });
      if (!loaded || this.activeView !== 'player' || !this.player) return;

      if (!this.player.isAudioReady()) {
        const seq = this.tabLoadSeq;
        this.playerView.setLoading(true, 'Preparando áudio...');
        await this.player.waitUntilAudioReady();
        if (seq !== this.tabLoadSeq || this.activeView !== 'player') return;
        this.playerView.setLoading(false);
      }

      this.workoutEngine.start(workout);
    });
  }

  private async loadTabRecord(
    record: TabRecord,
    options?: {
      preParsedScore?: alphaTab.model.Score;
      wasPersisted?: boolean;
      onBeforeResolveBackingTrack?: () => Promise<TabRecord>;
    }
  ): Promise<boolean> {
    const seq = ++this.tabLoadSeq;
    this.flushPendingMixSave();
    this.closePlayerOverlays();
    this.workoutEngine.exit();
    this.activeTab = record;
    this.activeBackingTrackRef = null;
    this.selectedRange = null;
    this.currentBar = 1;
    this.currentBarIndex = 0;
    this.setBackingTrackState({ ...EMPTY_BACKING_TRACK_STATE });
    this.showPlayer();
    this.playerView.setLoading(true, `Carregando "${record.title}"...`);
    this.playerView.setSpeed(1);
    this.playerView.setLooping(false);

    try {
      const player = await this.ensurePlayer();
      if (seq !== this.tabLoadSeq || this.activeView !== 'player') {
        return false;
      }
      await player.loadTab(record, options?.preParsedScore);
      if (seq !== this.tabLoadSeq || this.activeView !== 'player') {
        return false;
      }
      let activeRecord = record;
      if (options?.onBeforeResolveBackingTrack) {
        activeRecord = await options.onBeforeResolveBackingTrack();
        if (seq !== this.tabLoadSeq || this.activeView !== 'player') {
          return false;
        }
        this.activeTab = activeRecord;
      }
      this.playerView.setLoading(false);
      await this.resolveBackingTrackForActiveTab(activeRecord, seq);
      return true;
    } catch (err) {
      if (isLoadCancelledError(err) || seq !== this.tabLoadSeq) {
        return false;
      }
      this.playerView.setLoading(false);
      this.activeTab = null;
      if (options?.wasPersisted) {
        await removeFromRecents(record.id).catch(() => {});
      }
      const message = err instanceof Error ? err.message : String(err);
      showToast(`Erro ao carregar tablatura: ${message}`, 'error', 5000);
      this.showHome();
      return false;
    }
  }

  private setBackingTrackState(next: BackingTrackState): void {
    this.backingTrackState = next;
    this.playerView.setBackingTrackState(next);
    if (this.optionsDrawer.getIsOpen()) {
      this.optionsDrawer.update(this.buildOptionsState());
    }
  }

  private syncBackingTrackControlsFromPlayer(
    partial: Partial<BackingTrackState> = {}
  ): void {
    const p = this.player;
    this.setBackingTrackState({
      ...this.backingTrackState,
      mediaEnabled: p?.isMediaEnabled() ?? true,
      mediaVolume: p?.getMediaVolume() ?? 1,
      synthesizerEnabled: p?.isSynthesizerEnabled() ?? true,
      synthesizerVolume: p?.getSynthesizerVolume() ?? 1,
      offsetMs: p?.getBackingTrackOffsetMs() ?? this.backingTrackState.offsetMs,
      hasNativeSyncPoints: p?.hasNativeSyncPoints() ?? false,
      ...partial,
    });
  }

  private async resolveBackingTrackForActiveTab(record: TabRecord, seq: number): Promise<void> {
    const player = this.player;
    if (!player || seq !== this.tabLoadSeq || this.activeView !== 'player') return;

    let ref = await getBackingTrackRef(record.id);
    if (!ref && record.backingTrack) {
      ref = {
        tabId: record.id,
        fileName: record.backingTrack.fileName,
        offsetMs: record.backingTrack.offsetMs,
        updatedAt: Date.now(),
      };
    }

    // Auto-discover `<baseName>.mp3` in linked library folders when tab is opened
    if (!ref && !record.isBuiltIn && !player.isEmbeddedBackingTrackActive()) {
      const found = await findAudioInLibraryFolders(
        [`${getFileBaseName(record.fileName)}.mp3`],
        false
      );
      if (seq !== this.tabLoadSeq || this.activeView !== 'player') return;
      if (found) {
        ref = {
          tabId: record.id,
          fileName: found.fileName,
          handle: found.handle,
          offsetMs: 0,
          updatedAt: Date.now(),
        };
        await this.persistBackingTrackLink(record.id, ref);
      }
    }

    if (seq !== this.tabLoadSeq || this.activeView !== 'player') return;
    this.activeBackingTrackRef = ref ?? null;

    if (!ref) {
      if (player.isEmbeddedBackingTrackActive()) {
        this.syncBackingTrackControlsFromPlayer({
          status: 'embedded',
          fileName: 'Áudio embutido (.gp)',
          isEmbedded: true,
        });
      } else {
        this.setBackingTrackState({ ...EMPTY_BACKING_TRACK_STATE });
      }
      return;
    }

    // 1. Session File in memory (no binary saved in IndexedDB)
    const sessionFile = this.sessionAudioFiles.get(record.id);
    if (sessionFile) {
      await this.loadBackingTrackFileIntoPlayer(sessionFile, ref, seq);
      return;
    }

    // 2. Persisted FileSystemFileHandle (Desktop Chromium)
    if (ref.handle) {
      const perm = await queryHandlePermission(ref.handle);
      if (seq !== this.tabLoadSeq || this.activeView !== 'player') return;
      if (perm === 'granted') {
        try {
          const file = await ref.handle.getFile();
          await this.loadBackingTrackFileIntoPlayer(file, ref, seq);
          return;
        } catch {
          // File may have been moved or deleted; fall through to folder search / reselect
        }
      } else if (perm === 'prompt') {
        this.syncBackingTrackControlsFromPlayer({
          status: 'needs-permission',
          fileName: ref.fileName,
          isEmbedded: false,
          offsetMs: ref.offsetMs,
        });
        return;
      }
    }

    // 3. Try auto-reconnecting by filename from linked library folders (e.g. after backup import)
    const folderMatch = await findAudioInLibraryFolders(
      [ref.fileName, `${getFileBaseName(record.fileName)}.mp3`],
      false
    );
    if (seq !== this.tabLoadSeq || this.activeView !== 'player') return;
    if (folderMatch) {
      const updatedRef: BackingTrackHandleRecord = {
        ...ref,
        fileName: folderMatch.fileName,
        handle: folderMatch.handle,
        updatedAt: Date.now(),
      };
      this.activeBackingTrackRef = updatedRef;
      await saveBackingTrackRef(updatedRef);
      try {
        const file = await folderMatch.handle.getFile();
        await this.loadBackingTrackFileIntoPlayer(file, updatedRef, seq);
        return;
      } catch {
        invalidateLibraryFolderCache();
        // fall through to needs-reselect
      }
    }

    // 4. Fallback: tab opens normally with synthesizer and offers 1-click reconnect
    this.syncBackingTrackControlsFromPlayer({
      status: 'needs-reselect',
      fileName: ref.fileName,
      isEmbedded: false,
      offsetMs: ref.offsetMs,
    });
  }

  private async loadBackingTrackFileIntoPlayer(
    file: File,
    ref: BackingTrackHandleRecord,
    seq: number
  ): Promise<boolean> {
    const player = this.player;
    if (!player) return false;

    this.syncBackingTrackControlsFromPlayer({
      status: 'loading',
      fileName: ref.fileName,
      isEmbedded: false,
      offsetMs: ref.offsetMs,
    });

    try {
      const buffer = await readFileAsArrayBuffer(file);
      if (seq !== this.tabLoadSeq || this.activeView !== 'player') return false;
      player.setExternalBackingTrack(new Uint8Array(buffer), ref.offsetMs);
      this.syncBackingTrackControlsFromPlayer({
        status: 'loaded',
        fileName: ref.fileName,
        isEmbedded: false,
        offsetMs: player.getBackingTrackOffsetMs(),
        errorMessage: undefined,
      });
      return true;
    } catch (err) {
      if (seq !== this.tabLoadSeq) return false;
      const msg = err instanceof Error ? err.message : String(err);
      this.syncBackingTrackControlsFromPlayer({
        status: 'error',
        fileName: ref.fileName,
        isEmbedded: false,
        errorMessage: msg,
      });
      showToast(`Erro ao carregar backing track "${ref.fileName}": ${msg}`, 'error', 5000);
      return false;
    }
  }

  private async attachAudioToActiveTab(entry: PickedFileEntry): Promise<void> {
    if (!this.activeTab || !this.player) return;
    if (!isAudioFileName(entry.file.name)) {
      showToast(
        `Formato de áudio não suportado: "${entry.file.name}". Extensões aceitas: ${AUDIO_EXTENSIONS.join(', ')}.`,
        'error',
        5500
      );
      return;
    }
    const tabId = this.activeTab.id;
    const seq = this.tabLoadSeq;
    const prevOffset =
      this.activeBackingTrackRef?.fileName === entry.file.name
        ? this.activeBackingTrackRef.offsetMs
        : 0;

    const ref: BackingTrackHandleRecord = {
      tabId,
      fileName: entry.file.name,
      handle: entry.handle,
      offsetMs: prevOffset,
      updatedAt: Date.now(),
    };

    const ok = await this.loadBackingTrackFileIntoPlayer(entry.file, ref, seq);
    if (!ok || seq !== this.tabLoadSeq) return;

    this.sessionAudioFiles.set(tabId, entry.file);
    this.activeBackingTrackRef = ref;
    await this.persistBackingTrackLink(tabId, ref);
    showToast(`Backing track "${entry.file.name}" carregado!`, 'success');
  }

  private async handleSelectBackingTrack(): Promise<void> {
    if (!this.activeTab) return;
    if (supportsFileSystemAccess()) {
      const picked = await pickAudioWithFsPicker();
      if (picked === 'cancelled') return;
      if (picked !== null) {
        await this.attachAudioToActiveTab(picked);
        return;
      }
    }
    this.audioFileInput.click();
  }

  private async handleReconnectBackingTrack(): Promise<void> {
    if (!this.activeTab || !this.player) return;
    const ref = this.activeBackingTrackRef;
    const seq = this.tabLoadSeq;

    if (ref?.handle) {
      const granted = await requestHandlePermission(ref.handle);
      if (granted) {
        try {
          const file = await ref.handle.getFile();
          const ok = await this.loadBackingTrackFileIntoPlayer(file, ref, seq);
          if (ok) {
            this.sessionAudioFiles.set(this.activeTab.id, file);
            showToast(`Backing track "${ref.fileName}" reconectado!`, 'success');
          }
          return;
        } catch {
          // File moved or missing; try folder search below
        }
      }
    }

    if (ref) {
      const found = await findAudioInLibraryFolders(
        [ref.fileName, `${getFileBaseName(this.activeTab.fileName)}.mp3`],
        true
      );
      if (found) {
        try {
          const file = await found.handle.getFile();
          const updatedRef: BackingTrackHandleRecord = {
            ...ref,
            fileName: found.fileName,
            handle: found.handle,
            updatedAt: Date.now(),
          };
          const ok = await this.loadBackingTrackFileIntoPlayer(file, updatedRef, seq);
          if (ok) {
            this.activeBackingTrackRef = updatedRef;
            this.sessionAudioFiles.set(this.activeTab.id, file);
            await this.persistBackingTrackLink(this.activeTab.id, updatedRef);
            showToast(`Backing track "${found.fileName}" reconectado!`, 'success');
          }
          return;
        } catch {
          invalidateLibraryFolderCache();
          // Fall through to manual picker
        }
      }
    }

    await this.handleSelectBackingTrack();
  }

  private async handleBackingTrackQuickAction(): Promise<void> {
    const status = this.backingTrackState.status;
    if (status === 'needs-permission' || status === 'needs-reselect' || status === 'error') {
      await this.handleReconnectBackingTrack();
      return;
    }
    if (status === 'loaded' || status === 'embedded') {
      this.handleMediaEnabledChange(!this.backingTrackState.mediaEnabled);
    }
  }

  private async handleRemoveBackingTrack(): Promise<void> {
    if (!this.activeTab || !this.player) return;
    const tabId = this.activeTab.id;
    this.sessionAudioFiles.delete(tabId);
    this.activeBackingTrackRef = null;
    await deleteBackingTrackRef(tabId);
    await updateTabMetadata(tabId, { backingTrack: undefined });
    this.activeTab = { ...this.activeTab, backingTrack: undefined };
    this.player.clearExternalBackingTrack();

    if (this.player.isEmbeddedBackingTrackActive()) {
      this.syncBackingTrackControlsFromPlayer({
        status: 'embedded',
        fileName: 'Áudio embutido (.gp)',
        isEmbedded: true,
        offsetMs: 0,
      });
    } else {
      this.setBackingTrackState({ ...EMPTY_BACKING_TRACK_STATE });
    }
    showToast('Backing track desvinculado.');
  }

  private handleMediaEnabledChange(enabled: boolean): void {
    this.player?.setMediaEnabled(enabled);
    this.syncBackingTrackControlsFromPlayer({ mediaEnabled: enabled });
    this.refreshFretboardBar(this.currentBarIndex);
  }

  private saveActiveTabMixPatch(patch: Partial<TabMixSettings>): void {
    if (!this.activeTab) return;
    const prev = this.activeTab.mix ?? {};
    const next: TabMixSettings = {
      ...prev,
      ...patch,
      trackVolumes: patch.trackVolumes ?? prev.trackVolumes,
    };
    const tabId = this.activeTab.id;
    this.activeTab = { ...this.activeTab, mix: next };
    this.pendingMixSave = { tabId, mix: next };

    if (this.mixSaveTimer !== null) {
      window.clearTimeout(this.mixSaveTimer);
    }
    this.mixSaveTimer = window.setTimeout(() => {
      this.flushPendingMixSave();
    }, 250);
  }

  private flushPendingMixSave(): void {
    if (this.mixSaveTimer !== null) {
      window.clearTimeout(this.mixSaveTimer);
      this.mixSaveTimer = null;
    }
    const pending = this.pendingMixSave;
    if (!pending) return;
    this.pendingMixSave = null;
    void updateTabMetadata(pending.tabId, { mix: pending.mix }).catch(() => {
      // ignore IndexedDB persistence errors
    });
  }

  private handleMediaVolumeChange(volume: number): void {
    const applied = this.player?.setMediaVolume(volume) ?? volume;
    this.backingTrackState = { ...this.backingTrackState, mediaVolume: applied };
    this.saveActiveTabMixPatch({ mediaVolume: applied });
  }

  private handleSynthesizerEnabledChange(enabled: boolean): void {
    this.player?.setSynthesizerEnabled(enabled);
    this.syncBackingTrackControlsFromPlayer({ synthesizerEnabled: enabled });
  }

  private handleSynthesizerVolumeChange(volume: number): void {
    const applied = this.player?.setSynthesizerVolume(volume) ?? volume;
    this.backingTrackState = { ...this.backingTrackState, synthesizerVolume: applied };
    this.saveActiveTabMixPatch({ synthesizerVolume: applied });
  }

  private async handleBackingTrackOffsetChange(offsetMs: number): Promise<void> {
    if (!this.player) return;
    const applied = this.player.setBackingTrackOffsetMs(offsetMs);
    this.syncBackingTrackControlsFromPlayer({ offsetMs: applied });

    if (this.activeTab && this.activeBackingTrackRef) {
      this.activeBackingTrackRef = {
        ...this.activeBackingTrackRef,
        offsetMs: applied,
        updatedAt: Date.now(),
      };
      await this.persistBackingTrackLink(this.activeTab.id, this.activeBackingTrackRef);
    }
  }

  private async handleAddLibraryFolder(): Promise<void> {
    await this.runSafe('Não foi possível vincular a pasta', async () => {
      const folder = await pickLibraryFolderWithPicker();
      if (!folder) return;
      await this.refreshHomeData(true);
      showToast(`Pasta "${folder.name}" vinculada para busca automática de .mp3!`, 'success');
    });
  }

  private async handleRemoveLibraryFolder(folderId: string): Promise<void> {
    await deleteLibraryFolder(folderId);
    await this.refreshHomeData(true);
    showToast('Pasta desvinculada.');
  }

  private handleScoreLoaded(score: alphaTab.model.Score): void {
    const player = this.player;
    if (!player) return;

    const prevTab = this.activeTab;
    const tracks = summarizeTracks(score);
    const barCount = score.masterBars.length;
    const title = score.title || prevTab?.title || 'Sem título';
    const artist = score.artist || prevTab?.artist || '';
    const album = score.album || prevTab?.album || '';
    const tabId = prevTab?.id;
    const metaChanged =
      !prevTab ||
      prevTab.title !== title ||
      prevTab.artist !== artist ||
      prevTab.album !== album ||
      prevTab.barCount !== barCount ||
      prevTab.tracks.length !== tracks.length;

    if (prevTab) {
      this.activeTab = { ...prevTab, title, artist, album, tracks, barCount };
    }

    // Restore saved per-tab mix (track volumes, synthesizer volume, backing track volume)
    const savedMix = this.activeTab?.mix;
    if (savedMix) {
      if (savedMix.mediaVolume !== undefined) {
        player.setMediaVolume(savedMix.mediaVolume);
      }
      if (savedMix.synthesizerVolume !== undefined) {
        player.setSynthesizerVolume(savedMix.synthesizerVolume);
      }
      if (savedMix.trackVolumes) {
        for (const [key, vol] of Object.entries(savedMix.trackVolumes)) {
          const idx = Number(key);
          if (Number.isInteger(idx) && idx >= 0 && idx < tracks.length) {
            player.getMixer().setTrackVolume(idx, vol);
          }
        }
      }
    }
    this.backingTrackState = {
      ...this.backingTrackState,
      mediaVolume: player.getMediaVolume(),
      synthesizerVolume: player.getSynthesizerVolume(),
    };

    // Update UI synchronously before best-effort metadata persistence
    this.playerView.setScoreInfo(title, artist, tracks, 0);
    this.playerView.setBarPosition(1, barCount);
    this.playerView.setSoundFontStatus(player.isSoundFontReady(), this.customSoundFontName);
    this.playerView.setMetronome(player.getMixer().isMetronomeEnabled());
    this.syncFretboardToTrack();

    if (tabId && metaChanged) {
      void updateTabMetadata(tabId, { title, artist, album, tracks, barCount }).catch(() => {
        // ignore metadata persistence error in private mode / quota limits
      });
    }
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
    const transpose = this.player.isBackingTrackDrivingPlayback()
      ? 0
      : this.player.getTransposeSemitones();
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
    if (ws.status === 'completed') {
      this.workoutEngine.restart();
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
    this.goToBar(this.selectedRange ? this.selectedRange.startBar : 1);
  }

  private exitCompletedWorkoutIfNeeded(): void {
    if (this.workoutEngine.getState().status === 'completed') {
      this.workoutEngine.exit();
    }
  }

  private navigateBar(delta: number): void {
    if (this.isWorkoutActive()) {
      showToast('Saia do workout para navegar livremente pelos compassos.', 'accent');
      return;
    }
    this.exitCompletedWorkoutIfNeeded();
    this.goToBar(this.currentBar + delta);
  }

  private goToBar(barNumber: number): void {
    const total = Math.max(1, this.player?.getBarCount() ?? 1);
    const targetBar = Math.max(1, Math.min(total, barNumber));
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

  private stepSpeed(direction: 1 | -1): void {
    if (this.isWorkoutActive()) {
      showToast('Saia do workout ou use −/+ Degrau para alterar a velocidade.', 'accent');
      return;
    }
    this.exitCompletedWorkoutIfNeeded();
    const currentPercent = Math.round((this.player?.getPlaybackSpeed() ?? 1) * 100);
    const nextPercent = stepSpeedPercent(currentPercent, direction);
    this.setSpeedPercent(nextPercent);
  }

  private setSpeedPercent(percent: number): void {
    if (this.isWorkoutActive()) {
      showToast('Saia do workout ou use −/+ Degrau para alterar a velocidade.', 'accent');
      return;
    }
    this.exitCompletedWorkoutIfNeeded();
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
    this.exitCompletedWorkoutIfNeeded();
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
    const applied = this.player ? this.player.setZoom(scale) : clampZoom(scale);
    this.patchPreferences({ zoom: applied });
    this.playerView.setZoom(applied);
  }

  private setFretboardVisible(visible: boolean): void {
    this.patchPreferences({ fretboardVisible: visible });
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
    this.patchPreferences({ theme });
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
      backingTrack: this.backingTrackState,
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
      trackIndex: existing?.trackIndex ?? this.player?.getSelectedTrackIndex() ?? 0,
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
    if (this.workoutEngine.getState().workout?.id === workoutId) {
      this.workoutEngine.exit();
    }
    await deleteWorkout(workoutId);
    showToast('Workout excluído.');
    await this.refreshLoopModalWorkouts();
    await this.refreshHomeData();
  }

  private async handleImportSoundFont(file: File): Promise<void> {
    if (!isSoundFontFileName(file.name)) {
      showToast(
        `Extensão de SoundFont não suportada: "${file.name}". Use um arquivo .sf2 ou .sf3.`,
        'error',
        5000
      );
      return;
    }
    await this.runSafe('Erro ao importar SoundFont', async () => {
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
    });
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
    await this.runSafe('Erro ao exportar backup', async () => {
      const payload = await exportBackup();
      const json = JSON.stringify(payload);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `workout-tabs-backup-${stamp}.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(
        `Backup exportado: ${payload.workouts.length} workout(s) e ${payload.tabs.length} tablatura(s).`,
        'success'
      );
    });
  }

  private async handleImportBackupFile(file: File): Promise<void> {
    if (!isBackupFileName(file.name)) {
      showToast(
        `Extensão de backup não suportada: "${file.name}". Use um arquivo .json.`,
        'error',
        5000
      );
      return;
    }
    await this.runSafe('Erro ao importar backup', async () => {
      const text = await readFileAsText(file);
      const result = await importBackup(text);
      await this.refreshHomeData(true);
      await this.refreshLoopModalWorkouts();
      showToast(
        `Backup importado: ${result.importedWorkouts} workout(s) e ${result.importedTabs} tablatura(s).`,
        'success'
      );
    });
  }
}
