export type ModelErrorCode =
  | 'output_truncated'
  | 'no_api_key'
  | 'unknown_provider'
  | 'destination_unconfirmed'
  | 'permission_denied'
  | 'model_timeout'
  | 'model_unreachable'
  | 'model_unauthorized'
  | 'model_rate_limited'
  | 'invalid_model_response'
  | 'model_failed';

export class ModelError extends Error {
  constructor(readonly code: ModelErrorCode) { super(code); }
}
