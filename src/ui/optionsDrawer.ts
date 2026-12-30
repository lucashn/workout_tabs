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
  private readonly callbacks: OptionsDrawerCallbacks;
  private state: OptionsDrawerState;
  private isOpen = false;

  constructor(initialState: OptionsDrawerState, callbacks: OptionsDrawerCallbacks) {
    this.state = initialState;
    this.callbacks = callbacks;
    this.element = document.createElement('div');
    this.element.className = 'overlay-backdrop hidden';
    this.element.addEventListener('click', (e) => {
      if (e.target === this.element) {
        this.close();
      }
    });
  }

  open(state: OptionsDrawerState): void {
    this.state = state;
    this.isOpen = true;
    this.element.classList.remove('hidden');
    this.render();
  }

  update(state: OptionsDrawerState): void {
    this.state = state;
    if (this.isOpen) {
      this.render();
    }
  }

  close(): void {
    this.isOpen = false;
    this.element.classList.add('hidden');
    this.callbacks.onClose();
  }

  getIsOpen(): boolean {
    return this.isOpen;
  }

  private render(): void {
    const s = this.state;
    const p = s.preferences;

    this.element.innerHTML = `
      <aside class="drawer-panel" role="dialog" aria-modal="true" aria-label="Opções do Player">
        <div class="panel-header">
          <h2>Opções</h2>
          <button type="button" class="btn-icon" data-action="close" aria-label="Fechar opções">✕</button>
        </div>

        <div class="panel-body">
          <section class="drawer-section">
            <h3>Notação &amp; Layout</h3>
            <div class="segmented" role="group" aria-label="Perfil de notação">
              <button type="button" data-notation="tab" class="${s.notationProfile === 'tab' ? 'is-active' : ''}">Só Tab</button>
              <button type="button" data-notation="scoretab" class="${s.notationProfile === 'scoretab' ? 'is-active' : ''}">Part. + Tab</button>
              <button type="button" data-notation="score" class="${s.notationProfile === 'score' ? 'is-active' : ''}">Só Part.</button>
            </div>
            <div class="segmented" role="group" aria-label="Layout da tablatura">
              <button type="button" data-layout="horizontal" class="${s.layoutMode === 'horizontal' ? 'is-active' : ''}">Horizontal</button>
              <button type="button" data-layout="page" class="${s.layoutMode === 'page' ? 'is-active' : ''}">Página (Vertical)</button>
            </div>
            <div class="setting-row">
              <span class="setting-label">Diagramas de acordes</span>
              <button type="button" class="toggle${s.chordDiagrams ? ' is-on' : ''}" data-toggle="chords" aria-pressed="${s.chordDiagrams}" aria-label="Alternar diagramas de acordes"></button>
            </div>
            <div class="setting-row">
              <span class="setting-label">Letras</span>
              <button type="button" class="toggle${s.lyrics ? ' is-on' : ''}" data-toggle="lyrics" aria-pressed="${s.lyrics}" aria-label="Alternar letras"></button>
            </div>
            <div class="setting-row">
              <span class="setting-label">Transposição (semitons)</span>
              <div class="stepper">
                <button type="button" data-transpose="-1" aria-label="Diminuir semitom">−</button>
                <span class="stepper-val">${s.transposeSemitones > 0 ? `+${s.transposeSemitones}` : s.transposeSemitones}</span>
                <button type="button" data-transpose="1" aria-label="Aumentar semitom">+</button>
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
                aria-label="Volume geral"
              />
            </div>
            <div class="setting-row">
              <span class="setting-label">Metrônomo</span>
              <button type="button" class="toggle${s.metronomeEnabled ? ' is-on' : ''}" data-toggle="metronome" aria-pressed="${s.metronomeEnabled}" aria-label="Alternar metrônomo"></button>
            </div>
            <div class="setting-row">
              <span class="setting-label">
                Count-in (contagem inicial)
                <span class="setting-hint">1 compasso antes de iniciar</span>
              </span>
              <button type="button" class="toggle${s.countInEnabled ? ' is-on' : ''}" data-toggle="countin" aria-pressed="${s.countInEnabled}" aria-label="Alternar count-in"></button>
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
                              <button type="button" class="mixer-ms-btn${track.mute ? ' is-mute' : ''}" data-mute="${track.index}" title="Mutar trilha">M</button>
                              <button type="button" class="mixer-ms-btn${track.solo ? ' is-solo' : ''}" data-solo="${track.index}" title="Solar trilha">S</button>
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
                <button type="button" class="btn btn-secondary btn-sm" data-action="import-sf">Importar .sf2 / .sf3</button>
                ${
                  s.customSoundFontName
                    ? `<button type="button" class="btn btn-ghost btn-sm" data-action="reset-sf">Restaurar padrão</button>`
                    : ''
                }
              </div>
            </div>
          </section>

          <section class="drawer-section">
            <h3>Braço (Fretboard)</h3>
            <div class="setting-row">
              <span class="setting-label">Mostrar painel do braço</span>
              <button type="button" class="toggle${p.fretboardVisible ? ' is-on' : ''}" data-toggle="fretboard" aria-pressed="${p.fretboardVisible}" aria-label="Alternar braço"></button>
            </div>
            <div class="segmented" role="group" aria-label="Rótulo nas bolinhas">
              <button type="button" data-label-mode="note" class="${p.fretboardLabelMode === 'note' ? 'is-active' : ''}">Nome da nota</button>
              <button type="button" data-label-mode="fret" class="${p.fretboardLabelMode === 'fret' ? 'is-active' : ''}">Nº da casa</button>
            </div>
            <div class="setting-row">
              <span class="setting-label">Modo canhoto (espelhar)</span>
              <button type="button" class="toggle${p.fretboardLeftHanded ? ' is-on' : ''}" data-toggle="lefthanded" aria-pressed="${p.fretboardLeftHanded}" aria-label="Alternar modo canhoto"></button>
            </div>
          </section>

          <section class="drawer-section">
            <h3>Aparência &amp; Backup</h3>
            <div class="segmented" role="group" aria-label="Tema">
              <button type="button" data-theme-choice="dark" class="${p.theme === 'dark' ? 'is-active' : ''}">Escuro</button>
              <button type="button" data-theme-choice="light" class="${p.theme === 'light' ? 'is-active' : ''}">Claro</button>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-sm" data-action="export-backup">Exportar backup</button>
              <button type="button" class="btn btn-secondary btn-sm" data-action="import-backup">Importar backup</button>
            </div>
          </section>
        </div>
      </aside>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.element.querySelector('[data-action="close"]')?.addEventListener('click', () => this.close());

    this.element.querySelectorAll<HTMLButtonElement>('[data-notation]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const profile = btn.dataset.notation as NotationProfile;
        if (profile) this.callbacks.onNotationProfileChange(profile);
      });
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-layout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.layout as PlayerLayoutMode;
        if (mode) this.callbacks.onLayoutModeChange(mode);
      });
    });

    this.element.querySelector('[data-toggle="chords"]')?.addEventListener('click', () => {
      this.callbacks.onChordDiagramsChange(!this.state.chordDiagrams);
    });
    this.element.querySelector('[data-toggle="lyrics"]')?.addEventListener('click', () => {
      this.callbacks.onLyricsChange(!this.state.lyrics);
    });
    this.element.querySelector('[data-toggle="metronome"]')?.addEventListener('click', () => {
      this.callbacks.onMetronomeChange(!this.state.metronomeEnabled);
    });
    this.element.querySelector('[data-toggle="countin"]')?.addEventListener('click', () => {
      this.callbacks.onCountInChange(!this.state.countInEnabled);
    });
    this.element.querySelector('[data-toggle="fretboard"]')?.addEventListener('click', () => {
      this.callbacks.onFretboardVisibleChange(!this.state.preferences.fretboardVisible);
    });
    this.element.querySelector('[data-toggle="lefthanded"]')?.addEventListener('click', () => {
      this.callbacks.onFretboardLeftHandedChange(!this.state.preferences.fretboardLeftHanded);
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-transpose]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.dataset.transpose);
        const next = Math.max(-12, Math.min(12, this.state.transposeSemitones + delta));
        this.callbacks.onTransposeChange(next);
      });
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-mute]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onTrackMuteToggle(Number(btn.dataset.mute));
      });
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-solo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onTrackSoloToggle(Number(btn.dataset.solo));
      });
    });

    const masterVolInput = this.element.querySelector<HTMLInputElement>('[data-role="master-volume"]');
    const masterVolLabel = this.element.querySelector<HTMLElement>('[data-role="master-vol-label"]');
    masterVolInput?.addEventListener('input', () => {
      const value = Number(masterVolInput.value);
      if (masterVolLabel) {
        masterVolLabel.textContent = `${Math.round(value * 100)}%`;
      }
      this.callbacks.onMasterVolumeChange(value);
    });

    this.element.querySelectorAll<HTMLInputElement>('[data-volume]').forEach((input) => {
      input.addEventListener('input', () => {
        this.callbacks.onTrackVolumeChange(Number(input.dataset.volume), Number(input.value));
      });
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-label-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.labelMode as FretboardLabelMode;
        if (mode) this.callbacks.onFretboardLabelModeChange(mode);
      });
    });

    this.element.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const theme = btn.dataset.themeChoice as ThemeMode;
        if (theme) this.callbacks.onThemeChange(theme);
      });
    });

    this.element.querySelector('[data-action="import-sf"]')?.addEventListener('click', () => {
      this.callbacks.onImportSoundFont();
    });
    this.element.querySelector('[data-action="reset-sf"]')?.addEventListener('click', () => {
      this.callbacks.onResetSoundFont();
    });
    this.element.querySelector('[data-action="export-backup"]')?.addEventListener('click', () => {
      this.callbacks.onExportBackup();
    });
    this.element.querySelector('[data-action="import-backup"]')?.addEventListener('click', () => {
      this.callbacks.onImportBackup();
    });
  }
}
