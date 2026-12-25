import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { open, GREEN, REFRESH } from "./browser.mjs";

const TOO_SOON = "#7a0f21";

const FALSE_START = 4;

function modelledOnset({ draws }) {
  const { frame, at } = draws.findLast(({ color }) => color === GREEN);
  return frame + REFRESH * (Math.floor((at - frame) / REFRESH) + 1);
}

describe("browser", { concurrency: true }, () => {
  for (const isolated of [true, false]) {
    const path = isolated ? "worker" : "fallback";

    test(`${path}: the recorded time is the press minus the onset`, async (t) => {
      const game = await open({ isolated });
      t.after(game.close);
      assert.equal(await game.page.evaluate(() => crossOriginIsolated), isolated);
      assert.equal(game.page.workers().length, isolated ? 1 : 0);
      for (let trial = 0; trial < 6; trial++) {
        const key = trial % 2 === 1;
        const deadline = await game.arm(key);
        await game.pressAt(deadline + 200 + trial * 10, key);
        await sleep(250);
        const log = await game.log();
        const sessions = await game.sessions();
        assert.equal(sessions.length, trial + 1);
        assert.equal(log.onsets.length, trial + 1);
        const press = game.origin + log.presses.at(-1).timeStamp;
        const onset = log.onsets.at(-1);
        const recorded = sessions.at(-1).fast;
        assert.ok(onset >= deadline);
        assert.ok(recorded > 100, `recorded ${recorded}`);
        assert.ok(
          Math.abs(recorded - (press - onset)) < 0.01,
          `recorded ${recorded}, press - onset ${press - onset}`,
        );
        await game.page.keyboard.press("r");
        await sleep(100);
      }
      assert.deepEqual(game.errors, []);
    });

    test(`${path}: a press before green is a false start`, async (t) => {
      const game = await open({ isolated });
      t.after(game.close);
      for (const before of [1000, 50]) {
        const deadline = await game.arm();
        await game.pressAt(deadline - before);
        await sleep(before + 100);
        assert.equal(await game.state(), FALSE_START);
        assert.equal(await game.status(), "trial 0/1");
        assert.deepEqual(await game.sessions(), []);
        const { draws } = await game.log();
        assert.ok(!draws.some(({ color }) => color === GREEN));
      }
      const deadline = await game.arm();
      await game.pressAt(deadline + 200);
      await sleep(250);
      assert.equal((await game.sessions()).length, 1);
      assert.deepEqual(game.errors, []);
    });
  }

  test("worker: green stays on while the page is blocked", async (t) => {
    const game = await open();
    t.after(game.close);
    const deadline = await game.arm();
    await game.blockPage(deadline - 50, deadline + 150);
    await game.pressAt(deadline + 300);
    await sleep(250);
    const { draws, onsets, presses } = await game.log();
    const green = draws.findIndex(({ color }) => color === GREEN);
    assert.deepEqual(
      draws.slice(green).map(({ color }) => color),
      [GREEN, "#1c1f26"],
    );
    const [{ fast }] = await game.sessions();
    const reaction = game.origin + presses.at(-1).timeStamp - onsets[0];
    assert.ok(Math.abs(fast - reaction) < 0.01, `${fast}, ${reaction}`);
  });

  test("worker: a press that waits for a blocked page shows the recorded time", async (t) => {
    const game = await open();
    t.after(game.close);
    const deadline = await game.arm();
    await game.blockPage(deadline - 50, deadline + 300);
    await game.pressAt(deadline + 200);
    await sleep(300);
    const { onsets, presses } = await game.log();
    const [{ fast }] = await game.sessions();
    const reaction = game.origin + presses.at(-1).timeStamp - onsets[0];
    assert.ok(Math.abs(fast - reaction) < 0.01, `${fast}, ${reaction}`);
    assert.equal(await game.shownMs(), Math.round(fast));
  });

  for (const isolated of [true, false]) {
    const path = isolated ? "worker" : "fallback";

    test(`${path}: a press after the deadline but before green is a false start`, async (t) => {
      const game = await open({ isolated });
      t.after(game.close);
      const falseStart = async () => {
        const { draws } = await game.log();
        assert.equal(draws.at(-1).color, TOO_SOON);
        assert.equal(await game.status(), "trial 0/1");
        assert.deepEqual(await game.sessions(), []);
      };

      let deadline = await game.arm();
      const late = [deadline - 20, deadline + 100];
      await (isolated ? game.stallFrame : game.blockPage)(...late);
      await game.pressAt(deadline + 50);
      await sleep(300);
      await falseStart();

      deadline = await game.arm();
      await sleep(deadline + 100 - Date.now());
      const onset = (await game.log()).onsets.at(-1);
      await game.press(false, onset - 3);
      await sleep(200);
      await falseStart();

      deadline = await game.arm();
      await game.pressAt(deadline + 200);
      await sleep(250);
      assert.equal((await game.sessions()).length, 1);
    });
  }

  test("fallback: a resize changes neither the onset nor the trials", async (t) => {
    const game = await open({ isolated: false, trials: 2 });
    t.after(game.close);
    const reactions = [];
    for (let trial = 1; trial <= 2; trial++) {
      const deadline = await game.arm();
      await sleep(deadline + 100 - Date.now());
      await game.page.setViewportSize({ width: 900 + trial, height: 600 });
      await game.pressAt(deadline + 400);
      await sleep(100);
      const { onsets, presses } = await game.log();
      reactions.push(game.origin + presses.at(-1).timeStamp - onsets[trial - 1]);
      if (trial === 1) {
        await game.page.setViewportSize({ width: 1000, height: 700 });
        await sleep(200);
        assert.equal(await game.status(), "trial 1/2");
      }
    }
    const [{ avg }] = await game.sessions();
    const expected = (reactions[0] + reactions[1]) / 2;
    assert.ok(Math.abs(avg - expected) < 0.01, `${avg}, ${expected}`);
  });

  test("fallback: the onset is the next frame even if the page is busy after green", async (t) => {
    const game = await open({ isolated: false });
    t.after(game.close);
    const deadline = await game.arm();
    await game.blockPageAfterGreen(250);
    await game.pressAt(deadline + 150);
    await sleep(300);
    const { onsets, presses } = await game.log();
    const [{ fast }] = await game.sessions();
    const reaction = game.origin + presses.at(-1).timeStamp - onsets[0];
    assert.ok(Math.abs(fast - reaction) < 0.01, `${fast}, ${reaction}`);
  });

  test("fallback: a page busy after green does not move an onset stamped when the frame runs", async (t) => {
    const game = await open({ isolated: false });
    t.after(game.close);
    await game.page.evaluate(() => {
      window.__runTimeFrames = true;
    });
    const deadline = await game.arm();
    await game.blockPageAfterGreen(250);
    await game.pressAt(deadline + 150);
    await sleep(300);
    const log = await game.log();
    const sessions = await game.sessions();
    assert.equal(sessions.length, 1);
    const [{ fast }] = sessions;
    const reaction =
      game.origin + log.presses.at(-1).timeStamp - modelledOnset(log);
    assert.ok(Math.abs(fast - reaction) < REFRESH / 2, `${fast}, ${reaction}`);
  });

  for (const isolated of [true, false]) {
    const path = isolated ? "worker" : "fallback";

    test(`${path}: green drawn late in its frame starts at the refresh after it`, async (t) => {
      const game = await open({ isolated });
      t.after(game.close);
      const deadline = await game.arm();
      await game.stallFrame(deadline, deadline + 40);
      await game.pressAt(deadline + 250);
      await sleep(100);
      const { draws, onsets, presses } = await game.log();
      const drawn = draws.find(({ color }) => color === GREEN);
      assert.ok(drawn.at - drawn.frame > REFRESH);
      const [{ fast }] = await game.sessions();
      const reaction = game.origin + presses.at(-1).timeStamp - onsets[0];
      assert.ok(Math.abs(fast - reaction) < 0.01, `${fast}, ${reaction}`);
    });
  }

  test("worker: the onset is the next real frame after a hitch", async (t) => {
    const game = await open();
    t.after(game.close);
    const deadline = await game.arm();
    await game.blockPage(deadline - 60, deadline + 60);
    await game.stallFrame(deadline - 60, deadline + 20);
    await game.pressAt(deadline + 200);
    await sleep(100);
    const { draws, onsets, presses } = await game.log();
    const drawn = draws.find(({ color }) => color === GREEN);
    assert.ok(drawn.frame >= deadline);
    const [{ fast }] = await game.sessions();
    const reaction = game.origin + presses.at(-1).timeStamp - onsets[0];
    assert.ok(Math.abs(fast - reaction) < 0.01, `${fast}, ${reaction}`);
  });

  test("worker: the onset does not wait for a stalled worker", async (t) => {
    const game = await open();
    t.after(game.close);
    const deadline = await game.arm();
    await game.stallAfterGreen(100);
    await game.pressAt(deadline + 300);
    await sleep(250);
    const log = await game.log();
    const [{ fast }] = await game.sessions();
    const reaction =
      game.origin + log.presses.at(-1).timeStamp - modelledOnset(log);
    assert.ok(Math.abs(fast - reaction) < 0.01, `${fast}, ${reaction}`);
  });

  test("worker: a press waits for the onset of a stalled worker", async (t) => {
    const game = await open();
    t.after(game.close);
    const deadline = await game.arm();
    await game.stallAfterGreen(400);
    await game.pressAt(deadline + 170);
    await sleep(500);
    const log = await game.log();
    const sessions = await game.sessions();
    assert.equal(sessions.length, 1);
    const [{ fast }] = sessions;
    const reaction =
      game.origin + log.presses.at(-1).timeStamp - modelledOnset(log);
    assert.ok(Math.abs(fast - reaction) < 0.01, `${fast}, ${reaction}`);
    assert.equal(await game.shownMs(), Math.round(fast));
  });

  test("worker: a worker that stalls through a whole trial still ends it", async (t) => {
    const game = await open({ trials: 2 });
    t.after(game.close);
    let deadline = await game.arm();
    const wakes = deadline + 3000;
    await game.stallFrame(deadline + 100, wakes);
    await game.pressAt(deadline + 200);
    await game.page.evaluate(() => window.__log.core.seed_rng(133n));
    deadline = await game.arm();
    assert.ok(deadline + 500 < wakes);
    await game.pressAt(deadline + 200);
    await sleep(wakes + 100 - Date.now());
    const { draws } = await game.log();
    assert.equal(draws.at(-1).color, TOO_SOON);
    assert.equal(await game.status(), "trial 1/2");
    deadline = await game.arm();
    await game.pressAt(deadline + 200);
    await sleep(100);
    assert.equal((await game.sessions()).length, 1);
  });

  for (const isolated of [true, false]) {
    const path = isolated ? "worker" : "fallback";

    test(`${path}: a second press before the page reacts is ignored`, async (t) => {
      const game = await open({ isolated, trials: 2 });
      t.after(game.close);
      const deadline = await game.arm();
      await (isolated
        ? game.blockPage(deadline - 50, deadline + 350)
        : game.blockPageAfterGreen(350));
      await Promise.all([
        game.pressAt(deadline + 150),
        game.pressAt(deadline + 250),
      ]);
      await sleep(200);
      assert.equal(await game.status(), "trial 1/2");
      const { draws, onsets, presses } = await game.log();
      assert.equal(draws.at(-1).color, "#1c1f26");
      assert.equal(presses.length, 3);
      const reactions = [game.origin + presses[1].timeStamp - onsets[0]];

      const next = await game.arm();
      await game.pressAt(next + 200);
      await sleep(100);
      const log = await game.log();
      reactions.push(
        game.origin + log.presses.at(-1).timeStamp - log.onsets.at(-1),
      );
      const [{ avg }] = await game.sessions();
      const expected = (reactions[0] + reactions[1]) / 2;
      assert.ok(Math.abs(avg - expected) < 0.01, `${avg}, ${expected}`);
    });
  }

  test("worker: an onset of an abandoned trial does not count in the next one", async (t) => {
    const game = await open();
    t.after(game.close);
    let deadline = await game.arm();
    await game.blockPage(deadline - 200, deadline + 100);
    await game.stallAfterGreen(200);
    await Promise.all([
      game.pressAt(deadline - 100),
      game.pressAt(deadline + 50),
    ]);
    await sleep(300);
    const waiting = await game.page.evaluate(() => [
      window.__log.core.get_state(),
      window.__log.core.get_ready_deadline_ms(),
    ]);
    assert.equal(waiting[0], 1);
    assert.equal((await game.log()).reported.length, 1);

    deadline = game.origin + waiting[1];
    await game.stallAfterGreen(300);
    await game.pressAt(deadline + 150);
    await sleep(400);
    let log = await game.log();
    let sessions = await game.sessions();
    assert.equal(sessions.length, 1);
    let reaction =
      game.origin + log.presses.at(-1).timeStamp - modelledOnset(log);
    assert.ok(
      Math.abs(sessions[0].fast - reaction) < 0.01,
      `${sessions[0].fast}, ${reaction}`,
    );

    await game.page.keyboard.press("r");
    await sleep(100);
    deadline = await game.arm();
    await game.pressAt(deadline + 200);
    await sleep(100);
    log = await game.log();
    sessions = await game.sessions();
    assert.equal(sessions.length, 2);
    reaction = game.origin + log.presses.at(-1).timeStamp - log.onsets.at(-1);
    assert.ok(
      Math.abs(sessions[1].fast - reaction) < 0.01,
      `${sessions[1].fast}, ${reaction}`,
    );
  });

  test("worker: holding an ignored press does not start the next trial", async (t) => {
    const game = await open({ trials: 2 });
    t.after(game.close);
    const deadline = await game.arm();
    await game.stallAfterGreen(400);
    await game.pressAt(deadline + 150);
    await game.sendMouse("mousePressed");
    await sleep(500);
    await game.drag();
    await sleep(50);
    assert.equal(await game.status(), "trial 1/2");
    assert.equal(await game.state(), 3);
  });

  test("worker: a cancelled touch does not swallow the reaction", async (t) => {
    const game = await open();
    t.after(game.close);
    await game.touch("touchStart");
    await game.touch("touchCancel");
    const deadline = await game.deadline();
    await sleep(deadline + 200 - Date.now());
    await game.touch("touchStart");
    await game.touch("touchEnd");
    await sleep(250);
    const { onsets, presses } = await game.log();
    const [session] = await game.sessions();
    const reaction = game.origin + presses[1].timeStamp - onsets[0];
    assert.ok(session, "the reaction was not recorded");
    assert.ok(Math.abs(session.fast - reaction) < 0.01);
  });

  for (const [other, interrupt] of [
    [
      "a cancelled touch",
      async (game) => {
        await game.touch("touchStart");
        await game.touch("touchCancel");
      },
    ],
    ["a released space", (game) => game.press(true)],
  ]) {
    test(`worker: ${other} does not turn a held mouse into a reaction`, async (t) => {
      const game = await open();
      t.after(game.close);
      await game.sendMouse("mousePressed");
      const deadline = await game.deadline();
      await interrupt(game);
      await sleep(deadline + 100 - Date.now());
      await game.drag();
      await sleep(50);
      assert.equal(await game.state(), 2);
      assert.deepEqual(await game.sessions(), []);
      await game.sendMouse("mouseReleased");
      await game.press();
      await sleep(100);
      assert.equal((await game.sessions()).length, 1);
    });
  }

  test("only a plain r resets the session", async (t) => {
    const game = await open();
    t.after(game.close);
    await game.arm();
    const pressR = (modifiers) =>
      game.page.evaluate((modifiers) => {
        const event = new KeyboardEvent("keydown", {
          code: "KeyR",
          cancelable: true,
          ...modifiers,
        });
        window.dispatchEvent(event);
        return [event.defaultPrevented, window.__log.core.get_state()];
      }, modifiers);
    assert.deepEqual(await pressR({ ctrlKey: true }), [false, 1]);
    assert.deepEqual(await pressR({ metaKey: true }), [false, 1]);
    assert.deepEqual(await pressR({}), [true, 0]);
  });

  test("worker: a release lost to a blur does not swallow the reaction", async (t) => {
    const game = await open();
    t.after(game.close);
    await game.sendKey("keyDown");
    const deadline = await game.deadline();
    await game.page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await sleep(deadline + 100 - Date.now());
    await game.sendKey("keyDown", { autoRepeat: true });
    await sleep(50);
    assert.equal(await game.state(), 2);
    await game.press();
    await sleep(100);
    assert.equal((await game.sessions()).length, 1);
  });

  test("worker: a left button released before the right one does not swallow the reaction", async (t) => {
    const game = await open();
    t.after(game.close);
    await game.sendMouse("mousePressed", { buttons: 1 });
    const deadline = await game.deadline();
    await game.sendMouse("mousePressed", { button: "right", buttons: 3 });
    await game.sendMouse("mouseReleased", { buttons: 2 });
    await game.sendMouse("mouseReleased", { button: "right", buttons: 0 });
    await game.pressAt(deadline + 200);
    await sleep(100);
    assert.equal((await game.sessions()).length, 1);
  });
});
