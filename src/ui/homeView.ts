import type { LibraryFolderRecord, TabMetadata, ThemeMode, WorkoutRecord } from '../types/models';
import type { BuiltInTabDefinition } from '../samples/builtInTabs';
import { escapeHtml, formatRelativeDate } from '../utils/formatters';
import { setElementTooltip } from '../utils/tooltips';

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
  onAddLibraryFolder: () => void;
  onRemoveLibraryFolder: (folderId: string) => void;
}

export interface HomeViewData {
  recents: TabMetadata[];
  allTabs: Map<string, TabMetadata>;
  workouts: WorkoutRecord[];
  samples: BuiltInTabDefinition[];
  libraryFolders: LibraryFolderRecord[];
  supportsFolders: boolean;
  theme: ThemeMode;
}

export class HomeView {
  readonly element: HTMLElement;
  private readonly callbacks: HomeViewCallbacks;
  private readonly themeBtnEl: HTMLButtonElement;
  private readonly recentsTabBtnEl: HTMLButtonElement;
  private readonly workoutsTabBtnEl: HTMLButtonElement;
  private readonly recentsCountEl: HTMLSpanElement;
  private readonly workoutsCountEl: HTMLSpanElement;
  private readonly searchInputEl: HTMLInputElement;
  private readonly listContainerEl: HTMLDivElement;
  private readonly foldersSectionEl: HTMLElement;
  private readonly foldersChipsEl: HTMLDivElement;
  private readonly samplesGridEl: HTMLDivElement;

  private activeSection: HomeTabSection = 'recents';
  private searchQuery = '';
  private searchRafId: number | null = null;
  private renderedSamplesRef: BuiltInTabDefinition[] | null = null;
  private data: HomeViewData = {
    recents: [],
    allTabs: new Map(),
    workouts: [],
    samples: [],
    libraryFolders: [],
    supportsFolders: false,
    theme: 'dark',
  };

  constructor(callbacks: HomeViewCallbacks) {
    this.callbacks = callbacks;
    this.element = document.createElement('div');
    this.element.className = 'home-view';
    this.element.innerHTML = `
      <header class="home-header">
        <div class="home-brand">
          <img src="./favicon.svg" alt="Workout Tabs" />
          <div>
            <h1>Workout Tabs</h1>
          </div>
        </div>
        <div class="home-actions">
          <button type="button" class="btn-icon" data-action="open-about" title="Sobre o Workout Tabs" aria-label="Sobre o Workout Tabs">
            ⓘ
          </button>
          <button type="button" class="btn-icon" data-action="toggle-theme" title="Alternar tema (Claro)" aria-label="Alternar tema">
            ☀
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
              aria-selected="true"
              class="home-tab-btn is-active"
              data-section="recents"
              title="Ver tablaturas abertas recentemente"
            >
              Recentes
              <span class="home-tab-count" data-role="recents-count">0</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected="false"
              class="home-tab-btn"
              data-section="workouts"
              title="Ver workouts salvos"
            >
              Workouts
              <span class="home-tab-count" data-role="workouts-count">0</span>
            </button>
          </div>

          <div class="home-search">
            <span class="home-search-icon" aria-hidden="true">⌕</span>
            <input
              type="search"
              class="input"
              placeholder="Buscar música, artista ou arquivo..."
              data-role="search"
              aria-label="Buscar"
            />
          </div>
        </div>

        <div data-role="home-list"></div>

        <section class="library-folders-section hidden" data-role="folders-section">
          <h2>Pastas de Backing Tracks (.mp3)</h2>
          <div class="library-folders-card">
            <div class="library-folders-header">
              <p class="library-folders-hint">Vincule pastas locais para detectar automaticamente arquivos <code>.mp3</code> com o mesmo nome das tablaturas.</p>
              <button type="button" class="btn btn-secondary btn-sm" data-action="add-folder" title="Vincular uma pasta local para localizar arquivos .mp3 automaticamente">
                📁 Vincular pasta
              </button>
            </div>
            <div class="library-folders-chips" data-role="folders-chips"></div>
          </div>
        </section>

        <section class="samples-section">
          <h2>Exemplos</h2>
          <div class="card-grid" data-role="samples-grid"></div>
        </section>

        <p class="home-drop-hint">
          Formatos suportados: .gp, .gp3, .gp4, .gp5, .gpx, .gtp, .xml, .musicxml, .mxl, .cap, .tex — arraste tablaturas (com .mp3 opcional ou uma pasta) para qualquer lugar da janela.
        </p>
      </main>
    `;

    this.themeBtnEl = this.element.querySelector('[data-action="toggle-theme"]')!;
    this.recentsTabBtnEl = this.element.querySelector('[data-section="recents"]')!;
    this.workoutsTabBtnEl = this.element.querySelector('[data-section="workouts"]')!;
    this.recentsCountEl = this.element.querySelector('[data-role="recents-count"]')!;
    this.workoutsCountEl = this.element.querySelector('[data-role="workouts-count"]')!;
    this.searchInputEl = this.element.querySelector('[data-role="search"]')!;
    this.listContainerEl = this.element.querySelector('[data-role="home-list"]')!;
    this.foldersSectionEl = this.element.querySelector('[data-role="folders-section"]')!;
    this.foldersChipsEl = this.element.querySelector('[data-role="folders-chips"]')!;
    this.samplesGridEl = this.element.querySelector('[data-role="samples-grid"]')!;

    this.element.addEventListener('click', this.handleClick);
    this.searchInputEl.addEventListener('input', this.handleSearchInput);
  }

