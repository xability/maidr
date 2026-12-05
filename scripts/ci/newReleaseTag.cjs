'use strict';

/**
 * Names the tag semantic-release created in this run, if it created one.
 *
 * The release workflow publishes to npm, and pings r-maidr, py-maidr and
 * maidr-skill, only when semantic-release cut a release. It used to decide
 * that by asking whether HEAD carries a tag, and HEAD carries one whenever
 * nothing has merged since the last release: `main` then ends at that
 * release's own `chore(release)` commit and its tag. On November 30 the week
 * had no commits, semantic-release rightly released nothing, the old check
 * still read `v4.18.1` off HEAD, and `npm publish` failed the job trying to
 * publish 4.18.1 again ("You cannot publish over the previously published
 * versions"). Any week without a merge would have done the same.
 *
 * So the workflow lists the tags before semantic-release runs, and a tag on
 * HEAD counts only when it is not in that list.
 *
 * A module rather than shell in the workflow's YAML so that a test can reach
 * it, as `waitForNpmVersion.cjs` is. `test/scripts/newReleaseTag.test.ts`
 * exercises it and checks that the workflow still gates the publish on it.
 *
 * Usage: node scripts/ci/newReleaseTag.cjs <file of the tags before the run>
 * Prints the new tag and exits 0, or prints nothing and exits 1. Exits 2 on a
 * usage error and 3 when it cannot tell -- the file unreadable, git failing --
 * so that the workflow fails the job rather than reading an error as "no
 * release": node exits 1 on an uncaught error, which would skip the publish
 * after semantic-release had already tagged and pushed.
 */

const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const process = require('node:process');

/**
 * The tag on HEAD that was not there before the run.
 *
 * @param {string[]} before The tags the repository had before semantic-release ran.
 * @param {string[]} atHead The tags on HEAD after it ran.
 * @returns {string | undefined} The new release's tag, or undefined when there is none.
 */
function newReleaseTag(before, atHead) {
  const known = new Set(before.map(tag => tag.trim()).filter(Boolean));
  return atHead.map(tag => tag.trim()).find(tag => tag && /^v\d/.test(tag) && !known.has(tag));
}

/**
 * Non-empty lines of a command's or a file's output.
 *
 * @param {string} text The output.
 * @returns {string[]} Its lines.
 */
function lines(text) {
  return text.split('\n').map(line => line.trim()).filter(Boolean);
}

module.exports = { newReleaseTag };

if (require.main === module) {
  const [beforeFile] = process.argv.slice(2);
  if (!beforeFile) {
    console.error('Usage: node scripts/ci/newReleaseTag.cjs <file of the tags before the run>');
    process.exit(2);
  }
  let tag;
  try {
    const before = lines(readFileSync(beforeFile, 'utf8'));
    const atHead = lines(execFileSync('git', ['tag', '--points-at', 'HEAD'], { encoding: 'utf8' }));
    tag = newReleaseTag(before, atHead);
  } catch (error) {
    console.error('[newReleaseTag] could not tell whether a release was cut:', error);
    process.exit(3);
  }
  if (tag) {
    console.log(tag);
  } else {
    process.exitCode = 1;
  }
}
