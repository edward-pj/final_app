/**
 * Design tokens for Queue Hero — dark tactical theme
 */
export const colors = {
  bg: {
    base: '#000000',
    elevated: '#121214',
    overlay: '#1C1C1F',
    glass: 'rgba(255,255,255,0.05)',
  },
  brand: {
    primary: '#007AFF',
    primaryHover: '#3395FF',
    accent: '#FF9500',
    success: '#32D74B',
    error: '#FF453A',
    warning: '#FF9F0A',
  },
  text: {
    primary: '#FFFFFF',
    secondary: '#A1A1AA',
    muted: '#71717A',
    inverse: '#000000',
  },
  border: {
    subtle: 'rgba(255,255,255,0.1)',
    strong: 'rgba(255,255,255,0.2)',
    active: '#007AFF',
  },
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 20,
  xl: 28,
  pill: 9999,
};

export const fontSize = {
  xs: 12,
  sm: 14,
  body: 16,
  h4: 18,
  h3: 22,
  h2: 28,
  h1: 36,
};

export const fontWeight = {
  regular: '400' as const,
  medium: '500' as const,
  semibold: '600' as const,
  bold: '700' as const,
};
