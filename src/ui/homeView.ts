import type { TabMetadata, ThemeMode, WorkoutRecord } from '../types/models';
import type { BuiltInTabDefinition } from '../samples/builtInTabs';
import { escapeHtml, formatRelativeDate } from '../utils/formatters';

export type HomeTabSection = 'recents' | 'workouts';

export interface HomeViewCallbacks {
  onOpenFileRequest: () => void;
  onOpenTab: (tabId: string) => void;
  onRemoveRecent: (tabId: string) => void;
  onOpenBuiltIn: (sample: BuiltInTabDefinition) => void;
  onStartWorkout: (workout: WorkoutRecord) => void;
  onDeleteWorkout: (workoutId: string) => void;
  onToggleTheme: () => void;
  onOpenAbout: () => void;
  onExportBackup: () => void;
  onImportBackup: () => void;
}

export interface HomeViewData {
  recents: TabMetadata[];
  allTabs: Map<string, TabMetadata>;
  workouts: WorkoutRecord[];
  samples: BuiltInTabDefinition[];
  theme: ThemeMode;
}

export class HomeView {
  readonly element: HTMLElement;
  private readonly callbacks: HomeViewCallbacks;
  private activeSection: HomeTabSection = 'recents';
  private searchQuery = '';
  private data: HomeViewData = {
    recents: [],
    allTabs: new Map(),
    workouts: [],
    samples: [],
    theme: 'dark',
  };

  constructor(callbacks: HomeViewCallbacks) {
    this.callbacks = callbacks;
    this.element = document.createElement('div');
    this.element.className = 'home-view';
    this.render();
  }

  setData(data: HomeViewData): void {
    this.data = data;
    this.render();
  }

  setSection(section: HomeTabSection): void {
    this.activeSection = section;
    this.render();
  }

  private render(): void {
    const q = this.searchQuery.trim().toLowerCase();
    const filteredRecents = q
      ? this.data.recents.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.fileName.toLowerCase().includes(q)
      )
      : this.data.recents;

    const filteredWorkouts = q
      ? this.data.workouts.filter((w) => {
        const tab = this.data.allTabs.get(w.tabId);
        return (
          w.name.toLowerCase().includes(q) ||
          (tab?.title.toLowerCase().includes(q) ?? false) ||
          (tab?.artist.toLowerCase().includes(q) ?? false)
        );
      })
      : this.data.workouts;

    this.element.innerHTML = `
      <header class="home-header">
        <div class="home-brand">
          <img src="./favicon.svg" alt="Workout Tabs" />
          <div>
            <h1>Workout Tabs</h1>
            <span>Tocador de tablaturas com suporte a Workouts.</span>
          </div>
        </div>
        <div class="home-actions">
          <button type="button" class="btn-icon" data-action="open-about" title="Sobre o Workout Tabs" aria-label="Sobre o Workout Tabs">
            ⓘ
          </button>
          <button type="button" class="btn-icon" data-action="toggle-theme" title="Alternar tema (${this.data.theme === 'dark' ? 'Claro' : 'Escuro'})" aria-label="Alternar tema">
            ${this.data.theme === 'dark' ? '☀' : '☾'}
          </button>
          <button type="button" class="btn btn-primary" data-action="open-file" title="Abrir arquivo de tablatura do dispositivo">
            <span aria-hidden="true">＋</span>
            <span>Abrir Tablatura</span>
          </button>
        </div>
      </header>

      <main class="home-main">
        <div class="home-toolbar">
          <div class="home-tabs" role="tablist" aria-label="Biblioteca">
            <button
              type="button"
              role="tab"
              aria-selected="${this.activeSection === 'recents'}"
              class="home-tab-btn${this.activeSection === 'recents' ? ' is-active' : ''}"
              data-section="recents"
              title="Ver tablaturas abertas recentemente"
            >
              Recentes
              <span class="home-tab-count">${this.data.recents.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected="${this.activeSection === 'workouts'}"
              class="home-tab-btn${this.activeSection === 'workouts' ? ' is-active' : ''}"
              data-section="workouts"
              title="Ver workouts salvos"
            >
              Workouts
              <span class="home-tab-count">${this.data.workouts.length}</span>
            </button>
          </div>

          <div class="home-search">
            <span class="home-search-icon" aria-hidden="true">⌕</span>
            <input
              type="search"
              class="input"
              placeholder="${this.activeSection === 'recents' ? 'Buscar música, artista ou arquivo...' : 'Buscar workout ou música...'}"
              value="${escapeHtml(this.searchQuery)}"
              data-role="search"
              aria-label="Buscar"
            />
          </div>
        </div>

        ${this.activeSection === 'recents'
        ? this.renderRecents(filteredRecents, q)
        : this.renderWorkouts(filteredWorkouts, q)
      }

        <section class="samples-section">
          <h2>Exemplos</h2>
          <div class="card-grid">
            ${this.data.samples
        .map(
          (sample, idx) => `
                <article class="tab-card">
                  <div class="tab-card-header">
                    <div>
                      <h3 class="card-title">${escapeHtml(sample.title)}</h3>
                      <p class="card-subtitle">${escapeHtml(sample.artist)}</p>
                    </div>
                    <span class="badge badge-accent">Exemplo</span>
                  </div>
                  <div class="card-meta">
                    <span class="badge">${sample.tracks.length} ${sample.tracks.length === 1 ? 'trilha' : 'trilhas'}</span>
                    <span class="badge">${sample.barCount} compassos</span>
                    <span class="badge">AlphaTex</span>
                  </div>
                  <div class="card-footer">
                    <span class="card-time">${sample.tracks.map((t) => escapeHtml(t.name)).join(' · ')}</span>
                    <button type="button" class="btn btn-secondary btn-sm" data-open-sample="${idx}" title="Abrir exercício">
                      Abrir
                    </button>
                  </div>
                </article>
              `
        )
        .join('')}
          </div>
        </section>

        <p class="home-drop-hint">
          Formatos suportados: .gp, .gp3, .gp4, .gp5, .gpx, .gtp, .xml, .musicxml, .mxl, .cap, .tex — arraste um arquivo para qualquer lugar da janela.
        </p>
      </main>
    `;

