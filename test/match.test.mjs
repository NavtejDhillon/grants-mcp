import test from "node:test";
import assert from "node:assert/strict";
import { fold, queryWords, rankByQuery, matchesPurpose } from "../dist/lib/match.js";

const FUNDERS = [
  { name: "Trust Tairāwhiti", description: "The regional community trust for Tairāwhiti (Gisborne region). Grants for community initiatives and facilities." },
  { name: "Tairawhiti Cultural Development Trust", description: "Supports arts and culture." },
  { name: "Whaikaha - Community Capability Development Grants", parent_org: "Whaikaha - Ministry of Disabled People", description: "Helps the disability community build skills, knowledge and leadership. Led by Deaf and disabled people." },
  { name: "Sport Waikato", description: "Supports youth sport and active recreation in Hamilton and the Waikato." },
  { name: "Hamilton City Council - Community Partnership Agreements", parent_org: "Hamilton City Council", description: "Three-year funding for community spaces and services." },
  { name: "Creative Partnerships Fund", description: "Backs partnership projects between businesses and charities." },
  { name: "Youth Arts Trust", description: "Small grants for rangatahi arts projects." },
  { name: "Hamilton Youth Fund", description: "Supports young people." },
];
const names = (r) => r.rows.map((f) => f.name);

test("fold removes macrons, case and punctuation", () => {
  assert.equal(fold("Trust Tairāwhiti"), "trust tairawhiti");
  assert.equal(fold("Ngāi Tahu: Whānau/Hapū"), "ngai tahu whanau hapu");
  assert.equal(fold(null), "");
});

test("a query without macrons finds a name with them, and the reverse", () => {
  assert.deepEqual(names(rankByQuery(FUNDERS, "Tairawhiti")).sort(), ["Tairawhiti Cultural Development Trust", "Trust Tairāwhiti"]);
  assert.deepEqual(names(rankByQuery(FUNDERS, "tairāwhiti")).sort(), ["Tairawhiti Cultural Development Trust", "Trust Tairāwhiti"]);
  assert.equal(names(rankByQuery(FUNDERS, "Trust Tairawhiti"))[0], "Trust Tairāwhiti");
});

test("words match in any order across name and description", () => {
  const r = rankByQuery(FUNDERS, "leadership disabled people");
  assert.deepEqual(names(r), ["Whaikaha - Community Capability Development Grants"]);
  assert.equal(r.matchedWords, r.totalWords);
});

test("when a funder has every word, partial matches are left out", () => {
  const r = rankByQuery(FUNDERS, "youth sport");
  assert.deepEqual(names(r), ["Sport Waikato"]);
});

test("when no funder has every word, the closest are returned, best first", () => {
  const r = rankByQuery(FUNDERS, "youth sport equipment Hamilton");
  assert.deepEqual(names(r), ["Sport Waikato", "Hamilton Youth Fund"]);
  assert.equal(r.matchedWords, 3);
  assert.equal(r.totalWords, 4);
});

test("rows with under half the words are left out unless nothing is closer", () => {
  assert.deepEqual(names(rankByQuery(FUNDERS, "youth sport equipment submarine volcano")), ["Sport Waikato"]);
  assert.deepEqual(names(rankByQuery(FUNDERS, "rangatahi submarine volcano glacier")), ["Youth Arts Trust"]);
});

test("nothing matching returns no rows", () => {
  const r = rankByQuery(FUNDERS, "submarine");
  assert.deepEqual(r.rows, []);
  assert.equal(r.totalWords, 1);
});

test("a name match ranks above a description match", () => {
  const r = rankByQuery(FUNDERS, "Hamilton");
  assert.deepEqual(names(r), ["Hamilton City Council - Community Partnership Agreements", "Hamilton Youth Fund", "Sport Waikato"]);
});

test("words match from the start of a word, and plurals are forgiven", () => {
  assert.deepEqual(names(rankByQuery(FUNDERS, "art")).sort(), ["Tairawhiti Cultural Development Trust", "Youth Arts Trust"]);
  assert.deepEqual(names(rankByQuery(FUNDERS, "sports")), ["Sport Waikato"]);
  assert.deepEqual(names(rankByQuery(FUNDERS, "partnerships")).sort(), ["Creative Partnerships Fund", "Hamilton City Council - Community Partnership Agreements"]);
});

test("filler words are ignored unless they are the whole query", () => {
  assert.deepEqual(queryWords("grants for the arts in New Zealand"), ["art"]);
  assert.deepEqual(queryWords("funding"), ["funding"]);
  assert.deepEqual(queryWords("  ,. "), []);
  assert.equal(rankByQuery(FUNDERS, "").rows.length, FUNDERS.length);
});

test("purpose matches priorities, purpose tags and description without macrons", () => {
  assert.equal(matchesPurpose({ funder_priorities: "Māori development and rangatahi" }, "maori"), true);
  assert.equal(matchesPurpose({ eligible_purposes: ["arts_culture", "youth"] }, "arts culture"), true);
  assert.equal(matchesPurpose({ description: "Supports marae restoration." }, "Marae"), true);
  assert.equal(matchesPurpose({ description: "Supports sport." }, "environment"), false);
  assert.equal(matchesPurpose({ description: "anything" }, " "), true);
});
