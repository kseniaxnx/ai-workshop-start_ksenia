import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openGitHub, parseGitHubUrl, type Fetch } from './core/github.ts';
import { scan } from './core/scan.ts';

const PAGE = readFileSync(new URL('./web/index.html', import.meta.url));
const MAX_REQUEST_SIZE = 16 * 1024;

export type WebOptions = {
  fetch?: Fetch;
  token?: string;
};

export function createWebServer(options: WebOptions = {}): Server {
  const live = options.fetch ?? ((url, init) => fetch(url, init));
  const token = options.token ?? process.env.GITHUB_TOKEN;

  return createServer((request, response) => {
    void handleRequest(request, response, live, token);
  });
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  fetcher: Fetch,
  token: string | undefined,
) {
  try {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (request.method === 'GET' && pathname === '/') {
      send(response, 200, 'text/html; charset=utf-8', PAGE);
      return;
    }
    if (request.method === 'POST' && pathname === '/api/scan') {
      const input = repositoryInput(await readRequest(request));
      const result = await scan(await openGitHub(input, { fetch: fetcher, token }));
      sendJson(response, 200, result);
      return;
    }
    sendJson(response, 404, { error: 'Not found.' });
  } catch (error) {
    const status = error instanceof RequestError ? error.status : 502;
    const message = error instanceof Error ? error.message : String(error);
    sendJson(response, status, { error: message });
  }
}

async function readRequest(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.from(chunk);
    size += buffer.byteLength;
    if (size > MAX_REQUEST_SIZE) throw new RequestError(413, 'Request body is too large.');
    chunks.push(buffer);
  }

  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'Request body must be valid JSON.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RequestError(400, 'Request body must be a JSON object with a repository field.');
  }
  return value;
}

function repositoryInput(value: unknown): string {
  const repository = (value as { repository?: unknown }).repository;
  if (typeof repository !== 'string' || !repository.trim()) {
    throw new RequestError(400, 'Enter a GitHub repository as owner/repo or a GitHub URL.');
  }
  const input = repository.trim();
  const normalized = /^[\w.-]+\/[\w.-]+$/.test(input) ? `github.com/${input}` : input;
  if (!parseGitHubUrl(normalized)) {
    throw new RequestError(400, 'Enter a GitHub repository as owner/repo or a GitHub URL.');
  }
  return normalized;
}

function sendJson(response: ServerResponse, status: number, value: unknown) {
  send(response, status, 'application/json; charset=utf-8', JSON.stringify(value));
}

function send(response: ServerResponse, status: number, contentType: string, body: string | Buffer) {
  response.writeHead(status, {
    'content-type': contentType,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(body);
}

class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('PORT must be a number between 0 and 65535.');
    process.exitCode = 1;
  } else {
    const server = createWebServer();
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const listeningPort = address && typeof address !== 'string' ? address.port : port;
      console.log(`Skill Atlas is available at http://127.0.0.1:${listeningPort}`);
    });
  }
}