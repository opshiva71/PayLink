// Minimal Bun typings for the backend and its tests (avoids pulling global Bun types into the browser build).
declare const Bun: {
  serve(options: {
    port: number
    fetch: (request: Request, server: { requestIP(request: Request): { address: string } | null }) => Response | Promise<Response>
  }): { stop(): void; port: number }
  file(path: string): Blob
}

declare module 'bun' {
  interface SQLInstance {
    // tagged-template query
    (strings: TemplateStringsArray, ...values: unknown[]): Promise<Record<string, unknown>[]>
    close(): Promise<void>
  }
  const SQL: new (url: string) => SQLInstance
}

interface ImportMeta {
  main: boolean
  dir: string
}

declare module 'bun:test' {
  interface Matchers {
    toBe(expected: unknown): void
    toEqual(expected: unknown): void
    toBeTruthy(): void
    toBeFalsy(): void
    toBeGreaterThan(expected: number | bigint): void
    toContain(expected: unknown): void
    toThrow(expected?: string | RegExp): void
    not: Matchers
    rejects: { toThrow(expected?: string | RegExp): Promise<void> }
  }
  export function describe(name: string, fn: () => void): void
  export function test(name: string, fn: () => void | Promise<void>, timeoutMs?: number): void
  export function beforeAll(fn: () => void | Promise<void>, timeoutMs?: number): void
  export function afterAll(fn: () => void | Promise<void>): void
  export function expect(value: unknown): Matchers
}
