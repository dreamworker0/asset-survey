/**
 * pdfStyles — 인쇄용 HTML 문서의 값 포맷·이스케이프
 */

/**
 * 날짜 포맷 (YYYY-MM-DD)
 *
 * **결과는 이미 이스케이프되어 있다 — 호출부에서 다시 감싸지 않는다.**
 *
 * 이 함수는 이름과 달리 '포맷'을 하지 않는다. 두 갈래 모두 입력 문자를 그대로 돌려주는
 * 사실상의 통과 함수다(2026-09-12 감사 발견 2). 그런데 호출부 다섯 곳은 전부 `document.write`로
 * 새 창에 보간하는 HTML 템플릿이고, 그 창은 `window.open('')`이 여는 about:blank라
 * **앱 오리진을 상속한다**. 즉 여기를 지나는 문자열은 곧 앱 오리진의 HTML이다.
 *
 * 날짜 필드는 Rules도 Zod 스키마(`z.string()`)도 형식을 검사하지 않아 기관 구성원이면
 * 임의 문자열을 심을 수 있었고, 같은 행의 이름·목적지·비고가 `escapeHtml`을 지나는 동안
 * 날짜만 그대로 나갔다. 관리자가 PDF를 뽑는 순간 그 문자열이 관리자 세션으로 실행됐다.
 *
 * 호출부를 감싸는 대신 **여기서** 막는 이유는 앞으로 늘어날 호출부 때문이다 — 통과 함수라는
 * 사실이 이름에 드러나지 않아, 다음 사람도 이스케이프된 값이라고 믿고 쓴다.
 * (`formatDateKorean`은 호출부가 이미 감싸고 있어 그대로 둔다.)
 *
 * @param {string} dateStr
 * @returns {string} HTML에 그대로 넣어도 안전한 문자열
 */
export function formatDate(dateStr: string) {
    if (!dateStr || dateStr === '-') return '-';
    const parts = dateStr.split('-');
    if (parts.length === 3) {
        return escapeHtml(`${parts[0]}-${parts[1]}-${parts[2]}`);
    }
    return escapeHtml(dateStr);
}

/**
 * 숫자 포맷 (toLocaleString)
 * @param {*} val
 * @returns {string}
 */
export function formatNumber(val: unknown) {
    if (val === undefined || val === null || val === '') return '';
    return Number(val).toLocaleString();
}

/**
 * HTML escape — 사용자 입력(기관명·운전자명·목적지·비고 등)을 document.write로
 * 새 창에 보간하기 전에 반드시 거친다 (XSS 방지)
 * @param {*} value
 * @returns {string}
 */
export function escapeHtml(value: unknown): string {
    if (value === undefined || value === null) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
