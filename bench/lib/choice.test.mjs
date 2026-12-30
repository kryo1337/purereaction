import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseWinner, describeChoice } from "./choice.mjs";

const variant = (name, median, sd, wrong = 0, n = 200) => ({
  name,
  median,
  sd,
  wrong,
  n,
});

test("the smallest absolute median wins", () => {
  const choice = chooseWinner([
    variant("a", -3, 0.1),
    variant("b", 1, 2),
    variant("c", 1.6, 0.1),
  ]);
  assert.equal(choice.winner, "b");
  assert.equal(choice.step, "median");
  assert.match(describeChoice(choice), /\*\*b\*\*, decided by the median/);
});

test("the smaller SD wins when two medians are close", () => {
  const choice = chooseWinner([
    variant("a", 1, 0.9),
    variant("b", -1.5, 0.4),
    variant("c", 4, 0.1),
  ]);
  assert.equal(choice.winner, "b");
  assert.equal(choice.step, "SD");
  assert.deepEqual(choice.tied, ["a", "b"]);
  assert.match(describeChoice(choice), /medians of a and b are within/);
});

test("three close medians are decided by the SD", () => {
  const choice = chooseWinner([
    variant("a", 0.4, 0.9),
    variant("b", -0.1, 0.8),
    variant("c", 0.2, 0.7),
  ]);
  assert.equal(choice.winner, "c");
  assert.equal(choice.step, "SD");
  assert.match(describeChoice(choice), /medians of b, c and a are within/);
});

test("only medians close to the smallest one count as a tie", () => {
  const choice = chooseWinner([
    variant("a", 1, 0.9),
    variant("b", 1.4, 0.8),
    variant("c", 1.8, 0.1),
  ]);
  assert.equal(choice.winner, "b");
  assert.deepEqual(choice.tied, ["a", "b"]);
});

test("a variant with a wrong result is out", () => {
  const choice = chooseWinner([
    variant("a", 0, 0.1, 1),
    variant("b", 5, 1),
    variant("c", 2, 1),
  ]);
  assert.equal(choice.winner, "c");
  assert.equal(choice.step, "median");
  assert.match(
    describeChoice(choice),
    /^Out: a \(1 wrong result\)\. The winner/,
  );
});

test("the reason stays true when a variant that is out is close", () => {
  const byMedian = describeChoice(
    chooseWinner([
      variant("a", 0.2, 0.5, 1),
      variant("b", -0.6, 0.5),
      variant("c", 4, 1),
    ]),
  );
  assert.match(
    byMedian,
    /^Out: a \(1 wrong result\)\. The winner is \*\*b\*\*/,
  );
  assert.match(
    byMedian,
    /no other variant that is left has an absolute median/,
  );
  const bySd = describeChoice(
    chooseWinner([
      variant("a", 0, 0.5, 1),
      variant("b", 0.7, 0.5),
      variant("c", 0.9, 0.2),
    ]),
  );
  assert.match(
    bySd,
    /b and c are within 0\.5 ms of the smallest one that is left/,
  );
});

test("the last variant left wins", () => {
  const choice = chooseWinner([
    variant("a", 0, 0.1, 2),
    variant("b", 5, 1),
    variant("c", undefined, undefined, 0, 0),
  ]);
  assert.equal(choice.winner, "b");
  assert.equal(choice.step, "only one left");
  assert.match(
    describeChoice(choice),
    /a \(2 wrong results\), c \(too few kept trials\)/,
  );
});

test("there is no winner when every variant is out", () => {
  const choice = chooseWinner([variant("a", 0, 1, 1), variant("b", 0, 1, 3)]);
  assert.equal(choice.winner, null);
  assert.match(describeChoice(choice), /^There is no winner/);
});
