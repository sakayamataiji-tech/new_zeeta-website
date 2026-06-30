import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { config } from './config';
import { loadRecipients, guessEmailColumn } from './services/sheets';
import { verifyConnection } from './services/mailer';
import { runSend } from './services/sender';
import { LoadRecipientsRequest, SendRequest } from './types';

/** 管理画面/APIを保護するBasic認証 */
function basicAuth(req: Request, res: Response, next: NextFunction) {
  // パスワード未設定なら認証を強制しない（ローカル開発向け）
  if (!config.admin.pass) return next();

  const header = req.headers.authorization ?? '';
  const [scheme, encoded] = header.split(' ');
  if (scheme === 'Basic' && encoded) {
    const [user, pass] = Buffer.from(encoded, 'base64').toString('utf8').split(':');
    if (user === config.admin.user && pass === config.admin.pass) {
      return next();
    }
  }
  res.set('WWW-Authenticate', 'Basic realm="Zeeta Mail Sender"');
  res.status(401).send('認証が必要です。');
}

/** 非同期ルートハンドラのエラーを集約 */
function wrap(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response) => {
    fn(req, res).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    });
  };
}

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(basicAuth);

  // ヘルスチェック（認証後）
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // SMTP疎通確認
  app.get(
    '/api/smtp/verify',
    wrap(async (_req, res) => {
      await verifyConnection();
      res.json({ ok: true });
    })
  );

  // 宛先リスト読み込み（プレビュー）
  app.post(
    '/api/recipients',
    wrap(async (req, res) => {
      const body = req.body as LoadRecipientsRequest;
      if (!body.spreadsheet?.trim()) {
        throw new Error('スプレッドシートのURLまたはIDを指定してください。');
      }
      const { headers, rows } = await loadRecipients(body.spreadsheet, body.range);
      res.json({
        headers,
        rows,
        guessedEmailColumn: guessEmailColumn(headers),
      });
    })
  );

  // 送信（dryRun / testTo / 本送信）
  // body.stream が true の場合、進捗を NDJSON（1行1イベント）でストリーミングする。
  app.post(
    '/api/send',
    wrap(async (req, res) => {
      const body = req.body as SendRequest;
      if (!body.spreadsheet?.trim()) {
        throw new Error('スプレッドシートのURLまたはIDを指定してください。');
      }

      if (!body.stream) {
        const result = await runSend(body);
        res.json(result);
        return;
      }

      // --- ストリーミング送信 ---
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('X-Accel-Buffering', 'no'); // リバースプロキシのバッファリング無効化
      const writeEvent = (obj: unknown) => res.write(JSON.stringify(obj) + '\n');

      try {
        const result = await runSend(body, (item, done, total) => {
          writeEvent({ type: 'progress', item, done, total });
        });
        writeEvent({ type: 'done', summary: result });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        writeEvent({ type: 'error', message });
      } finally {
        res.end();
      }
    })
  );

  // 静的ファイル（管理画面）
  app.use(express.static(path.join(__dirname, '..', 'public')));

  return app;
}
