# Plano de Implementação — Workout Tabs (PWA Tablature Player)

Este plano detalha a arquitetura, os módulos, os contratos de dados e a sequência de implementação do **Workout Tabs**, seguindo estritamente as decisões consolidadas em [AGENTS.md](./AGENTS.md).

---

## 1. Visão Arquitetural

O aplicativo será estruturado como uma SPA leve em **Vanilla TypeScript + CSS moderno**, empacotada com **Vite**, **`@coderline/alphatab-vite`** e **`vite-plugin-pwa`**, dividida em camadas desacopladas para manter alta performance em celulares/tablets e facilitar testes unitários da lógica crítica (armazenamento, mapeamento musical do braço e máquina de estados dos workouts).

```mermaid
flowchart TD
    UI["Camada de UI (src/ui/*)<br/>HomeView • PlayerView • OptionsDrawer • WorkoutPanel • AboutModal"]
    State["Estado da Sessão (src/app/appController.ts)<br/>Roteamento de Views • Preferências • Backing Track • WakeLock • Atalhos"]
    Player["Motor de Tablatura & Áudio (src/player/)<br/>AlphaTabController • Mixer • BackingTrack • WebAudioCountIn • Tema • Zoom"]
    Fretboard["Braço SVG (src/fretboard/)<br/>NoteMapper • FretboardView • Auto-Scroll rAF"]
    Workouts["Motor de Workouts (src/workouts/)<br/>WorkoutEngine (FSM) • Count-in (Nativo / Web Audio) • Progresso"]
    Storage["Persistência Offline (src/storage/)<br/>IndexedDB v3 • SHA-256 • BackingTrackStore • SoundFont • Backup JSON"]
    Samples["Exemplos Embutidos (src/samples/)<br/>2 Exercícios em AlphaTex"]

    UI --> State
    State --> Player
    State --> Fretboard
    State --> Workouts
    State --> Storage
    State --> Samples
    Player -- "playedBeatChanged / position / finished" --> Fretboard
    Player -- "playedBeatChanged / position / finished" --> Workouts
    Workouts -- "speed / range / countIn / play / stop" --> Player
    Workouts -- "atualiza lastPracticedAt" --> Storage
```

---

## 2. Estrutura de Diretórios e Arquivos

