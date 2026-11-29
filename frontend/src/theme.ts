export type ThemeMode = 'dark' | 'light';

export interface ChartPalette {
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  gridLine: string;
  axisLine: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  cyan: string;
  cyanSoft: string;
  blue: string;
  emerald: string;
  amber: string;
  rose: string;
  mutedBar: string;
  sliderBg: string;
  sliderFiller: string;
  sliderHandle: string;
  pointBorder: string;
}

export function getChartPalette(theme: ThemeMode): ChartPalette {
  if (theme === 'light') {
    return {
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#64748B',
      gridLine: '#E8EEF5',
      axisLine: '#CBD5E1',
      tooltipBg: '#0F172A',
      tooltipBorder: '#1E293B',
      tooltipText: '#F8FAFC',
      cyan: '#0891B2',
      cyanSoft: 'rgba(8, 145, 178, 0.14)',
      blue: '#2563EB',
      emerald: '#059669',
      amber: '#D97706',
      rose: '#E11D48',
      mutedBar: '#94A3B8',
      sliderBg: '#F1F5F9',
      sliderFiller: 'rgba(8, 145, 178, 0.14)',
      sliderHandle: '#0891B2',
      pointBorder: '#FFFFFF',
    };
  }

  return {
    textPrimary: '#F1F5F9',
    textSecondary: '#9EAFC6',
    textMuted: '#64748B',
    gridLine: 'rgba(30, 43, 66, 0.75)',
    axisLine: '#283852',
    tooltipBg: '#0B111C',
    tooltipBorder: '#2D3D56',
    tooltipText: '#F1F5F9',
    cyan: '#22D3EE',
    cyanSoft: 'rgba(34, 211, 238, 0.16)',
    blue: '#3B82F6',
    emerald: '#10B981',
    amber: '#F59E0B',
    rose: '#F43F5E',
    mutedBar: '#475569',
    sliderBg: '#0B111C',
    sliderFiller: 'rgba(34, 211, 238, 0.16)',
    sliderHandle: '#22D3EE',
    pointBorder: '#0E1523',
  };
}

export function formatFeatureName(name: string): string {
  return name.replace(/_/g, ' ');
}

export function getDominantCircuit(sub1: number, sub2: number, sub3: number): {
  label: string;
  tone: 'amber' | 'cyan' | 'blue' | 'muted';
  wh: number;
} {
  const max = Math.max(sub1, sub2, sub3);
  if (max < 5) {
    return { label: 'Unmetered / Base', tone: 'muted', wh: max };
  }
  if (sub1 === max) return { label: 'Kitchen (Sub 1)', tone: 'amber', wh: sub1 };
  if (sub2 === max) return { label: 'Laundry (Sub 2)', tone: 'cyan', wh: sub2 };
  return { label: 'HVAC / Water (Sub 3)', tone: 'blue', wh: sub3 };
}
