/**
 * anonymizeDeletedAuthUsers — 로그인 계정이 지워졌는데 users 문서가 남은 사람의 개인정보를 익명화한다
 *
 * ## 왜 필요한가
 * 예전에는 Auth 삭제 트리거(1세대 함수 onUserDelete)가 계정이 지워지는 즉시 익명화했다. 1세대 함수는
 * Node 24 런타임을 지원하지 않고 2세대에는 계정 삭제 트리거가 없어서(2026-12-05 Node 24 배포 실패),
 * 주간 배치(weeklyMaintenanceBatch)가 같은 일을 하도록 옮겼다. 익명화는 최대 1주 늦어진다.
 *
 * 앱 안의 삭제 경로(직원 완전 삭제·소속 없는 계정 정리)는 users 문서를 먼저 지우거나 문서가 없는
 * 계정만 지우므로 여기에 걸리지 않는다. 대상은 **Firebase 콘솔에서 계정을 직접 지운 경우**다.
 *
 * ## 대상
 * - users/{uid} 문서가 있고 아직 익명화되지 않았다(`deletedAt` 없음)
 * - 같은 uid의 Auth 계정이 없다
 *
 * users 문서는 언제나 로그인한 계정의 uid로 만들어진다(가입·복구). 그래서 계정 목록을 읽은 뒤 새로
 * 가입한 사람만 잘못 걸릴 수 있다 — 익명화 직전에 `getUsers`로 계정이 정말 없는지 다시 확인한다.
 * 한 번에 MAX_ANONYMIZE_PER_RUN개까지만 처리한다 — 판정이 잘못됐을 때 피해를 묶어 둔다.
 */
import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { log } from "../../utils/helpers";

/** 한 번 실행에 익명화하는 문서 상한 */
export const MAX_ANONYMIZE_PER_RUN = 300;
/** Auth `getUsers` 한 번에 넘길 수 있는 최대 개수 */
const CHUNK = 100;

/** 익명화로 덮어쓰는 필드 — 옛 onUserDelete와 같다 */
export function anonymizedUserFields(uid: string): Record<string, unknown> {
    return {
        name: "*** (탈퇴된 사용자)",
        email: `deleted-user-${uid}@example.com`,
        phone: "***-****-****",
        status: "disabled",
        photoURL: "",
        deletedAt: FieldValue.serverTimestamp(),
        // 시스템 쓰기 — 사람 uid를 심지 않고 이전 스탬프를 지운다. 남겨 두면 접속기록이 이 익명화를
        // 마지막으로 문서를 고친 사람에게 귀속한다(행위자는 '알 수 없음'이 맞다).
        lastEditedByUid: FieldValue.delete(),
    };
}

/** 익명화 대상 고르기 — 순수 함수 */
export function selectDeletedAccountDocs(
    userDocs: Array<{ uid: string; anonymized: boolean }>,
    authUids: ReadonlySet<string>,
): string[] {
    return userDocs.filter((d) => !d.anonymized && !authUids.has(d.uid)).map((d) => d.uid);
}

export interface AnonymizeResult {
    candidates: number;
    anonymized: number;
    /** 다시 확인했더니 계정이 있어 건너뛴 문서(그사이 가입) */
    skippedExists: number;
}

export async function anonymizeDeletedAuthUsers(
    deps: { auth: Pick<Auth, "listUsers" | "getUsers">; db: Firestore },
): Promise<AnonymizeResult> {
    const { auth, db } = deps;

    // 계정 목록을 먼저 읽는다 — 문서를 먼저 읽으면 그 사이 가입한 사람이 "문서는 있는데 계정 목록에 없음"이 된다.
    // (재확인이 막지만 순서로도 줄인다)
    const authUids = new Set<string>();
    let pageToken: string | undefined;
    do {
        const page = await auth.listUsers(1000, pageToken);
        page.users.forEach((u) => authUids.add(u.uid));
        pageToken = page.pageToken;
    } while (pageToken);

    const snap = await db.collection("users").select("deletedAt").get();
    const userDocs = snap.docs.map((d) => ({ uid: d.id, anonymized: d.get("deletedAt") != null }));
    const candidates = selectDeletedAccountDocs(userDocs, authUids);

    const result: AnonymizeResult = { candidates: candidates.length, anonymized: 0, skippedExists: 0 };
    const targets = candidates.slice(0, MAX_ANONYMIZE_PER_RUN);

    for (let i = 0; i < targets.length; i += CHUNK) {
        const chunk = targets.slice(i, i + CHUNK);
        const { notFound } = await auth.getUsers(chunk.map((uid) => ({ uid })));
        const gone = new Set(notFound.map((id) => ("uid" in id ? id.uid : "")));
        const confirmed = chunk.filter((uid) => gone.has(uid));
        result.skippedExists += chunk.length - confirmed.length;
        if (confirmed.length === 0) continue;

        const batch = db.batch();
        confirmed.forEach((uid) => batch.update(db.collection("users").doc(uid), anonymizedUserFields(uid)));
        await batch.commit();
        result.anonymized += confirmed.length;
    }

    log("INFO", "anonymizeDeletedAuthUsers", "삭제된 계정의 사용자 문서 익명화", { ...result });
    return result;
}
