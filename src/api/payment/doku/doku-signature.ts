import { createHash, createHmac, timingSafeEqual } from 'crypto';

// DOKU's non-SNAP signature: HMAC-SHA256, base64, keyed by the Secret Key.
// https://developers.doku.com/get-started-with-doku-api/signature-component/non-snap

export interface SignedRequest {
  clientId: string;
  requestId: string;
  timestamp: string;
  // The path only: DOKU's for our requests, ours for its notifications.
  target: string;
  // The exact bytes sent; absent for GET, which has no digest.
  body?: string | Buffer;
}

export function dokuSignature(
  request: SignedRequest,
  secretKey: string,
): string {
  const lines = [
    `Client-Id:${request.clientId}`,
    `Request-Id:${request.requestId}`,
    `Request-Timestamp:${request.timestamp}`,
    `Request-Target:${request.target}`,
  ];
  if (request.body !== undefined) {
    const digest = createHash('sha256').update(request.body).digest('base64');
    lines.push(`Digest:${digest}`);
  }
  const hmac = createHmac('sha256', secretKey)
    .update(lines.join('\n'), 'utf8')
    .digest('base64');
  return `HMACSHA256=${hmac}`;
}

export function isValidDokuSignature(
  request: SignedRequest,
  signature: string,
  secretKey: string,
): boolean {
  const expected = Buffer.from(dokuSignature(request, secretKey), 'utf8');
  const received = Buffer.from(signature, 'utf8');
  return (
    expected.length === received.length && timingSafeEqual(expected, received)
  );
}
