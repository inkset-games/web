// Redacted game engine for the web. A port of the iOS app's GameState.swift
// (inkset-games/core, games/redacted-ios/Redacted/Models/GameState.swift).
// Scoring, reveal pricing, bracket parsing and the share text must match the
// app and tools/seed.py, so change all of them together.
//
// No DOM here: app.js draws it, tests/redacted-play.test.mjs tests it.

export const START_SCORE = 1000;
export const CLEAN_BONUS = 100;
export const WRONG_COST = 25;
// A letter's price depends on how much of its word is already showing: the
// first quarter of a word costs 5 a letter, then 10, 20 and 25.
export const REVEAL_TIERS = [5, 10, 20, 25];

const isLetter = (ch) => /\p{L}/u.test(ch);

export function revealCost(alreadyRevealed, revealable) {
  if (revealable <= 0) return REVEAL_TIERS[REVEAL_TIERS.length - 1];
  const tier = Math.min(REVEAL_TIERS.length - 1,
    Math.floor(alreadyRevealed * REVEAL_TIERS.length / revealable));
  return REVEAL_TIERS[Math.max(0, tier)];
}

/** Letters the player could reveal (hyphens are shown from the start). */
export function revealableCount(word) {
  return [...word].filter((ch) => isLetter(ch) || ch === "'").length;
}

