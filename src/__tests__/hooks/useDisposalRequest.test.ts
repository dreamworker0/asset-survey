/**
 * 직원 불용 신청 훅 (2026-12-04, 불용 결정 2단계)
 *
 * 고정하는 계약:
 *   - useDisposalRequestForm: 다른 기관 재물은 '없음', 끝나지 않은 내 신청이 있거나 운영 중이 아니면 신청하지 않는다
 *   - 사유가 비면 신청하지 않고 사유 칸을 가리킨다. 신청할 때 사유는 공백을 지우고, 기타가 아니면 메모를 비운다
 *   - 사진은 4장까지, 신청하지 않고 떠나면 올린 사진을 지운다(신청한 뒤에는 지우지 않는다)
 *   - useMyDisposalRequests: 처리 대기 신청만 확인을 받고 취소, 실패하면 목록을 다시 불러온다
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Asset } from '../../types/asset';
import type { DisposalRequest } from '../../types/disposalRequest';

const mockShowToast = vi.fn();
const mockConfirm = vi.fn();
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({ user: { uid: 'emp-1' }, userData: { organizationId: 'org1' } }),
}));
vi.mock('../../hooks/useToast', () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock('../../hooks/useConfirm', () => ({ useConfirm: () => ({ confirm: mockConfirm }) }));
vi.mock('../../lib/firestore', () => ({
    getAsset: vi.fn(),
    newDisposalRequestId: vi.fn(() => 'r1'),
    uploadDisposalRequestPhoto: vi.fn(),
    removeDisposalPhotoFiles: vi.fn(),
    createDisposalRequest: vi.fn(),
    getMyOpenRequestForAsset: vi.fn(),
    listMyDisposalRequests: vi.fn(),
    cancelDisposalRequest: vi.fn(),
}));

import * as firestore from '../../lib/firestore';
import useDisposalRequestForm from '../../hooks/useDisposalRequestForm';
import useMyDisposalRequests from '../../hooks/useMyDisposalRequests';

const asset = { id: 'org1__A-1', organizationId: 'org1', code: 'A-1', name: '발란스바', status: 'active' } as unknown as Asset;
const photo = (n: number) => ({ url: `u${n}`, thumbUrl: `t${n}`, path: `p${n}`, thumbPath: `tp${n}` });
const req = (over: Partial<DisposalRequest> = {}) => ({ id: 'r1', organizationId: 'org1', status: 'requested', photos: [], ...over }) as DisposalRequest;
const jpg = () => new File(['x'], 'a.jpg', { type: 'image/jpeg' });

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(firestore.getAsset).mockResolvedValue(asset);
    vi.mocked(firestore.getMyOpenRequestForAsset).mockResolvedValue(null);
    vi.mocked(firestore.createDisposalRequest).mockResolvedValue(undefined);
    let n = 0;
    vi.mocked(firestore.uploadDisposalRequestPhoto).mockImplementation(async () => photo(++n));
});

async function renderForm(assetId = asset.id) {
    const h = renderHook(() => useDisposalRequestForm(assetId));
    await waitFor(() => expect(h.result.current.loading).toBe(false));
    return h;
}

describe('useDisposalRequestForm', () => {
    it('다른 기관 재물은 없음으로 본다', async () => {
        vi.mocked(firestore.getAsset).mockResolvedValue({ ...asset, organizationId: 'org2' });
        const { result } = await renderForm();
        expect(result.current.notFound).toBe(true);
        expect(firestore.getMyOpenRequestForAsset).not.toHaveBeenCalled();
    });

    it('불러오기가 실패하면 오류 상태', async () => {
        vi.mocked(firestore.getAsset).mockRejectedValue(new Error('net'));
        const { result } = await renderForm();
        expect(result.current.loadError).toBe(true);
    });

    it('끝나지 않은 내 신청이 있으면 신청하지 않는다', async () => {
        vi.mocked(firestore.getMyOpenRequestForAsset).mockResolvedValue(req());
        const { result } = await renderForm();
        expect(result.current.open?.id).toBe('r1');
        act(() => result.current.set('reason', '고장'));
        let ok = true;
        await act(async () => { ok = await result.current.submit(); });
        expect(ok).toBe(false);
        expect(firestore.createDisposalRequest).not.toHaveBeenCalled();
    });

    it('운영 중이 아닌 재물은 신청하지 않는다', async () => {
        vi.mocked(firestore.getAsset).mockResolvedValue({ ...asset, status: 'inactive' } as Asset);
        const { result } = await renderForm();
        act(() => result.current.set('reason', '고장'));
        await act(async () => { await result.current.submit(); });
        expect(firestore.createDisposalRequest).not.toHaveBeenCalled();
    });

    it('사유가 비면 사유 칸을 가리키고, 그 칸을 고치면 안내를 지운다', async () => {
        const { result } = await renderForm();
        await act(async () => { await result.current.submit(); });
        expect(result.current.error?.field).toBe('reason');
        act(() => result.current.set('reason', '고장'));
        expect(result.current.error).toBeNull();
    });

    it('신청하면 사유 공백을 지우고, 기타가 아니면 메모를 비운다', async () => {
        const { result, unmount } = await renderForm();
        await act(async () => { await result.current.addPhotos([jpg()]); });
        act(() => { result.current.set('condition', 'worn'); result.current.set('conditionNote', '메모'); result.current.set('reason', '  오래 씀 '); });
        let ok = false;
        await act(async () => { ok = await result.current.submit(); });
        expect(ok).toBe(true);
        expect(firestore.createDisposalRequest).toHaveBeenCalledWith({
            id: 'r1', orgId: 'org1', asset,
            values: { condition: 'worn', conditionNote: '', reason: '오래 씀', photos: [photo(1)] },
        });
        expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('신청했습니다'), 'success');
        unmount();
        expect(firestore.removeDisposalPhotoFiles).not.toHaveBeenCalled();
    });

    it('기타 상태는 메모를 남기고, 신청이 실패하면 안내한다', async () => {
        vi.mocked(firestore.createDisposalRequest).mockRejectedValue(new Error('denied'));
        const { result } = await renderForm();
        act(() => { result.current.set('condition', 'other'); result.current.set('conditionNote', ' 물이 샘 '); result.current.set('reason', '누수'); });
        let ok = true;
        await act(async () => { ok = await result.current.submit(); });
        expect(ok).toBe(false);
        expect(vi.mocked(firestore.createDisposalRequest).mock.calls[0][0].values.conditionNote).toBe('물이 샘');
        expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('신청하지 못했습니다'), 'error');
    });

    it('사진은 4장까지, 넘치면 앞의 것만 올린다', async () => {
        const { result } = await renderForm();
        await act(async () => { await result.current.addPhotos([jpg(), jpg(), jpg(), jpg(), jpg()]); });
        expect(result.current.values.photos).toHaveLength(4);
        expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('앞의 4장'), 'info');
        await act(async () => { await result.current.addPhotos([jpg()]); });
        expect(firestore.uploadDisposalRequestPhoto).toHaveBeenCalledTimes(4);
        expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('4장까지'), 'error');
    });

    it('사진 올리기가 실패하면 안내한다', async () => {
        vi.mocked(firestore.uploadDisposalRequestPhoto).mockRejectedValue(new Error('사진 파일이 아닙니다.'));
        const { result } = await renderForm();
        await act(async () => { await result.current.addPhotos([jpg()]); });
        expect(mockShowToast).toHaveBeenCalledWith('사진 파일이 아닙니다.', 'error');
        expect(result.current.busy).toBeNull();
    });

    it('사진을 빼면 파일을 지우고, 신청하지 않고 떠나면 남은 사진을 지운다', async () => {
        const { result, unmount } = await renderForm();
        await act(async () => { await result.current.addPhotos([jpg(), jpg()]); });
        act(() => result.current.removePhoto('p1'));
        expect(firestore.removeDisposalPhotoFiles).toHaveBeenCalledWith([photo(1)]);
        expect(result.current.values.photos).toEqual([photo(2)]);
        unmount();
        expect(firestore.removeDisposalPhotoFiles).toHaveBeenLastCalledWith([photo(2)]);
    });
});

describe('useMyDisposalRequests', () => {
    it('내 신청을 불러오고, 실패하면 오류 상태', async () => {
        vi.mocked(firestore.listMyDisposalRequests).mockResolvedValueOnce([req()]);
        const { result } = renderHook(() => useMyDisposalRequests());
        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(firestore.listMyDisposalRequests).toHaveBeenCalledWith('org1', 'emp-1');
        expect(result.current.items).toHaveLength(1);

        vi.mocked(firestore.listMyDisposalRequests).mockRejectedValueOnce(new Error('x'));
        await act(async () => { await result.current.reload(); });
        expect(result.current.loadError).toBe(true);
    });

    it('처리 대기 신청만 확인을 받고 취소한다', async () => {
        vi.mocked(firestore.listMyDisposalRequests).mockResolvedValue([req(), req({ id: 'r2', status: 'accepted' })]);
        const { result } = renderHook(() => useMyDisposalRequests());
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => { await result.current.cancel(req({ id: 'r2', status: 'accepted' })); });
        expect(mockConfirm).not.toHaveBeenCalled();

        mockConfirm.mockResolvedValueOnce(false);
        await act(async () => { await result.current.cancel(req()); });
        expect(firestore.cancelDisposalRequest).not.toHaveBeenCalled();

        mockConfirm.mockResolvedValueOnce(true);
        await act(async () => { await result.current.cancel(req()); });
        expect(firestore.cancelDisposalRequest).toHaveBeenCalledTimes(1);
        expect(result.current.items.map((x) => x.id)).toEqual(['r2']);
        expect(mockShowToast).toHaveBeenCalledWith('신청을 취소했습니다.', 'success');
    });

    it('취소가 막히면 안내하고 목록을 다시 불러온다', async () => {
        vi.mocked(firestore.listMyDisposalRequests).mockResolvedValue([req()]);
        vi.mocked(firestore.cancelDisposalRequest).mockRejectedValue(new Error('denied'));
        mockConfirm.mockResolvedValue(true);
        const { result } = renderHook(() => useMyDisposalRequests());
        await waitFor(() => expect(result.current.loading).toBe(false));
        await act(async () => { await result.current.cancel(req()); });
        expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('취소하지 못했습니다'), 'error');
        await waitFor(() => expect(firestore.listMyDisposalRequests).toHaveBeenCalledTimes(2));
        expect(result.current.busyId).toBeNull();
    });
});
