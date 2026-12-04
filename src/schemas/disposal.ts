import { z } from 'zod';
import { timestampSchema } from './common';

/**
 * 불용 결정 서류 (disposals/{자동 ID}) — 2026-12-04, 불용 결정 1단계
 *
 * 기관 관리자가 재물 한 건의 불용결정신청서(별지 3호)·불용대상 물품사진·불용결정 세부현황을 만들어
 * 인쇄(PDF)하고, 기관의 전자결재가 끝나면 '결재 완료 처리'로 재물을 불용으로 바꾼다.
 * 결재 자체는 앱 밖(기관 전자결재)에서 한다 — 앱은 서류를 준비하고 결과를 기록한다.
 *
 * - 상태: `pending`(결재 중 — 고치기·지우기 가능) → `done`(결재 완료 — 내용은 굳고 희망이음 반영 체크만 바뀐다).
 * - `snapshot`·`approvalLine`: 저장할 때의 재물 값과 결재선. 완료된 서류를 나중에 다시 인쇄해도 그때 값이 나온다
 *   (조사 보고서 reportSnapshot과 같은 원칙). 금액(`snapshot.amount`)이 있어 관리자만 읽는다(firestore.rules).
 * - 희망이음 반영: 앱은 희망이음을 고치지 않는다. `syncDone`은 담당자가 희망이음에서도 불용으로 바꿨다는 체크다.
 *   바꾸기 전에 대장을 다시 가져오면 재물 상태가 대장 값(운영)으로 되돌아간다.
 *
 * 필드를 추가하면 firestore.rules의 `disposalValid` hasOnly 목록도 함께 고친다.
 */

/** 서류 상태 — 결재 중 · 결재 완료 */
export const disposalStatusSchema = z.enum(['pending', 'done']);
/** 물품의 상태 — 고장 · 노후 · 파손 · 기타 */
export const disposalConditionSchema = z.enum(['broken', 'worn', 'damaged', 'other']);
/** 처분 방법 — 폐기 · 매각 · 기증 · 기타 */
export const disposalMethodSchema = z.enum(['discard', 'sell', 'donate', 'other']);

/** 서류 사진 최대 장수 — firestore.rules와 같은 값 */
export const DISPOSAL_MAX_PHOTOS = 4;
/** 긴 글(사유·사용경위·기타) 상한 — firestore.rules와 같은 값 */
export const DISPOSAL_LONG_MAX = 500;
/** 짧은 글 상한 — firestore.rules와 같은 값 */
export const DISPOSAL_SHORT_MAX = 100;

export const disposalPhotoSchema = z.object({
    url: z.string().catch(''),
    thumbUrl: z.string().catch(''),
    path: z.string().catch(''),
    thumbPath: z.string().catch(''),
});

/** 저장할 때 재물에서 옮겨 적은 값 */
export const disposalSnapshotSchema = z.object({
    code: z.string().catch(''),
    name: z.string().nullable().catch(null),
    spec: z.string().nullable().catch(null),
    category: z.string().nullable().catch(null),
    quantity: z.number().nullable().catch(null),
    acquiredQuantity: z.number().nullable().catch(null),
    acquiredAt: z.string().nullable().catch(null),
    usefulLife: z.number().nullable().catch(null),
    /** 자산금액(취득금액 합) — assetAccounting.amount */
    amount: z.number().nullable().catch(null),
    spaceName: z.string().nullable().catch(null),
    /** 재물 대표 사진(세부현황의 비교용) */
    assetPhotoUrl: z.string().nullable().catch(null),
});

export const disposalSchema = z.object({
    organizationId: z.string().catch(''),
    assetId: z.string().catch(''),
    status: disposalStatusSchema.catch('pending'),
    snapshot: disposalSnapshotSchema.catch({
        code: '', name: null, spec: null, category: null, quantity: null, acquiredQuantity: null,
        acquiredAt: null, usefulLife: null, amount: null, spaceName: null, assetPhotoUrl: null,
    }),
    /** 서명란 칸 이름(기관 결재선). 결재선을 숨긴 기관은 빈 목록 */
    approvalLine: z.array(z.object({ title: z.string().catch('') })).catch([]),
    /** 작성일 'YYYY-MM-DD' */
    docDate: z.string().catch(''),
    unit: z.string().catch(''),
    condition: disposalConditionSchema.catch('other'),
    /** 상태가 '기타'일 때 적는 말 */
    conditionNote: z.string().catch(''),
    usageHistory: z.string().catch(''),
    reason: z.string().catch(''),
    otherUse: z.string().catch(''),
    disposalMethod: disposalMethodSchema.catch('discard'),
    /** 처분 방법이 '기타'일 때 적는 말 */
    disposalMethodNote: z.string().catch(''),
    etc: z.string().catch(''),
    /** 수리 한계비·수선비(견적) — 원. 모르면 null */
    repairLimit: z.number().nullable().catch(null),
    repairCost: z.number().nullable().catch(null),
    photos: z.array(disposalPhotoSchema).catch([]),
    /** 직원 불용 신청에서 만든 서류면 그 신청 ID(2단계, 2026-12-04). 관리자가 바로 만든 서류는 null */
    requestId: z.string().nullable().optional().catch(null),
    createdByUid: z.string().catch(''),
    createdAt: timestampSchema.optional().catch(undefined),
    updatedAt: timestampSchema.optional().catch(undefined),
    lastEditedByUid: z.string().optional().catch(undefined),
    doneByUid: z.string().nullable().catch(null),
    doneAt: timestampSchema.nullable().optional().catch(null),
    syncDone: z.boolean().catch(false),
    syncDoneByUid: z.string().nullable().catch(null),
    syncDoneAt: timestampSchema.nullable().optional().catch(null),
});
