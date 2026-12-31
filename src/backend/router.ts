import { AppError } from './errors.ts';

/** The few parts of a web server's router that the rules in routes/ need, running in the browser. */
export interface Request<P = Record<string, string>> {
  params: P;
  body: any;
}
export interface Response {
  status(code: number): Response;
  json(value: unknown): void;
}
type Handler = (req: Request<any>, res: Response) => unknown;
type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export class Routes {
  private readonly list: { method: Method; pattern: RegExp; handler: Handler }[] = [];

  private add(method: Method, path: string, handler: Handler): void {
    const pattern = new RegExp(`^${path.replace(/\/$/, '').replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`);
    this.list.push({ method, pattern, handler });
  }
  get = (path: string, handler: Handler) => this.add('GET', path, handler);
  post = (path: string, handler: Handler) => this.add('POST', path, handler);
  patch = (path: string, handler: Handler) => this.add('PATCH', path, handler);
  put = (path: string, handler: Handler) => this.add('PUT', path, handler);
  delete = (path: string, handler: Handler) => this.add('DELETE', path, handler);

  /** Answers with what the matching handler passes to res.json(). */
  async handle(method: string, path: string, body: unknown): Promise<unknown> {
    for (const route of this.list) {
      const match = route.method === method ? route.pattern.exec(path) : null;
      if (!match) continue;
      let answer: unknown;
      const res: Response = { status: () => res, json: (value) => void (answer = value) };
      await route.handler({ params: { ...match.groups }, body }, res);
      return answer;
    }
    throw new AppError(404, 'not_found', 'There is nothing at that address.');
  }
}
export const Router = () => new Routes();
