// Redacted in the browser: loads today's puzzle from the same Supabase table as
// the iOS app, plays it with game.js, and keeps progress in localStorage.
// Nothing is written back to the server.
import { Game, localDateString, CLEAN_BONUS, WRONG_COST } from "./game.js";

const SUPABASE_URL = "https://asukqlhzxjnrqhxfpcfb.supabase.co";
// Publishable (anon) key, read-only by row-level security; same as the app's Config.swift.
const SUPABASE_KEY = "sb_publishable_GRvEY5W-5qewOxapS-j9eQ_JXQnWOTp";
const SHARE_URL = "https://inkset.games/redacted/play/";
const RESULTS_KEY = "redacted.results";
const PROGRESS_KEY = "redacted.inProgress";

const $ = (id) => document.getElementById(id);
let game = null;
let startTime = Date.now();
let loadedDate = "";
let toastTimer = 0;

// ---------- storage ----------
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: play on */ }
  },
  remove(key) { try { localStorage.removeItem(key); } catch {} },
};
const getResult = (id) => store.get(RESULTS_KEY, {})[id];
function saveResult(result) {
  const all = store.get(RESULTS_KEY, {});
  all[result.puzzleId] = result;
  store.set(RESULTS_KEY, all);
  store.remove(PROGRESS_KEY);
}
const saveProgress = () => store.set(PROGRESS_KEY, game.toSaved(startTime));

// ---------- dictionary (typo check) ----------
// The app uses the iPhone's spell checker; here it's a word list fetched on
// first use. If it can't load, every wrong guess counts, as before.
let dict = null;
let dictPromise = null;
function loadDict() {
  dictPromise ??= fetch("words.txt")
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
    .then((t) => { dict = new Set(t.split("\n")); })
    .catch(() => { dict = null; });
  return dictPromise;
}
const isValidWord = (w) => !dict || dict.has(w) || w.includes("-") || w.includes("'");

// ---------- loading ----------
function show(view) {
  for (const id of ["loading", "error", "game"]) $(id).hidden = id !== view;
  $("scorebox").hidden = view !== "game";
}

async function fetchPuzzle(date) {
  const q = new URLSearchParams({ puzzle_date: `eq.${date}`, active: "eq.true", select: "*", limit: "1" });
  const r = await fetch(`${SUPABASE_URL}/rest/v1/puzzles?${q}`, { headers: { apikey: SUPABASE_KEY } });
  if (!r.ok) throw new Error(`The puzzle server answered ${r.status}. Try again in a minute.`);
  const rows = await r.json();
  if (!rows.length) throw new Error("No puzzle available for today. Check back tomorrow!");
  return rows[0];
}

async function load() {
  show("loading");
  // ?date=YYYY-MM-DD plays another day's puzzle (handy for testing).
  const asked = new URLSearchParams(location.search).get("date");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asked || "") ? asked : localDateString();
  try {
    const puzzle = await fetchPuzzle(date);
    loadedDate = localDateString();
    const result = getResult(puzzle.id);
    const saved = store.get(PROGRESS_KEY, null);
    if (result) {
      game = Game.completed(puzzle, result);
    } else if (saved && saved.puzzleId === puzzle.id) {
      game = Game.fromSaved(puzzle, saved);
      startTime = saved.startTime || Date.now();
    } else {
      store.remove(PROGRESS_KEY); // left over from another day
      game = new Game(puzzle);
      startTime = Date.now();
    }
    show("game");
    render();
  } catch (e) {
    $("errmsg").textContent = e instanceof TypeError
      ? "Couldn't reach the puzzle server. Check your connection."
      : e.message;
    show("error");
  }
}

// ---------- rendering ----------
function slotClass(w, i, typedIndex, selected) {
  if (w.solved) return "s ok";
  if (w.revealed.has(i)) return "s r";
  if (typedIndex < w.input.length) return "s t";
  return "s";
}

