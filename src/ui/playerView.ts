import type { TrackSummary } from '../types/models';
import type { WorkoutRuntimeState } from '../workouts/workoutEngine';
import { formatEffectiveBpm, formatZoomPercent } from '../utils/formatters';
import { FretboardView } from '../fretboard/fretboardView';

export interface PlayerViewCallbacks {
  onBackHome: () => void;
  onSelectTrack: (trackIndex: number) => void;
  onZoomChange: (delta: number) => void;
  onZoomReset: () => void;
  onToggleFretboard: () => void;
  onOpenOptions: () => void;
  onPlayPause: () => void;
  onRewind: () => void;
  onStop: () => void;
  onPrevBar: () => void;
  onNextBar: () => void;
  onSpeedDelta: (deltaPercent: number) => void;
  onSpeedReset: () => void;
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
  private readonly fretboardBtn: HTMLButtonElement;
  private readonly loadingOverlayEl: HTMLDivElement;
  private readonly loadingTextEl: HTMLSpanElement;
  private readonly soundfontStatusEl: HTMLSpanElement;
  private readonly landscapeHintEl: HTMLDivElement;
  private readonly workoutBarEl: HTMLDivElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly barLabelEl: HTMLSpanElement;
  private readonly speedValueEl: HTMLButtonElement;
  private readonly loopBtn: HTMLButtonElement;
  private readonly metronomeBtn: HTMLButtonElement;

  private readonly callbacks: PlayerViewCallbacks;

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
          <div class="zoom-control" role="group" aria-label="Zoom da tablatura">
            <button type="button" data-action="zoom-out" title="Diminuir zoom (−10%)" aria-label="Diminuir zoom">−</button>
            <button type="button" class="zoom-value" data-action="zoom-reset" title="Resetar zoom para 150%">150%</button>
            <button type="button" data-action="zoom-in" title="Aumentar zoom (+10%)" aria-label="Aumentar zoom">+</button>
          </div>
        </div>

        <div class="player-topbar-right">
          <button type="button" class="btn-icon is-active" data-action="toggle-fretboard" title="Mostrar/ocultar braço" aria-label="Mostrar ou ocultar braço">🎸</button>
          <button type="button" class="btn-icon" data-action="open-options" title="Opções e Mixer" aria-label="Opções e Mixer">☰</button>
        </div>
      </header>

      <div class="landscape-hint-banner hidden" data-role="landscape-hint" role="status">
        <span>📱↻ Para melhor visualização da tablatura no celular, gire o aparelho para o modo horizontal.</span>
        <button type="button" class="btn btn-secondary btn-sm" data-action="dismiss-landscape-hint" title="Fechar aviso">Entendi</button>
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

      <div class="workout-bar hidden" data-role="workout-bar"></div>

      <footer class="transport-bar">
        <div class="transport-group">
          <button type="button" class="btn-icon" data-action="rewind" title="Voltar ao início (Home)" aria-label="Voltar ao início">⏮</button>
          <button type="button" class="transport-play" data-action="play-pause" title="Reproduzir / Pausar (Espaço)" aria-label="Reproduzir ou pausar">▶</button>
          <button type="button" class="btn-icon" data-action="stop" title="Parar reprodução" aria-label="Parar">■</button>
        </div>

        <div class="transport-group">
          <div class="bar-nav">
            <button type="button" data-action="prev-bar" title="Compasso anterior (←)" aria-label="Compasso anterior">‹</button>
            <span class="bar-nav-label" data-role="bar-label">Comp. 1 / 1</span>
            <button type="button" data-action="next-bar" title="Próximo compasso (→)" aria-label="Próximo compasso">›</button>
          </div>

