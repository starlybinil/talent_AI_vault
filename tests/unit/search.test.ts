import { describe, expect, it } from "vitest";
import { searchFilters, searchWords } from "@/lib/search";

describe("applicant search", () => {
  it("splits a full name into words", () => {
    expect(searchWords("  Ana   Rivera ")).toEqual(["Ana", "Rivera"]);
    expect(searchWords("Rivera, Ana")).toEqual(["Rivera", "Ana"]);
    expect(searchWords("José O'Brien-Smith")).toEqual(["José", "O", "Brien-Smith"]);
  });

  it("keeps emails whole and ignores blank searches", () => {
    expect(searchWords("ana.rivera@asu.edu")).toEqual(["ana.rivera@asu.edu"]);
    for (const blank of [undefined, "", "   ", "(),%"]) expect(searchFilters(blank, ["first_name"])).toEqual([]);
  });

  it("builds one filter per word across every column", () => {
    expect(searchFilters("Ana Rivera", ["first_name", "last_name"])).toEqual([
      "first_name.ilike.%Ana%,last_name.ilike.%Ana%",
      "first_name.ilike.%Rivera%,last_name.ilike.%Rivera%",
    ]);
  });
});
