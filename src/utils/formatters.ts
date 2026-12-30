export function formatEffectiveBpm(baseBpm: number, speedPercent: number): string {
  const safeBase = Number.isFinite(baseBpm) && baseBpm > 0 ? baseBpm : 120;
  return `${Math.round((safeBase * speedPercent) / 100)} BPM`;
}

export function formatRelativeDate(timestamp: number | null | undefined): string {
  if (!timestamp) return 'Nunca';
  const date = new Date(timestamp);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);

  if (diffDays === 0) return 'Hoje';
  if (diffDays === 1) return 'Ontem';
  if (diffDays > 1 && diffDays < 7) return `Há ${diffDays} dias`;

  return date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatZoomPercent(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}
