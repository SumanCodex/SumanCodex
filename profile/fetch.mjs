// Reads public GitHub data into profile/data/github.json
import { mkdir, writeFile, readFile } from 'node:fs/promises';

const config = JSON.parse(await readFile(new URL('config.json', import.meta.url), 'utf8'));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN set, so nothing was fetched. Cards will use sample data unless profile/data/github.json exists.');
  process.exit(0);
}

async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`GitHub API returned ${res.status}: ${await res.text()}`);
  const json = await res.json();
  if (json.errors) throw new Error(json.errors.map((e) => e.message).join('; '));
  return json.data;
}

const { user } = await gql(`query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      totalCommitContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel weekday } }
      }
    }
  }
}`, { login: config.username });
if (!user) throw new Error(`No GitHub user called ${config.username}`);

const repos = [];
let after = null;
do {
  const page = (await gql(`query($login: String!, $after: String) {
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

const languages = {};
for (const repo of repos.filter((r) => !r.isFork)) {
  for (const { size, node } of repo.languages.edges) {
    languages[node.name] ??= { name: node.name, size: 0 };
    languages[node.name].size += size;
  }
}

const calendar = user.contributionsCollection.contributionCalendar;
const levels = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const data = {
  totalContributions: calendar.totalContributions,
  days: calendar.weeks.flatMap((w) => w.contributionDays).map((d) => ({
    date: d.date, count: d.contributionCount, level: levels[d.contributionLevel], weekday: d.weekday,
  })),
  commits: user.contributionsCollection.totalCommitContributions,
  pullRequests: user.pullRequests.totalCount,
  issues: user.issues.totalCount,
  stars: repos.reduce((n, r) => n + r.stargazerCount, 0),
  repos: repos.length,
  followers: user.followers.totalCount,
  languages: Object.values(languages).sort((a, b) => b.size - a.size),
  repoList: repos.map((r) => ({
    name: r.name, description: r.description, url: r.url,
    language: r.primaryLanguage?.name ?? '', color: r.primaryLanguage?.color ?? '',
  })),
};

await mkdir(new URL('data/', import.meta.url), { recursive: true });
await writeFile(new URL('data/github.json', import.meta.url), JSON.stringify(data, null, 2));
console.log(`Saved ${data.days.length} days and ${data.repos} repos for ${config.username}.`);
