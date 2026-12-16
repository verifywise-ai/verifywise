/**
 * Measures how well Copilot usage recognizes purposes, on a labelled set of invented prompts. See
 * extensions/copilot-usage/eval/cli.ts for the options and the three variables it needs.
 *
 *   npm run eval:copilot-usage
 *   npm run eval:copilot-usage -- --language de --limit 20
 */
import { main } from "../extensions/copilot-usage/eval/cli";

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error) => {
    // The name only: a provider's message can quote a prompt or the key. 2, as nothing was judged.
    console.error(`The run failed: ${error instanceof Error ? error.name : "unknown error"}`);
    process.exit(2);
  },
);
