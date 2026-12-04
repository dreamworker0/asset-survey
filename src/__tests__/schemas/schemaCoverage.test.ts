/**
 * 스키마 필드 누락 회귀 테스트
 *
 * `createZodConverter`의 `fromFirestore`는 Zod가 모르는 키를 **조용히 제거한다**(z.object 기본 동작).
 * 그래서 스키마에 필드를 빠뜨리면 저장은 되는데 앱에서는 항상 undefined가 되고, 타입 선언과
 * 스키마가 따로 놀던 시절에는 이게 컴파일 에러 없이 통과했다. 실제로 아래 필드들이 그렇게
 * 죽어 있었다 — 코드가 멀쩡한데 화면에 값이 뜨지 않았다.
 *
 * 지금은 타입이 스키마에서 파생되므로 같은 방식의 어긋남은 컴파일 단계에서 잡힌다. 이 테스트는
 * 그 위에 한 겹 더 두는 것이다 — **필드가 실제로 컨버터를 통과해 나오는지**는 타입이 보장하지
 * 못하고(스키마에서 지우면 타입도 같이 사라져 조용히 통과한다), 여기서만 확인할 수 있다.
 */
import { describe, it, expect } from 'vitest';
import {
    createZodConverter,
    userSchema,
    spaceSchema,
    organizationSchema,
    disposalSchema,
    disposalRequestSchema,
} from '../../schemas';
import type { QueryDocumentSnapshot } from 'firebase/firestore';

/** 컨버터를 통과시킨 결과를 돌려준다 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readThrough(schema: any, data: Record<string, unknown>) {
    const snapshot = {
        id: 'doc-1',
        ref: { path: 'test/doc-1' },
        data: () => data,
    } as unknown as QueryDocumentSnapshot;
    return createZodConverter(schema).fromFirestore(snapshot) as Record<string, unknown>;
}

describe('스키마가 앱이 실제로 쓰는 필드를 모두 담는다', () => {

    it('사용자: FCM 토큰이 컨버터를 통과한다', () => {
        const result = readThrough(userSchema, {
            name: '홍길동',
            email: 'a@b.c',
            role: 'employee',
            organizationId: 'org1',
            fcmToken: 'token-abc',
        });

        expect(result.fcmToken).toBe('token-abc');
    });

    it('공간: 담당자·순서·숨김이 컨버터를 통과하고, 빠진 값은 안전한 기본값이 된다', () => {
        const full = readThrough(spaceSchema, {
            organizationId: 'org1', name: '2층 사무실', order: 2, managerUids: ['u1', 'u2'], archived: true,
            lastEditedByUid: 'admin-1',
        });
        expect(full).toMatchObject({ order: 2, managerUids: ['u1', 'u2'], archived: true, lastEditedByUid: 'admin-1' });

        const sparse = readThrough(spaceSchema, { organizationId: 'org1', name: '창고' });
        expect(sparse).toMatchObject({ order: 0, managerUids: [], archived: false });
    });

    it('기관: 조사 방식이 컨버터를 통과하고, 모르는 값은 비운다', () => {
        expect(readThrough(organizationSchema, { name: '기관', applicantUid: 'u1', status: 'approved', surveyMode: 'solo' }).surveyMode).toBe('solo');
        expect(readThrough(organizationSchema, { name: '기관', applicantUid: 'u1', status: 'approved', surveyMode: 'anyone' }).surveyMode).toBeUndefined();
    });

    it('불용 결정 서류: 스냅샷·사진·결재 기록이 컨버터를 통과하고, 모르는 상태는 결재 중으로 본다', () => {
        const full = readThrough(disposalSchema, {
            organizationId: 'org1', assetId: 'org1__A-1', status: 'done',
            snapshot: { code: 'A-1', name: '발란스바', spec: null, category: null, quantity: 1, acquiredQuantity: 1,
                acquiredAt: '2017-11-01', usefulLife: 5, amount: 248200, spaceName: '3층', assetPhotoUrl: null },
            approvalLine: [{ title: '담당' }], docDate: '2026-12-04', unit: '개', condition: 'worn', conditionNote: '',
            usageHistory: '', reason: '마모', otherUse: '없음', disposalMethod: 'sell', disposalMethodNote: '', etc: '',
            repairLimit: 1000, repairCost: null, photos: [{ url: 'u', thumbUrl: 't', path: 'p', thumbPath: 'tp' }],
            createdByUid: 'admin-1', doneByUid: 'admin-1', syncDone: true, syncDoneByUid: 'admin-1',
        });
        expect(full).toMatchObject({
            status: 'done', condition: 'worn', disposalMethod: 'sell', repairLimit: 1000, syncDone: true,
            snapshot: { amount: 248200, usefulLife: 5 }, photos: [{ path: 'p' }], approvalLine: [{ title: '담당' }],
        });
        expect(readThrough(disposalSchema, { organizationId: 'org1', status: 'weird' }).status).toBe('pending');
    });

    it('불용 신청: 신청·처리 기록과 사진이 컨버터를 통과하고, 모르는 값은 안전한 기본값이 된다', () => {
        const full = readThrough(disposalRequestSchema, {
            organizationId: 'org1', assetId: 'org1__A-1', assetCode: 'A-1', assetName: '발란스바',
            condition: 'damaged', conditionNote: '', reason: '다리 부러짐',
            photos: [{ url: 'u', thumbUrl: 't', path: 'p', thumbPath: 'tp' }],
            status: 'rejected', disposalId: null, rejectReason: '수리 예정', requestedByUid: 'emp-1', handledByUid: 'admin-1',
        });
        expect(full).toMatchObject({
            status: 'rejected', condition: 'damaged', rejectReason: '수리 예정', requestedByUid: 'emp-1', handledByUid: 'admin-1',
            assetCode: 'A-1', assetName: '발란스바', photos: [{ path: 'p' }],
        });
        const sparse = readThrough(disposalRequestSchema, { organizationId: 'org1', status: 'weird', condition: 'weird' });
        expect(sparse).toMatchObject({ status: 'requested', condition: 'other', photos: [], disposalId: null, rejectReason: null, handledByUid: null });
    });

    it('불용 결정 서류: 신청에서 만든 서류의 requestId가 통과하고, 없으면 null', () => {
        expect(readThrough(disposalSchema, { organizationId: 'org1', requestId: 'r1' }).requestId).toBe('r1');
        expect(readThrough(disposalSchema, { organizationId: 'org1', requestId: 3 }).requestId).toBeNull();
    });

    it('컨버터는 스키마에 없는 키를 조용히 제거한다 — 이 테스트들이 필요한 이유', () => {
        const result = readThrough(userSchema, {
            name: '홍길동',
            email: 'a@b.c',
            role: 'employee',
            organizationId: 'org1',
            somethingNobodyDeclared: '사라진다',
        });

        expect(result.somethingNobodyDeclared).toBeUndefined();
    });
});
