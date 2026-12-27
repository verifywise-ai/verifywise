import { agentAnswer, agentMessage, formatAgentPath, startedInBackground } from "./agentPath";

describe("formatAgentPath", () => {
  it.each([
    ["planner", "planner"],
    ["planner/Explore:a4d2c8f1e0b3", "planner > Explore (a4d2c8f1)"],
    ["my-plugin%3Areviewer:a1", "my-plugin:reviewer (a1)"],
    ["a%2Fb/100%25", "a/b > 100%"],
    ["bad%zz", "bad%zz"],
  ])("shows %s as %s", (path, shown) => {
    expect(formatAgentPath(path)).toBe(shown);
  });
});

describe("agentAnswer", () => {
  it.each([
    [null, null],
    ["done", "done"],
    [{ output: "done" }, "done"],
    [{ _raw: '{"image": "iVBOR' }, '{"image": "iVBOR'],
    [
      {
        status: "completed",
        content: [
          { type: "text", text: "a" },
          { type: "text", text: "b" },
        ],
      },
      "a\n\nb",
    ],
    [{ content: [{ type: "image" }] }, JSON.stringify({ content: [{ type: "image" }] }, null, 2)],
    [{ content: [null] }, JSON.stringify({ content: [null] }, null, 2)],
    [{ error: "refused" }, JSON.stringify({ error: "refused" }, null, 2)],
  ])("reads %j", (answer, shown) => {
    expect(agentAnswer(answer)).toBe(shown);
  });
});

it("shows the prompt of an agent call, or all its arguments", () => {
  expect(agentMessage({ prompt: "find it", subagent_type: "Explore" })).toBe("find it");
  expect(agentMessage({ question: "why?" })).toBe(JSON.stringify({ question: "why?" }, null, 2));
  expect(agentMessage(null)).toBeNull();
});

it("knows an agent that went on in the background", () => {
  expect(startedInBackground({ status: "async_launched" })).toBe(true);
  expect(startedInBackground({ status: "completed" })).toBe(false);
  expect(startedInBackground(null)).toBe(false);
});
