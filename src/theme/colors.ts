import { Platform } from 'react-native';

export interface Palette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  primary: string;
  onPrimary: string;
  accent: string;
  warning: string;
  danger: string;
  border: string;
  route: string[];
}

/** "Field journal" palette: paper & ink by day, night-sky slate with ember accents by night. */
export const light: Palette = {
  bg: '#F6F1E7',
  surface: '#FFFDF8',
  surfaceAlt: '#EFE7D8',
  text: '#1F2A37',
  textMuted: '#6E6A60',
  primary: '#C8553D',
  onPrimary: '#FFFFFF',
  accent: '#2A7F62',
  warning: '#B7860B',
  danger: '#B23A48',
  border: '#E3D9C6',
  route: ['#C8553D', '#2A7F62', '#3D5A80', '#8E5572', '#B7860B', '#4A7C8C'],
};

export const dark: Palette = {
  bg: '#12161C',
  surface: '#1B2129',
  surfaceAlt: '#242C36',
  text: '#ECE6DA',
  textMuted: '#9AA3AE',
  primary: '#E07A5F',
  onPrimary: '#12161C',
  accent: '#4FB28C',
  warning: '#E8B73A',
  danger: '#E06C75',
  border: '#2E3742',
  route: ['#E07A5F', '#4FB28C', '#7FA7D9', '#C792B0', '#E8B73A', '#6FB7C9'],
};

export const fonts = {
  heading: Platform.select({ ios: 'Georgia', android: 'serif', default: 'serif' }),
  mono: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 8, md: 14, lg: 20, pill: 999 };