  destroy(): void {
    if (this.searchRafId !== null) {
      window.cancelAnimationFrame(this.searchRafId);
      this.searchRafId = null;
    }
    this.element.removeEventListener('click', this.handleClick);
    this.searchInputEl.removeEventListener('input', this.handleSearchInput);
  }

  private readonly handleSearchInput = (): void => {
    this.searchQuery = this.searchInputEl.value;
    if (this.searchRafId !== null) {
      window.cancelAnimationFrame(this.searchRafId);
      this.searchRafId = null;
    }
    if (this.searchQuery === '') {
      this.renderList();
      return;
    }
    this.searchRafId = window.requestAnimationFrame(() => {
      this.searchRafId = null;
      this.renderList();
    });
  };

  setData(data: HomeViewData): void {
    this.data = data;
    this.syncChrome();
    this.renderList();
    this.renderFolders();
    if (this.renderedSamplesRef !== data.samples) {
      this.renderedSamplesRef = data.samples;
      this.renderSamples();
    }
  }

  private renderFolders(): void {
    this.foldersSectionEl.classList.toggle('hidden', !this.data.supportsFolders);
    if (!this.data.supportsFolders) return;

    if (this.data.libraryFolders.length === 0) {
      this.foldersChipsEl.innerHTML = `<span class="library-folders-empty">Nenhuma pasta vinculada ainda.</span>`;
      return;
    }

    this.foldersChipsEl.innerHTML = this.data.libraryFolders
      .map(
        (folder) => `
          <span class="folder-chip">
            <span aria-hidden="true">📁</span>
            <span>${escapeHtml(folder.name)}</span>
            <button type="button" class="folder-chip-remove" data-remove-folder="${escapeHtml(folder.id)}" title="Desvincular pasta ${escapeHtml(folder.name)}" aria-label="Desvincular pasta ${escapeHtml(folder.name)}">✕</button>
          </span>
        `
      )
      .join('');
  }

  private syncChrome(): void {
    const isDark = this.data.theme === 'dark';
    this.themeBtnEl.textContent = isDark ? '☀' : '☾';
    setElementTooltip(this.themeBtnEl, `Alternar tema (${isDark ? 'Claro' : 'Escuro'})`);

    const isRecents = this.activeSection === 'recents';
    this.recentsTabBtnEl.classList.toggle('is-active', isRecents);
    this.recentsTabBtnEl.setAttribute('aria-selected', String(isRecents));
    this.workoutsTabBtnEl.classList.toggle('is-active', !isRecents);
    this.workoutsTabBtnEl.setAttribute('aria-selected', String(!isRecents));

    this.recentsCountEl.textContent = String(this.data.recents.length);
    this.workoutsCountEl.textContent = String(this.data.workouts.length);
    this.searchInputEl.placeholder = isRecents
      ? 'Buscar música, artista ou arquivo...'
      : 'Buscar workout ou música...';
  }

  private renderSamples(): void {
    this.samplesGridEl.innerHTML = this.data.samples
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
      .join('');
  }

