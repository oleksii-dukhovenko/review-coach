# Review Coach

Follow a GitHub pull request from a user's action to the lines that change what they see. Review Coach runs locally and uses Claude to explain the code. You choose which comments to post.

[![A sample review follows a shopper's cart through the shipping calculation, code changes, callers and draft comments](docs/media/demo.gif)](docs/media/demo.mp4)

[Watch the 33-second walkthrough (MP4)](https://raw.githubusercontent.com/oleksii-dukhovenko/review-coach/story-map/docs/media/demo.mp4) · The demo uses a fictional bookshop PR and sample review data.

## Install

For the version shown here, start with a fresh checkout of `story-map`. You'll need Git, [Docker with Compose](https://docs.docker.com/get-docker/), the [GitHub CLI](https://cli.github.com) and [Claude Code](https://docs.claude.com/en/docs/claude-code). On Windows, run these commands in WSL.

```bash
git clone --branch story-map https://github.com/oleksii-dukhovenko/review-coach.git ~/review-coach &&
  bash ~/review-coach/install.sh
```

The installer checks your GitHub login, asks for a Claude token on first use and opens [Review Coach](http://127.0.0.1:4477). Set `REVIEW_COACH_DIR` to the checkout path if you use another folder.

**Already have a checkout?** With your work saved, switch to the branch and rerun the installer. This also updates the Linux helper that opens your editor.

```bash
cd ~/review-coach && git fetch origin && git switch story-map && bash install.sh
```

For subsequent app updates, use **Update available** in Docker. Rerun the installer for changes to the container or the desktop helper.

## Walk through a review

1. **Open a PR in the inbox.** Choose **Prepare** to generate a walkthrough. Automatic preparation is off by default.
2. **Start with the story.** In this example, Maya adds a $12 book to a $38 cart. Follow the calculation from the cart to the shipping rule and back. Click a file and line to open the code.
3. **Step through the change.** Press `n` or `p` to move forward or back. Click a numbered sentence or its linked code to jump. Example values are worked out from the source. Review Coach does not execute the PR to produce them.
4. **Compare both versions.** Choose **Side by side** for synchronized panes with colored connectors, or **Unified** for a single column. The browser remembers the layout.
5. **Trace a function.** Pick a name under **Call stack** and follow possible callers, one at a time. These are source links from a language server. Ctrl+click or Cmd+click a name for references.
6. **Write your review.** Click a line number to comment, or drag across a range. Choose **Show me** on a coaching question to read the explanation. On your own PR, open **Finish**, check the drafts you want to share and choose **Post selected comments**. Confirm before anything goes to GitHub.

[![The shipping threshold highlighted in a side-by-side diff with connecting bands](docs/media/step.png)](docs/media/step.png)

| Follow the code flow | Review all changed files |
| --- | --- |
| [![How the cart and shipping rule work together](docs/media/how-it-runs.png)](docs/media/how-it-runs.png) | [![The file list and side-by-side changes](docs/media/all-files.png)](docs/media/all-files.png) |

### Keyboard and editor

- Press `?` to see shortcuts for the current screen. Use `j` and `k` to move through PRs or code lines, Enter to comment on a focused line and `r` to find references.
- Choose **VS Code**, **Zed** or **Neovim** in the **IDE** dropdown. Press `e` in the reading view to open the change. The browser remembers your choice.
- For Docker on Linux, the installer registers `review-coach://` links on the host. Install your editor's command (`code`, `zed` or `nvim`) and a supported terminal. VS Code and Zed open the checkout and requested file. Neovim opens the diff with Diffview or Git's diff tool.

## Everyday commands

Run these in `~/review-coach`.

- **Stop**: `docker compose down`. **Start**: `docker compose up -d`
- **Logs**: `docker compose logs -f`
- **Wipe everything** (reviews, checkouts, chats): `docker compose down -v`

### If something goes wrong

- **"Could not reach GitHub"** on the page: your GitHub token expired. Run the install command again.
- **"Preparing is paused"**: Claude hit your usage limit. Click "Retry now" later.
- **It won't start**: `cd ~/review-coach && docker compose logs`.
- **"Port 4477 is taken"**: another copy is still running. `docker ps` shows it; `docker stop <name>` frees the port.
- **"Something outside Docker already answers on port 4477"**: a copy started without Docker, e.g. `npm start`. `ss -ltnp | grep 4477` shows it; stop it.
- **"Run the install command" after Update**: that update changes the app's container itself, which the button cannot do. Run the install command once.

<details>
<summary><strong>Run it without Docker, how it works, and settings</strong></summary>

### Run it without Docker

You need Node 24 or newer, git, `gh` logged in, and `claude` logged in.
For exact Ctrl+click in Go and Dart, also install `gopls` and the Dart or Flutter SDK.

```bash
git clone --branch story-map https://github.com/oleksii-dukhovenko/review-coach.git && cd review-coach
npm install && npm run build && npm start     # http://127.0.0.1:4477
```

- `npm run dev`: server with reload, plus Vite on port 4478.
- `npm test`: tests for the parts that do not use AI.
- `scripts/install-service.sh`: start it at login as a systemd user service. The install command stops and disables this service.

### What is inside the Docker image

- git, `gh`, the `claude` CLI, Go with `gopls`, and the Dart SDK.
- Flutter packages from pub.dev are not inside, so Ctrl+click in Flutter code follows the repo's own code only.

### How it works

- Every 5 minutes it asks GitHub through `gh` for review requests and open comments on your PRs.
- The inbox setting **Prepare on its own** controls which PRs are prepared automatically. The queue runs one job at a time.
- PRs are checked out into `~/.cache/review-coach/worktrees`, never your own clones.
- Claude runs as `claude -p` with read-only tools (`Read`, `Grep`, `Glob`), no MCP servers, and no hooks.
- A second Claude, which did not write the review, checks every sentence against the code before you see it.
  - It must quote the code that proves each claim. The app looks up every quote; an invented one removes the claim.
  - Wrong claims are corrected. Claims it cannot prove are removed. The overview says how many the walkthrough lost.
  - This adds a Claude run to every Prepare, Update and user story, so each takes longer and uses more of your limit.
  - Chat answers are told to read the code first, but get no second check. Agent Desk's comments are not checked either.
- A usage-limit error pauses preparing until you click "Retry now".
- A PR that gets new commits is marked "Out of date". Click "Update".
  - Or tick "Update on its own" on that PR, in the inbox or on its page. It is off by default for every PR.
  - When on, each GitHub check (every 5 minutes) updates that PR if it fell behind. A failed update waits for you.
- Update rewrites only what changed, then checks every claim again:
  - files whose changes only shifted lines keep their notes and questions, moved to the new lines, unless a claim is no longer true;
  - files with new changes go back to Claude, with their old stops, so still-valid questions keep their ids;
  - your answers, "Reviewed" checks, and draft comments carry over. Comments follow their line of code;
    if that code changed, the comment goes in the review summary instead;
  - comment triage looks only at threads that are new or got a reply.
- The page keeps showing your review while an update runs. A "Since you last looked" box says what changed.
- "Start over" at the top of a PR writes everything again from scratch.

### Make it yours

Claude receives review context including the PR diff, applicable rules, past review comments and any linked ticket it can read. Check your rules files for sensitive information before connecting them.

- **Your rules, in Docker**: the install command lets the app read `~/.claude/CLAUDE.md`, `~/AGENTS.md`, `~/.config/review-coach/profile.md` and Agent Desk's folder, read-only. It skips missing ones.
  - Run it again after adding one of these files. After editing one, run `docker compose restart`.
- **Who you are**: one line, so explanations fit your level.
  - `REVIEW_COACH_ABOUT_ME` in `.env`.
  - Or `~/.config/review-coach/profile.md`. Without Docker, `REVIEW_COACH_PROFILE` can point at another file.
- **How you like things explained, and your code rules**: all of `~/AGENTS.md` (`REVIEW_COACH_RULES_FILE`) and `~/.claude/CLAUDE.md` (`REVIEW_COACH_GLOBAL_RULES_FILE`). Missing files are fine.
- **Linear tickets**: put `LINEAR_API_KEY` in `.env`. The coach then compares each PR with the ticket in its title or body.
- **Your past comments**: once a day, the app reads review comments you left on the same owner's PRs. The coach looks for the same kinds of problem.
- **Agent Desk**: when that app has reviewed the same commit, its comments show beside the code. Add each one to your review or dismiss it.
  - `REVIEW_COACH_AGENT_DESK_DB`: its database. Default `~/.local/share/agent-desk/agent-desk.db`.
- **Learned concepts**: `REVIEW_COACH_CONCEPTS_DIR`. Default is the Obsidian folder `Documents/Obsidean/Round 2 POS/Code Reviews/Concepts` if it exists, else `~/.cache/review-coach/concepts`.
- **Faster first checkouts**: `REVIEW_COACH_PROJECTS_DIR`, a folder with your local clones. Default `~/ROUND_2_PROJECTS`.

### Settings

- `REVIEW_COACH_PORT`: default `4477`.
- `REVIEW_COACH_REPOS`: only watch these repos, comma-separated, e.g. `bookshop/store,bookshop/checkout`. Empty watches all.
- `REVIEW_COACH_DATA_DIR`: where checkouts and the database live. Default `~/.cache/review-coach`.
- `REVIEW_COACH_MODEL`: Claude model for walkthroughs and questions. Default is your Claude Code default.
- `REVIEW_COACH_TERMINAL`: terminal for the editor launcher, e.g. `ptyxis`, `kitty`, `alacritty`. Default is the first one installed. With Docker, `.env` does not set it: `review-coach-open` on your computer reads it.
- `FLUTTER_ROOT`, `PUB_CACHE`: where Dart packages live. Defaults are `~/flutter` and `~/.pub-cache`.
- Language servers need `gopls` and `dart` on the service's `PATH`. The TypeScript server ships with this project.
- Dart checkouts get a generated `.dart_tool/package_config.json` from the lockfile and pub cache, so no network `pub get` is needed.

</details>
