import type { FretboardLabelMode } from '../types/models';
import { computeFocusFret, type FretPosition, type TrackFretboardInfo } from './barNoteExtractor';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SINGLE_INLAYS = new Set([3, 5, 7, 9, 15, 17, 19, 21]);
const DOUBLE_INLAYS = new Set([12, 24]);

const OPEN_AREA_WIDTH = 34;
const NUT_WIDTH = 6;
const BOARD_PADDING_Y = 12;
const NUMBER_STRIP_HEIGHT = 14;
const RIGHT_MARGIN = 10;

interface FretGeometry {
  viewWidth: number;
  viewHeight: number;
  boardTop: number;
  boardBottom: number;
  boardHeight: number;
  stringSpacing: number;
  fretLinesX: number[]; // index 0 = nut inner edge, index f = right edge of fret f (pre-mirror)
  fretCenterX: (fret: number) => number;
  stringY: (visualRow: number) => number;
}

function createSvgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function buildGeometry(stringCount: number, maxFret: number): FretGeometry {
  const count = Math.max(4, stringCount);
  const stringSpacing = count >= 7 ? 17 : count === 6 ? 19 : 22;
  const boardHeight = stringSpacing * count;
  const boardTop = BOARD_PADDING_Y;
  const boardBottom = boardTop + boardHeight;
  const viewHeight = boardBottom + NUMBER_STRIP_HEIGHT + 4;

  // Equalized readable spacing with slight taper across higher frets
  const fretLinesX: number[] = [OPEN_AREA_WIDTH + NUT_WIDTH];
  let x = fretLinesX[0];
  for (let f = 1; f <= maxFret; f++) {
    const width = Math.max(30, 52 - (f - 1) * 0.72);
    x += width;
    fretLinesX.push(x);
  }
  const viewWidth = x + RIGHT_MARGIN;

  return {
    viewWidth,
    viewHeight,
    boardTop,
    boardBottom,
    boardHeight,
    stringSpacing,
    fretLinesX,
    fretCenterX(fret: number): number {
      if (fret <= 0) return OPEN_AREA_WIDTH * 0.5;
      const clamped = Math.min(maxFret, fret);
      return (fretLinesX[clamped - 1] + fretLinesX[clamped]) * 0.5;
    },
    stringY(visualRow: number): number {
      return boardTop + stringSpacing * (visualRow + 0.5);
    },
  };
}

export class FretboardView {
  readonly element: HTMLElement;
  private readonly metaStrip: HTMLDivElement;
  private readonly scrollEl: HTMLDivElement;
  private readonly svgEl: SVGSVGElement;
  private readonly staticLayer: SVGGElement;
  private readonly notesLayer: SVGGElement;

  private info: TrackFretboardInfo | null = null;
  private labelMode: FretboardLabelMode = 'note';
  private leftHanded = false;
  private visible = true;

  private renderedStaticKey = '';
  private renderedBarKey = '';
  private geometry: FretGeometry | null = null;
  private noteElements = new Map<string, SVGGElement>();
  private activeKeys = new Set<string>();
  private lastPositions: FretPosition[] = [];
  private scrollRafId: number | null = null;

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'fretboard-panel';

    this.metaStrip = document.createElement('div');
    this.metaStrip.className = 'fretboard-meta-strip';

    this.scrollEl = document.createElement('div');
    this.scrollEl.className = 'fretboard-scroll';

    this.svgEl = createSvgEl('svg', {
      class: 'fretboard-svg',
      role: 'img',
      'aria-label': 'Visualização do braço do instrumento',
    });

    this.staticLayer = createSvgEl('g', { class: 'fret-static-layer' });
    this.notesLayer = createSvgEl('g', { class: 'fret-notes-layer' });
    this.svgEl.appendChild(this.staticLayer);
    this.svgEl.appendChild(this.notesLayer);

