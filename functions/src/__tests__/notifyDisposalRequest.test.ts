/**
 * notifyDisposalRequest.test.ts — 불용 신청 알림 (2026-12-04, 2단계)
 * - 새 신청은 그 기관 관리자(사용 중지·신청자 본인 제외)에게 앱 알림 + 푸시
 * - 신청자별 일일 상한을 넘으면 알림만 생략한다
 * - 진행 중·반려(사유 포함)·완료로 바뀌면 신청자에게, 되돌림·취소는 알리지 않는다
 */

const mockCheckRateLimitBySubject = jest.fn().mockResolvedValue(false);
const mockUsersGet = jest.fn();
const mockWhere = jest.fn();

jest.mock('firebase-admin/firestore', () => {
    const chain = { where: (...a: unknown[]) => { mockWhere(...a); return chain; }, get: () => mockUsersGet() };
    return { getFirestore: jest.fn(() => ({ collection: jest.fn(() => chain) })) };
});
const mockInApp = jest.fn().mockResolvedValue(undefined);
const mockPush = jest.fn().mockResolvedValue(undefined);
jest.mock('../services/alimtalk/sendNotification', () => ({
    createInAppNotification: (...a: unknown[]) => mockInApp(...a),
    sendPushToUser: (...a: unknown[]) => mockPush(...a),
}));
jest.mock('../utils/rateLimit', () => ({
    checkRateLimitBySubject: (...args: unknown[]) => mockCheckRateLimitBySubject(...args),
}));
jest.mock('../utils/helpers', () => ({ log: jest.fn() }));
jest.mock('../utils/serviceUrl', () => ({ serviceUrl: () => 'https://app.test' }));
jest.mock('firebase-functions/v2/firestore', () => ({
    onDocumentWritten: jest.fn((_opts: unknown, handler: unknown) => handler),
}));

import { notifyDisposalRequest, resultMessage } from '../handlers/triggers/notifyDisposalRequest';

type Handler = (event: unknown) => Promise<void>;
const side = (d: Record<string, unknown> | null) => ({ exists: d !== null, data: () => d });
const run = (before: Record<string, unknown> | null, after: Record<string, unknown> | null) =>
    (notifyDisposalRequest as unknown as Handler)({ data: { before: side(before), after: side(after) } });

const base = { organizationId: 'org1', assetCode: 'A-1', assetName: '발란스바', requestedByUid: 'emp1', rejectReason: null };
const user = (id: string, data: Record<string, unknown> = {}) => ({ id, data: () => data });

describe('notifyDisposalRequest', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockCheckRateLimitBySubject.mockResolvedValue(false);
        mockUsersGet.mockResolvedValue({ docs: [user('adm1'), user('adm2', { status: 'disabled' }), user('emp1')] });
    });

    it('새 신청은 기관 관리자에게 앱 알림과 푸시를 보낸다(사용 중지·신청자 본인 제외)', async () => {
        await run(null, { ...base, status: 'requested' });
        expect(mockWhere).toHaveBeenCalledWith('organizationId', '==', 'org1');
        expect(mockWhere).toHaveBeenCalledWith('role', '==', 'admin');
        expect(mockInApp).toHaveBeenCalledTimes(1);
        expect(mockInApp.mock.calls[0]).toEqual(['adm1', 'disposal_request', '새 불용 신청이 들어왔습니다', expect.stringContaining('발란스바(A-1)'), 'org1']);
        expect(mockPush).toHaveBeenCalledWith('adm1', expect.any(Object), { link: 'https://app.test/admin/disposals' });
    });

    it('신청자 일일 상한을 넘으면 알림을 생략한다', async () => {
        mockCheckRateLimitBySubject.mockResolvedValue(true);
        await run(null, { ...base, status: 'requested' });
        expect(mockCheckRateLimitBySubject).toHaveBeenCalledWith('disposalRequestAlert', 'uid_emp1', 20, 86400, 'closed');
        expect(mockInApp).not.toHaveBeenCalled();
        expect(mockPush).not.toHaveBeenCalled();
    });

    it('반려되면 신청자에게 사유를 담아 알린다', async () => {
        await run({ ...base, status: 'requested' }, { ...base, status: 'rejected', rejectReason: '아직 쓸 수 있음' });
        expect(mockInApp).toHaveBeenCalledWith('emp1', 'disposal_result', '불용 신청이 반려되었습니다', expect.stringContaining('사유: 아직 쓸 수 있음'), 'org1');
        expect(mockPush).toHaveBeenCalledWith('emp1', expect.any(Object), { link: 'https://app.test/employee/disposal-requests' });
        expect(mockCheckRateLimitBySubject).not.toHaveBeenCalled();
    });

    it('진행 중·완료로 바뀌면 신청자에게 알린다', async () => {
        await run({ ...base, status: 'requested' }, { ...base, status: 'accepted' });
        await run({ ...base, status: 'accepted' }, { ...base, status: 'done' });
        expect(mockInApp.mock.calls.map((c) => c[2])).toEqual(['불용 신청이 진행 중입니다', '불용 결정이 끝났습니다']);
    });

    it('새 신청으로 되돌아감·상태 그대로·취소(삭제)는 알리지 않는다', async () => {
        await run({ ...base, status: 'accepted' }, { ...base, status: 'requested' });
        await run({ ...base, status: 'requested' }, { ...base, status: 'requested' });
        await run({ ...base, status: 'requested' }, null);
        expect(mockInApp).not.toHaveBeenCalled();
        expect(mockPush).not.toHaveBeenCalled();
    });
});

describe('resultMessage', () => {
    it('재물 이름이 없으면 코드, 둘 다 없으면 "재물"', () => {
        expect(resultMessage({ status: 'done', assetCode: 'A-9', assetName: null })?.body).toContain('A-9의');
        expect(resultMessage({ status: 'done' })?.body).toContain('재물의');
        expect(resultMessage({ status: 'rejected', assetName: '의자' })?.body).not.toContain('사유');
        expect(resultMessage({ status: 'requested' })).toBeNull();
    });
});
