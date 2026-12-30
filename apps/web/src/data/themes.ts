export interface ThemeMeta {
  id: 'liquid-glass' | 'claymorphism' | 'default';
  name: string;
  popularity: number;
  category: 'Glass' | '3D Soft' | 'Minimal';
  description: string;
  tags: string[];
  swatches: [string, string, string];
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'liquid-glass',
    name: 'Liquid Glass',
    popularity: 1,
    category: 'Glass',
    description: 'Pure iPhone-style translucent blur, specular rim highlights, and crisp hairline borders.',
    tags: ['glass', 'apple', 'blur', 'liquid', 'premium'],
    swatches: ['#070b14', '#ffffff', '#7dd3fc'],
  },
  {
    id: 'claymorphism',
    name: 'Claymorphism',
    popularity: 2,
    category: '3D Soft',
    description: 'Soft inflated 3D pills with gentle inner rim light and plush outer depth shadows.',
    tags: ['clay', 'soft', '3d', 'pill', 'playful'],
    swatches: ['#1a1632', '#f472b6', '#818cf8'],
  },
  {
    id: 'default',
    name: 'Default',
    popularity: 3,
    category: 'Minimal',
    description: 'Clean, minimal, ultra-fast flat UI engineered for silky 60fps on every device.',
    tags: ['flat', 'fast', 'minimal', 'default', 'clean'],
    swatches: ['#09090b', '#f4f4f5', '#22d3ee'],
  },
];

export const DEFAULT_THEME_ID: ThemeMeta['id'] = 'liquid-glass';

export function normalizeThemeId(id?: string): ThemeMeta['id'] {
  if (id === 'liquid-glass' || id === 'claymorphism' || id === 'default') return id;
  return DEFAULT_THEME_ID;
}
