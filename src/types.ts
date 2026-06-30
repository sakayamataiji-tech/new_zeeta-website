/** スプレッドシートの1行（ヘッダ名 => セル値） */
export type Recipient = Record<string, string>;

export interface LoadRecipientsRequest {
  /** スプレッドシートのID、または共有URL全体 */
  spreadsheet: string;
  /** 読み込む範囲。例: "Sheet1" や "シート1!A1:Z" 。省略時は先頭シート全体 */
  range?: string;
}

export interface LoadRecipientsResponse {
  headers: string[];
  rows: Recipient[];
  /** メールアドレス列として推定した列名（UIの初期選択用） */
  guessedEmailColumn: string | null;
}

export interface SendRequest {
  spreadsheet: string;
  range?: string;
  /** メールアドレスが入っている列名 */
  emailColumn: string;
  /** 件名テンプレート（{{列名}} で差し込み） */
  subject: string;
  /** 本文テンプレート（HTML、{{列名}} で差し込み） */
  bodyHtml: string;
  /** true の場合、実際には送信せずプレビュー結果のみ返す */
  dryRun?: boolean;
  /** 指定した場合、リストではなくこのアドレスへテスト送信（先頭行で差し込み） */
  testTo?: string;
  /** true の場合、進捗をNDJSONでストリーミング返却する */
  stream?: boolean;
}

export interface SendResultItem {
  index: number;
  email: string;
  status: 'sent' | 'skipped' | 'error' | 'dry-run';
  message?: string;
  /** ドライラン時の差し込み済みプレビュー */
  preview?: { subject: string; bodyHtml: string };
}

export interface SendResponse {
  total: number;
  sent: number;
  skipped: number;
  errors: number;
  dryRun: boolean;
  results: SendResultItem[];
}
