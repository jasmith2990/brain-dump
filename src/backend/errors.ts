/** An error whose message is safe and useful to show in the app. */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

export const notFound = (what: string) => new AppError(404, 'not_found', `That ${what} no longer exists.`);
export const badRequest = (message: string) => new AppError(400, 'bad_request', message);
