/**
 * firestore/disposalRequests — 직원 불용 신청 (2026-12-04, 불용 결정 2단계)
 *
 * 고정하는 계약:
 *   - 새 신청은 처리 대기(requested)로, 신청자는 로그인한 사람, 처리 칸은 비워 둔다(Rules create 조건)
 *   - 신청 사진은 기관·신청 폴더에 올린 사람(uploadedBy)을 남긴다(storage.rules)
 *   - 조회는 모두 organizationId로 거르고, 직원 조회는 본인 uid로 거른다(Rules read 조건)
 *   - 이 재물의 내 신청은 처리 대기·진행 중만 '끝나지 않은 신청'으로 본다
 *   - 반려는 사유(앞뒤 공백 제거)와 처리한 사람·시각을, 취소는 문서와 사진 파일을 지운다
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const makeRef = (label: string) => {
    const ref: { label: string; id: string; withConverter: (...a: unknown[]) => unknown } = {
        label, id: label.split('/').pop() || 'auto', withConverter: () => ref,
    };
    return ref;
};

vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db: unknown, path: string) => makeRef(`col:${path}`)),
    doc: vi.fn((first: unknown, path?: string, id?: string) => {
        if (first && typeof first === 'object' && 'label' in (first as object) && path === undefined) return makeRef('doc:auto/new-id');
        return makeRef(`doc:${path}/${id ?? ''}`);
    }),
    query: vi.fn((ref: unknown, ...constraints: unknown[]) => ({ ref, constraints })),
    where: vi.fn((field: string, op: string, value: unknown) => ({ _type: 'where', field, op, value })),
    orderBy: vi.fn(),
    getDocs: vi.fn(), getDoc: vi.fn(),
    setDoc: vi.fn().mockResolvedValue(undefined),
    updateDoc: vi.fn().mockResolvedValue(undefined),
    deleteDoc: vi.fn().mockResolvedValue(undefined),
    serverTimestamp: vi.fn(() => '__ts__'),
}));
const deleted: string[] = [];
const uploads: Array<{ path: string; meta: Record<string, unknown> }> = [];
vi.mock('firebase/storage', () => ({
    ref: vi.fn((_s: unknown, path: string) => ({ path })),
    uploadBytes: vi.fn(async (r: { path: string }, _b: unknown, meta: Record<string, unknown>) => { uploads.push({ path: r.path, meta }); }),
    getDownloadURL: vi.fn(async (r: { path: string }) => `https://dl/${r.path}`),
    deleteObject: vi.fn(async (r: { path: string }) => { deleted.push(r.path); }),
}));
vi.mock('../../../lib/firebase', () => ({ db: {}, storage: {}, auth: { currentUser: { uid: 'emp-1' } } }));
const captureError = vi.fn();
vi.mock('../../../lib/monitoring', () => ({ captureError: (...a: unknown[]) => captureError(...a) }));
vi.mock('../../../lib/firestore/assetPhotos', () => ({
    shrinkPhoto: vi.fn(async (f: File) => f), PHOTO_SOURCE_MAX_BYTES: 30 * 1024 * 1024,
}));

import * as fs from 'firebase/firestore';
import {
    newDisposalRequestId, disposalRequestPhotoDir, uploadDisposalRequestPhoto, createDisposalRequest, getDisposalRequest,
    listMyDisposalRequests, getMyOpenRequestForAsset, listOpenDisposalRequests, listOpenRequestsForAsset,
    rejectDisposalRequest, cancelDisposalRequest,
} from '../../../lib/firestore/disposalRequests';
import type { Asset } from '../../../types/asset';
import type { DisposalRequest } from '../../../types/disposalRequest';

const asset = { id: 'org1__A-1', organizationId: 'org1', code: 'A-1', name: '발란스바', status: 'active' } as unknown as Asset;
const DIR = 'organizations/org1/disposalRequests/r1';
const photo = { url: 'u', thumbUrl: 't', path: `${DIR}/p1`, thumbPath: `${DIR}/tp1` };
const req = (over: Partial<DisposalRequest> = {}) => ({
    id: 'r1', organizationId: 'org1', assetId: asset.id, status: 'requested', photos: [photo], ...over,
}) as DisposalRequest;
const snap = (items: DisposalRequest[]) => ({ empty: items.length === 0, docs: items.map((d) => ({ data: () => d })) });
const flush = () => new Promise((r) => setTimeout(r, 0));
const whereCalls = () => vi.mocked(fs.where).mock.calls.map((c) => [c[0], c[2]]);

beforeEach(() => {
    vi.clearAllMocks();
    deleted.length = 0;
    uploads.length = 0;
});

describe('사진', () => {
    it('ID와 폴더 이름', () => {
        expect(newDisposalRequestId()).toBe('new-id');
        expect(disposalRequestPhotoDir('org1', 'r1')).toBe(DIR);
    });

    it('기관·신청 폴더에 두 장 올리고 올린 사람을 남긴다', async () => {
        const p = await uploadDisposalRequestPhoto('org1', 'r1', new File(['x'], 'a.jpg', { type: 'image/jpeg' }));
        expect(p.path).toMatch(/^organizations\/org1\/disposalRequests\/r1\/photo-/);
        expect(p.thumbPath).toMatch(/^organizations\/org1\/disposalRequests\/r1\/thumb-/);
        expect(p.url).toBe(`https://dl/${p.path}`);
        expect(uploads).toHaveLength(2);
        for (const u of uploads) expect(u.meta).toMatchObject({ contentType: 'image/jpeg', customMetadata: { uploadedBy: 'emp-1' } });
    });

    it('사진이 아니거나 너무 크면 올리지 않는다', async () => {
        await expect(uploadDisposalRequestPhoto('org1', 'r1', new File(['x'], 'a.pdf', { type: 'application/pdf' }))).rejects.toThrow('사진');
        const big = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
        Object.defineProperty(big, 'size', { value: 31 * 1024 * 1024 });
        await expect(uploadDisposalRequestPhoto('org1', 'r1', big)).rejects.toThrow('너무 큽니다');
        expect(uploads).toHaveLength(0);
    });

    it('올리다 실패하면 오류를 남기고 다시 던진다', async () => {
        const { uploadBytes } = await import('firebase/storage');
        vi.mocked(uploadBytes).mockRejectedValueOnce(new Error('net'));
        await expect(uploadDisposalRequestPhoto('org1', 'r1', new File(['x'], 'a.jpg', { type: 'image/jpeg' }))).rejects.toThrow('net');
        expect(captureError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ context: 'uploadDisposalRequestPhoto' }));
    });
});

describe('createDisposalRequest', () => {
    it('처리 대기로 만들고 신청자는 로그인한 사람, 처리 칸은 비운다', async () => {
        await createDisposalRequest({
            id: 'r1', orgId: 'org1', asset,
            values: { condition: 'broken', conditionNote: '', reason: '다리 부러짐', photos: [photo] },
        });
        const [ref, data] = vi.mocked(fs.setDoc).mock.calls[0] as unknown as [{ label: string }, Record<string, unknown>];
        expect(ref.label).toBe('doc:disposalRequests/r1');
        expect(data).toEqual({
            organizationId: 'org1', assetId: 'org1__A-1', assetCode: 'A-1', assetName: '발란스바',
            condition: 'broken', conditionNote: '', reason: '다리 부러짐', photos: [photo],
            status: 'requested', disposalId: null, rejectReason: null, requestedByUid: 'emp-1',
            createdAt: '__ts__', updatedAt: '__ts__', handledByUid: null, handledAt: null,
        });
    });

    it('실패하면 오류를 남기고 다시 던진다', async () => {
        vi.mocked(fs.setDoc).mockRejectedValueOnce(new Error('denied'));
        await expect(createDisposalRequest({ id: 'r1', orgId: 'org1', asset, values: { condition: 'worn', conditionNote: '', reason: 'x', photos: [] } }))
            .rejects.toThrow('denied');
        expect(captureError).toHaveBeenCalled();
    });
});

describe('조회', () => {
    it('한 건 — 없으면 null', async () => {
        vi.mocked(fs.getDoc).mockResolvedValueOnce({ exists: () => true, data: () => req() } as never);
        expect((await getDisposalRequest('r1'))?.id).toBe('r1');
        vi.mocked(fs.getDoc).mockResolvedValueOnce({ exists: () => false } as never);
        expect(await getDisposalRequest('r2')).toBeNull();
        vi.mocked(fs.getDoc).mockRejectedValueOnce(new Error('x'));
        await expect(getDisposalRequest('r3')).rejects.toThrow();
    });

    it('내 신청 목록은 기관과 본인 uid로 거른다', async () => {
        vi.mocked(fs.getDocs).mockResolvedValueOnce(snap([req()]) as never);
        expect(await listMyDisposalRequests('org1', 'emp-1')).toHaveLength(1);
        expect(whereCalls()).toEqual([['organizationId', 'org1'], ['requestedByUid', 'emp-1']]);
        expect(fs.orderBy).toHaveBeenCalledWith('createdAt', 'desc');
    });

    it('이 재물의 내 신청은 처리 대기·진행 중만 끝나지 않은 것으로 본다', async () => {
        vi.mocked(fs.getDocs).mockResolvedValueOnce(snap([req({ id: 'a', status: 'rejected' }), req({ id: 'b', status: 'accepted' })]) as never);
        expect((await getMyOpenRequestForAsset('org1', 'emp-1', asset.id))?.id).toBe('b');
        expect(whereCalls()).toEqual([['organizationId', 'org1'], ['requestedByUid', 'emp-1'], ['assetId', asset.id]]);

        vi.mocked(fs.getDocs).mockResolvedValueOnce(snap([req({ status: 'done' }), req({ status: 'rejected' })]) as never);
        expect(await getMyOpenRequestForAsset('org1', 'emp-1', asset.id)).toBeNull();
    });

    it('관리자 새 신청 목록과 재물별 새 신청은 기관·처리 대기로 거른다', async () => {
        vi.mocked(fs.getDocs).mockResolvedValue(snap([req()]) as never);
        await listOpenDisposalRequests('org1');
        expect(whereCalls()).toEqual([['organizationId', 'org1'], ['status', 'requested']]);
        vi.mocked(fs.where).mockClear();
        expect(await listOpenRequestsForAsset('org1', asset.id)).toHaveLength(1);
        expect(whereCalls()).toEqual([['organizationId', 'org1'], ['assetId', asset.id], ['status', 'requested']]);
    });

    it('조회가 실패하면 오류를 남기고 다시 던진다', async () => {
        vi.mocked(fs.getDocs).mockRejectedValue(new Error('denied'));
        await expect(listMyDisposalRequests('org1', 'emp-1')).rejects.toThrow();
        await expect(getMyOpenRequestForAsset('org1', 'emp-1', asset.id)).rejects.toThrow();
        await expect(listOpenDisposalRequests('org1')).rejects.toThrow();
        await expect(listOpenRequestsForAsset('org1', asset.id)).rejects.toThrow();
        expect(captureError).toHaveBeenCalledTimes(4);
    });
});

describe('반려·취소', () => {
    it('반려는 사유(공백 제거)와 처리한 사람·시각을 남긴다', async () => {
        await rejectDisposalRequest(req(), '  수리해서 더 씁니다 ');
        const [ref, data] = vi.mocked(fs.updateDoc).mock.calls[0] as unknown as [{ label: string }, Record<string, unknown>];
        expect(ref.label).toBe('doc:disposalRequests/r1');
        expect(data).toEqual({ status: 'rejected', rejectReason: '수리해서 더 씁니다', handledByUid: 'emp-1', handledAt: '__ts__', updatedAt: '__ts__' });

        vi.mocked(fs.updateDoc).mockRejectedValueOnce(new Error('denied'));
        await expect(rejectDisposalRequest(req(), '사유')).rejects.toThrow();
    });

    it('취소는 문서를 지운 뒤 사진 파일도 지운다', async () => {
        await cancelDisposalRequest(req());
        await flush();
        expect(vi.mocked(fs.deleteDoc).mock.calls[0][0]).toMatchObject({ label: 'doc:disposalRequests/r1' });
        expect(deleted.sort()).toEqual([`${DIR}/p1`, `${DIR}/tp1`]);
    });

    it('취소가 막히면(그사이 처리됨) 사진을 지우지 않고 다시 던진다', async () => {
        vi.mocked(fs.deleteDoc).mockRejectedValueOnce(new Error('denied'));
        await expect(cancelDisposalRequest(req())).rejects.toThrow('denied');
        await flush();
        expect(deleted).toEqual([]);
    });
});