    this.bindEvents();
  }

  private renderRecents(items: TabMetadata[], query: string): string {
    if (items.length === 0) {
      return `
        <div class="empty-state">
          <h3>${query ? 'Nenhuma tablatura encontrada' : 'Sua lista de recentes está vazia'}</h3>
          <p>
            ${query
          ? 'Tente outro termo de busca ou limpe o campo acima.'
          : 'Abra um arquivo Guitar Pro / MusicXML / AlphaTex ou experimente os exemplos embutidos logo abaixo.'
        }
          </p>
          ${!query
          ? `<button type="button" class="btn btn-primary" data-action="open-file" title="Abrir arquivo de tablatura do dispositivo">Abrir Tablatura</button>`
          : ''
        }
        </div>
      `;
    }

    return `
      <div class="card-grid">
        ${items
        .map((tab) => {
          const workoutCount = this.data.workouts.filter((w) => w.tabId === tab.id).length;
          return `
              <article class="tab-card">
                <div class="tab-card-header">
                  <div>
                    <h3 class="card-title">${escapeHtml(tab.title || tab.fileName)}</h3>
                    <p class="card-subtitle">${escapeHtml(tab.artist || tab.fileName)}</p>
                  </div>
                  <button
                    type="button"
                    class="btn-icon"
                    data-remove-tab="${escapeHtml(tab.id)}"
                    title="Remover dos recentes"
                    aria-label="Remover ${escapeHtml(tab.title)} dos recentes"
                  >
                    ✕
                  </button>
                </div>
                <div class="card-meta">
                  <span class="badge">${tab.tracks.length} ${tab.tracks.length === 1 ? 'trilha' : 'trilhas'}</span>
                  <span class="badge">${tab.barCount} compassos</span>
                  ${workoutCount > 0
              ? `<span class="badge badge-accent">${workoutCount} ${workoutCount === 1 ? 'workout' : 'workouts'}</span>`
              : ''
            }
                </div>
                <div class="card-footer">
                  <span class="card-time">Aberto: ${formatRelativeDate(tab.lastOpenedAt)}</span>
                  <button type="button" class="btn btn-primary btn-sm" data-open-tab="${escapeHtml(tab.id)}" title="Abrir esta tablatura no player">
                    Abrir
                  </button>
                </div>
              </article>
            `;
        })
        .join('')}
      </div>
    `;
  }

  private renderWorkouts(items: WorkoutRecord[], query: string): string {
    const backupButtons = `
      <div class="workouts-backup-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-action="export-backup" title="Exportar um arquivo JSON de backup com todos os workouts salvos e suas tablaturas vinculadas para transferir entre dispositivos">
          <span aria-hidden="true">↗</span>
          <span>Exportar</span>
        </button>
        <button type="button" class="btn btn-secondary btn-sm" data-action="import-backup" title="Importar um arquivo JSON de backup para restaurar workouts e suas tablaturas vinculadas neste dispositivo">
          <span aria-hidden="true">↙</span>
          <span>Importar</span>
        </button>
      </div>
    `;

    if (items.length === 0) {
      return `
        <div class="empty-state">
          <h3>${query ? 'Nenhum workout encontrado' : 'Nenhum workout salvo ainda'}</h3>
          <p>
            ${query
          ? 'Tente outro termo de busca.'
          : 'Abra uma tablatura, clique em "Loop / Workout" e salve um treino progressivo entre dois compassos.'
        }
          </p>
          ${!query ? backupButtons : ''}
        </div>
      `;
    }

    return `
      <div class="workouts-section-content">
        <div class="workouts-actions-bar">
          ${backupButtons}
        </div>
        <div class="card-grid">
          ${items
          .map((w) => {
            const tab = this.data.allTabs.get(w.tabId);
            const trackName = tab?.tracks[w.trackIndex]?.name ?? `Trilha ${w.trackIndex + 1}`;
            return `
                <article class="workout-card">
                  <div class="workout-card-header">
                    <div>
                      <h3 class="card-title">${escapeHtml(w.name)}</h3>
                      <p class="card-subtitle">${escapeHtml(tab?.title ?? 'Tablatura')} · ${escapeHtml(trackName)}</p>
                    </div>
                    <button
                      type="button"
                      class="btn-icon"
                      data-delete-workout="${escapeHtml(w.id)}"
                      title="Excluir workout"
                      aria-label="Excluir workout ${escapeHtml(w.name)}"
                    >
                      🗑
                    </button>
                  </div>
                  <div class="card-meta">
                    <span class="badge">Comp. ${w.startBar}–${w.endBar}</span>
                    <span class="badge badge-accent">${w.startSpeed}% → ${w.targetSpeed}% (+${w.stepPercent}% / ${w.repeatsPerStep}x)</span>
                  </div>
                  <div class="card-footer">
                    <span class="card-time">Último treino: ${formatRelativeDate(w.lastPracticedAt)}</span>
                    <button type="button" class="btn btn-primary btn-sm" data-start-workout="${escapeHtml(w.id)}" title="Abrir a música e iniciar este workout">
                      ▶ Treinar
                    </button>
                  </div>
                </article>
              `;
          })
          .join('')}
        </div>
      </div>
    `;
  }

  private bindEvents(): void {
    this.element.querySelectorAll('[data-action="open-file"]').forEach((btn) => {
      btn.addEventListener('click', () => this.callbacks.onOpenFileRequest());
    });
    this.element.querySelector('[data-action="toggle-theme"]')?.addEventListener('click', () => {
      this.callbacks.onToggleTheme();
    });
    this.element.querySelector('[data-action="open-about"]')?.addEventListener('click', () => {
      this.callbacks.onOpenAbout();
    });
    this.element.querySelector('[data-action="export-backup"]')?.addEventListener('click', () => {
      this.callbacks.onExportBackup();
    });
    this.element.querySelector('[data-action="import-backup"]')?.addEventListener('click', () => {
      this.callbacks.onImportBackup();
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-section]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const section = btn.dataset.section as HomeTabSection;
        if (section && section !== this.activeSection) {
          this.activeSection = section;
          this.render();
        }
      });
    });

    const searchInput = this.element.querySelector<HTMLInputElement>('[data-role="search"]');
    searchInput?.addEventListener('input', () => {
      const caret = searchInput.selectionStart;
      this.searchQuery = searchInput.value;
      this.render();
      const restored = this.element.querySelector<HTMLInputElement>('[data-role="search"]');
      if (restored) {
        restored.focus();
        if (caret !== null) restored.setSelectionRange(caret, caret);
      }
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-open-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.openTab;
        if (id) this.callbacks.onOpenTab(id);
      });
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-remove-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.removeTab;
        if (id) this.callbacks.onRemoveRecent(id);
      });
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-open-sample]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.openSample);
        const sample = this.data.samples[idx];
        if (sample) this.callbacks.onOpenBuiltIn(sample);
      });
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-start-workout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.startWorkout;
        const workout = this.data.workouts.find((w) => w.id === id);
        if (workout) this.callbacks.onStartWorkout(workout);
      });
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-delete-workout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.deleteWorkout;
        if (id) this.callbacks.onDeleteWorkout(id);
      });
    });
  }
}
