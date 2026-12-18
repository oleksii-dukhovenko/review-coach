import { config } from "./config.ts";
import { runOrThrow } from "./shell.ts";
import { prKeyOf, type PrKind, type PullRequest, type ReviewThread } from "./types.ts";

type PrRef = { owner: string; repo: string; number: number };

type SearchHit = { number: number; repository: { nameWithOwner: string } };

const PULL_REQUEST_QUERY = `
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name }
    pullRequest(number: $number) {
      title body url state isDraft createdAt updatedAt additions deletions
      headRefOid baseRefOid baseRefName headRefName isCrossRepository author { login }
      reviewDecision
      reviewRequests(first: 1) { totalCount }
      reviews(first: 50) { nodes { author { login } } }
      reviewThreads(first: 100) {
        nodes {
          id isResolved isOutdated path line diffSide
          comments(first: 50) { nodes { databaseId author { login } body createdAt } }
        }
      }
    }
  }
}`;

let cachedViewerLogin: string | undefined;

async function runGh(args: string[], input?: string): Promise<string> {
  return runOrThrow("gh", args, { input });
}

async function runGhJson<T>(args: string[], input?: string): Promise<T> {
  return JSON.parse(await runGh(args, input)) as T;
}

export async function fetchViewerLogin(): Promise<string> {
  cachedViewerLogin ??= (await runGh(["api", "user", "--jq", ".login"])).trim();
  return cachedViewerLogin;
}

function repoFilters(): string[] {
  return config.onlyRepos.flatMap((repo) => ["--repo", repo]);
}

async function searchOpenPrs(filter: string): Promise<PrRef[]> {
  const hits = await runGhJson<SearchHit[]>([
    "search", "prs", filter, ...repoFilters(), "--state=open", "--json", "number,repository", "--limit", "50",
  ]);
  return hits.map(toPrRef);
}

function toPrRef(hit: SearchHit): PrRef {
  const [owner, repo] = hit.repository.nameWithOwner.split("/");
  return { owner, repo, number: hit.number };
}

export function searchReviewRequests(): Promise<PrRef[]> {
  return searchOpenPrs("--review-requested=@me");
}

export function searchMyOpenPrs(): Promise<PrRef[]> {
  return searchOpenPrs("--author=@me");
}

type RawComment = { databaseId: number; author: { login: string } | null; body: string; createdAt: string };

type RawThread = {
  id: string;
  isResolved: boolean;
  isOutdated: boolean;
  path: string;
  line: number | null;
  diffSide: "LEFT" | "RIGHT";
  comments: { nodes: RawComment[] };
};

type RawPullRequest = {
  title: string;
  body: string;
  url: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  createdAt: string;
  updatedAt: string;
  additions: number;
  deletions: number;
  headRefOid: string;
  baseRefOid: string;
  baseRefName: string;
  headRefName: string;
  isCrossRepository: boolean;
  author: { login: string } | null;
  reviewDecision: PullRequest["reviewDecision"];
  reviewRequests: { totalCount: number };
  reviews: { nodes: { author: { login: string } | null }[] };
  reviewThreads: { nodes: RawThread[] };
};

/** People asked to review, plus anyone else who already did. */
function reviewerCountOf(raw: RawPullRequest): number {
  const author = raw.author?.login;
  const reviewers = new Set(raw.reviews.nodes.map((review) => review.author?.login).filter((login) => login && login !== author));
  return raw.reviewRequests.totalCount + reviewers.size;
}

type RawRepository = { defaultBranchRef: { name: string } | null; pullRequest: RawPullRequest };

async function fetchRawRepository(ref: PrRef): Promise<RawRepository> {
  const response = await runGhJson<{ data: { repository: RawRepository } }>([
    "api", "graphql",
    "-F", `owner=${ref.owner}`, "-F", `name=${ref.repo}`, "-F", `number=${ref.number}`,
    "-f", `query=${PULL_REQUEST_QUERY}`,
  ]);
  return response.data.repository;
}

async function fetchRawPullRequest(ref: PrRef): Promise<RawPullRequest> {
  return (await fetchRawRepository(ref)).pullRequest;
}

function toReviewThread(raw: RawThread): ReviewThread {
  return {
    id: raw.id,
    path: raw.path,
    line: raw.line,
    side: raw.diffSide,
    isOutdated: raw.isOutdated,
    comments: raw.comments.nodes.map((comment) => ({
      databaseId: comment.databaseId,
      author: comment.author?.login ?? "ghost",
      body: comment.body,
      createdAt: comment.createdAt,
    })),
  };
}

/** A thread waits on me when it is open and someone else spoke last. */
function isWaitingOnMe(thread: ReviewThread, viewerLogin: string): boolean {
  const lastComment = thread.comments.at(-1);
  return lastComment !== undefined && lastComment.author !== viewerLogin;
}

