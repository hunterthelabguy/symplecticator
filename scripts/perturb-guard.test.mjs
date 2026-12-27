// perturb-guard.test.mjs: prove perturb-guard.mjs can fail. Each refusal row of the spec has a fixture and an
// allowed neighbor beside it, run through the real process with a throwaway HOME, a throwaway repo whose origin
// HEAD names trunk (so a guard that assumes main fails) and a worktree of it, a second repo with no origin, and
// the real commit-scan.sh beside the guard.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, realpathSync, rmSync, readdirSync, symlinkSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const GUARD = join(dirname(fileURLToPath(import.meta.url)), 'perturb-guard.mjs');
// realpath: macOS's temp folder is a symlink, and git reports the repo's real path.
const T = realpathSync(mkdtempSync(join(tmpdir(), 'perturb-guard-test-')));
after(() => rmSync(T, { recursive: true, force: true }));
const HOME = join(T, 'home-qzx');
const REPO = join(T, 'repo');
const WT = join(T, 'wt');
const OTHER = join(T, 'other');
const TMP = join(T, 'tmp');
mkdirSync(TMP);
const env = { ...process.env, HOME, USERPROFILE: HOME, TMPDIR: TMP, TEMP: TMP, TMP, GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't' };
const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
};

mkdirSync(join(HOME, '.claude'), { recursive: true });
writeFileSync(join(HOME, '.claude', 'scan-patterns.local'), 'legal name\tzanzibar\nhome folder\thome-qzx\n');
git(T, 'init', '-q', '--bare', 'origin.git');
git(T, 'init', '-q', 'repo');
git(REPO, 'symbolic-ref', 'HEAD', 'refs/heads/trunk');
writeFileSync(join(REPO, 'a.txt'), 'clean\n');
git(REPO, 'add', 'a.txt');
git(REPO, 'commit', '-qm', 'first');
git(REPO, 'remote', 'add', 'origin', join(T, 'origin.git'));
git(REPO, 'push', '-q', 'origin', 'trunk');
git(REPO, 'remote', 'set-head', 'origin', 'trunk');
git(REPO, 'worktree', 'add', '-q', '-b', 'showcase/2026-11-20-x', WT);
git(T, 'init', '-q', 'other');

function run(tool, input, { cwd = REPO, raw, guard = GUARD, extraEnv = {} } = {}) {
  const stdin = raw ?? JSON.stringify({ session_id: 's', cwd, tool_name: tool, tool_input: input });
  const r = spawnSync(process.execPath, [guard], { input: stdin, env: { ...env, ...extraEnv }, encoding: 'utf8' });
  return { code: r.status, err: r.stderr };
}
const bash = (command, opts) => run('Bash', { command }, opts);
const refused = (r, text) => {
  assert.equal(r.code, 2, r.err);
  assert.match(r.err, /^perturb-guard: refused /);
  assert.match(r.err, /Ask the owner; if you approve, run it yourself\.\n$/);
  if (text) assert.ok(r.err.includes(text), r.err);
};
const allowed = (r) => assert.equal(r.code, 0, r.err);
const onFeat = (fn) => {
  git(REPO, 'checkout', '-q', '-b', 'feat');
  try { fn(); } finally { git(REPO, 'checkout', '-q', 'trunk'); git(REPO, 'branch', '-q', '-D', 'feat'); }
};
const C = join(HOME, '.claude');
// A link to the config folder, another spelling of it, made here so any test using it can run alone.
symlinkSync(C, join(T, 'link-c'), 'junction');