function renderWord(id) {
  const w = game.words[id];
  const el = document.createElement("span");
  el.className = "w" + (w.solved ? " solved" : "") + (game.selectedId === id ? " sel" : "");
  el.dataset.id = id;
  el.setAttribute("role", w.solved ? "text" : "button");
  el.setAttribute("aria-label", w.solved ? w.word : `hidden word, ${w.word.length} letters`);
  let t = 0;
  [...w.word].forEach((ch, i) => {
    const s = document.createElement("span");
    let letter = ch;
    if (!w.solved && !w.revealed.has(i)) {
      letter = t < w.input.length ? w.input[t] : "";
      s.className = slotClass(w, i, t, game.selectedId === id);
      t++;
    } else {
      s.className = slotClass(w, i, 0, false);
    }
    s.textContent = letter;
    el.append(s);
  });
  return el;
}

function renderParagraph() {
  const para = $("para");
  para.textContent = "";
  for (const seg of game.segments) {
    para.append(seg.type === "text" ? document.createTextNode(seg.text) : renderWord(seg.id));
  }
}

function render() {
  const g = game;
  $("score").textContent = g.score;
  $("category").textContent = g.puzzle.category;
  $("solved").textContent = `${g.solvedCount}/${g.wordCount} solved`;
  $("hint").textContent = g.puzzle.hint;
  renderParagraph();
  $("howto").hidden = g.gameOver;
  $("done").hidden = !g.gameOver;
  if (g.gameOver) renderDone();
  renderPanel();
}

function renderPanel() {
  const id = game.selectedId;
  const open = id !== null && !game.gameOver;
  $("panel").hidden = !open;
  if (!open) return;
  const w = game.words[id];
  const left = game.unrevealedCount(id);
  $("plabel").textContent = w.revealed.size === 0 ? `${w.word.length} letters` : `${left} to type`;
  $("reveal").textContent = `Reveal −${game.nextRevealCost(id)}`;
  $("submit").disabled = w.input.length !== left;
}

function renderDone() {
  const g = game;
  $("final").textContent = g.score;
  $("outof").textContent = `out of ${g.maxScore} possible pts`;
  $("grid").textContent = g.words.map((_, i) => g.shareEmoji(i)).join(" ");
  const { blurb, wiki_url: wiki } = g.puzzle;
  const wikiOk = typeof wiki === "string" && wiki.startsWith("https://");
  $("blurb").hidden = !blurb && !wikiOk;
  $("blurbtext").textContent = blurb || "";
  $("blurbtext").hidden = !blurb;
  $("wiki").hidden = !wikiOk;
  if (wikiOk) $("wiki").href = wiki;
}

function scrollToSelected() {
  const el = document.querySelector(`.w[data-id="${game.selectedId}"]`);
  el?.scrollIntoView({ block: "center", behavior: "smooth" });
}

function toast(text, kind) {
  const colors = {
    reveal: ["var(--dim)", "#1e1813"], correct: ["var(--green)", "#1a2e1a"],
    bonus: ["var(--amber)", "#2e1a0a"], wrong: ["var(--red)", "#2e1010"], warning: ["var(--amber)", "#2e1a0a"],
  }[kind];
  const t = $("toast");
  t.textContent = text;
  t.style.color = colors[0];
  t.style.background = colors[1];
  t.style.borderColor = `color-mix(in srgb, ${colors[0]} 30%, transparent)`;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), 2000);
}

function shake() {
  const el = document.querySelector(`.w[data-id="${game.selectedId}"]`);
  if (!el) return;
  el.classList.remove("shake");
  void el.offsetWidth;
  el.classList.add("shake");
}

const buzz = (ms) => navigator.vibrate?.(ms);

// ---------- actions ----------
function select(id) {
  const before = game.selectedId;
  game.select(id);
  loadDict();
  render();
  if (game.selectedId !== null && game.selectedId !== before) requestAnimationFrame(scrollToSelected);
}

function type(letter) {
  const id = game.selectedId;
  if (id === null) return;
  game.updateInput(game.words[id].input + letter);
  render();
}

function backspace() {
  const id = game.selectedId;
  if (id === null) return;
  game.updateInput(game.words[id].input.slice(0, -1));
  render();
}

function finish() {
  saveResult(game.toResult(startTime));
  render();
  setTimeout(() => $("done").scrollIntoView({ behavior: "smooth", block: "start" }), 250);
}

