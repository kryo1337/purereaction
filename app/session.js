export function createSession({ core, begin, arm, cancel, show, finish, end }) {
  const unreported = new Map();
  const results = [];
  let goal = 0;
  let lastTrial = 0;
  let view = "idle";
  let current = null;
  let over = false;

  function change(next, result) {
    view = next;
    show(next, result);
  }

  function startTrial() {
    current = {
      trial: ++lastTrial,
      status: null,
      deadline: core.deadline(),
      frameTime: null,
      drawTime: null,
      onset: null,
      source: null,
      eventTime: null,
      handlerTime: null,
      result: null,
    };
    unreported.set(current.trial, current);
    change("wait");
    arm(current);
  }

  function finishTrial(status) {
    const round = current;
    current = null;
    round.status = status;
    if (status === "result") {
      round.result = round.eventTime - round.onset;
      results.push(round.result);
    }
    finish(round, results.length);
    over = results.length > 0 && results.length === goal;
    if (over) end(results);
    if (status === "result") change("result", round.result);
    else change("early");
  }

  function judge() {
    const { deadline, onset, drawTime, eventTime } = current;
    if (eventTime < deadline) finishTrial("early");
    else if (onset !== null && onset <= eventTime) finishTrial("result");
    else if (onset === null && drawTime !== null) finishTrial("unknown");
    else finishTrial("early");
  }

  function abandon() {
    const round = current;
    current = null;
    if (round && unreported.has(round.trial)) cancel(round.trial);
    core.reset();
    change("idle");
  }

  return {
    press(eventTime, handlerTime) {
      if (over || (current && current.eventTime !== null)) return;
      if (view === "idle") {
        const chosen = begin();
        if (chosen === null) return;
        goal = chosen;
      }
      const state = core.press(eventTime);
      if (state === "wait") {
        startTrial();
        return;
      }
      const round = current;
      const isReported = !unreported.has(round.trial);
      round.eventTime = eventTime;
      round.handlerTime = handlerTime;
      if (!isReported) cancel(round.trial);
      if (current !== round) return;
      if (state === "early" || isReported) judge();
    },

    onset({ trial, onset, source, frameTime, drawTime }) {
      const round = unreported.get(trial);
      if (!round) return;
      unreported.delete(trial);
      Object.assign(round, { onset, source, frameTime, drawTime });
      if (round === current && round.eventTime !== null) judge();
    },

    reset() {
      results.length = 0;
      over = false;
      abandon();
    },

    suspend() {
      if (current) abandon();
    },

    isResting: () => current === null,
  };
}
