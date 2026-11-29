/**
 * setCustomClaims.test.ts
 * - 사용자 문서 변경 시 Custom Claims 자동 설정 로직 테스트
 * - getAuth().setCustomUserClaims mock 처리
 */

// ── Firebase Auth Mock ──
const mockSetCustomUserClaims = jest.fn().mockResolvedValue(undefined);

jest.mock('firebase-admin/auth', () => ({
    getAuth: jest.fn(() => ({
        setCustomUserClaims: mockSetCustomUserClaims,
    })),
}));

// ── 지금의 사용자 문서 Mock ──
// 트리거는 이벤트 값이 아니라 지금 문서로 맞춘다(2026-11-29). 기본값은 '이벤트 after와 같은 문서'이고,
// currentDocOverride를 정하면 그 사이 문서가 바뀐 경우를 흉내 낸다(undefined면 기본값, null이면 문서 없음).
let lastEventAfter: any = null;
let currentDocOverride: any = undefined;
const mockGet = jest.fn(async () => {
    const d = currentDocOverride !== undefined ? currentDocOverride : lastEventAfter;
    return { exists: !!d, data: () => d ?? undefined };
});
jest.mock('firebase-admin/firestore', () => ({
    getFirestore: jest.fn(() => ({ doc: jest.fn(() => ({ get: mockGet })) })),
}));

const mockSendAdminAlertMail = jest.fn().mockResolvedValue(true);
jest.mock('../core/adminAlertMail', () => ({ sendAdminAlertMail: (...a: unknown[]) => mockSendAdminAlertMail(...a) }));
jest.mock('../core/params', () => ({ GMAIL_APP_PASSWORD: 'GMAIL_APP_PASSWORD' }));
jest.mock('../utils/serviceUrl', () => ({ serviceUrl: () => 'https://example.test' }));

let capturedOptions: any;
jest.mock('firebase-functions/firestore', () => ({
    onDocumentWritten: (options: any, handler: any) => {
        capturedOptions = options;
        capturedHandler = (event: any) => {
            lastEventAfter = event.data?.after?.data() ?? null;
            return handler(event);
        };
    },
}));

let capturedHandler: any;

// 모듈 로드 (capturedHandler에 핸들러 저장)
require("../handlers/triggers/setCustomClaims");

