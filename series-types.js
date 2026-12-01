"use strict";

const seriesTypes = new Map([["none", "なし"], ["ranked", "ランクマッチ"]]);
const normalizeSeriesType = (type) => seriesTypes.has(type) ? type : "none";
const isRankedSeries = (series) => series?.type === "ranked";

const rankBands = new Map([
  ["rookie", "ルーキー"], ["bronze", "ブロンズ"], ["silver", "シルバー"],
  ["gold", "ゴールド"], ["platinum", "プラチナ"], ["diamond", "ダイヤモンド"], ["master", "マスター"],
]);
const seriesRanks = [...rankBands].flatMap(([band, name]) =>
  [5, 4, 3, 2, 1].map((tier) => ({ id: band + "-" + tier, label: name + tier, band })));
const ranksById = new Map(seriesRanks.map((rank) => [rank.id, rank]));

function rankOptions() {
  return [...seriesRanks].reverse().map(({ id, label }) => new Option(label, id));
}

function latestRank(records) {
  let latest;
  for (const match of records) {
    if (ranksById.has(match.rank) && (!latest || match.timestamp >= latest.timestamp)) latest = match;
  }
  return latest?.rank ?? seriesRanks[0].id;
}