```text
c:\dev\workout_tabs\
├── AGENTS.md
├── IMPLEMENTATION_PLAN.md
├── README.md
├── LICENSE                       # GNU GPLv3
├── .github/
│   └── workflows/
│       └── deploy.yml            # Deploy automático no GitHub Pages
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── public/
│   ├── icons/                      # Ícones PWA (192x192, 512x512, maskable, apple-touch)
│   └── favicon.svg
└── src/
    ├── main.ts                     # Bootstrap, registro SW, PWA File Handling launchQueue
    ├── styles/
    │   ├── tokens.css              # Variáveis CSS (Dark Mode padrão + Light Mode)
    │   ├── base.css                # Reset, tipografia, utilitários touch-friendly
    │   ├── home.css                # Tela Inicial (Recentes / Workouts / Dropzone)
    │   ├── player.css              # Header, viewport horizontal alphaTab, barra transporte
    │   ├── fretboard.css           # Estilização do SVG do braço e estados ativo/compasso
    │   └── drawer.css              # Drawer de opções, mixer e modal/painel de workout
    ├── types/
    │   └── models.ts               # Interfaces de TabRecord, BackingTrack, Workout, Preferences, Backup
    ├── storage/
    │   ├── db.ts                   # Wrapper tipado do IndexedDB v3 (tabs, tabBlobs, workouts, assets, backingTracks, libraryFolders)
    │   ├── hash.ts                 # SHA-256 (Web Crypto + fallback puro FIPS 180-4) e generateId()
    │   ├── tabRepository.ts        # CRUD de tabs/blobs, deduplicação e política de retenção
    │   ├── workoutRepository.ts    # CRUD de workouts + atualização de progresso
    │   ├── backingTrackStore.ts    # Referências de backing track (sem bytes), handles FS Access e pastas de biblioteca
    │   ├── soundfontStore.ts       # Salvar/carregar/remover SoundFont customizado (.sf2/.sf3)
    │   ├── preferences.ts          # localStorage (zoom 150%/100% phone, masterVolume 200%, tema, braço)
    │   └── backup.ts               # Exportação e importação JSON (workouts + tabs base64 + refs leves de backing track)
    ├── samples/
    │   └── builtInTabs.ts          # 2 exercícios livres em AlphaTex (< 2 KB)
    ├── player/
    │   ├── alphaTabController.ts   # Wrapper completo do AlphaTabApi (render, backing track, syncPoints, tema, zoom, range)
    │   ├── countInPlayer.ts        # Count-in de 1 compasso via Web Audio API (Workouts com backing track)
    │   ├── speedUtils.ts           # Passos de velocidade com arredondamento em múltiplos de 5% e clamp
    │   ├── themeColors.ts          # Paletas de RenderingResources (Dark / Light) para alphaTab
    │   └── mixerController.ts      # Volume, Mute, Solo por trilha, Metrônomo e Count-in
    ├── fretboard/
    │   ├── musicTheory.ts          # Mapeamento MIDI/corda/casa -> nome da nota (C, C#, D...)
    │   ├── barNoteExtractor.ts     # Extrai posições do compasso atual + notas ativas do beat
    │   └── fretboardView.ts        # Renderizador SVG otimizado (diff de classes + auto-scroll rAF)
    ├── workouts/
    │   └── workoutEngine.ts        # Máquina de estados (degraus, repetições, count-in nativo/Web Audio, parada)
    ├── utils/
    │   ├── device.ts               # Detecção de smartphone e orientação paisagem
    │   ├── fileIntake.ts           # Drag & Drop (arquivos/pastas via FS Access) e PWA launchQueue
    │   ├── fileReader.ts           # Leitura binária com fallback para FileReader (Google Drive/Android)
    │   ├── wakeLock.ts             # Gerenciador Screen Wake Lock API
    │   ├── keyboardShortcuts.ts    # Atalhos de teclado (Desktop, incl. Home -> Rewind e Esc -> fechar modais)
    │   ├── tooltips.ts             # Tooltips flutuantes globais (desktop hover)
    │   └── formatters.ts           # Formatação de BPM, tempo, datas relativas (PT-BR)
    ├── ui/
    │   ├── overlayPanel.ts         # Controlador base de overlays/drawers/modais sem flicker + Esc
    │   ├── homeView.ts             # Tela inicial: abas Recentes / Workouts, pastas vinculadas, busca, upload/D&D
    │   ├── playerView.ts           # Barra superior (+ botão 🎵 / banner reconexão), zoom, velocidade custom, transporte
    │   ├── optionsDrawer.ts        # Menu secundário (notação, layout, mixer + backing track, braço, tema)
    │   ├── loopWorkoutPanel.ts     # Seleção A-B (Definir A/B, -/+), formulário e barra de treino
    │   ├── aboutModal.ts           # Diálogo Sobre (versão única __APP_VERSION__, licença GPLv3, créditos)
    │   └── toast.ts                # Feedbacks visuais discretos (ex: conclusão de workout, backup)
    └── app/
        └── appController.ts        # Orquestração entre views, player, backing track, fretboard, workouts e storage
```

---

## 3. Decisões Técnicas Críticas & Detalhes de Implementação

### 3.1 Configuração Vite + alphaTab + PWA 100% Offline
- **Dependências:**
  - Produção: `@coderline/alphatab`
  - Desenvolvimento: `vite`, `typescript`, `@coderline/alphatab-vite`, `vite-plugin-pwa`, `vitest`
