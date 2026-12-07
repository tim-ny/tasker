import { describe, expect, it } from "vitest";
import { RankExhaustedError, padRank, rankAtEnd, rankBetween } from "./rank";

describe("padRank", () => {
  it("zero-pads to fixed width so lexicographic order equals numeric order", () => {
    expect(padRank(1)).toBe("000000001");
    expect(padRank(42)).toBe("000000042");
    expect(padRank(999_999_999)).toBe("999999999");
    expect(padRank(1) < padRank(2)).toBe(true);
    expect(padRank(999) < padRank(1000)).toBe(true);
  });

  it("rejects invalid values", () => {
    expect(() => padRank(-1)).toThrow();
    expect(() => padRank(1.5)).toThrow();
    expect(() => padRank(10 ** 9)).toThrow();
  });
});

describe("rankAtEnd", () => {
  it("starts at 1 for an empty scope", () => {
    expect(rankAtEnd(null)).toBe("000000001");
  });

  it("appends after the previous rank", () => {
    expect(rankAtEnd("000000007")).toBe("000000008");
  });

  it("produces ascending sequences", () => {
    let rank: string | null = null;
    const ranks: string[] = [];
    for (let i = 0; i < 100; i++) {
      rank = rankAtEnd(rank);
      ranks.push(rank);
    }
    const sorted = [...ranks].sort();
    expect(ranks).toEqual(sorted);
    expect(new Set(ranks).size).toBe(100);
  });
});

describe("rankBetween", () => {
  it("handles open ends", () => {
    expect(rankBetween(null, null)).toBe("000000001");
    expect(rankBetween("000000010", null)).toBe("000000011");
    expect(rankBetween(null, "000000010")).toBe("000000005");
  });

  it("returns a midpoint that sorts strictly between its neighbors", () => {
    const mid = rankBetween("000000010", "000000020");
    expect(mid > "000000010" && mid < "000000020").toBe(true);
    expect(mid).toBe("000000015");
  });

  it("keeps working through repeated halving", () => {
    const before = padRank(0);
    let after = padRank(1000);
    // Halving from one side: ~9 steps before the gap reaches adjacency
    for (let i = 0; i < 9; i++) {
      const mid = rankBetween(before, after);
      expect(mid > before && mid < after).toBe(true);
      after = mid;
    }
  });

  it("throws RankExhaustedError when the gap is adjacent", () => {
    expect(() => rankBetween("000000001", "000000002")).toThrow(RankExhaustedError);
    expect(() => rankBetween(null, "000000001")).toThrow(RankExhaustedError);
  });

  it("rejects reversed neighbors", () => {
    expect(() => rankBetween("000000020", "000000010")).toThrow("Rank order violated");
  });
});
