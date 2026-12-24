import { sendViaResend } from "./resend-send.js";

export function sendLoginOtpEmail(toEmail: string, code: string) {
  return sendViaResend({
    to: [toEmail],
    subject: "Your My Detail OS login code",
    html: `
      <p>Use this code to sign in to My Detail OS:</p>
      <p style="font-size:28px;font-weight:bold;letter-spacing:6px;">${code}</p>
      <p style="font-size:12px;color:#666;">It expires in 10 minutes. If you didn't request it, ignore this email.</p>
    `,
    text: `Your My Detail OS login code is ${code}. It expires in 10 minutes. If you didn't request it, ignore this email.`,
  });
}

export function sendSignupOtpEmail(toEmail: string, code: string) {
  return sendViaResend({
    to: [toEmail],
    subject: "Your My Detail OS verification code",
    html: `
      <p>Use this code to finish creating your My Detail OS account:</p>
      <p style="font-size:28px;font-weight:bold;letter-spacing:6px;">${code}</p>
      <p style="font-size:12px;color:#666;">It expires in 10 minutes. If you didn't request it, ignore this email.</p>
    `,
    text: `Your My Detail OS verification code is ${code}. It expires in 10 minutes. If you didn't request it, ignore this email.`,
  });
}
