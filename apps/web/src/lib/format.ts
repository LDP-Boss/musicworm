/**
 * Cleans noisy video/streaming suffixes from song titles for crisp UI display,
 * while preserving the original raw title on the Track object for Song Info.
 */
export function cleanSongTitle(rawTitle: string): string {
  if (!rawTitle) return 'Untitled';
  let cleaned = rawTitle
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

  // Drop everything after pipe '|' or '#'
  cleaned = cleaned.split('|')[0].split('#')[0];

  // Drop "(From \"Movie\")" / "[From Movie]" / noisy bracketed tags
  cleaned = cleaned.replace(
    /\s*[\[(][^\]\)]*(from\s|official|video|audio|lyric|lyrics|lyrical|4k|8k|hd|uhd|full\s+song|full\s+video|promo|teaser|trailer|status|whatsapp|music\s+video|visualizer|remastered|jukebox|ost\b|bgm\b|ft\.|feat\.|starring|prod\.|directed|release)[^\]\)]*[\])]/gi,
    ' ',
  );

  // Drop trailing " - Full Video Song", " - Official Audio", " - Lyrical", etc.
  cleaned = cleaned.replace(
    /\s+[-–—]\s*(official|full|video|audio|lyric|lyrical|music|promo|teaser|trailer|4k|hd|song|from\b|movie\b|telugu|hindi|tamil|malayalam|kannada|starring|feat|ft\.).*$/i,
    '',
  );

  // Drop bare trailing video descriptors
  cleaned = cleaned.replace(
    /\s+(official\s+music\s+video|official\s+video|official\s+audio|full\s+video\s+song|full\s+video|video\s+song|lyrical\s+video|lyrical\s+song|lyric\s+video|full\s+song|audio\s+song|music\s+video|song\s+promo|lyrical)$/i,
    '',
  );

  // Clean stray trailing punctuation and excess whitespace
  cleaned = cleaned
    .replace(/["'`]/g, '')
    .replace(/\s*[-–—:,]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned.length >= 2 ? cleaned : rawTitle.trim();
}

/**
 * Returns the primary artist name stripped of channel/label noise.
 */
export function cleanArtistLabel(rawArtist: string): string {
  if (!rawArtist) return 'Unknown Artist';
  const primary = rawArtist
    .replace(/&amp;/g, '&')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(
      /\s*(official|vevo|aditya\s+music|lahari\s+music|t-series|sony\s+music|saregama|zee\s+music|junglee\s+music|think\s+music|records|entertainment).*$/i,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
  return primary || rawArtist.trim();
}

/**
 * Stable deduplication key combining cleaned title and primary artist.
 */
export function normalizeSongKey(title: string, artist: string): string {
  const t = cleanSongTitle(title)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const a = cleanArtistLabel(artist.split(',')[0] || artist)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return `${t}::${a}`;
}