- **Plugin `@coderline/alphatab-vite`:** copia automaticamente fontes musicais (`Bravura`), `sonivox.sf2` e empacota Web Worker + AudioWorklet sem dependência de CDN.
- **Precache no `vite-plugin-pwa` (Workbox) e Deploy:**
  - `base: './'`, `start_url: './'` e `scope: './'` no `vite.config.ts` para funcionar diretamente no GitHub Pages (`.github/workflows/deploy.yml`).
  - Configurar `workbox.maximumFileSizeToCacheInBytes: 10 * 1024 * 1024` (evita rejeição de arquivos grandes).
  - Incluir `globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,woff,sf2,wasm}']` e `globIgnores: ['**/soundfont/default.sf3', '**/soundfont/sonivox.sf3', '**/font/Bravura.svg', '**/*.txt', '**/*.md']` para manter o precache enxuto (~3,9 MB, 19 entradas).
  - Registrar `file_handlers` no Web App Manifest para extensões `.gp`, `.gp3`, `.gp4`, `.gp5`, `.gpx`, `.gtp`, `.xml`, `.musicxml`, `.mxl`, `.cap`, `.tex` e consumir `window.launchQueue` em `src/app/appController.ts`.
- **Entrada via Google Drive / Mobile (`src/app/appController.ts`):**
  - `<input type="file">` com `accept` incluindo `application/octet-stream` (sem `*/*`, que faz o Android pedir permissão de câmera/microfone).
  - Função `readFileAsArrayBuffer()` com fallback para `FileReader` quando `file.arrayBuffer()` falhar em *ContentProviders* externos.
- **SoundFont customizado:** Ao carregar a aplicação, verificar se há um `ArrayBuffer` salvo em `soundfontStore`. Se houver, carregá-lo via `api.loadSoundFont(uint8Array, false)`; caso contrário, usar `${import.meta.env.BASE_URL}soundfont/sonivox.sf2`.

### 3.2 Modelo de Dados (IndexedDB — Banco `workout-tabs-db`, v3)
1. **Store `tabs`** (`keyPath: 'id'` — hash SHA-256 hex do conteúdo binário, somente metadados leves):
   - `id: string`
   - `fileName: string`
   - `title: string`, `artist: string`, `album: string`
   - `tracks: Array<{ index: number; name: string; isPercussion: boolean; stringCount: number }>`
   - `barCount: number`
   - `inRecents: boolean` (permite remover de "Recentes" sem apagar o arquivo se ainda houver workouts vinculados!)
   - `lastOpenedAt: number`, `createdAt: number`
   - `isBuiltIn?: boolean`
   - `backingTrack?: { fileName: string; offsetMs: number; updatedAt: number }` (metadados leves para badge na lista e backup; **nunca** guarda bytes do áudio)
2. **Store `tabBlobs`** (`keyPath: 'id'` — separado de `tabs` na migração v1 → v2):
   - `id: string`, `data: ArrayBuffer` (binário original da tablatura ou UTF-8 do AlphaTex, carregado apenas ao abrir a tablatura ou exportar backup)
3. **Store `workouts`** (`keyPath: 'id'`, índice `byTabId` em `tabId`):
   - `id: string` (`generateId()`)
   - `tabId: string`
   - `name: string`
   - `trackIndex: number`
   - `startBar: number` (1-indexed), `endBar: number` (1-indexed)
   - `startSpeed: number` (ex: `50`), `targetSpeed: number` (ex: `100`)
   - `stepPercent: number` (ex: `5`), `repeatsPerStep: number` (ex: `3`)
   - `metronomeEnabled: boolean`
   - `muteSelectedTrack: boolean`
   - `lastPracticedAt: number | null`
   - `createdAt: number`, `updatedAt: number`
4. **Store `assets`** (`keyPath: 'key'`):
   - `{ key: 'customSoundFont', fileName: string, data: ArrayBuffer, updatedAt: number }`
5. **Store `backingTracks`** (`keyPath: 'tabId'`, adicionado na v3):
   - `{ tabId: string, fileName: string, offsetMs: number, handle?: FileSystemFileHandle, updatedAt: number }` — guarda somente referência/handle e offset, **zero bytes de áudio**.
