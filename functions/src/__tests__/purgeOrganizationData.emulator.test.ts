/**
 * purgeOrganizationData 에뮬레이터 통합 테스트
 *
 * 기관 파기는 되돌릴 수 없는 대량 삭제다. 실제 Firestore 에뮬레이터에서 다음을 고정한다:
 * - 해지 기관(org-gone)의 데이터는 컬렉션·하위 컬렉션까지 전부 지워진다
 * - **다른 기관(org-live)의 데이터는 한 건도 지워지지 않는다**
 * - 기관 필드가 빈 문서(공개 문의 등)는 건드리지 않는다
 * - 감사 기록(auditLogs)은 1년 보관 요건이라 남긴다
 * - 해지 상태가 아닌 기관은 아무것도 지우지 않고 거부한다
 */
import { initializeTestApp, clearFirestoreData, getTestFirestore } from "./emulator.setup";
import {
    purgeOrganizationData,
    OrgNotRetiredError,
    purgeOrphanOrganizationData,
    OrgStillExistsError,
    findOrphanOrgIds,
    countOrgData,
    ORG_SCOPED,
} from "../services/organization/purgeOrganizationData";

initializeTestApp();

const db = getTestFirestore();

const GONE = "org-gone";
const LIVE = "org-live";

/** 두 기관에 같은 모양의 데이터를 심는다 — 한 배치로 써서 시드가 타임아웃을 먹지 않게 한다 */
async function seedOrg(orgId: string, status: string) {
    const batch = db.batch();
    const orgRef = db.collection("organizations").doc(orgId);
    batch.set(orgRef, { name: orgId, status, deletedAt: new Date(0) });
    batch.set(orgRef.collection("preRegistered").doc("p1"), { name: "예비직원", email: "p@test.kr" });
    batch.set(orgRef.collection("stats").doc("aggregate"), { total: 10 });

    for (const collection of BY_ORG) {
        batch.set(db.collection(collection).doc(`${orgId}-${collection}-1`), { organizationId: orgId, name: "개인정보" });
        batch.set(db.collection(collection).doc(`${orgId}-${collection}-2`), { organizationId: orgId, name: "개인정보" });
    }

    batch.set(db.collection("auditLogs").doc(`${orgId}-audit`), { organizationId: orgId, action: "update" });
    await batch.commit();
}

/**
 * 기관 필드로 묶인 컬렉션 — 운영 코드(ORG_SCOPED)와 **따로** 적어 두고 아래에서 대조한다(2026-11-29).
 * ORG_SCOPED에서 하나가 빠지거나 새 컬렉션이 이 목록에 빠지면 대조가 실패한다. 전에는 assetChecks·buildings·teams가
 * 이 목록에 없어 그 셋이 파기에서 빠져도 알 수 없었다.
 */
const BY_ORG = ["notifications", "feedbacks", "syncTasks", "surveyEvents", "surveySubmissions", "scans", "surveyTargets", "surveys", "disposalRequests", "disposals", "history", "imports", "assetAccounting", "assetChecks", "assets", "spaces", "buildings", "teams", "users"];

async function countAll(orgId: string): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const collection of [...BY_ORG, "auditLogs"]) {
        out[collection] = (await db.collection(collection).where("organizationId", "==", orgId).get()).size;
    }
    const orgRef = db.collection("organizations").doc(orgId);
    out.organizations = (await orgRef.get()).exists ? 1 : 0;
    out.preRegistered = (await orgRef.collection("preRegistered").get()).size;
    out.orgSubStats = (await orgRef.collection("stats").get()).size;
    return out;
}

function fakeBucket() {
    const prefixes: string[] = [];
    return {
        prefixes,
        deleteFiles: async ({ prefix }: { prefix: string }) => { prefixes.push(prefix); },
    };
}

// 콜드 에뮬레이터에서는 기본 5초로 모자란다.
jest.setTimeout(60_000);