/** Splits a template into text and redacted segments, like GameState.parse. */
export function parse(text) {
  const segments = [];
  const words = [];
  const re = /\[([a-zA-Z'\-]+)\]/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) segments.push({ type: "text", text: text.slice(last, m.index) });
    const word = m[1].toLowerCase();
    const revealed = new Set();
    [...word].forEach((ch, i) => { if (!isLetter(ch) && ch !== "'") revealed.add(i); });
    words.push({
      word, solved: false, revealed, revealCount: 0, wrongCount: 0,
      wrongGuesses: new Set(), input: "",
    });
    segments.push({ type: "word", id: words.length - 1 });
    last = m.index + m[0].length;
  }
  if (last < text.length) segments.push({ type: "text", text: text.slice(last) });
  return { segments, words };
}

export class Game {
  constructor(puzzle, rng = Math.random) {
    this.puzzle = puzzle;
    this.rng = rng;
    this.score = START_SCORE;
    this.selectedId = null;
    this.gameOver = false;
    const { segments, words } = parse(puzzle.template);
    this.segments = segments;
    this.words = words;
  }

  get wordCount() { return this.words.length; }
  get solvedCount() { return this.words.filter((w) => w.solved).length; }
  get maxScore() { return START_SCORE + this.wordCount * CLEAN_BONUS; }

  nextRevealCost(id) {
    const w = this.words[id];
    if (!w) return REVEAL_TIERS[0];
    return revealCost(w.revealCount, revealableCount(w.word));
  }

  revealedFraction(id) {
    const w = this.words[id];
    const n = w ? revealableCount(w.word) : 0;
    return n === 0 ? 0 : w.revealCount / n;
  }

  /** Letters still to type in a word. */
  unrevealedCount(id) {
    const w = this.words[id];
    return w.word.length - w.revealed.size;
  }

  select(id) {
    const w = this.words[id];
    if (!w || w.solved) return;
    if (this.selectedId !== id) {
      if (this.selectedId !== null) this.words[this.selectedId].input = "";
      this.selectedId = id;
    } else {
      w.input = "";
      this.selectedId = null;
    }
  }

  deselect() {
    if (this.selectedId !== null) this.words[this.selectedId].input = "";
    this.selectedId = null;
  }

  /** Sets the typed letters for the selected word, clamped to the open slots. */
  updateInput(text) {
    const id = this.selectedId;
    if (id === null) return;
    const filtered = [...text].filter(isLetter).join("").toLowerCase();
    this.words[id].input = [...filtered].slice(0, this.unrevealedCount(id)).join("");
  }

  /** Reveals one random unrevealed letter of the selected word. */
  reveal() {
    const id = this.selectedId;
    if (id === null) return null;
    const w = this.words[id];
    const letters = [...w.word];
    const open = letters.map((_, i) => i).filter((i) => !w.revealed.has(i));
    if (!open.length) return null;
    const pick = open[Math.floor(this.rng() * open.length)];
    const cost = this.nextRevealCost(id);
    w.revealed.add(pick);
    w.revealCount += 1;
    // The typed letters fill the open slots in order; one fewer slot now.
    w.input = [...w.input].slice(0, this.unrevealedCount(id)).join("");
    if (w.revealed.size === letters.length) {
      w.solved = true;
      w.input = "";
      this.afterSolve(id);
    }
    this.score = Math.max(0, this.score - cost);
    return { letter: letters[pick], index: pick, cost };
  }

  nextUnsolved(after) {
    const n = this.words.length;
    for (let k = 1; k <= n; k++) {
      const id = (after + k) % n;
      if (id !== after && !this.words[id].solved) return id;
    }
    return null;
  }

  afterSolve(id) {
    if (this.solvedCount === this.wordCount) {
      this.gameOver = true;
      this.selectedId = null;
    } else {
      this.selectedId = this.nextUnsolved(id);
    }
  }

  /** The word as typed so far, with revealed letters in place, or null if a slot is empty. */
  assembled(id) {
    const w = this.words[id];
    const typed = [...w.input];
    let t = 0;
    let out = "";
    for (const [i, ch] of [...w.word].entries()) {
      if (w.revealed.has(i)) out += ch;
      else if (t < typed.length) out += typed[t++];
      else return null;
    }
    return out;
  }

  /**
   * Checks the selected word. Returns "correct", "bonus", "wrong",
   * "alreadyGuessed", "notAWord" or "empty".
   */
  guess(isValidWord = () => true) {
    const id = this.selectedId;
    if (id === null) return "wrong";
    const w = this.words[id];
    const guess = this.assembled(id);
    if (!guess) return "empty";
    if (guess === w.word) {
      w.solved = true;
      w.input = "";
      const clean = w.revealCount === 0;
      if (clean) this.score += CLEAN_BONUS;
      this.afterSolve(id);
      return clean ? "bonus" : "correct";
    }
    // Likely a typo: no penalty, and keep the letters so they can be fixed.
    if (!isValidWord(guess)) return "notAWord";
    w.input = "";
    // Only the first time a given wrong word is guessed costs points.
    if (w.wrongGuesses.has(guess)) return "alreadyGuessed";
    w.wrongGuesses.add(guess);
    w.wrongCount += 1;
    this.score = Math.max(0, this.score - WRONG_COST);
    return "wrong";
  }

  shareEmoji(id) {
    const w = this.words[id];
    if (!w || !w.solved) return "⬛";
    if (w.revealCount === 0) return "🟩";
    return this.revealedFraction(id) < 0.5 ? "🟨" : "🟥";
  }

  shareText(url) {
    const grid = this.words.map((_, i) => this.shareEmoji(i)).join("");
    let text = `RE▓▓▓TED · ${this.puzzle.category}\n${this.puzzle.hint}\n\n${grid}\n\nScore: ${this.score}/${this.maxScore}`;
    if (url) text += `\n${url}`;
    return text;
  }

  // Saved state, same shape as the app's InProgressGame where it can be.
  toSaved(startTime) {
    return {
      puzzleId: this.puzzle.id,
      score: this.score,
      startTime,
      words: this.words.map((w) => ({
        word: w.word, solved: w.solved, revealedIndices: [...w.revealed],
        revealCount: w.revealCount, wrongCount: w.wrongCount, wrongGuesses: [...w.wrongGuesses],
      })),
    };
  }

  static fromSaved(puzzle, saved, rng) {
    const g = new Game(puzzle, rng);
    g.score = saved.score;
    saved.words.forEach((s, i) => {
      const w = g.words[i];
      if (!w || w.word !== s.word) return;
      w.solved = !!s.solved;
      w.revealed = new Set(s.revealedIndices || []);
      w.revealCount = s.revealCount || 0;
      w.wrongCount = s.wrongCount || 0;
      w.wrongGuesses = new Set(s.wrongGuesses || []);
    });
    g.gameOver = g.solvedCount === g.wordCount;
    return g;
  }

  /** A finished game rebuilt from its result, for showing it again. */
  static completed(puzzle, result) {
    const g = new Game(puzzle);
    g.score = result.score;
    g.gameOver = true;
    g.words.forEach((w, i) => {
      w.solved = true;
      w.revealCount = (result.revealsUsed || {})[String(i)] || 0;
    });
    return g;
  }

  toResult(startTime, now = Date.now()) {
    const revealsUsed = {};
    this.words.forEach((w, i) => { revealsUsed[String(i)] = w.revealCount; });
    return {
      puzzleId: this.puzzle.id,
      score: this.score,
      maxScore: this.maxScore,
      timeTakenSecs: Math.round((now - startTime) / 1000),
      revealsUsed,
      completedAt: now,
    };
  }
}

/** The player's local date as YYYY-MM-DD, which picks the day's puzzle. */
export function localDateString(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