          <div class="speed-control">
            <button type="button" data-action="speed-down" title="Reduzir velocidade (−5%)" aria-label="Reduzir velocidade">−</button>
            <button type="button" class="speed-value" data-action="speed-reset" title="Resetar velocidade para 100%">100%</button>
            <button type="button" data-action="speed-up" title="Aumentar velocidade (+5%)" aria-label="Aumentar velocidade">+</button>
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
    this.fretboardBtn = this.element.querySelector('[data-action="toggle-fretboard"]')!;
    this.scrollViewport = this.element.querySelector('[data-role="scroll-viewport"]')!;
    this.alphaTabHost = this.element.querySelector('[data-role="alphatab-host"]')!;
    this.loadingOverlayEl = this.element.querySelector('[data-role="loading"]')!;
    this.loadingTextEl = this.element.querySelector('[data-role="loading-text"]')!;
    this.soundfontStatusEl = this.element.querySelector('[data-role="sf-status"]')!;
    this.landscapeHintEl = this.element.querySelector('[data-role="landscape-hint"]')!;
    this.workoutBarEl = this.element.querySelector('[data-role="workout-bar"]')!;
    this.playBtn = this.element.querySelector('[data-action="play-pause"]')!;
    this.barLabelEl = this.element.querySelector('[data-role="bar-label"]')!;
    this.speedValueEl = this.element.querySelector('[data-action="speed-reset"]')!;
    this.loopBtn = this.element.querySelector('[data-action="toggle-loop"]')!;
    this.metronomeBtn = this.element.querySelector('[data-action="toggle-metronome"]')!;

    const fretboardWrap = this.element.querySelector('[data-role="fretboard-wrap"]')!;
    fretboardWrap.appendChild(this.fretboard.element);

