/**
 * setCustomClaims — 사용자 문서 변경 시 Custom Claims 자동 설정
 *
 * users/{uid} 문서가 생성/수정/삭제될 때 Firebase Auth Custom Claims를 동기화.
 * Claims에 role과 orgId를 저장하여 Firestore 보안 규칙에서 get() 호출 없이
 * 역할/기관 검증이 가능하도록 함.
 *
 * 실패를 삼키지 않는다(2026-11-29) — 전에는 Auth 갱신이 일시적으로 실패해도 로그만 남기고 끝나,
 * 관리자 강등·기관 이동 뒤에도 토큰에 옛 권한이 남을 수 있었다.
 * - `retry: true`로 실패한 이벤트를 다시 받는다.
 * - 이벤트에 실린 값이 아니라 **지금의 사용자 문서**로 맞춘다. 재전달은 순서를 지키지 않으므로,
 *   늦게 도착한 옛 이벤트가 그 사이 바뀐 권한을 되돌리지 않게 하려는 것이다.
 * - 이벤트가 GIVE_UP_AFTER_MS보다 오래되면 재시도를 멈추고 운영자에게 경보 메일을 보낸다
 *   (재전달 기간이 끝나 조용히 버려지기 전에 사람이 알도록).
 */
import { onDocumentWritten } from "firebase-functions/firestore";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { sendAdminAlertMail } from "../../core/adminAlertMail";
import { GMAIL_APP_PASSWORD } from "../../core/params";
import { serviceUrl } from "../../utils/serviceUrl";

/** 시스템에 정의된 역할 — 예상 밖 값이 문서에 들어와도 권한 상승으로 이어지지 않도록 employee로 강등 */
const VALID_ROLES = ["superAdmin", "admin", "employee"];

/** 재시도를 멈추고 운영자에게 알리는 이벤트 나이(1시간) — 재전달 기간(24시간)보다 짧게 둔다 */
export const GIVE_UP_AFTER_MS = 60 * 60 * 1000;

/** 사용자 문서 → Claims */
export function claimsFor(user: { role?: unknown; organizationId?: unknown }): { role: string; orgId: string | null } {
    return {
        role: typeof user.role === "string" && VALID_ROLES.includes(user.role) ? user.role : "employee",
        orgId: typeof user.organizationId === "string" && user.organizationId ? user.organizationId : null,
    };
}

export const setCustomClaims = onDocumentWritten(
    {
        document: "users/{uid}",
        region: "asia-northeast3",
        // cloud-functions.md §3.2의 기본값(256MiB). 문서 1건만 처리한다.
        memory: "256MiB",
        retry: true,
        secrets: [GMAIL_APP_PASSWORD], // 재시도를 멈출 때 운영자 경보 메일(core/adminAlertMail)
    },
    async (event) => {
        const uid = event.params.uid;
        const before = event.data?.before?.data();
        const after = event.data?.after?.data();

        // 이 이벤트에서 role·orgId가 바뀌지 않았으면(이름 수정 등) 할 일이 없다
        if (before && after) {
            const prev = claimsFor(before);
            const next = claimsFor(after);
            if (prev.role === next.role && prev.orgId === next.orgId) return;
        }

        try {
            // 지금의 문서로 맞춘다 — 문서가 없으면(삭제) Claims를 비운다
            const snap = await getFirestore().doc(`users/${uid}`).get();
            const current = snap.exists ? snap.data() : undefined;
            const claims = current ? claimsFor(current) : {};
            await getAuth().setCustomUserClaims(uid, claims);
            console.log(
                current
                    ? `[CustomClaims] Claims 설정 완료: ${uid} → role=${(claims as { role: string }).role}, orgId=${(claims as { orgId: string | null }).orgId}`
                    : `[CustomClaims] Claims 초기화: ${uid}`
            );
        } catch (err: unknown) {
            // Auth에 존재하지 않는 UID인 경우 (문서만 있고 Auth 계정이 없는 경우) — 다시 해도 같다
            const authErr = err as { code?: string; message?: string };
            if (authErr.code === "auth/user-not-found") {
                console.warn(`[CustomClaims] Auth 계정 없음, Claims 설정 스킵: ${uid}`);
                return;
            }
            const ageMs = Date.now() - Date.parse(event.time);
            if (Number.isFinite(ageMs) && ageMs > GIVE_UP_AFTER_MS) {
                console.error(`[CustomClaims] 재시도 중단(이벤트 ${Math.round(ageMs / 60000)}분 경과): ${uid}`, err);
                await sendAdminAlertMail({
                    subject: "보안 경보: 사용자 권한(Claims) 동기화 실패",
                    lines: [
                        "사용자 문서의 역할·소속 기관이 바뀌었지만 로그인 권한(Custom Claims)에 반영하지 못했습니다.",
                        "관리자 강등이나 기관 이동이었다면 이 사용자에게 옛 권한이 남아 있을 수 있습니다.",
                        "사용자 문서를 다시 저장하면(역할을 바꿨다 되돌리기 등) 동기화를 다시 시도합니다.",
                        "",
                        `사용자 UID: ${uid}`,
                        `오류: ${authErr.code ?? ""} ${authErr.message ?? String(err)}`.trim(),
                    ],
                    link: { href: `${serviceUrl()}/super-admin`, label: "시스템 관리 열기" },
                });
                return;
            }
            console.error(`[CustomClaims] Claims 설정 실패, 다시 시도함: ${uid}`, err);
            throw err; // retry: true — 이벤트를 다시 받는다
        }
    }
);