// ──────────────────────────────────────────────────
describe('setCustomClaims — Custom Claims 자동 설정', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, 'log').mockImplementation();
        jest.spyOn(console, 'warn').mockImplementation();
        jest.spyOn(console, 'error').mockImplementation();
    });

    afterEach(() => {
        jest.restoreAllMocks();
        currentDocOverride = undefined;
    });

    it('문서 삭제 시 (after=null) Claims를 빈 객체로 초기화', async () => {
        const event = {
            params: { uid: 'user-123' },
            data: {
                before: { data: () => ({ role: 'admin', organizationId: 'org1' }) },
                after: { data: () => null },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-123', {});
    });

    it('새 문서 생성 시 role과 orgId Claims 설정', async () => {
        const event = {
            params: { uid: 'user-456' },
            data: {
                before: { data: () => null },
                after: {
                    data: () => ({
                        role: 'admin',
                        organizationId: 'org2',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-456', {
            role: 'admin',
            orgId: 'org2',
        });
    });

    it('role, orgId 변경이 없으면 setCustomUserClaims 호출 안 함 (불필요한 업데이트 방지)', async () => {
        const event = {
            params: { uid: 'user-789' },
            data: {
                before: {
                    data: () => ({
                        role: 'employee',
                        organizationId: 'org3',
                        displayName: '이름변경전',
                    }),
                },
                after: {
                    data: () => ({
                        role: 'employee',
                        organizationId: 'org3',
                        displayName: '이름변경후',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).not.toHaveBeenCalled();
    });

    it('role이 변경되면 Claims 업데이트', async () => {
        const event = {
            params: { uid: 'user-101' },
            data: {
                before: {
                    data: () => ({
                        role: 'employee',
                        organizationId: 'org4',
                    }),
                },
                after: {
                    data: () => ({
                        role: 'admin',
                        organizationId: 'org4',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-101', {
            role: 'admin',
            orgId: 'org4',
        });
    });

    it('orgId가 없을 때 role만 있으면 orgId는 null로 설정', async () => {
        const event = {
            params: { uid: 'user-202' },
            data: {
                before: { data: () => null },
                after: {
                    data: () => ({
                        role: 'superAdmin',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-202', {
            role: 'superAdmin',
            orgId: null,
        });
    });

    it('정의되지 않은 role은 employee로 강등 (권한 상승 방지)', async () => {
        const event = {
            params: { uid: 'user-204' },
            data: {
                before: { data: () => null },
                after: {
                    data: () => ({
                        role: 'hacker-made-up-role',
                        organizationId: 'org7',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-204', {
            role: 'employee',
            orgId: 'org7',
        });
    });

    it('role이 없으면 기본값 "employee"로 설정', async () => {
        const event = {
            params: { uid: 'user-303' },
            data: {
                before: { data: () => null },
                after: {
                    data: () => ({
                        organizationId: 'org5',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-303', {
            role: 'employee',
            orgId: 'org5',
        });
    });

    it('auth/user-not-found 에러 발생 시 경고 로그 후 정상 종료', async () => {
        mockSetCustomUserClaims.mockRejectedValueOnce({ code: 'auth/user-not-found' });

        const event = {
            params: { uid: 'ghost-user' },
            data: {
                before: { data: () => null },
                after: {
                    data: () => ({
                        role: 'employee',
                        organizationId: 'org6',
                    }),
                },
            },
        };

        await expect(capturedHandler(event)).resolves.not.toThrow();
        expect(console.warn).toHaveBeenCalled();
    });
    // ── 2026-11-29: 실패를 삼키지 않는다(재시도·운영 경보, 지금 문서 기준) ──
    const roleChange = (time: string) => ({
        params: { uid: 'user-901' },
        time,
        data: {
            before: { data: () => ({ role: 'admin', organizationId: 'org1' }) },
            after: { data: () => ({ role: 'employee', organizationId: 'org1' }) },
        },
    });

    it('재전달을 받도록 retry를 켜고, 경보 메일용 비밀값을 선언한다', () => {
        expect(capturedOptions).toMatchObject({ document: 'users/{uid}', retry: true, secrets: ['GMAIL_APP_PASSWORD'] });
    });

    it('일시적 실패는 던져서 다시 받는다(경보 메일은 아직 안 보냄)', async () => {
        mockSetCustomUserClaims.mockRejectedValueOnce(Object.assign(new Error('unavailable'), { code: 'auth/internal-error' }));
        await expect(capturedHandler(roleChange(new Date().toISOString()))).rejects.toThrow('unavailable');
        expect(mockSendAdminAlertMail).not.toHaveBeenCalled();
    });

    it('1시간이 지나도 실패하면 재시도를 멈추고 운영자에게 경보 메일을 보낸다', async () => {
        mockSetCustomUserClaims.mockRejectedValueOnce(Object.assign(new Error('unavailable'), { code: 'auth/internal-error' }));
        const old = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
        await expect(capturedHandler(roleChange(old))).resolves.toBeUndefined();
        expect(mockSendAdminAlertMail).toHaveBeenCalledTimes(1);
        expect(mockSendAdminAlertMail.mock.calls[0][0]).toMatchObject({ subject: expect.stringContaining('권한') });
        expect(mockSendAdminAlertMail.mock.calls[0][0].lines.join(' ')).toContain('user-901');
    });

    it('늦게 도착한 옛 이벤트도 지금 문서 기준으로 맞춘다(그 사이 바뀐 권한을 되돌리지 않음)', async () => {
        // 이벤트는 admin → employee 강등이지만, 그 사이 다른 기관으로 옮겨 다시 admin이 됐다
        currentDocOverride = { role: 'admin', organizationId: 'org2' };
        await capturedHandler(roleChange(new Date().toISOString()));
        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-901', { role: 'admin', orgId: 'org2' });
    });

    it('수정 이벤트라도 지금 문서가 없으면(그 사이 삭제) Claims를 비운다', async () => {
        currentDocOverride = null;
        await capturedHandler(roleChange(new Date().toISOString()));
        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-901', {});
    });

    it('role·orgId가 그대로면 문서를 읽지도 않는다', async () => {
        await capturedHandler({
            params: { uid: 'user-902' },
            time: new Date().toISOString(),
            data: {
                before: { data: () => ({ role: 'employee', organizationId: 'org3', name: 'a' }) },
                after: { data: () => ({ role: 'employee', organizationId: 'org3', name: 'b' }) },
            },
        });
        expect(mockGet).not.toHaveBeenCalled();
    });
});
