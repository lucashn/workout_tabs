export class AboutModal {
  readonly element: HTMLElement;
  private readonly panelEl: HTMLElement;
  private isOpen = false;
  private readonly handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.isOpen) {
      e.preventDefault();
      this.close();
    }
  };

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'overlay-backdrop is-centered hidden';
    this.element.innerHTML = `
      <div class="modal-panel about-modal" role="dialog" aria-modal="true" aria-label="Sobre o Workout Tabs">
        <div class="panel-header">
          <div class="about-header-brand">
            <img src="./favicon.svg" alt="Workout Tabs" />
            <div>
              <h2>Workout Tabs</h2>
              <span class="badge badge-accent">v${__APP_VERSION__}</span>
            </div>
          </div>
          <button type="button" class="btn-icon" data-action="close" title="Fechar" aria-label="Fechar">✕</button>
        </div>

        <div class="panel-body">
          <p class="about-description">
            Tocador de tablaturas no estilo Guitar Pro / TuxGuitar, com visualização em tempo real do braço do instrumento e treinos salvos (Workouts).
          </p>

          <section class="drawer-section">
            <h3>Autoria &amp; Créditos</h3>
            <div class="about-credit-list">
              <div class="about-credit-item">
                <strong>Desenvolvimento</strong>
                <span>
                  Lucas Hermann Negri —
                  <a href="https://github.com/lucashn" target="_blank" rel="noopener noreferrer">github.com/lucashn</a>
                </span>
              </div>
              <div class="about-credit-item">
                <strong>Renderização de tablatura &amp; síntese de áudio</strong>
                <span>
                  <a href="https://alphatab.net/" target="_blank" rel="noopener noreferrer">alphaTab</a>
                  (<code>@coderline/alphatab</code>)
                </span>
              </div>
            </div>
          </section>

          <section class="drawer-section">
            <h3>Licença</h3>
            <p class="about-license">
              Software livre licenciado sob a
              <a href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noopener noreferrer">GNU General Public License v3.0 (GPLv3)</a>.
            </p>
          </section>

          <section class="drawer-section">
            <h3>Código-fonte</h3>
            <p class="about-license">
              Disponível no GitHub em
              <a href="https://github.com/lucashn/workout_tabs" target="_blank" rel="noopener noreferrer">github.com/lucashn/workout_tabs</a>.
            </p>
          </section>

          <div class="panel-actions">
            <button type="button" class="btn btn-primary" data-action="close" title="Fechar diálogo">Fechar</button>
          </div>
        </div>
      </div>
    `;

    this.panelEl = this.element.querySelector('.modal-panel')!;
    this.panelEl.addEventListener('animationend', () => {
      this.panelEl.classList.remove('is-opening');
    });

    this.element.addEventListener('click', (e) => {
      if (e.target === this.element) {
        this.close();
      }
    });

    this.element.querySelectorAll('[data-action="close"]').forEach((btn) => {
      btn.addEventListener('click', () => this.close());
    });
  }

  open(): void {
    this.isOpen = true;
    this.element.classList.remove('hidden');
    this.panelEl.classList.remove('is-opening');
    void this.panelEl.offsetWidth;
    this.panelEl.classList.add('is-opening');
    window.addEventListener('keydown', this.handleKeyDown);
  }

  close(): void {
    this.isOpen = false;
    this.panelEl.classList.remove('is-opening');
    this.element.classList.add('hidden');
    window.removeEventListener('keydown', this.handleKeyDown);
  }
}