describe("purgeOrganizationData (에뮬레이터)", () => {
    beforeEach(async () => {
        await clearFirestoreData();
        await seedOrg(GONE, "deleted");
        await seedOrg(LIVE, "approved");
        // 기관 필드가 빈 문서 — 잘못된 ID로 돌면 이런 문서가 통째로 지워진다
        await db.collection("feedbacks").doc("public-inquiry").set({ organizationId: "", message: "공개 문의" });
    });

    it("테스트 목록과 운영 파기 목록(ORG_SCOPED)이 같다 — 어느 쪽이 빠져도 실패", () => {
        expect([...BY_ORG].sort()).toEqual(ORG_SCOPED.map(([collection]) => collection).sort());
        expect(ORG_SCOPED.every(([, field]) => field === "organizationId")).toBe(true);
    });

    it("해지 기관의 데이터를 전부 지우고, 다른 기관·빈 기관 필드 문서·감사 기록은 남긴다", async () => {
        const liveBefore = await countAll(LIVE);
        const bucket = fakeBucket();

        const summary = await purgeOrganizationData(GONE, bucket, db);

        const gone = await countAll(GONE);
        const { auditLogs, ...goneWithoutAudit } = gone;
        expect(Object.entries(goneWithoutAudit).filter(([, n]) => n !== 0)).toEqual([]);
        expect(auditLogs).toBe(1);

        expect(await countAll(LIVE)).toEqual(liveBefore);
        expect((await db.collection("feedbacks").doc("public-inquiry").get()).exists).toBe(true);

        expect(bucket.prefixes).toEqual([`organizations/${GONE}/`]);
        expect(summary.deleted.users).toBe(2);
        expect(summary.deleted.organizations).toBe(1);
    });

    it("두 번 돌려도 안전하다 — 이미 끝난 기관은 할 일이 없다", async () => {
        await purgeOrganizationData(GONE, fakeBucket(), db);
        const again = await purgeOrganizationData(GONE, fakeBucket(), db);
        expect(again.deleted).toEqual({});
    });

    it("해지 상태가 아닌 기관은 아무것도 지우지 않고 거부한다", async () => {
        const before = await countAll(LIVE);
        const bucket = fakeBucket();

        await expect(purgeOrganizationData(LIVE, bucket, db)).rejects.toBeInstanceOf(OrgNotRetiredError);

        expect(await countAll(LIVE)).toEqual(before);
        expect(bucket.prefixes).toEqual([]);
    });

    it("파기 도중 복구되면 멈추고 복구된 기관 문서는 지우지 않는다", async () => {
        // 증빙 이미지 삭제(기관 문서 직전 단계) 시점에 슈퍼관리자가 복구를 누른 상황
        const restoringBucket = {
            deleteFiles: async () => {
                await db.collection("organizations").doc(GONE).update({ status: "approved", deletedAt: null });
            },
        };

        await expect(purgeOrganizationData(GONE, restoringBucket, db)).rejects.toBeInstanceOf(OrgNotRetiredError);

        const org = await db.collection("organizations").doc(GONE).get();
        expect(org.exists).toBe(true);
        expect(org.data()?.status).toBe("approved");
        expect((await org.ref.collection("preRegistered").get()).size).toBe(1);
    });

    describe("고아 데이터 (기관 문서가 이미 없는 기관) — 일회성 정리 스크립트", () => {
        const ORPHAN = "org-orphan";

        beforeEach(async () => {
            // 예전 퍼지가 남긴 모양: 기관 문서는 지워졌고 데이터·하위 컬렉션이 남았다
            await seedOrg(ORPHAN, "deleted");
            await db.collection("organizations").doc(ORPHAN).delete(); // 문서만 삭제 — 하위 컬렉션은 남는다
            // 기관 필드가 __system__인 기록은 고아가 아니다
            await db.collection("notifications").doc("system-note").set({ organizationId: "__system__", title: "공지" });
        });

        it("findOrphanOrgIds는 기관 문서가 없는 기관만 찾는다 (해지 중·운영 중·__system__·빈 값 제외)", async () => {
            expect(await findOrphanOrgIds(db)).toEqual([ORPHAN]);
        });

        it("하위 컬렉션(사전 등록 직원 등)만 남은 고아도 찾는다", async () => {
            await db.collection("organizations").doc("org-subonly").collection("preRegistered").doc("p1").set({ name: "예비", email: "e@t.kr" });
            expect(await findOrphanOrgIds(db)).toEqual([ORPHAN, "org-subonly"]);

            await purgeOrphanOrganizationData("org-subonly", fakeBucket(), db);
            expect((await db.collection("organizations").doc("org-subonly").collection("preRegistered").get()).size).toBe(0);
        });

        it("countOrgData는 컬렉션별 남은 건수를 센다", async () => {
            const counts = await countOrgData(ORPHAN, db);
            expect(counts.users).toBe(2);
            expect(counts.notifications).toBe(2);
        });

        it("purgeOrphanOrganizationData는 남은 데이터와 기관 하위 컬렉션까지 지우고 다른 기관은 그대로 둔다", async () => {
            const liveBefore = await countAll(LIVE);
            const goneBefore = await countAll(GONE);
            const bucket = fakeBucket();

            await purgeOrphanOrganizationData(ORPHAN, bucket, db);

            const after = await countAll(ORPHAN);
            const { auditLogs, ...rest } = after;
            expect(Object.entries(rest).filter(([, n]) => n !== 0)).toEqual([]);
            expect(auditLogs).toBe(1);
            expect(await countAll(LIVE)).toEqual(liveBefore);
            expect(await countAll(GONE)).toEqual(goneBefore);
            expect((await db.collection("feedbacks").doc("public-inquiry").get()).exists).toBe(true);
            expect((await db.collection("notifications").doc("system-note").get()).exists).toBe(true);
            expect(bucket.prefixes).toEqual([`organizations/${ORPHAN}/`]);
            expect(await findOrphanOrgIds(db)).toEqual([]);
        });

        it("기관 문서가 있는 기관(운영 중·해지 중)은 고아로 지우지 않는다", async () => {
            const before = await countAll(LIVE);
            await expect(purgeOrphanOrganizationData(LIVE, fakeBucket(), db)).rejects.toBeInstanceOf(OrgStillExistsError);
            await expect(purgeOrphanOrganizationData(GONE, fakeBucket(), db)).rejects.toBeInstanceOf(OrgStillExistsError);
            expect(await countAll(LIVE)).toEqual(before);
        });
    });

    it.each(["", "  ", "__system__", "a/b"])("올바르지 않은 기관 ID(%j)는 거부한다", async (orgId) => {
        await expect(purgeOrganizationData(orgId, fakeBucket(), db)).rejects.toThrow(/올바르지 않다/);
        expect((await db.collection("feedbacks").doc("public-inquiry").get()).exists).toBe(true);
    });
});
