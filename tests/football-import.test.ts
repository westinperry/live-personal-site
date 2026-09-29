import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  state: vi.fn(),
  saveState: vi.fn(),
  part: vi.fn(),
  savePart: vi.fn(),
  cleanup: vi.fn(),
  db: {
    query: vi.fn(),
    execute: vi.fn(),
    beginTransaction: vi.fn(),
    commit: vi.fn(),
    rollback: vi.fn(),
    release: vi.fn(),
  },
}));
vi.mock("../src/lib/server/db", () => ({
  getPool: () => ({ getConnection: async () => mocks.db }),
}));
vi.mock("../src/lib/server/football/node/store", () => ({
  importState: mocks.state,
  saveState: mocks.saveState,
  part: mocks.part,
  savePart: mocks.savePart,
  cleanup: mocks.cleanup,
  dataset: vi.fn(),
  saveRawChunk: vi.fn(),
}));
vi.mock("../src/lib/server/football/node/providers", () => ({ sleeper: {} }));
import { syncStep } from "../src/lib/server/football/node/importer";
const job = {
  job_id: "00000000-0000-0000-0000-000000000001",
  year: 2025,
  step: 8,
  status: "paused",
  include_plays: false,
  warnings: [],
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.state.mockImplementation(async () => ({ ...job }));
  mocks.cleanup.mockResolvedValue(undefined);
  mocks.db.query.mockResolvedValue([[{ acquired: 1 }]]);
  mocks.part.mockImplementation(async (_db, _year, _generation, name) =>
    name === "schedules"
      ? [
          {
            season: 2025,
            game_id: "2025_01_A_B",
            game_type: "REG",
            week: 1,
            home_team: "A",
            away_team: "B",
          },
        ]
      : [],
  );
});
it("retries the same publication step when commit fails before it is accepted", async () => {
  mocks.db.commit.mockRejectedValue(new Error("connection failed"));
  const result = await syncStep({ job_id: job.job_id, step: 8 });
  expect(result).toMatchObject({ status: "failed", step: 8 });
  expect(mocks.db.rollback).toHaveBeenCalled();
  expect(mocks.db.release).toHaveBeenCalled();
});
it("recognizes a durable checkpoint when the commit response was lost", async () => {
  mocks.db.commit.mockRejectedValue(new Error("response lost"));
  mocks.state
    .mockResolvedValueOnce({ ...job })
    .mockResolvedValueOnce({ ...job, step: 9, status: "completed" });
  const result = await syncStep({ job_id: job.job_id, step: 8 });
  expect(result).toMatchObject({ status: "completed", step: 9 });
  expect(mocks.saveState).toHaveBeenCalledTimes(1);
});
it("does not mark a committed import failed when obsolete-revision cleanup fails", async () => {
  mocks.cleanup.mockRejectedValue(new Error("temporary database failure"));
  expect(await syncStep({ job_id: job.job_id, step: 8 })).toMatchObject({
    status: "completed",
    step: 9,
  });
  expect(mocks.db.rollback).not.toHaveBeenCalled();
});
it("returns a busy response without taking another import step", async () => {
  mocks.db.query.mockResolvedValue([[{ acquired: 0 }]]);
  expect(await syncStep({ job_id: job.job_id, step: 8 })).toMatchObject({
    busy: true,
    step: 8,
  });
  expect(mocks.part).not.toHaveBeenCalled();
});