    this.scrollEl.appendChild(this.svgEl);
    this.element.appendChild(this.metaStrip);
    this.element.appendChild(this.scrollEl);
  }

  setOptions(opts: {
    visible: boolean;
    labelMode: FretboardLabelMode;
    leftHanded: boolean;
  }): void {
    const becameVisible = !this.visible && opts.visible;
    const labelChanged = this.labelMode !== opts.labelMode;
    const handChanged = this.leftHanded !== opts.leftHanded;
    this.visible = opts.visible;
    this.labelMode = opts.labelMode;
    this.leftHanded = opts.leftHanded;

    this.updateVisibility();

    if (handChanged) {
      this.renderedStaticKey = '';
      this.renderedBarKey = '';
    } else if (labelChanged) {
      this.renderedBarKey = '';
    }

    if (!this.visible || !this.info?.hasFrets) return;

    if (handChanged || becameVisible) {
      this.renderStatic(this.info);
    }
    if (handChanged) {
      this.renderBarNotes(this.lastPositions, true);
    } else if (labelChanged) {
      this.renderBarNotes(this.lastPositions, false);
    }
  }

  setTrackInfo(info: TrackFretboardInfo): void {
    this.cancelPendingScroll();
    this.info = info;
    this.activeKeys.clear();
    this.renderedBarKey = '';
    this.updateVisibility();

    if (!info.hasFrets) {
      this.renderedStaticKey = '';
      this.lastPositions = [];
      this.noteElements.clear();
      this.staticLayer.replaceChildren();
      this.notesLayer.replaceChildren();
      return;
    }

    this.renderStatic(info);
    this.updateMetaStrip(info, 1);
  }

  setBarPositions(positions: FretPosition[], barNumber: number, cacheKey: string): void {
    if (!this.info || !this.info.hasFrets) return;
    this.updateMetaStrip(this.info, barNumber);

    const fullKey = `${cacheKey}|${this.labelMode}|${this.leftHanded ? 'L' : 'R'}`;
    if (fullKey === this.renderedBarKey) return;
    this.renderedBarKey = fullKey;
    this.lastPositions = positions;

    this.renderBarNotes(positions, true);
  }

  setActiveKeys(keys: Set<string>): void {
    if (keys.size === 0 && this.activeKeys.size === 0) return;

    if (keys.size === 0) {
      for (const prev of this.activeKeys) {
        this.noteElements.get(prev)?.classList.remove('is-active');
      }
      this.activeKeys.clear();
      return;
    }

    for (const prev of this.activeKeys) {
      if (!keys.has(prev)) {
        this.noteElements.get(prev)?.classList.remove('is-active');
      }
    }
    for (const next of keys) {
      if (!this.activeKeys.has(next)) {
        this.noteElements.get(next)?.classList.add('is-active');
      }
    }
    this.activeKeys = new Set(keys);
  }

  destroy(): void {
    this.cancelPendingScroll();
  }

  private cancelPendingScroll(): void {
    if (this.scrollRafId !== null) {
      window.cancelAnimationFrame(this.scrollRafId);
      this.scrollRafId = null;
    }
  }

  private updateVisibility(): void {
    const show = this.visible && Boolean(this.info?.hasFrets);
    this.element.classList.toggle('hidden', !show);
  }

  private updateMetaStrip(info: TrackFretboardInfo, barNumber: number): void {
    const tuningLabel = info.tuningName ? ` · ${info.tuningName}` : '';
    const capoLabel = info.capo > 0 ? ` · Capo ${info.capo}` : '';
    const handLabel = this.leftHanded ? ' · Canhoto' : '';
    this.metaStrip.textContent = `Braço (${info.stringCount} cordas${tuningLabel}${capoLabel}${handLabel}) — Compasso ${barNumber}`;
  }

  private mapX(rawX: number): number {
    if (!this.geometry) return rawX;
    return this.leftHanded ? this.geometry.viewWidth - rawX : rawX;
  }

  private renderStatic(info: TrackFretboardInfo): void {
    const key = `${info.stringCount}|${info.maxFret}|${this.leftHanded ? 'L' : 'R'}`;
    if (key === this.renderedStaticKey && this.geometry) return;
    this.renderedStaticKey = key;

    const geom = buildGeometry(info.stringCount, info.maxFret);
    this.geometry = geom;

    this.svgEl.setAttribute('viewBox', `0 0 ${geom.viewWidth} ${geom.viewHeight}`);
    this.staticLayer.replaceChildren();

    // Dark slate fretboard background
    this.staticLayer.appendChild(
      createSvgEl('rect', {
        x: 0,
        y: geom.boardTop,
        width: geom.viewWidth,
        height: geom.boardHeight,
        fill: '#5a5d62',
        rx: 2,
      })
    );

    // Slightly darker open-string area behind the nut
    const openLeft = this.leftHanded ? geom.viewWidth - OPEN_AREA_WIDTH : 0;
    this.staticLayer.appendChild(
      createSvgEl('rect', {
        x: openLeft,
        y: geom.boardTop,
        width: OPEN_AREA_WIDTH,
        height: geom.boardHeight,
        fill: '#46494e',
      })
    );

    // Nut
    const nutLeft = this.leftHanded
      ? geom.viewWidth - OPEN_AREA_WIDTH - NUT_WIDTH
      : OPEN_AREA_WIDTH;
    this.staticLayer.appendChild(
      createSvgEl('rect', {
        x: nutLeft,
        y: geom.boardTop,
        width: NUT_WIDTH,
        height: geom.boardHeight,
        fill: '#b5bac2',
      })
    );

    // Frets
    for (let f = 1; f <= info.maxFret; f++) {
      const fx = this.mapX(geom.fretLinesX[f]);
      this.staticLayer.appendChild(
        createSvgEl('line', {
          x1: fx,
          y1: geom.boardTop,
          x2: fx,
          y2: geom.boardBottom,
          stroke: '#a3a8b0',
          'stroke-width': 1.5,
        })
      );

      // Inlays
      const cx = this.mapX(geom.fretCenterX(f));
      if (SINGLE_INLAYS.has(f)) {
        this.staticLayer.appendChild(
          createSvgEl('circle', {
            cx,
            cy: geom.boardTop + geom.boardHeight * 0.5,
            r: 4,
            class: 'fret-inlay',
          })
        );
      } else if (DOUBLE_INLAYS.has(f)) {
        this.staticLayer.appendChild(
          createSvgEl('circle', {
            cx,
            cy: geom.boardTop + geom.boardHeight * 0.28,
            r: 4,
            class: 'fret-inlay',
          })
        );
        this.staticLayer.appendChild(
          createSvgEl('circle', {
            cx,
            cy: geom.boardTop + geom.boardHeight * 0.72,
            r: 4,
            class: 'fret-inlay',
          })
        );
      }

      // Fret numbers for marked frets
      if (f === 1 || SINGLE_INLAYS.has(f) || DOUBLE_INLAYS.has(f)) {
        const label = createSvgEl('text', {
          x: cx,
          y: geom.boardBottom + 11,
          class: 'fret-number',
        });
        label.textContent = String(f);
        this.staticLayer.appendChild(label);
      }
    }

    // Strings (row 0 = top = thinnest/highest, row N-1 = bottom = thickest/lowest)
    for (let r = 0; r < info.stringCount; r++) {
      const y = geom.stringY(r);
      const strokeWidth = 1.0 + (r / Math.max(1, info.stringCount - 1)) * 1.4;
      this.staticLayer.appendChild(
        createSvgEl('line', {
          x1: 0,
          y1: y,
          x2: geom.viewWidth,
          y2: y,
          stroke: '#b9bec6',
          'stroke-width': strokeWidth.toFixed(2),
        })
      );
    }
  }

  private renderBarNotes(positions: FretPosition[], autoScroll: boolean): void {
    const geom = this.geometry;
    if (!geom) return;

    this.notesLayer.replaceChildren();
    this.noteElements.clear();

    const radius = Math.min(8.5, geom.stringSpacing * 0.45);

    for (const pos of positions) {
      const cx = this.mapX(geom.fretCenterX(pos.fret));
      const cy = geom.stringY(pos.visualRow);

      const g = createSvgEl('g', {
        class: `fret-note${this.activeKeys.has(pos.key) ? ' is-active' : ''}`,
        'data-key': pos.key,
      });

      g.appendChild(
        createSvgEl('circle', {
          cx,
          cy,
          r: radius,
        })
      );

      const label = createSvgEl('text', {
        x: cx,
        y: cy,
      });
      label.textContent =
        this.labelMode === 'fret' ? String(pos.fret) : pos.noteName;
      g.appendChild(label);

      this.notesLayer.appendChild(g);
      this.noteElements.set(pos.key, g);
    }

    if (autoScroll && positions.length > 0) {
      this.cancelPendingScroll();
      const focusFret = computeFocusFret(positions);
      const focusX = this.mapX(geom.fretCenterX(focusFret));
      const ratio = focusX / geom.viewWidth;
      this.scrollRafId = window.requestAnimationFrame(() => {
        this.scrollRafId = null;
        const { scrollWidth, clientWidth } = this.scrollEl;
        if (scrollWidth <= clientWidth) return;
        const targetLeft = Math.max(0, ratio * scrollWidth - clientWidth / 2);
        this.scrollEl.scrollTo({ left: targetLeft, behavior: 'smooth' });
      });
    }
  }
}
