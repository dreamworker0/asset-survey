/**
 * monitoring — Cloud Functions 오류·경고 보고
 *
 * 2026-11-21 Sentry를 쓰지 않기로 하고(처리방침 수탁자 목록에서 뺌) 2026-11-24 코드도 걷어냈다.
 * Discord 웹훅도 처리방침에 없는 곳이라 비워 두다가 2026-11-29 코드를 걷어냈다.
 * 남은 경로:
 *   1. 함수 로그 — 호출부가 남긴다(utils/helpers의 log("ERROR")가 이 함수를 부르므로 여기서 또 찍으면 두 줄이 된다).
 *   2. 운영자 메일 — 배치 실패·보안 경보처럼 "사람이 꼭 알아야 하는 것"은 호출부가
 *      adminAlertMail / utils/batchStep의 noteBatchAlert로 따로 보낸다. 여기서 모든 오류를 메일로
 *      보내지 않는 것은 콜러블 오류마다 메일이 쌓여 진짜 경보가 묻히기 때문이다.
 *
 * captureError는 지금 보낼 곳이 없어 아무것도 하지 않는다. 호출부를 그대로 두는 것은 외부 보고 경로를
 * 다시 붙일 때(처리방침 수탁자 고지부터 고친 뒤) 이 한 곳만 고치면 되게 하려는 것이다.
 */

/** 함수 로그에 맥락을 함께 남긴다 — 순환 참조 등으로 직렬화가 실패해도 보고는 계속한다 */
function describeContext(context: Record<string, unknown>): string {
    try {
        return JSON.stringify(context, null, 2);
    } catch {
        return "(context 직렬화 실패)";
    }
}

/** 오류 보고 — 지금은 외부로 보낼 곳이 없다(로그는 호출부 몫, 사람이 알아야 할 것은 운영자 메일) */
export function captureError(_error: unknown, _context: Record<string, unknown> = {}): void {
    // 의도적으로 비워 둔다 — 위 머리말 참고
}

/**
 * 경고 보고 — "사람이 알아야 하지만 실패는 아닌 것"에만 쓴다.
 * 경고는 호출부가 로그를 남기지 않는 경우가 있어(같은 날 재실행 등) 여기서 한 줄 남긴다.
 */
export function captureWarning(message: string, context: Record<string, unknown> = {}): void {
    if (process.env.NODE_ENV === "test") return;
    console.warn(`[captureWarning] ${message}`, describeContext(context));
}
