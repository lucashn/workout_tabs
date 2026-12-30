import type { TrackSummary } from '../types/models';

export interface BuiltInTabDefinition {
  fileName: string;
  title: string;
  artist: string;
  album: string;
  tracks: TrackSummary[];
  barCount: number;
  alphaTex: string;
}

export const BUILT_IN_TABS: BuiltInTabDefinition[] = [
  {
    fileName: 'aquecimento-spider.tex',
    title: 'Aquecimento Cromático (Spider)',
    artist: 'Workout Tabs — Exemplo',
    album: 'Exercícios Embutidos',
    tracks: [
      { index: 0, name: 'Guitarra', isPercussion: false, stringCount: 6 },
    ],
    barCount: 4,
    alphaTex: `\\title "Aquecimento Cromático (Spider)"
\\subtitle "Exercício de coordenação e paleta alternada"
\\artist "Workout Tabs"
\\tempo 100
.
\\track "Guitarra"
\\instrument 25
\\tuning E4 B3 G3 D3 A2 E2
:16 5.6 6.6 7.6 8.6 5.5 6.5 7.5 8.5 5.4 6.4 7.4 8.4 5.3 6.3 7.3 8.3 |
5.2 6.2 7.2 8.2 5.1 6.1 7.1 8.1 8.1 7.1 6.1 5.1 8.2 7.2 6.2 5.2 |
8.3 7.3 6.3 5.3 8.4 7.4 6.4 5.4 8.5 7.5 6.5 5.5 8.6 7.6 6.6 5.6 |
:8 5.6 7.5 5.5 7.4 5.4 7.3 5.3 8.2 |`,
  },
  {
    fileName: 'groove-pentatonico.tex',
    title: 'Groove Pentatônico em Lá Menor',
    artist: 'Workout Tabs — Exemplo',
    album: 'Exercícios Embutidos',
    tracks: [
      { index: 0, name: 'Guitarra', isPercussion: false, stringCount: 6 },
      { index: 1, name: 'Baixo', isPercussion: false, stringCount: 4 },
    ],
    barCount: 4,
    alphaTex: `\\title "Groove Pentatônico em Lá Menor"
\\subtitle "Guitarra + Baixo para testar mixer e braço"
\\artist "Workout Tabs"
\\tempo 96
.
\\track "Guitarra"
\\instrument 27
\\tuning E4 B3 G3 D3 A2 E2
:8 5.6 8.6 5.5 7.5 5.4 7.4 5.3 7.3 |
8.2 5.2 8.1 5.1 8.2 5.2 7.3 5.3 |
(5.4 7.3).4 r.8 5.3.8 7.3.8 5.2.8 8.2.4 |
(5.6 7.5 7.4).4 r.8 5.4.8 7.4.4 5.6.4 |
\\track "Baixo"
\\instrument 33
\\tuning G2 D2 A1 E1
:8 5.4 5.4 7.4 5.3 7.3 7.3 5.2 7.2 |
5.4 5.4 8.4 7.4 5.3 5.3 7.3 5.3 |
3.4 3.4 5.4 3.3 5.3 5.3 7.3 5.3 |
5.4 5.4 7.4 5.4 5.4 5.4 5.4.4 |`,
  },
];

export function encodeAlphaTex(alphaTex: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(alphaTex);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}
