# Workout Tabs

Tocador (não editor) de tablaturas no estilo **Guitar Pro** / **TuxGuitar**, construído como **PWA** leve, responsivo e **100% funcional offline** com áudio sintetizado via **[alphaTab](https://alphatab.net/)**.

---

## Principais Recursos

- **Offline-first (PWA):** Service Worker pré-cacheia o app, Web Worker / AudioWorklet do alphaTab, fontes musicais (`Bravura`) e o SoundFont padrão (`sonivox.sf2`). Tablaturas abertas e workouts ficam armazenados localmente no **IndexedDB** (deduplicados por SHA-256).
- **Visualização do braço da guitarra / baixo (SVG):**
  - Exibe em círculos escuros todas as notas usadas no **compasso atual** e destaca em **laranja** a(s) nota(s) tocadas no beat ativo.
  - Adapta-se automaticamente ao nº de cordas e afinação (guitarra 6/7/8 cordas, baixo 4/5/6, afinações alternativas/drop, capo e transposição) e oculta automaticamente em trilhas de bateria/percussão.
  - Alternância entre **nome da nota** e **nº da casa**, **modo canhoto** e auto-centralização suave em telas estreitas (celular em retrato).
- **Workouts Progressivos:**
  - Loops configuráveis entre dois compassos (`A–B`) com aceleração progressiva (ex.: `50% → 100%`, `+5%` a cada `3` repetições).
  - Seleção híbrida de compassos: arraste na tablatura (desktop), botões rápidos **Definir A / B** (mobile/tablet) e controles numéricos `- / +`.
  - **Count-in automático de 1 compasso** no novo andamento antes de cada aumento de velocidade e **parada automática** ao concluir a meta.
  - Controles durante o treino (`− Degrau`, `↺ Repetir`, `+ Degrau`, `Reiniciar`) e acompanhamento de último treino e melhor `%` atingida.
- **Player, Mixer e Ergonomia:**
  - Padrão limpo: **somente tablatura**, **1 trilha visível** e **rolagem horizontal**, reproduzindo a banda completa por padrão.
  - **Zoom rápido** na barra principal (`50%` a `200%`, passos de `10%` + reset), salvo por dispositivo.
  - Menu secundário com notação (*Só Tab / Partitura + Tab / Só Partitura*), layout (*Horizontal / Página*), diagramas de acordes, letras, transposição (`-12` a `+12` semitons), **Mixer por trilha** (Volume, Mute e Solo), metrônomo, count-in e importação de **SoundFont customizado** (`.sf2` / `.sf3`).
  - **Dark Mode** padrão + **Light Mode** sincronizado com as cores do alphaTab, **Screen Wake Lock** durante reprodução e **Exportar / Importar backup** (workouts + tablaturas vinculadas) para sincronizar entre dispositivos.
- **Exemplos embutidos:** 2 exercícios livres em AlphaTex (*Aquecimento Cromático* e *Groove Pentatônico em Lá Menor* com guitarra + baixo) prontos para teste imediato offline.

---

## Formatos Suportados

Todos os formatos aceitos pelo alphaTab:

- **Guitar Pro:** `.gp`, `.gp3`, `.gp4`, `.gp5`, `.gpx`, `.gtp`
- **MusicXML:** `.xml`, `.musicxml`, `.mxl`
- **Outros:** `.cap`, `.tex` (AlphaTex)

Você pode abrir arquivos pelo botão **Abrir Tablatura**, arrastando e soltando (**Drag & Drop**) na janela ou diretamente pelo sistema operacional quando o PWA estiver instalado (**File Handling API**).

---

## Pré-requisitos

- **Node.js** `>= 20.19` (testado em Node `24.x`)
- **npm** `>= 10`

---

## Como Construir e Executar

### 1. Instalar dependências

```bash
npm install
```

### 2. Rodar em modo de desenvolvimento

```bash
npm run dev
```

Abre o servidor Vite com recarregamento instantâneo. O plugin `@coderline/alphatab-vite` copia automaticamente `font/` e `soundfont/` para `public/` (ignorados no `.gitignore`).

### 3. Executar testes unitários (Vitest)

```bash
# Execução única
npm test

# Modo watch
npm run test:watch
```

### 4. Build de produção (TypeScript + Vite + PWA)

```bash
npm run build
```

Este comando executa `tsc --noEmit` (checagem estrita de tipos) e em seguida `vite build`, gerando em `dist/`:

- Bundle minificado da aplicação + chunks separados do Web Worker e AudioWorklet do alphaTab
- `dist/manifest.webmanifest`
- `dist/sw.js` (Service Worker gerado pelo `vite-plugin-pwa` com precache offline de fontes `Bravura` e `sonivox.sf2`)

### 5. Pré-visualizar o build de produção (testar PWA e modo offline)

```bash
npm run preview
```

Para testar o funcionamento **100% offline**:

1. Abra a URL exibida pelo `npm run preview` no navegador (Chrome/Edge).
2. Aguarde alguns segundos para o Service Worker finalizar o pré-cache (verificável em *DevTools → Application → Service Workers*).
3. Ative a opção **Offline** em *DevTools → Network* e recarregue a página — o app abrirá normalmente e tocará os exemplos embutidos ou tablaturas já abertas com áudio sintetizado.

---

## Instalação como PWA

Ao publicar a pasta `dist/` em qualquer servidor estático com **HTTPS** (ou via `localhost` / `127.0.0.1`):

- **Desktop (Chrome / Edge):** clique no ícone de instalação na barra de endereços.
- **Android (Chrome):** menu `⋮` → *Instalar aplicativo* / *Adicionar à tela inicial*.
- **iOS / iPadOS (Safari):** botão *Compartilhar* → *Adicionar à Tela de Início*.

---

## Atalhos de Teclado (Desktop)

| Tecla | Ação |
| --- | --- |
| `Espaço` | Reproduzir / Pausar |
| `←` / `→` | Compasso anterior / Próximo compasso |
| `+` / `↑` | Aumentar velocidade (+5%) |
| `-` / `↓` | Reduzir velocidade (−5%) |
| `L` | Ativar / desativar loop |
| `M` | Ativar / desativar metrônomo |

---

## Estrutura do Projeto

```text
├── AGENTS.md                 # Especificação de produto e diretrizes técnicas
├── IMPLEMENTATION_PLAN.md    # Plano arquitetural e de fases
├── index.html
├── vite.config.ts            # Vite + @coderline/alphatab-vite + vite-plugin-pwa
├── public/
│   ├── favicon.svg
│   └── icons/                # Ícones PNG do PWA (192, 512 e maskable)
└── src/
    ├── main.ts               # Bootstrap e registro do Service Worker
    ├── app/                  # Orquestração da aplicação (AppController)
    ├── fretboard/            # Mapeamento musical e renderizador SVG do braço
    ├── player/               # Wrapper do alphaTab, mixer e temas Dark/Light
    ├── samples/              # Exercícios embutidos em AlphaTex
    ├── storage/              # IndexedDB, SHA-256, SoundFont customizado e backup JSON
    ├── styles/               # Tokens CSS e estilos modulares responsivos
    ├── types/                # Interfaces TypeScript
    ├── ui/                   # Tela Inicial, Player, Drawer de Opções, Painel de Workout e Toast
    ├── utils/                # Wake Lock, atalhos de teclado e formatadores
    └── workouts/             # Máquina de estados dos Workouts progressivos
```

---

## Stack Técnica

- **Linguagens:** HTML5, TypeScript puro (Vanilla TS) e CSS moderno (sem frameworks pesados)
- **Tablatura & Síntese:** [`@coderline/alphatab`](https://alphatab.net/) + `@coderline/alphatab-vite`
- **Build & PWA:** [Vite](https://vite.dev/) + [`vite-plugin-pwa`](https://vite-pwa-org.netlify.app/)
- **Testes:** [Vitest](https://vitest.dev/) + `fake-indexeddb`

---

## Licença

Este projeto está licenciado sob a **GNU General Public License v3.0 (GPLv3)** — consulte o arquivo [LICENSE](./LICENSE) ou [gnu.org/licenses/gpl-3.0](https://www.gnu.org/licenses/gpl-3.0.html) para mais detalhes.