function openThreadsWaitingOnMe(raw: RawPullRequest, viewerLogin: string): ReviewThread[] {
  const openThreads = raw.reviewThreads.nodes.filter((thread) => !thread.isResolved).map(toReviewThread);
  return openThreads.filter((thread) => isWaitingOnMe(thread, viewerLogin));
}

export async function fetchPullRequest(ref: PrRef, kind: PrKind): Promise<PullRequest> {
  const repository = await fetchRawRepository(ref);
  const raw = repository.pullRequest;
  const viewerLogin = await fetchViewerLogin();
  return {
    key: prKeyOf(ref.owner, ref.repo, ref.number),
    ...ref,
    kind,
    isDraft: raw.isDraft,
    title: raw.title,
    body: raw.body,
    author: raw.author?.login ?? "ghost",
    url: raw.url,
    headSha: raw.headRefOid,
    baseSha: raw.baseRefOid,
    baseRef: raw.baseRefName,
    headRef: raw.headRefName,
    defaultBranch: repository.defaultBranchRef?.name,
    isFromFork: raw.isCrossRepository,
    additions: raw.additions,
    deletions: raw.deletions,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    openThreads: kind === "mine" ? openThreadsWaitingOnMe(raw, viewerLogin) : [],
    reviewDecision: raw.reviewDecision,
    reviewerCount: reviewerCountOf(raw),
  };
}

export async function fetchPrState(ref: PrRef): Promise<RawPullRequest["state"]> {
  return (await fetchRawPullRequest(ref)).state;
}

export type ReviewEvent = "APPROVE" | "REQUEST_CHANGES" | "COMMENT";

// - start_line and start_side make it a comment on several lines.
export type ReviewCommentInput = {
  path: string;
  line: number;
  side: "LEFT" | "RIGHT";
  body: string;
  start_line?: number;
  start_side?: "LEFT" | "RIGHT";
};

export type ReviewInput = { event: ReviewEvent; body: string; comments: ReviewCommentInput[]; commitSha: string };

type PostedReview = { id: number; state: string; html_url: string };

const EXPECTED_REVIEW_STATE: Record<ReviewEvent, string> = {
  APPROVE: "APPROVED",
  REQUEST_CHANGES: "CHANGES_REQUESTED",
  COMMENT: "COMMENTED",
};

/** Posts a review, then reads it back to prove it landed. */
export async function postReview(ref: PrRef, review: ReviewInput): Promise<string> {
  const reviewsPath = `repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/reviews`;
  const payload = JSON.stringify({
    event: review.event, body: review.body, comments: review.comments, commit_id: review.commitSha,
  });
  const posted = await runGhJson<PostedReview>(["api", "-X", "POST", reviewsPath, "--input", "-"], payload);
  const readBack = await runGhJson<PostedReview>(["api", `${reviewsPath}/${posted.id}`]);
  if (readBack.state !== EXPECTED_REVIEW_STATE[review.event]) {
    throw new Error(`Review ${posted.id} reads back as ${readBack.state}, not ${EXPECTED_REVIEW_STATE[review.event]}`);
  }
  return readBack.html_url;
}

type PostedComment = { id: number; body: string; html_url: string };

/** Replies to a review thread, then reads the reply back. */
export async function postThreadReply(ref: PrRef, lastCommentId: number, body: string): Promise<string> {
  const repliesPath = `repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/comments/${lastCommentId}/replies`;
  const posted = await runGhJson<PostedComment>(["api", "-X", "POST", repliesPath, "--input", "-"], JSON.stringify({ body }));
  const readBack = await runGhJson<PostedComment>(["api", `repos/${ref.owner}/${ref.repo}/pulls/comments/${posted.id}`]);
  if (readBack.body !== body) throw new Error(`Reply ${posted.id} did not read back with the posted text`);
  return readBack.html_url;
}

export async function fetchRepoFile(owner: string, repo: string, filePath: string): Promise<string> {
  const encoded = await runGh(["api", `repos/${owner}/${repo}/contents/${filePath}`, "--jq", ".content"]);
  return Buffer.from(encoded, "base64").toString("utf8");
}

const MY_REVIEW_COMMENTS_QUERY = `
query($search: String!, $login: String!) {
  search(query: $search, type: ISSUE, first: 25) {
    nodes {
      ... on PullRequest {
        reviews(first: 20, author: $login) {
          nodes { comments(first: 30) { nodes { path body replyTo { id } } } }
        }
      }
    }
  }
}`;

export type PastComment = { path: string; body: string };

type RawPastComment = PastComment & { replyTo: { id: string } | null };

type RawReviewedPr = { reviews: { nodes: { comments: { nodes: RawPastComment[] } }[] } };

