import type {
  DevicePreferences,
  FretboardLabelMode,
  NotationProfile,
  PlayerLayoutMode,
  ThemeMode,
  TrackMixerState,
} from '../types/models';
import { escapeHtml } from '../utils/formatters';
import { setElementTooltip } from '../utils/tooltips';
import { OverlayController } from './overlayPanel';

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
}

export class OptionsDrawer {
  readonly element: HTMLElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly overlay: OverlayController;
  private readonly callbacks: OptionsDrawerCallbacks;
  private state: OptionsDrawerState;
  private renderedStructureKey = '';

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

    const panelEl = this.element.querySelector<HTMLElement>('.drawer-panel')!;
    this.bodyEl = this.element.querySelector<HTMLDivElement>('.panel-body')!;
    this.overlay = new OverlayController(this.element, panelEl);

    this.bodyEl.addEventListener('click', this.handleBodyClick);
    this.bodyEl.addEventListener('input', this.handleBodyInput);
  }

  open(state: OptionsDrawerState): void {
    this.state = state;
    this.overlay.open();
    this.syncOrRenderBody(false);
    this.bodyEl.scrollTop = 0;
  }

  update(state: OptionsDrawerState): void {
    this.state = state;
    if (this.overlay.getIsOpen()) {
      this.syncOrRenderBody(true);
    }
  }

  private getStructureKey(): string {
    const s = this.state;
    return `${s.customSoundFontName ?? ''}|${s.tracks.map((t) => `${t.index}:${t.name}`).join(',')}`;
  }

  private syncOrRenderBody(preserveScroll: boolean): void {
    const nextKey = this.getStructureKey();
    if (nextKey !== this.renderedStructureKey) {
      const prevScroll = preserveScroll ? this.bodyEl.scrollTop : 0;
      this.renderedStructureKey = nextKey;
      this.renderBody();
      if (preserveScroll) this.bodyEl.scrollTop = prevScroll;
      return;
    }
    this.syncBodyInPlace();
  }

  private syncBodyInPlace(): void {
    const s = this.state;
    const p = s.preferences;

    const syncGroup = (attr: string, activeValue: string) => {
      this.bodyEl.querySelectorAll<HTMLButtonElement>(`[${attr}]`).forEach((btn) => {
        btn.classList.toggle('is-active', btn.getAttribute(attr) === activeValue);
      });
    };
    syncGroup('data-notation', s.notationProfile);
    syncGroup('data-layout', s.layoutMode);
    syncGroup('data-label-mode', p.fretboardLabelMode);
    syncGroup('data-theme-choice', p.theme);

    const toggleValues: Record<string, boolean> = {
      chords: s.chordDiagrams,
      lyrics: s.lyrics,
      metronome: s.metronomeEnabled,
      countin: s.countInEnabled,
      fretboard: p.fretboardVisible,
      lefthanded: p.fretboardLeftHanded,
    };
    for (const [key, on] of Object.entries(toggleValues)) {
      const btn = this.bodyEl.querySelector<HTMLButtonElement>(`[data-toggle="${key}"]`);
      if (btn) {
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', String(on));
      }
    }

    const transposeVal = this.bodyEl.querySelector('.stepper-val');
    if (transposeVal) {
      transposeVal.textContent = s.transposeSemitones > 0 ? `+${s.transposeSemitones}` : String(s.transposeSemitones);
    }

    const masterVolLabel = this.bodyEl.querySelector<HTMLElement>('[data-role="master-vol-label"]');
    if (masterVolLabel) {
      masterVolLabel.textContent = `${Math.round(p.masterVolume * 100)}%`;
    }
    const masterVolInput = this.bodyEl.querySelector<HTMLInputElement>('[data-role="master-volume"]');
    if (masterVolInput && document.activeElement !== masterVolInput) {
      masterVolInput.value = String(p.masterVolume);
    }

    for (const track of s.tracks) {
      const muteBtn = this.bodyEl.querySelector<HTMLButtonElement>(`[data-mute="${track.index}"]`);
      if (muteBtn) {
        muteBtn.classList.toggle('is-mute', track.mute);
        setElementTooltip(muteBtn, track.mute ? 'Desmutar trilha' : 'Mutar trilha');
      }
      const soloBtn = this.bodyEl.querySelector<HTMLButtonElement>(`[data-solo="${track.index}"]`);
      if (soloBtn) {
        soloBtn.classList.toggle('is-solo', track.solo);
        setElementTooltip(soloBtn, track.solo ? 'Desativar solo desta trilha' : 'Solar apenas esta trilha');
      }
      const volInput = this.bodyEl.querySelector<HTMLInputElement>(`[data-volume="${track.index}"]`);
      if (volInput && document.activeElement !== volInput) {
        volInput.value = String(track.volume);
      }
    }
  }

  close(): void {
    this.overlay.close();
  }

  getIsOpen(): boolean {
    return this.overlay.getIsOpen();
  }

  destroy(): void {
    this.bodyEl.removeEventListener('click', this.handleBodyClick);
    this.bodyEl.removeEventListener('input', this.handleBodyInput);
    this.overlay.destroy();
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
          <span class="setting-label">
            Transposição
          </span>
          <div class="stepper seg-control">
            <button type="button" data-transpose="-1" title="Transpor áudio 1 semitom abaixo" aria-label="Diminuir semitom">−</button>
            <span class="stepper-val">${s.transposeSemitones > 0 ? `+${s.transposeSemitones}` : s.transposeSemitones}</span>
            <button type="button" data-transpose="1" title="Transpor áudio 1 semitom acima" aria-label="Aumentar semitom">+</button>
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
        <h3>Aparência</h3>
        <div class="segmented" role="group" aria-label="Tema">
          <button type="button" data-theme-choice="dark" class="${p.theme === 'dark' ? 'is-active' : ''}" title="Usar tema escuro">Escuro</button>
          <button type="button" data-theme-choice="light" class="${p.theme === 'light' ? 'is-active' : ''}" title="Usar tema claro">Claro</button>
        </div>
      </section>
    `;
  }

  private readonly handleBodyClick = (e: MouseEvent): void => {
    const target = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('button') : null;
    if (!target) return;

    const d = target.dataset;
    if (d.notation) return this.callbacks.onNotationProfileChange(d.notation as NotationProfile);
    if (d.layout) return this.callbacks.onLayoutModeChange(d.layout as PlayerLayoutMode);
    if (d.labelMode) return this.callbacks.onFretboardLabelModeChange(d.labelMode as FretboardLabelMode);
    if (d.themeChoice) return this.callbacks.onThemeChange(d.themeChoice as ThemeMode);
    if (d.transpose) {
      const next = Math.max(-12, Math.min(12, this.state.transposeSemitones + Number(d.transpose)));
      return this.callbacks.onTransposeChange(next);
    }
    if (d.mute !== undefined) return this.callbacks.onTrackMuteToggle(Number(d.mute));
    if (d.solo !== undefined) return this.callbacks.onTrackSoloToggle(Number(d.solo));
    if (d.action === 'import-sf') return this.callbacks.onImportSoundFont();
    if (d.action === 'reset-sf') return this.callbacks.onResetSoundFont();

    if (d.toggle) {
      const toggleHandlers: Record<string, () => void> = {
        chords: () => this.callbacks.onChordDiagramsChange(!this.state.chordDiagrams),
        lyrics: () => this.callbacks.onLyricsChange(!this.state.lyrics),
        metronome: () => this.callbacks.onMetronomeChange(!this.state.metronomeEnabled),
        countin: () => this.callbacks.onCountInChange(!this.state.countInEnabled),
        fretboard: () => this.callbacks.onFretboardVisibleChange(!this.state.preferences.fretboardVisible),
        lefthanded: () => this.callbacks.onFretboardLeftHandedChange(!this.state.preferences.fretboardLeftHanded),
      };
      toggleHandlers[d.toggle]?.();
    }
  };

  private readonly handleBodyInput = (e: Event): void => {
    const input = e.target;
    if (!(input instanceof HTMLInputElement)) return;

    if (input.dataset.role === 'master-volume') {
      const value = Number(input.value);
      const label = this.bodyEl.querySelector<HTMLElement>('[data-role="master-vol-label"]');
      if (label) label.textContent = `${Math.round(value * 100)}%`;
      this.callbacks.onMasterVolumeChange(value);
      return;
    }

    if (input.dataset.volume !== undefined) {
      this.callbacks.onTrackVolumeChange(Number(input.dataset.volume), Number(input.value));
    }
  };
}
