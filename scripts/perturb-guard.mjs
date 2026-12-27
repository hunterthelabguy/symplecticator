#!/usr/bin/env node
//
// perturb-guard.mjs: the PreToolUse hook /perturb registers from its frontmatter, for every tool, active from
// invocation to the end of that session. It lets through a named list of safe tools and refuses every other tool, MCP
// tools included (exit 2, reason on stderr). Of the safe tools, Edit, MultiEdit, Write and NotebookEdit are refused
// on a protected path, Skill runs only frames, the browser's computer tool only takes screenshots, and Bash is
// parsed. Protected paths: the owner's config under ~/.claude (frames included), each checkout's .claude settings,
// the working repo's git config and hooks folder (core.hooksPath followed), and any repo's .git/config and
// .git/hooks. In Bash it refuses:
// - pushes to the default branch (origin/HEAD's, else main) and to main and master always, force pushes, --all,
//   --mirror, glob refspecs and push options it does not know,
//   and a push with no refspec when git config (any file) sets a push refspec, a mirror or a wider push.default;
// - gh pr merge, and deleting a remote branch outside showcase/;
// - git aliases (-c alias.*, an alias in config, GIT_CONFIG_* and --config-env), -c options that move a push or
//   the hooks (remote.*.push, remote.*.mirror, push.default, branch.*.merge, core.hooksPath, hook.*, and pull.rebase
//   and branch.*.rebase), git config writes, and
//   git remote add, rename, remove, set-head, set-branches and set-url, and writes to a remote-tracking ref
//   (symbolic-ref, update-ref, branch -r -d), since origin/HEAD names the default branch;
// - git subcommands that make commits or tags from other commits, a patch or stdin (cherry-pick, revert, rebase,
//   am, quiltimport, replace, replay, history, filter-branch, fast-import, mktag, subtree, citool, gui, svn, p4,
//   cvsimport, cvsserver, archimport, a pull that rebases, send-pack, http-push and the remote-* transport helpers
//   (past the push checks),
//   hash-object -t commit|tag, notes copy, commit or notes -C/-c, commit --squash/--fixup, commit-tree with no -m
//   or -F); before every other one that makes a commit or tag (commit, merge, pull,
//   commit-tree, tag, stash, notes) it runs commit-scan.sh beside it, on the parsed messages, any -F file and the
//   raw command, and refuses git commit -F - (a message from stdin is not scanned);
// - writes to or removal of protected paths by redirects, tee, cp, mv, rm, sed -i and git's tree writers, checked
//   in the starting folder and every folder a cd names; any other command (ln, truncate, install, dd of=, touch,
//   chmod, mkdir...) whose words name a protected path, readers (cat, ls, grep...) and an interpreter's own script
//   excepted; find with an action, rsync and git clean when they name or run in a folder holding one;
// - a push or a scanned git command after any command but a cd bash keeps (top level, ended by &&, ; or a newline)
//   in the same call, a substitution's command included (the scan reads the repo before the call runs), one after a
//   cd the guard cannot place, where git cannot answer, or with --git-dir, --work-tree or GIT_DIR; and a call with
//   a quote or substitution left open.
// Paths compare in both their written and their real spelling (8.3 names, junctions and symlinks resolved); ~,
// $HOME and $USERPROFILE expand.
// It is a tripwire for accidents, not a sandbox. Out of scope, so let through:
// - code run from a string: eval, bash -c and sh -c, node -e and other inline code, git submodule foreach, and
//   scripts Claude writes;
// - commands run by another: xargs git (and xargs with any writer), gh api, which can merge or push, and git's own
//   runners: git submodule and submodule--helper (foreach), for-each-repo, bisect (run), difftool,
//   difftool--helper and mergetool (their tools), remote-ext (ext:: remotes);
// - spellings bash expands that the parse reads literally: $'..' quoting, brace expansion ({main,}) and paths in a
//   variable ($f; a path built by $(...) or backticks refuses);
// - files written through a command's own output option that the guard does not model: --output of git diff,
//   diff-files, diff-index, diff-tree, log, show, whatchanged, range-diff and format-patch; --template of git init,
//   init-db and clone (hooks copied in), and clone's -c (the new repo's config); the file named by git archive -o,
//   merge-file and interpret-trailers --in-place; rsync --remove-source-files (a source removed) and the like; archives unpacked
//   into a folder (tar -C, unzip -d); and a path stuck to a short option (curl -o<path>);
// - moves the guard does not follow: pushd, popd, a bare cd and cd -;
// - git commands that overwrite tracked protected files without naming them (checkout ., reset --hard, stash pop).
//
// Fails closed: input it cannot read and any error it throws exit 2, since Claude Code lets a hook's other exit
// codes through.

