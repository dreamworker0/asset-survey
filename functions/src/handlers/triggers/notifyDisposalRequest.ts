/**
 * notifyDisposalRequest — 불용 신청 알림 (2026-12-04, 불용 결정 2단계)
 *
 * Firestore `disposalRequests` 쓰기 트리거. 앱 알림(종 모양)과 휴대폰 푸시를 함께 보낸다.
 *   - 새 신청 → 그 기관 관리자 전원(사용 중지된 계정 제외)
 *   - 상태가 진행 중·반려·완료로 바뀜 → 신청한 직원(반려는 사유를 담는다)
 *   - 서류를 지워 새 신청으로 되돌아감·신청 취소(삭제) → 알리지 않는다
 *
 * 알림 문서(notifications)는 클라이언트가 만들 수 없어(firestore.rules) 여기서 만든다.
 * 신청은 같은 기관 직원 누구나 쓸 수 있어서, 한 사람이 관리자 알림을 도배하지 못하게
 * 신청자별 일일 상한을 둔다(notifyNewFeedback과 같은 방식, fail-closed) — 넘으면 알림만 생략하고
 * 신청은 [불용 결정] 목록에 그대로 보인다.
 */
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { getFirestore } from "firebase-admin/firestore";
import { sendPushToUser, createInAppNotification } from "../../services/alimtalk/sendNotification";
import { serviceUrl } from "../../utils/serviceUrl";
import { log } from "../../utils/helpers";
import { checkRateLimitBySubject } from "../../utils/rateLimit";
import { GLOBAL_BUDGETS } from "../../utils/constants";

const db = getFirestore();

interface RequestDoc {
    organizationId?: string;
    assetCode?: string;
    assetName?: string | null;
    status?: string;
    rejectReason?: string | null;
    requestedByUid?: string;
}

/** 알림에 쓰는 재물 이름 — "발란스바(A-0001)" */
const assetLabel = (d: RequestDoc) => {
    const name = (d.assetName ?? "").trim();
    const code = (d.assetCode ?? "").trim();
    if (name && code) return `${name}(${code})`;
    return name || code || "재물";
};

/** 처리 결과 알림 문구 — 알리지 않는 상태면 null */
export function resultMessage(after: RequestDoc): { title: string; body: string } | null {
    const label = assetLabel(after);
    switch (after.status) {
        case "accepted":
            return { title: "불용 신청이 진행 중입니다", body: `${label} 불용 신청을 재물 담당자가 서류로 진행하고 있습니다.` };
        case "rejected": {
            const reason = (after.rejectReason ?? "").trim();
            return {
                title: "불용 신청이 반려되었습니다",
                body: `${label} 불용 신청이 반려되었습니다.${reason ? ` 사유: ${reason}` : ""}`,
            };
        }
        case "done":
            return { title: "불용 결정이 끝났습니다", body: `${label}의 불용 결정 결재가 끝나 재물이 불용으로 바뀌었습니다.` };
        default:
            return null;
    }
}

async function consumeQuota(requesterUid: string): Promise<boolean> {
    const limit = GLOBAL_BUDGETS.disposalRequestAlertPerRequester;
    const exceeded = await checkRateLimitBySubject(
        "disposalRequestAlert", `uid_${requesterUid || "unknown"}`, limit.max, limit.windowSec, "closed",
    );
    if (exceeded) {
        log("WARNING", "notifyDisposalRequest", "신청자 일일 알림 한도 초과 — 알림 생략", { requesterUid });
        return false;
    }
    return true;
}

/** 기관 관리자 uid — 사용 중지 계정은 뺀다 */
async function orgAdminUids(orgId: string): Promise<string[]> {
    const snap = await db.collection("users")
        .where("organizationId", "==", orgId)
        .where("role", "==", "admin")
        .get();
    return snap.docs.filter((d) => (d.data() as { status?: string }).status !== "disabled").map((d) => d.id);
}

export const notifyDisposalRequest = onDocumentWritten(
    { document: "disposalRequests/{requestId}", region: "asia-northeast3", memory: "256MiB" },
    async (event) => {
        const before = event.data?.before.exists ? (event.data.before.data() as RequestDoc) : null;
        const after = event.data?.after.exists ? (event.data.after.data() as RequestDoc) : null;
        if (!after || !after.organizationId) return; // 취소(삭제)는 알리지 않는다
        const orgId = after.organizationId;

        // 새 신청 → 관리자
        if (!before) {
            if (after.status !== "requested") return;
            if (!(await consumeQuota(after.requestedByUid ?? ""))) return;
            const admins = (await orgAdminUids(orgId)).filter((uid) => uid !== after.requestedByUid);
            const title = "새 불용 신청이 들어왔습니다";
            const body = `${assetLabel(after)} 불용 신청이 들어왔습니다. [불용 결정]에서 확인해 주세요.`;
            await Promise.allSettled(admins.flatMap((uid) => [
                createInAppNotification(uid, "disposal_request", title, body, orgId),
                sendPushToUser(uid, { title, body }, { link: `${serviceUrl()}/admin/disposals` }),
            ]));
            return;
        }

        // 상태 변경 → 신청자
        if (before.status === after.status || !after.requestedByUid) return;
        const msg = resultMessage(after);
        if (!msg) return;
        const uid = after.requestedByUid;
        await Promise.allSettled([
            createInAppNotification(uid, "disposal_result", msg.title, msg.body, orgId),
            sendPushToUser(uid, msg, { link: `${serviceUrl()}/employee/disposal-requests` }),
        ]);
    },
);
