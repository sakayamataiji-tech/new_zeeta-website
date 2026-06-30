'use strict';

// 読み込んだリストの状態
let state = {
  headers: [],
  rows: [],
};

const $ = (id) => document.getElementById(id);

function setStatus(el, text, kind) {
  el.textContent = text;
  el.className = 'status' + (kind ? ' ' + kind : '');
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function api(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'リクエストに失敗しました (' + res.status + ')');
  }
  return data;
}

// ===== STEP 1: リスト読み込み =====
async function loadRecipients() {
  const spreadsheet = $('spreadsheet').value.trim();
  const range = $('range').value.trim();
  if (!spreadsheet) {
    setStatus($('loadStatus'), 'URLまたはIDを入力してください。', 'error');
    return;
  }

  $('loadBtn').disabled = true;
  setStatus($('loadStatus'), '読み込み中...', 'loading');
  try {
    const data = await api('/api/recipients', { spreadsheet, range });
    state.headers = data.headers;
    state.rows = data.rows;

    renderPreview();
    populateColumns(data.guessedEmailColumn);
    $('rowCount').textContent = data.rows.length;
    $('previewWrap').classList.remove('hidden');
    $('composeSection').classList.remove('hidden');
    $('sendSection').classList.remove('hidden');
    setStatus($('loadStatus'), '読み込み完了。', 'ok');
  } catch (err) {
    setStatus($('loadStatus'), err.message, 'error');
  } finally {
    $('loadBtn').disabled = false;
  }
}

function renderPreview() {
  const table = $('previewTable');
  const head = '<tr>' + state.headers.map((h) => '<th>' + escapeHtml(h) + '</th>').join('') + '</tr>';
  const limited = state.rows.slice(0, 50);
  const body = limited
    .map(
      (row) =>
        '<tr>' +
        state.headers.map((h) => '<td>' + escapeHtml(row[h] ?? '') + '</td>').join('') +
        '</tr>'
    )
    .join('');
  table.innerHTML = head + body;
}

function populateColumns(guessed) {
  const sel = $('emailColumn');
  sel.innerHTML = state.headers
    .map((h) => '<option value="' + escapeHtml(h) + '">' + escapeHtml(h) + '</option>')
    .join('');
  if (guessed) sel.value = guessed;

  $('columnsHint').innerHTML = state.headers
    .map((h) => '<code>{{' + escapeHtml(h) + '}}</code>')
    .join(' ');
}

// ===== STEP 3: 送信系 =====
function buildSendBody(extra) {
  return Object.assign(
    {
      spreadsheet: $('spreadsheet').value.trim(),
      range: $('range').value.trim(),
      emailColumn: $('emailColumn').value,
      subject: $('subject').value,
      bodyHtml: $('bodyHtml').value,
    },
    extra
  );
}

function validateCompose() {
  if (!$('subject').value.trim()) {
    setStatus($('sendStatus'), '件名を入力してください。', 'error');
    return false;
  }
  if (!$('bodyHtml').value.trim()) {
    setStatus($('sendStatus'), '本文を入力してください。', 'error');
    return false;
  }
  return true;
}

async function doDryRun() {
  if (!validateCompose()) return;
  await runRequest({ dryRun: true }, 'プレビューを生成中...');
}

async function doTest() {
  if (!validateCompose()) return;
  const testTo = $('testTo').value.trim();
  if (!testTo) {
    setStatus($('sendStatus'), 'テスト送信先アドレスを入力してください。', 'error');
    return;
  }
  await runRequest({ testTo }, testTo + ' へテスト送信中...');
}

async function doSend() {
  if (!validateCompose()) return;
  const ok = window.confirm(
    state.rows.length + ' 件の宛先に実際にメールを送信します。よろしいですか？'
  );
  if (!ok) return;
  await runStreamingSend();
}

// 進捗をストリーミング受信しながら本送信する
async function runStreamingSend() {
  const buttons = ['dryRunBtn', 'testBtn', 'sendBtn'];
  buttons.forEach((b) => ($(b).disabled = true));
  setStatus($('sendStatus'), '送信中...', 'loading');
  $('resultsWrap').classList.add('hidden');

  // 進捗UIの初期化
  const counts = { sent: 0, skipped: 0, error: 0 };
  prepareLiveTable();
  $('progressWrap').classList.remove('hidden');
  updateProgress(0, state.rows.length, counts);

  try {
    const res = await fetch('/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildSendBody({ stream: true })),
    });
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '送信を開始できませんでした (' + res.status + ')');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    // NDJSON（1行1イベント）を逐次パース
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) handleStreamEvent(JSON.parse(line), counts);
      }
    }
    if (buffer.trim()) handleStreamEvent(JSON.parse(buffer.trim()), counts);
  } catch (err) {
    setStatus($('sendStatus'), err.message, 'error');
  } finally {
    buttons.forEach((b) => ($(b).disabled = false));
  }
}

