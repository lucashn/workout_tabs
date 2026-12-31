import type { PlaybackBarRange, WorkoutRecord } from '../types/models';
import { escapeHtml, formatRelativeDate } from '../utils/formatters';
import { OverlayController } from './overlayPanel';

export interface LoopWorkoutPanelState {
  tabId: string;
  trackIndex: number;
  trackName: string;
  barCount: number;
  currentBar: number;
  selectedRange: PlaybackBarRange | null;
  savedWorkouts: WorkoutRecord[];
}

export interface WorkoutFormDraft {
  editingId: string | null;
  name: string;
  startBar: number;
  endBar: number;
  startSpeed: number;
  targetSpeed: number;
  stepPercent: number;
  repeatsPerStep: number;
  metronomeEnabled: boolean;
  muteSelectedTrack: boolean;
}

export interface LoopWorkoutPanelCallbacks {
  onApplySimpleLoop: (startBar: number, endBar: number) => void;
  onClearSimpleLoop: () => void;
  onSaveWorkout: (draft: WorkoutFormDraft) => void;
  onStartWorkout: (draft: WorkoutFormDraft) => void;
  onStartSavedWorkout: (workout: WorkoutRecord) => void;
  onDeleteSavedWorkout: (workoutId: string) => void;
}

export class LoopWorkoutPanel {
  readonly element: HTMLElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly overlay: OverlayController;
  private readonly callbacks: LoopWorkoutPanelCallbacks;
  private state: LoopWorkoutPanelState = {
    tabId: '',
    trackIndex: 0,
    trackName: '',
    barCount: 1,
    currentBar: 1,
    selectedRange: null,
    savedWorkouts: [],
  };
  private draft: WorkoutFormDraft = {
    editingId: null,
    name: '',
    startBar: 1,
    endBar: 1,
    startSpeed: 50,
    targetSpeed: 100,
    stepPercent: 5,
    repeatsPerStep: 3,
    metronomeEnabled: true,
    muteSelectedTrack: false,
  };

  constructor(callbacks: LoopWorkoutPanelCallbacks) {
    this.callbacks = callbacks;
    this.element = document.createElement('div');
    this.element.className = 'overlay-backdrop is-centered hidden';
    this.element.innerHTML = `
      <div class="modal-panel" role="dialog" aria-modal="true" aria-label="Loop e Workout">
        <div class="panel-header">
          <h2>Loop &amp; Workout</h2>
          <button type="button" class="btn-icon" data-action="close" title="Fechar painel" aria-label="Fechar">✕</button>
        </div>
        <div class="panel-body"></div>
      </div>
    `;

    const panelEl = this.element.querySelector<HTMLElement>('.modal-panel')!;
    this.titleEl = this.element.querySelector<HTMLHeadingElement>('.panel-header h2')!;
    this.bodyEl = this.element.querySelector<HTMLDivElement>('.panel-body')!;
    this.overlay = new OverlayController(this.element, panelEl);

    this.bodyEl.addEventListener('click', this.handleBodyClick);
    this.bodyEl.addEventListener('input', this.handleBodyInput);
  }

  open(state: LoopWorkoutPanelState): void {
    this.state = state;
    const defaultStart = state.selectedRange?.startBar ?? state.currentBar;
    const defaultEnd =
      state.selectedRange?.endBar ?? Math.min(state.barCount, defaultStart + 1);
    this.draft = {
      editingId: null,
      name: `Treino ${defaultStart}–${defaultEnd}`,
      startBar: Math.max(1, Math.min(state.barCount, defaultStart)),
      endBar: Math.max(defaultStart, Math.min(state.barCount, defaultEnd)),
      startSpeed: 50,
      targetSpeed: 100,
      stepPercent: 5,
      repeatsPerStep: 3,
      metronomeEnabled: true,
      muteSelectedTrack: false,
    };
    this.overlay.open();
    this.renderBody();
    this.bodyEl.scrollTop = 0;
  }

  getIsOpen(): boolean {
    return this.overlay.getIsOpen();
  }

  updateSavedWorkouts(workouts: WorkoutRecord[]): void {
    this.state = { ...this.state, savedWorkouts: workouts };
    if (this.overlay.getIsOpen()) {
      this.renderBody();
    }
  }

