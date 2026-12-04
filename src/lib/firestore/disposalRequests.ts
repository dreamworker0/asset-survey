/**
 * Firestore — 불용 신청 (disposalRequests) · 2026-12-04, 불용 결정 2단계
 *
 * 직원이 재물 상세에서 불용을 신청하고(requested), 관리자가 서류로 진행하거나(accepted → done) 반려한다(rejected).
 * 진행·완료·되돌림은 서류 함수(disposals.ts)가 서류와 같은 배치로 바꾼다 — 여기에는 만들기·반려·취소와 조회만 둔다.
 *
 * 사진은 Storage `organizations/{기관}/disposalRequests/{신청 ID}/`에 올린 사람(uploadedBy)을 남겨 둔다.
 * 관리자가 서류를 만들 때 이 사진을 그대로 쓴다(서류 함수는 자기 폴더 밖 파일을 지우지 않는다).
 */
import {
    collection, doc, query, where, orderBy, getDoc, getDocs, setDoc, updateDoc, deleteDoc, serverTimestamp,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage, auth } from '../firebase';
import { captureError } from '../monitoring';
import { createZodConverter, disposalRequestSchema } from '../../schemas';
import { shrinkPhoto, PHOTO_SOURCE_MAX_BYTES } from './assetPhotos';
import { removeDisposalPhotoFiles } from './disposals';
import type { Asset } from '../../types/asset';
import type { DisposalPhoto } from '../../types/disposal';
import type { DisposalRequest, DisposalRequestInput } from '../../types/disposalRequest';

const requestConverter = createZodConverter(disposalRequestSchema);
const col = () => collection(db, 'disposalRequests').withConverter(requestConverter);

/** 새 신청 ID — 신청 전에 사진을 올릴 폴더 이름으로 쓴다 */
export const newDisposalRequestId = (): string => doc(collection(db, 'disposalRequests')).id;

/** 신청 사진 폴더 */
export const disposalRequestPhotoDir = (orgId: string, requestId: string) =>
    `organizations/${orgId}/disposalRequests/${requestId}`;

/** 신청 사진 올리기 — 서류 사진과 같은 크기로 두 장. 올린 사람을 남겨 본인·관리자만 보고 지우게 한다(storage.rules) */
export async function uploadDisposalRequestPhoto(orgId: string, requestId: string, file: File): Promise<DisposalPhoto> {
    if (!file.type.startsWith('image/')) throw new Error('사진 파일이 아닙니다.');
    if (file.size > PHOTO_SOURCE_MAX_BYTES) throw new Error('파일이 너무 큽니다.');
    try {
        const [main, thumb] = await Promise.all([shrinkPhoto(file, 1280, 0.6), shrinkPhoto(file, 320, 0.05)]);
        const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const dir = disposalRequestPhotoDir(orgId, requestId);
        const path = `${dir}/photo-${stamp}.jpg`;
        const thumbPath = `${dir}/thumb-${stamp}.jpg`;
        const meta = {
            contentType: 'image/jpeg', cacheControl: 'private, max-age=31536000',
            customMetadata: { uploadedBy: auth.currentUser?.uid ?? '' },
        };
        await Promise.all([uploadBytes(ref(storage, path), main, meta), uploadBytes(ref(storage, thumbPath), thumb, meta)]);
        const [url, thumbUrl] = await Promise.all([getDownloadURL(ref(storage, path)), getDownloadURL(ref(storage, thumbPath))]);
        return { url, thumbUrl, path, thumbPath };
    } catch (error) {
        captureError(error, { context: 'uploadDisposalRequestPhoto', orgId });
        throw error;
    }
}

/** 불용 신청 — 새 신청(requested)으로 만든다. 처리 칸은 비워 둔다(Rules가 선점을 막는다) */
export const createDisposalRequest = async (input: {
    id: string; orgId: string; asset: Asset; values: DisposalRequestInput;
}): Promise<void> => {
    const { id, orgId, asset, values } = input;
    const now = serverTimestamp();
    try {
        await setDoc(doc(db, 'disposalRequests', id), {
            organizationId: orgId, assetId: asset.id, assetCode: asset.code, assetName: asset.name,
            ...values, status: 'requested', disposalId: null, rejectReason: null,
            requestedByUid: auth.currentUser?.uid ?? '', createdAt: now, updatedAt: now,
            handledByUid: null, handledAt: null,
        });
    } catch (error) {
        captureError(error, { context: 'createDisposalRequest', orgId });
        throw error;
    }
};

