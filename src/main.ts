import './styles/tokens.css';
import './styles/base.css';
import './styles/home.css';
import './styles/player.css';
import './styles/fretboard.css';
import './styles/drawer.css';

import { registerSW } from 'virtual:pwa-register';
import { AppController } from './app/appController';
import { loadPreferences } from './storage/preferences';
import { initGlobalTooltips } from './utils/tooltips';
import { SingleInstanceGuard, type SingleInstanceInactiveReason } from './utils/singleInstance';

registerSW({
  immediate: true,
});

initGlobalTooltips();

const root = document.getElementById('app');
if (!root) {
  throw new Error('Elemento #app não encontrado.');
}

// Apply saved theme early so the single-instance screen matches user preference
document.documentElement.setAttribute('data-theme', loadPreferences().theme);

const overlay = document.createElement('div');
overlay.className = 'single-instance-overlay hidden';
overlay.setAttribute('role', 'dialog');
overlay.setAttribute('aria-modal', 'true');
overlay.setAttribute('aria-labelledby', 'single-instance-title');
overlay.innerHTML = `
  <div class="single-instance-card">
    <img src="./favicon.svg" alt="Workout Tabs" />
    <h2 id="single-instance-title">Workout Tabs já está aberto</h2>
    <p data-role="message">
      O aplicativo já está em execução em outra aba ou janela. Somente uma instância pode ficar ativa por vez.
    </p>
    <div class="single-instance-actions">
      <button type="button" class="btn btn-primary" data-action="takeover" title="Assumir o controle do Workout Tabs nesta aba e pausar a outra">
        Usar nesta aba
      </button>
    </div>
  </div>
`;
document.body.appendChild(overlay);

const messageEl = overlay.querySelector<HTMLParagraphElement>('[data-role="message"]')!;
const takeoverBtn = overlay.querySelector<HTMLButtonElement>('[data-action="takeover"]')!;

let app: AppController | null = null;

const showBlockedOverlay = (reason: SingleInstanceInactiveReason) => {
  messageEl.textContent =
    reason === 'taken-over'
      ? 'O Workout Tabs foi assumido em outra aba ou janela. Somente uma instância pode ficar ativa por vez.'
      : 'O aplicativo já está em execução em outra aba ou janela. Somente uma instância pode ficar ativa por vez.';
  takeoverBtn.disabled = false;
  overlay.classList.remove('hidden');
};

const guard = new SingleInstanceGuard({
  onBecomeActive: () => {
    overlay.classList.add('hidden');
    if (!app) {
      app = new AppController(root, {
        onExternalLaunch: () => guard.takeover(),
      });
      void app.bootstrap();
    } else {
      app.resumeFromBackground();
    }
  },
  onBecomeInactive: (reason) => {
    app?.suspendToBackground();
    showBlockedOverlay(reason);
  },
});

takeoverBtn.addEventListener('click', () => {
  takeoverBtn.disabled = true;
  void guard.takeover().finally(() => {
    takeoverBtn.disabled = false;
  });
});

void guard.start();
