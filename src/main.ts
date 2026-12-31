import './styles/tokens.css';
import './styles/base.css';
import './styles/home.css';
import './styles/player.css';
import './styles/fretboard.css';
import './styles/drawer.css';

import { registerSW } from 'virtual:pwa-register';
import { AppController } from './app/appController';
import { initGlobalTooltips } from './utils/tooltips';

registerSW({
  immediate: true,
});

initGlobalTooltips();

const root = document.getElementById('app');
if (!root) {
  throw new Error('Elemento #app não encontrado.');
}

const app = new AppController(root);
void app.bootstrap();
