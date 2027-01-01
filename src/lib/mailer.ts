/**
 * Отправка писем (временный пароль после «Забыли пароль»).
 *
 * Реальная отправка выполняется процессом Electron через SMTP (electron/mailer.ts),
 * настройки сервера хранятся локально. Если приложение запущено в браузере или
 * SMTP не настроен, письмо показывается администратору: его можно скопировать
 * или открыть почтовый клиент (mailto).
 */

import type { AppUser } from '@/types';
import { APP_NAME } from '@/types';

export interface SmtpSettings {
  host: string;
  port: number;
  /** 'tls' — TLS сразу (465), 'starttls' — STARTTLS (587), 'none' — без шифрования (25). */
  secure: 'tls' | 'starttls' | 'none';
  user: string;
  pass: string;
  from: string;
  fromName: string;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export const SMTP_SETTINGS_KEY = 'ps_smtp_settings';

export const DEFAULT_SMTP: SmtpSettings = {
  host: '',
  port: 587,
  secure: 'starttls',
  user: '',
  pass: '',
  from: '',
  fromName: APP_NAME,
};

export function getSmtpSettings(): SmtpSettings {
  try {
    const raw = localStorage.getItem(SMTP_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SMTP };
    const parsed = JSON.parse(raw) as Partial<SmtpSettings>;
    return {
      host: parsed.host ?? '',
      port: Number(parsed.port) || DEFAULT_SMTP.port,
      secure: parsed.secure ?? DEFAULT_SMTP.secure,
      user: parsed.user ?? '',
      pass: parsed.pass ?? '',
      from: parsed.from ?? '',
      fromName: parsed.fromName ?? DEFAULT_SMTP.fromName,
    };
  } catch {
    return { ...DEFAULT_SMTP };
  }
}

export function saveSmtpSettings(settings: SmtpSettings): void {
  localStorage.setItem(SMTP_SETTINGS_KEY, JSON.stringify(settings));
}

/** SMTP настроен, если заданы сервер и адрес отправителя. */
export function isSmtpConfigured(settings: SmtpSettings): boolean {
  return Boolean(settings.host.trim() && settings.from.trim());
}

/** Есть ли возможность отправить письмо через приложение (Electron + SMTP). */
export function canSendMail(): boolean {
  return Boolean(window.electronAPI?.mailSend) && isSmtpConfigured(getSmtpSettings());
}

/** Письмо с временным паролем для пользователя, забывшего пароль. */
export function buildResetMail(user: AppUser, tempPassword: string): MailMessage {
  const name = user.fullName || user.login;
  return {
    to: user.email,
    subject: `${APP_NAME} — временный пароль для входа`,
    text: [
      `Здравствуйте, ${name}!`,
      '',
      'Администратор обработал ваш запрос на восстановление доступа к программе ' + APP_NAME + '.',
      '',
      'Ваш логин: ' + user.login,
      'Временный пароль: ' + tempPassword,
      '',
      'Войдите по этому паролю — программа сразу попросит задать постоянный пароль.',
      'Временный пароль действует только до первой смены пароля.',
      '',
      'Если вы не запрашивали восстановление доступа, сообщите администратору.',
      '',
      '— Служба поддержки ' + APP_NAME,
    ].join('\n'),
  };
}

/** Ссылка mailto для открытия почтового клиента с готовым письмом. */
export function buildMailtoUrl(msg: MailMessage): string {
  return `mailto:${encodeURIComponent(msg.to)}?subject=${encodeURIComponent(msg.subject)}&body=${encodeURIComponent(msg.text)}`;
}

export interface SendMailResult {
  ok: boolean;
  error?: string;
  /** Письмо не отправлялось автоматически (нет Electron или SMTP не настроен). */
  skipped?: boolean;
}

/** Отправка письма через Electron (SMTP). Вне Electron или без SMTP возвращает skipped. */
export async function sendMailViaApp(msg: MailMessage): Promise<SendMailResult> {
  const api = window.electronAPI;
  if (!api?.mailSend) {
    return { ok: false, skipped: true, error: 'Автоотправка доступна только в установленном приложении' };
  }
  const settings = getSmtpSettings();
  if (!isSmtpConfigured(settings)) {
    return { ok: false, skipped: true, error: 'SMTP-сервер не настроен' };
  }
  try {
    const res = await api.mailSend({
      smtp: settings,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
    });
    if (res?.ok) return { ok: true };
    return { ok: false, error: res?.error || 'Не удалось отправить письмо' };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
}

/** Копирование текста в буфер обмена (с резервным способом без Clipboard API). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* переходим к резервному способу */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** Открыть внешнюю ссылку (mailto) в Electron или в текущей вкладке браузера. */
export function openExternalLink(url: string): void {
  const api = window.electronAPI;
  if (api?.openExternal) {
    void api.openExternal(url);
    return;
  }
  window.open(url, '_self');
}
