/**
 * Firestore — 불용 결정 서류 (disposals) · 2026-12-04, 불용 결정 1단계
 *
 * 기관 관리자만 읽고 쓴다(firestore.rules). 흐름:
 *   저장(pending, 결재 중) → 인쇄해 기관 전자결재에 올림 → 결재 완료 처리(done: 재물을 불용으로 + 변경 이력)
 *   → 희망이음에서도 불용으로 바꾼 뒤 '희망이음 반영' 체크.
 *
 * 사진은 Storage `organizations/{기관}/disposals/{서류 ID}/`에 둔다 — 기관 해지 파기가 이 접두사를 통째로 지운다.
 * 서류를 처음 저장하기 전에도 사진을 올릴 수 있게 서류 ID를 미리 만든다(`newDisposalId`).
 * 문서에 붙이지 않은 사진(올리고 저장하지 않고 나감)은 화면이 [취소]에서 거두고, 남은 것은 기관 해지 때 지워진다.
 *
 * 2단계(2026-12-04): 직원 불용 신청(disposalRequests)에서 만든 서류는 `requestId`를 갖는다. 서류를 저장·완료·삭제할 때
 * 신청 상태를 같은 배치로 바꾼다(진행 중 · 완료 · 새 신청으로 되돌림). 서류는 신청 사진을 그대로 쓰므로,
 * 파일은 그 서류 폴더 안의 것만 지운다(`ownPhotos`).
 */
