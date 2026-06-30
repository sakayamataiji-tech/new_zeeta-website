import dotenv from 'dotenv';

dotenv.config();

function required(name: string): string {
  const v = process.env[name];
  if (!v || v.trim() === '') {
    throw new Error(`環境変数 ${name} が設定されていません。.env を確認してください。`);
  }
  return v;
}

function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v.trim() === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v.trim().toLowerCase());
}

export const config = {
  port: num('PORT', 3000),

  admin: {
    user: process.env.ADMIN_USER ?? 'admin',
    pass: process.env.ADMIN_PASS ?? '',
  },

  smtp: {
    host: process.env.SMTP_HOST ?? '',
    port: num('SMTP_PORT', 465),
    secure: bool('SMTP_SECURE', true),
    user: process.env.SMTP_USER ?? '',
    pass: process.env.SMTP_PASS ?? '',
    from: process.env.MAIL_FROM ?? '',
  },

  // 1通ごとの送信間隔（ミリ秒）
  sendIntervalMs: num('SEND_INTERVAL_MS', 500),

  google: {
    // JSON本体を直接渡す方式（優先）
    serviceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON,
    // ファイルパス方式（googleapis既定の GOOGLE_APPLICATION_CREDENTIALS を利用）
    credentialsPath: process.env.GOOGLE_APPLICATION_CREDENTIALS,
  },
};

export { required };