  close(): void {
    this.overlay.close();
  }

  destroy(): void {
    this.bodyEl.removeEventListener('click', this.handleBodyClick);
    this.bodyEl.removeEventListener('input', this.handleBodyInput);
    this.overlay.destroy();
  }

  private sanitizeDraft(): WorkoutFormDraft {
    const maxBar = Math.max(1, this.state.barCount);
    const startBar = Math.max(1, Math.min(maxBar, Math.round(this.draft.startBar) || 1));
    const endBar = Math.max(startBar, Math.min(maxBar, Math.round(this.draft.endBar) || startBar));
    const startSpeed = Math.max(10, Math.min(200, Math.round(this.draft.startSpeed) || 50));
    const targetSpeed = Math.max(
      startSpeed,
      Math.min(250, Math.round(this.draft.targetSpeed) || 100)
    );
    const stepPercent = Math.max(1, Math.min(50, Math.round(this.draft.stepPercent) || 5));
    const repeatsPerStep = Math.max(1, Math.min(50, Math.round(this.draft.repeatsPerStep) || 3));
    const name = this.draft.name.trim() || `Treino ${startBar}–${endBar}`;

    return {
      ...this.draft,
      name,
      startBar,
      endBar,
      startSpeed,
      targetSpeed,
      stepPercent,
      repeatsPerStep,
    };
  }

