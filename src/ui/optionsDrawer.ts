import type {
  BackingTrackState,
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
  backingTrack: BackingTrackState;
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
  onSelectBackingTrack: () => void;
  onReconnectBackingTrack: () => void;
  onRemoveBackingTrack: () => void;
  onMediaEnabledChange: (enabled: boolean) => void;
  onMediaVolumeChange: (volume: number) => void;
  onSynthesizerEnabledChange: (enabled: boolean) => void;
  onSynthesizerVolumeChange: (volume: number) => void;
  onBackingTrackOffsetChange: (offsetMs: number) => void;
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
    const bt = s.backingTrack;
    const btKey = `${bt.status}:${bt.fileName ?? ''}:${bt.isEmbedded ? 1 : 0}:${bt.hasNativeSyncPoints ? 1 : 0}:${bt.errorMessage ?? ''}`;
    return `${s.customSoundFontName ?? ''}|${btKey}|${s.tracks.map((t) => `${t.index}:${t.name}`).join(',')}`;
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

  private renderBackingTrackBox(): string {
    const bt = this.state.backingTrack;
    const isLoaded = bt.status === 'loaded' || bt.status === 'embedded';
    const needsReconnect = bt.status === 'needs-permission' || bt.status === 'needs-reselect';

    let statusText = 'Nenhum selecionado';
    if (bt.status === 'loading') {
      statusText = `Carregando ${escapeHtml(bt.fileName ?? 'áudio')}…`;
    } else if (bt.status === 'embedded') {
      statusText = 'Áudio embutido no arquivo (.gp)';
    } else if (bt.status === 'loaded') {
      statusText = escapeHtml(bt.fileName ?? 'Áudio externo');
    } else if (bt.status === 'needs-permission') {
      statusText = `${escapeHtml(bt.fileName ?? 'Áudio')} (aguardando permissão)`;
    } else if (bt.status === 'needs-reselect') {
      statusText = `${escapeHtml(bt.fileName ?? 'Áudio')} (selecionar novamente)`;
    } else if (bt.status === 'error') {
      statusText = escapeHtml(bt.errorMessage || 'Erro ao carregar áudio');
    }

    return `
      <div class="soundfont-box backing-track-box">
        <div>
          <strong>Backing Track:</strong> ${statusText}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          ${
            needsReconnect
              ? `<button type="button" class="btn btn-primary btn-sm" data-action="bt-reconnect" title="Reconectar arquivo de backing track">${bt.status === 'needs-permission' ? 'Reconectar' : 'Selecionar novamente'}</button>`
              : ''
          }
          <button type="button" class="btn btn-secondary btn-sm" data-action="bt-select" title="Selecionar arquivo de áudio (.mp3, .wav, .ogg, .m4a, .flac)">
            ${bt.status === 'none' ? 'Selecionar áudio' : 'Trocar áudio'}
          </button>
          ${
            bt.status !== 'none' && !bt.isEmbedded
              ? `<button type="button" class="btn btn-ghost btn-sm" data-action="bt-remove" title="Desvincular backing track desta tablatura">Remover</button>`
              : ''
          }
        </div>
        ${
          isLoaded
            ? `
            <div class="bt-controls">
              <div class="setting-row">
                <span class="setting-label">Tocar Backing Track</span>
                <button type="button" class="toggle" data-toggle="bt-media" title="Ligar ou desligar o áudio do backing track" aria-label="Alternar backing track"></button>
              </div>
              <div class="mixer-row">
                <div class="mixer-row-top">
                  <span class="mixer-track-name">Volume Backing Track</span>
                  <span class="badge" data-role="bt-media-vol-label">100%</span>
                </div>
                <input type="range" class="mixer-slider" min="0" max="1" step="0.05" data-role="bt-media-volume" aria-label="Volume do backing track" />
              </div>
              <div class="setting-row">
                <span class="setting-label">Tocar Sintetizador</span>
                <button type="button" class="toggle" data-toggle="bt-synth" title="Ligar ou desligar o áudio sintetizado (MIDI)" aria-label="Alternar sintetizador"></button>
              </div>
              <div class="mixer-row">
                <div class="mixer-row-top">
                  <span class="mixer-track-name">Volume Sintetizador</span>
                  <span class="badge" data-role="bt-synth-vol-label">100%</span>
                </div>
                <input type="range" class="mixer-slider" min="0" max="1" step="0.05" data-role="bt-synth-volume" aria-label="Volume do sintetizador" />
              </div>
              ${
                bt.hasNativeSyncPoints
                  ? `<span class="setting-hint">Sincronização: pontos de sync nativos do arquivo (.gp).</span>`
                  : `
                  <div class="bt-offset-block">
                    <div class="mixer-row-top">
                      <span class="setting-label">Deslocamento inicial (offset)</span>
                      <span class="badge" data-role="bt-offset-val">0 ms</span>
                    </div>
                    <div class="bt-offset-buttons">
                      <button type="button" class="btn btn-secondary btn-sm" data-bt-offset="-500" title="Adiantar áudio em 500 ms">−500</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-bt-offset="-50" title="Adiantar áudio em 50 ms">−50</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-bt-offset="reset" title="Zerar deslocamento">0</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-bt-offset="50" title="Atrasar início da tablatura no áudio em 50 ms">+50</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-bt-offset="500" title="Atrasar início da tablatura no áudio em 500 ms">+500</button>
                    </div>
                  </div>
                `
              }
            </div>
          `
            : ''
        }
      </div>
    `;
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

    const bt = s.backingTrack;
    const btActive = (bt.status === 'loaded' || bt.status === 'embedded') && bt.mediaEnabled;

    const toggleValues: Record<string, boolean> = {
      chords: s.chordDiagrams,
      lyrics: s.lyrics,
      metronome: s.metronomeEnabled,
      countin: s.countInEnabled,
      fretboard: p.fretboardVisible,
      lefthanded: p.fretboardLeftHanded,
      'bt-media': bt.mediaEnabled,
      'bt-synth': bt.synthesizerEnabled,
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
      const shown = btActive ? 0 : s.transposeSemitones;
      transposeVal.textContent = shown > 0 ? `+${shown}` : String(shown);
    }
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-transpose]').forEach((btn) => {
      btn.disabled = btActive;
    });
    this.bodyEl
      .querySelector<HTMLElement>('[data-role="transpose-disabled-hint"]')
      ?.classList.toggle('hidden', !btActive);

    const btMediaLabel = this.bodyEl.querySelector<HTMLElement>('[data-role="bt-media-vol-label"]');
    if (btMediaLabel) btMediaLabel.textContent = `${Math.round(bt.mediaVolume * 100)}%`;
    const btMediaInput = this.bodyEl.querySelector<HTMLInputElement>('[data-role="bt-media-volume"]');
    if (btMediaInput && document.activeElement !== btMediaInput) {
      btMediaInput.value = String(bt.mediaVolume);
    }

    const btSynthLabel = this.bodyEl.querySelector<HTMLElement>('[data-role="bt-synth-vol-label"]');
    if (btSynthLabel) btSynthLabel.textContent = `${Math.round(bt.synthesizerVolume * 100)}%`;
    const btSynthInput = this.bodyEl.querySelector<HTMLInputElement>('[data-role="bt-synth-volume"]');
    if (btSynthInput && document.activeElement !== btSynthInput) {
      btSynthInput.value = String(bt.synthesizerVolume);
    }

    const offsetLabel = this.bodyEl.querySelector<HTMLElement>('[data-role="bt-offset-val"]');
    if (offsetLabel) {
      offsetLabel.textContent = `${bt.offsetMs > 0 ? '+' : ''}${bt.offsetMs} ms`;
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

    this.bodyEl.innerHTML = `
      <section class="drawer-section">
        <h3>Notação &amp; Layout</h3>
        <div class="segmented" role="group" aria-label="Perfil de notação">
          <button type="button" data-notation="tab" title="Exibir somente a tablatura">Só Tab</button>
          <button type="button" data-notation="scoretab" title="Exibir partitura e tablatura">Part. + Tab</button>
          <button type="button" data-notation="score" title="Exibir somente a partitura">Só Part.</button>
        </div>
        <div class="segmented" role="group" aria-label="Layout da tablatura">
          <button type="button" data-layout="horizontal" title="Rolagem horizontal contínua">Horizontal</button>
          <button type="button" data-layout="page" title="Layout em página com rolagem vertical">Página (Vertical)</button>
        </div>
        <div class="setting-row">
          <span class="setting-label">Diagramas de acordes</span>
          <button type="button" class="toggle" data-toggle="chords" title="Mostrar ou ocultar diagramas de acordes" aria-label="Alternar diagramas de acordes"></button>
        </div>
        <div class="setting-row">
          <span class="setting-label">Letras</span>
          <button type="button" class="toggle" data-toggle="lyrics" title="Mostrar ou ocultar letras da música" aria-label="Alternar letras"></button>
        </div>
        <div class="setting-row">
          <span class="setting-label">
            Transposição
            <span class="setting-hint hidden" data-role="transpose-disabled-hint">Disponível apenas com o backing track desligado</span>
          </span>
          <div class="stepper seg-control">
            <button type="button" data-transpose="-1" title="Transpor áudio 1 semitom abaixo" aria-label="Diminuir semitom">−</button>
            <span class="stepper-val">0</span>
            <button type="button" data-transpose="1" title="Transpor áudio 1 semitom acima" aria-label="Aumentar semitom">+</button>
          </div>
        </div>
      </section>

      <section class="drawer-section">
        <h3>Mixer &amp; Áudio</h3>
        ${this.renderBackingTrackBox()}
        <div class="mixer-row">
          <div class="mixer-row-top">
            <span class="mixer-track-name">Volume geral (Boost)</span>
            <span class="badge badge-accent" data-role="master-vol-label"></span>
          </div>
          <input
            type="range"
            class="mixer-slider"
            min="0"
            max="3"
            step="0.1"
            data-role="master-volume"
            title="Ajustar volume geral (0% a 300%)"
            aria-label="Volume geral"
          />
        </div>
        <div class="setting-row">
          <span class="setting-label">Metrônomo</span>
          <button type="button" class="toggle" data-toggle="metronome" title="Ativar ou desativar metrônomo" aria-label="Alternar metrônomo"></button>
        </div>
        <div class="setting-row">
          <span class="setting-label">
            Count-in (contagem inicial)
            <span class="setting-hint">1 compasso antes de iniciar</span>
          </span>
          <button type="button" class="toggle" data-toggle="countin" title="Ativar ou desativar contagem inicial de 1 compasso" aria-label="Alternar count-in"></button>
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
                          <button type="button" class="mixer-ms-btn" data-mute="${track.index}" title="Mutar trilha">M</button>
                          <button type="button" class="mixer-ms-btn" data-solo="${track.index}" title="Solar apenas esta trilha">S</button>
                        </div>
                      </div>
                      <input
                        type="range"
                        class="mixer-slider"
                        min="0"
                        max="1"
                        step="0.05"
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
          <button type="button" class="toggle" data-toggle="fretboard" title="Mostrar ou ocultar o braço do instrumento" aria-label="Alternar braço"></button>
        </div>
        <div class="segmented" role="group" aria-label="Rótulo nas bolinhas">
          <button type="button" data-label-mode="note" title="Exibir o nome da nota (ex.: C, G#) no braço">Nome da nota</button>
          <button type="button" data-label-mode="fret" title="Exibir o número da casa no braço">Nº da casa</button>
        </div>
        <div class="setting-row">
          <span class="setting-label">Modo canhoto (espelhar)</span>
          <button type="button" class="toggle" data-toggle="lefthanded" title="Espelhar o braço horizontalmente para canhotos" aria-label="Alternar modo canhoto"></button>
        </div>
      </section>

      <section class="drawer-section">
        <h3>Aparência</h3>
        <div class="segmented" role="group" aria-label="Tema">
          <button type="button" data-theme-choice="dark" title="Usar tema escuro">Escuro</button>
          <button type="button" data-theme-choice="light" title="Usar tema claro">Claro</button>
        </div>
      </section>
    `;

    this.syncBodyInPlace();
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
    if (d.action === 'bt-select') return this.callbacks.onSelectBackingTrack();
    if (d.action === 'bt-reconnect') return this.callbacks.onReconnectBackingTrack();
    if (d.action === 'bt-remove') return this.callbacks.onRemoveBackingTrack();

    if (d.btOffset) {
      const next =
        d.btOffset === 'reset' ? 0 : this.state.backingTrack.offsetMs + Number(d.btOffset);
      return this.callbacks.onBackingTrackOffsetChange(next);
    }

    if (d.toggle) {
      const toggleHandlers: Record<string, () => void> = {
        chords: () => this.callbacks.onChordDiagramsChange(!this.state.chordDiagrams),
        lyrics: () => this.callbacks.onLyricsChange(!this.state.lyrics),
        metronome: () => this.callbacks.onMetronomeChange(!this.state.metronomeEnabled),
        countin: () => this.callbacks.onCountInChange(!this.state.countInEnabled),
        fretboard: () => this.callbacks.onFretboardVisibleChange(!this.state.preferences.fretboardVisible),
        lefthanded: () => this.callbacks.onFretboardLeftHandedChange(!this.state.preferences.fretboardLeftHanded),
        'bt-media': () => this.callbacks.onMediaEnabledChange(!this.state.backingTrack.mediaEnabled),
        'bt-synth': () => this.callbacks.onSynthesizerEnabledChange(!this.state.backingTrack.synthesizerEnabled),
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

    if (input.dataset.role === 'bt-media-volume') {
      const value = Number(input.value);
      const label = this.bodyEl.querySelector<HTMLElement>('[data-role="bt-media-vol-label"]');
      if (label) label.textContent = `${Math.round(value * 100)}%`;
      this.callbacks.onMediaVolumeChange(value);
      return;
    }

    if (input.dataset.role === 'bt-synth-volume') {
      const value = Number(input.value);
      const label = this.bodyEl.querySelector<HTMLElement>('[data-role="bt-synth-vol-label"]');
      if (label) label.textContent = `${Math.round(value * 100)}%`;
      this.callbacks.onSynthesizerVolumeChange(value);
      return;
    }

    if (input.dataset.volume !== undefined) {
      this.callbacks.onTrackVolumeChange(Number(input.dataset.volume), Number(input.value));
    }
  };
}
