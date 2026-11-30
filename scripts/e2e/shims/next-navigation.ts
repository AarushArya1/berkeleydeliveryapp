export function redirect(to: string): never {
  throw new Error(`redirect(${to})`);
}
export function notFound(): never {
  throw new Error("notFound()");
}
