const { execFile } = require("child_process");
const { promisify } = require("util");
const execFileAsync = promisify(execFile);

async function git(cwd, args) {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout.trim();
}

async function isGitRepo(cwd) {
  try {
    await git(cwd, ["rev-parse", "--is-inside-work-tree"]);
    return true;
  } catch {
    return false;
  }
}

async function hasRemote(cwd) {
  try {
    const out = await git(cwd, ["remote"]);
    return out.trim().length > 0;
  } catch {
    return false;
  }
}

async function pull(folderPath) {
  if (!(await isGitRepo(folderPath))) {
    return { status: "not-a-repo" };
  }
  if (!(await hasRemote(folderPath))) {
    return { status: "no-remote" };
  }
  try {
    const out = await git(folderPath, ["pull"]);
    if (/already up to date/i.test(out)) {
      return { status: "up-to-date" };
    }
    return { status: "pulled" };
  } catch (err) {
    const text = err.stdout || err.stderr || err.message || "";
    if (/conflict/i.test(text)) {
      return { status: "conflict", message: text };
    }
    return { status: "error", message: text };
  }
}

/**
 * Commits (and pushes, if a remote exists) everything in `folderPath`.
 * `initConfirmed` should be true only after the caller has already asked
 * the user whether to run `git init` on a non-repo folder -- this
 * function itself never prompts, so it can run cleanly from an IPC handler.
 * Returns a result object describing exactly what happened, since there
 * are several distinct non-error outcomes (nothing to commit, no remote,
 * push failed but commit succeeded) that the UI should message differently.
 */
async function commitAndPush(folderPath, message, initConfirmed) {
  if (!(await isGitRepo(folderPath))) {
    if (!initConfirmed) {
      return { status: "needs-init" };
    }
    try {
      await git(folderPath, ["init"]);
    } catch (err) {
      return { status: "error", stage: "init", message: err.message };
    }
  }

  try {
    await git(folderPath, ["add", "-A"]);
    await git(folderPath, ["commit", "-m", message]);
  } catch (err) {
    const text = err.stdout || err.stderr || err.message || "";
    if (/nothing to commit/i.test(text)) {
      return { status: "nothing-to-commit" };
    }
    return { status: "error", stage: "commit", message: text };
  }

  if (!(await hasRemote(folderPath))) {
    return { status: "committed-no-remote" };
  }

  try {
    await git(folderPath, ["push"]);
    return { status: "committed-pushed" };
  } catch (err) {
    const text = err.stdout || err.stderr || err.message || "";
    return { status: "committed-push-failed", message: text };
  }
}

module.exports = { commitAndPush, pull };
