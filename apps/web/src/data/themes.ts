export interface ThemeMeta {
  id: string;
  name: string;
  popularity: number; // 1 = most popular
  category: 'Glass' | 'Modern' | 'Retro' | 'Minimal' | 'Bold' | 'Organic';
  description: string;
  tags: string[];
  swatches: [string, string, string];
}

export const THEMES: ThemeMeta[] = [
  { id: 'liquid-glass', name: 'Liquid Glass', popularity: 1, category: 'Glass', description: 'Refractive frosted glass with fluid specular edges', tags: ['apple', 'frosted', 'blur', 'default'], swatches: ['#080d1a', '#67e8f9', '#818cf8'] },
  { id: 'glassmorphism', name: 'Glassmorphism', popularity: 2, category: 'Glass', description: 'Translucent layered panes with soft luminous borders', tags: ['frost', 'blur', 'translucent'], swatches: ['#0f172a', '#a78bfa', '#38bdf8'] },
  { id: 'aurora-ui', name: 'Aurora UI', popularity: 3, category: 'Glass', description: 'Polar light gradients blending teal, violet, and indigo', tags: ['northern', 'mesh', 'glow'], swatches: ['#050c19', '#2dd4bf', '#c084fc'] },
  { id: 'minimalist-luxury', name: 'Minimalist Luxury UI', popularity: 4, category: 'Minimal', description: 'Serif editorial poise, generous space, champagne accents', tags: ['editorial', 'gold', 'serif', 'clean'], swatches: ['#0e0d0c', '#d4af7a', '#f5f0e8'] },
  { id: 'cyberpunk-ui', name: 'Cyberpunk UI', popularity: 5, category: 'Bold', description: 'Sharp chamfered edges, electric neon cyan and magenta', tags: ['neon', 'sci-fi', 'sharp', 'futuristic'], swatches: ['#070312', '#00f5ff', '#ff2a85'] },
  { id: 'neobrutalism', name: 'Neobrutalism', popularity: 6, category: 'Bold', description: 'Thick ink outlines, hard offset shadows, punchy color blocks', tags: ['bold', 'comic', 'hard-shadow', 'raw'], swatches: ['#fff7e6', '#ff5e3a', '#18181b'] },
  { id: 'neumorphism', name: 'Neumorphism', popularity: 7, category: 'Modern', description: 'Soft extruded clay-like surfaces with dual inner/outer shadows', tags: ['soft', 'tactile', 'emboss'], swatches: ['#1f242d', '#60a5fa', '#2b323f'] },
  { id: 'claymorphism', name: 'Claymorphism', popularity: 8, category: 'Modern', description: 'Puffy 3D rounded pills with glossy rim highlights', tags: ['3d', 'playful', 'rounded', 'bubble'], swatches: ['#1c1836', '#f472b6', '#818cf8'] },
  { id: 'spatial-glass', name: 'Spatial Glass', popularity: 9, category: 'Glass', description: 'Ultra-clear depth panes inspired by mixed-reality headsets', tags: ['vision', 'xr', 'depth'], swatches: ['#0b0f18', '#e2e8f0', '#94a3b8'] },
  { id: 'midnight-velvet', name: 'Midnight Velvet', popularity: 10, category: 'Minimal', description: 'Deep plum shadows with muted rose-gold highlights', tags: ['dark', 'plush', 'moody'], swatches: ['#100816', '#f4a4c0', '#6d28d9'] },
  { id: 'solarized-studio', name: 'Solarized Studio', popularity: 11, category: 'Minimal', description: 'Balanced mastering-room tones crafted for long listening', tags: ['studio', 'calm', 'balanced'], swatches: ['#002b36', '#2aa198', '#b58900'] },
  { id: 'tokyo-neon', name: 'Tokyo Neon', popularity: 12, category: 'Bold', description: 'Rainy Shinjuku reflections in electric indigo and coral', tags: ['japan', 'night', 'rain'], swatches: ['#0a0618', '#ff6b9d', '#4fd1c5'] },
  { id: 'frosted-arctic', name: 'Frosted Arctic', popularity: 13, category: 'Glass', description: 'Crisp glacier whites and glacial sky blues', tags: ['ice', 'snow', 'winter'], swatches: ['#0a1622', '#7dd3fc', '#e0f2fe'] },
  { id: 'warm-analog', name: 'Warm Analog', popularity: 14, category: 'Organic', description: 'Vintage vinyl console warmth in amber and walnut', tags: ['vinyl', 'hifi', 'tube'], swatches: ['#18120e', '#f59e0b', '#fb923c'] },
  { id: 'obsidian-gold', name: 'Obsidian Gold', popularity: 15, category: 'Minimal', description: 'Pitch obsidian cards framed by brushed 24k hairlines', tags: ['black', 'gold', 'premium'], swatches: ['#050505', '#eab308', '#a16207'] },
  { id: 'vaporwave-sunset', name: 'Vaporwave Sunset', popularity: 16, category: 'Retro', description: 'Outrun gradients, pastel magenta grids, nostalgic glow', tags: ['80s', 'sunset', 'aesthetic'], swatches: ['#16092b', '#ff71ce', '#01cdfe'] },
  { id: 'swiss-editorial', name: 'Swiss Editorial', popularity: 17, category: 'Minimal', description: 'Strict hairline grids, crisp grotesque type, vermilion accent', tags: ['grid', 'typography', 'helvetica'], swatches: ['#111111', '#ef4444', '#ffffff'] },
  { id: 'retro-synthwave', name: 'Retro Synthwave', popularity: 18, category: 'Retro', description: 'Laser horizon accents and cassette-deck geometry', tags: ['synth', 'outrun', 'laser'], swatches: ['#0d0221', '#f72585', '#4cc9f0'] },
  { id: 'botanical-zen', name: 'Botanical Zen', popularity: 19, category: 'Organic', description: 'Mossy greens, river stone surfaces, calm serif balance', tags: ['nature', 'green', 'forest'], swatches: ['#0b1510', '#6ee7b7', '#a7f3d0'] },
  { id: 'paper-ink', name: 'Paper Ink', popularity: 20, category: 'Minimal', description: 'Warm archival stock and charcoal fountain-pen strokes', tags: ['book', 'print', 'matte'], swatches: ['#1f1c18', '#e7d7bf', '#c05621'] },
  { id: 'y2k-chrome', name: 'Y2K Chrome', popularity: 21, category: 'Retro', description: 'Liquid mercury bevels, acid blue sparks, glossy sheen', tags: ['2000s', 'silver', 'metallic'], swatches: ['#12141c', '#93c5fd', '#cbd5e1'] },
  { id: 'bauhaus-grid', name: 'Bauhaus Grid', popularity: 22, category: 'Bold', description: 'Primary geometric shapes with razor-sharp proportions', tags: ['geometric', 'primary', 'art'], swatches: ['#141414', '#facc15', '#3b82f6'] },
  { id: 'emerald-noir', name: 'Emerald Noir', popularity: 23, category: 'Organic', description: 'Velvet forest obsidian with glowing jade borders', tags: ['jade', 'emerald', 'noir'], swatches: ['#04120e', '#10b981', '#34d399'] },
  { id: 'cotton-candy', name: 'Cotton Candy', popularity: 24, category: 'Modern', description: 'Dreamy pastel blush and sky mist with plush rounding', tags: ['pastel', 'pink', 'soft'], swatches: ['#1f1629', '#f9a8d4', '#bae6fd'] },
  { id: 'terminal-crt', name: 'Terminal CRT', popularity: 25, category: 'Retro', description: 'Phosphor green monospace console with crisp outlines', tags: ['hacker', 'mono', 'code', 'green'], swatches: ['#030d06', '#22c55e', '#86efac'] },
  { id: 'terracotta-dune', name: 'Terracotta Dune', popularity: 26, category: 'Organic', description: 'Sun-baked clay, canyon shadows, and warm linen highlights', tags: ['desert', 'earth', 'warm'], swatches: ['#1c110d', '#ea580c', '#fdba74'] },
  { id: 'monochrome-slate', name: 'Monochrome Slate', popularity: 27, category: 'Minimal', description: 'Pure architectural grayscale with razor focus on album art', tags: ['gray', 'bw', 'neutral'], swatches: ['#0f1115', '#e5e7eb', '#6b7280'] },
  { id: 'holographic-foil', name: 'Holographic Foil', popularity: 28, category: 'Glass', description: 'Iridescent prism borders that shimmer over dark silk', tags: ['prism', 'rainbow', 'foil'], swatches: ['#0b0a14', '#c084fc', '#22d3ee'] },
  { id: 'espresso-lounge', name: 'Espresso Lounge', popularity: 29, category: 'Organic', description: 'Roasted coffeehouse darkness with crema caramel highlights', tags: ['coffee', 'jazz', 'lofi'], swatches: ['#140e0b', '#d97706', '#fde68a'] },
  { id: 'blueprint-cad', name: 'Blueprint CAD', popularity: 30, category: 'Retro', description: 'Technical drafting cyan lines and monospace precision', tags: ['drafting', 'blue', 'grid'], swatches: ['#071936', '#60a5fa', '#e0f2fe'] },
];

export const DEFAULT_THEME_ID = 'liquid-glass';
