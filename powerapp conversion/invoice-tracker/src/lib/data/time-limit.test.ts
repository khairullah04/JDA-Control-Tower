import { describe, expect, it } from "vitest";
import { DatabaseUnavailable, withTimeLimit } from "./time-limit";

describe("time limit on database reads", () => {
  it("passes an answer through", async () => {
    await expect(withTimeLimit(Promise.resolve(3), 50)).resolves.toBe(3);
  });
  it("gives up on a read that never answers, with an error the page can explain", async () => {
    await expect(withTimeLimit(new Promise(() => {}), 20)).rejects.toBeInstanceOf(DatabaseUnavailable);
  });
});
