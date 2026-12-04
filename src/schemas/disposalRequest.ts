import { z } from 'zod';
import { timestampSchema } from './common';
import { disposalConditionSchema, disposalPhotoSchema } from './disposal';

/**
 * 불용 신청 (disposalRequests/{자동 ID}) — 2026-12-04, 불용 결정 2단계
 *
 * 고장·노후 물건을 발견한 직원이 재물 상세에서 불용을 신청하고, 기관 관리자가 불용 결정 서류로 진행하거나
 * 사유를 적어 반려한다. 서류(disposals)와 따로 둔다 — 서류 스냅샷에 금액이 있어 직원에게 열 수 없다.
 *
 * - 상태: `requested`(새 신청) → `accepted`(관리자가 서류를 저장 — `disposalId`) → `done`(서류 결재 완료)
 *         `requested` → `rejected`(반려 — `rejectReason`). 결재 중 서류를 지우면 `accepted` → `requested`로 돌아간다.
 * - 신청자는 uid만 남긴다(최소수집). 화면이 기관 구성원 목록으로 이름을 바꿔 보여 준다.
 * - 알림은 Functions 트리거(notifyDisposalRequest)가 만든다 — 새 신청은 관리자에게, 처리 결과는 신청자에게.
 *
 * 필드를 추가하면 firestore.rules의 `disposalRequests` hasOnly 목록도 함께 고친다.
 */

export const disposalRequestStatusSchema = z.enum(['requested', 'accepted', 'rejected', 'done']);

/** 반려 사유 상한 — firestore.rules와 같은 값 */
export const DISPOSAL_REJECT_MAX = 200;

export const disposalRequestSchema = z.object({
    organizationId: z.string().catch(''),
    assetId: z.string().catch(''),
    /** 목록 표시용 — 신청할 때의 자산코드·품명 */
    assetCode: z.string().catch(''),
    assetName: z.string().nullable().catch(null),
    condition: disposalConditionSchema.catch('other'),
    conditionNote: z.string().catch(''),
    reason: z.string().catch(''),
    photos: z.array(disposalPhotoSchema).catch([]),
    status: disposalRequestStatusSchema.catch('requested'),
    /** 관리자가 저장한 서류 — 진행 중부터 */
    disposalId: z.string().nullable().catch(null),
    rejectReason: z.string().nullable().catch(null),
    requestedByUid: z.string().catch(''),
    createdAt: timestampSchema.optional().catch(undefined),
    updatedAt: timestampSchema.optional().catch(undefined),
    /** 마지막으로 처리(진행·반려·완료)한 관리자와 시각 */
    handledByUid: z.string().nullable().catch(null),
    handledAt: timestampSchema.nullable().optional().catch(null),
});
