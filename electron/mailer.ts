/**
 * Минимальный SMTP-клиент для отправки писем (временный пароль).
 * Реализован на встроенных модулях Node (net/tls), без внешних зависимостей:
 * в сборку electron-builder попадают только dist и dist-electron, поэтому
 * сторонние пакеты (например, nodemailer) в приложение не включаются.
 *
 * Поддерживаются: TLS (порт 465), STARTTLS (порт 587), без шифрования (порт 25),
 * авторизация AUTH LOGIN.
 */

import net from 'net';
import tls from 'tls';

export interface SmtpSettings {
  host: string;
  port: number;
  secure: 'tls' | 'starttls' | 'none';
  user: string;
  pass: string;
  from: string;
  fromName?: string;
}

export interface MailRequest {
  smtp: SmtpSettings;
  to: string;
  subject: string;
  text: string;
}

const TIMEOUT_MS = 20000;

/** Ответ сервера: несколько строк, завершающиеся строкой с кодом и пробелом. */
type ResponseListener = { resolve: (text: string) => void; reject: (err: Error) => void };

class SmtpConnection {
  private sock: net.Socket | tls.TLSSocket;
  private buf = '';
  private queue: string[] = [];
  private multi: string[] = [];
  private pending: ResponseListener | null = null;
  private failed = false;

  constructor(sock: net.Socket | tls.TLSSocket) {
    this.sock = sock;
    this.attach();
  }

  private attach() {
    const sock = this.sock;
    sock.setEncoding('utf8');
    sock.setTimeout(TIMEOUT_MS);
    sock.on('data', (chunk: string) => this.onData(chunk));
    sock.on('timeout', () => this.fail(new Error('Таймаут соединения с SMTP-сервером')));
    sock.on('error', (err: Error) => this.fail(err));
    sock.on('close', () => this.fail(new Error('Соединение с SMTP-сервером закрыто')));
  }

  private detach() {
    this.sock.removeAllListeners();
  }

  private onData(chunk: string) {
    this.buf += chunk;
    let idx: number;
    while ((idx = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, idx).replace(/\r$/, '');
      this.buf = this.buf.slice(idx + 1);
      this.onLine(line);
    }
  }