/** 신청 한 건 — 없으면 null */
export const getDisposalRequest = async (requestId: string): Promise<DisposalRequest | null> => {
    try {
        const snap = await getDoc(doc(db, 'disposalRequests', requestId).withConverter(requestConverter));
        return snap.exists() ? (snap.data() as DisposalRequest) : null;
    } catch (error) {
        captureError(error, { context: 'getDisposalRequest', requestId });
        throw error;
    }
};

/** 내가 낸 신청(최근 순) — 직원은 자기 신청만 읽을 수 있다(Rules) */
export const listMyDisposalRequests = async (orgId: string, uid: string): Promise<DisposalRequest[]> => {
    try {
        const snap = await getDocs(query(col(),
            where('organizationId', '==', orgId),
            where('requestedByUid', '==', uid),
            orderBy('createdAt', 'desc'),
        ));
        return snap.docs.map((d) => d.data() as DisposalRequest);
    } catch (error) {
        captureError(error, { context: 'listMyDisposalRequests', orgId });
        throw error;
    }
};

/** 이 재물에 내가 낸 신청 중 아직 끝나지 않은 것(새 신청·진행 중) — 없으면 null */
export const getMyOpenRequestForAsset = async (orgId: string, uid: string, assetId: string): Promise<DisposalRequest | null> => {
    try {
        const snap = await getDocs(query(col(),
            where('organizationId', '==', orgId),
            where('requestedByUid', '==', uid),
            where('assetId', '==', assetId),
        ));
        const open = snap.docs.map((d) => d.data() as DisposalRequest)
            .find((r) => r.status === 'requested' || r.status === 'accepted');
        return open ?? null;
    } catch (error) {
        captureError(error, { context: 'getMyOpenRequestForAsset', orgId });
        throw error;
    }
};

/** 관리자: 처리하지 않은 새 신청(최근 순) */
export const listOpenDisposalRequests = async (orgId: string): Promise<DisposalRequest[]> => {
    try {
        const snap = await getDocs(query(col(),
            where('organizationId', '==', orgId),
            where('status', '==', 'requested'),
            orderBy('createdAt', 'desc'),
        ));
        return snap.docs.map((d) => d.data() as DisposalRequest);
    } catch (error) {
        captureError(error, { context: 'listOpenDisposalRequests', orgId });
        throw error;
    }
};

/** 관리자: 이 재물의 새 신청 */
export const listOpenRequestsForAsset = async (orgId: string, assetId: string): Promise<DisposalRequest[]> => {
    try {
        const snap = await getDocs(query(col(),
            where('organizationId', '==', orgId),
            where('assetId', '==', assetId),
            where('status', '==', 'requested'),
        ));
        return snap.docs.map((d) => d.data() as DisposalRequest);
    } catch (error) {
        captureError(error, { context: 'listOpenRequestsForAsset', orgId });
        throw error;
    }
};

/** 관리자: 반려 — 사유는 신청자에게 보인다. 사진은 기록으로 남긴다 */
export const rejectDisposalRequest = async (r: DisposalRequest, reason: string): Promise<void> => {
    const now = serverTimestamp();
    try {
        await updateDoc(doc(db, 'disposalRequests', r.id), {
            status: 'rejected', rejectReason: reason.trim(),
            handledByUid: auth.currentUser?.uid ?? '', handledAt: now, updatedAt: now,
        });
    } catch (error) {
        captureError(error, { context: 'rejectDisposalRequest', requestId: r.id });
        throw error;
    }
};

/** 신청자: 처리 전 신청 취소 — 사진 파일도 지운다 */
export const cancelDisposalRequest = async (r: DisposalRequest): Promise<void> => {
    try {
        await deleteDoc(doc(db, 'disposalRequests', r.id));
        removeDisposalPhotoFiles(r.photos);
    } catch (error) {
        captureError(error, { context: 'cancelDisposalRequest', requestId: r.id });
        throw error;
    }
};
