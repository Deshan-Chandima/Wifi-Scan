import http from 'node:http';
import https from 'node:https';

export interface HttpRequestOptions {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  tlsVerify?: boolean;
}

export interface HttpResponse<T = unknown> {
  status: number;
  headers: http.IncomingHttpHeaders;
  rawBody: string;
  data: T | null;
  cookies: string[];
}

export function httpRequest<T = unknown>(opts: HttpRequestOptions): Promise<HttpResponse<T>> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(opts.url);
    } catch {
      reject(new Error(`Invalid URL: ${opts.url}`));
      return;
    }

    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;
    const payload =
      opts.body === undefined
        ? undefined
        : typeof opts.body === 'string'
          ? opts.body
          : JSON.stringify(opts.body);

    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(payload !== undefined && typeof opts.body !== 'string'
        ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(payload)) }
        : payload !== undefined
          ? { 'Content-Length': String(Buffer.byteLength(payload)) }
          : {}),
      ...(opts.headers ?? {}),
    };

    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: opts.method ?? 'GET',
        headers,
        timeout: opts.timeoutMs ?? 6000,
        rejectUnauthorized: opts.tlsVerify !== false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const rawBody = Buffer.concat(chunks).toString('utf8');
          let data: T | null = null;
          try {
            data = rawBody ? (JSON.parse(rawBody) as T) : null;
          } catch {
            data = null;
          }
          const rawCookies = res.headers['set-cookie'] ?? [];
          const cookies = rawCookies.map((c) => c.split(';')[0]).filter(Boolean);
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            rawBody,
            data,
            cookies,
          });
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out after ${opts.timeoutMs ?? 6000}ms`));
    });
    req.on('error', reject);

    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
}

export function buildBaseUrl(host: string, port: number, useHttps = true, basePath = ''): string {
  const cleanHost = host.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const proto = useHttps ? 'https' : 'http';
  const cleanPath = basePath ? `/${basePath.replace(/^\/+|\/+$/g, '')}` : '';
  return `${proto}://${cleanHost}:${port}${cleanPath}`;
}