  private renderBody(): void {
    const s = this.state;
    const d = this.draft;
    const prevScroll = this.bodyEl.scrollTop;

    this.titleEl.textContent = `Loop & Workout — ${s.trackName || 'Trilha'}`;

    this.bodyEl.innerHTML = `
      <section class="drawer-section">
        <h3>Intervalo de Compassos (A–B)</h3>
        <div class="quick-ab-row">
          <button type="button" class="btn btn-secondary btn-sm" data-action="set-a" title="Definir o compasso atual como início do intervalo (A)">
            Definir A (Comp. ${s.currentBar})
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="set-b" title="Definir o compasso atual como fim do intervalo (B)">
            Definir B (Comp. ${s.currentBar})
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="apply-loop" title="Ativar loop simples entre os compassos A e B">
            Aplicar loop simples
          </button>
          ${
            s.selectedRange
              ? `<button type="button" class="btn btn-ghost btn-sm" data-action="clear-loop" title="Remover o loop ativo">Limpar loop</button>`
              : ''
          }
        </div>
        <div class="range-grid">
          <div class="field-group">
            <label for="lw-start-bar">Compasso inicial (A)</label>
            <div class="stepper seg-control">
              <button type="button" data-step="startBar" data-delta="-1" title="Diminuir compasso inicial" aria-label="Diminuir compasso inicial">−</button>
              <input id="lw-start-bar" type="number" min="1" max="${s.barCount}" value="${d.startBar}" data-field="startBar" />
              <button type="button" data-step="startBar" data-delta="1" title="Aumentar compasso inicial" aria-label="Aumentar compasso inicial">+</button>
            </div>
          </div>
          <div class="field-group">
            <label for="lw-end-bar">Compasso final (B)</label>
            <div class="stepper seg-control">
              <button type="button" data-step="endBar" data-delta="-1" title="Diminuir compasso final" aria-label="Diminuir compasso final">−</button>
              <input id="lw-end-bar" type="number" min="1" max="${s.barCount}" value="${d.endBar}" data-field="endBar" />
              <button type="button" data-step="endBar" data-delta="1" title="Aumentar compasso final" aria-label="Aumentar compasso final">+</button>
            </div>
          </div>
        </div>
        <span class="setting-hint">Dica: no desktop, você também pode arrastar diretamente sobre a tablatura para selecionar o intervalo.</span>
      </section>

      <section class="drawer-section">
        <h3>${d.editingId ? 'Editar Workout' : 'Novo Workout Progressivo'}</h3>
        <div class="field-group">
          <label for="lw-name">Nome do Workout</label>
          <input id="lw-name" type="text" class="input" placeholder="Ex.: Solo Principal" value="${escapeHtml(d.name)}" data-field="name" />
        </div>
        <div class="workout-form-grid">
          <div class="field-group">
            <label for="lw-start-speed">Velocidade inicial (%)</label>
            <input id="lw-start-speed" type="number" class="input" min="10" max="200" step="5" value="${d.startSpeed}" data-field="startSpeed" />
          </div>
          <div class="field-group">
            <label for="lw-target-speed">Velocidade alvo (%)</label>
            <input id="lw-target-speed" type="number" class="input" min="10" max="250" step="5" value="${d.targetSpeed}" data-field="targetSpeed" />
          </div>
          <div class="field-group">
            <label for="lw-step-percent">Incremento por degrau (%)</label>
            <input id="lw-step-percent" type="number" class="input" min="1" max="50" value="${d.stepPercent}" data-field="stepPercent" />
          </div>
          <div class="field-group">
            <label for="lw-repeats">Repetições por degrau</label>
            <input id="lw-repeats" type="number" class="input" min="1" max="50" value="${d.repeatsPerStep}" data-field="repeatsPerStep" />
          </div>
        </div>
        <div class="setting-row">
          <span class="setting-label">Ativar metrônomo no treino</span>
          <button type="button" class="toggle${d.metronomeEnabled ? ' is-on' : ''}" data-toggle="metronome" title="Ligar ou desligar o metrônomo durante este workout" aria-pressed="${d.metronomeEnabled}" aria-label="Ativar metrônomo"></button>
        </div>
        <div class="setting-row">
          <span class="setting-label">
            Mutar trilha selecionada
            <span class="setting-hint">Tocar com o resto da banda como backing track</span>
          </span>
          <button type="button" class="toggle${d.muteSelectedTrack ? ' is-on' : ''}" data-toggle="muteTrack" title="Mutar a trilha atual para praticar com o resto da banda" aria-pressed="${d.muteSelectedTrack}" aria-label="Mutar trilha"></button>
        </div>
        <div class="panel-actions">
          ${
            d.editingId
              ? `<button type="button" class="btn btn-ghost btn-sm" data-action="cancel-edit" title="Cancelar edição deste workout">Cancelar edição</button>`
              : ''
          }
          <button type="button" class="btn btn-secondary" data-action="save-workout" title="Salvar configurações deste workout">
            ${d.editingId ? 'Atualizar Workout' : 'Salvar Workout'}
          </button>
          <button type="button" class="btn btn-primary" data-action="start-workout" title="Iniciar o workout imediatamente">
            ▶ Iniciar Workout
          </button>
        </div>
      </section>

      <section class="drawer-section">
        <h3>Workouts desta música (${s.savedWorkouts.length})</h3>
        ${
          s.savedWorkouts.length === 0
            ? `<p class="setting-hint">Nenhum workout salvo para esta tablatura ainda.</p>`
            : `<div class="saved-workouts-list">
                ${s.savedWorkouts
                  .map(
                    (w) => `
                    <div class="saved-workout-item">
                      <div class="saved-workout-info">
                        <strong>${escapeHtml(w.name)}</strong>
                        <span>
                          Comp. ${w.startBar}–${w.endBar} · ${w.startSpeed}%→${w.targetSpeed}% (+${w.stepPercent}% / ${w.repeatsPerStep}x)
                          · Último treino: ${formatRelativeDate(w.lastPracticedAt)}
                        </span>
                      </div>
                      <div style="display:flex; gap:6px;">
                        <button type="button" class="btn btn-primary btn-sm" data-run-saved="${escapeHtml(w.id)}" title="Iniciar este workout">▶</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-edit-saved="${escapeHtml(w.id)}" title="Editar este workout">Editar</button>
                        <button type="button" class="btn btn-danger btn-sm" data-del-saved="${escapeHtml(w.id)}" title="Excluir este workout" aria-label="Excluir ${escapeHtml(w.name)}">🗑</button>
                      </div>
                    </div>
                  `
                  )
                  .join('')}
              </div>`
        }
      </section>
    `;

    this.bodyEl.scrollTop = prevScroll;
  }

  private syncBarInputs(): void {
    const startInput = this.bodyEl.querySelector<HTMLInputElement>('[data-field="startBar"]');
    const endInput = this.bodyEl.querySelector<HTMLInputElement>('[data-field="endBar"]');
    if (startInput) startInput.value = String(this.draft.startBar);
    if (endInput) endInput.value = String(this.draft.endBar);
  }