import { readFileSync, writeFileSync, mkdtempSync, rmSync, realpathSync, statSync, existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WIN = process.platform === 'win32';
const HOME = homedir();
const CLAUDE = join(HOME, '.claude');
const HERE = dirname(fileURLToPath(import.meta.url));
// Under the hook's own timeout (30 s in the frontmatter), so the guard refuses before Claude Code stops it.
const SCAN_TIMEOUT_MS = Number(process.env.PERTURB_SCAN_TIMEOUT_MS) || 20000;

class Refusal extends Error {}
function refuse(what, why) {
  throw new Refusal(`perturb-guard: refused ${what}: ${why}. Ask the owner; if you approve, run it yourself.`);
}

// The tools let through, by what the guard checks: read (nothing), write (the path), bash (the parse), skill
// (frames only), look (the browser's computer tool: screenshot and zoom only), free (nothing to check). Every
// other tool is refused, the browser's clicks, typing, form input, page scripts and preview_start included.
const SAFE = {
  Read: 'read', Grep: 'read', Glob: 'read',
  Edit: 'write', MultiEdit: 'write', Write: 'write', NotebookEdit: 'write',
  Bash: 'bash',
  Skill: 'skill',
  TodoWrite: 'free', AskUserQuestion: 'free', ToolSearch: 'free', WebSearch: 'free', WebFetch: 'free',
  mcp__ccd_turn__update_plan: 'free', mcp__ccd_turn__wrap_up: 'free',
  mcp__Claude_Browser__navigate: 'read', mcp__Claude_Browser__read_page: 'read',
  mcp__Claude_Browser__get_page_text: 'read', mcp__Claude_Browser__find: 'read',
  mcp__Claude_Browser__resize_window: 'read', mcp__Claude_Browser__tabs_context: 'read',
  mcp__Claude_Browser__computer: 'look',
};
const LOOKS = new Set(['screenshot', 'zoom']);

// A path as the shell meant it: ~, $HOME and ${HOME} expanded, Git Bash's /c/... read as C:/... on Windows (and
// /c alone as C:/, not the current folder on C:), its other mount paths (/tmp/..., /proc/cygdrive/...) read through
// its own cygpath unless asked for a Windows tool's reading (on the current drive), made absolute. / alone stays as
// written, read as the drive's root, the wider of its two readings.
function toPath(p, cwd, mounts = true) {
  let s = String(p).replace(/^(~|\$HOME|\$\{HOME\}|\$USERPROFILE|\$\{USERPROFILE\})(?=$|[\\/])/,
    (m) => (m.includes('USERPROFILE') ? process.env.USERPROFILE ?? m : HOME));
  if (WIN) s = s.replace(/^\/([a-zA-Z])(?:\/|$)/, '$1:/');
  if (mounts && WIN && /^\/[^/]/.test(s)) s = mount(s);
  return resolve(cwd, s);
}
// Through bash, which puts Git's cygpath on the path; with no answer the path stays as written.
const mounted = new Map();
function mount(s) {
  if (!mounted.has(s)) {
    const r = spawnSync('bash', ['-c', 'cygpath -w -- "$1"', 'cygpath', s], { encoding: 'utf8' });
    mounted.set(s, r.stdout?.trim() || s);
  }
  return mounted.get(s);
}
// The real path of the longest part of s that exists, with the rest added back: 8.3 short names, junctions and
// symlinks resolved, so those spellings of one file compare equal.
function real(s) {
  let head = s;
  const rest = [];
  for (;;) {
    try { return join(realpathSync.native(head), ...rest); } catch {}
    const up = dirname(head);
    if (up === head) return s;
    rest.unshift(basename(head));
    head = up;
  }
}
// A spelling in the one form paths compare in: forward slashes, lower case on Windows.
function form(s) {
  const f = s.replace(/\\/g, '/');
  return WIN ? f.toLowerCase() : f;
}
// The same path in both spellings it compares in: as written (made absolute) and real. A path is protected when any
// of its spellings meets any spelling of a rule: the real one alone would miss removing a folder that holds a link
// to config, since the rule then names the link's target. On Windows a drive-less mount path is read both ways, as
// bash reads it (through cygpath) and as a Windows tool does (on the current drive), since the guard checks both.
function spellings(p, cwd) {
  return [...new Set([toPath(p, cwd), toPath(p, cwd, false)].flatMap((s) => [form(s), form(real(s))]))];
}

function git(cwd, ...args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}
const short = (ref) => ref.replace(/^refs\/heads\//, '');
// origin's HEAD, else main (the spec's fallback, kept as written).
function defaultBranch(repo) {
  const ref = git(repo, 'symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD');
  return ref ? ref.slice(ref.indexOf('/') + 1) : 'main';
}
const currentBranch = (repo) => short(git(repo, 'symbolic-ref', '-q', 'HEAD'));

function protectedRules(cwd) {
  const rules = ['settings.json', 'settings.local.json', 'CLAUDE.md', 'PERSONAL-ADDENDUM.md', 'scan-patterns.local']
    .map((f) => ({ paths: spellings(join(CLAUDE, f), cwd) }));
  for (const d of [join(CLAUDE, 'scripts'), join(CLAUDE, 'skills', 'perturb'), join(CLAUDE, 'skills', 'frames')]) {
    rules.push({ paths: spellings(d, cwd), tree: true });
  }
  // The working repo's git config and hooks, the hooks folder as git resolves it (core.hooksPath included): a
  // push refspec or alias in config, or a hook, acts where the guard cannot see. Marked gitdir: git clean never
  // touches them.
  const gp = git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir', '--git-dir', '--git-path', 'hooks').split('\n');
  if (gp.length === 3) {
    const [common, gd, hooks] = gp;
    rules.push({ paths: spellings(join(common, 'config'), cwd), gitdir: true },
      { paths: spellings(join(gd, 'config.worktree'), cwd), gitdir: true },
      { paths: spellings(hooks, cwd), tree: true, gitdir: true });
  }
  // Every checkout of the working repo, the main one and each worktree.
  for (const line of git(cwd, 'worktree', 'list', '--porcelain').split('\n')) {
    if (!line.startsWith('worktree ')) continue;
    for (const f of ['settings.json', 'settings.local.json']) rules.push({ paths: spellings(join(line.slice(9), '.claude', f), cwd) });
  }
  return rules;
}
// Any repo's git config and hooks, by spelling: the guard asks git only about the working repo. Also origin/HEAD's
// file and packed-refs, which hold the default branch the guard reads.
const GITDIR_RE = /\/\.git\/(?:config(?:\.worktree)?$|hooks(?:\/|$)|worktrees\/[^/]+\/config\.worktree$|refs\/remotes\/[^/]+\/HEAD$|packed-refs$)/i;
function isProtected(p, cwd, rules) {
  const ts = spellings(p, cwd);
  return ts.some((t) => GITDIR_RE.test(t)) || rules.some((r) => r.paths.some((q) => ts.some((t) => t === q || (r.tree && t.startsWith(q + '/')))));
}
// Removing a folder removes what is under it; the root holds everything.
function holdsProtected(p, cwd, rules) {
  return isProtected(p, cwd, rules) || spellings(p, cwd).some((t) => {
    const base = t.endsWith('/') ? t : t + '/';
    return rules.some((r) => r.paths.some((q) => q.startsWith(base)));
  });
}
// A path with a glob: its literal parent, if protected, or a protected path under that parent whose next name the
// first globbed name could match (a leading dot only by a leading dot, as bash expands it).
function globHits(p, cwd, rules) {
  const s = String(p).replace(/\\/g, '/');
  const cut = s.lastIndexOf('/', s.search(/[*?[]/));
  const parent = cut < 0 ? '.' : s.slice(0, cut) || '/';
  const name = s.slice(cut + 1).split('/')[0];
  if (isProtected(parent, cwd, rules)) return true;
  const body = name.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\[!/g, '[^');
  const re = new RegExp(`^${name.startsWith('.') ? '' : '(?!\\.)'}${body}$`, WIN ? 'i' : '');
  return spellings(parent, cwd).some((t) => {
    const base = t.endsWith('/') ? t : t + '/';
    return rules.some((r) => r.paths.some((q) => q.startsWith(base) && re.test(q.slice(base.length).split('/')[0])));
  });
}
const hasGlob = (p) => /[*?[]/.test(p);

// A redirection operator, kept as its own token so no word can pass for one.
class Redir { constructor(op) { this.op = op; } }
const isRedir = (t) => t instanceof Redir;
const WRITE_OPS = new Set(['>', '>>', '>|', '&>', '&>>', '<>', '>&']);

// From the newline at i, skip a heredoc body to its delimiter line; return the index of that line's newline.
function skipBody(cmd, i, h) {
  let start = i + 1;
  while (start <= cmd.length) {
    let end = cmd.indexOf('\n', start);
    if (end < 0) end = cmd.length;
    const line = cmd.slice(start, end);
    if ((h.strip ? line.replace(/^\t+/, '') : line) === h.delim) return end;
    start = end + 1;
  }
  return cmd.length;
}

// A shell command split into simple commands (on newlines, ;, &, |, parentheses) of tokens, quotes removed;
// redirections are Redir tokens, a descriptor number before one dropped. A # that starts a word begins a comment;
// a heredoc body is skipped to its delimiter line; a backslash before a newline joins the lines. Inside double
// quotes a backslash escapes only what bash lets it escape. The commands inside $(...), backticks, <(...) and
// >(...), quoted or not, are parsed as commands of their own, marked sub, and listed before the command that
// holds them, since bash runs them first; their text stays in the word. $((...)) parses the same way, so a << in
// it reaches no further than its closing parentheses. A quote or substitution left open refuses. Each simple
// command records the separator that ends it (&&, ||, | for | and |&, &, ;, a parenthesis, a newline or the end)
// and whether it sits inside parentheses.
function segments(cmd) {
  const segs = [];
  parse(cmd, 0, null, segs);
  return segs;
}
// Parse from i to the closer (null for the whole command, ')' or a backtick for a substitution); return the
// closer's index, or the command's length if there is none.
function parse(cmd, i, closer, segs) {
  let toks = [], cur = '', has = false, quoted = false, q = null, wantDelim = null, depth = 0;
  const here = [];
  const endTok = () => {
    if (has) {
      if (wantDelim) { wantDelim.delim = cur; wantDelim.quoted = quoted; here.push(wantDelim); wantDelim = null; }
      toks.push(cur);
    }
    cur = '';
    has = false;
    quoted = false;
  };
  const endSeg = (sep) => {
    endTok();
    if (toks.length) segs.push(Object.assign(toks, { sub: closer !== null, paren: depth > 0, sep }));
    toks = [];
  };
  // A substitution starting at j: its commands parsed, its text added to the word; returns its end.
  const subst = (j) => {
    const end = cmd[j] === '`' ? parse(cmd, j + 1, '`', segs) : parse(cmd, j + 2, ')', segs);
    if (end >= cmd.length) refuse('a command with a substitution left open', 'the guard cannot tell where it ends');
    cur += cmd.slice(j, end + 1);
    has = true;
    return end;
  };
  for (; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) {
      if (c === q) q = null;
      else if (c === '\\' && q === '"' && cmd[i + 1] === '\n') i++;
      else if (c === '\\' && q === '"' && i + 1 < cmd.length && '$`"\\'.includes(cmd[i + 1])) cur += cmd[++i];
      else if (q === '"' && (cmd.startsWith('$(', i) || c === '`')) i = subst(i);
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') { q = c; has = true; quoted = true; continue; }
    if (c === '\\' && cmd[i + 1] === '\n') { i++; continue; }
    if (c === '\\' && i + 1 < cmd.length) { cur += cmd[++i]; has = true; quoted = true; continue; }
    if (c === '`' && closer === '`') { endSeg('`'); return i; }
    if (cmd.startsWith('$(', i) || c === '`' || /^[<>]\(/.test(cmd.slice(i, i + 2))) { i = subst(i); continue; }
    if (c === '#' && !has) { while (i + 1 < cmd.length && cmd[i + 1] !== '\n') i++; continue; }
    if (c === '\n') {
      endSeg('\n');
      wantDelim = null;
      for (const h of here) i = skipBody(cmd, i, h);
      here.length = 0;
      continue;
    }
    const op = /^(&>>|&>|>>|>\||>&|>|<<<|<<-|<<|<&|<>|<)/.exec(cmd.slice(i, i + 3));
    if (op) {
      if (has && /^[0-9]+$/.test(cur)) { cur = ''; has = false; } else endTok();
      const r = new Redir(op[1]);
      toks.push(r);
      if (op[1] === '<<' || op[1] === '<<-') wantDelim = r.h = { strip: op[1] === '<<-' };
      i += op[1].length - 1;
      continue;
    }
    if (c === ')' && closer === ')' && depth === 0) { endSeg(')'); return i; }
    if (';&|()'.includes(c)) {
      // A parenthesis ends the command before it at the depth outside it, and one inside it at the depth inside.
      const two = cmd.slice(i, i + 2);
      const sep = two === '&&' || two === '||' ? two : two === '|&' ? '|' : c;
      endSeg(sep);
      if (two === '&&' || two === '||' || two === '|&') i++;
      if (c === '(') depth++;
      if (c === ')' && depth > 0) depth--;
      continue;
    }
    if (/\s/.test(c)) { endTok(); continue; }
    cur += c;
    has = true;
  }
  if (q) refuse('a command with a quote left open', 'the guard cannot tell where it ends; for a long commit message, write it to a file and use -F');
  endSeg('end');
  return cmd.length;
}
// A substitution that only reads a heredoc with a quoted delimiter, as in "$(cat <<'EOF' ... EOF)": it runs
// nothing and expands nothing, so it may come before a commit.
const readsHeredoc = (toks) => toks.sub && toks.length === 3 && toks[0] === 'cat' && isRedir(toks[1]) && toks[1].h?.quoted === true;
// Reserved words that run the command after them.
const PREFIX = new Set(['{', 'if', 'then', 'elif', 'else', 'do', 'while', 'until', '!']);
// Wrappers that run the command after them, with their options that take a value.
const WRAP = {
  env: /^(-u|--unset|-C|--chdir|-S|--split-string)$/, timeout: /^(-s|--signal|-k|--kill-after)$/,
  nice: /^(-n|--adjustment)$/, sudo: /^(-u|--user|-g|--group)$/, exec: /^-a$/, command: null, builtin: null, time: null, nohup: null,
};

// The command's words: redirections and their targets dropped, then leading reserved words, env assignments and
// wrappers with their options (and timeout's duration). Marked reserved when a reserved word but { was dropped (the
// command may not run, or runs negated), and wrapped when a wrapper that runs a program was (bash runs a cd then as
// a program of its own, so it moves nothing); command, builtin and time run the builtin itself.
const RUNS_BUILTIN = new Set(['command', 'builtin', 'time']);
function words(toks) {
  const w = toks.filter((t, i) => !isRedir(t) && !isRedir(toks[i - 1]));
  w.assigns = [];
  for (;;) {
    const h = w[0];
    if (PREFIX.has(h) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(h ?? '')) {
      if (PREFIX.has(h) && h !== '{') w.reserved = true;
      else if (!PREFIX.has(h)) w.assigns.push(h);
      w.shift();
      continue;
    }
    if (!Object.hasOwn(WRAP, h ?? '')) return w;
    if (!RUNS_BUILTIN.has(h)) w.wrapped = true;
    w.shift();
    while (w.length && /^-./.test(w[0])) {
      const o = w.shift();
      if (o === '--') break;
      if (WRAP[h]?.test(o)) w.shift();
    }
    if (h === 'timeout') w.shift();
  }
}

// Paths the command writes, paths it removes (rm's arguments, mv's sources), and folders a recursive cp fills.
function targets(toks) {
  const writes = [], removes = [], fills = [];
  toks.forEach((t, i) => {
    const to = toks[i + 1];
    if (isRedir(t) && WRITE_OPS.has(t.op) && typeof to === 'string' && !(t.op === '>&' && /^([0-9]+|-)$/.test(to))) {
      writes.push(to);
    }
  });
  const [cmd, ...args] = words(toks);
  const plain = args.filter((a) => !a.startsWith('-'));
  if (cmd === 'tee') writes.push(...plain);
  if (cmd === 'cp' || cmd === 'mv') {
    // The destination is -t's folder, else the last word; each source lands in it under its own name.
    let dest = null;
    const srcs = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-t' || a === '--target-directory') dest = args[++i];
      else if (a.startsWith('--target-directory=')) dest = a.slice(19);
      else if (/^-t./.test(a)) dest = a.slice(2);
      else if (!a.startsWith('-')) srcs.push(a);
    }
    if (dest == null) dest = srcs.pop();
    const landed = dest == null ? [] : srcs.map((s) => `${dest.replace(/[\\/]+$/, '')}/${basename(s)}`);
    if (dest != null) writes.push(dest, ...landed);
    // cp -r, -R or -a copies each source folder whole, so what lands may hold protected config.
    if (cmd === 'cp' && args.some((a) => a === '--recursive' || a === '--archive' || (/^-[a-zA-Z]*[rRa]/.test(a) && !a.startsWith('-t')))) {
      fills.push(...landed);
    }
    if (cmd === 'mv') removes.push(...srcs);
  }
  if (cmd === 'rm') removes.push(...plain);
  // Every plain word, the script included (a script names no protected path), since sed -i edits each file.
  if (cmd === 'sed' && args.some((a) => /^-i/.test(a) || a.startsWith('--in-place'))) writes.push(...plain);
  return { writes, removes, fills };
}

// git's own options before the subcommand: -C's folder, -c's name=value pairs, and the other options' names. The
// options that take the next word as their value are skipped with it, so the value is not read as the subcommand.
const GIT_VALUED = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env']);
function gitArgs(w) {
  let i = 0, dir = null;
  const cfg = [], opts = [];
  while (i < w.length && w[i].startsWith('-')) {
    const o = w[i];
    if (GIT_VALUED.has(o)) {
      if (o === '-C') dir = w[i + 1]; else if (o === '-c') cfg.push(w[i + 1] ?? '');
      opts.push(o);
      i += 2;
    } else { opts.push(o.split('=')[0]); i += 1; }
  }
  return { sub: w[i], rest: w.slice(i + 1), dir, cfg, opts };
}

// -c names that change where a push goes, add an alias or move the hooks: refused, since the guard reads none.
// include.path and includeIf.*.path pull in a file that may set any of them.
// hook.* sets a config hook (git 2.54); pull.rebase and branch.*.rebase turn a pull into a rebase.
const CFG_KEYS = /^(alias\..+|remote\..+\.(push|mirror)|push\.default|branch\..+\.(merge|rebase)|core\.hookspath|include\..+|includeif\..+|hook\..+|pull\.rebase)$/;
// A subcommand that config names as an alias and that is not one of git's own commands (git ignores an alias that
// shadows one). The command list is asked for only when an alias answers.
let gitCmds = null;
function isAlias(repo, sub) {
  if (!git(repo, 'config', '--get', `alias.${sub}`)) return false;
  gitCmds ??= new Set(git(repo, '--list-cmds=main,others').split('\n'));
  return !gitCmds.has(sub);
}
// git config with no read option and a name and a value, or any option or verb that writes.
function configWrites(a) {
  if (['set', 'unset', 'rename-section', 'remove-section', 'edit'].includes(a[0])) return true;
  if (['get', 'list'].includes(a[0])) return false;
  let pos = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (/^(--get(-all|-regexp|-urlmatch|-color|-colorbool)?|--list|-l)$/.test(x)) return false;
    if (/^(--add|--replace-all|--unset(-all)?|--rename-section|--remove-section|--edit|-e)$/.test(x)) return true;
    if (/^(-f|--file|--blob|--type|--default|--comment|--value)$/.test(x)) i++;
    else if (!x.startsWith('-')) pos++;
  }
  return pos >= 2;
}
// Every git subcommand by what the guard does with it, so perturb-guard.test.mjs can fail on one git lists
// (git --list-cmds=main) that is missing here. A subcommand missing here is let through like harmless at runtime.
// - scan: makes a commit or tag from a message the guard reads; commit-scan.sh runs first (objectKind narrows tag,
//   stash and notes to the forms that make one).
// - refuse: makes commits or tags the guard cannot scan (from other commits, a patch, stdin or a GUI), or pushes
//   past the push checks (send-pack, http-push); --abort and --quit pass. hash-object only with -t commit or tag.
// - push: checked for where a push goes (push's refspecs and config); config writes refused, remote's verbs that
//   write it, and writes to a remote-tracking ref by symbolic-ref, update-ref and branch -r (set-head, rename and
//   those move origin/HEAD, which the guard reads as the default branch).
// - out: can do what the ruling names by a route the header lists as out of scope.
// - harmless: makes no commit or tag and moves no push. Its paths are still checked (redirects, tree writers such
//   as checkout and reset, git clean); what else it does is not the guard's.
// The Linux and macOS names (svn, p4, cvsimport, credential-osxkeychain...) are listed though Git for Windows lacks
// them; an extra name never fails the test.
const GIT_CLASSES = {
  scan: 'commit commit-tree merge notes pull stash tag',
  refuse: `am archimport cherry-pick citool cvsimport cvsserver fast-import remote-fd remote-ftp remote-ftps remote-http
    remote-https filter-branch filter-repo gui gui.tcl hash-object
    history http-push mktag p4 quiltimport rebase replace replay revert send-pack subtree svn`,
  push: 'branch config push remote symbolic-ref update-ref',
  out: `archive bisect clone diff diff-files diff-index diff-tree difftool difftool--helper for-each-repo format-patch init
    init-db interpret-trailers log merge-file mergetool range-diff remote-ext show submodule submodule--helper whatchanged`,
  harmless: `add annotate apply backfill blame bugreport bundle cat-file check-attr check-ignore
    check-mailmap check-ref-format checkout checkout--worker checkout-index cherry clean column commit-graph
    count-objects credential credential-cache credential-cache--daemon credential-gnome-keyring credential-libsecret
    credential-netrc credential-osxkeychain credential-store credential-wincred cvsexportcommit daemon
    describe diagnose diff-pairs fast-export fetch fetch-pack fmt-merge-msg for-each-ref format-rev fsck fsck-objects
    fsmonitor--daemon gc get-tar-commit-id grep gui--askpass gui--askyesno help hook http-backend http-fetch
    imap-send index-pack instaweb jump last-modified ls-files ls-remote ls-tree mailinfo mailsplit
    maintenance merge-base merge-index merge-octopus merge-one-file merge-ours merge-recursive
    merge-recursive-ours merge-recursive-theirs merge-resolve merge-subtree merge-tree mergetool--lib mktree
    multi-pack-index mv name-rev pack-objects pack-redundant pack-refs patch-id pickaxe prune prune-packed
    read-tree receive-pack reflog refs
    remote-testsvn repack repo request-pull rerere reset restore rev-list rev-parse rm send-email sh-i18n
    sh-i18n--envsubst sh-setup shell shortlog show-branch show-index show-ref sparse-checkout stage status
    stripspace survey switch unpack-file unpack-objects update update-index
    update-server-info upload-archive upload-archive--writer upload-pack url-parse var verify-commit verify-pack
    verify-tag
    version web--browse worktree write-tree`,
};
const GIT_SUBS = new Map(Object.entries(GIT_CLASSES).flatMap(([k, v]) => v.trim().split(/\s+/).map((s) => [s, k])));
// What a git subcommand does about commit and tag objects, from GIT_SUBS: 'scan', 'refuse', or null.
function objectKind(sub, a) {
  const pos = a.filter((x) => !x.startsWith('-'));
  const cls = GIT_SUBS.get(sub);
  if (cls === 'refuse' && sub !== 'hash-object') return a.includes('--abort') || a.includes('--quit') ? null : 'refuse';
  if (sub === 'hash-object') {
    // -t in a cluster of short options too (-wt commit, -wtcommit).
    return a.some((x, i) => /^(commit|tag)$/.test(x) && /^(-[a-zA-Z]*t|--type)$/.test(a[i - 1] ?? '') || /^(-[a-zA-Z]*t|--type=)(commit|tag)$/.test(x)) ? 'refuse' : null;
  }
  if (cls !== 'scan') return null;
  if (sub === 'tag') return pos.length && !a.some((x) => /^(-l|--list|-d|--delete|-v|--verify|-n\d*|--column|--sort|--format|--(no-)?contains|--points-at|--(no-)?merged)(=|$)/.test(x)) ? 'scan' : null;
  if (sub === 'stash') return ['list', 'show', 'pop', 'apply', 'drop', 'clear', 'branch'].includes(pos[0]) ? null : 'scan';
  if (sub === 'notes') {
    const verb = pos.find((x) => ['list', 'add', 'copy', 'append', 'edit', 'show', 'merge', 'remove', 'prune', 'get-ref'].includes(x));
    if (verb === 'copy') return 'refuse';
    return !verb || ['list', 'show', 'get-ref'].includes(verb) ? null : 'scan';
  }
  return 'scan';
}
// git commands that write the working tree from the index or a commit: a protected path they name is refused.
const TREE_WRITERS = new Set(['checkout', 'restore', 'reset', 'rm', 'mv', 'apply', 'checkout-index']);

// git push's options the guard knows: those that take a value (the next word, or after =), and those that take
// none. Any other option refuses, since the guard could not tell what the push would do.
const PUSH_VALUED = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
const PUSH_EQ = /^--(push-option|repo|receive-pack|exec|force-with-lease|signed|recurse-submodules)=/;
const PUSH_FLAGS = new Set(['--all', '--mirror', '-n', '--dry-run', '--porcelain', '-d', '--delete', '--tags',
  '--follow-tags', '--no-follow-tags', '--signed', '--no-signed', '--atomic', '--no-atomic', '-f', '--force',
  '--force-with-lease', '--no-force-with-lease', '--force-if-includes', '--no-force-if-includes', '-u',
  '--set-upstream', '--thin', '--no-thin', '-q', '--quiet', '-v', '--verbose', '--progress', '--no-progress',
  '--no-recurse-submodules', '--verify', '--no-verify', '-4', '--ipv4', '-6', '--ipv6']);
function pushArgs(rest) {
  const flags = [], pos = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--') { pos.push(...rest.slice(i + 1)); break; }
    if (!a.startsWith('-') || a === '-') pos.push(a);
    else if (PUSH_VALUED.has(a)) i++;
    else if (PUSH_EQ.test(a) || PUSH_FLAGS.has(a)) flags.push(a);
    else if (/^-[^-]/.test(a)) {
      // A cluster of short options: o takes the rest of the cluster, or the next word.
      for (let j = 1; j < a.length; j++) {
        if (a[j] === 'o') { if (j === a.length - 1) i++; break; }
        if (!PUSH_FLAGS.has(`-${a[j]}`)) refuse(`git push ${a}`, `the guard does not know the option -${a[j]}`);
        flags.push(`-${a[j]}`);
      }
    } else refuse(`git push ${a}`, 'the guard does not know that option, so it cannot tell what the push would do');
  }
  return { flags, pos };
}

function checkPush(rest, repo) {
  const { flags, pos } = pushArgs(rest);
  if (flags.some((f) => f === '-f' || f === '--force' || f.startsWith('--force-with-lease'))) {
    refuse('a force push', 'force pushes are off under /perturb');
  }
  if (flags.some((f) => f === '--all' || f === '--mirror')) refuse('git push --all or --mirror', 'it would push the default branch');
  const del = flags.includes('-d') || flags.includes('--delete');
  // The default branch origin/HEAD names, and main and master whatever it names: moving or deleting origin/HEAD opens
  // no push to either (owner's ruling, 2026-12-26).
  const def = defaultBranch(repo);
  const guarded = new Set([def, 'main', 'master']);
  const refspecs = pos.slice(1);
  // Config names what is pushed: with no refspec, a push refspec, a mirror, or a push.default that pushes more than
  // the current branch to its own name; a push refspec also maps a refspec with no colon to its destination. From
  // any config file, ~/.gitconfig included.
  const none = refspecs.length === 0;
  if (none || refspecs.some((r) => !r.includes(':'))) {
    for (const line of git(repo, 'config', '--get-regexp', '^(remote\\..*\\.(push|mirror)|push\\.default)$').split('\n')) {
      const [k, v = ''] = line.split(/\s+/);
      if (!k) continue;
      if (k.endsWith('.push') || (none && ((k.endsWith('.mirror') && v === 'true') || (k === 'push.default' && !['simple', 'current', 'nothing'].includes(v))))) {
        refuse(`git push with ${k} ${v} in git config`, 'config, not the command, names where it pushes, so the guard cannot tell; give a refspec with a colon');
      }
    }
  }
  if (none) {
    const cur = currentBranch(repo);
    if (!del && guarded.has(cur)) refuse(`git push on ${cur}`, 'pushes to the default branch, main and master are off under /perturb');
    return;
  }
  for (const r of refspecs) {
    if (r.startsWith('+')) refuse('a force push', `the + refspec ${r} forces it`);
    if (r.includes('*')) refuse(`the glob refspec ${r}`, 'it could push the default branch');
    const colon = r.indexOf(':');
    const src = colon < 0 ? r : r.slice(0, colon);
    const dst = short(colon < 0 ? r : r.slice(colon + 1));
    if (del || (colon >= 0 && src === '')) {
      if (!dst.startsWith('showcase/')) refuse(`deleting remote branch ${dst}`, 'only showcase/ branches may be deleted under /perturb');
      continue;
    }
    const target = dst === 'HEAD' || dst === '@' ? currentBranch(repo) : dst;
    if (guarded.has(target)) refuse(`git push to ${target}`, 'pushes to the default branch, main and master are off under /perturb');
  }
}

// The home folder in each spelling a command may use, so the raw command can be scanned without every path in it
// matching a home path or login name rule.
const homeRe = (() => {
  const fwd = HOME.replace(/\\/g, '/');
  const forms = [HOME, fwd, ...(WIN ? [fwd.replace(/^([A-Za-z]):/, (m, d) => `/${d}`)] : [])];
  return new RegExp(forms.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), WIN ? 'gi' : 'g');
})();

// The scan before a subcommand that makes a commit or tag (objectKind 'scan'). commit and notes -C and -c, and commit
// --squash and --fixup, reuse a message or note the guard cannot read, so they refuse; commit-tree with no -m or -F reads stdin.
function checkScan(sub, rest, repo, command) {
  const msgs = [];
  let file = null;
  const reuses = sub === 'commit' || sub === 'notes';
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (reuses && /^--(re[ue]|squash|fixup)/.test(a)) refuse(`git ${sub} ${a}`, 'it reuses a message the guard cannot scan; use -m or -F <file>');
    if (a === '--message') msgs.push(rest[++i] ?? '');
    else if (a.startsWith('--message=')) msgs.push(a.slice(10));
    else if (/^--file?$/.test(a)) file = rest[++i] ?? ''; // git takes --fil for --file
    else if (/^--file?=/.test(a)) file = a.slice(a.indexOf('=') + 1);
    else if (/^-[a-zA-Z]/.test(a)) {
      // A cluster of short options: m or F takes the rest of the cluster, or the next word.
      const k = a.search(reuses ? /[mFCc]/ : /[mF]/);
      if (k < 0) continue;
      if (/[Cc]/.test(a[k])) refuse(`git ${sub} ${a}`, 'it reuses a message the guard cannot scan; use -m or -F <file>');
      const v = k < a.length - 1 ? a.slice(k + 1) : rest[++i] ?? '';
      if (a[k] === 'm') msgs.push(v); else file = v;
    }
  }
  if (sub === 'commit-tree' && !msgs.length && file === null) refuse('git commit-tree with no -m or -F', 'it reads its message from stdin, which is not scanned');
  if (file === '-' || file === '/dev/stdin') refuse(`git ${sub} -F -`, 'a message from stdin is not scanned; use -m or -F <file>');
  if (file !== null) {
    const p = toPath(file, repo); // git -C runs git in that folder, so -F is relative to it
    try { msgs.push(readFileSync(p, 'utf8')); } catch { refuse(`git ${sub} -F ${file}`, `no message file at ${p} to scan`); }
  }
  // The raw command too: a message the parse does not read, such as one after git's abbreviation --mess, is still
  // scanned.
  msgs.push(command.replace(homeRe, '~'));
  const tmp = mkdtempSync(join(tmpdir(), 'perturb-msg-'));
  let r;
  try {
    writeFileSync(join(tmp, 'message'), msgs.join('\n\n'));
    r = spawnSync('bash', [join(HERE, 'commit-scan.sh'), repo, join(tmp, 'message')],
      { encoding: 'utf8', timeout: SCAN_TIMEOUT_MS });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (r.error?.code === 'ETIMEDOUT') refuse(`git ${sub}`, `the scan did not finish in ${SCAN_TIMEOUT_MS / 1000} s`);
  if (r.status !== 0) {
    refuse(`git ${sub}`, `commit-scan.sh exited ${r.status}:\n${`${r.stdout ?? ''}${r.stderr ?? ''}`.trim()}\n`);
  }
}

// A cd bash keeps for the commands after it: top level (in no substitution and no parentheses) and ended by &&, ;,
// a newline or the end of the command. Any other cd is an ordinary command, so a commit or push after it is refused.
const KEEPS = new Set(['&&', ';', '\n', 'end']);
const keepsCd = (toks) => !toks.sub && !toks.paren && KEEPS.has(toks.sep);
// The folder a cd names, and whether bash may stay instead: its options (-L, -P, -e and clusters of them) and a --
// skipped. Any other word of two or more characters starting with - is an invalid option; after it bash moves
// nowhere, so the folder stays. With two or more operands bash 5 refuses and stays, but bash 3.2 (macOS's stock bash)
// moves to the first, so the first is named and marked unsure. A bare cd (home) is not followed; a lone - (bash's
// previous folder) is read as a folder named -, so it moves the folder only where one exists.
function cdTarget(rest) {
  let i = 0;
  while (/^-[LPe]+$/.test(rest[i] ?? '')) i++;
  if (rest[i] === '--') i++;
  else if (/^-./.test(rest[i] ?? '')) return { d: '', unsure: false };
  return { d: rest[i] ?? '', unsure: rest.length - i > 1 };
}
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

// Commands the guard models besides git (their writes are read above), and readers, which write nothing a word names.
// Any other command is refused when a word names protected config: as a path, or after = (dd's of=, --file=).
const MODELLED = new Set(['cd', 'gh', 'tee', 'cp', 'mv', 'rm', 'sed']);
const READERS = new Set(['cat', 'head', 'tail', 'less', 'more', 'grep', 'egrep', 'fgrep', 'rg', 'wc', 'ls', 'stat',
  'file', 'diff', 'cmp', 'cksum', 'md5sum', 'sha1sum', 'sha256sum', 'sha512sum', 'readlink', 'realpath', 'basename',
  'dirname', 'test', '[', '[[', 'echo', 'printf', 'jq', 'cygpath', 'du', 'cut', 'type', 'which', 'true', 'false', ':',
  'source', '.', 'for', 'case', 'select']);
// Interpreters run their first plain word as a script; running a protected script reads it.
// Interpreter options whose value is the next word, not the script.
const RUNNER_VALUED = /^(--import|--require|-r|--loader|--experimental-loader|-W|-X)$/;
const RUNNERS = new Set(['node', 'bash', 'sh', 'python', 'python3', 'py', 'perl', 'ruby', 'deno', 'bun']);
// find with an action works through every file under a folder it names, so one holding an existing protected file
// refuses (the git dir aside: find never moves a push); rsync writes into its last folder, which may not hold one.
const FIND_ACTS = /^-(delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)$/;
function unmodelled([cmd, ...rest], seen, rules) {
  if (cmd === 'find' && !rest.some((a) => FIND_ACTS.test(a))) return;
  const plain = rest.filter((a) => !a.startsWith('-'));
  const found = cmd === 'find' && rules.filter((r) => !r.gitdir && r.paths.some((p) => existsSync(p)));
  const hit = (check, t, rs = rules) => seen.some((c) => check(t, c, rs));
  if (cmd === 'rsync') {
    const t = plain[plain.length - 1];
    if (t && hit(hasGlob(t) ? globHits : holdsProtected, t)) refuse(`rsync to ${t}`, 'it is or holds protected config under /perturb');
    return;
  }
  let skip = RUNNERS.has(cmd);
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (skip && RUNNER_VALUED.test(a)) { i++; continue; }
    if (skip && !a.startsWith('-')) { skip = false; continue; }
    const eq = /^-{0,2}[A-Za-z][\w-]*=(.+)$/.exec(a);
    for (const t of eq ? [eq[1]] : a.startsWith('-') ? [] : [a]) {
      if (built(t) || hit(hasGlob(t) ? globHits : isProtected, t) || (found && hit(holdsProtected, t, found))) refuse(`${cmd} ${t}`, 'it names protected config, and the guard does not model what that command writes');
    }
  }
}