  private onLine(line: string) {
    this.multi.push(line);
    // Строка «250-text» — продолжение ответа, «250 » — конец
    if (line.length >= 4 && line[3] === '-') return;
    const text = this.multi.join('\n');
    this.multi = [];
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      p.resolve(text);
    } else {
      this.queue.push(text);
    }
  }

  private fail(err: Error) {
    if (this.failed) return;
    this.failed = true;
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      p.reject(err);
    }
  }

  private readResponse(): Promise<string> {
    if (this.failed) return Promise.reject(new Error('Соединение с SMTP-сервером закрыто'));
    const queued = this.queue.shift();
    if (queued !== undefined) return Promise.resolve(queued);
    return new Promise<string>((resolve, reject) => {
      this.pending = { resolve, reject };
    });
  }

  private write(line: string) {
    this.sock.write(line + '\r\n');
  }

  private async command(line: string, codes: number[]): Promise<string> {
    this.write(line);
    const resp = await this.readResponse();
    const code = parseInt(resp.slice(0, 3), 10);
    if (!codes.includes(code)) {
      const last = resp.split('\n').pop() || resp;
      throw new Error(`SMTP ${resp.slice(0, 3)} (команда «${line}»): ${last}`);
    }
    return resp;
  }

  /** Подключается и читает приветствие сервера. */
  async connect(): Promise<void> {
    await this.readResponse();
  }

  async hello(): Promise<void> {
    await this.command(`EHLO itinfo-niiuro`, [250]);
  }

  /** Обёртывает текущее соединение в TLS (STARTTLS). */
  async upgradeToTls(host: string): Promise<void> {
    this.write('STARTTLS');
    const resp = await this.readResponse();
    const code = parseInt(resp.slice(0, 3), 10);
    if (code !== 220) {
      throw new Error(`SMTP ${resp.slice(0, 3)} (команда «STARTTLS»): ${resp.split('\n').pop()}`);
    }

    const old = this.sock;
    this.detach();

    const secure = tls.connect({
      socket: old,
      servername: host,
      // Корпоративные SMTP-серверы часто используют самоподписанные сертификаты
      rejectUnauthorized: false,
    });
    await new Promise<void>((resolve, reject) => {
      secure.once('secureConnect', () => resolve());
      secure.once('error', (err: Error) => reject(err));
    });

    this.sock = secure;
    this.buf = '';
    this.attach();
  }

  async auth(user: string, pass: string): Promise<void> {
    this.write('AUTH LOGIN');
    let resp = await this.readResponse();
    if (parseInt(resp.slice(0, 3), 10) !== 334) {
      throw new Error(`SMTP ${resp.slice(0, 3)} (команда «AUTH LOGIN»): ${resp.split('\n').pop()}`);
    }
    this.write(Buffer.from(user, 'utf8').toString('base64'));
    resp = await this.readResponse();
    if (parseInt(resp.slice(0, 3), 10) !== 334) {
      throw new Error(`SMTP ${resp.slice(0, 3)} (имя пользователя): ${resp.split('\n').pop()}`);
    }
    this.write(Buffer.from(pass, 'utf8').toString('base64'));
    resp = await this.readResponse();
    const code = parseInt(resp.slice(0, 3), 10);
    if (code !== 235) {
      throw new Error(`SMTP ${resp.slice(0, 3)} (авторизация): ${resp.split('\n').pop()}`);
    }
  }

  async sendMail(req: MailRequest): Promise<void> {
    await this.command(`MAIL FROM:<${req.smtp.from}>`, [250]);
    await this.command(`RCPT TO:<${req.to}>`, [250, 251]);
    await this.command('DATA', [354]);

    const fromName = req.smtp.fromName
      ? `=?UTF-8?B?${Buffer.from(req.smtp.fromName, 'utf8').toString('base64')}?=`
      : req.smtp.from;
    const subject = `=?UTF-8?B?${Buffer.from(req.subject, 'utf8').toString('base64')}?=`;
    const messageId = `<${Date.now()}.${Math.random().toString(36).slice(2)}@itinfo-niiuro>`;

    const headers = [
      `From: ${fromName} <${req.smtp.from}>`,
      `To: <${req.to}>`,
      `Subject: ${subject}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: ${messageId}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
    ].join('\r\n');

    const body = Buffer.from(req.text, 'utf8')
      .toString('base64')
      .replace(/(.{76})/g, '$1\r\n')
      .replace(/\r\n$/, '');

    this.write(`${headers}\r\n${body}\r\n.\r\n`);
    const resp = await this.readResponse();
    const code = parseInt(resp.slice(0, 3), 10);
    if (code !== 250) {
      throw new Error(`SMTP ${resp.slice(0, 3)} (команда «DATA»): ${resp.split('\n').pop()}`);
    }
  }

  async quit(): Promise<void> {
    try {
      this.write('QUIT');
      await this.readResponse();
    } catch {
      /* сервер мог закрыть соединение — это не ошибка отправки */
    }
  }

  close() {
    this.detach();
    this.sock.destroy();
  }
}

/** Подключается к SMTP-серверу с учётом режима шифрования. */
async function openConnection(settings: SmtpSettings): Promise<SmtpConnection> {
  const host = settings.host.trim();
  const port = Number(settings.port) || 587;
  if (!host) throw new Error('Не указан SMTP-сервер');

  let sock: net.Socket | tls.TLSSocket;
  if (settings.secure === 'tls') {
    sock = tls.connect({
      host,
      port,
      servername: host,
      rejectUnauthorized: false,
    });
  } else {
    sock = net.connect({ host, port });
  }

  const conn = new SmtpConnection(sock);
  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => reject(err);
    if (settings.secure === 'tls') {
      sock.once('secureConnect', () => resolve());
    } else {
      sock.once('connect', () => resolve());
    }
    sock.once('error', onError);
  });
  await conn.connect();
  return conn;
}

/** Отправляет письмо через SMTP. Бросает исключение с описанием ошибки. */
export async function sendMail(req: MailRequest): Promise<{ ok: true }> {
  const settings = req.smtp;
  if (!settings || !settings.host || !settings.from) {
    throw new Error('SMTP не настроен: укажите сервер и адрес отправителя');
  }
  if (!req.to || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(req.to.trim())) {
    throw new Error('Некорректный адрес получателя');
  }

  const conn = await openConnection(settings);
  try {
    await conn.hello();
    if (settings.secure === 'starttls') {
      await conn.upgradeToTls(settings.host.trim());
      await conn.hello();
    }
    if (settings.user) {
      await conn.auth(settings.user, settings.pass);
    }
    await conn.sendMail({
      ...req,
      to: req.to.trim(),
      smtp: { ...settings, from: settings.from.trim() },
    });
    await conn.quit();
    return { ok: true };
  } finally {
    conn.close();
  }
}
