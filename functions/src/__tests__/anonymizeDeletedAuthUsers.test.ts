/**
 * anonymizeDeletedAuthUsers — 로그인 계정이 지워진 사용자 문서 익명화 (옛 onUserDelete 대체)
 *
 * 익명화는 되돌릴 수 없으므로 "누구를 익명화하지 않는가"를 촘촘히 고정한다.
 */
import {
    anonymizeDeletedAuthUsers, anonymizedUserFields, selectDeletedAccountDocs, MAX_ANONYMIZE_PER_RUN,
} from '../services/account/anonymizeDeletedAuthUsers';

jest.mock('firebase-admin/firestore', () => ({
    FieldValue: { serverTimestamp: () => 'SERVER_TIMESTAMP', delete: () => 'FIELD_DELETE' },
}));
const mockLog = jest.fn();
jest.mock('../utils/helpers', () => ({ log: (...args: unknown[]) => mockLog(...args) }));

describe('selectDeletedAccountDocs — 누구를 익명화하나', () => {
    it('계정이 없고 아직 익명화되지 않은 문서만 고른다', () => {
        const picked = selectDeletedAccountDocs(
            [
                { uid: 'gone', anonymized: false },
                { uid: 'gone-done', anonymized: true },
                { uid: 'alive', anonymized: false },
            ],
            new Set(['alive']),
        );
        expect(picked).toEqual(['gone']);
    });
});

describe('anonymizedUserFields — 옛 onUserDelete와 같은 필드', () => {
    it('이름·이메일·전화·사진을 지우고 비활성·삭제 시각을 남기며 행위자 스탬프를 지운다', () => {
        expect(anonymizedUserFields('u1')).toEqual({
            name: '*** (탈퇴된 사용자)',
            email: 'deleted-user-u1@example.com',
            phone: '***-****-****',
            status: 'disabled',
            photoURL: '',
            deletedAt: 'SERVER_TIMESTAMP',
            lastEditedByUid: 'FIELD_DELETE',
        });
    });
});

// ── 실행 ──
function makeDeps(opts: {
    authUids: string[];
    userDocs: Array<{ uid: string; deletedAt?: unknown }>;
    /** 목록을 읽은 뒤 가입해 getUsers 재확인에서 계정이 나오는 uid */
    joinedLater?: string[];
    /** listUsers를 여러 쪽으로 나눠 돌려줄 때 쪽 크기 */
    pageSize?: number;
}) {
    const updates: Array<{ uid: string; data: Record<string, unknown> }> = [];
    const joined = new Set(opts.joinedLater ?? []);
    const pageSize = opts.pageSize ?? 1000;

    const auth = {
        listUsers: jest.fn(async (_max?: number, token?: string) => {
            const start = token ? Number(token) : 0;
            const users = opts.authUids.slice(start, start + pageSize).map((uid) => ({ uid }));
            const next = start + pageSize < opts.authUids.length ? String(start + pageSize) : undefined;
            return { users, pageToken: next };
        }),
        getUsers: jest.fn(async (ids: Array<{ uid: string }>) => ({
            users: ids.filter((id) => joined.has(id.uid)).map((id) => ({ uid: id.uid })),
            notFound: ids.filter((id) => !joined.has(id.uid)),
        })),
    };

    let pending: Array<{ uid: string; data: Record<string, unknown> }> = [];
    const db = {
        collection: (name: string) => ({
            select: (_field: string) => ({
                get: async () => ({
                    docs: opts.userDocs.map((d) => ({ id: d.uid, get: (f: string) => (f === 'deletedAt' ? d.deletedAt : undefined) })),
                }),
            }),
            doc: (uid: string) => ({ path: `${name}/${uid}`, uid }),
        }),
        batch: () => ({
            update: (ref: { uid: string }, data: Record<string, unknown>) => pending.push({ uid: ref.uid, data }),
            commit: async () => { updates.push(...pending); pending = []; },
        }),
    };

    return { auth, db, updates };
}

describe('anonymizeDeletedAuthUsers — 실행', () => {
    beforeEach(() => jest.clearAllMocks());

    it('계정이 지워진 문서만 익명화하고 결과를 남긴다', async () => {
        const { auth, db, updates } = makeDeps({
            authUids: ['alive'],
            userDocs: [{ uid: 'alive' }, { uid: 'gone' }, { uid: 'gone-done', deletedAt: 'TS' }],
        });
        const result = await anonymizeDeletedAuthUsers({ auth: auth as never, db: db as never });

        expect(result).toEqual({ candidates: 1, anonymized: 1, skippedExists: 0 });
        expect(updates).toEqual([{ uid: 'gone', data: anonymizedUserFields('gone') }]);
        expect(mockLog).toHaveBeenCalledWith('INFO', 'anonymizeDeletedAuthUsers', expect.any(String), result);
    });

    it('목록을 읽은 뒤 가입한 사람은 재확인에서 걸러 건드리지 않는다', async () => {
        const { auth, db, updates } = makeDeps({
            authUids: [],
            userDocs: [{ uid: 'new-member' }, { uid: 'gone' }],
            joinedLater: ['new-member'],
        });
        const result = await anonymizeDeletedAuthUsers({ auth: auth as never, db: db as never });

        expect(result).toEqual({ candidates: 2, anonymized: 1, skippedExists: 1 });
        expect(updates.map((u) => u.uid)).toEqual(['gone']);
    });

    it('계정 목록의 모든 쪽을 읽는다(첫 쪽만 보면 뒤쪽 회원을 지워진 계정으로 오판한다)', async () => {
        const { auth, db, updates } = makeDeps({
            authUids: ['a', 'b', 'c'],
            userDocs: [{ uid: 'a' }, { uid: 'b' }, { uid: 'c' }],
            pageSize: 1,
        });
        const result = await anonymizeDeletedAuthUsers({ auth: auth as never, db: db as never });

        expect(auth.listUsers).toHaveBeenCalledTimes(3);
        expect(result.candidates).toBe(0);
        expect(updates).toEqual([]);
        expect(auth.getUsers).not.toHaveBeenCalled();
    });

    it(`한 번에 ${MAX_ANONYMIZE_PER_RUN}개까지만 처리하고, 재확인은 100개씩 나눠 묻는다`, async () => {
        const many = Array.from({ length: MAX_ANONYMIZE_PER_RUN + 50 }, (_, i) => ({ uid: `g${i}` }));
        const { auth, db, updates } = makeDeps({ authUids: [], userDocs: many });
        const result = await anonymizeDeletedAuthUsers({ auth: auth as never, db: db as never });

        expect(result.candidates).toBe(MAX_ANONYMIZE_PER_RUN + 50);
        expect(result.anonymized).toBe(MAX_ANONYMIZE_PER_RUN);
        expect(updates).toHaveLength(MAX_ANONYMIZE_PER_RUN);
        for (const call of auth.getUsers.mock.calls) expect(call[0].length).toBeLessThanOrEqual(100);
    });
});
