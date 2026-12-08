/**
 * 휴대폰 번호 판정 — 프론트(기관 신청 화면)와 Cloud Functions(submitOrgApplication)가 함께 쓴다.
 *
 * 기관 신청자의 번호로 접수·승인(초대 코드)·반려·중복 안내를 카카오 알림톡으로 보낸다.
 * 사무실 유선 번호(02-, 031- …)나 대표번호(1588-…)는 알림톡을 받지 못하므로 신청 때부터
 * 휴대폰 번호만 받는다. 판정이 두 곳에서 갈리지 않도록 이 파일 하나만 쓴다.
 */

/** 하이픈·공백 등을 뺀 숫자만 남긴다 */
export function phoneDigits(value: string): string {
    return value.replace(/[^0-9]/g, '');
}

/**
 * 국내 휴대폰 번호인가 — 010·011·016·017·018·019로 시작하는 10~11자리.
 * 010은 11자리만 쓰이지만, 옛 01X 번호(10자리)를 아직 쓰는 사람이 있어 함께 받는다.
 */
export function isMobilePhone(value: string): boolean {
    const digits = phoneDigits(value);
    if (digits.startsWith('010')) return digits.length === 11;
    return /^01[16789]\d{7,8}$/.test(digits);
}

/** 신청 화면·서버가 같은 문구로 안내한다 */
export const MOBILE_PHONE_REQUIRED_MESSAGE =
    '카카오톡을 받을 수 있는 휴대폰 번호(010 등)를 입력해 주세요. 사무실 유선 번호로는 알림을 받을 수 없습니다.';
