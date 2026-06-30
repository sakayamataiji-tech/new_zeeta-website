# Zeeta メール一斉送信システム

Googleスプレッドシートの宛先リストを読み込み、テンプレートを差し込んで **SMTPで一斉メール送信** するWeb管理システムです。

- 📋 宛先リスト: Googleスプレッドシート（ヘッダ行 + データ行）
- ✉️ 送信基盤: SMTP（Gmail / 社内メールサーバー など）
- 🖥 形態: ブラウザの管理画面（読み込み → プレビュー → テスト送信 → 一斉送信）
- 🛠 技術: Node.js + TypeScript + Express + nodemailer + googleapis

---

## セットアップ

### 1. 依存パッケージのインストール

```bash
npm install
```

### 2. 環境変数の設定

`.env.example` をコピーして `.env` を作成し、値を埋めます。

```bash
cp .env.example .env
```

| 変数 | 説明 |
| --- | --- |
| `PORT` | サーバーのポート（既定 3000） |
| `ADMIN_USER` / `ADMIN_PASS` | 管理画面のBasic認証。`ADMIN_PASS` が空だと認証なしになります |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | SMTPサーバー。465なら `SECURE=true`、587なら `false`（STARTTLS） |
| `SMTP_USER` / `SMTP_PASS` | SMTP認証情報。Gmailは「アプリパスワード」を使用 |
| `MAIL_FROM` | 差出人。`Zeeta <no-reply@zeeta.co.jp>` の形式も可 |
| `SEND_INTERVAL_MS` | 1通ごとの送信間隔（ミリ秒）。レート制限対策 |
| `GOOGLE_APPLICATION_CREDENTIALS` | サービスアカウントJSONのパス |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | JSON本体を直接指定（設定時はこちらが優先） |

> Google認証は次の優先順で解決されます: ① `GOOGLE_SERVICE_ACCOUNT_JSON` → ② `GOOGLE_APPLICATION_CREDENTIALS`（ファイル） → ③ **ADC**（どちらも無い場合）。
> ③により、Cloud Run ではランタイムのサービスアカウントが自動で使われ、鍵ファイルは不要です（ローカルでは `gcloud auth application-default login` で利用可）。

### 3. Googleスプレッドシートの準備（サービスアカウント）

1. [Google Cloud Console](https://console.cloud.google.com/) でプロジェクトを作成
2. **Google Sheets API** を有効化
3. **サービスアカウント** を作成し、JSONキーをダウンロード
4. ダウンロードしたJSONを `service-account.json` として配置（`.gitignore` 済み）
5. 送信に使うスプレッドシートを、サービスアカウントのメールアドレス（`xxx@xxx.iam.gserviceaccount.com`）に **「閲覧者」** で共有

---

## 起動

開発（ホットリロード）:

```bash
npm run dev
```

本番:

```bash
npm run build
npm start
```

ブラウザで `http://localhost:3000` を開きます（Basic認証あり）。

---

## 使い方

1. **リスト読み込み**: スプレッドシートのURL/IDを入力 →「リストを読み込む」。1行目がヘッダ、2行目以降が宛先として読み込まれます。
2. **メール作成**: メールアドレス列を選択。件名・本文に `{{列名}}` を書くと各行の値が差し込まれます（本文はHTML可）。
   - 例: ヘッダが `name, email` のとき → 件名 `{{name}} 様へのご案内`
3. **送信**:
   - **プレビュー**: 送信せずに差し込み結果を確認（ドライラン）
   - **テスト送信**: 先頭行のデータで指定アドレスへ1通だけ送信
   - **全員に送信**: 確認ダイアログの後、リスト全員へ送信

送信後は1件ごとの結果（送信 / スキップ / エラー）が一覧表示されます。
アドレスが空・不正な行は自動でスキップされます。

### 送信進捗のリアルタイム表示

「全員に送信する」ではサーバーが進捗を **NDJSON（1行1イベント）でストリーミング** し、
画面のプログレスバーと結果テーブルが1件ごとにリアルタイム更新されます。
大量送信でも「何件中何件送信済みか」がその場で分かり、レスポンス待ちでタイムアウトしません。

リクエストボディに `"stream": true` を付けると、`/api/send` は以下のイベントを順に返します。

```jsonc
{"type":"progress","item":{...},"done":1,"total":100}   // 1件ごと
{"type":"done","summary":{...}}                          // 完了時のサマリ
{"type":"error","message":"..."}                          // 途中エラー時
```

---

## デプロイ（公開URLで使う）

Google Cloud Run へのデプロイ手順は **[DEPLOY.md](./DEPLOY.md)** を参照してください。
同梱の `Dockerfile` を使い、`gcloud run deploy --source .` でビルド〜公開まで行えます。
機密情報は Secret Manager、スプレッドシート読み込みはランタイムSA（ADC）で扱います。

## アーキテクチャ

```
src/
  index.ts            起動エントリ
  config.ts           環境変数の読み込み
  server.ts           Express ルーティング + Basic認証
  types.ts            型定義
  services/
    sheets.ts         Googleスプレッドシート読み込み
    mailer.ts         nodemailer (SMTP) トランスポート
    template.ts       {{列名}} 差し込み / HTML→テキスト変換
    sender.ts         一括送信のオーケストレーション
public/               管理画面（HTML/CSS/JS）
```

### API

| メソッド | パス | 用途 |
| --- | --- | --- |
| `GET` | `/api/health` | 稼働確認 |
| `GET` | `/api/smtp/verify` | SMTP接続/認証の疎通確認 |
| `POST` | `/api/recipients` | スプレッドシート読み込み（プレビュー） |
| `POST` | `/api/send` | 送信（`dryRun` / `testTo` / 本送信） |

---

## 注意事項

- 大量送信時はSMTP側のレート制限・送信上限に注意してください（`SEND_INTERVAL_MS` で調整）。
- 認証情報・宛先リストは機密情報です。`.env` やサービスアカウントJSONはコミットしないでください（`.gitignore` 済み）。
- 本番運用では管理画面を社内ネットワーク/VPN内に限定し、`ADMIN_PASS` を必ず設定してください。
