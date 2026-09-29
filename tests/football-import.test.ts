import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  state: vi.fn(),
  nfl: vi.fn(),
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
vi.mock("../src/lib/server/football/node/providers", () => ({ sleeper: { state: mocks.nfl } }));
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
  mocks.nfl.mockResolvedValue({ season: "2025" });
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

it("queues all missing complete seasons newest first with full play-by-play", async () => {
  mocks.state.mockResolvedValue({ status: "idle" });
  mocks.db.query.mockImplementation(async (sql: string) => [
    sql.includes("SELECT season") ? [{ season: 2024 }, { season: 2022 }] : [{ acquired: 1 }],
  ]);
  const result = await syncStep({ mode: "all", reset: true });
  expect(result).toMatchObject({ mode: "all", year: 2025, total: 25, position: 1, include_plays: true });
  expect(result.remaining).toEqual([2023, ...Array.from({ length: 23 }, (_, i) => 2021 - i)]);
  expect(mocks.db.query).toHaveBeenCalledWith(expect.stringContaining("replay_generation=generation"));
  expect(mocks.saveState).toHaveBeenCalledWith(mocks.db, result);
});
it("selects the latest provider season instead of a supplied calendar year", async () => {
  const result = await syncStep({ mode: "latest", year: 2026, reset: true, include_plays: false });
  expect(result).toMatchObject({ year: 2025, include_plays: true, mode: "single" });
});
it("advances a completed bulk season and safely handles a lost transition response", async () => {
  const completed = { ...job, status: "completed", mode: "all", include_plays: true, remaining: [2024, 2023], total: 3, position: 1 };
  mocks.state.mockResolvedValue(completed);
  const next = await syncStep({ job_id: job.job_id, step: job.step });
  expect(next).toMatchObject({ year: 2024, remaining: [2023], status: "paused", step: 0, position: 2 });
  expect(next.job_id).not.toBe(job.job_id);
  mocks.state.mockResolvedValue(next);
  mocks.saveState.mockClear();
  expect(await syncStep({ job_id: job.job_id, step: job.step })).toEqual(next);
  expect(mocks.saveState).not.toHaveBeenCalled();
});
it("resumes the saved bulk queue when Import all seasons is clicked again", async () => {
  const existing = { ...job, mode: "all", remaining: [2024], status: "failed" };
  mocks.state.mockResolvedValue(existing);
  expect(await syncStep({ mode: "all", reset: true })).toEqual(existing);
  expect(mocks.cleanup).not.toHaveBeenCalled();
  expect(mocks.nfl).not.toHaveBeenCalled();
});
it("reports an already complete archive without downloading it again", async () => {
  mocks.state.mockResolvedValue({ status: "idle" });
  mocks.db.query.mockImplementation(async (sql: string) => [
    sql.includes("SELECT season") ? Array.from({ length: 27 }, (_, i) => ({ season: 1999 + i })) : [{ acquired: 1 }],
  ]);
  expect(await syncStep({ mode: "all", reset: true })).toMatchObject({ total: 0, remaining: [], status: "completed" });
});
it("leaves a failed bulk step and its remaining queue available for resume", async () => {
  mocks.state.mockImplementation(async () => ({ ...job, mode: "all", remaining: [2024], total: 2, position: 1 }));
  mocks.db.commit.mockRejectedValue(new Error("connection failed"));
  expect(await syncStep({ job_id: job.job_id, step: job.step })).toMatchObject({ status: "failed", step: 8, remaining: [2024], position: 1 });
});
