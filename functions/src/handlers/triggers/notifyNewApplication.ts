/**
 * notifyNewApplication — 기관 신청 시 슈퍼관리자에게 이메일 알림
 *
 * 승인·보류 알림은 Discord에만 보내던 것이라 2026-11-29 Discord 코드와 함께 걷어냈다
 * (신청자에게 가는 승인·반려 메일·알림톡은 다른 함수가 보낸다).
 */
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { createGmailTransporter, isGmailConfigured, systemMailFrom } from "../../core/mailer";
import { escapeHtml } from "../../utils/helpers";
import { GMAIL_APP_PASSWORD } from "../../core/params";
import { serviceUrl } from "../../utils/serviceUrl";

export const notifyNewApplication = onDocumentWritten(
    // cloud-functions.md §3.2의 기본값(256MiB). 문서 1건만 처리한다.
    { document: "organizations/{orgId}", secrets: [GMAIL_APP_PASSWORD], memory: "256MiB" },
    async (event) => {
        const before = event.data?.before.data();
        const after = event.data?.after.data();
        
        if (!after) return; // 데이터가 완전히 삭제된 경우 무시

        const orgId = event.params.orgId;
        const orgName = (after.name as string) || "이름 없음";
        const applicantName = (after.applicantName as string) || "이름 없음";
        const orgEmail = (after.applicantEmail as string) || "이메일 없음";
        const orgPhone = (after.applicantPhone as string) || "전화번호 없음";

        const isNewApplication = (!before && after.status === "pending") || (before?.status !== "pending" && after.status === "pending");

        // 1. 신규 기관 신청
        if (isNewApplication) {
            // 이메일 알림
            if (!isGmailConfigured()) {
                console.error("GMAIL_USER 또는 GMAIL_APP_PASSWORD 환경변수가 설정되지 않았습니다.");
                return;
            }

            const appliedAt = after.createdAt
                ? new Date((after.createdAt as { seconds: number }).seconds * 1000).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })
                : new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });

            // 수신자는 환경변수로 관리 (미설정 시 발신 계정으로 수신)
            const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || process.env.GMAIL_USER;

            const mailOptions = {
                from: systemMailFrom(),
                to: adminEmail,
                subject: `[재물조사] 새 기관 신청: ${orgName}`,
                html: `
                    <div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                        <div style="background: linear-gradient(135deg, #3B82F6, #2563EB); color: white; padding: 24px; border-radius: 12px 12px 0 0;">
                            <h2 style="margin: 0; font-size: 20px;">🏢 새 기관 신청이 접수되었습니다</h2>
                        </div>
                        <div style="background: #F8FAFC; padding: 24px; border: 1px solid #E2E8F0; border-top: none; border-radius: 0 0 12px 12px;">
                            <table style="width: 100%; border-collapse: collapse;">
                                <tr>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #64748B; width: 100px;">기관명</td>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; font-weight: 600; color: #1E293B;">${escapeHtml(orgName)}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #64748B;">신청자</td>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #1E293B;">${escapeHtml(applicantName)}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #64748B;">이메일</td>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #1E293B;">${escapeHtml(orgEmail)}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #64748B;">연락처</td>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #1E293B;">${escapeHtml(orgPhone)}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 0; color: #64748B;">신청일시</td>
                                    <td style="padding: 12px 0; color: #1E293B;">${appliedAt}</td>
                                </tr>
                            </table>
                            <div style="margin-top: 20px; text-align: center;">
                                <a href="${serviceUrl()}/super-admin/applications"
                                   style="display: inline-block; background: #3B82F6; color: white; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                                    신청 관리 페이지로 이동
                                </a>
                            </div>
                        </div>
                        <p style="text-align: center; color: #94A3B8; font-size: 12px; margin-top: 16px;">
                            이 메일은 재물조사 시스템에서 자동 발송되었습니다.
                        </p>
                    </div>
                `,
            };

            try {
                const transporter = createGmailTransporter();
                await transporter.sendMail(mailOptions);
                console.log(`신청 알림 이메일 전송 완료: org=${orgId}, name=${orgName}`);
            } catch (err: unknown) {
                console.error("신청 알림 이메일 전송 실패:", (err as Error).message);
            }
        } 
    }
);
