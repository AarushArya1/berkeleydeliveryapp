export async function cookies(): Promise<never> {
  throw new Error("next/headers cookies() is not available in the e2e script");
}
