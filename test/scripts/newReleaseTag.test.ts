import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

/**
 * `scripts/ci/newReleaseTag.cjs` decides whether the release workflow
 * publishes to npm. The November 30 release published nothing new and still
 * ran `npm publish`, because HEAD was the 4.18.1 release commit and carried
 * its tag; npm refused to publish 4.18.1 again and the job failed.
 *
 * `require` rather than `import` for the reason `e2eReportWorkflow.test.ts`
 * gives: the module is `.cjs` and this file runs in Jest's CommonJS project.
 */

const ROOT = resolve(__dirname, '../..');
const MODULE = join(ROOT, 'scripts/ci/newReleaseTag.cjs');

// eslint-disable-next-line ts/no-require-imports -- CommonJS module; see the docblock.
const { newReleaseTag } = require(MODULE) as {
  newReleaseTag: (before: string[], atHead: string[]) => string | undefined;
};

describe('newReleaseTag', () => {
  it('should name no release when HEAD is the last release, as after a week with no merges', () => {
    const before = ['v4.18.0', 'v4.18.1'];

    const tag = newReleaseTag(before, ['v4.18.1']);

    expect(tag).toBeUndefined();
  });

  it('should name the tag semantic-release just created', () => {
    const before = ['v4.18.0', 'v4.18.1'];

    const tag = newReleaseTag(before, ['v4.18.2']);

    expect(tag).toBe('v4.18.2');
  });

  it('should name no release when HEAD has no tag', () => {
    expect(newReleaseTag(['v4.18.1'], [])).toBeUndefined();
  });

  it('should ignore a tag that is not a version', () => {
    expect(newReleaseTag(['v4.18.1'], ['main-skill'])).toBeUndefined();
  });
});

/**
 * The command line the workflow runs, against a real repository: the case
 * above passes whether or not the script reads git and its argument the way
 * the workflow calls it.
 */
describe('newReleaseTag on the command line', () => {
  let repo: string;

  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
  const run = (beforeFile: string): { status: number; out: string } => {
    try {
      const out = execFileSync('node', [MODULE, beforeFile], { cwd: repo, encoding: 'utf8' });
      return { status: 0, out: out.trim() };
    } catch (error) {
      const failed = error as { status: number; stdout: string };
      return { status: failed.status, out: String(failed.stdout).trim() };
    }
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'maidr-release-tag-'));
    git('init', '-q');
    git('-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'chore(release): 4.18.1');
    git('tag', 'v4.18.1');
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it('should exit 1 with nothing printed when no release was cut', () => {
    const before = join(repo, 'tags-before');
    writeFileSync(before, git('tag', '--list'));

    const result = run(before);

    expect(result).toEqual({ status: 1, out: '' });
  });

  it('should exit 3, not 1, when it cannot read the tags it is given', () => {
    // Node exits 1 on an uncaught error, which the workflow would read as "no
    // release" and skip the publish of a release semantic-release had tagged.
    const result = run(join(repo, 'no-such-file'));

    expect(result).toEqual({ status: 3, out: '' });
  });

  it('should print the tag of a release cut in this run', () => {
    const before = join(repo, 'tags-before');
    writeFileSync(before, git('tag', '--list'));
    git('-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'chore(release): 4.18.2');
    git('tag', 'v4.18.2');

    const result = run(before);

    expect(result).toEqual({ status: 0, out: 'v4.18.2' });
  });
});

describe('the release workflow', () => {
  const lines = readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8')
    .split('\n')
    .map(line => line.trim())
    .filter(line => !line.startsWith('#'));

  it('should list the tags before semantic-release runs', () => {
    const list = lines.indexOf('git tag --list > "$RUNNER_TEMP/tags-before"');
    const release = lines.indexOf('npx semantic-release');

    expect(list).toBeGreaterThan(-1);
    expect(release).toBeGreaterThan(list);
  });

  it('should take the new release from the module, not from any tag on HEAD', () => {
    expect(lines.some(line => line.includes('node scripts/ci/newReleaseTag.cjs "$RUNNER_TEMP/tags-before"'))).toBe(true);
    expect(lines.some(line => line.includes('git describe --tags --exact-match HEAD'))).toBe(false);
  });

  it('should take only exit 1 as no release, and fail the job on any other error', () => {
    const release = lines.join('\n');

    expect(release).toContain('TAG=$(node scripts/ci/newReleaseTag.cjs "$RUNNER_TEMP/tags-before") || status=$?');
    expect(release).toContain('elif [ "$status" -ne 1 ]; then');
    expect(release).toContain('exit "$status"');
    expect(lines.some(line => line.startsWith('if TAG=$(node scripts/ci/newReleaseTag.cjs'))).toBe(false);
  });

  it('should still publish only on a new release', () => {
    const publish = lines.findIndex(line => line === 'run: npm publish --access public --provenance');

    expect(lines[publish - 1]).toBe('if: steps.semantic-release.outputs.new_release == \'true\'');
  });
});