function reveal() {
  const id = game.selectedId;
  if (id === null) return;
  const first = game.words[id].revealCount === 0;
  const r = game.reveal();
  if (!r) return;
  buzz(15);
  toast(first ? `−${r.cost} pts · no clean bonus` : `−${r.cost} pts`, "reveal");
  if (game.gameOver) return finish();
  saveProgress();
  render();
  if (game.selectedId !== id) requestAnimationFrame(scrollToSelected);
}

async function submit() {
  const id = game.selectedId;
  if (id === null || !game.assembled(id)) return;
  if (game.assembled(id) !== game.words[id].word && !dict) {
    // Give the word list a moment if it's still on its way.
    await Promise.race([loadDict(), new Promise((r) => setTimeout(r, 2500))]);
  }
  const result = game.guess(isValidWord);
  switch (result) {
    case "bonus":
    case "correct":
      buzz(30);
      toast(result === "bonus" ? `+${CLEAN_BONUS} bonus!` : "Correct!", result === "bonus" ? "bonus" : "correct");
      if (game.gameOver) return finish();
      saveProgress();
      render();
      requestAnimationFrame(scrollToSelected);
      return;
    case "wrong":
      toast(`Not quite. −${WRONG_COST} pts`, "wrong");
      saveProgress();
      break;
    case "alreadyGuessed":
      toast("Already guessed!", "warning");
      break;
    case "notAWord":
      toast("Not a word", "reveal");
      break;
    default:
      return;
  }
  buzz([20, 40, 20]);
  render();
  shake();
}

function close() {
  game.deselect();
  render();
}

async function share() {
  const text = game.shareText(SHARE_URL);
  try {
    if (navigator.share && matchMedia("(pointer:coarse)").matches) {
      await navigator.share({ text });
      return;
    }
  } catch (e) {
    if (e.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied to clipboard", "correct");
  } catch {
    prompt("Copy your results:", text);
  }
}

// ---------- keyboard ----------
function buildKeyboard() {
  const rows = ["qwertyuiop", "-asdfghjkl-", "Ezxcvbnm<"];
  const kb = $("kb");
  for (const row of rows) {
    const r = document.createElement("div");
    r.className = "kr";
    for (const ch of row) {
      const k = document.createElement("button");
      k.className = "k";
      if (ch === "-") { k.className = "k half"; k.tabIndex = -1; k.setAttribute("aria-hidden", "true"); }
      else if (ch === "E") { k.className = "k wide"; k.textContent = "ENTER"; k.dataset.key = "Enter"; }
      else if (ch === "<") { k.className = "k wide"; k.textContent = "⌫"; k.dataset.key = "Backspace"; k.setAttribute("aria-label", "Delete"); }
      else { k.textContent = ch; k.dataset.key = ch; }
      r.append(k);
    }
    kb.append(r);
  }
  // pointerdown keeps fast typing snappy on phones (no click delay, no focus steal).
  kb.addEventListener("pointerdown", (e) => {
    const k = e.target.closest("[data-key]");
    if (!k) return;
    e.preventDefault();
    press(k.dataset.key);
  });
}

function press(key) {
  if (!game || game.gameOver) return;
  if (key === "Enter") submit();
  else if (key === "Backspace") backspace();
  else if (key === "Escape") close();
  else if (/^[a-z]$/i.test(key)) type(key.toLowerCase());
}

document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || !game || game.selectedId === null) return;
  if (e.key === "Enter" || e.key === "Backspace" || e.key === "Escape" || /^[a-z]$/i.test(e.key)) {
    e.preventDefault();
    press(e.key);
  }
});

// ---------- wiring ----------
$("para").addEventListener("click", (e) => {
  const el = e.target.closest(".w");
  if (!el || !game || game.gameOver) return;
  const id = Number(el.dataset.id);
  if (!game.words[id].solved) select(id);
});
$("reveal").addEventListener("click", reveal);
$("submit").addEventListener("click", submit);
$("close").addEventListener("click", close);
$("share").addEventListener("click", share);
$("retry").addEventListener("click", load);
// Coming back on a new day loads the new puzzle.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && loadedDate && loadedDate !== localDateString()
      && !new URLSearchParams(location.search).get("date")) load();
});

buildKeyboard();
load();
