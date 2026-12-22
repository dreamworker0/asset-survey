/**
 * dateUtils — 로컬 타임존 기준 날짜 유틸리티
 * toISOString()은 UTC 기준이라 KST(UTC+9) 환경에서 자정~오전 9시 사이에
 * 전날 날짜가 반환되는 문제를 방지하기 위해 로컬 시간 기반 함수를 제공합니다.
 */

/** Firestore Timestamp 호환 타입 */
type TimestampLike = { toDate: () => Date } | { seconds: number } | Date | string | number | null | undefined | unknown;

/**
 * 로컬 타임존 기준 오늘 날짜를 'YYYY-MM-DD' 형식으로 반환
 * @param {Date} [date] - 기준 날짜 (기본: 현재 시각)
 * @returns {string} 'YYYY-MM-DD'
 */
export function toLocalDateStr(date?: Date) {
    const d = date || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

/**
 * Firestore Timestamp / Date / 문자열 → Date. 변환할 수 없으면 null.
 *
 * 운행일지의 `timestamp`는 문서에 따라 Timestamp일 수도 Date일 수도 있어(오프라인 큐가
 * 심은 값은 Date다) 호출부마다 `log.timestamp?.toDate ? ... : ...` 같은 분기와
 * 캐스팅이 흩어져 있었다. 판정은 여기 한 곳에서만 한다.
 */
export function toDateOrNull(ts: TimestampLike): Date | null {
    if (!ts) return null;
    if (ts instanceof Date) return isNaN(ts.getTime()) ? null : ts;
    if (typeof ts === 'object' && 'toDate' in ts && typeof ts.toDate === 'function') {
        const d = ts.toDate();
        return d instanceof Date && !isNaN(d.getTime()) ? d : null;
    }
    if (typeof ts === 'string' || typeof ts === 'number') {
        const d = new Date(ts);
        return isNaN(d.getTime()) ? null : d;
    }
    return null;
}

/**
 * Firestore Timestamp 또는 Date → 'YYYY.MM.DD HH:MM' 형식
 * OrgCard, FeedbackManagement 등에서 사용
 */
export function formatTimestampFull(ts: TimestampLike) {
    if (!ts) return null;
    const d = (typeof ts === 'object' && 'toDate' in ts && typeof ts.toDate === 'function') ? ts.toDate() : new Date(ts as string | number);
    if (isNaN(d.getTime())) return null;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}.${mm}.${dd} ${hh}:${mi}`;
}

/**
 * 'YYYY-MM-DD' 문자열 → 'M월 D일 (요일)' 형식
 * useSettings의 공휴일 날짜 표시에 사용
 */
export function formatDateKr(dateStr: string) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('ko-KR', { month: 'short', day: 'numeric', weekday: 'short' });
}
