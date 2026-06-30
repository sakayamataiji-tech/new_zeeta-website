import nodemailer, { Transporter } from 'nodemailer';
import { config } from '../config';

let transporter: Transporter | null = null;

export function getTransporter(): Transporter {
  if (transporter) return transporter;

  if (!config.smtp.host) {
    throw new Error('SMTP_HOST が未設定です。.env を確認してください。');
  }

  transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure, // true: 465(SMTPS) / false: 587(STARTTLS)
    auth:
      config.smtp.user || config.smtp.pass
        ? { user: config.smtp.user, pass: config.smtp.pass }
        : undefined,
  });

  return transporter;
}

/** SMTP接続/認証の疎通確認 */
export async function verifyConnection(): Promise<void> {
  await getTransporter().verify();
}

export interface SendMailParams {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export async function sendMail(params: SendMailParams): Promise<string> {
  if (!config.smtp.from) {
    throw new Error('MAIL_FROM が未設定です。');
  }
  const info = await getTransporter().sendMail({
    from: config.smtp.from,
    to: params.to,
    subject: params.subject,
    html: params.html,
    text: params.text,
  });
  return info.messageId;
}
