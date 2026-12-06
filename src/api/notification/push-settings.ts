import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ServiceAccount } from 'firebase-admin/app';

export const PUSH_SERVICE_ACCOUNT_JSON_VAR = 'FIREBASE_SERVICE_ACCOUNT_JSON';
export const PUSH_CREDENTIAL_VARS = [
  'FIREBASE_PROJECT_ID',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
] as const;

interface RawServiceAccountJson {
  project_id?: unknown;
  client_email?: unknown;
  private_key?: unknown;
}

/**
 * Firebase Cloud Messaging settings loaded from the environment. Accepts either
 * FIREBASE_SERVICE_ACCOUNT_JSON or the trio FIREBASE_PROJECT_ID,
 * FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY. Never exposes values in
 * error or warning messages.
 */
@Injectable()
export class PushSettings {
  constructor(private readonly config: ConfigService) {}

  /** Names of missing or invalid configuration variables (never values). */
  missing(): string[] {
    const rawJson = this.value(PUSH_SERVICE_ACCOUNT_JSON_VAR);
    if (rawJson) {
      return this.parseJsonCredentials(rawJson)
        ? []
        : [PUSH_SERVICE_ACCOUNT_JSON_VAR];
    }
    return PUSH_CREDENTIAL_VARS.filter((name) => !this.value(name));
  }

  /** Returns normalized Firebase ServiceAccount credentials, or null when unset/invalid. */
  serviceAccount(): ServiceAccount | null {
    const rawJson = this.value(PUSH_SERVICE_ACCOUNT_JSON_VAR);
    if (rawJson) {
      return this.parseJsonCredentials(rawJson);
    }

    const projectId = this.value('FIREBASE_PROJECT_ID');
    const clientEmail = this.value('FIREBASE_CLIENT_EMAIL');
    const privateKey = normalizePrivateKey(this.value('FIREBASE_PRIVATE_KEY'));
    if (!projectId || !clientEmail || !privateKey) {
      return null;
    }

    return { projectId, clientEmail, privateKey };
  }

  private parseJsonCredentials(raw: string): ServiceAccount | null {
    try {
      const parsed = JSON.parse(raw) as RawServiceAccountJson;
      const projectId = nonEmptyString(parsed.project_id);
      const clientEmail = nonEmptyString(parsed.client_email);
      const privateKey = normalizePrivateKey(
        nonEmptyString(parsed.private_key) ?? '',
      );
      if (!projectId || !clientEmail || !privateKey) {
        return null;
      }
      return { projectId, clientEmail, privateKey };
    } catch {
      return null;
    }
  }

  private value(name: string): string {
    return this.config.get<string>(name)?.trim() ?? '';
  }
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalizePrivateKey(value: string): string {
  return value.replace(/\\n/g, '\n').trim();
}
