import type { PlaybackBarRange, WorkoutRecord } from '../types/models';
import { escapeHtml, formatRelativeDate } from '../utils/formatters';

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
  private readonly panelEl: HTMLElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly bodyEl: HTMLDivElement;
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
  private isOpen = false;
  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.isOpen) {
      e.preventDefault();
      this.close();
    }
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

    this.panelEl = this.element.querySelector('.modal-panel')!;
    this.titleEl = this.element.querySelector('.panel-header h2')!;
    this.bodyEl = this.element.querySelector('.panel-body')!;

    this.panelEl.addEventListener('animationend', () => {
      this.panelEl.classList.remove('is-opening');
    });

    this.element.addEventListener('click', (e) => {
      if (e.target === this.element) {
        this.close();
      }
    });

    this.element.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      this.close();
    });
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
    this.isOpen = true;
    this.element.classList.remove('hidden');
    this.panelEl.classList.remove('is-opening');
    void this.panelEl.offsetWidth;
    this.panelEl.classList.add('is-opening');
    this.renderBody();
    this.bodyEl.scrollTop = 0;
    window.addEventListener('keydown', this.handleKeyDown);
  }

  getIsOpen(): boolean {
    return this.isOpen;
  }

  updateSavedWorkouts(workouts: WorkoutRecord[]): void {
    this.state = { ...this.state, savedWorkouts: workouts };
    if (this.isOpen) {
      this.renderBody();
    }
  }

  close(): void {
    this.isOpen = false;
    this.panelEl.classList.remove('is-opening');
    this.element.classList.add('hidden');
    window.removeEventListener('keydown', this.handleKeyDown);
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
            <div class="stepper">
              <button type="button" data-step="startBar" data-delta="-1" title="Diminuir compasso inicial" aria-label="Diminuir compasso inicial">−</button>
              <input id="lw-start-bar" type="number" min="1" max="${s.barCount}" value="${d.startBar}" data-field="startBar" />
              <button type="button" data-step="startBar" data-delta="1" title="Aumentar compasso inicial" aria-label="Aumentar compasso inicial">+</button>
            </div>
          </div>
          <div class="field-group">
            <label for="lw-end-bar">Compasso final (B)</label>
            <div class="stepper">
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

    this.bindBodyEvents();
    this.bodyEl.scrollTop = prevScroll;
  }

  private syncBarInputs(): void {
    const startInput = this.bodyEl.querySelector<HTMLInputElement>('[data-field="startBar"]');
    const endInput = this.bodyEl.querySelector<HTMLInputElement>('[data-field="endBar"]');
    if (startInput) startInput.value = String(this.draft.startBar);
    if (endInput) endInput.value = String(this.draft.endBar);
  }

  private bindBodyEvents(): void {
    this.bodyEl.querySelector('[data-action="set-a"]')?.addEventListener('click', () => {
      this.draft.startBar = this.state.currentBar;
      if (this.draft.endBar < this.draft.startBar) {
        this.draft.endBar = this.draft.startBar;
      }
      this.syncBarInputs();
    });

    this.bodyEl.querySelector('[data-action="set-b"]')?.addEventListener('click', () => {
      this.draft.endBar = this.state.currentBar;
      if (this.draft.startBar > this.draft.endBar) {
        this.draft.startBar = this.draft.endBar;
      }
      this.syncBarInputs();
    });

    this.bodyEl.querySelector('[data-action="apply-loop"]')?.addEventListener('click', () => {
      const clean = this.sanitizeDraft();
      this.draft = clean;
      this.callbacks.onApplySimpleLoop(clean.startBar, clean.endBar);
      this.close();
    });

    this.bodyEl.querySelector('[data-action="clear-loop"]')?.addEventListener('click', () => {
      this.callbacks.onClearSimpleLoop();
      this.close();
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const field = btn.dataset.step as 'startBar' | 'endBar';
        const delta = Number(btn.dataset.delta);
        const next = Math.max(1, Math.min(this.state.barCount, this.draft[field] + delta));
        this.draft[field] = next;
        if (field === 'startBar' && this.draft.endBar < next) this.draft.endBar = next;
        if (field === 'endBar' && this.draft.startBar > next) this.draft.startBar = next;
        this.syncBarInputs();
      });
    });

    this.bodyEl.querySelectorAll<HTMLInputElement>('[data-field]').forEach((input) => {
      input.addEventListener('input', () => {
        const field = input.dataset.field as keyof WorkoutFormDraft;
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
      });
    });

    const metronomeToggle = this.bodyEl.querySelector<HTMLButtonElement>('[data-toggle="metronome"]');
    metronomeToggle?.addEventListener('click', () => {
      this.draft.metronomeEnabled = !this.draft.metronomeEnabled;
      metronomeToggle.classList.toggle('is-on', this.draft.metronomeEnabled);
      metronomeToggle.setAttribute('aria-pressed', String(this.draft.metronomeEnabled));
    });

    const muteToggle = this.bodyEl.querySelector<HTMLButtonElement>('[data-toggle="muteTrack"]');
    muteToggle?.addEventListener('click', () => {
      this.draft.muteSelectedTrack = !this.draft.muteSelectedTrack;
      muteToggle.classList.toggle('is-on', this.draft.muteSelectedTrack);
      muteToggle.setAttribute('aria-pressed', String(this.draft.muteSelectedTrack));
    });

    this.bodyEl.querySelector('[data-action="save-workout"]')?.addEventListener('click', () => {
      const clean = this.sanitizeDraft();
      this.draft = { ...clean, editingId: null };
      this.callbacks.onSaveWorkout(clean);
    });

    this.bodyEl.querySelector('[data-action="start-workout"]')?.addEventListener('click', () => {
      const clean = this.sanitizeDraft();
      this.callbacks.onStartWorkout(clean);
      this.close();
    });

    this.bodyEl.querySelector('[data-action="cancel-edit"]')?.addEventListener('click', () => {
      this.draft = { ...this.draft, editingId: null };
      this.renderBody();
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-run-saved]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.runSaved;
        const w = this.state.savedWorkouts.find((x) => x.id === id);
        if (w) {
          this.callbacks.onStartSavedWorkout(w);
          this.close();
        }
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-edit-saved]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.editSaved;
        const w = this.state.savedWorkouts.find((x) => x.id === id);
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
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-del-saved]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delSaved;
        if (id) this.callbacks.onDeleteSavedWorkout(id);
      });
    });
  }
}