6. **Store `libraryFolders`** (`keyPath: 'id'`, adicionado na v3):
   - `{ id: string, name: string, handle: FileSystemDirectoryHandle, addedAt: number }` — pastas vinculadas no Desktop Chromium para auto-detecção recursiva de `<mesmo_nome>.mp3`.

- **`localStorage` (`workout-tabs:prefs:v1`):** `theme` (`'dark'`), `zoom` (padrão **`1.5`** em desktop/tablet, **`1.0`** em celular; faixa `0.5–2.0`), `masterVolume` (padrão **`2.0`**, faixa `0–3.0`), `fretboardVisible` (`false` por padrão em celular), `fretboardLabelMode`, `fretboardLeftHanded`.
- **Fallback para HTTP na rede local (`src/storage/hash.ts`):** quando `crypto.subtle` não está disponível (contexto não-seguro) ou lança exceção, `sha256Hex()` usa implementação pura em TypeScript (FIPS 180-4); `generateId()` faz fallback para `crypto.getRandomValues` / UUID v4 quando `crypto.randomUUID` não existe.
- **Política de retenção:**
   - Ao remover uma tablatura de **Recentes**: consultar workouts com `tabId`. Se houver workouts, apenas marca `inRecents = false` (o binário em `tabBlobs` e o vínculo em `backingTracks` permanecem disponíveis para os workouts); se não houver workouts, exclui `tabs`, `tabBlobs` e `backingTracks`.
   - Ao excluir um **Workout**: se não restarem workouts para aquele `tabId` e `inRecents === false`, remove `tabs`, `tabBlobs` e `backingTracks` órfãos.

### 3.3 Motor do Braço da Guitarra / Baixo (`src/fretboard/`)
- **Compatibilidade com o modelo do alphaTab:**
  - Detectar se a trilha é um instrumento com trastes via `stave = track.staves[0]` (`!stave.isPercussion && stave.stringTuning.tunings.length > 0`). Caso contrário, ocultar o painel do braço automaticamente.
  - Convenção verificada no `@coderline/alphatab` 1.10+: `note.string` é 1-indexed a partir da corda grave (`1` = bordão), enquanto `staff.tuning[0]` é a corda mais aguda (linha superior da tablatura). O mapeamento `visualRow = stringCount - note.string` alinha perfeitamente corda, tablatura e `tuning[visualRow]`.
  - Calcular o nome da nota (`C`, `C#`, `D`, ..., `B`) usando `note.realValue` (que já contabiliza afinação da corda, casa e capo/transposição) ou `tuning[visualRow] + note.fret + capo + transpose`.
- **Performance em mobile (zero redraw por beat):**
  - **Camada estática (reconstruída só quando troca de trilha, nº de cordas, nº máximo de casas ou modo canhoto):** fundo chumbo, pestana (nut), trastes metálicos, marcações (casas 3, 5, 7, 9, dupla 12, 15, 17, 19, 21, dupla 24) e linhas das cordas (espessura gradual de aguda para grave).
  - **Camada do compasso (reconstruída só quando muda o `barIndex`):** renderiza círculos escuros (`#1e1e22`, borda sutil, texto branco) para cada par único `(visualRow, fret)` tocado no compasso atual, exibindo nome da nota (padrão) ou nº da casa.
  - **Destaque do beat atual (atualizado a cada `playedBeatChanged`):** apenas alterna a classe CSS `.fret-note--active` (fundo laranja `#f59e0b` / `#fb923c`, leve glow/scale) nos nós `<g data-key="row:fret">` correspondentes às notas tocadas no beat atual.
  - **Auto-scroll em telas estreitas:** quando o container do braço possui `scrollWidth > clientWidth`, calcula a casa média (centro de massa) das notas do compasso atual e executa `container.scrollTo({ left: targetX, behavior: 'smooth' })`.