  private renderList(): void {
    const q = this.searchQuery.trim().toLowerCase();

    if (this.activeSection === 'recents') {
      const filteredRecents = q
        ? this.data.recents.filter(
            (t) =>
              t.title.toLowerCase().includes(q) ||
              t.artist.toLowerCase().includes(q) ||
              t.fileName.toLowerCase().includes(q)
          )
        : this.data.recents;
      this.listContainerEl.innerHTML = this.renderRecents(filteredRecents, q);
      return;
    }

    const filteredWorkouts = q
      ? this.data.workouts.filter((w) => {
          const tab = this.data.allTabs.get(w.tabId);
          return (
            w.name.toLowerCase().includes(q) ||
            (tab?.title.toLowerCase().includes(q) ?? false) ||
            (tab?.artist.toLowerCase().includes(q) ?? false) ||
            (tab?.fileName.toLowerCase().includes(q) ?? false)
          );
        })
      : this.data.workouts;
    this.listContainerEl.innerHTML = this.renderWorkouts(filteredWorkouts, q);
  }

  private renderRecents(items: TabMetadata[], query: string): string {
    if (items.length === 0) {
      return `
        <div class="empty-state">
          <h3>${query ? 'Nenhuma tablatura encontrada' : 'Sua lista de recentes está vazia'}</h3>
          <p>
            ${query
              ? 'Tente outro termo de busca ou limpe o campo acima.'
              : 'Abra um arquivo Guitar Pro / MusicXML / AlphaTex ou experimente os exemplos embutidos.'}
          </p>
          ${!query
            ? `<button type="button" class="btn btn-primary" data-action="open-file" title="Abrir arquivo de tablatura do dispositivo">Abrir Tablatura</button>`
            : ''}
        </div>
      `;
    }

    const workoutCounts = new Map<string, number>();
    for (const w of this.data.workouts) {
      workoutCounts.set(w.tabId, (workoutCounts.get(w.tabId) ?? 0) + 1);
    }

    return `
      <div class="card-grid">
        ${items
          .map((tab) => {
            const workoutCount = workoutCounts.get(tab.id) ?? 0;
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
                  ${tab.backingTrack
                    ? `<span class="badge" title="Backing track: ${escapeHtml(tab.backingTrack.fileName)}">🎵 Áudio</span>`
                    : ''}
                  ${workoutCount > 0
                    ? `<span class="badge badge-accent">${workoutCount} ${workoutCount === 1 ? 'workout' : 'workouts'}</span>`
                    : ''}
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
              : 'Abra uma tablatura, clique em "Loop / Workout" e salve um treino progressivo entre dois compassos.'}
          </p>
          ${!query ? backupButtons : ''}
        </div>
      `;
    }

    return `
      <div class="workouts-section-content">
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
        <div class="workouts-actions-bar">
          ${backupButtons}
        </div>
      </div>
    `;
  }

  private readonly handleClick = (e: MouseEvent): void => {
    const btn = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('button') : null;
    if (!btn) return;
    const d = btn.dataset;

    if (d.section === 'recents' || d.section === 'workouts') {
      if (d.section !== this.activeSection) {
        this.activeSection = d.section;
        this.syncChrome();
        this.renderList();
      }
      return;
    }

    if (d.openTab) return this.callbacks.onOpenTab(d.openTab);
    if (d.removeTab) return this.callbacks.onRemoveRecent(d.removeTab);
    if (d.openSample !== undefined) {
      const sample = this.data.samples[Number(d.openSample)];
      if (sample) this.callbacks.onOpenBuiltIn(sample);
      return;
    }
    if (d.startWorkout) {
      const workout = this.data.workouts.find((w) => w.id === d.startWorkout);
      if (workout) this.callbacks.onStartWorkout(workout);
      return;
    }
    if (d.deleteWorkout) return this.callbacks.onDeleteWorkout(d.deleteWorkout);
    if (d.removeFolder) return this.callbacks.onRemoveLibraryFolder(d.removeFolder);

    switch (d.action) {
      case 'open-file':
        this.callbacks.onOpenFileRequest();
        break;
      case 'toggle-theme':
        this.callbacks.onToggleTheme();
        break;
      case 'open-about':
        this.callbacks.onOpenAbout();
        break;
      case 'export-backup':
        this.callbacks.onExportBackup();
        break;
      case 'import-backup':
        this.callbacks.onImportBackup();
        break;
      case 'add-folder':
        this.callbacks.onAddLibraryFolder();
        break;
    }
  };
}
