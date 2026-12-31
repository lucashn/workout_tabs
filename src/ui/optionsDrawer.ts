import type {
  DevicePreferences,
  FretboardLabelMode,
  NotationProfile,
  PlayerLayoutMode,
  ThemeMode,
  TrackMixerState,
} from '../types/models';
import { escapeHtml } from '../utils/formatters';

export interface OptionsDrawerState {
  notationProfile: NotationProfile;
  layoutMode: PlayerLayoutMode;
  chordDiagrams: boolean;
  lyrics: boolean;
  transposeSemitones: number;
  metronomeEnabled: boolean;
  countInEnabled: boolean;
  customSoundFontName: string | null;
  tracks: TrackMixerState[];
  preferences: DevicePreferences;
}

export interface OptionsDrawerCallbacks {
  onClose: () => void;
  onNotationProfileChange: (profile: NotationProfile) => void;
  onLayoutModeChange: (mode: PlayerLayoutMode) => void;
  onChordDiagramsChange: (enabled: boolean) => void;
  onLyricsChange: (enabled: boolean) => void;
  onTransposeChange: (semitones: number) => void;
  onTrackVolumeChange: (trackIndex: number, volume: number) => void;
  onTrackMuteToggle: (trackIndex: number) => void;
  onTrackSoloToggle: (trackIndex: number) => void;
  onMasterVolumeChange: (volume: number) => void;
  onMetronomeChange: (enabled: boolean) => void;
  onCountInChange: (enabled: boolean) => void;
  onImportSoundFont: () => void;
  onResetSoundFont: () => void;
  onFretboardVisibleChange: (visible: boolean) => void;
  onFretboardLabelModeChange: (mode: FretboardLabelMode) => void;
  onFretboardLeftHandedChange: (leftHanded: boolean) => void;
  onThemeChange: (theme: ThemeMode) => void;
  onExportBackup: () => void;
  onImportBackup: () => void;
}

export class OptionsDrawer {
  readonly element: HTMLElement;
  private readonly panelEl: HTMLElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly callbacks: OptionsDrawerCallbacks;
  private state: OptionsDrawerState;
  private isOpen = false;

