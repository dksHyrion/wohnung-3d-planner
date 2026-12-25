import type { CollisionIssue } from '../core/types';
import type { TranslationKey } from './types';

export function formatCollisionIssueMessage(
  issue: CollisionIssue,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
): string {
  if (!issue.messageKey) {
    return issue.message;
  }
  const fullKey = `collisionMessages.${issue.messageKey}` as TranslationKey;
  const translated = t(fullKey, issue.messageParams);
  return translated === fullKey ? issue.message : translated;
}