    this.bindEvents();
  }

  show(): void {
    this.element.classList.remove('hidden');
  }

  hide(): void {
    this.element.classList.add('hidden');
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
          `<option value="${t.index}"${t.index === selectedTrackIndex ? ' selected' : ''}>${t.name}${t.isPercussion ? ' (Perc.)' : ''}</option>`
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
    const label = `Resetar zoom para ${formatZoomPercent(defaultScale)}`;
    this.zoomValueEl.setAttribute('title', label);
    if (this.zoomValueEl.hasAttribute('data-tooltip')) {
      this.zoomValueEl.setAttribute('data-tooltip', label);
    }
  }

  setLandscapeHintVisible(visible: boolean): void {
    this.landscapeHintEl.classList.toggle('hidden', !visible);
  }

  setFretboardToggleState(visible: boolean, hasFrets: boolean): void {
    this.fretboardBtn.disabled = !hasFrets;
    this.fretboardBtn.classList.toggle('is-active', visible && hasFrets);
  }

  setPlaying(playing: boolean): void {
    this.playBtn.textContent = playing ? '❚❚' : '▶';
    const label = playing ? 'Pausar (Espaço)' : 'Reproduzir (Espaço)';
    this.playBtn.setAttribute('aria-label', playing ? 'Pausar' : 'Reproduzir');
    this.playBtn.setAttribute('title', label);
    if (this.playBtn.hasAttribute('data-tooltip')) {
      this.playBtn.setAttribute('data-tooltip', label);
    }
  }

  setBarPosition(currentBar: number, totalBars: number): void {
    this.barLabelEl.textContent = `Comp. ${currentBar} / ${Math.max(1, totalBars)}`;
  }

  setSpeed(ratio: number): void {
    this.speedValueEl.textContent = `${Math.round(ratio * 100)}%`;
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
      this.workoutBarEl.innerHTML = '';
      return;
    }

    const isCompleted = state.status === 'completed';
    this.workoutBarEl.classList.remove('hidden');
    this.workoutBarEl.classList.toggle('is-completed', isCompleted);

    const progress =
      state.totalSteps > 0
        ? Math.min(100, Math.round((state.completedSteps / state.totalSteps) * 100))
        : 0;
    const effectiveBpm = formatEffectiveBpm(baseBpm, state.currentSpeed);
    const nextLabel =
      state.nextSpeed !== null ? `Próx.: ${state.nextSpeed}%` : 'Último degrau';
    const countInBadge = state.isCountingIn
      ? `<span class="badge badge-accent">Count-in…</span>`
      : '';

    this.workoutBarEl.innerHTML = `
      <div class="workout-bar-info">
        <span class="workout-bar-title">
          ${isCompleted ? '✓ Workout concluído:' : '⚡ Workout:'} ${state.workout.name}
        </span>
        ${countInBadge}
        <span class="workout-metric">
          Vel.: <strong>${state.currentSpeed}%</strong> (${effectiveBpm})
        </span>
        <span class="workout-metric">
          Rep.: <strong>${state.currentRepeat}/${state.repeatsPerStep}</strong>
        </span>
        <span class="workout-metric">${isCompleted ? 'Meta atingida!' : nextLabel}</span>
        <div class="workout-progress-track" aria-hidden="true">
          <div class="workout-progress-fill" style="width:${progress}%"></div>
        </div>
      </div>
      <div class="workout-bar-controls">
        <button type="button" class="btn btn-secondary btn-sm" data-waction="prev" title="Voltar degrau">− Degrau</button>
        <button type="button" class="btn btn-secondary btn-sm" data-waction="repeat" title="Repetir degrau atual">↺ Repetir</button>
        <button type="button" class="btn btn-secondary btn-sm" data-waction="next" title="Avançar degrau">+ Degrau</button>
        <button type="button" class="btn btn-secondary btn-sm" data-waction="restart" title="Reiniciar workout">Reiniciar</button>
        <button type="button" class="btn btn-ghost btn-sm" data-waction="exit" title="Sair do modo workout">Sair</button>
      </div>
    `;

    this.workoutBarEl.querySelector('[data-waction="prev"]')?.addEventListener('click', () => {
      this.callbacks.onWorkoutPrevStep();
    });
    this.workoutBarEl.querySelector('[data-waction="repeat"]')?.addEventListener('click', () => {
      this.callbacks.onWorkoutRepeatStep();
    });
    this.workoutBarEl.querySelector('[data-waction="next"]')?.addEventListener('click', () => {
      this.callbacks.onWorkoutNextStep();
    });
    this.workoutBarEl.querySelector('[data-waction="restart"]')?.addEventListener('click', () => {
      this.callbacks.onWorkoutRestart();
    });
    this.workoutBarEl.querySelector('[data-waction="exit"]')?.addEventListener('click', () => {
      this.callbacks.onWorkoutExit();
    });
  }

  private bindEvents(): void {
    this.element.querySelector('[data-action="dismiss-landscape-hint"]')?.addEventListener('click', () => {
      this.setLandscapeHintVisible(false);
    });
    this.element.querySelector('[data-action="back"]')?.addEventListener('click', () => {
      this.callbacks.onBackHome();
    });
    this.trackSelectEl.addEventListener('change', () => {
      this.callbacks.onSelectTrack(Number(this.trackSelectEl.value));
    });
    this.element.querySelector('[data-action="zoom-out"]')?.addEventListener('click', () => {
      this.callbacks.onZoomChange(-0.1);
    });
    this.element.querySelector('[data-action="zoom-in"]')?.addEventListener('click', () => {
      this.callbacks.onZoomChange(0.1);
    });
    this.zoomValueEl.addEventListener('click', () => {
      this.callbacks.onZoomReset();
    });
    this.fretboardBtn.addEventListener('click', () => {
      this.callbacks.onToggleFretboard();
    });
    this.element.querySelector('[data-action="open-options"]')?.addEventListener('click', () => {
      this.callbacks.onOpenOptions();
    });
    this.element.querySelector('[data-action="rewind"]')?.addEventListener('click', () => {
      this.callbacks.onRewind();
    });
    this.playBtn.addEventListener('click', () => {
      this.callbacks.onPlayPause();
    });
    this.element.querySelector('[data-action="stop"]')?.addEventListener('click', () => {
      this.callbacks.onStop();
    });
    this.element.querySelector('[data-action="prev-bar"]')?.addEventListener('click', () => {
      this.callbacks.onPrevBar();
    });
    this.element.querySelector('[data-action="next-bar"]')?.addEventListener('click', () => {
      this.callbacks.onNextBar();
    });
    this.element.querySelector('[data-action="speed-down"]')?.addEventListener('click', () => {
      this.callbacks.onSpeedDelta(-5);
    });
    this.element.querySelector('[data-action="speed-up"]')?.addEventListener('click', () => {
      this.callbacks.onSpeedDelta(5);
    });
    this.speedValueEl.addEventListener('click', () => {
      this.callbacks.onSpeedReset();
    });
    this.loopBtn.addEventListener('click', () => {
      this.callbacks.onToggleLoop();
    });
    this.metronomeBtn.addEventListener('click', () => {
      this.callbacks.onToggleMetronome();
    });
    this.element.querySelector('[data-action="open-workout"]')?.addEventListener('click', () => {
      this.callbacks.onOpenLoopWorkout();
    });
  }
}
