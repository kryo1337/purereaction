const STORE_KEY = "pureReaction.variants";
const STORED_SESSIONS = 10;
const RECENT_SESSIONS = 5;
const DEFAULT_GOAL = 5;
const LARGEST_GOAL = 999999;
const MOST_BARS = 60;

function loadStore() {
  const store = { bestFast: 0, bestAvg: 0, sessions: [] };
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE_KEY));
    if (parsed && typeof parsed === "object") {
      store.bestFast = +parsed.bestFast || 0;
      store.bestAvg = +parsed.bestAvg || 0;
      if (Array.isArray(parsed.sessions)) {
        store.sessions = parsed.sessions.slice(-STORED_SESSIONS);
      }
    }
  } catch {}
  return store;
}

function saveStore(store) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {}
}

const averageOf = (values) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

function summarize(results) {
  const sorted = [...results].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return {
    average: averageOf(results),
    median:
      sorted.length % 2
        ? sorted[middle]
        : (sorted[middle - 1] + sorted[middle]) / 2,
    fastest: sorted[0],
    slowest: sorted.at(-1),
  };
}

function checkGoal(text) {
  if (text === "") return "Please enter a number";
  const goal = parseInt(text, 10);
  if (Number.isNaN(goal)) return "Must be a valid number";
  if (goal < 1) return "Must be at least 1";
  if (goal > LARGEST_GOAL) return "Maximum is " + LARGEST_GOAL;
  return null;
}

export function createShell() {
  const byId = (id) => document.getElementById(id);
  const overlay = byId("overlay");
  const panel = byId("panel");
  const controls = byId("controls");
  const status = byId("status");
  const goalField = byId("trial-count");
  const goalError = byId("custom-error");
  const bars = byId("bars");
  const barsNote = byId("bars-note");
  const restartButton = byId("restart");

  const store = loadStore();
  let goal = parseInt(goalField.value, 10) || DEFAULT_GOAL;
  let progress = 0;
  let isOver = false;

  function updateStatus() {
    const parts = [];
    if (!isOver) parts.push(`trial ${progress}/${goal}`);
    if (store.bestFast > 0) {
      parts.push(`best ${Math.round(store.bestFast)} ms`);
    }
    status.textContent = parts.join("  ·  ");
  }

  function setGoal(next) {
    goal = next;
    byId("resultsTitle").textContent = `Session · ${goal} trials`;
    updateStatus();
  }

  function drawBars(results, fastest, slowest) {
    const isHidden = results.length > MOST_BARS;
    barsNote.hidden = !isHidden;
    if (isHidden) {
      bars.innerHTML = "";
      barsNote.textContent = `${results.length} trials - chart hidden for large sessions`;
      return;
    }
    bars.innerHTML = results
      .map((result, i) => {
        const share = Math.round((result / (slowest || 1)) * 100);
        let name = "bar-row";
        if (result === fastest) name += " best";
        else if (result === slowest) name += " worst";
        return (
          `<div class="${name}"><span class="n">${i + 1}</span>` +
          `<div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, share)}%"></div></div>` +
          `<span class="ms">${Math.round(result)}</span></div>`
        );
      })
      .join("");
  }

  function describeBest(fastest) {
    const previous = store.bestFast;
    if (previous === 0) {
      return `<span class="up">first personal best: ${Math.round(fastest)} ms</span>`;
    }
    if (fastest < previous) {
      return `<span class="up">new best ${Math.round(fastest)} ms (−${Math.round(previous - fastest)} ms)</span>`;
    }
    return `personal best ${Math.round(previous)} ms`;
  }

  function describeRecent() {
    const recent = store.sessions.slice(-RECENT_SESSIONS);
    if (recent.length < 2) return "";
    const average = averageOf(recent.map(({ avg }) => avg));
    return ` · recent avg ${Math.round(average)} ms`;
  }

  goalField.addEventListener("input", () => {
    goalError.hidden = true;
    if (checkGoal(goalField.value) === null) {
      setGoal(parseInt(goalField.value, 10));
    }
  });
  setGoal(goal);

  return {
    begin() {
      const problem = checkGoal(goalField.value);
      goalError.hidden = problem === null;
      if (problem !== null) {
        goalError.textContent = problem;
        return null;
      }
      setGoal(parseInt(goalField.value, 10));
      goalField.disabled = true;
      return goal;
    },

    showProgress(count) {
      progress = count;
      updateStatus();
    },

    end(results) {
      const { average, median, fastest, slowest } = summarize(results);
      byId("headline").innerHTML = `${Math.round(average)} <span>ms avg</span>`;
      byId("spread").textContent =
        `${Math.round(slowest) - Math.round(fastest)} ms`;
      byId("med").textContent = `${Math.round(median)} ms`;
      byId("fast").textContent = `${Math.round(fastest)} ms`;
      byId("slow").textContent = `${Math.round(slowest)} ms`;
      drawBars(results, fastest, slowest);

      const best = describeBest(fastest);
      if (store.bestFast === 0 || fastest < store.bestFast) {
        store.bestFast = fastest;
      }
      if (store.bestAvg === 0 || average < store.bestAvg) {
        store.bestAvg = average;
      }
      store.sessions = [
        ...store.sessions,
        { n: results.length, avg: average, fast: fastest },
      ].slice(-STORED_SESSIONS);
      byId("pb-line").innerHTML = best + describeRecent();
      saveStore(store);

      overlay.classList.add("show");
      isOver = true;
      updateStatus();
    },

    reset() {
      goalField.disabled = false;
      progress = 0;
      isOver = false;
      overlay.classList.remove("show");
      updateStatus();
    },

    isControl: (target) =>
      controls.contains(target) ||
      panel.contains(target) ||
      target.closest("a") !== null,

    onReset(reset) {
      byId("reset").addEventListener("click", reset);
      restartButton.addEventListener("click", () => {
        restartButton.blur();
        reset();
      });
    },
  };
}
