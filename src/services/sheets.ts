import { google } from 'googleapis';
import fs from 'fs';
import { config } from '../config';
import { Recipient } from '../types';

/**
 * 共有URLまたはIDからスプレッドシートIDを取り出す。
 * 例: https://docs.google.com/spreadsheets/d/<ID>/edit#gid=0 -> <ID>
 */
export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const m = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) return m[1];
  // すでにIDだけが渡されたケース
  return trimmed;
}

let cachedAuth: ReturnType<typeof buildAuth> | null = null;

function buildAuth() {
  const scopes = ['https://www.googleapis.com/auth/spreadsheets.readonly'];

  // (B) JSON本体を環境変数で直接渡す方式（優先）
  if (config.google.serviceAccountJson) {
    let creds: { client_email: string; private_key: string };
    try {
      creds = JSON.parse(config.google.serviceAccountJson);
    } catch {
      throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON のJSONパースに失敗しました。');
    }
    return new google.auth.JWT({
      email: creds.client_email,
      key: creds.private_key,
      scopes,
    });
  }

  // (A) ファイルパス方式
  if (config.google.credentialsPath && fs.existsSync(config.google.credentialsPath)) {
    return new google.auth.GoogleAuth({
      keyFile: config.google.credentialsPath,
      scopes,
    });
  }

  // (C) Application Default Credentials（ADC）
  //   Cloud Run ではランタイムのサービスアカウントが自動で使われるため鍵ファイル不要。
  //   ローカルでも `gcloud auth application-default login` 済みなら利用可能。
  return new google.auth.GoogleAuth({ scopes });
}

function getAuth() {
  if (!cachedAuth) cachedAuth = buildAuth();
  return cachedAuth;
}

/**
 * スプレッドシートからヘッダ行付きで読み込み、行をオブジェクト配列で返す。
 * - 1行目をヘッダとして扱う
 * - 完全に空の行はスキップ
 */
export async function loadRecipients(
  spreadsheetInput: string,
  range?: string
): Promise<{ headers: string[]; rows: Recipient[] }> {
  const spreadsheetId = extractSpreadsheetId(spreadsheetInput);
  if (!spreadsheetId) {
    throw new Error('スプレッドシートIDを特定できませんでした。');
  }

  const sheets = google.sheets({ version: 'v4', auth: getAuth() as any });

  // 範囲未指定なら先頭シート名を取得して全体を読む
  let effectiveRange = range?.trim();
  if (!effectiveRange) {
    const meta = await sheets.spreadsheets.get({ spreadsheetId });
    const firstSheet = meta.data.sheets?.[0]?.properties?.title;
    if (!firstSheet) throw new Error('シートが見つかりませんでした。');
    effectiveRange = firstSheet;
  }

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: effectiveRange,
  });

  const values = res.data.values ?? [];
  if (values.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = (values[0] ?? []).map((h) => String(h).trim());
  const rows: Recipient[] = [];

  for (let i = 1; i < values.length; i++) {
    const raw = values[i] ?? [];
    const isEmpty = raw.every((c) => c === undefined || String(c).trim() === '');
    if (isEmpty) continue;

    const row: Recipient = {};
    headers.forEach((h, col) => {
      row[h] = raw[col] !== undefined ? String(raw[col]) : '';
    });
    rows.push(row);
  }

  return { headers, rows };
}

/** ヘッダからメールアドレスらしき列名を推定する */
export function guessEmailColumn(headers: string[]): string | null {
  const candidates = ['email', 'mail', 'メール', 'メールアドレス', 'e-mail', 'address', 'アドレス'];
  const lower = headers.map((h) => h.toLowerCase());
  for (const c of candidates) {
    const idx = lower.findIndex((h) => h.includes(c));
    if (idx !== -1) return headers[idx];
  }
  return null;
}
