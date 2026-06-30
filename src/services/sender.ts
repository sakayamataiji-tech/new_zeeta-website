import { config } from '../config';
import { Recipient, SendRequest, SendResponse, SendResultItem } from '../types';
import { render, htmlToText } from './template';
import { sendMail } from './mailer';
import { loadRecipients } from './sheets';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 1件処理するたびに呼ばれる進捗コールバック */
export type ProgressCallback = (item: SendResultItem, done: number, total: number) => void;

/**
 * 宛先リストを読み込み、テンプレートを差し込んで順次送信する。
 * - dryRun: 送信せず差し込み結果のみ返す
 * - testTo: 指定時はリスト送信せず、先頭行の差し込みで1通だけ送る
 * - onProgress: 1件ごとに結果を通知（リアルタイム表示用）
 */
export async function runSend(req: SendRequest, onProgress?: ProgressCallback): Promise<SendResponse> {
  const { headers, rows } = await loadRecipients(req.spreadsheet, req.range);

  if (!req.emailColumn || !headers.includes(req.emailColumn)) {
    throw new Error(`メールアドレス列「${req.emailColumn}」がヘッダに見つかりません。`);
  }
  if (!req.subject?.trim()) throw new Error('件名が空です。');
  if (!req.bodyHtml?.trim()) throw new Error('本文が空です。');

  // テスト送信: 先頭行で差し込み、指定アドレスへ1通だけ
  if (req.testTo) {
    if (!EMAIL_RE.test(req.testTo)) {
      throw new Error('テスト送信先のメールアドレス形式が不正です。');
    }
    const sample: Recipient = rows[0] ?? {};
    const subject = render(req.subject, sample);
    const html = render(req.bodyHtml, sample);
    await sendMail({ to: req.testTo, subject, html, text: htmlToText(html) });
    return {
      total: 1,
      sent: 1,
      skipped: 0,
      errors: 0,
      dryRun: false,
      results: [{ index: 0, email: req.testTo, status: 'sent', message: 'テスト送信' }],
    };
  }

  const results: SendResultItem[] = [];
  let sent = 0;
  let skipped = 0;
  let errors = 0;

  const total = rows.length;
  const record = (item: SendResultItem) => {
    results.push(item);
    onProgress?.(item, results.length, total);
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const email = (row[req.emailColumn] ?? '').trim();
    const subject = render(req.subject, row);
    const html = render(req.bodyHtml, row);

    // アドレス検証
    if (!EMAIL_RE.test(email)) {
      skipped++;
      record({
        index: i,
        email,
        status: 'skipped',
        message: email ? 'メールアドレス形式が不正' : 'メールアドレスが空',
      });
      continue;
    }

    if (req.dryRun) {
      record({
        index: i,
        email,
        status: 'dry-run',
        preview: { subject, bodyHtml: html },
      });
      continue;
    }

    try {
      const messageId = await sendMail({ to: email, subject, html, text: htmlToText(html) });
      sent++;
      record({ index: i, email, status: 'sent', message: messageId });
    } catch (err) {
      errors++;
      record({
        index: i,
        email,
        status: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }

    // レート制御（最後の1通の後は待たない）
    if (config.sendIntervalMs > 0 && i < rows.length - 1) {
      await delay(config.sendIntervalMs);
    }
  }

  return {
    total: rows.length,
    sent,
    skipped,
    errors,
    dryRun: !!req.dryRun,
    results,
  };
}
