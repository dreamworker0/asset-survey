/**
 * 불용 결정 서류 타입 — 문서 모양의 원본은 `src/schemas/disposal.ts`다. 여기서는 파생만 한다.
 */
import type { z } from 'zod';
import type {
    disposalSchema, disposalStatusSchema, disposalConditionSchema, disposalMethodSchema,
    disposalPhotoSchema, disposalSnapshotSchema,
} from '../schemas/disposal';
import type { FirestoreDoc } from './common';

export type Disposal = z.infer<typeof disposalSchema> & FirestoreDoc;
export type DisposalStatus = z.infer<typeof disposalStatusSchema>;
export type DisposalCondition = z.infer<typeof disposalConditionSchema>;
export type DisposalMethod = z.infer<typeof disposalMethodSchema>;
export type DisposalPhoto = z.infer<typeof disposalPhotoSchema>;
export type DisposalSnapshot = z.infer<typeof disposalSnapshotSchema>;

/** 담당자가 서류 화면에서 정하는 값 */
export type DisposalInput = Pick<Disposal,
    'docDate' | 'unit' | 'condition' | 'conditionNote' | 'usageHistory' | 'reason' | 'otherUse'
    | 'disposalMethod' | 'disposalMethodNote' | 'etc' | 'repairLimit' | 'repairCost' | 'photos'>;
