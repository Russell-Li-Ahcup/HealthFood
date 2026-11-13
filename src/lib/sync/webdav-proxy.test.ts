import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.resetModules();
  vi.doUnmock("@/lib/desktop");
});

describe("usesWebDavProxy", () => {
  it("uses Next proxy in the browser so WebDAV is not blocked by CORS", async () => {
    vi.doMock("@/lib/desktop", () => ({ isDesktopApp: () => false }));
    const { usesWebDavProxy } = await import("./webdav");
    expect(usesWebDavProxy()).toBe(true);
  });

  it("skips Next proxy in the desktop app so Electron native network is used", async () => {
    vi.doMock("@/lib/desktop", () => ({ isDesktopApp: () => true }));
    const { usesWebDavProxy } = await import("./webdav");
    expect(usesWebDavProxy()).toBe(false);
  });
});
