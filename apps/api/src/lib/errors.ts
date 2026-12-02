export class HttpError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
  }
}
export const badRequest = (code: string, m: string) => new HttpError(400, code, m);
export const forbidden = (m = 'You cannot do that on this job') => new HttpError(403, 'forbidden', m);
export const notFound = (m = 'Not found') => new HttpError(404, 'not_found', m);
export const conflict = (code: string, m: string) => new HttpError(409, code, m);
export const tooMany = (m: string) => new HttpError(429, 'rate_limited', m);
