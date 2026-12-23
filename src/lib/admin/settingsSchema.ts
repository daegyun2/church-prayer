// 관리자 설정 변경 화이트리스트 + 범위 검증 (서버에서 사용)

type Rule =
  | { type: 'bool' }
  | { type: 'enum'; values: readonly string[] }
  | { type: 'int'; min: number; max: number }
  | { type: 'dateOrNull' }
  | { type: 'text'; max: number }
  | { type: 'textOrEmpty'; max: number };

export const SETTINGS_RULES: Record<string, Rule> = {
  prayer_open: { type: 'bool' },
  chat_open: { type: 'bool' },
  prayer_moderation: { type: 'enum', values: ['approval', 'auto'] },
  chat_moderation: { type: 'enum', values: ['approval', 'auto'] },
  private_content_display: { type: 'enum', values: ['hide', 'name_only'] },
  display_mode: { type: 'enum', values: ['guide', 'live', 'prayer_full', 'closing'] },
  prayer_playing: { type: 'bool' },
  chat_playing: { type: 'bool' },
  chat_visible: { type: 'bool' },
  prayer_font_px: { type: 'int', min: 24, max: 96 },
  chat_font_px: { type: 'int', min: 18, max: 64 },
  prayer_speed: { type: 'int', min: 5, max: 300 },
  chat_speed: { type: 'int', min: 5, max: 300 },
  prayer_repeat: { type: 'bool' },
  chat_max_len: { type: 'int', min: 10, max: 300 },
  retention_until: { type: 'dateOrNull' },
  event_name: { type: 'text', max: 30 },
  church_name: { type: 'text', max: 30 },
  slogan_label: { type: 'textOrEmpty', max: 30 },
  slogan_highlight: { type: 'textOrEmpty', max: 40 },
  slogan_verse: { type: 'textOrEmpty', max: 30 },
  church_tagline: { type: 'textOrEmpty', max: 40 },
  prayer_page_sec: { type: 'int', min: 3, max: 30 },
  tree_branch_every: { type: 'int', min: 1, max: 500 },
  tree_full_at: { type: 'int', min: 1, max: 1200 },
  amen_enabled: { type: 'bool' },
  member_enabled: { type: 'bool' },
};

export const META_LIMITS = { title: 60, slogan: 80, closing_message: 300 } as const;

export function validateSettingsPatch(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const rule = SETTINGS_RULES[key];
    if (!rule) return null;
    switch (rule.type) {
      case 'bool':
        if (typeof value !== 'boolean') return null;
        break;
      case 'enum':
        if (typeof value !== 'string' || !rule.values.includes(value)) return null;
        break;
      case 'int':
        if (typeof value !== 'number' || !Number.isInteger(value) || value < rule.min || value > rule.max) return null;
        break;
      case 'dateOrNull':
        if (value !== null && (typeof value !== 'string' || Number.isNaN(new Date(value).getTime()))) return null;
        break;
      case 'text':
        if (typeof value !== 'string' || value.trim().length < 1 || value.trim().length > rule.max) return null;
        break;
      case 'textOrEmpty':
        if (typeof value !== 'string' || value.trim().length > rule.max) return null;
        break;
    }
    out[key] =
      rule.type === 'dateOrNull' && value
        ? new Date(value as string).toISOString()
        : rule.type === 'text' || rule.type === 'textOrEmpty'
          ? (value as string).trim()
          : value;
  }
  return out;
}

export function validateMeta(input: unknown): Record<string, unknown> | null {
  if (input === undefined) return {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (key === 'year') {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 2000 || value > 2100) return null;
      out.year = value;
    } else if (key in META_LIMITS) {
      if (typeof value !== 'string' || value.length > META_LIMITS[key as keyof typeof META_LIMITS]) return null;
      out[key] = value.trim();
    } else {
      return null;
    }
  }
  return out;
}
