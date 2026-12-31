# AGENTS.md — Workout Tabs (PWA Tablature Player)

Este documento consolida a arquitetura, as decisões de produto e as diretrizes técnicas do projeto **Workout Tabs**. Todo desenvolvimento e revisão deve seguir as especificações definidas aqui.

---

## 1. Visão Geral do Projeto

- **Objetivo:** Um **tocador** (não editor) de tablaturas no estilo *Guitar Pro* / *TuxGuitar*, baseado na biblioteca **[alphaTab](https://alphatab.net/)** (`@coderline/alphatab`).
- **Formato:** Aplicativo web progressivo (**PWA**), leve, responsivo (desktop, tablet e celular) e **100% funcional offline** com áudio sintetizado.
- **Diferenciais principais:**
  1. Visualização em tempo real do **braço da guitarra / baixo** exibindo as notas usadas no compasso atual e destacando a nota/acorde ativo.
  2. **Workouts salvos:** loops configuráveis entre dois compassos com aceleração progressiva de andamento (ex.: 50% → 100%, +5% a cada 3 repetições).
- **Idioma da interface:** Português do Brasil (**PT-BR**).
- **Licença:** **GNU General Public License v3.0** (`GPL-3.0-or-later`, ver [LICENSE](./LICENSE)).
- **Hospedagem / Deploy:** Estática via **GitHub Pages** (HTTPS obrigatório para Service Worker, Wake Lock e Web Crypto API), automatizada por `.github/workflows/deploy.yml` (`npm ci` → `npm test` → `npm run build` → `dist/`).

---

## 2. Stack Técnica e Princípios Arquiteturais

- **Linguagens e Build:** **HTML + TypeScript puro (Vanilla TS) + CSS moderno**, empacotados com **Vite** e **`vite-plugin-pwa`**.
- **Sem frameworks pesados:** Não adicionar React, Vue, Angular ou bibliotecas de UI pesadas. Manter o bundle mínimo e controlar o DOM/SVG diretamente de forma modular e tipada.
- **Offline-first absoluto:**
  - Nenhuma dependência de CDN em runtime para funcionamento básico.
  - Service Worker pré-cacheando o app shell, Web Workers / AudioWorklets do alphaTab, fontes musicais (`Bravura.woff2`/`Bravura.woff`) e o SoundFont padrão (`sonivox.sf2`), ignorando assets extras não utilizados (`default.sf3`, `sonivox.sf3`, `Bravura.svg`, `.txt`, `.md`) para manter o precache enxuto (~3,9 MB).
- **Motor de tablatura e áudio:** `@coderline/alphatab` com `alphaSynth`.
  - **SoundFont padrão:** `sonivox.sf2` (~1,35 MB, distribuído com o pacote do alphaTab), embutido e pré-cacheado pelo PWA para abertura instantânea offline.
  - **SoundFont customizado:** Permitir nas configurações que o usuário importe um arquivo `.sf2` ou `.sf3` próprio (armazenado no IndexedDB), com opção de restaurar o SoundFont padrão.

---

## 3. Armazenamento Offline, Biblioteca e Entrada de Arquivos

### 3.1 Persistência Local (IndexedDB + `localStorage`)
- **IndexedDB:**
  - Armazenar os arquivos binários das tablaturas localmente, **deduplicados por hash SHA-256**, junto com metadados extraídos do score (título, artista, álbum, lista de trilhas, nº de compassos, data do último acesso).
  - Armazenar os **Workouts** vinculados ao hash/ID da tablatura.
  - Armazenar o **SoundFont customizado** (quando importado pelo usuário).
  - **Política de retenção:** Qualquer tablatura vinculada a pelo menos um Workout salvo **permanece armazenada offline automaticamente** enquanto o Workout existir (remover da lista de Recentes não pode quebrar Workouts vinculados).
- **`localStorage`:** Preferências leves por dispositivo (nível de zoom padrão **150%**, **volume geral `masterVolume` padrão 200%**, tema claro/escuro e preferências padrão do braço).
- **Compatibilidade com contextos não-seguros (HTTP em rede local):** Implementar fallback puro em TypeScript para **SHA-256 (FIPS 180-4)** quando `crypto.subtle` não estiver disponível (ou falhar) e fallback para geração de UUID v4 (`generateId`) quando `crypto.randomUUID` não estiver disponível, evitando falhas silenciosas ao testar via `npm run preview -- --host` em tablets/celulares.

### 3.2 Tela Inicial
- Duas abas ou regiões principais bem destacadas:
  1. **Recentes:** Lista das tablaturas abertas recentemente, com campo de busca e opção de remover.
  2. **Workouts:** Lista dos workouts salvos (exibindo música, nome do workout, trilha, compassos, faixa de velocidade, último treino e melhor % atingida), permitindo abrir e iniciar diretamente.

### 3.3 Entrada de Arquivos, Exemplos e Portabilidade
- **Formatos suportados:** Todos os formatos aceitos pelo alphaTab (`.gp`, `.gp3`, `.gp4`, `.gp5`, `.gpx`, `.gtp`, `.xml`, `.musicxml`, `.mxl`, `.cap`, `.tex`).
- **Formas de abertura:**
  - Seletor de arquivos nativo (`<input type="file">`) com extensões de tablatura + `application/octet-stream` para compatibilidade com **Files / Google Drive** no Android e iPadOS. **Nunca** incluir o curinga `*/*` no `accept`, pois isso faz o Android incluir Câmera e Gravador de Áudio e solicitar permissões de foto/microfone.
  - Leitura binária com fallback para `FileReader` caso `file.arrayBuffer()` falhe em algum *ContentProvider* de nuvem (como o Google Drive).
  - Drag & Drop na janela.
  - **PWA File Handling API** (`file_handlers` no manifest) para abrir tablaturas direto do sistema operacional quando o PWA estiver instalado.
- **Exemplos embutidos:** Incluir **2 exercícios/tablaturas de exemplo em AlphaTex** (< 2 KB no total, livres de direitos autorais) disponíveis para teste imediato offline.
- **Backup / Portabilidade:** Exportação e importação de arquivo de backup contendo Workouts e as tablaturas vinculadas, permitindo transferir treinos entre PC, tablet e celular.

---

## 4. Visualização da Tablatura, Áudio e Menu

### 4.1 Estado Padrão do Player
- Exibir **somente a tablatura** (`StaveProfile.Tab`).
- Exibir **1 instrumento (trilha) selecionado** por vez, com seletor rápido de trilha na barra superior.
- **Rolagem horizontal** (`LayoutMode.Horizontal`) por padrão, com **recuo horizontal (`scrollOffsetX` negativo dinâmico)** em `ScrollMode.Continuous`: proporcional ao zoom e limitado à largura da viewport, mantendo o **compasso anterior** visível à esquerda, o **compasso atual** logo em seguida e os **próximos compassos** à direita.
- **Áudio multi-faixa:** Por padrão, reproduzir **todas as trilhas da música** (banda completa) enquanto exibe apenas a tablatura da trilha selecionada.
- **Controles de transporte:** Incluir botão de **Rewind (`⏮`)** imediatamente à esquerda do Play/Pause (volta ao compasso 1, ao início do intervalo `A–B` se houver loop, ou repete o degrau atual em modo Workout).

### 4.2 Zoom
- Controle rápido de zoom diretamente na barra principal (**50% a 200%**, passos de **10%**, com **padrão e botão de reset em 150%**).
- O zoom escolhido é **persistido por dispositivo** para facilitar a leitura em tablets e celulares.

### 4.3 Menu Secundário de Opções (alphaTab e App)
Manter a interface principal limpa, agrupando as opções secundárias em um menu/drawer lateral de **largura fixa** (`min(100vw, 400px)`, `scrollbar-gutter: stable`). A estrutura do drawer deve ser mantida fixa e apenas o conteúdo interno atualizado ao clicar em opções — sem re-disparar animação de abertura, alterar largura ou perder a posição do scroll:
- **Notação:** Só Tablatura (padrão) / Partitura + Tablatura / Só Partitura (`StaveProfile`).
- **Layout:** Horizontal (padrão) vs Página (Vertical).
- **Elementos musicais:** Diagramas de acordes, Letras, Transposição (semitons).
- **Mixer e Áudio:**
  - **Volume Geral (Boost):** `0%` a `300%` (padrão **200%**, `api.masterVolume = 2.0`), compensando o baixo volume nativo do `sonivox.sf2`.
  - Controle por trilha: **Volume**, **Mute** e **Solo** (permitindo mutar a própria guitarra para tocar com o resto da banda como backing track, ou solar a trilha).
  - **Metrônomo** e **Count-in** (contagem inicial).
  - Importar/redefinir **SoundFont customizado**.
- **Opções do Braço:** Mostrar/ocultar painel, rótulo nas bolinhas (nome da nota vs nº da casa), modo canhoto.
- **Aparência e Dados:** Tema (Escuro/Claro) e Exportar/Importar backup.

---

## 5. Visualização do Braço da Guitarra / Baixo (Fretboard)

Componente **SVG customizado**, leve e sincronizado com o cursor/posição do alphaTab.

### 5.1 Visual e Comportamento Musical
- **Estética:** Braço escuro (cinza chumbo) com pestana (nut) à esquerda, trastes metálicos, marcadores de casa (bolinhas sutis nas casas 3, 5, 7, 9, dupla na 12, 15, 17, 19, 21, dupla na 24).
- **Orientação das cordas:** Igual à tablatura — **corda mais aguda no topo** (1ª corda) e **mais grave embaixo**.
- **Adaptação automática:** Ajustar dinamicamente o número de cordas e o cálculo de notas à trilha selecionada (guitarra 6/7/8 cordas, baixo 4/5/6 cordas, afinações alternativas/drop tunings, transposição/capo).
- **Modo Compasso:**
  - Exibir em **círculos escuros** (texto branco) todas as posições (corda + casa) tocadas no **compasso atual**.
  - Destacar em **laranja** a(s) nota(s) sendo tocadas no **beat atual**.
  - Rótulo padrão dentro dos círculos: **nome da nota** (ex.: `G#`, `C#`, `D`), com opção no menu para alternar para **número da casa**.
  - Opção no menu para **modo canhoto** (espelhamento horizontal das casas).

### 5.2 Visibilidade e Responsividade
- **Painel retrátil:** Visível por padrão quando a trilha ativa é um instrumento de cordas com trastes; **ocultado automaticamente** quando a trilha for percussão/bateria ou instrumento sem trastes.
- **Telas largas (desktop / tablet paisagem):** Exibir o braço completo (casas 0 a 22/24).
- **Telas estreitas (celular em retrato):** Exibir uma janela legível com **scroll horizontal livre** e **auto-centralização suave** na região de casas utilizada no compasso atual.

---

## 6. Sistema de Workouts (Loops Progressivos)

### 6.1 Seleção de Intervalo de Compassos (A–B) — Abordagem Híbrida
- **Desktop:** Arrastar diretamente sobre a tablatura para selecionar o intervalo.
- **Mobile / Tablet:** Botões rápidos **"Definir A"** e **"Definir B"** baseados no compasso atual (evitando conflito com scroll por toque).
- **Ajuste fino (todos os dispositivos):** Controles numéricos (`-` / `+` e input) de compasso inicial e compasso final no painel de Loop/Workout, ocupando 100% da largura da coluna de forma simétrica (botões fixos nas extremidades, input central flexível e sem setas nativas de `input[type="number"]`).

### 6.2 Modelo de Dados do Workout
Uma mesma música pode ter **múltiplos workouts salvos**, cada um contendo:
- `id`, `tabId` (hash da tablatura), `name` (nome customizável, ex.: *"Solo Principal"*).
- `trackIndex` (trilha/instrumento).
- `startBar` e `endBar` (compassos inicial e final, 1-indexed).
- `startSpeed` (% inicial, ex.: `50`), `targetSpeed` (% alvo, ex.: `100`), `stepPercent` (incremento %, ex.: `5`), `repeatsPerStep` (repetições por degrau, ex.: `3`).
- Preferências salvas junto ao workout: `metronomeEnabled` e `muteSelectedTrack` (ou estado de mute/solo relevante).
- Acompanhamento leve de progresso: `lastPracticedAt` (timestamp do último treino) e `bestSpeedPercent` (melhor % completada).

### 6.3 Regras de Execução do Workout
1. Inicia no `startSpeed` dentro do loop `[startBar, endBar]`.
2. Conta cada passagem completa pelo intervalo (`repetição 1/N ... N/N`).
3. **Transição de velocidade (obrigatório):** Ao finalizar a última repetição do degrau atual e avançar para a próxima velocidade, executar **sempre um count-in de 1 compasso no novo andamento** antes de iniciar a repetição, permitindo que o músico respire e absorva o novo BPM.
4. **Término automático (obrigatório):** Ao completar todas as repetições na velocidade alvo (`targetSpeed`), **parar a reprodução automaticamente**, exibir feedback visual de conclusão e atualizar `lastPracticedAt` e `bestSpeedPercent`.
5. **Controles durante o treino:** Exibir barra compacta de progresso mostrando velocidade atual (% e BPM efetivo), repetição (`X/Y`) e próximo degrau, com botões rápidos de:
   - **Repetir degrau** (zera a contagem de repetições na velocidade atual).
   - **Voltar degrau** (reduz 1 passo).
   - **Avançar degrau** (pula para o próximo passo).
   - **Reiniciar workout**.

---

## 7. Aparência, Tema e Ergonomia

- **Tema padrão:** **Dark Mode** (confortável para leitura prolongada e harmonizado com o braço escuro), com alternância para **Light Mode**. A troca de tema deve atualizar também as cores de renderização do alphaTab (cursor, notas, linhas de tablatura, fundo).
- **Responsividade e Legibilidade:** Tipografia base confortável (`16.5px`), layout fluido para desktop, tablet (paisagem/retrato) e smartphone, com controles de transporte grandes e fáceis de tocar com o dedo.
- **Tooltips:** Todos os botões devem possuir textos descritivos em PT-BR (`title`), exibidos via tooltip flutuante global (`.app-tooltip`) apenas em dispositivos com mouse (`hover: hover` e `pointer: fine`) para não interferir em touch nem sofrer corte por `overflow: hidden`.
- **Screen Wake Lock API:** Ativar automaticamente enquanto o áudio estiver tocando (e liberar ao pausar/encerrar) para impedir que a tela do celular ou tablet apague durante o estudo.
- **Atalhos de teclado (Desktop):**
  - `Espaço`: Play / Pause.
  - `Home`: Rewind (voltar ao início / compasso A / repetir degrau no workout).
  - `←` / `→`: Navegar compassos.
  - `+` / `-` (ou `↑` / `↓`): Ajustar velocidade de reprodução.
  - `L`: Ativar/desativar loop.
  - `M`: Ativar/desativar metrônomo.

---

## 8. Diretrizes de Implementação para Agentes

1. **Escopo estrito de tocador:** Não implementar recursos de edição/escrita de partituras ou tablaturas.
2. **Arquitetura modular sugerida em `src/`:**
   - `src/storage/`: IndexedDB (tabs, workouts, soundfont customizado), hash SHA-256, backup/restore JSON.
   - `src/player/`: Wrapper tipado do `alphaTab` (renderização, mixer, transporte, zoom, tema, eventos de tick/beat/bar).
   - `src/fretboard/`: Motor de mapeamento musical (compasso → notas no braço, suporte a afinações/cordas) + renderizador SVG responsivo com auto-scroll.
   - `src/workouts/`: Máquina de estados do Workout (degraus, contagem de repetições, count-in entre degraus, parada automática, atualização de progresso).
   - `src/samples/`: Tablaturas de exemplo em AlphaTex.
   - `src/utils/`: Wake Lock, atalhos de teclado, formatadores e tooltips flutuantes (`tooltips.ts`).
   - `src/ui/`: Views da Tela Inicial (Recentes / Workouts), Player, Menu de Opções, Modal/Painel de Workout e Toast.
3. **Respeito ao alphaTab em PWA:**
   - Garantir que assets do `@coderline/alphatab` (worker, worklet, fontes Bravura e `sonivox.sf2`) sejam copiados/servidos localmente no build do Vite e incluídos no precache do Service Worker.
   - **Troca de tablaturas no `@coderline/alphatab` 1.10+:** manter `core.enableLazyLoading = false`, resetar `scrollLeft`/`scrollTop` antes de carregar, passar `[0]` diretamente em `api.load(bytes, [0])` / `api.tex(tex, [0])` (evitando render duplicado dentro de `scoreLoaded`) e aguardar `postRenderFinished` para liberar o overlay de carregamento — impedindo que a tablatura anterior continue visível até o usuário dar Play.
   - **Convenção de cordas verificada:** `note.string` é 1-indexed a partir da corda grave (`1` = bordão) enquanto `staff.tuning[0]` é a corda mais aguda (topo da tablatura), portanto `visualRow = stringCount - note.string`.
4. **Cuidado com performance em mobile:** Evitar re-renderizações completas do SVG do braço a cada frame — atualizar apenas os estados/classes das notas ativas no beat atual e redesenhar o mapa do compasso apenas quando o compasso mudar.