  constructor(initialState: OptionsDrawerState, callbacks: OptionsDrawerCallbacks) {
    this.state = initialState;
    this.callbacks = callbacks;

    this.element = document.createElement('div');
    this.element.className = 'overlay-backdrop hidden';
    this.element.innerHTML = `
      <aside class="drawer-panel" role="dialog" aria-modal="true" aria-label="Opções do Player">
        <div class="panel-header">
          <h2>Opções</h2>
          <button type="button" class="btn-icon" data-action="close" title="Fechar opções" aria-label="Fechar opções">✕</button>
        </div>
        <div class="panel-body"></div>
      </aside>
    `;

    this.panelEl = this.element.querySelector('.drawer-panel')!;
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

  open(state: OptionsDrawerState): void {
    this.state = state;
    this.isOpen = true;
    this.element.classList.remove('hidden');
    this.panelEl.classList.remove('is-opening');
    // Force reflow so opening animation triggers cleanly only when opening
    void this.panelEl.offsetWidth;
    this.panelEl.classList.add('is-opening');
    this.renderBody();
    this.bodyEl.scrollTop = 0;
  }

  update(state: OptionsDrawerState): void {
    this.state = state;
    if (this.isOpen) {
      const prevScroll = this.bodyEl.scrollTop;
      this.renderBody();
      this.bodyEl.scrollTop = prevScroll;
    }
  }

  close(): void {
    this.isOpen = false;
    this.panelEl.classList.remove('is-opening');
    this.element.classList.add('hidden');
    this.callbacks.onClose();
  }

  getIsOpen(): boolean {
    return this.isOpen;
  }

  private renderBody(): void {
    const s = this.state;
    const p = s.preferences;

    this.bodyEl.innerHTML = `
      <section class="drawer-section">
        <h3>Notação &amp; Layout</h3>
        <div class="segmented" role="group" aria-label="Perfil de notação">
          <button type="button" data-notation="tab" class="${s.notationProfile === 'tab' ? 'is-active' : ''}" title="Exibir somente a tablatura">Só Tab</button>
          <button type="button" data-notation="scoretab" class="${s.notationProfile === 'scoretab' ? 'is-active' : ''}" title="Exibir partitura e tablatura">Part. + Tab</button>
          <button type="button" data-notation="score" class="${s.notationProfile === 'score' ? 'is-active' : ''}" title="Exibir somente a partitura">Só Part.</button>
        </div>
        <div class="segmented" role="group" aria-label="Layout da tablatura">
          <button type="button" data-layout="horizontal" class="${s.layoutMode === 'horizontal' ? 'is-active' : ''}" title="Rolagem horizontal contínua">Horizontal</button>
          <button type="button" data-layout="page" class="${s.layoutMode === 'page' ? 'is-active' : ''}" title="Layout em página com rolagem vertical">Página (Vertical)</button>
        </div>
        <div class="setting-row">
          <span class="setting-label">Diagramas de acordes</span>
          <button type="button" class="toggle${s.chordDiagrams ? ' is-on' : ''}" data-toggle="chords" title="Mostrar ou ocultar diagramas de acordes" aria-pressed="${s.chordDiagrams}" aria-label="Alternar diagramas de acordes"></button>
        </div>
        <div class="setting-row">
          <span class="setting-label">Letras</span>
          <button type="button" class="toggle${s.lyrics ? ' is-on' : ''}" data-toggle="lyrics" title="Mostrar ou ocultar letras da música" aria-pressed="${s.lyrics}" aria-label="Alternar letras"></button>
        </div>
        <div class="setting-row">
          <span class="setting-label">Transposição (semitons)</span>
          <div class="stepper">
            <button type="button" data-transpose="-1" title="Transpor 1 semitom abaixo" aria-label="Diminuir semitom">−</button>
            <span class="stepper-val">${s.transposeSemitones > 0 ? `+${s.transposeSemitones}` : s.transposeSemitones}</span>
            <button type="button" data-transpose="1" title="Transpor 1 semitom acima" aria-label="Aumentar semitom">+</button>
          </div>
        </div>
      </section>

      <section class="drawer-section">
        <h3>Mixer &amp; Áudio</h3>
        <div class="mixer-row">
          <div class="mixer-row-top">
            <span class="mixer-track-name">Volume geral (Boost)</span>
            <span class="badge badge-accent" data-role="master-vol-label">${Math.round(p.masterVolume * 100)}%</span>
          </div>
          <input
            type="range"
            class="mixer-slider"
            min="0"
            max="3"
            step="0.1"
            value="${p.masterVolume}"
            data-role="master-volume"
            title="Ajustar volume geral (0% a 300%)"
            aria-label="Volume geral"
          />
        </div>
        <div class="setting-row">
          <span class="setting-label">Metrônomo</span>
          <button type="button" class="toggle${s.metronomeEnabled ? ' is-on' : ''}" data-toggle="metronome" title="Ativar ou desativar metrônomo" aria-pressed="${s.metronomeEnabled}" aria-label="Alternar metrônomo"></button>
        </div>
        <div class="setting-row">
          <span class="setting-label">
            Count-in (contagem inicial)
            <span class="setting-hint">1 compasso antes de iniciar</span>
          </span>
          <button type="button" class="toggle${s.countInEnabled ? ' is-on' : ''}" data-toggle="countin" title="Ativar ou desativar contagem inicial de 1 compasso" aria-pressed="${s.countInEnabled}" aria-label="Alternar count-in"></button>
        </div>
        ${
          s.tracks.length > 0
            ? `<div class="mixer-list">
                ${s.tracks
                  .map(
                    (track) => `
                    <div class="mixer-row">
                      <div class="mixer-row-top">
                        <span class="mixer-track-name" title="${escapeHtml(track.name)}">${escapeHtml(track.name)}</span>
                        <div class="mixer-buttons">
                          <button type="button" class="mixer-ms-btn${track.mute ? ' is-mute' : ''}" data-mute="${track.index}" title="${track.mute ? 'Desmutar trilha' : 'Mutar trilha'}">M</button>
                          <button type="button" class="mixer-ms-btn${track.solo ? ' is-solo' : ''}" data-solo="${track.index}" title="${track.solo ? 'Desativar solo desta trilha' : 'Solar apenas esta trilha'}">S</button>
                        </div>
                      </div>
                      <input
                        type="range"
                        class="mixer-slider"
                        min="0"
                        max="1"
                        step="0.05"
                        value="${track.volume}"
                        data-volume="${track.index}"
                        aria-label="Volume de ${escapeHtml(track.name)}"
                      />
                    </div>
                  `
                  )
                  .join('')}
              </div>`
            : `<p class="setting-hint">Abra uma música para controlar o mixer por trilha.</p>`
        }
        <div class="soundfont-box">
          <div>
            <strong>SoundFont atual:</strong>
            ${s.customSoundFontName ? escapeHtml(s.customSoundFontName) : 'sonivox.sf2 (padrão offline)'}
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" data-action="import-sf" title="Importar arquivo SoundFont (.sf2 ou .sf3) do dispositivo">Importar .sf2 / .sf3</button>
            ${
              s.customSoundFontName
                ? `<button type="button" class="btn btn-ghost btn-sm" data-action="reset-sf" title="Voltar a usar o SoundFont padrão sonivox.sf2">Restaurar padrão</button>`
                : ''
            }
          </div>
        </div>
      </section>

      <section class="drawer-section">
        <h3>Braço (Fretboard)</h3>
        <div class="setting-row">
          <span class="setting-label">Mostrar painel do braço</span>
          <button type="button" class="toggle${p.fretboardVisible ? ' is-on' : ''}" data-toggle="fretboard" title="Mostrar ou ocultar o braço do instrumento" aria-pressed="${p.fretboardVisible}" aria-label="Alternar braço"></button>
        </div>
        <div class="segmented" role="group" aria-label="Rótulo nas bolinhas">
          <button type="button" data-label-mode="note" class="${p.fretboardLabelMode === 'note' ? 'is-active' : ''}" title="Exibir o nome da nota (ex.: C, G#) no braço">Nome da nota</button>
          <button type="button" data-label-mode="fret" class="${p.fretboardLabelMode === 'fret' ? 'is-active' : ''}" title="Exibir o número da casa no braço">Nº da casa</button>
        </div>
        <div class="setting-row">
          <span class="setting-label">Modo canhoto (espelhar)</span>
          <button type="button" class="toggle${p.fretboardLeftHanded ? ' is-on' : ''}" data-toggle="lefthanded" title="Espelhar o braço horizontalmente para canhotos" aria-pressed="${p.fretboardLeftHanded}" aria-label="Alternar modo canhoto"></button>
        </div>
      </section>

      <section class="drawer-section">
        <h3>Aparência &amp; Backup</h3>
        <div class="segmented" role="group" aria-label="Tema">
          <button type="button" data-theme-choice="dark" class="${p.theme === 'dark' ? 'is-active' : ''}" title="Usar tema escuro">Escuro</button>
          <button type="button" data-theme-choice="light" class="${p.theme === 'light' ? 'is-active' : ''}" title="Usar tema claro">Claro</button>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" data-action="export-backup" title="Exportar workouts e tablaturas vinculadas em JSON">Exportar backup</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="import-backup" title="Importar backup JSON de workouts e tablaturas">Importar backup</button>
        </div>
      </section>
    `;

    this.bindBodyEvents();
  }

  private bindBodyEvents(): void {
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-notation]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const profile = btn.dataset.notation as NotationProfile;
        if (profile) this.callbacks.onNotationProfileChange(profile);
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-layout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.layout as PlayerLayoutMode;
        if (mode) this.callbacks.onLayoutModeChange(mode);
      });
    });

    this.bodyEl.querySelector('[data-toggle="chords"]')?.addEventListener('click', () => {
      this.callbacks.onChordDiagramsChange(!this.state.chordDiagrams);
    });
    this.bodyEl.querySelector('[data-toggle="lyrics"]')?.addEventListener('click', () => {
      this.callbacks.onLyricsChange(!this.state.lyrics);
    });
    this.bodyEl.querySelector('[data-toggle="metronome"]')?.addEventListener('click', () => {
      this.callbacks.onMetronomeChange(!this.state.metronomeEnabled);
    });
    this.bodyEl.querySelector('[data-toggle="countin"]')?.addEventListener('click', () => {
      this.callbacks.onCountInChange(!this.state.countInEnabled);
    });
    this.bodyEl.querySelector('[data-toggle="fretboard"]')?.addEventListener('click', () => {
      this.callbacks.onFretboardVisibleChange(!this.state.preferences.fretboardVisible);
    });
    this.bodyEl.querySelector('[data-toggle="lefthanded"]')?.addEventListener('click', () => {
      this.callbacks.onFretboardLeftHandedChange(!this.state.preferences.fretboardLeftHanded);
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-transpose]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.dataset.transpose);
        const next = Math.max(-12, Math.min(12, this.state.transposeSemitones + delta));
        this.callbacks.onTransposeChange(next);
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-mute]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onTrackMuteToggle(Number(btn.dataset.mute));
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-solo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onTrackSoloToggle(Number(btn.dataset.solo));
      });
    });

    const masterVolInput = this.bodyEl.querySelector<HTMLInputElement>('[data-role="master-volume"]');
    const masterVolLabel = this.bodyEl.querySelector<HTMLElement>('[data-role="master-vol-label"]');
    masterVolInput?.addEventListener('input', () => {
      const value = Number(masterVolInput.value);
      if (masterVolLabel) {
        masterVolLabel.textContent = `${Math.round(value * 100)}%`;
      }
      this.callbacks.onMasterVolumeChange(value);
    });

    this.bodyEl.querySelectorAll<HTMLInputElement>('[data-volume]').forEach((input) => {
      input.addEventListener('input', () => {
        this.callbacks.onTrackVolumeChange(Number(input.dataset.volume), Number(input.value));
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-label-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.labelMode as FretboardLabelMode;
        if (mode) this.callbacks.onFretboardLabelModeChange(mode);
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const theme = btn.dataset.themeChoice as ThemeMode;
        if (theme) this.callbacks.onThemeChange(theme);
      });
    });

    this.bodyEl.querySelector('[data-action="import-sf"]')?.addEventListener('click', () => {
      this.callbacks.onImportSoundFont();
    });
    this.bodyEl.querySelector('[data-action="reset-sf"]')?.addEventListener('click', () => {
      this.callbacks.onResetSoundFont();
    });
    this.bodyEl.querySelector('[data-action="export-backup"]')?.addEventListener('click', () => {
      this.callbacks.onExportBackup();
    });
    this.bodyEl.querySelector('[data-action="import-backup"]')?.addEventListener('click', () => {
      this.callbacks.onImportBackup();
    });
  }
}
