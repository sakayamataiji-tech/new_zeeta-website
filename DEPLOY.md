# デプロイ手順（Google Cloud Run）

このアプリを Cloud Run にデプロイして、常時アクセスできるURLで使えるようにする手順です。
SMTP送信のストリーミング（SSE/NDJSON）も Cloud Run でそのまま動きます。

> 機密情報（SMTPパスワード等）は **Secret Manager** に保存し、環境変数に直書きしません。
> Google スプレッドシートの読み込みは **Cloud Run ランタイムのサービスアカウント（ADC）** を使うため、鍵ファイルは不要です。

---

## 0. 前提

- `gcloud` CLI がインストール・ログイン済み（`gcloud auth login`）
- 対象のGCPプロジェクトを選択済み

```bash
export PROJECT_ID=あなたのプロジェクトID
export REGION=asia-northeast1          # 東京リージョン
export SERVICE=zeeta-mail-sender
gcloud config set project "$PROJECT_ID"
```

## 1. 必要なAPIを有効化

```bash
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  secretmanager.googleapis.com \
  sheets.googleapis.com
```

## 2. 実行用サービスアカウントを作成

Cloud Run はこのサービスアカウントの権限で動きます。スプレッドシートはこのアカウントに共有します。

```bash
gcloud iam service-accounts create "$SERVICE-sa" \
  --display-name="Zeeta Mail Sender runtime"

export RUNTIME_SA="$SERVICE-sa@$PROJECT_ID.iam.gserviceaccount.com"
echo "ランタイムSA: $RUNTIME_SA"
```

> ✅ **重要**: 送信に使う Google スプレッドシートを、上記 `$RUNTIME_SA` のアドレスに
> 「**閲覧者**」で共有してください（これでADC経由で読めます。鍵ファイル不要）。

## 3. 機密情報を Secret Manager に保存

```bash
# SMTPパスワード
printf 'あなたのSMTPパスワード' | gcloud secrets create SMTP_PASS --data-file=-

# 管理画面のBasic認証パスワード
printf 'あなたの管理画面パスワード' | gcloud secrets create ADMIN_PASS --data-file=-

# ランタイムSAにシークレット参照権限を付与
for S in SMTP_PASS ADMIN_PASS; do
  gcloud secrets add-iam-policy-binding "$S" \
    --member="serviceAccount:$RUNTIME_SA" \
    --role="roles/secretmanager.secretAccessor"
done
```

## 4. デプロイ（ソースから自動ビルド）

`--source .` で Cloud Build が同梱の `Dockerfile` を使ってビルド→デプロイします。
（`PORT` は Cloud Run が自動注入するので指定不要です）

```bash
gcloud run deploy "$SERVICE" \
  --source . \
  --region "$REGION" \
  --service-account "$RUNTIME_SA" \
  --no-allow-unauthenticated \
  --set-env-vars "SMTP_HOST=smtp.example.com,SMTP_PORT=465,SMTP_SECURE=true,SMTP_USER=your-account@zeeta.co.jp,MAIL_FROM=Zeeta <no-reply@zeeta.co.jp>,SEND_INTERVAL_MS=500,ADMIN_USER=admin" \
  --set-secrets "SMTP_PASS=SMTP_PASS:latest,ADMIN_PASS=ADMIN_PASS:latest"
```

デプロイ完了後、URLが表示されます（例: `https://zeeta-mail-sender-xxxxx.a.run.app`）。

## 5. アクセス制限（どちらか）

### 方式A: 社内Googleアカウント限定（推奨・最も安全）

`--no-allow-unauthenticated` のままにし、許可するユーザー/グループに Cloud Run 起動権限を付与します。
アクセスには認証トークンが必要になり、社外からは開けません。

```bash
# 特定ユーザーに許可
gcloud run services add-iam-policy-binding "$SERVICE" --region "$REGION" \
  --member="user:someone@zeeta.co.jp" --role="roles/run.invoker"

# zeeta.co.jp ドメイン全体に許可する場合（組織ポリシーで許可されていれば）
gcloud run services add-iam-policy-binding "$SERVICE" --region "$REGION" \
  --member="domain:zeeta.co.jp" --role="roles/run.invoker"
```

ブラウザから普通に開けるようにしたい場合は、**IAP（Identity-Aware Proxy）+ ロードバランサ**を
前段に置く構成が便利です（社内ログインでゲートできます）。

### 方式B: URLは公開しつつ Basic認証で保護（手軽）

```bash
gcloud run services update "$SERVICE" --region "$REGION" --allow-unauthenticated
```

この場合でも、アプリ側の `ADMIN_USER` / `ADMIN_PASS`（Basic認証）でゲートされます。
※ 手軽ですが、機密リストを扱うため**方式Aを推奨**します。

---

## 更新（再デプロイ）

コードを変更したら、同じ `gcloud run deploy --source .` を再実行するだけです。

## ローカルでの動作確認（Cloud Runと同条件）

```bash
npm install
npm run build
PORT=8080 ADMIN_PASS=test SMTP_HOST=... node dist/index.js
# → http://localhost:8080
```

ローカルでスプレッドシートを読む場合は、いずれかを設定:
- `gcloud auth application-default login`（ADC）
- もしくは `GOOGLE_APPLICATION_CREDENTIALS=./service-account.json`

---

## トラブルシュート

| 症状 | 原因 / 対処 |
| --- | --- |
| スプレッドシートが読めない（403/権限エラー） | 対象シートをランタイムSA（`$RUNTIME_SA`）に「閲覧者」で共有したか確認 |
| メールが送れない（接続タイムアウト） | Cloud Runからの外向きSMTPがブロックされていないか。SMTPプロバイダ側の許可・ポート（465/587）を確認 |
| 401 がブラウザで出る | 方式Aの場合は想定動作（認証必須）。社内ログインで開くにはIAP構成が必要 |
| デプロイでビルド失敗 | `npm run build` がローカルで通るか、`package-lock.json` がコミットされているか確認 |