function handleStreamEvent(evt, counts) {
  if (evt.type === 'progress') {
    const r = evt.item;
    if (counts[r.status] !== undefined) counts[r.status]++;
    appendLiveRow(r);
    updateProgress(evt.done, evt.total, counts);
  } else if (evt.type === 'done') {
    renderResults(evt.summary);
    $('progressWrap').classList.add('hidden');
    setStatus($('sendStatus'), '完了しました。', 'ok');
  } else if (evt.type === 'error') {
    setStatus($('sendStatus'), evt.message, 'error');
    $('progressWrap').classList.add('hidden');
  }
}

function updateProgress(done, total, counts) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  $('progressFill').style.width = pct + '%';
  $('progressLabel').textContent =
    done + ' / ' + total + '（送信 ' + counts.sent + '・スキップ ' + counts.skipped + '・エラー ' + counts.error + '）';
}

// ストリーミング中に1行ずつ追記する簡易テーブル
function prepareLiveTable() {
  const table = $('resultsTable');
  table.innerHTML = '<tr><th>#</th><th>メール</th><th>状態</th><th>メッセージ</th></tr>';
  $('resultsWrap').classList.remove('hidden');
  $('summary').innerHTML = '';
}

function appendLiveRow(r) {
  const tr = document.createElement('tr');
  tr.innerHTML =
    '<td>' + (r.index + 1) + '</td>' +
    '<td>' + escapeHtml(r.email) + '</td>' +
    '<td class="status-cell ' + r.status + '">' + r.status + '</td>' +
    '<td>' + escapeHtml(r.message || '') + '</td>';
  $('resultsTable').appendChild(tr);
}

async function runRequest(extra, loadingMsg) {
  const buttons = ['dryRunBtn', 'testBtn', 'sendBtn'];
  buttons.forEach((b) => ($(b).disabled = true));
  setStatus($('sendStatus'), loadingMsg, 'loading');
  $('resultsWrap').classList.add('hidden');
  try {
    const data = await api('/api/send', buildSendBody(extra));
    renderResults(data);
    setStatus($('sendStatus'), '完了しました。', 'ok');
  } catch (err) {
    setStatus($('sendStatus'), err.message, 'error');
  } finally {
    buttons.forEach((b) => ($(b).disabled = false));
  }
}

function renderResults(data) {
  const summary = $('summary');
  summary.innerHTML =
    '<span>合計: ' + data.total + '</span>' +
    (data.dryRun ? '<span class="badge">プレビュー</span>' : '') +
    '<span class="badge sent">送信: ' + data.sent + '</span>' +
    '<span class="badge skipped">スキップ: ' + data.skipped + '</span>' +
    '<span class="badge error">エラー: ' + data.errors + '</span>';

  const table = $('resultsTable');
  const hasPreview = data.results.some((r) => r.preview);
  const head =
    '<tr><th>#</th><th>メール</th><th>状態</th>' +
    (hasPreview ? '<th>件名</th><th>本文プレビュー</th>' : '<th>メッセージ</th>') +
    '</tr>';
  const body = data.results
    .map((r) => {
      const cols =
        '<td>' + (r.index + 1) + '</td>' +
        '<td>' + escapeHtml(r.email) + '</td>' +
        '<td class="status-cell ' + r.status + '">' + r.status + '</td>';
      if (hasPreview && r.preview) {
        return (
          '<tr>' + cols +
          '<td>' + escapeHtml(r.preview.subject) + '</td>' +
          '<td>' + escapeHtml(r.preview.bodyHtml).slice(0, 200) + '</td></tr>'
        );
      }
      return '<tr>' + cols + '<td>' + escapeHtml(r.message || '') + '</td></tr>';
    })
    .join('');
  table.innerHTML = head + body;
  $('resultsWrap').classList.remove('hidden');
}

// ===== イベント登録 =====
$('loadBtn').addEventListener('click', loadRecipients);
$('dryRunBtn').addEventListener('click', doDryRun);
$('testBtn').addEventListener('click', doTest);
$('sendBtn').addEventListener('click', doSend);
