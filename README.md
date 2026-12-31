# Workout Tabs

Tocador (não editor) de tablaturas no estilo TuxGuitar, responsivo (testado em desktop, notebook, tablet e celular), instalável para uso offline e com áudio sintetizado via **[alphaTab](https://alphatab.net/)**.

---

## Disponibilidade

O aplicativo pode ser utilizado online (e opcionalmente instalado para uso offline) em **[https://lucashn.github.io/workout_tabs](https://lucashn.github.io/workout_tabs/)**.

---

## Principais Recursos

- Suporte a maioria dos formatos de tablatura
- Quando instalado, funciona offline
- Visualização do compasso no braço do instrumento quando aplicável
- Suporte a Workouts: marque um laço de repetição entre dois compassos, configure os ciclos e
um aumento progressivo de velocidade e salve como um exercício que pode ser carregado de forma rápida
- Visualização configurável
- Suporte a metrônomo e pré-contagem
 guitarra + baixo) prontos para teste imediato offline
 - Suporte a atalhos de teclado quando executado em um desktop

---

## Formatos Suportados

Todos os formatos aceitos pelo alphaTab:

- **Guitar Pro:** `.gp`, `.gp3`, `.gp4`, `.gp5`, `.gpx`, `.gtp`
- **MusicXML:** `.xml`, `.musicxml`, `.mxl`
- **Outros:** `.cap`, `.tex` (AlphaTex)

---

## Pré-requisitos

Para construir o aplicativo é necessário:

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

## Tecnologias

- **Linguagens:** HTML, TypeScript e CSS
- **Tablatura & Síntese do som:** [`@coderline/alphatab`](https://alphatab.net/) + `@coderline/alphatab-vite`
- **Build & PWA:** [Vite](https://vite.dev/) + [`vite-plugin-pwa`](https://vite-pwa-org.netlify.app/)
- **Testes:** [Vitest](https://vitest.dev/) + `fake-indexeddb`

---

## Licença

Este projeto está licenciado sob a GNU General Public License v3.0 (GPLv3) — consulte o arquivo [LICENSE](./LICENSE) ou [gnu.org/licenses/gpl-3.0](https://www.gnu.org/licenses/gpl-3.0.html) para mais detalhes.

## Autoria

Desenvolvido por Lucas Hermann Negri (**[github.com/lucashn](github.com/lucashn)**). Baseado no
excelente **[alphaTab](https://alphatab.net/)** e implementado com o uso do Gemini.