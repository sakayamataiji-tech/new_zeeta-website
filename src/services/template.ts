import { Recipient } from '../types';

/**
 * {{列名}} 形式のプレースホルダを行データで差し込む。
 * 該当する列が無い場合は空文字に置換する。
 * 列名の前後の空白は無視する（{{ name }} と {{name}} は同じ）。
 */
export function render(template: string, row: Recipient): string {
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, key: string) => {
    const value = row[key];
    return value !== undefined && value !== null ? String(value) : '';
  });
}

/** テンプレート中で使われているプレースホルダ列名の一覧を返す */
export function extractPlaceholders(template: string): string[] {
  const out = new Set<string>();
  const re = /\{\{\s*([^}]+?)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(template)) !== null) {
    out.add(m[1]);
  }
  return [...out];
}

/** ごく簡易な HTML -> テキスト変換（マルチパート用の text パート生成に使用） */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|h[1-6]|li|tr)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