import {
    collection, doc, query, where, orderBy, limit, getDoc, getDocs, updateDoc, deleteDoc,
    writeBatch, serverTimestamp,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { db, storage, auth } from '../firebase';
import { captureError } from '../monitoring';
import { createZodConverter, disposalSchema } from '../../schemas';
import { actorStamp } from './actorStamp';
import { shrinkPhoto, PHOTO_SOURCE_MAX_BYTES } from './assetPhotos';
import type { Asset, AssetAccounting } from '../../types/asset';
import type { Disposal, DisposalInput, DisposalPhoto, DisposalSnapshot } from '../../types/disposal';

const disposalConverter = createZodConverter(disposalSchema);

/** 새 서류 ID — 저장 전에 사진을 올릴 폴더 이름으로 쓴다 */
export const newDisposalId = (): string => doc(collection(db, 'disposals')).id;

/** 서류 사진 폴더 */
export const disposalPhotoDir = (orgId: string, disposalId: string) => `organizations/${orgId}/disposals/${disposalId}`;

/** 이 서류 폴더에 올린 사진만 — 신청에서 가져온 사진 파일은 서류가 지우지 않는다 */
export const ownPhotos = (orgId: string, disposalId: string, photos: DisposalPhoto[]): DisposalPhoto[] => {
    const dir = `${disposalPhotoDir(orgId, disposalId)}/`;
    // 썸네일도 함께 지우므로 둘 다 이 폴더여야 한다(썸네일이 없으면 원본만 본다)
    return photos.filter((p) => p.path.startsWith(dir) && (!p.thumbPath || p.thumbPath.startsWith(dir)));
};

/** 신청 처리 기록 칸 — 처리한 관리자와 시각 */
const handled = () => {
    const now = serverTimestamp();
    return { handledByUid: auth.currentUser?.uid ?? '', handledAt: now, updatedAt: now };
};

/** 저장할 때 재물에서 옮겨 적는 값 */
export function buildDisposalSnapshot(
    asset: Asset, accounting: AssetAccounting | null, spaceName: string | null,
): DisposalSnapshot {
    return {
        code: asset.code, name: asset.name, spec: asset.spec, category: asset.category,
        quantity: asset.quantity, acquiredQuantity: asset.acquiredQuantity, acquiredAt: asset.acquiredAt,
        usefulLife: asset.usefulLife ?? null, amount: accounting?.amount ?? null,
        spaceName, assetPhotoUrl: asset.photoUrl ?? null,
    };
}

/** 서류 한 건 — 없으면 null */
export const getDisposal = async (disposalId: string): Promise<Disposal | null> => {
    try {
        const snap = await getDoc(doc(db, 'disposals', disposalId).withConverter(disposalConverter));
        return snap.exists() ? (snap.data() as Disposal) : null;
    } catch (error) {
        captureError(error, { context: 'getDisposal', disposalId });
        throw error;
    }
};

/** 이 재물의 결재 중인 서류 — 없으면 null. 한 재물에 결재 중 서류는 하나만 둔다(화면이 이어서 쓰게 한다) */
export const getPendingDisposalForAsset = async (orgId: string, assetId: string): Promise<Disposal | null> => {
    try {
        const snap = await getDocs(query(
            collection(db, 'disposals').withConverter(disposalConverter),
            where('organizationId', '==', orgId),
            where('assetId', '==', assetId),
            where('status', '==', 'pending'),
            limit(1),
        ));
        return snap.empty ? null : (snap.docs[0].data() as Disposal);
    } catch (error) {
        captureError(error, { context: 'getPendingDisposalForAsset', orgId, assetId });
        throw error;
    }
};

/** 기관의 서류 전부(최근 만든 순) */
export const listDisposals = async (orgId: string): Promise<Disposal[]> => {
    try {
        const snap = await getDocs(query(
            collection(db, 'disposals').withConverter(disposalConverter),
            where('organizationId', '==', orgId),
            orderBy('createdAt', 'desc'),
        ));
        return snap.docs.map((d) => d.data() as Disposal);
    } catch (error) {
        captureError(error, { context: 'listDisposals', orgId });
        throw error;
    }
};

/** 사진 파일 지우기 — 실패해도 진행한다(남은 파일은 기관 해지 때 함께 지워진다) */
export function removeDisposalPhotoFiles(photos: DisposalPhoto[]): void {
    for (const p of photos) {
        for (const path of [p.path, p.thumbPath]) {
            if (path) deleteObject(ref(storage, path)).catch((e) => captureError(e, { context: 'removeDisposalPhotoFile' }));
        }
    }
}

/** 서류 사진 올리기 — 줄여서 두 장(1280px·320px) 올리고 주소를 돌려준다. 문서에는 저장할 때 붙는다 */
export async function uploadDisposalPhoto(orgId: string, disposalId: string, file: File): Promise<DisposalPhoto> {
    if (!file.type.startsWith('image/')) throw new Error('사진 파일이 아닙니다.');
    if (file.size > PHOTO_SOURCE_MAX_BYTES) throw new Error('파일이 너무 큽니다.');
    try {
        const [main, thumb] = await Promise.all([shrinkPhoto(file, 1280, 0.6), shrinkPhoto(file, 320, 0.05)]);
        const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const dir = disposalPhotoDir(orgId, disposalId);
        const path = `${dir}/photo-${stamp}.jpg`;
        const thumbPath = `${dir}/thumb-${stamp}.jpg`;
        const meta = { contentType: 'image/jpeg', cacheControl: 'private, max-age=31536000' };
        await Promise.all([uploadBytes(ref(storage, path), main, meta), uploadBytes(ref(storage, thumbPath), thumb, meta)]);
        const [url, thumbUrl] = await Promise.all([getDownloadURL(ref(storage, path)), getDownloadURL(ref(storage, thumbPath))]);
        return { url, thumbUrl, path, thumbPath };
    } catch (error) {
        captureError(error, { context: 'uploadDisposalPhoto', orgId });
        throw error;
    }
}

/**
 * 서류 저장 — 처음이면 만들고(결재 중), 아니면 고친다. 저장할 때마다 재물 값·결재선을 다시 옮겨 적는다.
 * 고칠 때 빠진 사진은 저장이 끝난 뒤 파일을 지운다(저장 전에 지우면 실패했을 때 서류가 없는 파일을 가리킨다).
 * `requestId`를 주면(신청에서 만든 서류) 서류에 붙이고 같은 배치로 신청을 '진행 중'으로 바꾼다 —
 * 새 서류이거나, 신청 없이 만든 결재 중 서류에 처음 붙일 때만.
 */
export const saveDisposal = async (input: {
    id: string;
    /** 이미 저장한 서류 — 없으면 새로 만든다 */
    existing: Disposal | null;
    orgId: string;
    asset: Asset;
    snapshot: DisposalSnapshot;
    approvalLine: { title: string }[];
    values: DisposalInput;
    /** 직원 신청에서 만든 서류면 그 신청 ID */
    requestId?: string | null;
}): Promise<void> => {
    const { id, existing, orgId, asset, snapshot, approvalLine, values } = input;
    const now = serverTimestamp();
    const body = { snapshot, approvalLine, ...values, updatedAt: now, ...actorStamp() };
    // 이미 다른 신청이 붙은 서류에는 붙이지 않는다(Rules도 막는다)
    const link = input.requestId && !existing?.requestId ? input.requestId : null;
    try {
        const batch = writeBatch(db);
        if (existing) {
            batch.update(doc(db, 'disposals', id), link ? { ...body, requestId: link } : body);
        } else {
            batch.set(doc(db, 'disposals', id), {
                organizationId: orgId, assetId: asset.id, status: 'pending', ...body, requestId: link,
                createdByUid: auth.currentUser?.uid ?? '', createdAt: now,
                doneByUid: null, doneAt: null, syncDone: false, syncDoneByUid: null, syncDoneAt: null,
            });
        }
        if (link) batch.update(doc(db, 'disposalRequests', link), { status: 'accepted', disposalId: id, ...handled() });
        await batch.commit();
        if (existing) {
            const kept = new Set(values.photos.map((p) => p.path));
            removeDisposalPhotoFiles(ownPhotos(orgId, id, existing.photos.filter((p) => !kept.has(p.path))));
        }
    } catch (error) {
        captureError(error, { context: 'saveDisposal', orgId, disposalId: id });
        throw error;
    }
};

/**
 * 결재 중 서류 지우기 — 이 서류 폴더의 사진 파일도 지운다. 결재를 마친 서류는 Rules가 막는다.
 * 신청에서 만든 서류면 같은 배치로 신청을 '새 신청'으로 되돌린다.
 */
export const deleteDisposal = async (d: Disposal): Promise<void> => {
    try {
        if (d.requestId) {
            const batch = writeBatch(db);
            batch.delete(doc(db, 'disposals', d.id));
            batch.update(doc(db, 'disposalRequests', d.requestId), { status: 'requested', disposalId: null, ...handled() });
            await batch.commit();
        } else {
            await deleteDoc(doc(db, 'disposals', d.id));
        }
        removeDisposalPhotoFiles(ownPhotos(d.organizationId, d.id, d.photos));
    } catch (error) {
        captureError(error, { context: 'deleteDisposal', disposalId: d.id });
        throw error;
    }
};

/**
 * 결재 완료 처리 — 한 배치로 ① 서류를 결재 완료로 ② 재물을 불용(inactive)으로 ③ 변경 이력(disposal)을 남긴다.
 * 재물이 이미 불용이면 서류만 완료로 바꾼다(재물·이력은 그대로). 신청에서 만든 서류면 신청도 '완료'로.
 */
export const completeDisposal = async (d: Disposal, asset: Asset): Promise<void> => {
    const stamp = actorStamp();
    const now = serverTimestamp();
    try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'disposals', d.id), {
            status: 'done', doneByUid: auth.currentUser?.uid ?? '', doneAt: now, updatedAt: now, ...stamp,
        });
        if (asset.status !== 'inactive') {
            batch.update(doc(db, 'assets', asset.id), { status: 'inactive', updatedAt: now, ...stamp });
            batch.set(doc(collection(db, 'history')), {
                organizationId: asset.organizationId, assetId: asset.id, code: asset.code, type: 'disposal',
                changes: { status: { before: asset.status, after: 'inactive' } }, importId: null, at: now, ...stamp,
            });
        }
        if (d.requestId) batch.update(doc(db, 'disposalRequests', d.requestId), { status: 'done', ...handled() });
        await batch.commit();
    } catch (error) {
        captureError(error, { context: 'completeDisposal', disposalId: d.id });
        throw error;
    }
};

/** 희망이음 반영 체크 — 결재를 마친 서류만(Rules) */
export const setDisposalSynced = async (d: Disposal, done: boolean): Promise<void> => {
    try {
        await updateDoc(doc(db, 'disposals', d.id), {
            syncDone: done,
            syncDoneByUid: done ? (auth.currentUser?.uid ?? '') : null,
            syncDoneAt: done ? serverTimestamp() : null,
            updatedAt: serverTimestamp(), ...actorStamp(),
        });
    } catch (error) {
        captureError(error, { context: 'setDisposalSynced', disposalId: d.id });
        throw error;
    }
};
