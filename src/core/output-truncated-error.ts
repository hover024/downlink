/** The provider reached the configured output token limit before finishing. */
export class OutputTruncatedError extends Error {
  constructor() {
    super('Model reached the output token limit.');
    this.name = 'OutputTruncatedError';
  }
}
