// Fetches live public profile data for GitHub, Codeforces, and LeetCode.
// The snapshot is committed so the README can render without using fake sample data.
import { mkdir, writeFile, readFile } from 'node:fs/promises';

const config = JSON.parse(await readFile(new URL('config.json', import.meta.url), 'utf8'));
const token = process.env.GITHUB_TOKEN;
if (!token) throw new Error('GITHUB_TOKEN is required. GitHub Actions provides this automatically.');

const timeout = 30_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(timeout),
    headers: {
      'User-Agent': 'SumanCodex-profile-updater',
      Accept: 'application/json',
      ...options.headers,
    },
  });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response.json();
}

async function githubGraphql(query, variables) {
  const response = await getJson('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (response.errors?.length) throw new Error(`GitHub GraphQL: ${response.errors.map((e) => e.message).join('; ')}`);
  return response.data;
}

async function fetchGitHub() {
  const to = new Date();
  const from = new Date(to.getTime() - 364 * 24 * 60 * 60 * 1000);
  const variables = { login: config.username, from: from.toISOString(), to: to.toISOString() };
  const { user } = await githubGraphql(`query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      followers { totalCount }
      pullRequests { totalCount }
      issues { totalCount }
      contributionsCollection(from: $from, to: $to) {
        totalCommitContributions
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount contributionLevel weekday } }
        }
      }
    }
  }`, variables);
  if (!user) throw new Error(`GitHub user ${config.username} was not found.`);

  const repos = [];
  let after = null;
  do {
    const page = (await githubGraphql(`query($login: String!, $after: String) {
      user(login: $login) {
        repositories(first: 100, after: $after, ownerAffiliations: OWNER, privacy: PUBLIC) {
          pageInfo { hasNextPage endCursor }
          nodes {
            name description url isFork stargazerCount
            primaryLanguage { name color }
            languages(first: 20) { edges { size node { name color } } }
          }
        }
      }
    }`, { login: config.username, after })).user.repositories;
    repos.push(...page.nodes);
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);

  const languageSizes = {};
  for (const repo of repos.filter((item) => !item.isFork)) {
    for (const { size, node } of repo.languages.edges) {
      languageSizes[node.name] ??= { name: node.name, size: 0 };
      languageSizes[node.name].size += size;
    }
  }

  const calendar = user.contributionsCollection.contributionCalendar;
  const levels = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
  const days = calendar.weeks.flatMap((week) => week.contributionDays).map((day) => ({
    date: day.date,
    count: day.contributionCount,
    level: levels[day.contributionLevel] ?? 0,
    weekday: day.weekday,
  }));

  return {
    totalContributions: calendar.totalContributions,
    days,
    commits: user.contributionsCollection.totalCommitContributions,
    pullRequests: user.pullRequests.totalCount,
    issues: user.issues.totalCount,
    stars: repos.reduce((total, repo) => total + repo.stargazerCount, 0),
    repos: repos.length,
    followers: user.followers.totalCount,
    languages: Object.values(languageSizes).sort((a, b) => b.size - a.size),
    repoList: repos.map((repo) => ({
      name: repo.name,
      description: repo.description,
      url: repo.url,
      language: repo.primaryLanguage?.name ?? '',
      color: repo.primaryLanguage?.color ?? '',
    })),
  };
}

async function codeforcesApi(method, params) {
  const url = new URL(`https://codeforces.com/api/${method}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const response = await getJson(url);
  if (response.status !== 'OK') throw new Error(`Codeforces ${method}: ${response.comment ?? 'request failed'}`);
  return response.result;
}

async function fetchCodeforces() {
  const handle = config.profiles.codeforces;
  if (!handle) throw new Error('Missing profiles.codeforces in profile/config.json');

  const [user] = await codeforcesApi('user.info', { handles: handle });
  await sleep(2200); // Codeforces allows at most one API request every two seconds.

  const submissions = [];
  const pageSize = 1000;
  for (let from = 1; ; from += pageSize) {
    const page = await codeforcesApi('user.status', { handle, from, count: pageSize });
    submissions.push(...page);
    if (page.length < pageSize) break;
    await sleep(2200);
  }

  const solved = new Set();
  for (const submission of submissions) {
    const problem = submission.problem;
    if (submission.verdict === 'OK' && problem?.contestId != null && problem?.index) {
      solved.add(`${problem.contestId}-${problem.index}`);
    }
  }

  return {
    username: handle,
    rating: user.rating ?? 0,
    maxRating: user.maxRating ?? 0,
    rank: user.rank ?? 'Unrated',
    maxRank: user.maxRank ?? 'Unrated',
    solvedProblems: solved.size,
    submissions: submissions.length,
  };
}

async function fetchLeetCode() {
  const username = config.profiles.leetcode;
  if (!username) throw new Error('Missing profiles.leetcode in profile/config.json');

  const query = `query profile($username: String!) {
    matchedUser(username: $username) {
      username
      profile { ranking }
      submitStatsGlobal { acSubmissionNum { difficulty count submissions } }
      languageProblemCount { languageName problemsSolved }
    }
  }`;
  const response = await getJson('https://leetcode.com/graphql/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://leetcode.com',
      Referer: `https://leetcode.com/u/${username}/`,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    },
    body: JSON.stringify({ query, variables: { username } }),
  });
  if (response.errors?.length) throw new Error(`LeetCode GraphQL: ${response.errors.map((e) => e.message).join('; ')}`);
  const user = response.data?.matchedUser;
  if (!user) throw new Error(`LeetCode user ${username} was not found or is not public.`);

  const counts = Object.fromEntries((user.submitStatsGlobal?.acSubmissionNum ?? []).map((item) => [item.difficulty, item.count]));
  return {
    username,
    ranking: user.profile?.ranking ?? null,
    solved: counts.All ?? null,
    easy: counts.Easy ?? null,
    medium: counts.Medium ?? null,
    hard: counts.Hard ?? null,
    languages: (user.languageProblemCount ?? []).map((item) => ({
      name: item.languageName,
      solved: item.problemsSolved,
    })).sort((a, b) => b.solved - a.solved),
  };
}

function getStreaks(days) {
  let best = 0;
  let run = 0;
  for (const day of days) {
    run = day.count > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  let index = days.length - 1;
  if (index >= 0 && days[index].count === 0) index--;
  let current = 0;
  while (index >= 0 && days[index].count > 0) {
    current++;
    index--;
  }
  return { currentStreak: current, longestStreak: best };
}

console.log(`Fetching live profiles for ${config.username}, ${config.profiles.codeforces}, and ${config.profiles.leetcode}...`);
const [github, codeforces, leetcode] = await Promise.all([
  fetchGitHub(),
  fetchCodeforces(),
  fetchLeetCode(),
]);
const updatedAt = new Date().toISOString();
const snapshot = {
  updatedAt,
  ...github,
  ...getStreaks(github.days),
  codeforces,
  leetcode,
};

await mkdir(new URL('data/', import.meta.url), { recursive: true });
await writeFile(new URL('data/github.json', import.meta.url), `${JSON.stringify(snapshot, null, 2)}\n`);
console.log(`Saved ${snapshot.days.length} GitHub contribution days, ${snapshot.repos} repositories, ${codeforces.solvedProblems} Codeforces problems, and ${leetcode.solved ?? '—'} LeetCode problems.`);
console.log(`Profile snapshot updated at ${updatedAt}.`);