/** Comments I started on this owner's PRs, newest PR first; replies are left out. */
export async function fetchMyReviewComments(owner: string): Promise<PastComment[]> {
  const search = `is:pr user:${owner} reviewed-by:@me -author:@me sort:updated-desc`;
  const response = await runGhJson<{ data: { search: { nodes: RawReviewedPr[] } } }>([
    "api", "graphql", "-f", `search=${search}`, "-f", `login=${await fetchViewerLogin()}`, "-f", `query=${MY_REVIEW_COMMENTS_QUERY}`,
  ]);
  const comments = response.data.search.nodes.flatMap((pr) => pr.reviews.nodes).flatMap((review) => review.comments.nodes);
  return comments.filter((comment) => comment.replyTo === null).map(({ path, body }) => ({ path, body }));
}

/** A PR met while following branch links. */
export type BranchLink = {
  number: number;
  title: string;
  url: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  baseRef: string;
  headRef: string;
  isCrossRepository: boolean;
  mergedAt: string | null;
};

// - below: PRs whose head is this branch.
// - above: PRs whose base is this branch.
// - null skips that side.
export type LinkRequest = { below: string | null; above: string | null };

export type LinkResult = { below: BranchLink[]; above: BranchLink[] };

type LinkSide = keyof LinkRequest;

type RawLink = Omit<BranchLink, "baseRef" | "headRef"> & { baseRefName: string; headRefName: string };

const LINK_FIELDS = "nodes { number title url state baseRefName headRefName isCrossRepository mergedAt }";

// - Newest first: busy branches still find recent PRs.
const NEWEST_TEN = "first: 10, orderBy: { field: CREATED_AT, direction: DESC }";

const LINK_LOOKUPS: Record<LinkSide, string> = {
  below: `below: pullRequests(headRefName: $below, states: [OPEN, MERGED], ${NEWEST_TEN}) { ${LINK_FIELDS} }`,
  above: `above: pullRequests(baseRefName: $above, states: [OPEN], ${NEWEST_TEN}) { ${LINK_FIELDS} }`,
};

function requestedSides(request: LinkRequest): LinkSide[] {
  const sides: LinkSide[] = ["below", "above"];
  return sides.filter((side) => request[side] !== null);
}

function linksQuery(sides: LinkSide[]): string {
  const variables = sides.map((side) => `, $${side}: String!`).join("");
  const lookups = sides.map((side) => LINK_LOOKUPS[side]).join("\n");
  return `query($owner: String!, $name: String!${variables}) {
  repository(owner: $owner, name: $name) {
${lookups}
  }
}`;
}

function toBranchLinks(found: { nodes: RawLink[] } | undefined): BranchLink[] {
  const nodes = found?.nodes ?? [];
  return nodes.map(({ baseRefName, headRefName, ...link }) => ({ ...link, baseRef: baseRefName, headRef: headRefName }));
}

/** One GitHub call for both sides of a branch link. */
export async function fetchBranchLinks(owner: string, repo: string, request: LinkRequest): Promise<LinkResult> {
  const sides = requestedSides(request);
  if (sides.length === 0) return { below: [], above: [] };
  const branchArgs = sides.flatMap((side) => ["-f", `${side}=${request[side]}`]);
  const response = await runGhJson<{ data: { repository: Partial<Record<LinkSide, { nodes: RawLink[] }>> } }>([
    "api", "graphql", "-F", `owner=${owner}`, "-F", `name=${repo}`, ...branchArgs, "-f", `query=${linksQuery(sides)}`,
  ]);
  const repository = response.data.repository;
  return { below: toBranchLinks(repository.below), above: toBranchLinks(repository.above) };
}

const BRANCH_FACTS_QUERY = `
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name }
    pullRequest(number: $number) { baseRefName headRefName isCrossRepository }
  }
}`;

export type BranchFacts = { baseRef: string; headRef: string; defaultBranch: string; isFromFork: boolean };

type RawBranchFacts = {
  defaultBranchRef: { name: string } | null;
  pullRequest: { baseRefName: string; headRefName: string; isCrossRepository: boolean };
};

/** A PR's base and head branch, and its repo's main branch. */
export async function fetchBranchFacts(ref: PrRef): Promise<BranchFacts> {
  const response = await runGhJson<{ data: { repository: RawBranchFacts } }>([
    "api", "graphql",
    "-F", `owner=${ref.owner}`, "-F", `name=${ref.repo}`, "-F", `number=${ref.number}`,
    "-f", `query=${BRANCH_FACTS_QUERY}`,
  ]);
  const repository = response.data.repository;
  return {
    baseRef: repository.pullRequest.baseRefName,
    headRef: repository.pullRequest.headRefName,
    defaultBranch: repository.defaultBranchRef?.name ?? "",
    isFromFork: repository.pullRequest.isCrossRepository,
  };
}