// Writes and removals are checked in every folder seen: the starting folder and each folder a cd names, resolved from
// every folder seen, since the guard cannot always tell whether bash ran a cd in its own shell (a list ended by &, a
// piped group). A cd ended by | or & runs in a shell bash throws away, and one run by a wrapper is a program of its
// own (another command); neither names a folder.
// A push or commit needs the one folder it runs in, cwds. A cd bash keeps, with no reserved word before it, while
// every command before it in the call was a cd that moved, moves each folder to its target where that is a folder;
// any other cd adds its targets, and a push or commit with more than one folder is refused.
const DECLARES = new Set(['export', 'declare', 'typeset', 'local', 'readonly']);
// A path built by a command substitution: the guard cannot tell where it points, as with $(git rev-parse --git-dir).
const built = (t) => /\$\(|`/.test(t);

function bash(command, start) {
  const rules = protectedRules(start);
  let cwds = [start];
  let other = false, placing = true;
  const seen = new Set(cwds);
  const anyHit = (check, t) => [...seen].some((c) => check(t, c, rules));
  for (const toks of segments(command)) {
    if (readsHeredoc(toks)) continue;
    const { writes, removes, fills } = targets(toks);
    for (const t of [...writes, ...removes, ...fills]) {
      if (built(t)) refuse(`a write or removal at ${t}`, 'a command substitution builds the path, so the guard cannot tell where it points');
    }
    for (const t of writes) {
      if (anyHit(hasGlob(t) ? globHits : isProtected, t)) refuse(`a write to ${t}`, 'it is protected config under /perturb');
    }
    for (const t of removes) {
      if (anyHit(hasGlob(t) ? globHits : holdsProtected, t)) refuse(`removing ${t}`, 'it is or holds protected config under /perturb');
    }
    for (const t of fills) {
      if (anyHit(hasGlob(t) ? globHits : holdsProtected, t)) refuse(`a recursive copy to ${t}`, 'it is or holds protected config under /perturb');
    }
    const w = words(toks);
    const [cmd, ...rest] = w;
    // GIT_CONFIG_* sets git config (an alias, a push refspec) for the git after it, in this call or exported.
    const env = [...w.assigns, ...(DECLARES.has(cmd) ? rest : [])].find((a) => /^GIT_CONFIG/.test(a));
    if (env) refuse(`setting ${env.split('=')[0]}`, 'it sets git config the guard cannot read');
    if (cmd === 'cd' && !w.wrapped && toks.sep !== '|' && toks.sep !== '&') {
      const { d, unsure } = cdTarget(rest);
      const moved = cwds.map((c) => (d && isDir(toPath(d, c)) ? toPath(d, c) : c));
      // Placing matters only to a push or commit, which any command but a kept cd refuses (other), so a cd that is
      // not kept needs no test here. A cd behind a reserved word adds and stops placing (after `! cd x &&` bash
      // skips the next cd); so does one that names no folder, and one bash may not run (unsure).
      const placed = placing && !w.reserved && !unsure;
      if (!placed || !(d && isDir(toPath(d, cwds[0])))) placing = false;
      cwds = [...new Set(placed ? moved : [...cwds, ...moved])];
      for (const c of [...seen]) if (d && isDir(toPath(d, c))) seen.add(toPath(d, c));
      if (keepsCd(toks)) continue;
    }
    // Any other command makes a later push or commit refuse (other), so placing need not change here.
    const [cwd] = cwds;
    if (cmd === 'gh') {
      const g = rest.filter((a, i) => !/^(-R|--repo)$/.test(a) && !/^(-R|--repo)$/.test(rest[i - 1] ?? '') && !/^(-R.|--repo=)/.test(a));
      if (g[0] === 'pr' && g[1] === 'merge') refuse('gh pr merge', "merges are the owner's");
    }
    if (cmd === 'git') {
      const { sub, rest: args, dir, cfg, opts } = gitArgs(rest);
      const repo = dir ? toPath(dir, cwd) : cwd;
      for (const kv of cfg) {
        const k = kv.split('=')[0];
        if (CFG_KEYS.test(k.toLowerCase())) refuse(`git -c ${k}`, 'it changes where a push goes, adds an alias or moves the hooks, which the guard cannot follow');
      }
      if (opts.includes('--config-env')) refuse('git --config-env', 'it sets git config the guard cannot read');
      if (sub && isAlias(repo, sub)) refuse(`git ${sub}`, 'it is a git alias, so the guard cannot tell what it runs');
      const verb = args.find((a) => !a.startsWith('-'));
      if (sub === 'remote' && ['add', 'rename', 'remove', 'rm', 'set-head', 'set-branches', 'set-url'].includes(verb)) {
        refuse(`git remote ${verb}`, 'it writes git config and can move where a push goes or the default branch the guard reads');
      }
      // A remote-tracking ref (origin/HEAD among them) written by hand: symbolic-ref with a target or -d, update-ref
      // on one or from stdin, branch -r with a delete or move.
      const tracking = (a) => /^(refs\/remotes\/|[^-/][^/]*\/HEAD$)/.test(a);
      const plainArgs = args.filter((a) => !a.startsWith('-'));
      if ((sub === 'symbolic-ref' && (plainArgs.length >= 2 || args.some((a) => /^(-d|--delete)$/.test(a))) && plainArgs.some(tracking))
        || (sub === 'update-ref' && (args.includes('--stdin') || plainArgs.some(tracking)))
        // Short options clustered (-dr) and long ones abbreviated (--rem, --del), as git takes them.
        || (sub === 'branch' && args.some((a) => /^(-[a-zA-Z]*r|--rem)/.test(a)) && args.some((a) => /^(-[a-zA-Z]*[dDmMcC]|--(del|mov|mo$|cop))/.test(a)))) {
        refuse(`git ${sub} ${args.join(' ')}`, 'it writes a remote-tracking ref; origin/HEAD tells the guard which branch is the default');
      }
      if (sub === 'config' && configWrites(args)) refuse(`git config ${args.join(' ')}`, 'it writes git config, which can change where a push goes, add an alias or move the hooks');
      // A pull that rebases replays commits, as rebase does: by option, or by pull.rebase or branch.<name>.rebase.
      if (sub === 'pull' && !args.includes('--no-rebase')) {
        const set = (v) => /^(true|merges|interactive|i|m)$/.test(v);
        const opt = args.find((a) => /^(-r|--rebase)$/.test(a) || /^--rebase=/.test(a));
        if ((opt && (!opt.includes('=') || set(opt.split('=')[1])))
          || set(git(repo, 'config', '--get', 'pull.rebase')) || set(git(repo, 'config', '--get', `branch.${currentBranch(repo)}.rebase`))) {
          refuse('git pull with a rebase', 'it replays commits from other commits, which the guard cannot scan, as rebase does');
        }
      }
      const kind = objectKind(sub, args);
      if (kind === 'refuse') refuse(`git ${sub}`, 'it makes commits or tags the guard cannot scan, or pushes past its checks');
      if (sub === 'push' || kind === 'scan') {
        if (opts.includes('--git-dir') || opts.includes('--work-tree') || w.assigns.some((a) => /^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|NAMESPACE)=/.test(a))) {
          refuse(`git ${sub} with --git-dir, --work-tree or GIT_DIR`, 'the guard reads the repo from -C and cd only');
        }
        if (other) refuse(`git ${sub} after another command`, `the checks read the repo before the call runs; stage in one call, then run git ${sub} in the next, alone or after cd, with no substitution but $(cat <<'EOF' ...) for a message`);
        // With no other command before it, more than one folder means a cd after a cd that did not move.
        if (cwds.length > 1) refuse(`git ${sub} after a cd the guard cannot place`, `it could run in any of ${cwds.length} folders; run it alone, or after cds to folders that exist`);
        if (!git(repo, 'rev-parse', '--git-dir')) refuse(`git ${sub} in ${repo}`, 'git cannot answer there, so the guard cannot check it');
      }
      if (sub === 'push') checkPush(args, repo);
      if (kind === 'scan') checkScan(sub, args, repo, command);
      const bases = dir ? [repo] : [...seen];
      if (TREE_WRITERS.has(sub)) {
        for (const a of args) {
          if (!a.startsWith('-') && bases.some((c) => (hasGlob(a) ? globHits : isProtected)(a, c, rules))) refuse(`git ${sub} ${a}`, 'it writes protected config under /perturb');
        }
      }
      // git clean removes untracked and ignored files, settings.local.json among them; it never touches the git dir,
      // and a protected file that does not exist is not at risk.
      if (sub === 'clean' && !args.some((a) => /^(-n|--dry-run)$/.test(a))) {
        const plain = rules.filter((r) => !r.gitdir && r.paths.some((p) => existsSync(p)));
        if (bases.some((c) => holdsProtected(c, c, plain))) refuse(`git clean in ${repo}`, 'it could remove protected config under /perturb');
      }
    } else if (cmd && !MODELLED.has(cmd) && !READERS.has(cmd)) {
      unmodelled(w, [...seen], rules);
    }
    other = true;
  }
}

function main() {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const { tool_name: tool, tool_input: ti, cwd } = input ?? {};
  if (typeof tool !== 'string' || typeof cwd !== 'string' || !ti || typeof ti !== 'object') {
    throw new Error('unexpected hook input shape');
  }
  const kind = Object.hasOwn(SAFE, tool) ? SAFE[tool] : null;
  if (!kind) refuse(tool, "it is not on the guard's list of safe tools, and a tool the guard cannot see into could push, merge, write config or start work outside it");
  if (kind !== 'read') {
    const p = ti.file_path ?? ti.notebook_path;
    if (kind === 'write' && typeof p !== 'string') throw new Error(`${tool} without a path`);
    if (typeof p === 'string' && isProtected(p, cwd, protectedRules(cwd))) refuse(`${tool} of ${p}`, 'it is protected config under /perturb');
  }
  if (kind === 'look' && !LOOKS.has(ti.action)) refuse(`${tool} ${ti.action}`, 'only screenshot and zoom are read-only; clicks, typing and keys could submit a form');
  if (kind === 'skill' && ti.skill !== 'frames') refuse(`the skill ${ti.skill}`, 'only frames runs under /perturb, since another skill could start work the guard cannot see');
  if (kind === 'bash') {
    if (typeof ti.command !== 'string') throw new Error('Bash without a command');
    bash(ti.command, cwd);
  }
}

try {
  main();
  process.exit(0);
} catch (e) {
  process.stderr.write(e instanceof Refusal
    ? `${e.message}\n`
    : `perturb-guard: refusing, the guard could not decide (${e?.message ?? e}).\n`);
  process.exit(2);
}