### 3.4 Máquina de Estados do Workout (`src/workouts/workoutEngine.ts`)
Fluxo determinístico para garantir **count-in de 1 compasso entre degraus** e **parada automática na meta**:

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> PlayingStep : start(workout)
    PlayingStep --> PlayingStep : loop wrap (rep < repeatsPerStep)
    PlayingStep --> TransitionCountIn : playerFinished na última rep (speed < targetSpeed)
    TransitionCountIn --> PlayingStep : novo playbackSpeed + countInVolume + play()
    PlayingStep --> Completed : playerFinished na última rep (speed >= targetSpeed)
    PlayingStep --> Paused : pause()
    Paused --> PlayingStep : resume()
    Completed --> Idle : stop / reset
```

- **Mecânica exata com o alphaTab:**
  - Converte `[startBar, endBar]` (1-indexed) para `PlaybackRange { startTick, endTick }` consultando `score.masterBars[startBar - 1].start` até o fim de `score.masterBars[endBar - 1]`.
  - Aplica `metronomeVolume` e mute da trilha conforme preferências do workout.
  - Para cada degrau de velocidade `currentSpeed`:
    - Se `currentRepeat < repeatsPerStep`: mantém `api.isLooping = true` para transição contínua sem pausa entre repetições do **mesmo** degrau.
    - Detecta conclusão de repetição no wrap-around do tick (`prevTick` perto de `endTick` → `currentTick` perto de `startTick`) e incrementa `currentRepeat`.
    - Quando `currentRepeat === repeatsPerStep`: seta `api.isLooping = false` para que o alphaTab finalize exatamente no `endTick` e emita `playerFinished`.
  - No `playerFinished` da última repetição:
    - Atualiza `lastPracticedAt = Date.now()`.
    - Se `currentSpeed >= targetSpeed`: muda estado para `Completed`, mantém reprodução parada e dispara notificação visual ("Workout concluído!").
    - Caso contrário: calcula `nextSpeed = Math.min(targetSpeed, currentSpeed + stepPercent)`, define `api.playbackSpeed = nextSpeed / 100`, reposiciona `api.tickPosition = startTick`, ajusta `api.isLooping = (repeatsPerStep > 1)` e executa **count-in de 1 compasso no novo andamento**:
      - Sem backing track ativo: usa o count-in nativo do alphaTab (`api.countInVolume = 1`) e chama `api.play()`.
      - Com backing track ativo (`isBackingTrackActive()`): dispara `WebAudioCountInPlayer` (1 compasso de cliques Web Audio no BPM efetivo e fórmula do compasso inicial) e chama `api.play()` imediatamente ao término (cancelável via `pause`/`stop`/`exit`).

### 3.6 Backing Track Sincronizado (`src/storage/backingTrackStore.ts`, `src/player/alphaTabController.ts`)
- **Carregamento sob demanda:** o conteúdo do arquivo de áudio **nunca** é salvo no IndexedDB; a leitura do `File` / `FileSystemFileHandle` só acontece quando a tablatura é aberta no player.
- **Auto-detecção de `<mesmo_nome>.mp3`:**
  - Seleção múltipla ou Drag & Drop (de arquivos ou de pasta) pareia automaticamente cada tablatura com um `.mp3` de mesmo nome base (case-insensitive).
  - No Desktop Chromium, pastas vinculadas (`libraryFolders`) são varridas recursivamente para localizar `<mesmo_nome>.mp3` (ou o `fileName` vinculado em backup/importação).
- **Anexo manual:** disponível no Mixer para a tablatura aberta, aceitando `.mp3`, `.wav`, `.ogg`, `.m4a`, `.flac` (sem `*/*`).
- **Integração com `@coderline/alphatab`:**
  - Player configurado com `PlayerMode.EnabledBackingTrackWithSynthesizer`: mixa backing track + sintetizador por padrão quando há áudio externo ou embutido em `.gp`, com controles independentes (`isMediaEnabled`, `mediaVolume`, `isSynthesizerEnabled`, `synthesizerVolume`).
  - Sincronização respeita `syncPoints` nativos de arquivos `.gp`; quando ausentes, aplica `offsetMs` via `AutomationType.SyncPoint` (`SyncPointData`) em `masterBars[0]` + `api.updateSyncPoints()`, salvo no vínculo da tablatura.
  - Transposição de áudio (semitons) atua apenas no pitch do sintetizador (`changeTrackTranspositionPitch`) e é automaticamente zerada/desabilitada enquanto o backing track estiver ativo (`mediaEnabled`).
  - Ao reabrir uma tablatura cujo áudio precise de permissão (Desktop) ou nova seleção (mobile/outros navegadores), a tablatura abre normalmente com sintetizador e exibe um banner discreto e o botão `🎵` para reconexão em 1 clique.
  - **Ações rápidas durante o treino:**
    - *Repetir degrau:* zera `currentRepeat = 1` no `currentSpeed` atual.
    - *Voltar degrau:* reduz `stepPercent` (mínimo `startSpeed`), zera repetição e aplica count-in.
    - *Avançar degrau:* soma `stepPercent` (máximo `targetSpeed`), zera repetição e aplica count-in.
    - *Reiniciar:* volta para `startSpeed`, repetição `1/N`.

### 3.5 Seleção Híbrida de Compassos (A–B), Zoom, Rolagem, Áudio e UI
- **Desktop:** habilitar seleção de range nativa do alphaTab (`enableUserInteraction: true`) e escutar `playbackRangeChanged` para sincronizar automaticamente os inputs `startBar` / `endBar`.
- **Mobile / Tablet:** no painel de Loop/Workout, oferecer botões **"Definir A"** e **"Definir B"** que capturam o compasso atual do cursor (`currentBar`), evitando conflito com o gesto de arrastar para rolar horizontalmente.
- **Steppers A–B simétricos (todos os dispositivos):** `.field-group .stepper` ocupa `100%` da coluna (`flex: 1` no `<input>`, botões `−`/`+` fixos de `42px` nas pontas e spinners nativos ocultados), com validação (`1 <= startBar <= endBar <= barCount`).
- **Zoom:** `api.settings.display.scale` variando de `0.5` a `2.0` (passos de `0.1`), **padrão e reset em `150%` (`1.5`)** na barra principal, persistido em `localStorage`.
- **Recuo horizontal de leitura:** em `LayoutMode.Horizontal`, usar `ScrollMode.Continuous` com `scrollOffsetX` negativo dinâmico (`-clamp(80, 280 * zoom, 30% da viewport)`), mantendo o compasso anterior à esquerda, o compasso atual logo em seguida e os próximos à direita. Recalcular em `resize` e ao mudar o zoom.
- **Troca limpa entre tablaturas:** `core.enableLazyLoading = false`, zerar `scrollLeft`/`scrollTop` antes de carregar, usar `api.load(bytes, [0])` / `api.tex(tex, [0])` (sem `renderTracks` redundante em `scoreLoaded`) e aguardar `postRenderFinished` antes de ocultar o overlay de carregamento.
- **Volume geral (Boost):** `api.masterVolume` configurado com padrão **`2.0` (200%)** e slider de `0%` a `300%` no topo do Mixer, compensando o baixo ganho do `sonivox.sf2`.
- **Rewind (`⏮`):** botão imediatamente à esquerda do Play/Pause (e atalho `Home`), voltando ao compasso `1`, início do loop `A–B` ou repetindo o degrau atual no Workout.
- **Menu lateral fixo e Ergonomia:** `.drawer-panel` com largura fixa (`min(100vw, 400px)`), `scrollbar-gutter: stable`, casca externa criada uma única vez (animação apenas em `.is-opening` na abertura, `scrollTop` preservado em atualizações), fonte base `16.5px` e tooltips flutuantes globais em PT-BR (`src/utils/tooltips.ts`, ativos somente em `hover: hover` + `pointer: fine`).

---

## 4. Fases de Implementação (Concluídas)

Todas as fases 1–7 e os ajustes pós-uso (layout dos steppers A–B, recarga limpa da segunda tablatura, `scrollOffsetX` horizontal, licença GPLv3, deploy GitHub Pages, fallback SHA-256/UUID para HTTP em LAN, abertura via Google Drive sem `*/*`, boost de `masterVolume`, drawer de largura fixa, tipografia `16.5px`, zoom padrão `150%`, botão Rewind e tooltips globais) estão implementados.

### Fase 1 — Setup, Build, PWA e Design System Base
- Inicializar `package.json`, `tsconfig.json`, `vite.config.ts` (com `@coderline/alphatab-vite` e `vite-plugin-pwa`).
- Criar ícones SVG/PNG do PWA, `index.html` (meta viewport, theme-color, título em PT-BR) e manifest completo com `file_handlers`.
- Criar CSS modular (`tokens.css`, `base.css`) com Dark Mode padrão e Light Mode completo.

### Fase 2 — Camada de Persistência Offline & Exemplos Embutidos
- Implementar `hash.ts`, `db.ts`, `tabRepository.ts`, `workoutRepository.ts`, `soundfontStore.ts`, `preferences.ts` e `backup.ts`.
- Criar os 2 exercícios embutidos em AlphaTex (`builtInTabs.ts`):
  1. *Aquecimento Cromático / Spider Exercise* (guitarra 6 cordas, ideal para treinar aceleração progressiva em workout).
  2. *Groove Pentatônico + Baixo* (2 trilhas: guitarra + baixo, ideal para testar seletor de trilha, mixer/backing track e braço de 6 e 4 cordas).

### Fase 3 — Motor alphaTab, Mixer, Tema e Zoom
- Implementar `alphaTabController.ts`, `themeColors.ts` e `mixerController.ts`.
- Configurar estado padrão: `StaveProfile.Tab`, 1 trilha selecionada, `LayoutMode.Horizontal`, áudio de todas as trilhas ativo.
- Suportar troca dinâmica de tema (atualizando `settings.display.resources` do alphaTab), zoom (`0.5`–`2.0`), notação, layout, acordes, letras, transposição e carregamento de SoundFont customizado.

### Fase 4 — Visualização do Braço SVG (Fretboard)
- Implementar `musicTheory.ts`, `barNoteExtractor.ts` e `fretboardView.ts`.
- Fidelidade visual à referência: braço cinza chumbo, pestana, trastes, marcações, corda aguda no topo, notas do compasso em círculos escuros com nome da nota e beat ativo em laranja.
- Implementar alternância nome da nota vs nº da casa, modo canhoto, ocultação automática para bateria/sem trastes e auto-centralização suave em telas estreitas.

### Fase 5 — Motor de Workouts Progressivos
- Implementar `workoutEngine.ts` com toda a lógica de degraus, contagem de repetições, count-in de 1 compasso obrigatório nas trocas de velocidade, parada automática ao concluir e registro de `lastPracticedAt`.

### Fase 6 — Interface Completa (Views, Drawer, Ergonomia)
- **Tela Inicial (`homeView.ts`):** abas **Recentes** (busca, remoção segura, exemplos) e **Workouts** (cards com detalhes e botão iniciar direto), botão abrir arquivo, Drag & Drop global e botão importar/exportar backup.
- **Tela do Player (`playerView.ts`):** barra superior compacta (voltar, título, seletor rápido de trilha, zoom `- / 100% / +`, toggle braço, botão menu), painel do braço, viewport horizontal do alphaTab, barra de workout ativa (quando em treino) e barra de transporte inferior touch-friendly (play/pause, parar, compasso atual, velocidade, loop, botão Workout).
- **Menu Secundário (`optionsDrawer.ts`):** notação, layout, diagramas de acordes, letras, transposição, mixer por trilha (volume/mute/solo), metrônomo, count-in, opções do braço, tema (Escuro/Claro), SoundFont customizado e backup.
- **Painel/Modal de Loop & Workout (`loopWorkoutPanel.ts`):** controles A–B híbridos, parâmetros do workout, salvar/editar/excluir múltiplos workouts da música atual.
- **Ergonomia (`wakeLock.ts`, `keyboardShortcuts.ts`, `toast.ts`):** Wake Lock automático durante playback, atalhos de teclado no desktop e feedbacks visuais.

### Fase 7 — Polimento, Testes e Verificação Offline/Responsiva
- Escrever testes unitários (Vitest) para os módulos puros críticos.
- Validar build de produção (`npm run build`), precache do Service Worker e funcionamento offline.
- Testar fluxos completos em desktop e viewport mobile/tablet.

---

## 5. Plano de Verificação

### Testes Automatizados (Vitest)
1. **`src/fretboard/musicTheory.test.ts`:**
   - Validar mapeamento de corda + casa → nome da nota em afinação padrão (6 cordas), Drop D, guitarra 7 cordas, baixo 4/5 cordas e com capo/transposição.
   - Validar deduplicação de posições no compasso e extração das notas ativas do beat.
2. **`src/workouts/workoutEngine.test.ts`:**
   - Simular um player mockado para verificar: progressão de degraus (`50% → 55% → ... → 100%`), contagem exata de repetições (`1/3, 2/3, 3/3` mesmo quando o alphaTab dispara `playerFinished` a cada passagem do loop), disparo obrigatório de count-in nativo ou externo (Web Audio com backing track) a cada mudança de velocidade, restauração de estado em `exit()`, parada automática após concluir a última repetição em `targetSpeed`, e ações de *Repetir / Voltar / Avançar / Reiniciar degrau*.
3. **`src/storage/storage.test.ts` e `src/storage/backingTrackStore.test.ts` (com `fake-indexeddb`):**
   - Validar determinismo do SHA-256 e equivalência exata do fallback puro (`sha256HexFallback`) + formato UUID v4 (`generateId`), migração v1 → v2 → v3 (`tabs` + `tabBlobs` + `backingTracks` + `libraryFolders`), deduplicação, política de retenção, limpeza de órfãos, pareamento automático `<nome>.mp3`, persistência apenas de referências leves (zero bytes de áudio no IndexedDB) e round-trip de backup JSON com metadados leves de backing track.
4. **`src/player/speedUtils.test.ts`, `src/storage/preferences.test.ts`, `src/utils/wakeLock.test.ts` e `src/samples/builtInTabs.test.ts`:**
   - Validar passos de velocidade com arredondamento em múltiplos de 5%, padrões de preferências em desktop/celular, ciclo de vida do Wake Lock e parsing dos exemplos em AlphaTex (`< 2 KB` no total) pelo `AlphaTexImporter` real do `@coderline/alphatab`.

### Verificação Manual e de Integração (Navegador / DevTools)
1. **Build & PWA Offline:** Executar `npm run build` + `npm run preview`, abrir no navegador, verificar no DevTools que o Service Worker instalou e pré-cacheou app shell + fontes Bravura + `sonivox.sf2`, ativar modo **Offline** no DevTools e recarregar a página confirmando abertura e reprodução de áudio de uma tablatura de exemplo.
2. **Visualização & Fretboard:** Abrir os exemplos embutidos (guitarra e baixo), confirmar padrão inicial (só tablatura, 1 trilha, layout horizontal, tema escuro), tocar e confirmar círculos escuros do compasso + destaque laranja no beat atual + sincronização em modo canhoto e modo nº da casa.
3. **Fluxo Completo de Workout:** Criar um workout curto (ex: compassos 1–2, 80% → 100%, passo 10%, 2 repetições), executar e validar o count-in de 1 compasso na mudança de 80% → 90% → 100%, os botões de pular/repetir degrau, a parada automática no final e a persistência em **Workouts** na tela inicial após recarregar a página.
4. **Responsividade:** Validar layout em desktop (1280×800), tablet (768×1024) e celular retrato (390×844), incluindo zoom 50%–200%, botões "Definir A / B" e auto-scroll suave do braço SVG.
