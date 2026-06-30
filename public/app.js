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
  await runRequest({}, '送信中... 件数によっては時間がかかります。');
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