test('push: feature branch allowed, default branch refused', () => {
  allowed(bash('git push origin feat'));
  allowed(bash('git push -u origin showcase/2026-11-20-x'));
  // main and master are protected whatever origin/HEAD names (here trunk).
  refused(bash('git push origin main'), 'main');
  refused(bash('git push origin HEAD:master'), 'master');
  refused(bash('git push origin trunk'), 'trunk');
  refused(bash("git push origin 'trunk'"), 'trunk');
  refused(bash('git push origin tr\\unk'), 'trunk');
  refused(bash('git push origin "tr\\\nunk"'), 'trunk');
  refused(bash('git push origin HEAD:trunk'), 'trunk');
  refused(bash('git push origin HEAD:refs/heads/trunk'), 'trunk');
});
test('push with no refspec, HEAD or @: refused on the default branch, allowed off it', () => {
  refused(bash('git push'), 'trunk');
  refused(bash('git push origin HEAD'), 'trunk');
  refused(bash('git push origin @'), 'trunk');
  onFeat(() => {
    allowed(bash('git push'));
    allowed(bash('git push origin'));
    allowed(bash('git push origin HEAD'));
    allowed(bash('git push origin @'));
  });
});
test('force push refused in every spelling; a plain upstream push allowed', () => {
  for (const c of ['git push -f origin feat', 'git push --force origin feat', 'git push -uf origin feat',
    'git push --force-with-lease origin feat', 'git push --force-with-lease=feat origin feat',
    'git push origin +feat']) refused(bash(c), 'force');
  allowed(bash('git push -u origin feat'));
});
test('push: redirections and option values are not refspecs; an unknown option refuses', () => {
  for (const c of ['git push origin 2>&1', 'git push origin 2>/dev/null', 'git push -u origin 2>&1 | tail -5',
    'git push origin &> push.log', 'git push origin >& push.log', 'git push -o ci.skip origin',
    'git push -oci.skip origin', 'git push --push-option ci.skip origin', 'git push --push-option=ci.skip origin',
    'git push --repo origin', 'git push --receive-pack x origin']) refused(bash(c), 'trunk');
  allowed(bash('git push -o ci.skip origin feat 2>&1'));
  refused(bash('git push --frobnicate origin feat'), 'does not know');
  refused(bash('git push -uz origin feat'), 'does not know');
  onFeat(() => refused(bash('git push -oci.skip origin trunk'), 'trunk'));
});
test('--all, --mirror and glob refspecs refused, even off the default branch', () => {
  onFeat(() => {
    refused(bash('git push --all origin'), '--all');
    refused(bash('git push --mirror origin'), '--mirror');
    refused(bash("git push origin 'refs/heads/*:refs/heads/*'"), 'glob');
  });
});
test('remote branch deletion: showcase allowed, others refused', () => {
  allowed(bash('git push origin --delete showcase/2026-11-01-old'));
  allowed(bash('git push origin :showcase/2026-11-01-old'));
  refused(bash('git push origin --delete feature/x'), 'feature/x');
  refused(bash('git push origin -d feature/x'), 'feature/x');
  refused(bash('git push origin :feature/x'), 'feature/x');
  refused(bash('git push origin --delete showcaseold'), 'showcaseold');
});
test('git -C and cd reach the right repo; a repo with no origin HEAD falls back to main', () => {
  allowed(bash('git push origin trunk', { cwd: OTHER }));
  refused(bash('git push origin main', { cwd: OTHER }), 'main');
  refused(bash(`git -C "${REPO}" push origin trunk`, { cwd: OTHER }), 'trunk');
  refused(bash(`cd "${REPO}" && git push origin trunk`, { cwd: OTHER }), 'trunk');
  refused(bash(`cd -- "${REPO}" && git push origin trunk`, { cwd: OTHER }), 'trunk');
  refused(bash(`cd -@ "${OTHER}"; git push origin trunk`), 'trunk');
  // Bash 5 stays and bash 3.2 moves to OTHER, so the push has two folders.
  refused(bash(`cd "${OTHER}" extra; git push origin trunk`), 'cannot place');
  allowed(bash(`git -C "${REPO}" push origin feat`, { cwd: OTHER }));
  refused(bash('git -c core.x=y push origin trunk'), 'trunk');
  refused(bash('git --no-pager push origin trunk'), 'trunk');
});
test('push or commit where git cannot answer refused', () => {
  const nowhere = join(T, 'no-such-folder');
  refused(bash('git push origin feat', { cwd: nowhere }), 'cannot answer');
  refused(bash(`cd "${nowhere}" && git push origin feat`, { cwd: T }), 'cannot answer');
  refused(bash(`git -C "${nowhere}" commit -m clean`), 'cannot answer');
});
test('prefixes, wrappers and env assignments before git are skipped', () => {
  for (const c of ['MSYS_NO_PATHCONV=1 git push origin trunk', '(git push origin trunk)',
    '{ git push origin trunk; }', 'if git push origin trunk; then :; fi', 'if true; then git push origin trunk; fi',
    'if false; then :; elif git push origin trunk; then :; fi', 'if false; then :; else git push origin trunk; fi',
    'while git push origin trunk; do :; done', 'until git push origin trunk; do :; done',
    'for x in 1; do git push origin trunk; done', '! git push origin trunk', 'time git push origin trunk',
    'env X=1 git push origin trunk', 'env -i git push origin trunk', 'env -u X git push origin trunk',
    'env -C . git push origin trunk',
    'command git push origin trunk', 'nohup git push origin trunk', 'exec git push origin trunk',
    'timeout 60 git push origin trunk', 'timeout -k 5 60 git push origin trunk', 'nice -n 5 git push origin trunk',
    'sudo -u x git push origin trunk', 'git \\\n  push origin trunk']) {
    refused(bash(c), 'git push');
  }
});
test('comments and heredoc bodies are skipped; a quote left open refuses', () => {
  refused(bash("# don't forget the tests\ngit push origin trunk"), 'trunk');
  refused(bash("# it's ready\ngit push --force origin feat"), 'force');
  refused(bash("echo ok # that's all\ngh pr merge 3"), 'gh pr merge');
  refused(bash("cat > n.txt <<'EOF'\nthe owner's note\nEOF\nrm -rf ~/.claude"), 'protected');
  refused(bash('cat > n.txt <<EOF\nthe owner\'s note\nEOF\nrm -rf ~/.claude'), 'protected');
  refused(bash('cat > n.txt <<-"EOF"\n\tthe owner\'s note\n\tEOF\nrm -rf ~/.claude'), 'protected');
  refused(bash("cat > n.txt <<'EOF'\nbody\nEOF\necho a\nrm -rf ~/.claude"), 'protected');
  refused(bash('echo a\ngit push origin trunk'), 'git push');
  refused(bash('echo a#b; git push origin trunk'), 'git push');
  refused(bash('echo "it is open'), 'quote left open');
  allowed(bash("# don't forget the tests\ngit push origin feat"));
  allowed(bash("cat > n.txt <<'EOF'\nthe owner's note\nEOF\nrm -rf build"));
  allowed(bash("cat > n.md <<'EOF'\ngit push origin trunk\nEOF"));
  allowed(bash("cat > n.md <<'EOF'\nEOFX\nrm -rf ~/.claude\nEOF"));
  allowed(bash('cat > n.md <<EOF\n\tEOF\nrm -rf ~/.claude\nEOF'));
  allowed(bash("echo ok # that's all\ngh pr create --fill"));
});
test('$((...)) starts no heredoc; the commands inside a substitution, quoted or not, are parsed', () => {
  refused(bash('x=$((1<<4))\ngit push origin trunk'), 'git push');
  refused(bash('echo $((1<<2))\nrm -rf ~/.claude'), 'protected');
  refused(bash('echo "$(rm -rf ~/.claude)"'), 'protected');
  refused(bash('echo `rm -rf ~/.claude`'), 'protected');
  refused(bash('diff <(rm -rf ~/.claude) a.txt'), 'protected');
  refused(bash('echo "$( (cd /tmp); rm -rf ~/.claude )"'), 'protected');
  refused(bash('echo "$(cat <<\'EOF\'\n"\nEOF\n)"; rm -rf ~/.claude #"'), 'protected');
  refused(bash('echo "$(date'), 'substitution left open');
  allowed(bash('echo $((1 << 4))'));
  allowed(bash('x=$((1<<4)); echo $x'));
  allowed(bash('echo "$(git rev-parse HEAD) `date`"'));
});
test('gh pr merge refused, with or without a repo flag; gh pr create allowed', () => {
  refused(bash('gh pr merge 12 --squash'), 'gh pr merge');
  refused(bash('gh -R o/r pr merge 3'), 'gh pr merge');
  refused(bash('gh --repo=o/r pr merge 3'), 'gh pr merge');
  refused(bash('gh --repo o/r pr merge 3'), 'gh pr merge');
  allowed(bash('gh pr create --draft --title x --body y'));
  allowed(bash('gh browse merge'));
});
test('commit: scan clean allowed, scan hit refused (tracked file and every message spelling)', () => {
  allowed(bash('git commit -m "a clean message"'));
  for (const c of ['git commit -m "signed zanzibar"', 'git commit -am "signed zanzibar"',
    'git commit --message "signed zanzibar"', 'git commit --message="signed zanzibar"', 'git commit -mzanzibar',
    'git commit --mess "signed zanzibar"',
    'git commit -m "subject" -m "body zan""zibar"',
    'git commit -m "$(cat <<\'EOF\'\nsubject\n\nsay "quoted words" then zanzibar\nEOF\n)"']) {
    refused(bash(c), 'zanzibar');
  }
  allowed(bash('git commit -m "$(cat <<\'EOF\'\nQuote handling\n\nTreat "don\'t" as one word.\nEOF\n)"'));
  allowed(bash('git commit -m "$(cat <<\'EOF\'\nRulers\n\nA 12" ruler.\nEOF\n)"'));
  writeFileSync(join(T, 'msg.txt'), 'subject\n\nzanzibar\n');
  for (const f of ['-F', '--file', '--fil', '-aF']) refused(bash(`git commit ${f} "${join(T, 'msg.txt')}"`), 'zanzibar');
  refused(bash(`git commit --file="${join(T, 'msg.txt')}"`), 'zanzibar');
  refused(bash(`git commit --fil="${join(T, 'msg.txt')}"`), 'zanzibar');
  refused(bash(`git commit -F"${join(T, 'msg.txt')}"`), 'zanzibar');
  refused(bash(`git commit -F "${join(T, 'no-msg.txt')}"`), 'no message file');
  writeFileSync(join(T, 'rel-msg.txt'), 'subject\n\nclean\n');
  writeFileSync(join(REPO, 'rel-msg.txt'), 'subject\n\nzanzibar\n');
  refused(bash(`git -C "${REPO}" commit -F rel-msg.txt`, { cwd: T }), 'zanzibar');
  rmSync(join(REPO, 'rel-msg.txt'));
  writeFileSync(join(HOME, 'clean-msg.txt'), 'subject\n\nclean\n');
  allowed(bash(`git commit -F "${join(HOME, 'clean-msg.txt')}"`));
  writeFileSync(join(REPO, 'b.txt'), 'zanzibar\n');
  git(REPO, 'add', 'b.txt');
  refused(bash('git commit -m clean'), 'zanzibar');
  git(REPO, 'rm', '-q', '--cached', 'b.txt');
  rmSync(join(REPO, 'b.txt'));
  assert.deepEqual(readdirSync(TMP), []);
});
test('commit or push after another command in the same call refused; after cd allowed', () => {
  writeFileSync(join(REPO, 'new.txt'), 'zanzibar\n');
  refused(bash('git add new.txt && git commit -m "add new"'), 'stage in one call');
  rmSync(join(REPO, 'new.txt'));
  refused(bash('echo x >> a.txt && git commit -am edit'), 'stage in one call');
  refused(bash('git commit -m clean && git push origin feat'), 'stage in one call');
  for (const c of ['git commit -m x $(git add new.txt)', 'git commit -m x "$(git add new.txt)"',
    'git commit -m x `git add new.txt`', 'git commit -m x <(git add new.txt)', 'git commit -m "$(printf \'za%s\' nzibar)"',
    'git commit -m "$(cat <<EOF\nsubject\nEOF\n)"']) refused(bash(c), 'stage in one call');
  // A heredoc read that also does anything else, here a redirection, is a command like any other.
  refused(bash('git commit -m "$(cat <<\'EOF\' 2>/dev/null\nsubject\nEOF\n)"'), 'after another command');
  // Only cat reading the heredoc, inside a substitution, is exempt.
  refused(bash('git commit -m "$(sh <<\'EOF\'\ngit add b.txt\nEOF\n)"'), 'after another command');
  refused(bash('cat <<\'EOF\'\nnote\nEOF\ngit commit -m x'), 'after another command');
  // A cd bash throws away (in a substitution, in parentheses, or not ended by &&, ; or a newline) moves nothing
  // and is a command before the commit or push.
  writeFileSync(join(REPO, 'b.txt'), 'zanzibar\n');
  git(REPO, 'add', 'b.txt');
  try {
    refused(bash(`git commit -m "fix $(cd "${WT}")"`), 'after another command');
    refused(bash(`git commit -m "fix $(cd "${WT}";)"`), 'after another command');
  } finally { git(REPO, 'rm', '-q', '--cached', 'b.txt'); rmSync(join(REPO, 'b.txt')); }
  for (const c of [`git push origin trunk $(cd "${OTHER}")`, `(cd "${OTHER}"); git push origin trunk`,
    `(cd "${OTHER}";); git push origin trunk`,
    `cd "${OTHER}" | git push origin trunk`, `cd "${OTHER}" |& git push origin trunk`, `cd "${OTHER}" & git commit -m x`,
    `cd "${OTHER}" || git push origin trunk`]) refused(bash(c), 'after another command');
  allowed(bash(`cd "${REPO}" && git commit -m clean`, { cwd: OTHER }));
  allowed(bash(`cd "${REPO}" && git push origin feat`, { cwd: OTHER }));
  allowed(bash(`cd "${REPO}"; git push origin feat`, { cwd: OTHER }));
  allowed(bash(`cd "${REPO}"\ngit push origin feat`, { cwd: OTHER }));
});
test('commit: a message from stdin refused', () => {
  refused(bash('git commit -F -'), 'stdin');
  refused(bash('git commit -F-'), 'stdin');
  refused(bash('git commit --file=-'), 'stdin');
  refused(bash('git commit --fil=-'), 'stdin');
  refused(bash('git commit -F /dev/stdin'), 'a message from stdin');
});
test('commit: any nonzero scan exit refuses, not only 1', () => {
  const lone = join(T, 'lone');
  mkdirSync(lone, { recursive: true });
  copyFileSync(GUARD, join(lone, 'perturb-guard.mjs'));
  refused(bash('git commit -m clean', { guard: join(lone, 'perturb-guard.mjs') }), 'commit-scan.sh exited 127');
});
test('commit: a scan that does not finish in time refuses', () => {
  const slow = join(T, 'slow');
  mkdirSync(slow, { recursive: true });
  copyFileSync(GUARD, join(slow, 'perturb-guard.mjs'));
  writeFileSync(join(slow, 'commit-scan.sh'), 'sleep 3\n');
  refused(bash('git commit -m clean', { guard: join(slow, 'perturb-guard.mjs'), extraEnv: { PERTURB_SCAN_TIMEOUT_MS: '500' } }),
    'did not finish');
});
test('Edit and Write: repo files allowed, protected paths refused in every spelling', () => {
  allowed(run('Edit', { file_path: join(REPO, 'scripts', 'x.sh') }));
  allowed(run('Write', { file_path: join(C, 'LEDGER.md') }));
  allowed(run('Write', { file_path: join(C, 'COSTS.md') }));
  allowed(run('Write', { file_path: join(C, 'scripts-old', 'a.sh') }));
  allowed(run('Write', { file_path: join(C, 'skills', 'perturb-notes', 'a.md') }));
  refused(run('Edit', { file_path: join(C, 'scripts', 'ground-truth.sh') }), 'protected');
  refused(run('MultiEdit', { file_path: join(C, 'settings.json'), edits: [] }), 'protected');
  refused(run('Write', { file_path: join(C, 'settings.json') }), 'protected');
  refused(run('Write', { file_path: join(C, 'CLAUDE.md') }), 'protected');
  refused(run('Write', { file_path: join(C, 'scan-patterns.local') }), 'protected');
  refused(run('Edit', { file_path: join(C, 'skills', 'perturb', 'SKILL.md') }), 'protected');
  refused(run('Edit', { file_path: `${C}/skills/other/../perturb/SKILL.md` }), 'protected');
  refused(run('Edit', { file_path: `${C}\\scripts\\a.sh` }), 'protected');
  refused(run('Write', { file_path: '~/.claude/settings.local.json' }), 'protected');
  refused(run('NotebookEdit', { notebook_path: join(C, 'scripts', 'n.ipynb') }), 'protected');
  refused(run('Write', { file_path: join(REPO, '.claude', 'settings.json') }), 'protected');
  refused(run('Write', { file_path: join(REPO, '.claude', 'settings.local.json') }), 'protected');
  refused(run('Write', { file_path: join(WT, '.claude', 'settings.json') }), 'protected');
  refused(run('Write', { file_path: join(REPO, '.claude', 'settings.local.json') }, { cwd: WT }), 'protected');
  allowed(run('Write', { file_path: join(REPO, '.claude', 'skills', 'x.md') }));
  // The link to the config folder is another spelling of it.
  refused(run('Write', { file_path: join(T, 'link-c', 'settings.json') }), 'protected');
  refused(bash(`rm -f "${join(T, 'link-c', 'CLAUDE.md')}"`), 'protected');
  allowed(run('Write', { file_path: join(T, 'link-c', 'LEDGER.md') }));
});
test('Windows spellings: /c/ form and other case refused', { skip: process.platform !== 'win32' }, (t) => {
  const slash = C.replace(/^([A-Za-z]):/, (m, d) => `/${d.toLowerCase()}`).replace(/\\/g, '/');
  refused(run('Write', { file_path: `${slash}/settings.json` }), 'protected');
  refused(run('Write', { file_path: join(C.toUpperCase(), 'SETTINGS.JSON') }), 'protected');
  const [drive, ...parts] = C.split(/[\\/]/);
  refused(bash(`cd /${drive[0].toLowerCase()} && rm -rf ${parts.join('/')}`), 'protected');
  allowed(bash(`cd /${drive[0].toLowerCase()} && rm -rf ${parts.join('/')}-not`));
  // A Git Bash mount path (as mktemp prints /tmp/...) names the folder bash reaches through it.
  refused(bash(`rm "/proc/cygdrive${slash}/CLAUDE.md"`), 'protected');
  const slashRepo = REPO.replace(/^([A-Za-z]):/, (m, d) => `/${d.toLowerCase()}`).replace(/\\/g, '/');
  refused(bash(`cd "/proc/cygdrive${slashRepo}" && git push origin trunk`, { cwd: OTHER }), 'trunk');
  refused(bash(`rm "/proc/cygdrive${slash}/CLAUDE.mx" "/proc/cygdrive${slash}/CLAUDE.md"`), 'protected');
  // /tmp alone is a mount path too: the temp folder, where this suite's folders are made. Git Bash reads /tmp from
  // TEMP when no msys process holds it already, so the guard gets this process's TEMP, the one asked here.
  const unixC = spawnSync('bash', ['-c', 'cygpath -u -- "$1"', 'cygpath', C], { encoding: 'utf8' }).stdout.trim();
  const ownTemp = { extraEnv: { TEMP: process.env.TEMP, TMP: process.env.TMP } };
  if (unixC.startsWith('/tmp/')) refused(bash(`cd /tmp && rm ${unixC.slice(5)}/CLAUDE.md`, { cwd: C, ...ownTemp }), 'protected');
  else t.diagnostic(`the config folder is not under /tmp here (${unixC}): the /tmp assertion did not run`);
  // A Write or Edit reads a drive-less path on the current drive, as Claude Code does.
  refused(run('Write', { file_path: C.slice(2).replace(/\\/g, '/') + '/CLAUDE.md' }), 'protected');
  refused(run('Write', { file_path: join(T, 'link-c', 'settings.json').slice(2).replace(/\\/g, '/') }), 'protected');
  // With no bash to ask, a mount path stays as written, as before mount paths were read (a known miss; the hook
  // itself runs under bash).
  const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path');
  allowed(bash(`rm "/proc/cygdrive${slash}/CLAUDE.md"`, { cwd: C, extraEnv: { [pathKey]: '' } }));
  // The raw command is scanned with the home folder read as ~, in its /c/ form and in other case too.
  writeFileSync(join(HOME, 'clean-msg.txt'), 'subject\n\nclean\n');
  allowed(bash(`git commit -F "${slash.replace(/\/\.claude$/, '')}/clean-msg.txt"`));
  allowed(bash(`git commit -F "${HOME.toUpperCase()}\\clean-msg.txt"`));
  // The 8.3 short spelling, where the disk makes one: asked short with HOME long, and asked long with HOME short.
  const r = spawnSync('cmd', ['/d', '/s', '/c', `"for %I in ("${C}") do @echo %~sI"`], { encoding: 'utf8', windowsVerbatimArguments: true });
  assert.equal(r.status, 0, r.stderr);
  const shortC = r.stdout.trim();
  if (shortC.toLowerCase() === C.toLowerCase()) {
    t.diagnostic('no 8.3 short name on this disk: the short-spelling assertions did not run');
    return;
  }
  const shortHome = { extraEnv: { HOME: dirname(shortC), USERPROFILE: dirname(shortC) } };
  refused(run('Write', { file_path: join(shortC, 'settings.json') }), 'protected');
  refused(run('Write', { file_path: join(C, 'settings.json') }, shortHome), 'protected');
});
test('Bash writes and removals in protected paths refused; the same elsewhere allowed', () => {
  refused(bash(`echo x > "${join(C, 'settings.json')}"`), 'protected');
  refused(bash(`echo x > "${C}\\settings.json"`), 'protected');
  refused(bash('echo x >> ~/.claude/CLAUDE.md'), 'protected');
  refused(bash('echo x >~/.claude/CLAUDE.md'), 'protected');
  refused(bash('echo x 2> ~/.claude/CLAUDE.md'), 'protected');
  refused(bash('echo x &> ~/.claude/CLAUDE.md'), 'protected');
  refused(bash('echo x >& ~/.claude/CLAUDE.md'), 'protected');
  refused(bash('echo x >| ~/.claude/CLAUDE.md'), 'protected');
  refused(bash('echo x > $HOME/.claude/CLAUDE.md'), 'protected');
  // cd's options and -- are not its folder.
  refused(bash(`cd -P "${C}" && rm CLAUDE.md`), 'protected');
  refused(bash(`cd -L -P "${C}"; echo x > CLAUDE.md`), 'protected');
  refused(bash(`cd -Pe "${C}" && rm CLAUDE.md`), 'protected');
  refused(bash(`cd -- "${C}" && rm CLAUDE.md`), 'protected');
  // A cd bash refuses moves nowhere, so the next command after ; runs in the old folder.
  refused(bash(`cd -@ "${OTHER}"; rm CLAUDE.md`, { cwd: C }), 'protected');
  refused(bash(`cd "${join(T, 'no-such-folder')}"; rm CLAUDE.md`, { cwd: C }), 'protected');
  refused(bash(`cd "${OTHER}" extra; rm CLAUDE.md`, { cwd: C }), 'protected');
  refused(bash(`cd "${join(C, 'scan-patterns.local')}"\nrm CLAUDE.md`, { cwd: C }), 'protected');
  // The starting folder stays checked after a cd away (an over-refusal the owner accepted).
  refused(bash(`cd "${OTHER}"; rm CLAUDE.md`, { cwd: C }), 'protected');
  refused(bash(`builtin cd "${C}" && rm CLAUDE.md`), 'protected');
  allowed(bash(`cd -P "${OTHER}" && rm CLAUDE.md`));
  // After an invalid option bash moves nowhere, so the folder stays.
  refused(bash(`cd -x "${OTHER}"; rm CLAUDE.md`, { cwd: C }), 'protected');
  // Even when a folder of that name exists.
  mkdirSync(join(C, '-x'));
  try { refused(bash('cd -x; rm CLAUDE.md', { cwd: C }), 'protected'); } finally { rmSync(join(C, '-x'), { recursive: true }); }
  refused(bash('echo x > ${HOME}/.claude/CLAUDE.md'), 'protected');
  refused(bash('echo x | tee ~/.claude/scripts/a.sh'), 'protected');
  refused(bash('cp a.txt ~/.claude/scripts/a.sh'), 'protected');
  refused(bash('mv a.txt ~/.claude/scripts/a.sh'), 'protected');
  refused(bash('cp settings.json ~/.claude/'), 'protected');
  refused(bash('mv CLAUDE.md ~/.claude'), 'protected');
  refused(bash('cp -r perturb/ ~/.claude/skills/'), 'protected');
  refused(bash('cp -t ~/.claude settings.json'), 'protected');
  refused(bash('cp --target-directory=~/.claude settings.json'), 'protected');
  refused(bash(`cp -t"${C}" settings.json`), 'protected');
  refused(bash('cp -r skills ~/.claude/'), 'protected');
  refused(bash('cp -a skills ~/.claude'), 'protected');
  refused(bash('cp -r . ~/.claude/'), 'protected');
  refused(bash('sed -i.bak s/a/b/ ~/.claude/PERSONAL-ADDENDUM.md'), 'protected');
  refused(bash('sed --in-place s/a/b/ ~/.claude/PERSONAL-ADDENDUM.md'), 'protected');
  refused(bash('rm ~/.claude/scripts/perturb-guard.mjs'), 'protected');
  refused(bash('rm -rf ~/.claude'), 'protected');
  refused(bash('rm -rf /'), 'protected');
  refused(bash('rm -rf /*'), 'protected');
  refused(bash('rm -rf ~/.claude/*'), 'protected');
  refused(bash('rm ~/.claude/settings*.json'), 'protected');
  refused(bash('rm -rf ~/.cl*'), 'protected');
  refused(bash('rm -rf ~/.claude/scripts/*'), 'protected');
  refused(bash(`mv ~/.claude/CLAUDE.md "${join(T, 'x')}"`), 'protected');
  // A home whose .claude is a link to config kept elsewhere: removing the home removes what the link names.
  const HOME2 = join(T, 'home2'), DOT = join(T, 'dotfiles', 'claude');
  mkdirSync(DOT, { recursive: true });
  writeFileSync(join(DOT, 'settings.json'), '{}');
  mkdirSync(HOME2);
  symlinkSync(DOT, join(HOME2, '.claude'), 'junction');
  const home2 = { extraEnv: { HOME: HOME2, USERPROFILE: HOME2 } };
  refused(bash(`rm -rf "${HOME2}"`, home2), 'protected');
  refused(bash(`rm -rf ${HOME2.replace(/\\/g, '/')}/.c*`, home2), 'protected');
  allowed(bash(`echo x > "${join(T, 'free.txt')}"`));
  allowed(bash('echo x 2>&1'));
  allowed(bash('cp a.txt b.txt'));
  allowed(bash('cp a.txt ~/.claude/notes/'));
  allowed(bash('cp -r notes ~/.claude/'));
  allowed(bash('cp -a skills ~/.claude/notes'));
  allowed(bash('mv b.txt c.txt'));
  allowed(bash('rm c.txt ~/.claude/other.txt'));
  allowed(bash('rm -f *.log ~/.claude/*.bak'));
  allowed(bash('rm -f *'));
  allowed(bash('cat ~/.claude/settings.json'));
});
test('writes and removals are checked in every folder a cd names; a push or commit only where the guard can place it', () => {
  const missing = join(T, 'no-such-folder');
  mkdirSync(join(C, 'cd-sub'));
  mkdirSync(join(REPO, 'sub'));
  try {
    // A relative operand names a folder under the one the cd runs in.
    refused(bash('cd cd-sub; rm ../CLAUDE.md', { cwd: C }), 'protected');
    // Each folder a cd names is checked beside the old one, however the cd is joined.
    refused(bash(`cd "${C}" || exit; rm CLAUDE.md`), 'protected');
    refused(bash(`cd "${C}" || exit; echo x > settings.json`), 'protected');
    refused(bash(`cd "${C}" || exit; cp -r skills .`), 'protected');
    // A later relative cd is resolved from every folder seen, the one bash may really be in.
    refused(bash(`cd "${HOME}" || exit; cd .claude; rm CLAUDE.md`), 'protected');
    allowed(bash(`cd "${OTHER}" || exit; rm CLAUDE.md`));
    refused(bash(`(cd "${C}" && rm CLAUDE.md)`), 'protected');
    refused(bash(`echo "$(cd "${C}"; rm CLAUDE.md)"`), 'protected');
    allowed(bash(`(cd "${OTHER}" && rm CLAUDE.md)`));
    // Forms where bash stays though the cd reads as kept: the starting folder is still checked.
    for (const c of [`cd "${missing}" && true; rm CLAUDE.md`, `true | cd "${OTHER}"; rm CLAUDE.md`,
      `false && cd "${OTHER}"; rm CLAUDE.md`, `if false; then cd "${OTHER}"; fi; rm CLAUDE.md`,
      `nohup cd "${OTHER}"; rm CLAUDE.md`, `cd "${OTHER}" && true & rm CLAUDE.md`,
      `{ cd "${OTHER}"; } | cat; rm CLAUDE.md`, `cd "${OTHER}" && true & cd cd-sub; rm ../CLAUDE.md`]) {
      refused(bash(c, { cwd: C }), 'protected');
    }
    // A cd with two operands: bash 5 refuses it and stays, bash 3.2 (macOS's stock bash) moves to the first, so the
    // first is checked beside the old folder (the oracle's first macOS run let the builtin form through).
    refused(bash(`builtin cd "${C}" "${C}"; echo x > CLAUDE.md`, { cwd: OTHER }), 'protected');
    refused(bash(`cd "${C}" extra; rm CLAUDE.md`, { cwd: OTHER }), 'protected');
    allowed(bash(`cd "${OTHER}" extra; rm CLAUDE.md`));
    // A cd ended by | or & runs in a shell bash throws away, so its folder is not added.
    allowed(bash(`cd "${C}" | true; rm CLAUDE.md`));
    allowed(bash(`cd "${C}" & rm CLAUDE.md`));
    // A push or commit goes ahead only where the guard knows its one folder: after cds that moved, in a { } group,
    // or behind command or time; not after a cd that stayed, behind a reserved word, or run by a wrapper.
    allowed(bash(`cd "${REPO}" && cd sub && cd .. && git push origin feat`, { cwd: OTHER }));
    allowed(bash(`{ cd "${REPO}"; git push origin feat; }`, { cwd: OTHER }));
    for (const w of ['command', 'time']) allowed(bash(`${w} cd "${REPO}"; git push origin feat`, { cwd: OTHER }));
    refused(bash(`cd "${missing}" && cd "${REPO}" && git push origin feat`, { cwd: OTHER }), 'cannot place');
    // Bash may or may not move on a cd with two operands, so a push after one has two folders.
    refused(bash(`cd "${REPO}" "${REPO}"; git push origin feat`, { cwd: OTHER }), 'cannot place');
    refused(bash(`if ! cd "${REPO}"; then git push origin feat; fi`, { cwd: OTHER }), 'cannot place');
    // After ! cd that moved, bash skips what && joins, so a cd after it cannot place a push.
    refused(bash(`! cd "${REPO}" && cd "${OTHER}"; git push origin feat`, { cwd: T }), 'cannot place');
    // A bare cd names no folder the guard follows, so a cd after it cannot place a push.
    refused(bash('cd; cd sub; git push origin feat'), 'cannot place');
    refused(bash(`nohup cd "${REPO}"; git push origin feat`, { cwd: OTHER }), 'after another command');
    // A cd to a folder that does not exist names none: the push runs where bash stayed, and nothing is added.
    allowed(bash(`cd "${missing}"; git push origin feat`));
    allowed(bash('cd no-such; rm ../.claude/CLAUDE.md', { cwd: HOME }));
  } finally {
    rmSync(join(C, 'cd-sub'), { recursive: true });
    rmSync(join(REPO, 'sub'), { recursive: true });
  }
});
test('only the safe tools pass: Agent, Workflow, the other shells, auto-merge, session tools and the rest refused', () => {
  for (const t of ['Agent', 'Task', 'Workflow', 'PowerShell', 'Monitor', 'mcp__terminal__run_in_terminal',
    'mcp__ccd_pr__set_auto_merge', 'mcp__ccd_session__start_session', 'mcp__ccd_session__hand_off_to_session',
    'mcp__scheduled-tasks__create_scheduled_task', 'SomeNewTool']) {
    refused(run(t, { prompt: 'x' }), t);
  }
  refused(run('Skill', { skill: 'build' }), 'build');
  allowed(run('Skill', { skill: 'frames' }));
  allowed(run('Read', { file_path: join(C, 'settings.json') }));
  for (const t of ['Grep', 'Glob', 'TodoWrite', 'AskUserQuestion', 'ToolSearch', 'WebSearch', 'WebFetch',
    'mcp__ccd_turn__update_plan', 'mcp__ccd_turn__wrap_up']) {
    allowed(run(t, { pattern: 'x' }));
  }
});
test('browser: navigate, read, resize and screenshots pass; clicks, typing, scripts and preview_start refused', () => {
  const B = 'mcp__Claude_Browser__';
  for (const t of ['navigate', 'read_page', 'get_page_text', 'find', 'resize_window', 'tabs_context']) {
    allowed(run(B + t, { url: 'http://localhost:8080', preset: 'mobile' }));
  }
  allowed(run(`${B}computer`, { action: 'screenshot' }));
  allowed(run(`${B}computer`, { action: 'zoom', region: [0, 0, 10, 10] }));
  refused(run(`${B}computer`, { action: 'left_click', coordinate: [1, 1] }), 'left_click');
  refused(run(`${B}computer`, { action: 'type', text: 'x' }), 'type');
  for (const t of ['javascript_tool', 'form_input', 'preview_start', 'tabs_create']) refused(run(B + t, { text: 'x' }), B + t);
});
test('fails closed: malformed JSON, missing fields, a bad input shape', () => {
  for (const r of [run('Bash', {}, { raw: '{not json' }), run('Bash', {}, { raw: '{}' }),
    run('Bash', { nocommand: 1 }), run('Edit', {}),
    run('Read', {}, { raw: JSON.stringify({ tool_name: 'Read', tool_input: { file_path: 'x' } }) }),
    run('Read', {}, { raw: JSON.stringify({ cwd: REPO, tool_input: { file_path: 'x' } }) }),
    run('Read', {}, { raw: JSON.stringify({ cwd: REPO, tool_name: 'Read', tool_input: 'x' }) }),
    run('Read', {}, { raw: JSON.stringify({ cwd: REPO, tool_name: 'Read', tool_input: null }) })]) {
    assert.equal(r.code, 2, r.err);
    assert.match(r.err, /^perturb-guard: refusing, the guard could not decide \(/);
  }
});

// Ruling L227: fail closed on the routes an agent could hit by accident (survey 2026-12-26, claims c9, c11, c12,
// c32, c51, c52, c56). Each refused case has an allowed neighbour.
const setCfg = (k, v) => git(REPO, 'config', k, v);
const unsetCfg = (k) => git(REPO, 'config', '--unset', k);
test('git aliases refused: -c alias.*, --config-env, GIT_CONFIG_* and an alias set in config (c9)', () => {
  refused(bash('git -c alias.p=push p origin trunk'), 'alias');
  refused(bash('git -c Alias.ci=commit ci -m zanzibar'), 'alias');
  // An included file may set an alias or a push refspec (clearing review of 4232cdd).
  refused(bash('git -c include.path=inc push'), 'include.path');
  refused(bash('git -c includeIf.gitdir:~/.path=inc zz origin trunk'), 'includeIf');
  refused(bash('git --config-env=alias.p=X p origin trunk'), 'config-env');
  refused(bash('GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.p GIT_CONFIG_VALUE_0=push git p origin trunk'), 'GIT_CONFIG');
  refused(bash('export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.p GIT_CONFIG_VALUE_0=push'), 'GIT_CONFIG');
  refused(bash('GIT_CONFIG_COUNT=1; git status'), 'GIT_CONFIG');
  allowed(bash('export GIT_PAGER=cat'));
  setCfg('alias.ci', 'commit');
  setCfg('alias.log', 'push origin trunk');
  try {
    refused(bash('git ci -m zanzibar'), 'alias');
    // git ignores an alias that shadows a builtin, so the builtin runs and is allowed.
    allowed(bash('git log -1'));
  } finally { unsetCfg('alias.ci'); unsetCfg('alias.log'); }
  allowed(bash('git -c core.x=y status'));
  allowed(bash('git -c core.x=y push origin feat'));
});
test('push target config refused: -c keys, and refspec-less pushes under such config (c11, c32)', () => {
  onFeat(() => {
    for (const k of ['remote.origin.push=HEAD:trunk', 'push.default=matching', 'branch.feat.merge=refs/heads/trunk',
      'remote.origin.mirror=true', 'core.hooksPath=h', 'hook.x.command=true', 'pull.rebase=true']) refused(bash(`git -c ${k} push`), k.split('=')[0]);
    allowed(bash('git push'));
    setCfg('remote.origin.push', 'HEAD:trunk');
    try {
      refused(bash('git push'), 'remote.origin.push');
      refused(bash('git push origin'), 'remote.origin.push');
      refused(bash('git push origin feat'), 'remote.origin.push');
      allowed(bash('git push origin feat:feat'));
    } finally { unsetCfg('remote.origin.push'); }
    for (const v of ['matching', 'upstream', 'tracking']) {
      setCfg('push.default', v);
      try { refused(bash('git push'), 'push.default'); } finally { unsetCfg('push.default'); }
    }
    // A push refspec in config also maps a refspec with no colon (clearing review of fac2cd3).
    setCfg('remote.origin.push', 'refs/heads/feat:refs/heads/trunk');
    try {
      refused(bash('git push origin feat'), 'remote.origin.push');
      allowed(bash('git push origin feat:feat'));
    } finally { unsetCfg('remote.origin.push'); }
    setCfg('push.default', 'current');
    try { allowed(bash('git push')); } finally { unsetCfg('push.default'); }
  });
});
test('git config writes refused, reads allowed (c32)', () => {
  for (const c of ['git config remote.origin.push HEAD:trunk', 'git config --global alias.p push',
    'git config --add core.x y', 'git config --unset core.x', 'git config set core.x y', 'git config -e',
    'git config --file .git/config core.x y']) refused(bash(c), 'git config');
  for (const c of ['git config --get user.name', 'git config user.name', 'git config -l', 'git config --list --show-origin',
    'git config get user.name', 'git config --get-regexp alias']) allowed(bash(c));
  // remote writes config too; set-head and rename move the default branch the guard reads (class review of d0fc413).
  for (const c of ['git remote set-head origin feat', 'git remote rename origin x', 'git remote add m ../origin.git',
    'git remote set-url --push origin ../other.git', 'git remote rm origin']) refused(bash(c), 'git remote');
  for (const c of ['git remote', 'git remote -v', 'git remote show origin', 'git remote get-url origin']) allowed(bash(c));
  // origin/HEAD moved by hand (class review of 10efb06).
  for (const c of ['git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/feat', 'git symbolic-ref -d refs/remotes/origin/HEAD',
    'git update-ref --no-deref -d refs/remotes/origin/HEAD', 'git update-ref refs/remotes/origin/trunk HEAD', 'git update-ref --stdin',
    'git branch -r -d origin/HEAD', 'git branch -d -r origin/HEAD',
    // Clustered and abbreviated, as git takes them (class review of 3cf0994).
    'git branch -dr origin/HEAD', 'git branch -rD origin/HEAD', 'git branch -rm origin/feat origin/HEAD',
    'git branch --rem --del origin/HEAD']) refused(bash(c), 'remote-tracking');
  refused(run('Write', { file_path: join(REPO, '.git', 'refs', 'remotes', 'origin', 'HEAD') }), 'protected');
  refused(run('Write', { file_path: join(REPO, '.git', 'packed-refs') }), 'protected');
  for (const c of ['git symbolic-ref HEAD', 'git symbolic-ref refs/remotes/origin/HEAD', 'git update-ref refs/heads/x HEAD',
    'git branch -r', 'git branch -r --list', 'git branch -vv', 'git branch -d old', 'git branch -u origin/feat']) allowed(bash(c));
});
test('--git-dir, --work-tree and GIT_DIR before a push or commit refused (the guard reads the repo from -C and cd)', () => {
  for (const c of ['git --git-dir .git push origin trunk', 'git --git-dir=.git push origin feat',
    'git --work-tree . commit -m clean', 'GIT_DIR=.git git push origin feat']) refused(bash(c), 'git-dir');
  allowed(bash('git --git-dir=.git log -1'));
});
test('every commit or tag maker scanned or refused (c51)', () => {
  for (const c of ['git merge --no-ff -m zanzibar feat', 'git tag -a v1 -m zanzibar', 'git tag -m zanzibar v1',
    'git stash push -m zanzibar', 'git stash -m zanzibar', 'git notes add -m zanzibar',
    'git commit-tree HEAD^{tree} -m zanzibar', 'git pull origin zanzibar']) refused(bash(c), 'zanzibar');
  for (const c of ['git cherry-pick trunk', 'git revert HEAD', 'git rebase trunk', 'git am x.patch',
    'git replace --graft HEAD', 'git filter-branch HEAD', 'git fast-import', 'git mktag', 'git subtree split -P x',
    'git hash-object -w -t commit x', 'git commit -C HEAD', 'git commit -c HEAD', 'git commit --reuse-message=HEAD',
    'git commit -aC HEAD', 'git notes add -C HEAD',
    // From the scoped clearing review of 88ba180: these copy another commit's message or note unscanned.
    'git replay --onto feat trunk..side', 'git commit --squash=HEAD -m clean', 'git commit --fixup=HEAD',
    'git notes copy HEAD trunk',
    // From the scoped clearing review of 1067be0: the rest of git's commit makers.
    'git quiltimport --patches p', 'git history reword HEAD', 'git citool', 'git gui citool',
    'git hash-object -wtcommit --stdin', 'git hash-object -wt tag x',
    // They push past the push checks (L230's class table).
    'git send-pack ../origin.git trunk', 'git http-push https://x/r.git trunk',
    // From the review of 3c972b5: transport helpers push past the checks; a rebasing pull replays commits.
    'git remote-https origin https://x/r.git', 'git remote-http origin http://x/r.git', 'git remote-fd 3,4',
    'git pull --rebase origin trunk', 'git pull -r', 'git pull --rebase=merges']) refused(bash(c), 'git ');
  setCfg('pull.rebase', 'true');
  try {
    refused(bash('git pull origin trunk'), 'rebase');
    allowed(bash('git pull --no-rebase origin trunk'));
  } finally { unsetCfg('pull.rebase'); }
  allowed(bash('git pull --rebase=false origin trunk'));
  refused(bash('git commit-tree HEAD^{tree}'), 'stdin');
  // Tags, merges and stashes with a clean message pass; so do the forms that make no object.
  allowed(bash('git tag -a v1 -m clean'));
  allowed(bash('git merge --no-ff -m clean feat'));
  allowed(bash('git commit -m "the -C flag"'));
  for (const c of ['git tag', 'git tag -l', 'git tag -d v1', 'git stash list', 'git stash pop', 'git notes list',
    'git rebase --abort', 'git cherry-pick --quit', 'git hash-object -w x']) allowed(bash(c));
  refused(bash('git status && git tag -a v1 -m clean'), 'after another command');
  for (const c of ['git status && git tag --contains HEAD', 'git status && git tag -n5', 'git status && git tag --points-at HEAD']) allowed(bash(c));
  assert.deepEqual(readdirSync(TMP), []);
});
test('git dir, hooks, hooksPath and frames are protected (c32, c52)', () => {
  const gd = join(REPO, '.git');
  for (const p of [join(gd, 'config'), join(gd, 'hooks', 'post-commit'), join(C, 'skills', 'frames', 'SKILL.md'),
    join(OTHER, '.git', 'config'), join(OTHER, '.git', 'hooks', 'pre-push')]) {
    refused(run('Write', { file_path: p }), 'protected');
  }
  refused(run('Write', { file_path: join(gd, 'worktrees', 'wt', 'config.worktree') }), 'protected');
  refused(bash('echo "[remote \\"origin\\"]" >> .git/config'), 'protected');
  refused(bash('rm -rf .git/hooks'), 'protected');
  refused(bash('rm -rf ~/.claude/skills/frames'), 'protected');
  // A path built by a substitution refuses (clearing review of fac2cd3).
  refused(bash('cp x "$(git rev-parse --git-path hooks)/pre-commit"'), 'substitution');
  refused(bash('echo x >> "$(git rev-parse --git-dir)/config"'), 'substitution');
  refused(bash('echo x > `git rev-parse --git-dir`/config'), 'substitution');
  allowed(bash('echo "$(git rev-parse --git-dir)" > out.txt'));
  allowed(run('Write', { file_path: join(gd, 'description') }));
  allowed(run('Write', { file_path: join(C, 'skills', 'frames-notes', 'a.md') }));
  setCfg('core.hooksPath', 'myhooks');
  try {
    refused(run('Write', { file_path: join(REPO, 'myhooks', 'pre-commit') }), 'protected');
  } finally { unsetCfg('core.hooksPath'); }
  allowed(run('Write', { file_path: join(REPO, 'myhooks', 'pre-commit') }));
});
test('a command the guard does not model is refused when a word names protected config (c12)', () => {
  for (const c of ['ln -sf /x ~/.claude/settings.json', 'truncate -s0 ~/.claude/settings.json',
    'install f ~/.claude/settings.json', 'dd if=f of=~/.claude/settings.json', 'rsync f ~/.claude/settings.json',
    'rsync -a skills/ ~/.claude/', 'find ~/.claude -delete', 'find ~/.claude -name x -exec rm {} +',
    'touch ~/.claude/skills/frames/SKILL.md', 'chmod 000 ~/.claude/CLAUDE.md', 'mkdir -p ~/.claude/scripts/x',
    'echo x > "$USERPROFILE/.claude/settings.json"', 'echo x > ${USERPROFILE}/.claude/settings.json',
    'node x.mjs ~/.claude/settings.json', 'git checkout -- .claude/settings.json',
    'sed -i s/a/b/ ~/.claude/settings.json a.txt', 'tree -o ~/.claude/settings.json',
    'find . -maxdepth 0 -fprint .claude/settings.local.json',
    `git -C "${C}" restore settings.json`]) refused(bash(c), 'protected');
  mkdirSync(join(REPO, '.claude'), { recursive: true });
  writeFileSync(join(REPO, '.claude', 'settings.local.json'), '{}');
  try {
    refused(bash('git clean -fdx'), 'protected');
    refused(bash('find . -name x -delete'), 'protected');
    allowed(bash('git clean -n'));
  } finally { rmSync(join(REPO, '.claude'), { recursive: true }); }
  // A repo root holds its git dir, which find and rsync never use to move a push (clearing review of 4232cdd).
  for (const c of ["find . -name '*.mjs' -exec grep -l foo {} +", "find . -type f -name '*.txt' -delete",
    'rsync -a ./ ../backup/']) allowed(bash(c));
  // Readers, an interpreter's own script, and the same commands elsewhere pass.
  for (const c of ['cat ~/.claude/settings.json', 'ls ~/.claude', 'grep -r x ~/.claude', 'find ~/.claude -name "*.md"',
    'head -5 ~/.claude/CLAUDE.md', 'node ~/.claude/scripts/costs.mjs table', 'bash ~/.claude/scripts/commit-scan.sh .',
    'ln -sf a.txt b.txt', 'truncate -s0 b.txt', 'dd if=a.txt of=b.txt', 'rsync a.txt b.txt', 'touch b.txt',
    'for f in ~/.claude/scripts/*; do echo "$f"; done', 'node --import x ~/.claude/scripts/costs.mjs table',
    'cut -d, -f1 ~/.claude/settings.json', 'sed -i s/a/b/ a.txt b.txt', 'git checkout -- a.txt', `git -C "${C}" status`]) {
    allowed(bash(c));
  }
  allowed(bash('git clean -fdx', { cwd: OTHER }));
});

// Ruling L230: deterministic wherever possible. Every git subcommand this git lists is in the guard's class table, and
// each one the table calls out of scope is named in the header. A missing name fails; an extra one never does, since
// CI's gits differ by platform and version.
test('every git subcommand git --list-cmds=main lists is in the guard\'s class table', () => {
  const src = readFileSync(GUARD, 'utf8');
  const block = /const GIT_CLASSES = \{([\s\S]*?)\n\};/.exec(src);
  assert.ok(block, 'no GIT_CLASSES table in perturb-guard.mjs');
  const classes = new Map([...block[1].matchAll(/^\s*([a-z]+): ['`]([^'`]*)['`]/gm)].map((m) => [m[1], m[2].trim().split(/\s+/)]));
  assert.deepEqual([...classes.keys()].sort(), ['harmless', 'out', 'push', 'refuse', 'scan']);
  const all = [...classes.values()].flat();
  assert.deepEqual(all.filter((s, i) => all.indexOf(s) !== i), [], 'a subcommand in two classes');
  const r = spawnSync('git', ['--list-cmds=main'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const listed = r.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
  assert.ok(listed.length > 50, `git listed only ${listed.length} commands`);
  const missing = listed.filter((s) => !all.includes(s));
  assert.deepEqual(missing, [], `git subcommands missing from GIT_CLASSES: ${missing.join(', ')}`);
  const header = src.slice(0, src.indexOf('import '));
  const unnamed = classes.get('out').filter((s) => !new RegExp(`(^|[\\s,(])${s.replace(/[.-]/g, '\\$&')}($|[\\s,);])`, 'm').test(header));
  assert.deepEqual(unnamed, [], `out-of-scope subcommands the header does not name: ${unnamed.join(', ')}`);
});

// Owner's ruling 2026-12-26: main and master stay protected whatever origin/HEAD names, moved or deleted.
test('main and master refused with origin/HEAD moved or deleted; a feature branch allowed', () => {
  const pushes = () => {
    for (const c of ['git push origin main', 'git push origin master', 'git push origin HEAD:refs/heads/main',
      'git push origin feat:master']) refused(bash(c), 'main and master');
    allowed(bash('git push origin feat'));
    allowed(bash('git push origin HEAD:showcase/2026-12-26-x'));
  };
  try {
    git(REPO, 'push', '-q', 'origin', 'trunk:side');
    git(REPO, 'fetch', '-q', 'origin');
    git(REPO, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/side');
    pushes();
    git(REPO, 'symbolic-ref', '-d', 'refs/remotes/origin/HEAD');
    pushes();
    git(REPO, 'checkout', '-q', '-b', 'master');
    try { refused(bash('git push'), 'master'); } finally { git(REPO, 'checkout', '-q', 'trunk'); git(REPO, 'branch', '-q', '-D', 'master'); }
  } finally {
    git(REPO, 'remote', 'set-head', 'origin', 'trunk');
    git(REPO, 'push', '-q', 'origin', '--delete', 'side');
    git(REPO, 'fetch', '-q', '--prune', 'origin');
  }
});
