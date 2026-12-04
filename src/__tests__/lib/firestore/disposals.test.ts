/**
 * firestore/disposals — 불용 결정 서류 (2026-12-04)
 *
 * 고정하는 계약:
 *   - 새 서류는 결재 중(pending)으로 만들고 작성자·결재 기록 칸을 비워 둔다(Rules create 조건)
 *   - 고칠 때 빠진 사진은 저장이 끝난 뒤 파일을 지운다
 *   - 결재 완료 처리는 한 배치로 서류 done + 재물 불용 + 변경 이력(disposal). 이미 불용이면 서류만
 *   - 희망이음 반영 체크는 체크한 사람·시각을 함께, 취소하면 비운다
 *   - 목록·결재 중 찾기는 organizationId로 거른다
 *   - (2단계) 신청에서 만든 서류는 같은 배치로 신청을 진행 중·완료로, 지우면 처리 대기로 되돌린다
 *   - (2단계) 파일은 그 서류 폴더 안의 것만 지운다 — 서류가 가리키는 신청 사진은 남긴다
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const makeRef = (label: string) => {
    const ref: { label: string; id: string; withConverter: (...a: unknown[]) => unknown } = {
        label, id: label.split('/').pop() || 'auto', withConverter: () => ref,
    };
    return ref;
};
let autoId = 0;
const batches: Array<{ ops: Array<{ kind: string; label: string; data: Record<string, unknown> }> }> = [];

vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db: unknown, path: string) => makeRef(`col:${path}`)),
    doc: vi.fn((first: unknown, path?: string, id?: string) => {
        if (first && typeof first === 'object' && 'label' in (first as object) && path === undefined) {
            autoId++;
            return makeRef(`${(first as { label: string }).label.replace('col:', 'doc:')}/auto${autoId}`);
        }
        return makeRef(`doc:${path}/${id ?? ''}`);
    }),
    query: vi.fn((ref: unknown, ...constraints: unknown[]) => ({ ref, constraints })),
    where: vi.fn((field: string, op: string, value: unknown) => ({ _type: 'where', field, op, value })),
    orderBy: vi.fn(), limit: vi.fn(),
    getDocs: vi.fn(), getDoc: vi.fn(),
    setDoc: vi.fn().mockResolvedValue(undefined),
    updateDoc: vi.fn().mockResolvedValue(undefined),
    deleteDoc: vi.fn().mockResolvedValue(undefined),
    writeBatch: vi.fn(() => {
        const b = { ops: [] as Array<{ kind: string; label: string; data: Record<string, unknown> }> };
        batches.push(b);
        return {
            set: (ref: { label: string }, data: Record<string, unknown>) => b.ops.push({ kind: 'set', label: ref.label, data }),
            update: (ref: { label: string }, data: Record<string, unknown>) => b.ops.push({ kind: 'update', label: ref.label, data }),
            delete: (ref: { label: string }) => b.ops.push({ kind: 'delete', label: ref.label, data: {} }),
            commit: vi.fn().mockResolvedValue(undefined),
        };
    }),
    serverTimestamp: vi.fn(() => '__ts__'),
}));
const deleted: string[] = [];
vi.mock('firebase/storage', () => ({
    ref: vi.fn((_s: unknown, path: string) => ({ path })),
    uploadBytes: vi.fn().mockResolvedValue(undefined),
    getDownloadURL: vi.fn(async (r: { path: string }) => `https://dl/${r.path}`),
    deleteObject: vi.fn(async (r: { path: string }) => { deleted.push(r.path); }),
}));
vi.mock('../../../lib/firebase', () => ({ db: {}, storage: {}, auth: { currentUser: { uid: 'admin-1' } } }));
vi.mock('../../../lib/monitoring', () => ({ captureError: vi.fn() }));
vi.mock('../../../lib/firestore/assetPhotos', () => ({
    shrinkPhoto: vi.fn(async (f: File) => f), PHOTO_SOURCE_MAX_BYTES: 30 * 1024 * 1024,
}));

import * as fs from 'firebase/firestore';
import {
    saveDisposal, completeDisposal, setDisposalSynced, listDisposals, getPendingDisposalForAsset,
    buildDisposalSnapshot, uploadDisposalPhoto, deleteDisposal, ownPhotos,
} from '../../../lib/firestore/disposals';
import type { Asset } from '../../../types/asset';
import type { Disposal, DisposalInput } from '../../../types/disposal';

const asset = {
    id: 'org1__A-1', organizationId: 'org1', code: 'A-1', name: '발란스바', spec: null, category: null, quantity: 1,
    acquiredQuantity: 1, acquiredAt: '2017-11-01', usefulLife: 5, status: 'active', photoUrl: 'https://x/a.jpg',
} as unknown as Asset;
const DIR = 'organizations/org1/disposals/d1';
const REQ_DIR = 'organizations/org1/disposalRequests/r1';
const photo = (n: number, dir = DIR) => ({ url: `u${n}`, thumbUrl: `t${n}`, path: `${dir}/p${n}`, thumbPath: `${dir}/tp${n}` });
const values: DisposalInput = {
    docDate: '2026-12-04', unit: '개', condition: 'broken', conditionNote: '', usageHistory: '', reason: '마모',
    otherUse: '없음', disposalMethod: 'discard', disposalMethodNote: '', etc: '', repairLimit: null, repairCost: null,
    photos: [photo(1)],
};
const existing = { id: 'd1', organizationId: 'org1', assetId: asset.id, status: 'pending', photos: [photo(1), photo(2)] } as unknown as Disposal;
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
    vi.clearAllMocks();
    batches.length = 0;
    deleted.length = 0;
    autoId = 0;
});

describe('buildDisposalSnapshot', () => {
    it('재물 값·금액·공간 이름·대표 사진을 옮겨 적는다', () => {
        expect(buildDisposalSnapshot(asset, { amount: 248200 } as never, '3층')).toMatchObject({
            code: 'A-1', name: '발란스바', amount: 248200, spaceName: '3층', assetPhotoUrl: 'https://x/a.jpg', usefulLife: 5,
        });
        expect(buildDisposalSnapshot(asset, null, null).amount).toBeNull();
    });
});

describe('saveDisposal', () => {
    const snapshot = buildDisposalSnapshot(asset, null, null);

    it('새 서류는 결재 중으로 만들고 결재 기록 칸을 비운다', async () => {
        await saveDisposal({ id: 'd1', existing: null, orgId: 'org1', asset, snapshot, approvalLine: [{ title: '담당' }], values });
        expect(batches).toHaveLength(1);
        expect(batches[0].ops).toHaveLength(1);
        const { kind, label, data } = batches[0].ops[0];
        expect([kind, label]).toEqual(['set', 'doc:disposals/d1']);
        expect(data).toMatchObject({ requestId: null,
            organizationId: 'org1', assetId: 'org1__A-1', status: 'pending', createdByUid: 'admin-1', lastEditedByUid: 'admin-1',
            doneByUid: null, doneAt: null, syncDone: false, syncDoneByUid: null, syncDoneAt: null,
            approvalLine: [{ title: '담당' }], reason: '마모', createdAt: '__ts__', updatedAt: '__ts__',
        });
    });

    it('고칠 때는 내용만 바꾸고, 빠진 사진 파일을 지운다', async () => {
        await saveDisposal({ id: 'd1', existing, orgId: 'org1', asset, snapshot, approvalLine: [], values });
        await flush();
        const [op] = batches[0].ops;
        expect(op.kind).toBe('update');
        expect(op.data).not.toHaveProperty('status');
        expect(op.data).not.toHaveProperty('createdByUid');
        expect(op.data).not.toHaveProperty('requestId');
        expect(deleted.sort()).toEqual([`${DIR}/p2`, `${DIR}/tp2`]);
    });

    it('신청에서 만든 새 서류는 requestId를 붙이고 같은 배치로 신청을 진행 중으로 바꾼다', async () => {
        await saveDisposal({ id: 'd1', existing: null, orgId: 'org1', asset, snapshot, approvalLine: [], values, requestId: 'r1' });
        const ops = batches[0].ops;
        expect(ops.map((o) => [o.kind, o.label])).toEqual([['set', 'doc:disposals/d1'], ['update', 'doc:disposalRequests/r1']]);
        expect(ops[0].data).toMatchObject({ requestId: 'r1' });
        expect(ops[1].data).toEqual({ status: 'accepted', disposalId: 'd1', handledByUid: 'admin-1', handledAt: '__ts__', updatedAt: '__ts__' });
    });

    it('결재 중 서류에 신청을 붙이면 서류 수정과 신청 진행 중을 함께 쓴다', async () => {
        await saveDisposal({ id: 'd1', existing, orgId: 'org1', asset, snapshot, approvalLine: [], values: { ...values, photos: existing.photos }, requestId: 'r1' });
        const ops = batches[0].ops;
        expect(ops.map((o) => [o.kind, o.label])).toEqual([['update', 'doc:disposals/d1'], ['update', 'doc:disposalRequests/r1']]);
        expect(ops[0].data).toMatchObject({ requestId: 'r1' });
    });

    it('이미 신청이 붙은 서류는 다른 신청으로 바꾸지 않는다', async () => {
        const linked = { ...existing, requestId: 'r0' } as Disposal;
        await saveDisposal({ id: 'd1', existing: linked, orgId: 'org1', asset, snapshot, approvalLine: [], values: { ...values, photos: existing.photos }, requestId: 'r1' });
        const ops = batches[0].ops;
        expect(ops).toHaveLength(1);
        expect(ops[0].data).not.toHaveProperty('requestId');
    });

    it('신청 사진을 빼도 신청 폴더 파일은 지우지 않는다', async () => {
        const mixed = { ...existing, photos: [photo(1), photo(5, REQ_DIR)] } as Disposal;
        await saveDisposal({ id: 'd1', existing: mixed, orgId: 'org1', asset, snapshot, approvalLine: [], values: { ...values, photos: [] } });
        await flush();
        expect(deleted.sort()).toEqual([`${DIR}/p1`, `${DIR}/tp1`]);
    });
});

describe('completeDisposal', () => {
    it('한 배치로 서류 완료 · 재물 불용 · 변경 이력을 쓴다', async () => {
        await completeDisposal(existing, asset);
        expect(batches).toHaveLength(1);
        const ops = batches[0].ops;
        expect(ops.map((o) => o.label)).toEqual(['doc:disposals/d1', 'doc:assets/org1__A-1', 'doc:history/auto1']);
        expect(ops[0].data).toMatchObject({ status: 'done', doneByUid: 'admin-1', doneAt: '__ts__' });
        expect(ops[1].data).toMatchObject({ status: 'inactive', updatedAt: '__ts__', lastEditedByUid: 'admin-1' });
        expect(ops[2].data).toMatchObject({ type: 'disposal', changes: { status: { before: 'active', after: 'inactive' } }, importId: null });
    });

    it('재물이 이미 불용이면 서류만 완료로 바꾼다', async () => {
        await completeDisposal(existing, { ...asset, status: 'inactive' });
        expect(batches[0].ops.map((o) => o.label)).toEqual(['doc:disposals/d1']);
    });

    it('신청에서 만든 서류면 같은 배치로 신청도 완료로 바꾼다', async () => {
        await completeDisposal({ ...existing, requestId: 'r1' } as Disposal, { ...asset, status: 'inactive' });
        const ops = batches[0].ops;
        expect(ops.map((o) => o.label)).toEqual(['doc:disposals/d1', 'doc:disposalRequests/r1']);
        expect(ops[1].data).toEqual({ status: 'done', handledByUid: 'admin-1', handledAt: '__ts__', updatedAt: '__ts__' });
    });
});

describe('setDisposalSynced', () => {
    it('체크하면 사람·시각을, 취소하면 비운다', async () => {
        await setDisposalSynced(existing, true);
        expect(vi.mocked(fs.updateDoc).mock.calls[0][1]).toMatchObject({ syncDone: true, syncDoneByUid: 'admin-1', syncDoneAt: '__ts__' });
        await setDisposalSynced(existing, false);
        expect(vi.mocked(fs.updateDoc).mock.calls[1][1]).toMatchObject({ syncDone: false, syncDoneByUid: null, syncDoneAt: null });
    });
});

describe('조회', () => {
    it('목록과 결재 중 찾기는 organizationId로 거른다', async () => {
        vi.mocked(fs.getDocs).mockResolvedValue({ empty: true, docs: [] } as never);
        await listDisposals('org1');
        expect(await getPendingDisposalForAsset('org1', asset.id)).toBeNull();
        expect(fs.where).toHaveBeenCalledWith('organizationId', '==', 'org1');
        expect(fs.where).toHaveBeenCalledWith('status', '==', 'pending');
        expect(vi.mocked(fs.where).mock.calls.filter((c) => c[0] === 'organizationId')).toHaveLength(2);
    });
});

describe('사진', () => {
    it('기관·서류 폴더에 두 장 올리고 주소를 돌려준다', async () => {
        const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
        const p = await uploadDisposalPhoto('org1', 'd1', file);
        expect(p.path).toMatch(/^organizations\/org1\/disposals\/d1\/photo-/);
        expect(p.thumbPath).toMatch(/^organizations\/org1\/disposals\/d1\/thumb-/);
        expect(p.url).toBe(`https://dl/${p.path}`);
    });

    it('사진이 아닌 파일은 막는다', async () => {
        await expect(uploadDisposalPhoto('org1', 'd1', new File(['x'], 'a.pdf', { type: 'application/pdf' }))).rejects.toThrow('사진');
    });

    it('서류를 지우면 사진 파일도 지운다', async () => {
        await deleteDisposal(existing);
        await flush();
        expect(fs.deleteDoc).toHaveBeenCalledTimes(1);
        expect(deleted.sort()).toEqual([`${DIR}/p1`, `${DIR}/p2`, `${DIR}/tp1`, `${DIR}/tp2`]);
    });

    it('신청에서 만든 서류를 지우면 같은 배치로 신청을 처리 대기로 되돌리고, 신청 사진은 남긴다', async () => {
        const linked = { ...existing, requestId: 'r1', photos: [photo(1), photo(5, REQ_DIR)] } as Disposal;
        await deleteDisposal(linked);
        await flush();
        expect(fs.deleteDoc).not.toHaveBeenCalled();
        const ops = batches[0].ops;
        expect(ops.map((o) => [o.kind, o.label])).toEqual([['delete', 'doc:disposals/d1'], ['update', 'doc:disposalRequests/r1']]);
        expect(ops[1].data).toEqual({ status: 'requested', disposalId: null, handledByUid: 'admin-1', handledAt: '__ts__', updatedAt: '__ts__' });
        expect(deleted.sort()).toEqual([`${DIR}/p1`, `${DIR}/tp1`]);
    });

    it('ownPhotos는 사진과 썸네일이 모두 그 서류 폴더에 있을 때만 남긴다', () => {
        const odd = { url: 'u', thumbUrl: 't', path: `${DIR}/p9`, thumbPath: `${REQ_DIR}/tp9` };
        expect(ownPhotos('org1', 'd1', [photo(1), photo(2, REQ_DIR), odd])).toEqual([photo(1)]);
        expect(ownPhotos('org1', 'd10', [photo(1)])).toEqual([]);
    });
});
