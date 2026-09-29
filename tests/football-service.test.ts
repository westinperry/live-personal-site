import { afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ research: vi.fn() }));
vi.mock("../src/lib/server/football/node/research", async (original) => ({
  ...(await original<object>()),
  research: mocks.research,
}));
import { callService } from "../src/lib/server/football/service";
const user = { id: 2, email: null, displayName: null, isAdmin: false };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
it("serves catalog directly from Node without a Python URL, key, or network proxy", async () => {
  vi.stubEnv("FOOTBALL_SERVICE_URL", "");
  vi.stubEnv("FOOTBALL_SERVICE_KEY", "");
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  mocks.research.mockResolvedValue({ coverage: [] });
  expect(await callService("catalog", "GET", "", null, user, null)).toEqual({
    status: 200,
    data: { coverage: [] },
  });
  expect(fetcher).not.toHaveBeenCalled();
});
it("rejects unknown endpoints and checks admin import authorization inside the backend", async () => {
  await expect(
    callService("../private", "GET", "", null, user, null),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    callService("sync", "POST", "", {}, user, null),
  ).rejects.toMatchObject({ status: 403 });
});
it("does not expose raw database errors or credentials", async () => {
  mocks.research.mockRejectedValue(
    Object.assign(new Error("mysql password=private"), {
      code: "ER_ACCESS_DENIED_ERROR",
    }),
  );
  await expect(
    callService("catalog", "GET", "", null, user, null),
  ).rejects.toMatchObject({
    status: 503,
    body: {
      message: "Football data could not be loaded. Please try again shortly.",
    },
  });
});
