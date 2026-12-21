// Neon's SDK throws every non-OK answer of the auth service instead of returning it as
// `{ error }`, which is what Better Auth documents and what the screens read. The thrown error
// replaces the original code with its own and keeps the service's answer in `.error`.
type ServiceError = { code?: string; message?: string; status: number };

/** The service's own answer carried by an error thrown by the SDK; null for anything else (network, abort). */
export function serviceError(error: unknown): ServiceError | null {
  const answer = (error as { error?: unknown } | null | undefined)?.error;
  return typeof answer === 'object' && answer !== null && typeof (answer as ServiceError).status === 'number'
    ? answer as ServiceError : null;
}

/** The same client, whose calls resolve with `{ data: null, error }` when the service refuses a request. */
export function returningErrors<T extends object>(client: T): T {
  return new Proxy(client, {
    get(target, key) {
      const value = Reflect.get(target, key);
      return typeof value === 'function' || (typeof value === 'object' && value !== null) ? returningErrors(value) : value;
    },
    apply(target, self, args) {
      const result = Reflect.apply(target as unknown as (...args: unknown[]) => unknown, self, args);
      if (!(result instanceof Promise)) return result;
      return result.catch(error => {
        const refused = serviceError(error);
        if (!refused) throw error;
        return { data: null, error: refused };
      });
    },
  });
}
