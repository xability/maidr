# Use your ChatGPT plan in the AI chat

The AI chat (**?**) can use the ChatGPT plan you already pay for, instead of an
API key billed separately. Your questions, the chart's data and the picture of
the chart go to OpenAI just as they do with an API key.

This is experimental. It uses OpenAI's
[ChatGPT plan usage for open-source apps](https://developers.openai.com/siwc/token-sharing-open-source),
which is itself a preview, and OpenAI decides which plans and workspaces it
covers.

## Set it up

You need [Node.js](https://nodejs.org) 20.19 or later on the computer you read
charts with.

1. In a terminal, run:

   ```bash
   npx maidr chatgpt
   ```

2. Your browser opens ChatGPT. Sign in and allow MAIDR to use your plan.
3. Back in the terminal, copy the connection address it prints. It looks like
   `http://127.0.0.1:14553/…`.
4. In a chart, open Settings (**Ctrl + ,**, or **Command + ,** on a Mac), go to
   the **AI** tab, turn on **ChatGPT plan** and paste the address. MAIDR says
   when it is connected and lists the models your plan offers.
5. Save, and press **?** to chat.

Keep the terminal window open while you chat; **Ctrl + C** stops it. Next time,
run the same command. It stays signed in and the address stays the same.

## Options

| Option              | Effect                                             |
| ------------------- | -------------------------------------------------- |
| `--port <number>`   | Use another port; the address changes with it      |
| `--no-browser`      | Print the sign-in address instead of opening it    |
| `--sign-out`        | Sign out on this computer                          |
| `--another-account` | Sign in with a different ChatGPT account           |

See how much of your plan is used, and limit or disconnect MAIDR, in
[ChatGPT's usage settings](https://chatgpt.com/settings/usage).

## If it does not connect

- **The command has stopped.** Run `npx maidr chatgpt` again.
- **The browser asks to let the page reach your local network or devices.**
  Allow it. If you blocked it earlier, change it in the browser's site settings.
- **Safari** blocks `https` pages from reaching an address on your computer.
  Use Chrome, Edge or Firefox for charts on the web.
- **The chart is in a frame**, as in some notebooks and dashboards. The page
  around it may not pass on the permission above. Open the chart in its own tab.
- **The page has a content security policy** that does not list the address.
  Only the page's author can change that; an API key may be blocked as well.

## Where your sign-in is kept

In a file only your user account can read: `~/.config/maidr/chatgpt.json`, or
`%APPDATA%\maidr\chatgpt.json` on Windows. The web page never receives it. The
page gets only the connection address, which works on your computer alone.
Anyone who has the address and can run something in your browser could spend
your plan's usage, so do not share it. To get a new address, delete that file
and run the command again.

## Claude and Gemini subscriptions

These cannot be connected this way. Anthropic
[does not permit other apps](https://code.claude.com/docs/en/legal-and-compliance)
to offer Claude.ai sign-in or to use a Free, Pro or Max plan, and Google
[treats the same for Gemini](https://geminicli.com/docs/resources/tos-privacy/)
as a violation of its terms. In the MAIDR chat, use an API key for them.

To talk about charts within your Claude or ChatGPT subscription, use
[maidr-mcp](https://github.com/xability/maidr-mcp), which shows accessible MAIDR
charts inside those apps' own conversations.
