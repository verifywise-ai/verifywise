/** A percent-encoded part of a path as text; as it is when it cannot be decoded. */
function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/**
 * The agent path of a call as screen text: "planner/Explore:a4d2c8f1e0b3" reads
 * "planner > Explore (a4d2c8f1)". The start of the id tells two agents with the
 * same name apart.
 */
export function formatAgentPath(path: string): string {
  return path
    .split("/")
    .map((step) => {
      const [name, id] = step.split(":").map(decoded);
      return id ? `${name} (${id.slice(0, 8)})` : name;
    })
    .join(" > ");
}

/** The task given to an agent: its prompt, or all arguments of the call. */
export function agentMessage(args: unknown): string | null {
  if (!args || typeof args !== "object") return null;
  const prompt = (args as Record<string, unknown>).prompt;
  return typeof prompt === "string" ? prompt : JSON.stringify(args, null, 2);
}

/** Whether the stored result only says that the agent went on in the background. */
export function startedInBackground(answer: unknown): boolean {
  return (answer as Record<string, unknown> | null)?.status === "async_launched";
}

/** The text an agent answered with, or its whole result when it has another shape. */
export function agentAnswer(answer: unknown): string | null {
  if (answer === null || answer === undefined) return null;
  if (typeof answer === "string") return answer;
  const { content, output, _raw } = answer as Record<string, unknown>;
  // A result that was cut is stored as the text of its JSON.
  if (typeof _raw === "string") return _raw;
  if (typeof output === "string") return output;
  if (typeof content === "string") return content;
  if (Array.isArray(content) && content.length > 0) {
    const texts = content.map((part) => part?.text);
    if (texts.every((text) => typeof text === "string")) return texts.join("\n\n");
  }
  return JSON.stringify(answer, null, 2);
}
