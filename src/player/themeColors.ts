import * as alphaTab from '@coderline/alphatab';
import type { ThemeMode } from '../types/models';

function makeColor(hex: string): alphaTab.model.Color {
  return alphaTab.model.Color.fromJson(hex) ?? new alphaTab.model.Color(255, 255, 255);
}

export function applyAlphaTabTheme(settings: alphaTab.Settings, theme: ThemeMode): void {
  const resources = settings.display.resources;

  if (theme === 'dark') {
    resources.mainGlyphColor = makeColor('#e2e8f0');
    resources.secondaryGlyphColor = makeColor('rgba(226, 232, 240, 0.55)');
    resources.scoreInfoColor = makeColor('#f8fafc');
    resources.barSeparatorColor = makeColor('#4b5563');
    resources.staffLineColor = makeColor('#4b5563');
    resources.barNumberColor = makeColor('#f59e0b');
  } else {
    resources.mainGlyphColor = makeColor('#0f172a');
    resources.secondaryGlyphColor = makeColor('rgba(15, 23, 42, 0.5)');
    resources.scoreInfoColor = makeColor('#0f172a');
    resources.barSeparatorColor = makeColor('#94a3b8');
    resources.staffLineColor = makeColor('#94a3b8');
    resources.barNumberColor = makeColor('#d97706');
  }
}
