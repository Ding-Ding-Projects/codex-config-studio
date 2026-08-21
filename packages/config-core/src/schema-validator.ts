import type { ErrorObject, ValidateFunction } from 'ajv';
import schema from '../../../schema/config.schema.json';
import type { ValidationIssue } from '@codex-config-studio/contracts';
import standaloneValidator from './generated/config-validator';

const validate = standaloneValidator as ValidateFunction;

function issueFromAjv(error: ErrorObject, index: number): ValidationIssue {
  const path = error.instancePath
    .split('/')
    .filter(Boolean)
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'))
    .join('.');
  return {
    id: `schema-${index}-${error.keyword}`,
    path,
    severity: 'error',
    code: `schema.${error.keyword}`,
    message: error.message ? `${path || 'configuration'} ${error.message}` : `Schema validation failed at ${path || 'configuration'}.`,
    recoveryAction: 'Review the typed control and the field explanation.',
  };
}

export function validateConfig(value: unknown): ValidationIssue[] {
  const valid = validate(value);
  if (valid) return [];
  return (validate.errors ?? []).map(issueFromAjv);
}

export function officialSchema(): object {
  return schema;
}
