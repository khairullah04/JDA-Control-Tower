import { describe, expect, it } from "vitest";
import { parseEmails } from "./rules";

describe("role lists", () => {
  it("an email list is read case-insensitively, blanks ignored", () => {
    expect(parseEmails(" Kai@JDA.app, ,admin@x.com ")).toEqual(["kai@jda.app", "admin@x.com"]);
  });
});
