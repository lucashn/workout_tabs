import type { BackingTrackState, TrackSummary } from '../types/models';
import type { WorkoutRuntimeState } from '../workouts/workoutEngine';
import { escapeHtml, formatEffectiveBpm, formatZoomPercent } from '../utils/formatters';
import { setElementTooltip } from '../utils/tooltips';
import { FretboardView } from '../fretboard/fretboardView';

export interface PlayerViewCallbacks {
  onBackHome: () => void;
  onSelectTrack: (trackIndex: number) => void;
  onZoomChange: (delta: number) => void;
  onZoomReset: () => void;
  onToggleFretboard: () => void;
  onBackingTrackQuickAction: () => void;
  onReconnectBackingTrack: () => void;
  onOpenOptions: () => void;
  onPlayPause: () => void;
  onRewind: () => void;
  onStop: () => void;
  onPrevBar: () => void;
  onNextBar: () => void;
  onSpeedDelta: (direction: 1 | -1) => void;
  onSpeedSet: (percent: number) => void;
  onToggleLoop: () => void;
  onToggleMetronome: () => void;
  onOpenLoopWorkout: () => void;
  onWorkoutRepeatStep: () => void;
  onWorkoutPrevStep: () => void;
  onWorkoutNextStep: () => void;
  onWorkoutRestart: () => void;
  onWorkoutExit: () => void;
}

export class PlayerView {
  readonly element: HTMLElement;
  readonly fretboard: FretboardView;
  readonly scrollViewport: HTMLDivElement;
  readonly alphaTabHost: HTMLDivElement;

  private readonly titleEl: HTMLHeadingElement;
  private readonly subtitleEl: HTMLParagraphElement;
  private readonly trackSelectEl: HTMLSelectElement;
  private readonly zoomValueEl: HTMLButtonElement;
  private readonly backingTrackBtn: HTMLButtonElement;
  private readonly fretboardBtn: HTMLButtonElement;
  private readonly loadingOverlayEl: HTMLDivElement;
  private readonly loadingTextEl: HTMLSpanElement;
  private readonly soundfontStatusEl: HTMLSpanElement;
  private readonly landscapeHintEl: HTMLDivElement;
  private readonly backingTrackBannerEl: HTMLDivElement;
  private readonly backingTrackBannerTextEl: HTMLSpanElement;
  private readonly backingTrackBannerBtnEl: HTMLButtonElement;
  private readonly workoutBarEl: HTMLDivElement;
  private readonly workoutTitleEl: HTMLSpanElement;
  private readonly workoutCountInEl: HTMLSpanElement;
  private readonly workoutSpeedEl: HTMLElement;
  private readonly workoutBpmEl: HTMLSpanElement;
  private readonly workoutRepeatEl: HTMLElement;
  private readonly workoutNextEl: HTMLSpanElement;
  private readonly workoutProgressFillEl: HTMLDivElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly barLabelEl: HTMLSpanElement;
  private readonly speedControlEl: HTMLDivElement;
  private readonly speedValueEl: HTMLButtonElement;
  private readonly speedPopoverEl: HTMLDivElement;
  private readonly speedInputEl: HTMLInputElement;
  private readonly speedSliderEl: HTMLInputElement;
  private readonly loopBtn: HTMLButtonElement;
  private readonly metronomeBtn: HTMLButtonElement;

  private currentSpeedPercent = 100;
  private isSpeedPopoverOpen = false;
  private readonly callbacks: PlayerViewCallbacks;
  private readonly workoutActions: Record<string, () => void>;
  private readonly playerActions: Record<string, () => void>;

  private readonly handleDocumentPointerDown = (e: MouseEvent): void => {
    if (!this.isSpeedPopoverOpen) return;
    if (e.target instanceof Node && !this.speedControlEl.contains(e.target)) {
      this.closeSpeedPopover();
    }
  };

