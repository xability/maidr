#!/usr/bin/env node
/**
 * The `maidr` command. `npx maidr chatgpt` lets the AI chat in a maidr chart
 * use the reader's ChatGPT plan; see chatgpt.mjs and docs/CHATGPT_PLAN.md.
 */
import process from 'node:process';
import { runChatGpt } from './chatgpt.mjs';

const USAGE = `Usage: npx maidr chatgpt [options]

Connects the AI chat of your maidr charts to your ChatGPT plan. Signs you in
the first time, then keeps running while you use the chat.

Options:
  --port <number>    Port of the connection address (default 14553)
  --no-browser       Print the sign-in address instead of opening it
  --sign-out         Sign out on this computer
  --another-account  Sign in with a different ChatGPT account
  --help             Show this help`;

const [command, ...args] = process.argv.slice(2);
if (command === 'chatgpt' && !args.includes('--help')) {
  try {
    await runChatGpt(args);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
} else {
  console.log(USAGE);
  process.exitCode = command === undefined || command === '--help' || args.includes('--help') ? 0 : 1;
}