  private readonly handleBodyClick = (e: MouseEvent): void => {
    const btn = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('button') : null;
    if (!btn) return;
    const d = btn.dataset;

    if (d.step) {
      const field = d.step as 'startBar' | 'endBar';
      const next = Math.max(1, Math.min(this.state.barCount, this.draft[field] + Number(d.delta)));
      this.draft[field] = next;
      if (field === 'startBar' && this.draft.endBar < next) this.draft.endBar = next;
      if (field === 'endBar' && this.draft.startBar > next) this.draft.startBar = next;
      this.syncBarInputs();
      return;
    }

    if (d.toggle === 'metronome') {
      this.draft.metronomeEnabled = !this.draft.metronomeEnabled;
      btn.classList.toggle('is-on', this.draft.metronomeEnabled);
      btn.setAttribute('aria-pressed', String(this.draft.metronomeEnabled));
      return;
    }

    if (d.toggle === 'muteTrack') {
      this.draft.muteSelectedTrack = !this.draft.muteSelectedTrack;
      btn.classList.toggle('is-on', this.draft.muteSelectedTrack);
      btn.setAttribute('aria-pressed', String(this.draft.muteSelectedTrack));
      return;
    }

    if (d.runSaved) {
      const w = this.state.savedWorkouts.find((x) => x.id === d.runSaved);
      if (w) {
        this.callbacks.onStartSavedWorkout(w);
        this.close();
      }
      return;
    }

    if (d.editSaved) {
      const w = this.state.savedWorkouts.find((x) => x.id === d.editSaved);
      if (w) {
        this.draft = {
          editingId: w.id,
          name: w.name,
          startBar: w.startBar,
          endBar: w.endBar,
          startSpeed: w.startSpeed,
          targetSpeed: w.targetSpeed,
          stepPercent: w.stepPercent,
          repeatsPerStep: w.repeatsPerStep,
          metronomeEnabled: w.metronomeEnabled,
          muteSelectedTrack: w.muteSelectedTrack,
        };
        this.renderBody();
      }
      return;
    }

    if (d.delSaved) {
      this.callbacks.onDeleteSavedWorkout(d.delSaved);
      return;
    }

    switch (d.action) {
      case 'set-a':
        this.draft.startBar = this.state.currentBar;
        if (this.draft.endBar < this.draft.startBar) this.draft.endBar = this.draft.startBar;
        this.syncBarInputs();
        break;
      case 'set-b':
        this.draft.endBar = this.state.currentBar;
        if (this.draft.startBar > this.draft.endBar) this.draft.startBar = this.draft.endBar;
        this.syncBarInputs();
        break;
      case 'apply-loop': {
        const clean = this.sanitizeDraft();
        this.draft = clean;
        this.callbacks.onApplySimpleLoop(clean.startBar, clean.endBar);
        this.close();
        break;
      }
      case 'clear-loop':
        this.callbacks.onClearSimpleLoop();
        this.close();
        break;
      case 'save-workout': {
        const clean = this.sanitizeDraft();
        this.draft = { ...clean, editingId: null };
        this.callbacks.onSaveWorkout(clean);
        break;
      }
      case 'start-workout': {
        const clean = this.sanitizeDraft();
        this.callbacks.onStartWorkout(clean);
        this.close();
        break;
      }
      case 'cancel-edit':
        this.draft = { ...this.draft, editingId: null };
        this.renderBody();
        break;
    }
  };

  private readonly handleBodyInput = (e: Event): void => {
    const input = e.target;
    if (!(input instanceof HTMLInputElement)) return;
    const field = input.dataset.field as keyof WorkoutFormDraft | undefined;
    if (!field) return;

    if (field === 'name') {
      this.draft.name = input.value;
    } else if (
      field === 'startBar' ||
      field === 'endBar' ||
      field === 'startSpeed' ||
      field === 'targetSpeed' ||
      field === 'stepPercent' ||
      field === 'repeatsPerStep'
    ) {
      this.draft[field] = Number(input.value);
    }
  };
}