  private readonly handleDocumentKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.isSpeedPopoverOpen) {
      e.preventDefault();
      this.closeSpeedPopover();
      this.speedValueEl.focus();
    }
  };

  constructor(callbacks: PlayerViewCallbacks) {
    this.callbacks = callbacks;
    this.fretboard = new FretboardView();

    this.element = document.createElement('div');
    this.element.className = 'player-view hidden';

    this.element.innerHTML = `
      <header class="player-topbar">
        <div class="player-topbar-left">
          <button type="button" class="btn-icon" data-action="back" title="Voltar para o início" aria-label="Voltar para o início">←</button>
          <div class="player-title-wrap">
            <h1 class="player-title" data-role="title">Tablatura</h1>
            <p class="player-subtitle" data-role="subtitle"></p>
          </div>
        </div>

        <div class="player-topbar-center">
          <select class="select track-select" data-role="track-select" title="Selecionar instrumento exibido na tablatura" aria-label="Selecionar instrumento"></select>
          <div class="zoom-control seg-control" role="group" aria-label="Zoom da tablatura">
            <button type="button" data-action="zoom-out" title="Diminuir zoom (−10%)" aria-label="Diminuir zoom">−</button>
            <button type="button" class="zoom-value" data-action="zoom-reset" title="Resetar zoom para 150%">150%</button>
            <button type="button" data-action="zoom-in" title="Aumentar zoom (+10%)" aria-label="Aumentar zoom">+</button>
          </div>
        </div>

        <div class="player-topbar-right">
          <button type="button" class="btn-icon hidden" data-action="backing-track-quick" title="Backing Track" aria-label="Backing Track">🎵</button>
          <button type="button" class="btn-icon is-active" data-action="toggle-fretboard" title="Mostrar/ocultar braço" aria-label="Mostrar ou ocultar braço">🎸</button>
          <button type="button" class="btn-icon" data-action="open-options" title="Opções e Mixer" aria-label="Opções e Mixer">☰</button>
        </div>
      </header>

      <div class="landscape-hint-banner hidden" data-role="landscape-hint" role="status">
        <span>📱↻ Para melhor visualização da tablatura no celular, gire o aparelho para o modo horizontal.</span>
        <button type="button" class="btn btn-secondary btn-sm" data-action="dismiss-landscape-hint" title="Fechar aviso">Entendi</button>
      </div>

      <div class="backing-track-banner hidden" data-role="bt-banner" role="status">
        <span data-role="bt-banner-text"></span>
        <div class="backing-track-banner-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="bt-reconnect" data-role="bt-banner-btn" title="Reconectar arquivo de áudio">Reconectar</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="dismiss-bt-banner" title="Dispensar aviso">Ignorar</button>
        </div>
      </div>

      <div class="player-fretboard-wrap" data-role="fretboard-wrap"></div>

      <div class="player-viewport-wrap">
        <div class="player-viewport" data-role="scroll-viewport">
          <div class="alphatab-host" data-role="alphatab-host"></div>
        </div>
        <div class="player-loading-overlay hidden" data-role="loading">
          <div class="spinner"></div>
          <span data-role="loading-text">Carregando tablatura...</span>
        </div>
      </div>

      <div class="workout-bar hidden" data-role="workout-bar">
        <div class="workout-bar-info">
          <span class="workout-bar-title" data-role="w-title"></span>
          <span class="badge badge-accent hidden" data-role="w-countin">Count-in…</span>
          <span class="workout-metric">
            Vel.: <strong data-role="w-speed"></strong> <span data-role="w-bpm"></span>
          </span>
          <span class="workout-metric">
            Rep.: <strong data-role="w-repeat"></strong>
          </span>
          <span class="workout-metric" data-role="w-next"></span>
          <div class="workout-progress-track" aria-hidden="true">
            <div class="workout-progress-fill" data-role="w-progress" style="width:0%"></div>
          </div>
        </div>
        <div class="workout-bar-controls">
          <button type="button" class="btn btn-secondary btn-sm" data-waction="prev" title="Voltar degrau">− Degrau</button>
          <button type="button" class="btn btn-secondary btn-sm" data-waction="repeat" title="Repetir degrau atual">↺ Repetir</button>
          <button type="button" class="btn btn-secondary btn-sm" data-waction="next" title="Avançar degrau">+ Degrau</button>
          <button type="button" class="btn btn-secondary btn-sm" data-waction="restart" title="Reiniciar workout">Reiniciar</button>
          <button type="button" class="btn btn-ghost btn-sm" data-waction="exit" title="Sair do modo workout">Sair</button>
        </div>
      </div>

      <footer class="transport-bar">
        <div class="transport-group">
          <button type="button" class="btn-icon" data-action="rewind" title="Voltar ao início (Home)" aria-label="Voltar ao início">⏮</button>
          <button type="button" class="transport-play" data-action="play-pause" title="Reproduzir / Pausar (Espaço)" aria-label="Reproduzir ou pausar">▶</button>
          <button type="button" class="btn-icon" data-action="stop" title="Parar reprodução" aria-label="Parar">■</button>
        </div>

        <div class="transport-group">
          <div class="bar-nav seg-control">
            <button type="button" data-action="prev-bar" title="Compasso anterior (←)" aria-label="Compasso anterior">‹</button>
            <span class="bar-nav-label" data-role="bar-label">Comp. 1 / 1</span>
            <button type="button" data-action="next-bar" title="Próximo compasso (→)" aria-label="Próximo compasso">›</button>
          </div>

          <div class="speed-control seg-control" data-role="speed-control">
            <button type="button" data-action="speed-down" title="Reduzir velocidade (múltiplo de 5%)" aria-label="Reduzir velocidade">−</button>
            <button type="button" class="speed-value" data-action="speed-pick" title="Definir velocidade de reprodução (%)" aria-haspopup="dialog" aria-expanded="false">100%</button>
            <button type="button" data-action="speed-up" title="Aumentar velocidade (múltiplo de 5%)" aria-label="Aumentar velocidade">+</button>

            <div class="speed-popover hidden" data-role="speed-popover" role="dialog" aria-label="Velocidade de reprodução">
              <form class="speed-popover-form" data-role="speed-form">
                <label class="speed-popover-label" for="player-speed-input">Velocidade (%)</label>
                <div class="speed-popover-input-row">
                  <input
                    id="player-speed-input"
                    type="number"
                    class="input speed-popover-number"
                    min="10"
                    max="250"
                    step="1"
                    inputmode="numeric"
                    value="100"
                    data-role="speed-input"
                  />
                  <button type="submit" class="btn btn-primary btn-sm" title="Aplicar velocidade">Aplicar</button>
                </div>
                <input
                  type="range"
                  class="mixer-slider speed-popover-slider"
                  min="10"
                  max="250"
                  step="1"
                  value="100"
                  aria-label="Ajustar velocidade de reprodução"
                  data-role="speed-slider"
                />
                <div class="speed-presets">
                  <button type="button" class="btn btn-secondary btn-sm" data-speed-preset="50">50%</button>
                  <button type="button" class="btn btn-secondary btn-sm" data-speed-preset="75">75%</button>
                  <button type="button" class="btn btn-secondary btn-sm" data-speed-preset="100">100%</button>
                  <button type="button" class="btn btn-secondary btn-sm" data-speed-preset="125">125%</button>
                </div>
              </form>
            </div>
          </div>
        </div>

        <div class="transport-group">
          <button type="button" class="btn-icon" data-action="toggle-loop" title="Ativar/desativar loop (L)" aria-label="Alternar loop">↻</button>
          <button type="button" class="btn-icon" data-action="toggle-metronome" title="Metrônomo (M)" aria-label="Alternar metrônomo">⏱</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="open-workout" title="Configurar loop A–B e workouts progressivos">
            <span aria-hidden="true">⚡</span>
            <span class="btn-label-desktop">Loop / Workout</span>
          </button>
          <span class="soundfont-status" data-role="sf-status">Áudio carregando…</span>
        </div>
      </footer>
    `;

    this.titleEl = this.element.querySelector('[data-role="title"]')!;
    this.subtitleEl = this.element.querySelector('[data-role="subtitle"]')!;
    this.trackSelectEl = this.element.querySelector('[data-role="track-select"]')!;
    this.zoomValueEl = this.element.querySelector('[data-action="zoom-reset"]')!;
    this.backingTrackBtn = this.element.querySelector('[data-action="backing-track-quick"]')!;
    this.fretboardBtn = this.element.querySelector('[data-action="toggle-fretboard"]')!;
    this.scrollViewport = this.element.querySelector('[data-role="scroll-viewport"]')!;
    this.alphaTabHost = this.element.querySelector('[data-role="alphatab-host"]')!;
    this.loadingOverlayEl = this.element.querySelector('[data-role="loading"]')!;
    this.loadingTextEl = this.element.querySelector('[data-role="loading-text"]')!;
    this.soundfontStatusEl = this.element.querySelector('[data-role="sf-status"]')!;
    this.landscapeHintEl = this.element.querySelector('[data-role="landscape-hint"]')!;
    this.backingTrackBannerEl = this.element.querySelector('[data-role="bt-banner"]')!;
    this.backingTrackBannerTextEl = this.element.querySelector('[data-role="bt-banner-text"]')!;
    this.backingTrackBannerBtnEl = this.element.querySelector('[data-role="bt-banner-btn"]')!;
    this.workoutBarEl = this.element.querySelector('[data-role="workout-bar"]')!;
    this.workoutTitleEl = this.element.querySelector('[data-role="w-title"]')!;
    this.workoutCountInEl = this.element.querySelector('[data-role="w-countin"]')!;
    this.workoutSpeedEl = this.element.querySelector('[data-role="w-speed"]')!;
    this.workoutBpmEl = this.element.querySelector('[data-role="w-bpm"]')!;
    this.workoutRepeatEl = this.element.querySelector('[data-role="w-repeat"]')!;
    this.workoutNextEl = this.element.querySelector('[data-role="w-next"]')!;
    this.workoutProgressFillEl = this.element.querySelector('[data-role="w-progress"]')!;
    this.playBtn = this.element.querySelector('[data-action="play-pause"]')!;
    this.barLabelEl = this.element.querySelector('[data-role="bar-label"]')!;
    this.speedControlEl = this.element.querySelector('[data-role="speed-control"]')!;
    this.speedValueEl = this.element.querySelector('[data-action="speed-pick"]')!;
    this.speedPopoverEl = this.element.querySelector('[data-role="speed-popover"]')!;
    this.speedInputEl = this.element.querySelector('[data-role="speed-input"]')!;
    this.speedSliderEl = this.element.querySelector('[data-role="speed-slider"]')!;
    this.loopBtn = this.element.querySelector('[data-action="toggle-loop"]')!;
    this.metronomeBtn = this.element.querySelector('[data-action="toggle-metronome"]')!;

    this.workoutActions = {
      prev: () => this.callbacks.onWorkoutPrevStep(),
      repeat: () => this.callbacks.onWorkoutRepeatStep(),
      next: () => this.callbacks.onWorkoutNextStep(),
      restart: () => this.callbacks.onWorkoutRestart(),
      exit: () => this.callbacks.onWorkoutExit(),
    };
    this.playerActions = {
      'dismiss-landscape-hint': () => this.setLandscapeHintVisible(false),
      'dismiss-bt-banner': () => this.backingTrackBannerEl.classList.add('hidden'),
      'bt-reconnect': () => this.callbacks.onReconnectBackingTrack(),
      'backing-track-quick': () => this.callbacks.onBackingTrackQuickAction(),
      back: () => this.callbacks.onBackHome(),
      'zoom-out': () => this.callbacks.onZoomChange(-0.1),
      'zoom-in': () => this.callbacks.onZoomChange(0.1),
      'zoom-reset': () => this.callbacks.onZoomReset(),
      'toggle-fretboard': () => this.callbacks.onToggleFretboard(),
      'open-options': () => this.callbacks.onOpenOptions(),
      rewind: () => this.callbacks.onRewind(),
      'play-pause': () => this.callbacks.onPlayPause(),
      stop: () => this.callbacks.onStop(),
      'prev-bar': () => this.callbacks.onPrevBar(),
      'next-bar': () => this.callbacks.onNextBar(),
      'speed-down': () => this.callbacks.onSpeedDelta(-1),
      'speed-up': () => this.callbacks.onSpeedDelta(1),
      'speed-pick': () => (this.isSpeedPopoverOpen ? this.closeSpeedPopover() : this.openSpeedPopover()),
      'toggle-loop': () => this.callbacks.onToggleLoop(),
      'toggle-metronome': () => this.callbacks.onToggleMetronome(),
      'open-workout': () => this.callbacks.onOpenLoopWorkout(),
    };

    this.element.querySelector('[data-role="fretboard-wrap"]')!.appendChild(this.fretboard.element);
    this.bindEvents();
  }

  show(): void {
    this.element.classList.remove('hidden');
  }

  hide(): void {
    this.closeSpeedPopover();
    this.element.classList.add('hidden');
  }

  destroy(): void {
    this.closeSpeedPopover();
    this.fretboard.destroy();
  }

  isSpeedPopoverVisible(): boolean {
    return this.isSpeedPopoverOpen;
  }

  closeSpeedPopover(): void {
    if (!this.isSpeedPopoverOpen) return;
    this.isSpeedPopoverOpen = false;
    this.speedPopoverEl.classList.add('hidden');
    this.speedValueEl.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', this.handleDocumentPointerDown);
    document.removeEventListener('keydown', this.handleDocumentKeyDown);
  }

  setLoading(loading: boolean, message = 'Carregando tablatura...'): void {
    this.loadingTextEl.textContent = message;
    this.loadingOverlayEl.classList.toggle('hidden', !loading);
  }

  setSoundFontStatus(ready: boolean, customName: string | null): void {
    if (!ready) {
      this.soundfontStatusEl.textContent = 'Áudio carregando…';
      return;
    }
    this.soundfontStatusEl.textContent = customName ? `SF: ${customName}` : 'Áudio pronto';
  }

  setScoreInfo(title: string, artist: string, tracks: TrackSummary[], selectedTrackIndex: number): void {
    this.titleEl.textContent = title || 'Tablatura';
    this.subtitleEl.textContent = artist || '';
    this.trackSelectEl.innerHTML = tracks
      .map(
        (t) =>
          `<option value="${t.index}"${t.index === selectedTrackIndex ? ' selected' : ''}>${escapeHtml(t.name)}${t.isPercussion ? ' (Perc.)' : ''}</option>`
      )
      .join('');
  }

  setSelectedTrackIndex(index: number): void {
    this.trackSelectEl.value = String(index);
  }

  setZoom(scale: number): void {
    this.zoomValueEl.textContent = formatZoomPercent(scale);
  }

  setDefaultZoomTooltip(defaultScale: number): void {
    setElementTooltip(this.zoomValueEl, `Resetar zoom para ${formatZoomPercent(defaultScale)}`);
  }

  setLandscapeHintVisible(visible: boolean): void {
    this.landscapeHintEl.classList.toggle('hidden', !visible);
  }

  setBackingTrackState(state: BackingTrackState): void {
    const hasLinked = state.status !== 'none';
    const isLoaded = state.status === 'loaded' || state.status === 'embedded';
    const needsAction = state.status === 'needs-permission' || state.status === 'needs-reselect';

    this.backingTrackBtn.classList.toggle('hidden', !hasLinked);
    this.backingTrackBtn.classList.toggle('is-active', isLoaded && state.mediaEnabled);
    this.backingTrackBtn.classList.toggle('is-attention', needsAction);

    if (isLoaded) {
      const name = state.isEmbedded ? 'embutido (.gp)' : state.fileName ?? 'áudio';
      setElementTooltip(
        this.backingTrackBtn,
        state.mediaEnabled
          ? `Desligar Backing Track (${name})`
          : `Ligar Backing Track (${name})`
      );
    } else if (state.status === 'needs-permission') {
      setElementTooltip(
        this.backingTrackBtn,
        `Clique para autorizar leitura do Backing Track (${state.fileName ?? 'áudio'})`
      );
    } else if (state.status === 'needs-reselect') {
      setElementTooltip(
        this.backingTrackBtn,
        `Clique para selecionar novamente o Backing Track (${state.fileName ?? 'áudio'})`
      );
    } else if (state.status === 'loading') {
      setElementTooltip(this.backingTrackBtn, 'Carregando Backing Track…');
    }

    if (needsAction) {
      this.backingTrackBannerEl.classList.remove('hidden');
      const name = state.fileName ?? 'arquivo de áudio';
      if (state.status === 'needs-permission') {
        this.backingTrackBannerTextEl.textContent = `🎵 Backing track "${name}" vinculado — clique para autorizar a leitura local.`;
        this.backingTrackBannerBtnEl.textContent = 'Reconectar';
      } else {
        this.backingTrackBannerTextEl.textContent = `🎵 Backing track "${name}" vinculado — selecione o arquivo novamente para reproduzir.`;
        this.backingTrackBannerBtnEl.textContent = 'Selecionar';
      }
    } else {
      this.backingTrackBannerEl.classList.add('hidden');
    }
  }

  setFretboardToggleState(visible: boolean, hasFrets: boolean): void {
    this.fretboardBtn.disabled = !hasFrets;
    this.fretboardBtn.classList.toggle('is-active', visible && hasFrets);
  }

  setPlaying(playing: boolean): void {
    this.playBtn.textContent = playing ? '❚❚' : '▶';
    this.playBtn.setAttribute('aria-label', playing ? 'Pausar' : 'Reproduzir');
    setElementTooltip(this.playBtn, playing ? 'Pausar (Espaço)' : 'Reproduzir (Espaço)');
  }

  setBarPosition(currentBar: number, totalBars: number): void {
    this.barLabelEl.textContent = `Comp. ${currentBar} / ${Math.max(1, totalBars)}`;
  }

  setSpeed(ratio: number): void {
    const percent = Math.round(ratio * 100);
    this.currentSpeedPercent = percent;
    this.speedValueEl.textContent = `${percent}%`;
    if (document.activeElement !== this.speedInputEl) {
      this.speedInputEl.value = String(percent);
    }
    this.speedSliderEl.value = String(percent);
  }

  setLooping(enabled: boolean): void {
    this.loopBtn.classList.toggle('is-active', enabled);
    this.loopBtn.setAttribute('aria-pressed', String(enabled));
  }

  setMetronome(enabled: boolean): void {
    this.metronomeBtn.classList.toggle('is-active', enabled);
    this.metronomeBtn.setAttribute('aria-pressed', String(enabled));
  }

  setWorkoutState(state: WorkoutRuntimeState, baseBpm: number): void {
    if (state.status === 'idle' || !state.workout) {
      this.workoutBarEl.classList.add('hidden');
      this.workoutBarEl.classList.remove('is-completed');
      return;
    }

    const isCompleted = state.status === 'completed';
    this.workoutBarEl.classList.remove('hidden');
    this.workoutBarEl.classList.toggle('is-completed', isCompleted);

    const progress =
      state.totalSteps > 0
        ? Math.min(100, Math.round((state.completedSteps / state.totalSteps) * 100))
        : 0;

    this.workoutTitleEl.textContent = `${isCompleted ? '✓ Workout concluído:' : '⚡ Workout:'} ${state.workout.name}`;
    this.workoutCountInEl.classList.toggle('hidden', !state.isCountingIn);
    this.workoutSpeedEl.textContent = `${state.currentSpeed}%`;
    this.workoutBpmEl.textContent = `(${formatEffectiveBpm(baseBpm, state.currentSpeed)})`;
    this.workoutRepeatEl.textContent = `${state.currentRepeat}/${state.repeatsPerStep}`;
    this.workoutNextEl.textContent = isCompleted
      ? 'Meta atingida!'
      : state.nextSpeed !== null
        ? `Próx.: ${state.nextSpeed}%`
        : 'Último degrau';
    this.workoutProgressFillEl.style.width = `${progress}%`;
  }

  private openSpeedPopover(): void {
    this.isSpeedPopoverOpen = true;
    this.speedInputEl.value = String(this.currentSpeedPercent);
    this.speedSliderEl.value = String(this.currentSpeedPercent);
    this.speedPopoverEl.style.left = '50%';
    this.speedPopoverEl.style.transform = 'translateX(-50%)';
    this.speedPopoverEl.classList.remove('hidden');
    this.speedValueEl.setAttribute('aria-expanded', 'true');

    // Clamp horizontally within viewport margins on narrow mobile screens
    const margin = 8;
    const rect = this.speedPopoverEl.getBoundingClientRect();
    let shiftX = 0;
    if (rect.left < margin) {
      shiftX = margin - rect.left;
    } else if (rect.right > window.innerWidth - margin) {
      shiftX = window.innerWidth - margin - rect.right;
    }
    if (shiftX !== 0) {
      this.speedPopoverEl.style.transform = `translateX(calc(-50% + ${Math.round(shiftX)}px))`;
    }

    document.addEventListener('pointerdown', this.handleDocumentPointerDown);
    document.addEventListener('keydown', this.handleDocumentKeyDown);
    this.speedInputEl.focus();
    this.speedInputEl.select();
  }

  private bindEvents(): void {
    this.element.addEventListener('click', this.handleClick);
    this.trackSelectEl.addEventListener('change', () => {
      this.callbacks.onSelectTrack(Number(this.trackSelectEl.value));
    });

    this.speedSliderEl.addEventListener('input', () => {
      const val = Number(this.speedSliderEl.value);
      this.speedInputEl.value = String(val);
      this.callbacks.onSpeedSet(val);
    });
    this.speedInputEl.addEventListener('input', () => {
      const val = Number(this.speedInputEl.value);
      if (Number.isFinite(val) && val >= 10 && val <= 250) {
        this.speedSliderEl.value = String(Math.round(val));
      }
    });
    this.element.querySelector('[data-role="speed-form"]')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = Number(this.speedInputEl.value);
      if (Number.isFinite(val)) {
        this.callbacks.onSpeedSet(val);
      }
      this.closeSpeedPopover();
    });
  }

  private readonly handleClick = (e: MouseEvent): void => {
    const btn = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('button') : null;
    if (!btn) return;
    const d = btn.dataset;

    if (d.speedPreset !== undefined) {
      const val = Number(d.speedPreset);
      if (Number.isFinite(val)) this.callbacks.onSpeedSet(val);
      this.closeSpeedPopover();
      return;
    }

    if (d.waction) {
      this.workoutActions[d.waction]?.();
      return;
    }

    if (d.action) {
      this.playerActions[d.action]?.();
    }
  };
}
