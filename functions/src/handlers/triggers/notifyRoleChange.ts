import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { sendAdminAlertMail } from "../../core/adminAlertMail";
import { GMAIL_APP_PASSWORD } from "../../core/params";
import { serviceUrl } from "../../utils/serviceUrl";

export const notifyRoleChange = onDocumentWritten(
    // cloud-functions.md §3.2의 기본값(256MiB). 문서 1건만 처리한다.
    // 보안 경보는 운영자 메일로 보낸다(core/adminAlertMail).
    { document: "users/{uid}", secrets: [GMAIL_APP_PASSWORD], memory: "256MiB" },
    async (event) => {
        const before = event.data?.before.data();
        const after = event.data?.after.data();
        
        if (!after) return; // 데이터가 완전히 삭제된 경우 무시
        
        const oldRole = before?.role || "user";
        const newRole = after.role || "user";

        // 기존 권한이 superAdmin이 아니었는데, superAdmin으로 변경된 경우 (보안 알림)
        if (oldRole !== "superAdmin" && newRole === "superAdmin") {
            const userName = after.name || "이름 없음";
            const email = after.email || "이메일 없음";
            const orgId = after.organizationId || "기관 없음";
            

            await sendAdminAlertMail({
                subject: "보안 경보: 시스템 관리자(superAdmin) 권한 부여",
                lines: [
                    "시스템 전체 접근 권한(superAdmin)이 새로 부여되었습니다.",
                    "의도한 변경이 아니면 즉시 권한을 되돌리고 접속기록을 확인하세요.",
                    "",
                    `사용자: ${userName}`,
                    `이메일: ${email}`,
                    `소속 기관 ID: ${orgId}`,
                    `사용자 UID: ${event.params.uid}`,
                ],
                link: { href: `${serviceUrl()}/super-admin/admins`, label: "시스템 관리자 목록 열기" },
            });
        }
    }
);
