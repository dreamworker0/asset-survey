/**
 * 불용 신청 타입 — 문서 모양의 원본은 `src/schemas/disposalRequest.ts`다. 여기서는 파생만 한다.
 */
import type { z } from 'zod';
import type { disposalRequestSchema, disposalRequestStatusSchema } from '../schemas/disposalRequest';
import type { FirestoreDoc } from './common';

export type DisposalRequest = z.infer<typeof disposalRequestSchema> & FirestoreDoc;
export type DisposalRequestStatus = z.infer<typeof disposalRequestStatusSchema>;

/** 직원이 신청 화면에서 정하는 값 */
export type DisposalRequestInput = Pick<DisposalRequest, 'condition' | 'conditionNote' | 'reason' | 'photos'>;
