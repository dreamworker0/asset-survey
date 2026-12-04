/**
 * 불용 신청 화면에서 쓰는 이름표·검사 (2026-12-04, 불용 결정 2단계)
 */
import { DISPOSAL_LONG_MAX, DISPOSAL_SHORT_MAX } from '../../schemas/disposal';
import { DISPOSAL_REJECT_MAX } from '../../schemas/disposalRequest';
import type { DisposalRequestInput, DisposalRequestStatus } from '../../types/disposalRequest';

/** 신청 상태 — 직원·관리자 화면 공통 */
export const REQUEST_STATUS_LABEL: Record<DisposalRequestStatus, string> = {
    requested: '처리 대기',
    accepted: '진행 중',
    rejected: '반려',
    done: '완료',
};

/** 새 신청의 기본값 */
export const defaultRequestInput = (): DisposalRequestInput => ({
    condition: 'broken', conditionNote: '', reason: '', photos: [],
});

/** 신청 전 검사 — 틀리면 문구와 칸 이름 */
export function validateRequestInput(v: DisposalRequestInput): { message: string; field: keyof DisposalRequestInput } | null {
    if (!v.reason.trim()) return { message: '불용을 신청하는 사유를 적어 주세요.', field: 'reason' };
    if (v.reason.length > DISPOSAL_LONG_MAX) return { message: `${DISPOSAL_LONG_MAX}자까지 적을 수 있어요.`, field: 'reason' };
    if (v.conditionNote.length > DISPOSAL_SHORT_MAX) return { message: `${DISPOSAL_SHORT_MAX}자까지 적을 수 있어요.`, field: 'conditionNote' };
    return null;
}

/** 반려 사유 검사 — 틀리면 문구 */
export function validateRejectReason(reason: string): string | null {
    if (!reason.trim()) return '반려 사유를 적어 주세요. 신청한 직원에게 보입니다.';
    if (reason.trim().length > DISPOSAL_REJECT_MAX) return `${DISPOSAL_REJECT_MAX}자까지 적을 수 있어요.`;
    return null;
}
