export interface DesktopWebDavRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

declare global {
  interface Window {
    healthfoodDesktop?: {
      webdavRequest(payload: DesktopWebDavRequest): Promise<{
        status: number;
        headers: Record<string, string>;
        body: string;
      }>;
    };
  }
}

export function isDesktopApp(): boolean {
  return typeof window !== "undefined" && Boolean(window.healthfoodDesktop);
}
