/**
 * smallTriggers.test.ts — 커버리지 0%였던 작은 트리거
 * - notifyRoleChange: superAdmin **승격**일 때만 보안 알림(이미 superAdmin·다른 역할 변경·삭제는 조용히).
 *   운영자 메일로 보낸다(Discord 알림은 2026-11-29 걷어냈다)
 * (onUserDelete는 2026-12-05 주간 배치로 옮겼다 → anonymizeDeletedAuthUsers.test.ts)
 */

const mockUpdate = jest.fn().mockResolvedValue(undefined);
const mockSet = jest.fn().mockResolvedValue(undefined);
const mockDoc = jest.fn((_id: string) => ({ update: mockUpdate, set: mockSet }));
const mockCollection = jest.fn((_name: string) => ({ doc: mockDoc }));
const mockLog = jest.fn();

const mockSendAdminAlertMail = jest.fn().mockResolvedValue(true);
jest.mock('../core/adminAlertMail', () => ({ sendAdminAlertMail: (...args: unknown[]) => mockSendAdminAlertMail(...args) }));
jest.mock('../core/params', () => ({ GMAIL_APP_PASSWORD: 'GMAIL_APP_PASSWORD' }));
jest.mock('../utils/serviceUrl', () => ({ serviceUrl: () => 'https://app.example' }));
jest.mock('firebase-admin/firestore', () => ({
    getFirestore: () => ({ collection: mockCollection }),
    FieldValue: { serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP'), delete: jest.fn(() => 'FIELD_DELETE') },
}));
jest.mock('../utils/helpers', () => ({ log: (...args: unknown[]) => mockLog(...args) }));
jest.mock('firebase-functions/v2/firestore', () => ({
    onDocumentWritten: (_opts: unknown, handler: unknown) => handler,
}));
jest.mock('firebase-functions/v2/https', () => ({
    onCall: (_opts: unknown, handler: (req: unknown) => unknown) => handler,
    HttpsError: class HttpsError extends Error {
        code: string;
        constructor(code: string, message: string) {
            super(message);
            this.code = code;
        }
    },
}));

import { notifyRoleChange } from '../handlers/triggers/notifyRoleChange';

beforeEach(() => {
    jest.clearAllMocks();
    mockUpdate.mockResolvedValue(undefined);
    mockSet.mockResolvedValue(undefined);
});

describe('notifyRoleChange — superAdmin 승격 경보', () => {
    type Doc = Record<string, unknown> | null;
    const run = (before: Doc, after: Doc) => (notifyRoleChange as unknown as (e: unknown) => Promise<void>)({
        params: { uid: 'u1' },
        data: { before: { data: () => before ?? undefined }, after: { data: () => after ?? undefined } },
    });

    it.each([
        ['직원 → superAdmin', { role: 'employee' }],
        ['관리자 → superAdmin', { role: 'admin' }],
        ['새 문서가 곧바로 superAdmin', null],
    ])('%s이면 경보를 보낸다', async (_label, before) => {
        await run(before, { role: 'superAdmin', name: '홍길동', email: 'h@x.kr', organizationId: 'org1' });
        expect(mockSendAdminAlertMail).toHaveBeenCalledTimes(1);
        const mail = mockSendAdminAlertMail.mock.calls[0][0];
        expect(mail.subject).toContain('superAdmin');
        expect(mail.lines).toEqual(expect.arrayContaining(['사용자: 홍길동', '이메일: h@x.kr', '소속 기관 ID: org1', '사용자 UID: u1']));
        expect(mail.link.href).toBe('https://app.example/super-admin/admins');
    });

    it.each([
        ['이미 superAdmin(프로필만 수정)', { role: 'superAdmin' }, { role: 'superAdmin', name: '새 이름' }],
        ['superAdmin 강등', { role: 'superAdmin' }, { role: 'admin' }],
        ['직원 → 관리자', { role: 'employee' }, { role: 'admin' }],
        ['문서 삭제', { role: 'employee' }, null],
    ])('%s은 알리지 않는다', async (_label, before, after) => {
        await run(before, after);
        expect(mockSendAdminAlertMail).not.toHaveBeenCalled();
    });

    it('빈 정보는 대체 문구로 채운다', async () => {
        await expect(run({ role: 'employee' }, { role: 'superAdmin' })).resolves.toBeUndefined();
        expect(mockSendAdminAlertMail.mock.calls[0][0].lines)
            .toEqual(expect.arrayContaining(['사용자: 이름 없음', '이메일: 이메일 없음', '소속 기관 ID: 기관 없음']));
    });
});
