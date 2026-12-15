import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const OUT_DIR = path.join(__dirname, 'data');
const OUT_PATH = path.join(OUT_DIR, 'github.json');

const QUERY = `
query ProfileData($login: String!, $cursor: String) {
  user(login: $login) {
    login
    followers {
      totalCount
    }
    pullRequests {
      totalCount
    }
    issues {
      totalCount
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            weekday
          }
        }
      }
    }
    repositories(
      first: 100
      after: $cursor
      ownerAffiliations: OWNER
      isFork: false
      privacy: PUBLIC
      orderBy: { field: UPDATED_AT, direction: DESC }
    ) {
      totalCount
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
  }
}
`;

async function fetchGraphQL(token, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': `${variables.login}-profile-cards`
    },
    body: JSON.stringify({ query: QUERY, variables })
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${body}`);
  }

  const json = await res.json();
  if (json.errors && json.errors.length > 0) {
    throw new Error(`GitHub GraphQL error: ${JSON.stringify(json.errors)}`);
  }
  return json.data;
}

async function main() {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    console.log('GITHUB_TOKEN is not set. Skipping GitHub fetch (cards will use sample data if no cached data exists).');
    process.exit(0);
  }

  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  const login = config.username;
  if (!login) {
    throw new Error('Missing "username" in profile/config.json');
  }

  let cursor = null;
  let user = null;
  const allRepos = [];

  do {
    const data = await fetchGraphQL(token, { login, cursor });
    if (!data?.user) {
      throw new Error(`GitHub user "${login}" not found.`);
    }
    user = data.user;
    allRepos.push(...(user.repositories?.nodes ?? []));
    const pageInfo = user.repositories?.pageInfo;
    cursor = pageInfo?.hasNextPage ? pageInfo.endCursor : null;
  } while (cursor);

  let stars = 0;
  const langMap = new Map();

  for (const repo of allRepos) {
    stars += repo.stargazerCount ?? 0;
    for (const edge of repo.languages?.edges ?? []) {
      const name = edge.node?.name;
      if (!name) continue;
      const prev = langMap.get(name) ?? { name, bytes: 0, color: edge.node.color ?? null };
      prev.bytes += edge.size ?? 0;
      if (!prev.color && edge.node.color) prev.color = edge.node.color;
      langMap.set(name, prev);
    }
  }

  const languages = [...langMap.values()]
    .filter((l) => l.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes);

  const cc = user.contributionsCollection;
  const commits = (cc?.totalCommitContributions ?? 0) + (cc?.restrictedContributionsCount ?? 0);
  const pullRequests = Math.max(
    user.pullRequests?.totalCount ?? 0,
    cc?.totalPullRequestContributions ?? 0
  );
  const issues = Math.max(
    user.issues?.totalCount ?? 0,
    cc?.totalIssueContributions ?? 0
  );

  const output = {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    stats: {
      commits,
      pullRequests,
      issues,
      stars,
      repos: user.repositories?.totalCount ?? allRepos.length,
      followers: user.followers?.totalCount ?? 0
    },
    languages,
    calendar: {
      totalContributions: cc?.contributionCalendar?.totalContributions ?? 0,
      weeks: cc?.contributionCalendar?.weeks ?? []
    }
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log(`Saved GitHub data for ${user.login} to ${path.relative(ROOT, OUT_PATH)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
