// Tests for the Redacted web engine (docs/redacted/play/game.js).
// Run: node --test tests/
// Mirrors the cases in the iOS app's GameStateTests.swift.
import test from "node:test";
import assert from "node:assert/strict";
import { Game, parse, revealCost, revealableCount } from "../docs/redacted/play/game.js";

const puzzle = (template, extra = {}) => ({
  id: "p1", category: "TEST", hint: "A test", template, ...extra,
});

test("parse splits text and bracketed words, hyphens shown from the start", () => {
  const { segments, words } = parse("The [quick] fox and [x-ray] [Don't].");
  assert.deepEqual(words.map((w) => w.word), ["quick", "x-ray", "don't"]);
  assert.deepEqual([...words[1].revealed], [1]);
  assert.equal(words[2].revealed.size, 0);
  assert.equal(segments[0].text, "The ");
  assert.equal(segments.at(-1).text, ".");
});

test("max score is 1000 + 100 per word", () => {
  const g = new Game(puzzle("[a] [b] [c]"));
  assert.equal(g.maxScore, 1300);
  assert.equal(g.score, 1000);
});

test("reveal pricing by quarter of the word", () => {
  assert.deepEqual([0, 1, 2, 3].map((n) => revealCost(n, 4)), [5, 10, 20, 25]);
  assert.deepEqual([...Array(12).keys()].map((n) => revealCost(n, 12)),
    [5, 5, 5, 10, 10, 10, 20, 20, 20, 25, 25, 25]);
  assert.equal(revealableCount("x-ray"), 4);
});

test("typing fills open slots only and clamps to their count", () => {
  const g = new Game(puzzle("The [zebra] runs."));
  g.select(0);
  g.words[0].revealed = new Set([1, 2, 3]);
  g.updateInput("Z");
  assert.equal(g.words[0].input, "z");
  g.updateInput("zab");
  assert.equal(g.words[0].input, "za");
  assert.equal(g.assembled(0), "zebra");
});

test("clean solve earns the bonus and ends the game", () => {
  const g = new Game(puzzle("A [cat]."));
  g.select(0);
  g.updateInput("cat");
  assert.equal(g.guess(), "bonus");
  assert.equal(g.score, 1100);
  assert.ok(g.gameOver);
  assert.equal(g.shareEmoji(0), "🟩");
});

test("wrong guess costs once; repeats and typos are free", () => {
  const g = new Game(puzzle("A [cat] and a [dog]."));
  g.select(0);
  g.updateInput("cot");
  assert.equal(g.guess(() => true), "wrong");
  assert.equal(g.score, 975);
  g.updateInput("cot");
  assert.equal(g.guess(() => true), "alreadyGuessed");
  assert.equal(g.score, 975);
  g.updateInput("cqt");
  assert.equal(g.guess(() => false), "notAWord");
  assert.equal(g.words[0].input, "cqt", "keeps letters so a typo can be fixed");
  assert.equal(g.score, 975);
});

test("solving moves to the next unsolved word, wrapping around", () => {
  const g = new Game(puzzle("[a] [bb] [cc]"));
  g.select(1);
  g.updateInput("bb");
  g.guess();
  assert.equal(g.selectedId, 2);
  g.updateInput("cc");
  g.guess();
  assert.equal(g.selectedId, 0);
});

test("revealing every letter solves the word without bonus", () => {
  const seq = [0.9, 0.1, 0.5];
  const g = new Game(puzzle("[cat] [dog]"), () => seq.shift() ?? 0);
  g.select(0);
  const costs = [g.reveal().cost, g.reveal().cost, g.reveal().cost];
  assert.deepEqual(costs, [5, 10, 20]);
  assert.ok(g.words[0].solved);
  assert.equal(g.score, 965);
  assert.equal(g.selectedId, 1);
  assert.equal(g.shareEmoji(0), "🟥");
});

test("save and restore keeps progress", () => {
  const p = puzzle("[cat] [dog]");
  const g = new Game(p, () => 0);
  g.select(0);
  g.reveal();
  g.select(1);
  g.updateInput("dig");
  g.guess();
  const saved = JSON.parse(JSON.stringify(g.toSaved(123)));
  const r = Game.fromSaved(p, saved);
  assert.equal(r.score, g.score);
  assert.deepEqual([...r.words[0].revealed], [0]);
  assert.ok(r.words[1].wrongGuesses.has("dig"));
  assert.equal(r.gameOver, false);
});

test("share text matches the app", () => {
  const g = new Game(puzzle("[cat]", { category: "MUSIC", hint: "Bells" }));
  g.select(0);
  g.updateInput("cat");
  g.guess();
  assert.equal(g.shareText(), "RE▓▓▓TED · MUSIC\nBells\n\n🟩\n\nScore: 1100/1100");
});
