// 행사 문구 조합 (성도 화면·LED·관리자·엑셀 공용)
//   큰 세리프 제목 = events.title         예: 복음의 빛, 기도의 빛
//   accent 한 줄   = events.slogan        교회 표어
//   작은 줄        = "{church_name} · {year} {event_name}"

export const DEFAULT_TITLE = '복음의 빛, 기도의 빛';
export const DEFAULT_EVENT_NAME = '송구영신예배';
export const DEFAULT_CHURCH_NAME = '첨단겨자씨교회';

export interface EventText {
  title?: string | null;
  year?: number | null;
  event_name?: string | null;
  church_name?: string | null;
}

export function eventTitle(e: EventText | null | undefined): string {
  return e?.title?.trim() || DEFAULT_TITLE;
}

export function churchName(e: EventText | null | undefined): string {
  return e?.church_name?.trim() || DEFAULT_CHURCH_NAME;
}

/** "{year} {event_name}" */
export function yearEvent(e: EventText | null | undefined): string {
  const name = e?.event_name?.trim() || DEFAULT_EVENT_NAME;
  return e?.year ? `${e.year} ${name}` : name;
}

/** 맨 위 작은 줄: "{church_name} · {year} {event_name}" */
export function captionLine(e: EventText | null | undefined): string {
  return `${churchName(e)} · ${yearEvent(e)}`;
}

/** 브라우저 탭 제목: "{title} · {church_name}" */
export function tabTitle(e: EventText | null | undefined): string {
  return `${eventTitle(e)} · ${churchName(e)}`;
}
